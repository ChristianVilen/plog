// LogStore holds all received log entries and the currently-visible (filtered)
// subset. It is built for high-throughput streaming:
//
//   * New batches are filtered incrementally — only the new entries are tested
//     against the active predicate and appended. Cost is O(batch), never O(all).
//   * A full re-filter (O(all)) happens only when a filter actually changes,
//     which is a comparatively rare, user-driven event (and debounced for text).
//   * Entries are never re-sorted: they arrive in sequence order from the
//     server, so insertion order is display order.
//   * Bulk arrays are kept off the reactive graph; the UI reacts to small
//     signals (counts/length) and pulls windows on demand, so Svelte never has
//     to proxy or diff 100k objects.
//   * Exclude rules ("pills") are part of the same predicate: hiding is free
//     on the hot path, and rule changes rebuild exactly like any filter change.

// Sentinel meaning "component filter disabled".
export const ALL = Symbol("all");

const EXCLUDES_KEY = "plog.excludes";

// Restore persisted exclude rules; anything malformed degrades to [] —
// never block startup on bad stored state.
function loadExcludes() {
    try {
        const parsed = JSON.parse(localStorage.getItem(EXCLUDES_KEY) ?? "[]");
        if (!Array.isArray(parsed)) return [];
        return parsed
            .filter((e) => e && typeof e.pattern === "string" && e.pattern.trim().length > 0)
            .map((e) => ({ pattern: e.pattern, enabled: Boolean(e.enabled), count: 0 }));
    } catch {
        return [];
    }
}

function packageKeyOf(o) {
    const p = o?.package;
    if (p === undefined || p === null) return null;
    return String(p);
}

function makePredicate(f, excludes) {
    const text = f.text;
    const hasText = text.length > 0;
    const level = f.level;
    const sinceMs = f.sinceMs;
    const hasSince = sinceMs !== null;
    const pkg = f.pkg;
    const hasPkg = pkg !== ALL;

    return (rec) => {
        if (hasPkg && rec.pkgKey !== pkg) return false;
        if (level !== null) {
            const lv = rec.o.level;
            if (lv === undefined || lv < level) return false;
        }
        if (hasSince && !(rec.o.time >= sinceMs)) return false;
        for (let i = 0; i < excludes.length; i++) {
            if (rec.msgLower.indexOf(excludes[i]) !== -1) return false;
        }
        if (hasText && rec.search.indexOf(text) === -1) return false;
        return true;
    };
}

export class LogStore {
    // --- reactive signals (small) -----------------------------------------
    connection = $state("connecting");
    visibleCount = $state(0); // length of the filtered list
    statsTick = $state(0); // bumped when counts/components/health change
    components = $state([]); // package keys, in first-seen order
    filter = $state({ text: "", level: null, pkg: ALL, sinceMs: null });
    excludes = $state(loadExcludes()); // [{ pattern, enabled, count }] — small, user-managed

    // --- bulk storage (deliberately non-reactive) -------------------------
    #all = [];
    #visible = [];
    #nextId = 1;
    #predicate = makePredicate({ text: "", level: null, pkg: ALL, sinceMs: null }, this.#enabledPatterns());
    #counts = new Map(); // pkgKey -> count
    #healths = new Map(); // pkgKey -> boolean

    /** Ingest a batch of parsed log objects. O(batch). */
    add(objs) {
        const pred = this.#predicate;
        const lows = this.excludes.map((e) => e.pattern.toLowerCase());
        const hits = new Array(lows.length).fill(0);
        let componentsChanged = false;
        for (let i = 0; i < objs.length; i++) {
            const o = objs[i];
            const pkgKey = packageKeyOf(o);
            const rec = {
                id: this.#nextId++,
                o,
                pkgKey,
                search: JSON.stringify(o).toLowerCase(),
                msgLower: o.msg == null ? "" : String(o.msg).toLowerCase(),
            };
            this.#all.push(rec);

            for (let j = 0; j < lows.length; j++) {
                if (rec.msgLower.indexOf(lows[j]) !== -1) hits[j]++;
            }

            const c = this.#counts.get(pkgKey);
            if (c === undefined) {
                this.#counts.set(pkgKey, 1);
                this.components.push(pkgKey);
                componentsChanged = true;
            } else {
                this.#counts.set(pkgKey, c + 1);
            }
            if (o.healthy !== undefined) this.#healths.set(pkgKey, Boolean(o.healthy));

            if (pred(rec)) this.#visible.push(rec);
        }
        for (let j = 0; j < hits.length; j++) {
            if (hits[j]) this.excludes[j].count += hits[j];
        }
        this.visibleCount = this.#visible.length;
        this.statsTick++;
        if (componentsChanged) this.components = this.components; // nudge reactivity
    }

    /** Recompute the visible list from scratch. O(all). Filter-change only. */
    #rebuild() {
        this.#predicate = makePredicate(this.filter, this.#enabledPatterns());
        const pred = this.#predicate;
        const all = this.#all;
        const out = [];
        for (let i = 0; i < all.length; i++) {
            if (pred(all[i])) out.push(all[i]);
        }
        this.#visible = out;
        this.visibleCount = out.length;
    }

    // --- filter setters ----------------------------------------------------
    setText(text) {
        this.filter.text = text.toLowerCase();
        this.#rebuild();
    }
    setLevel(level) {
        this.filter.level = level;
        this.#rebuild();
    }
    setPackage(pkg) {
        this.filter.pkg = pkg;
        this.#rebuild();
    }
    setSince(value) {
        const ms = value ? Date.parse(value) : NaN;
        this.filter.sinceMs = Number.isNaN(ms) ? null : ms;
        this.#rebuild();
    }

    // --- exclude rules -------------------------------------------------------
    #enabledPatterns() {
        return this.excludes.filter((e) => e.enabled).map((e) => e.pattern.toLowerCase());
    }

    #persistExcludes() {
        try {
            localStorage.setItem(
                EXCLUDES_KEY,
                JSON.stringify(this.excludes.map((e) => ({ pattern: e.pattern, enabled: e.enabled }))),
            );
        } catch {
            // Storage unavailable/full — rules still work for this session.
        }
    }

    /** One O(all) scan; only runs on user-driven add/edit of a rule. */
    #countMatches(pattern) {
        const low = pattern.toLowerCase();
        const all = this.#all;
        let n = 0;
        for (let i = 0; i < all.length; i++) {
            if (all[i].msgLower.indexOf(low) !== -1) n++;
        }
        return n;
    }

    #excludesChanged() {
        this.#persistExcludes();
        this.#rebuild();
    }

    addExclude(pattern) {
        const p = String(pattern ?? "").trim();
        if (!p) return;
        const existing = this.excludes.find((e) => e.pattern === p);
        if (existing) {
            existing.enabled = true;
        } else {
            this.excludes.push({ pattern: p, enabled: true, count: this.#countMatches(p) });
        }
        this.#excludesChanged();
    }

    toggleExclude(pattern) {
        const e = this.excludes.find((x) => x.pattern === pattern);
        if (!e) return;
        e.enabled = !e.enabled;
        this.#excludesChanged();
    }

    removeExclude(pattern) {
        const i = this.excludes.findIndex((x) => x.pattern === pattern);
        if (i === -1) return;
        this.excludes.splice(i, 1);
        this.#excludesChanged();
    }

    /** Rename a rule: drop the old pill, add the new pattern (empty text just removes). */
    editExclude(oldPattern, newPattern) {
        this.removeExclude(oldPattern);
        this.addExclude(newPattern);
    }

    // --- read accessors (called from render, cheap) -----------------------
    /** Returns visible records in [start, end). */
    window(start, end) {
        return this.#visible.slice(start, end);
    }
    visibleAt(i) {
        return this.#visible[i];
    }
    visibleIndexOf(rec) {
        return this.#visible.indexOf(rec);
    }
    count(key) {
        return this.#counts.get(key) ?? 0;
    }
    total() {
        return this.#all.length;
    }
    health(key) {
        return this.#healths.get(key);
    }
}

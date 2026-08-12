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

import { parseQuery, compileQuery, highlightTerms } from "./query.js";
import { HIGHLIGHT_COLORS } from "./format.js";

// Sentinel meaning "component filter disabled".
export const ALL = Symbol("all");

// Historical key name — kept so pills saved before highlight mode existed
// (plain exclude rules) load unchanged.
const RULES_KEY = "plog.excludes";

// A rule is one pill: mode "exclude" hides matching lines, mode "highlight"
// tints them (colorIdx picks from HIGHLIGHT_COLORS).
function makeRule(pattern, mode, enabled, colorIdx) {
    return {
        pattern,
        patternLower: pattern.toLowerCase(),
        mode,
        enabled,
        colorIdx,
        count: 0,
    };
}

// Restore persisted rules; anything malformed degrades to [] —
// never block startup on bad stored state.
function loadRules() {
    try {
        const parsed = JSON.parse(localStorage.getItem(RULES_KEY) ?? "[]");
        if (!Array.isArray(parsed)) return [];
        return parsed
            .filter((e) => e && typeof e.pattern === "string" && e.pattern.trim().length > 0)
            .map((e) =>
                makeRule(
                    e.pattern,
                    e.mode === "highlight" ? "highlight" : "exclude",
                    Boolean(e.enabled),
                    Number.isInteger(e.colorIdx) ? e.colorIdx : 0,
                ),
            );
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
    // Compiled once per filter change; the hot path only runs the result.
    const query = compileQuery(parseQuery(f.text));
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
        if (query !== null && !query(rec)) return false;
        return true;
    };
}

export class LogStore {
    // --- reactive signals (small) -----------------------------------------
    connection = $state("connecting");
    ended = $state(false); // stdin reached EOF server-side; overrides "Live"
    visibleCount = $state(0); // length of the filtered list
    statsTick = $state(0); // bumped when counts/components/health change
    trimmedVisible = $state(0); // cumulative visible rows dropped by the memory cap
    components = $state([]); // package keys, in first-seen order
    filter = $state({ text: "", level: null, pkg: ALL, sinceMs: null });
    rules = $state(loadRules()); // pills: [{ pattern, mode, enabled, colorIdx, count }] — small, user-managed
    searchTerms = $state([]); // positive text/regex clauses of filter.text, for row highlighting

    // --- bulk storage (deliberately non-reactive) -------------------------
    #all = [];
    #visible = [];
    #nextId = 1;
    #maxEntries = 100_000; // overridden by the server's `config` event
    #predicate = makePredicate({ text: "", level: null, pkg: ALL, sinceMs: null }, this.#enabledExcludes());
    #counts = new Map(); // pkgKey -> count
    #healths = new Map(); // pkgKey -> boolean

    // Cumulative stream stats (all received entries, unfiltered, never trimmed).
    // Plain fields on the hot path; the stats strip samples them on a timer.
    #recvTotal = 0;
    #recvErrors = 0; // level >= 50
    #levelTotals = new Map(); // level number (or "none") -> count

    /** Ingest a batch of parsed log objects. O(batch). */
    add(objs) {
        const pred = this.#predicate;
        const lows = this.rules.map((e) => e.patternLower);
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

            const lv = o.level;
            this.#recvTotal++;
            if (typeof lv === "number" && lv >= 50) this.#recvErrors++;
            const lvKey = typeof lv === "number" ? lv : "none";
            this.#levelTotals.set(lvKey, (this.#levelTotals.get(lvKey) ?? 0) + 1);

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
            if (hits[j]) this.rules[j].count += hits[j];
        }
        this.#trim();
        this.visibleCount = this.#visible.length;
        this.statsTick++;
        if (componentsChanged) this.components = this.components; // nudge reactivity
    }

    /** Match the server's retention limit so a long session can't grow forever. */
    setMaxEntries(n) {
        if (Number.isFinite(n) && n >= 1) {
            this.#maxEntries = n;
            if (this.#trim()) this.visibleCount = this.#visible.length;
        }
    }

    /**
     * Drop the oldest entries once the store overshoots the cap by 10%
     * (chunked so the O(drop) splice is amortized, keeping add() O(batch)).
     * Exclude-pill counts deliberately stay "matches ever seen".
     */
    #trim() {
        const cap = this.#maxEntries;
        if (this.#all.length <= cap * 1.1) return 0;
        const dropped = this.#all.splice(0, this.#all.length - cap);
        for (let i = 0; i < dropped.length; i++) {
            const c = this.#counts.get(dropped[i].pkgKey);
            if (c !== undefined) this.#counts.set(dropped[i].pkgKey, c - 1);
        }
        // Both arrays are id-ordered: cut #visible at the new oldest id.
        const cutoff = this.#all[0].id;
        const v = this.#visible;
        let lo = 0;
        let hi = v.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (v[mid].id < cutoff) lo = mid + 1;
            else hi = mid;
        }
        if (lo > 0) {
            v.splice(0, lo);
            this.trimmedVisible += lo; // lets the list adjust scroll position
        }
        return lo;
    }

    /** Recompute the visible list from scratch. O(all). Filter-change only. */
    #rebuild() {
        this.#predicate = makePredicate(this.filter, this.#enabledExcludes());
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
        // Kept verbatim; parseQuery handles case folding per clause.
        this.filter.text = text;
        this.searchTerms = highlightTerms(parseQuery(text));
        this.#rebuild();
    }

    /** AND another clause onto the current query (used by click-to-filter). */
    appendClause(clause) {
        const base = this.filter.text.trim();
        this.setText(base ? `${base} ${clause}` : clause);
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

    // --- rules (exclude/highlight pills) ----------------------------------
    #enabledExcludes() {
        return this.rules
            .filter((e) => e.enabled && e.mode === "exclude")
            .map((e) => e.patternLower);
    }

    #persistRules() {
        try {
            localStorage.setItem(
                RULES_KEY,
                JSON.stringify(
                    this.rules.map((e) => ({
                        pattern: e.pattern,
                        enabled: e.enabled,
                        mode: e.mode,
                        colorIdx: e.colorIdx,
                    })),
                ),
            );
        } catch {
            // Storage unavailable/full — rules still work for this session.
        }
    }

    /** One O(all) scan; only runs on user-driven add/edit of a rule. */
    #countMatches(patternLower) {
        const all = this.#all;
        let n = 0;
        for (let i = 0; i < all.length; i++) {
            if (all[i].msgLower.indexOf(patternLower) !== -1) n++;
        }
        return n;
    }

    /** Highlight rules only change styling, so they skip the O(all) rebuild. */
    #rulesChanged(affectsVisibility) {
        this.#persistRules();
        if (affectsVisibility) this.#rebuild();
    }

    addRule(pattern, mode = "exclude") {
        const p = String(pattern ?? "").trim();
        if (!p) return;
        const existing = this.rules.find((e) => e.pattern === p && e.mode === mode);
        if (existing) {
            existing.enabled = true;
        } else {
            // Smallest color index not taken by another highlight pill.
            let colorIdx = 0;
            if (mode === "highlight") {
                const used = new Set(
                    this.rules.filter((r) => r.mode === "highlight").map((r) => r.colorIdx),
                );
                while (used.has(colorIdx)) colorIdx++;
            }
            const rule = makeRule(p, mode, true, colorIdx);
            rule.count = this.#countMatches(rule.patternLower);
            this.rules.push(rule);
        }
        this.#rulesChanged(mode === "exclude");
    }

    toggleRule(rule) {
        rule.enabled = !rule.enabled;
        this.#rulesChanged(rule.mode === "exclude");
    }

    removeRule(rule) {
        const i = this.rules.indexOf(rule);
        if (i === -1) return;
        this.rules.splice(i, 1);
        this.#rulesChanged(rule.mode === "exclude");
    }

    /** Rename a rule: drop the old pill, add the new pattern (empty text just removes). */
    editRule(rule, newPattern) {
        const mode = rule.mode;
        this.removeRule(rule);
        this.addRule(newPattern, mode);
    }

    /** Row tint for a highlight rule matching rec's msg, or null. Cheap: few rules. */
    highlightOf(rec) {
        const rules = this.rules;
        for (let i = 0; i < rules.length; i++) {
            const r = rules[i];
            if (r.mode !== "highlight" || !r.enabled) continue;
            if (rec.msgLower.indexOf(r.patternLower) !== -1) {
                return HIGHLIGHT_COLORS[r.colorIdx % HIGHLIGHT_COLORS.length].bg;
            }
        }
        return null;
    }

    /** Download the currently visible (filtered) entries as JSONL. */
    exportVisible() {
        const lines = this.#visible.map((r) => JSON.stringify(r.o)).join("\n");
        const blob = new Blob([lines + "\n"], { type: "application/x-ndjson" });
        const url = URL.createObjectURL(blob);
        const stamp = new Date()
            .toISOString()
            .replace(/\.\d{3}Z$/, "Z")
            .replaceAll(":", "-");
        const a = document.createElement("a");
        a.href = url;
        a.download = `plog_filtered_${stamp}.jsonl`;
        a.click();
        URL.revokeObjectURL(url);
    }

    /**
     * Index of the nearest visible error entry (level >= 50), walking from
     * fromIdx (exclusive) in direction dir (+1/-1). Returns -1 if none.
     */
    findLevelIndex(fromIdx, dir) {
        const v = this.#visible;
        for (let i = fromIdx + dir; i >= 0 && i < v.length; i += dir) {
            const lv = v[i].o.level;
            if (lv !== undefined && lv >= 50) return i;
        }
        return -1;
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
        this.statsTick; // subscribes any reactive caller, so counters stay live
        return this.#counts.get(key) ?? 0;
    }
    /** Cumulative received/error counts; the stats strip diffs these per second. */
    statsCounters() {
        return { total: this.#recvTotal, errors: this.#recvErrors };
    }
    /** Cumulative per-level counts (read-only). */
    levelTotals() {
        return this.#levelTotals;
    }
    total() {
        this.statsTick;
        return this.#all.length;
    }
    health(key) {
        this.statsTick;
        return this.#healths.get(key);
    }
}

// Search query parsing: turns the free-text filter into clauses, and clauses
// into a predicate over log records. Pure functions, no store dependencies.
//
// Syntax (whitespace-separated, all AND-combined, all case-insensitive):
//   term            substring anywhere in the entry's JSON text
//   "some phrase"   substring including spaces
//   -term           negation (works in front of any clause form)
//   key=value       substring match on that field only; dotted paths reach
//                   into nested objects (req.url=login); `key=` = field exists
//   /re/            regular expression over the entry's JSON text; an invalid
//                   regex falls back to a literal search for its inner text

/**
 * Split the query into raw tokens: whitespace-separated, but double quotes
 * keep spaces inside a token (quotes stay in the token for the parser).
 */
function tokenize(text) {
    const tokens = [];
    let current = "";
    let inQuotes = false;
    for (const ch of text) {
        if (ch === '"') {
            inQuotes = !inQuotes;
            current += ch;
        } else if (!inQuotes && /\s/.test(ch)) {
            if (current) tokens.push(current);
            current = "";
        } else {
            current += ch;
        }
    }
    if (current) tokens.push(current);
    return tokens;
}

function stripQuotes(s) {
    if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) return s.slice(1, -1);
    return s.replaceAll('"', "");
}

/** Parse one token (negation already stripped) into a clause. */
function parseToken(token, negate) {
    // Quoted phrase: always a literal text clause.
    if (token.startsWith('"')) {
        return { type: "text", value: stripQuotes(token).toLowerCase(), negate };
    }
    // Regex: /re/ with something between the slashes.
    if (token.length > 2 && token.startsWith("/") && token.endsWith("/")) {
        const body = token.slice(1, -1);
        try {
            return { type: "regex", re: new RegExp(body, "i"), source: body, negate };
        } catch {
            return { type: "text", value: body.toLowerCase(), negate };
        }
    }
    // Field match: key=value (key before the first "=", must be non-empty).
    const eq = token.indexOf("=");
    if (eq > 0) {
        return {
            type: "field",
            path: token.slice(0, eq).toLowerCase().split("."),
            value: stripQuotes(token.slice(eq + 1)).toLowerCase(),
            negate,
        };
    }
    return { type: "text", value: token.toLowerCase(), negate };
}

/** Parse a query string into an array of clauses. */
export function parseQuery(text) {
    const clauses = [];
    for (const raw of tokenize(text ?? "")) {
        let token = raw;
        let negate = false;
        if (token.length > 1 && token.startsWith("-")) {
            negate = true;
            token = token.slice(1);
        }
        clauses.push(parseToken(token, negate));
    }
    return clauses;
}

/** Case-insensitive lookup of a dotted path in a parsed log object. */
function fieldValue(o, path) {
    let cur = o;
    for (const part of path) {
        if (cur === null || typeof cur !== "object") return undefined;
        if (part in cur) {
            cur = cur[part];
            continue;
        }
        // Fall back to a case-insensitive key scan (query keys are lowercased).
        const key = Object.keys(cur).find((k) => k.toLowerCase() === part);
        if (key === undefined) return undefined;
        cur = cur[key];
    }
    return cur;
}

/** True when the clause matches rec ({o, search}) — before negation. */
function clauseHits(clause, rec) {
    switch (clause.type) {
        case "text":
            return rec.search.indexOf(clause.value) !== -1;
        case "regex":
            return clause.re.test(rec.search);
        case "field": {
            const v = fieldValue(rec.o, clause.path);
            if (v === undefined) return false;
            if (typeof v === "object") return JSON.stringify(v).toLowerCase().indexOf(clause.value) !== -1;
            return String(v).toLowerCase().indexOf(clause.value) !== -1;
        }
        default:
            return true;
    }
}

/**
 * The clauses worth highlighting in a matching row's message: non-negated
 * text terms/phrases (as {type:"text", value}) and regexes ({type:"regex",
 * re}). Field clauses are dropped — they match a specific field, not the
 * message text. Negated clauses match by absence, so there is nothing to mark.
 */
export function highlightTerms(clauses) {
    const out = [];
    for (const c of clauses ?? []) {
        if (c.negate) continue;
        if (c.type === "text" && c.value) out.push({ type: "text", value: c.value });
        else if (c.type === "regex") out.push({ type: "regex", re: c.re });
    }
    return out;
}

/**
 * Split text into ordered segments [{text, hit}] where hit spans are the
 * (merged) case-insensitive matches of the given highlight terms. The
 * segments always concatenate back to the original text.
 */
export function segmentMsg(text, terms) {
    if (!text) return [];
    if (!terms || terms.length === 0) return [{ text, hit: false }];

    // Collect [start, end) ranges for every match of every term.
    const ranges = [];
    const lower = text.toLowerCase();
    for (const t of terms) {
        if (t.type === "text") {
            let from = 0;
            for (;;) {
                const i = lower.indexOf(t.value, from);
                if (i === -1) break;
                ranges.push([i, i + t.value.length]);
                from = i + t.value.length;
            }
        } else if (t.type === "regex") {
            const re = new RegExp(t.re.source, "gi");
            let m;
            while ((m = re.exec(text)) !== null) {
                if (m[0].length === 0) {
                    re.lastIndex++; // zero-length match: step forward, don't loop
                    continue;
                }
                ranges.push([m.index, m.index + m[0].length]);
            }
        }
    }
    if (ranges.length === 0) return [{ text, hit: false }];

    // Merge overlapping/touching ranges, then emit alternating segments.
    ranges.sort((a, b) => a[0] - b[0]);
    const merged = [ranges[0]];
    for (let i = 1; i < ranges.length; i++) {
        const last = merged[merged.length - 1];
        if (ranges[i][0] <= last[1]) last[1] = Math.max(last[1], ranges[i][1]);
        else merged.push(ranges[i]);
    }
    const out = [];
    let pos = 0;
    for (const [s, e] of merged) {
        if (s > pos) out.push({ text: text.slice(pos, s), hit: false });
        out.push({ text: text.slice(s, e), hit: true });
        pos = e;
    }
    if (pos < text.length) out.push({ text: text.slice(pos), hit: false });
    return out;
}

/**
 * Build a `path=value` query clause for a clicked key/value in the detail
 * view, in the same syntax parseQuery understands. Values with whitespace
 * get quoted so they survive tokenization.
 */
export function filterClause(path, value) {
    let v = typeof value === "string" ? value : JSON.stringify(value);
    if (/\s/.test(v)) v = `"${v}"`;
    return `${path.join(".")}=${v}`;
}

/**
 * Compile clauses into a predicate `(rec) => boolean` over records shaped
 * like the store's ({o: parsed object, search: lowercased JSON text}).
 * Returns null when there is nothing to filter on.
 */
export function compileQuery(clauses) {
    if (!clauses || clauses.length === 0) return null;
    return (rec) => {
        for (let i = 0; i < clauses.length; i++) {
            const c = clauses[i];
            if (clauseHits(c, rec) === c.negate) return false;
        }
        return true;
    };
}

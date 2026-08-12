import { describe, it, expect } from "vitest";
import { parseQuery, compileQuery, highlightTerms, segmentMsg, filterClause } from "./query.js";

// Build a record the way logstore does: parsed object + lowercased JSON text.
function rec(o) {
    return { o, search: JSON.stringify(o).toLowerCase() };
}

function match(queryText, o) {
    const pred = compileQuery(parseQuery(queryText));
    return pred === null ? true : pred(rec(o));
}

describe("parseQuery", () => {
    it("returns no clauses for empty or blank input", () => {
        expect(parseQuery("")).toEqual([]);
        expect(parseQuery("   ")).toEqual([]);
    });

    it("splits plain terms on whitespace", () => {
        expect(parseQuery("foo bar")).toHaveLength(2);
    });

    it("keeps quoted phrases together", () => {
        const clauses = parseQuery('"foo bar" baz');
        expect(clauses).toHaveLength(2);
        expect(clauses[0]).toMatchObject({ type: "text", value: "foo bar" });
    });

    it("marks -terms as negated", () => {
        expect(parseQuery("-foo")[0]).toMatchObject({ type: "text", value: "foo", negate: true });
    });

    it("parses field=value with dotted paths", () => {
        expect(parseQuery("req.url=login")[0]).toMatchObject({
            type: "field",
            path: ["req", "url"],
            value: "login",
        });
    });

    it("parses /re/ as regex", () => {
        expect(parseQuery("/t.ck/")[0].type).toBe("regex");
    });

    it("treats an invalid regex as literal text", () => {
        expect(parseQuery("/foo(/")[0]).toMatchObject({ type: "text", value: "foo(" });
    });

    it("a lone dash is a literal, not an empty negation", () => {
        expect(parseQuery("-")[0]).toMatchObject({ type: "text", value: "-", negate: false });
    });
});

describe("compileQuery", () => {
    it("returns null for no clauses (no filtering)", () => {
        expect(compileQuery([])).toBeNull();
    });

    it("matches plain terms case-insensitively anywhere in the entry", () => {
        expect(match("timeout", { msg: "Request TIMEOUT hit" })).toBe(true);
        expect(match("timeout", { msg: "all good" })).toBe(false);
        // matches values outside msg too (whole-JSON search, as before)
        expect(match("timeout", { err: "socket timeout" })).toBe(true);
    });

    it("AND-combines multiple terms", () => {
        expect(match("foo bar", { msg: "foo and bar" })).toBe(true);
        expect(match("foo bar", { msg: "only foo" })).toBe(false);
    });

    it("negation excludes matching entries", () => {
        expect(match("-tick", { msg: "tick" })).toBe(false);
        expect(match("-tick", { msg: "tock" })).toBe(true);
    });

    it("matches quoted phrases literally including the space", () => {
        expect(match('"connection lost"', { msg: "connection lost to db" })).toBe(true);
        expect(match('"connection lost"', { msg: "connection was lost" })).toBe(false);
    });

    it("field=value does substring match on that field only", () => {
        expect(match("package=api", { package: "api-server", msg: "api" })).toBe(true);
        expect(match("package=api", { package: "worker", msg: "api call" })).toBe(false);
    });

    it("field matching is case-insensitive on both sides", () => {
        expect(match("Package=API", { package: "my-api" })).toBe(true);
    });

    it("field paths reach into nested objects", () => {
        expect(match("req.url=login", { req: { url: "/v1/login" } })).toBe(true);
        expect(match("req.url=logout", { req: { url: "/v1/login" } })).toBe(false);
    });

    it("missing field never matches (and negated missing field matches)", () => {
        expect(match("req.url=login", { msg: "no req here" })).toBe(false);
        expect(match("-req.url=login", { msg: "no req here" })).toBe(true);
    });

    it("field= with empty value means the field exists", () => {
        expect(match("reqId=", { reqId: "abc" })).toBe(true);
        expect(match("reqId=", { msg: "nope" })).toBe(false);
    });

    it("matches non-string field values by their string form", () => {
        expect(match("status=404", { status: 404 })).toBe(true);
    });

    it("regex matches against the entry text", () => {
        expect(match("/t.ck/", { msg: "tick" })).toBe(true);
        expect(match("/t.ck/", { msg: "task" })).toBe(false);
    });

    it("negated regex", () => {
        expect(match("-/t.ck/", { msg: "tick" })).toBe(false);
        expect(match("-/t.ck/", { msg: "task" })).toBe(true);
    });

    it("mixed clause types AND together", () => {
        const o = { package: "api", msg: "slow request", ms: 5000 };
        expect(match('package=api "slow request" -/error/', o)).toBe(true);
        expect(match('package=api "slow request" -/slow/', o)).toBe(false);
        expect(match("package=worker slow", o)).toBe(false);
    });
});

describe("highlightTerms", () => {
    it("keeps plain terms and quoted phrases", () => {
        const terms = highlightTerms(parseQuery('timeout "connection lost"'));
        expect(terms).toEqual([
            { type: "text", value: "timeout" },
            { type: "text", value: "connection lost" },
        ]);
    });

    it("drops negated clauses (they match by absence)", () => {
        expect(highlightTerms(parseQuery("-tick"))).toEqual([]);
    });

    it("drops field clauses (they match a field, not the message)", () => {
        expect(highlightTerms(parseQuery("req.url=login"))).toEqual([]);
    });

    it("keeps regexes", () => {
        const terms = highlightTerms(parseQuery("/t.ck/"));
        expect(terms).toHaveLength(1);
        expect(terms[0].type).toBe("regex");
        expect(terms[0].re).toBeInstanceOf(RegExp);
    });

    it("returns [] for an empty query", () => {
        expect(highlightTerms(parseQuery(""))).toEqual([]);
    });
});

describe("segmentMsg", () => {
    const terms = (q) => highlightTerms(parseQuery(q));

    it("returns [] for empty text", () => {
        expect(segmentMsg("", terms("foo"))).toEqual([]);
    });

    it("returns one unhit segment when there are no terms", () => {
        expect(segmentMsg("hello world", [])).toEqual([{ text: "hello world", hit: false }]);
    });

    it("returns one unhit segment when nothing matches", () => {
        expect(segmentMsg("hello world", terms("zzz"))).toEqual([
            { text: "hello world", hit: false },
        ]);
    });

    it("marks matches case-insensitively", () => {
        expect(segmentMsg("Invalid JWT here", terms("jwt"))).toEqual([
            { text: "Invalid ", hit: false },
            { text: "JWT", hit: true },
            { text: " here", hit: false },
        ]);
    });

    it("marks every occurrence of a term", () => {
        expect(segmentMsg("tick tock tick", terms("tick"))).toEqual([
            { text: "tick", hit: true },
            { text: " tock ", hit: false },
            { text: "tick", hit: true },
        ]);
    });

    it("merges overlapping matches from different terms", () => {
        // "signa" covers 0-5 and "nature" covers 3-9 of "signature".
        expect(segmentMsg("signature", terms("signa nature"))).toEqual([
            { text: "signature", hit: true },
        ]);
    });

    it("marks regex matches", () => {
        expect(segmentMsg("tick and tock", terms("/t.ck/"))).toEqual([
            { text: "tick", hit: true },
            { text: " and ", hit: false },
            { text: "tock", hit: true },
        ]);
    });

    it("handles a match at the very end", () => {
        expect(segmentMsg("boot jwt", terms("jwt"))).toEqual([
            { text: "boot ", hit: false },
            { text: "jwt", hit: true },
        ]);
    });
});

describe("filterClause", () => {
    it("joins the path with dots", () => {
        expect(filterClause(["context", "request", "method"], "GET")).toBe(
            "context.request.method=GET",
        );
    });

    it("quotes values containing whitespace", () => {
        expect(filterClause(["msg"], "connection lost")).toBe('msg="connection lost"');
    });

    it("stringifies non-string values", () => {
        expect(filterClause(["status"], 404)).toBe("status=404");
        expect(filterClause(["ok"], true)).toBe("ok=true");
        expect(filterClause(["ref"], null)).toBe("ref=null");
    });

    it("round-trips through the parser as a field clause", () => {
        const clause = parseQuery(filterClause(["req", "url"], "/v1/login"))[0];
        expect(clause).toMatchObject({ type: "field", path: ["req", "url"], value: "/v1/login" });
    });

    it("round-trips a quoted value with spaces", () => {
        const o = { err: { message: "Invalid JWT Signature" } };
        const q = filterClause(["err", "message"], "Invalid JWT Signature");
        const pred = compileQuery(parseQuery(q));
        expect(pred({ o, search: JSON.stringify(o).toLowerCase() })).toBe(true);
    });
});

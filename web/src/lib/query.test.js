import { describe, it, expect } from "vitest";
import { parseQuery, compileQuery } from "./query.js";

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

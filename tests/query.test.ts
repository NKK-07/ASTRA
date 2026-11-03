import { describe, expect, it } from "vitest";
import { parseQuery } from "@/lib/core/query";
import { afterSignInPath } from "@/lib/domain/views/session";

describe("parseQuery (B1: the value pages read from the live URL)", () => {
  it("parses ?page=2", () => expect(parseQuery("?page=2").page).toBe("2"));
  it("decodes ?next=%2Fx", () => expect(parseQuery("?next=%2Fadmin%2Fpeople").next).toBe("/admin/people"));
  it("accepts the string with or without the leading ?", () => expect(parseQuery("feature=qa").feature).toBe("qa"));
  it("returns nothing for an empty string", () => expect(Object.keys(parseQuery(""))).toEqual([]));
  it("keeps the first value of a repeated name", () => expect(parseQuery("?page=2&page=3").page).toBe("2"));
  it("accepts URLSearchParams-like objects", () => expect(parseQuery(new URLSearchParams("a=1&b=2")).b).toBe("2"));
  it("does not let a hostile name reach Object.prototype", () => {
    const q = parseQuery("?__proto__=x&constructor=y");
    expect(Object.getPrototypeOf(q)).toBeNull();
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    expect(q.constructor).toBe("y");
  });
  it("a parsed next goes through afterSignInPath unchanged when it is a local path", () => {
    expect(afterSignInPath({ mustChangePasscode: false, orgId: "ORG-0001", next: parseQuery("?next=%2Faudit").next })).toBe("/audit");
  });
});

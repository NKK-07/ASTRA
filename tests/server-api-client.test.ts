import { afterEach, describe, expect, it, vi } from "vitest";
import { AppError, DomainError, StaleError } from "../lib/domain/errors";
import { emptyDb } from "../lib/domain/schema";
import { errorFrom, postDispatch } from "../lib/client/serverApi";
import { applyServerState, useApp } from "../lib/client/store";

afterEach(() => { vi.unstubAllGlobals(); useApp.setState({ status: "loading", db: null, rev: 0, session: null, sessionStatus: "unknown" }); });

describe("errorFrom", () => {
  it("rebuilds the classes the pages already handle", () => {
    expect(errorFrom({ code: "forbidden", message: "No." })).toBeInstanceOf(DomainError);
    expect((errorFrom({ code: "conflict", message: "x" }) as DomainError).code).toBe("conflict");
    expect(errorFrom({ code: "stale", message: "x" })).toBeInstanceOf(StaleError);
    expect((errorFrom({ code: "newer_schema", message: "x" }) as AppError).code).toBe("newer_schema");
  });
  it("turns anything unknown into UNEXPECTED with a plain message", () => {
    const e = errorFrom({ code: "weird", message: "" }) as AppError;
    expect(e).toBeInstanceOf(AppError);
    expect(e.code).toBe("unexpected");
    expect(e.message).toMatch(/Nothing was saved/);
    expect(errorFrom(undefined)).toBeInstanceOf(AppError);
  });
});

describe("postDispatch", () => {
  it("sends name and input as JSON with the cookie, and returns the reply", async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ result: 7, rev: 3, state: {} }), { status: 200 }));
    vi.stubGlobal("fetch", f);
    const out = await postDispatch("saveTest", { a: 1 });
    expect(out.result).toBe(7);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("/api/v1/dispatch");
    expect(init?.method).toBe("POST");
    expect(init?.credentials).toBe("same-origin");
    expect(JSON.parse(init?.body as string)).toEqual({ name: "saveTest", input: { a: 1 } });
  });
  it("throws the domain error the server reported", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: "forbidden", message: "Not yours." } }), { status: 403 })));
    await expect(postDispatch("x", {})).rejects.toMatchObject({ code: "forbidden", message: "Not yours." });
  });
  it("says so plainly when the server cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    await expect(postDispatch("x", {})).rejects.toMatchObject({ code: "unexpected", message: expect.stringMatching(/Could not reach the server/) });
  });
  it("does not show an HTML error page to the person", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>boom</html>", { status: 502 })));
    const e = (await postDispatch("x", {}).catch((x) => x)) as Error;
    expect(e).toBeInstanceOf(AppError);
    expect(e.message).not.toContain("boom");
  });
});

describe("applyServerState", () => {
  const st = (rev: number, accountId: string | null) => ({ db: emptyDb("2026-11-04T00:00:00Z"), rev, session: accountId ? { accountId, orgId: null } : null, platformReady: true });
  it("shows the first state and the session with it", () => {
    applyServerState(st(1, "ACC-0001"));
    const s = useApp.getState();
    expect([s.status, s.rev, s.session?.accountId, s.sessionStatus]).toEqual(["ready", 1, "ACC-0001", "ready"]);
  });
  it("ignores an older reply that arrives late", () => {
    applyServerState(st(5, "ACC-0001"));
    applyServerState(st(4, "ACC-0002"));
    expect(useApp.getState().rev).toBe(5);
    expect(useApp.getState().session?.accountId).toBe("ACC-0001");
  });
  it("follows the server when the session ends at the same revision", () => {
    applyServerState(st(5, "ACC-0001"));
    applyServerState(st(5, null));
    expect(useApp.getState().session).toBeNull();
  });
});

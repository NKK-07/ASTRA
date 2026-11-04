// Shared plumbing for the /api/v1 routes that talk to the database. Server only.
import { NextResponse } from "next/server";
import { AppError, DomainError, StaleError } from "../domain/errors";
import type { ActorRef } from "../domain/stamp";
import type { Backend } from "./backend";
import { pgBlobStore } from "./blobStore";
import { pgStorage } from "./pgStorage";
import { pgLimiter } from "./rateLimit";
import { clearedSessionCookie, sessionCookie, sessionFromCookieHeader, sessionSecret } from "./sessionToken";

let cached: Backend | undefined;
export function backend(): Backend {
  const url = process.env.DATABASE_URL ?? "";
  cached ??= { storage: pgStorage(), secret: sessionSecret(), setupToken: process.env.SETUP_TOKEN || undefined, limiter: pgLimiter(url), blobs: pgBlobStore(url) };
  return cached;
}

export const secureCookies = () => process.env.NODE_ENV === "production";

/** The caller's address, for rate limits. Vercel puts the real one first in x-forwarded-for. */
export function ipOf(req: Request): string {
  const f = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (f || req.headers.get("x-real-ip") || "unknown").slice(0, 64);
}

export function actorOf(req: Request, b: Backend): ActorRef | null {
  return sessionFromCookieHeader(req.headers.get("cookie"), b.secret);
}

/** Only JSON bodies are accepted, which a cross-site form post cannot send. */
export async function jsonBody(req: Request): Promise<Record<string, unknown>> {
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) throw new DomainError("invalid", "Send JSON.");
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new DomainError("invalid", "Send a JSON object.");
  return body as Record<string, unknown>;
}

const STATUS: Record<string, number> = { forbidden: 403, not_found: 404, invalid: 400, conflict: 409, not_allowed_in_state: 409 };

/** The same error codes the browser already handles, as JSON. Anything unexpected is logged and reported plainly. */
export function errorResponse(e: unknown): NextResponse {
  if (e instanceof DomainError) return NextResponse.json({ error: { code: e.code, message: e.message } }, { status: STATUS[e.code] ?? 400 });
  if (e instanceof StaleError) return NextResponse.json({ error: { code: "stale", message: e.message } }, { status: 409 });
  if (e instanceof AppError) return NextResponse.json({ error: { code: e.code, message: e.message } }, { status: 500 });
  console.error("api error", e);
  return NextResponse.json({ error: { code: "unexpected", message: "Unexpected error (code UNEXPECTED). Nothing was saved." } }, { status: 500 });
}

export function withSession(res: NextResponse, token: string | null): NextResponse {
  res.headers.append("Set-Cookie", token ? sessionCookie(token, secureCookies()) : clearedSessionCookie(secureCookies()));
  res.headers.set("Cache-Control", "no-store");
  return res;
}

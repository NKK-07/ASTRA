// The server-issued session: a signed token in an HttpOnly cookie. The browser can neither read nor forge it, so
// the identity a command runs under comes from here and never from the request body. Server only.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { ActorRef } from "../domain/stamp";

export const SESSION_COOKIE = "astra_session";
export const SESSION_TTL_SECONDS = 12 * 60 * 60;
export const MIN_SESSION_SECRET = 32;
const DEV_SECRET = "astratest-bharat-development-session-secret";

/** SESSION_SECRET from the host's environment. Without a real one, production refuses to sign or accept sessions. */
export function sessionSecret(env: Record<string, string | undefined> = process.env): string {
  const raw = env.SESSION_SECRET ?? "";
  if (raw.length >= MIN_SESSION_SECRET) return raw;
  if (env.NODE_ENV === "production") throw new Error("SESSION_SECRET is not set (at least 32 characters).");
  return DEV_SECRET;
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const mac = (secret: string, body: string) => createHmac("sha256", secret).update(body).digest();

/** accountId, orgId and an expiry, signed with HMAC-SHA256. */
export function signSession(actor: ActorRef, secret: string, nowMs: number = Date.now()): string {
  const body = b64(JSON.stringify({ a: actor.accountId, o: actor.orgId, e: Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS }));
  return `${body}.${b64(mac(secret, body))}`;
}

/** The actor in a token, or null if it is malformed, forged or expired. Never throws. */
export function readSession(token: string | null | undefined, secret: string, nowMs: number = Date.now()): ActorRef | null {
  if (!token || token.length > 2000) return null;
  const dot = token.indexOf(".");
  if (dot < 1 || token.indexOf(".", dot + 1) !== -1) return null;
  const body = token.slice(0, dot);
  let given: Buffer;
  try { given = Buffer.from(token.slice(dot + 1), "base64url"); } catch { return null; }
  const want = mac(secret, body);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
  try {
    const v = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { a?: unknown; o?: unknown; e?: unknown };
    if (typeof v.a !== "string" || typeof v.e !== "number" || v.e * 1000 <= nowMs) return null;
    if (v.o !== null && typeof v.o !== "string") return null;
    return { accountId: v.a, orgId: v.o };
  } catch { return null; }
}

export function sessionFromCookieHeader(header: string | null | undefined, secret: string, nowMs?: number): ActorRef | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === SESSION_COOKIE) return readSession(part.slice(i + 1).trim(), secret, nowMs);
  }
  return null;
}

export function sessionCookie(token: string, secure: boolean): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secure ? "; Secure" : ""}`;
}

export function clearedSessionCookie(secure: boolean): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
}

// Counters per key and time window, so sign-in guessing, set-up code guessing and anonymous uploads are slowed down.
// The database keeps them (a serverless function has no memory between requests). Server only.
import { neon } from "@neondatabase/serverless";

export interface RateLimiter {
  /** Adds one to the key's count in the current window and returns the new count. A window that ended starts again at 1. */
  hit(key: string, windowSeconds: number): Promise<number>;
  /** The count in the current window, without adding to it. */
  count(key: string, windowSeconds: number): Promise<number>;
}

export const TOO_MANY = "Too many attempts. Wait a few minutes and try again.";

export function memoryLimiter(now: () => number = Date.now): RateLimiter {
  const seen = new Map<string, { start: number; n: number }>();
  const live = (key: string, windowSeconds: number) => {
    const e = seen.get(key);
    return e && now() - e.start < windowSeconds * 1000 ? e : undefined;
  };
  return {
    async hit(key, windowSeconds) {
      const e = live(key, windowSeconds);
      if (e) return ++e.n;
      seen.set(key, { start: now(), n: 1 });
      return 1;
    },
    async count(key, windowSeconds) { return live(key, windowSeconds)?.n ?? 0; }
  };
}

export function pgLimiter(url: string): RateLimiter {
  const sql = neon(url, { fetchOptions: { cache: "no-store" } });
  return {
    async hit(key, windowSeconds) {
      const rows = (await sql`
        INSERT INTO rate_limits (key, window_start, n) VALUES (${key}, now(), 1)
        ON CONFLICT (key) DO UPDATE SET
          n = CASE WHEN rate_limits.window_start < now() - make_interval(secs => ${windowSeconds}) THEN 1 ELSE rate_limits.n + 1 END,
          window_start = CASE WHEN rate_limits.window_start < now() - make_interval(secs => ${windowSeconds}) THEN now() ELSE rate_limits.window_start END
        RETURNING n`) as { n: number }[];
      return rows[0]?.n ?? 1;
    },
    async count(key, windowSeconds) {
      const rows = (await sql`
        SELECT n FROM rate_limits WHERE key = ${key} AND window_start >= now() - make_interval(secs => ${windowSeconds})`) as { n: number }[];
      return rows[0]?.n ?? 0;
    }
  };
}

import { NextResponse } from "next/server";
import { dispatchCommand, readState } from "@/lib/server/backend";
import { actorOf, backend, errorResponse, ipOf, jsonBody, withSession } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

// A command as the signed-in person (or as nobody, for set-up and registration). The actor comes from the session
// cookie. The answer carries the new state, so the browser needs no second request.
export async function POST(req: Request) {
  try {
    const b = backend();
    const body = await jsonBody(req);
    const actor = actorOf(req, b);
    const out = await dispatchCommand(b, actor, String(body.name ?? ""), body.input, ipOf(req));
    const state = await readState(b, out.issued?.actor ?? actor);
    const res = NextResponse.json({ result: out.result, rev: out.rev, state });
    return out.issued ? withSession(res, out.issued.token) : (res.headers.set("Cache-Control", "no-store"), res);
  } catch (e) {
    return errorResponse(e);
  }
}

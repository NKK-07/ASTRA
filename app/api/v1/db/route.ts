import { NextResponse } from "next/server";
import { readState } from "@/lib/server/backend";
import { actorOf, backend, errorResponse } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

// The document the browser may hold, plus the session it is signed in with.
export async function GET(req: Request) {
  try {
    const b = backend();
    return NextResponse.json(await readState(b, actorOf(req, b)), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}

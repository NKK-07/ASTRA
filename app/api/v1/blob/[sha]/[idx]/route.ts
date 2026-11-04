import { NextResponse } from "next/server";
import { uploadChunk } from "@/lib/server/backend";
import { actorOf, backend, errorResponse, ipOf } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

// One piece (at most about 4 MB) of an upload. The body is the raw bytes.
export async function PUT(req: Request, { params }: { params: { sha: string; idx: string } }) {
  try {
    const b = backend();
    const bytes = new Uint8Array(await req.arrayBuffer());
    await uploadChunk(b, actorOf(req, b), ipOf(req), params.sha, Number(params.idx), bytes);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}

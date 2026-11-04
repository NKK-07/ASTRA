import { NextResponse } from "next/server";
import { finishUpload, openBlob } from "@/lib/server/backend";
import { contextFromQuery } from "@/lib/server/blobAccess";
import { actorOf, backend, errorResponse, jsonBody } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

// Closes an upload: the server hashes the pieces and keeps the file only if the fingerprint matches.
export async function POST(req: Request, { params }: { params: { sha: string } }) {
  try {
    const b = backend();
    const body = await jsonBody(req);
    const m = await finishUpload(b, params.sha, body);
    return NextResponse.json({ sha256: m.sha256, size: m.size }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}

// The file's bytes, after the same access check the interface uses (see lib/server/blobAccess.ts).
// Always sent as an opaque download: the browser decides how to show it, never the server's type.
export async function GET(req: Request, { params }: { params: { sha: string } }) {
  try {
    const b = backend();
    const context = contextFromQuery(new URL(req.url).searchParams);
    const { meta, store } = await openBlob(b, actorOf(req, b), params.sha, context);
    let next = 0;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (next >= meta.parts) { controller.close(); return; }
        const piece = await store.chunk(meta.sha256, next++);
        if (!piece) { controller.error(new Error("A piece of the file is missing.")); return; }
        controller.enqueue(piece);
      }
    });
    return new Response(body, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(meta.size),
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "attachment",
        "Cache-Control": "private, no-store",
        "X-File-Mime": meta.mime
      }
    });
  } catch (e) {
    return errorResponse(e);
  }
}

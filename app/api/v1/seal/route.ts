import { NextResponse } from "next/server";
import { sealCanonical, SealingNotConfiguredError } from "@/lib/server/sealService";
import { sealingEnabled } from "@/lib/server/registry";
import { parseCanonicalV2 } from "@/lib/server/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Signs a canonical trial record (v2). Files never leave the browser; only names, sizes and SHA-256 hashes do.
export async function POST(req: Request) {
  if (!sealingEnabled()) return NextResponse.json({ error: "sealing_not_configured" }, { status: 503 });
  const body = await req.json().catch(() => null);
  const record = parseCanonicalV2(body?.record);
  if (!record) return NextResponse.json({ error: "invalid_record" }, { status: 400 });
  try {
    return NextResponse.json(await sealCanonical(record));
  } catch (e) {
    if (e instanceof SealingNotConfiguredError) return NextResponse.json({ error: "sealing_not_configured" }, { status: 503 });
    throw e;
  }
}

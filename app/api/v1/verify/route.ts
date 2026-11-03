import { NextResponse } from "next/server";
import { verifySeal } from "@/lib/server/sealService";
import { parseCanonicalV2, parseSeal } from "@/lib/server/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Verifies a seal against the key registry only. Any public key sent in the request is ignored.
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const record = parseCanonicalV2(body?.record);
  const seal = parseSeal(body?.seal);
  if (!record || !seal) return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  return NextResponse.json(await verifySeal(record, seal));
}

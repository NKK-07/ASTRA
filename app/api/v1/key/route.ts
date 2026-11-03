import { NextResponse } from "next/server";
import { registry, sealingEnabled } from "@/lib/server/registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ algorithm: "Ed25519", sealingEnabled: sealingEnabled(), keys: registry() });
}

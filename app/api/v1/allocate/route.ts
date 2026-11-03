import { NextResponse } from "next/server";
import { allocate } from "@/lib/core/scheduler";
import { parseAllocateInput } from "@/lib/server/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Runs the deterministic allocation for API consumers (the app computes it in the browser).
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const input = parseAllocateInput(body);
  if (!input) return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  return NextResponse.json(allocate(input.window, input.requests, input.rule, input.asOf, input.excluded));
}

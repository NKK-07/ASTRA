import { NextResponse } from "next/server";
import { chooseOrganisation, signIn } from "@/lib/server/backend";
import { actorOf, backend, errorResponse, ipOf, jsonBody, withSession } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

// Sign in with email and passcode. Sets the session cookie.
export async function POST(req: Request) {
  try {
    const b = backend();
    const body = await jsonBody(req);
    const r = await signIn(b, body.email, body.passcode, ipOf(req));
    return withSession(NextResponse.json({ session: r.actor, mustChangePasscode: r.mustChangePasscode }), r.token);
  } catch (e) {
    return errorResponse(e);
  }
}

// Act for another organisation of the same account.
export async function PUT(req: Request) {
  try {
    const b = backend();
    const body = await jsonBody(req);
    const r = await chooseOrganisation(b, actorOf(req, b), body.orgId);
    return withSession(NextResponse.json({ session: r.actor }), r.token);
  } catch (e) {
    return errorResponse(e);
  }
}

// Sign out. The browser records the audit entry first (recordSignOut), then calls this.
export async function DELETE() {
  return withSession(NextResponse.json({ session: null }), null);
}

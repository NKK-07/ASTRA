// Calls POST /api/v1/verify for a sealed-record file. A failure of any kind is "not checked": it never becomes a verdict
// (docs/plan.md M4-10, DES-37). The record is sent exactly as it was read from the file.
import { UNREACHABLE_MESSAGE, WRONG_FORMAT_MESSAGE, isVerifyResult, type SealedRecordFile } from "../core/verdict";
import type { VerifyResult } from "../core/seal";

export type VerifyOutcome = { kind: "verdict"; result: VerifyResult } | { kind: "not_checked"; message: string };

export async function verifyWithServer(file: Pick<SealedRecordFile, "record" | "seal">, fetchImpl: typeof fetch = fetch): Promise<VerifyOutcome> {
  try {
    const res = await fetchImpl("/api/v1/verify", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ record: file.record, seal: file.seal })
    });
    if (res.status === 400) return { kind: "not_checked", message: WRONG_FORMAT_MESSAGE };
    if (!res.ok) return { kind: "not_checked", message: UNREACHABLE_MESSAGE };
    const body: unknown = await res.json();
    if (!isVerifyResult(body)) return { kind: "not_checked", message: UNREACHABLE_MESSAGE };
    return { kind: "verdict", result: body };
  } catch {
    return { kind: "not_checked", message: UNREACHABLE_MESSAGE };
  }
}

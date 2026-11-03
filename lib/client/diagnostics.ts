// In-memory record of the last 50 failures, for "Export diagnostics" on /admin. No personal data: only when, which
// command and which error code. Lost on reload by design.
export interface DiagnosticEntry { at: string; command: string; code: string }

export const DIAGNOSTICS_LIMIT = 50;
const buffer: DiagnosticEntry[] = [];

export function recordDiagnostic(command: string, code: string, at: string = new Date().toISOString()): void {
  buffer.push({ at, command, code });
  if (buffer.length > DIAGNOSTICS_LIMIT) buffer.splice(0, buffer.length - DIAGNOSTICS_LIMIT);
}

/** Oldest first. A copy, so callers cannot change the buffer. */
export function getDiagnostics(): DiagnosticEntry[] {
  return buffer.map((e) => ({ ...e }));
}

export function clearDiagnostics(): void {
  buffer.length = 0;
}

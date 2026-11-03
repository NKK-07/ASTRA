export type DomainErrorCode = "forbidden" | "not_found" | "invalid" | "conflict" | "not_allowed_in_state";

/** A rule of the domain was broken. The message is shown to the person. */
export class DomainError extends Error {
  constructor(public code: DomainErrorCode, message: string) {
    super(message);
    this.name = "DomainError";
  }
}

/** The stored data changed in another tab since this tab loaded it. */
export class StaleError extends Error {
  constructor(message = "This data changed in another tab. The page has been refreshed; please repeat your last action.") {
    super(message);
    this.name = "StaleError";
  }
}

export type AppErrorCode =
  | "storage_full" | "data_clone" | "unexpected"
  | "storage_unavailable" | "close_other_tabs" | "newer_schema" | "migration_failed";

/** An infrastructure failure (storage, cloning). Nothing was saved. */
export class AppError extends Error {
  constructor(public code: AppErrorCode, message: string) {
    super(message);
    this.name = "AppError";
  }
}

export const STORAGE_FULL_MESSAGE = "This browser has no space left for the prototype. Export a backup from Admin, then remove files you no longer need.";

/**
 * Maps whatever a write threw to the error the person sees (plan 2.4). DomainError, StaleError and AppError pass
 * through unchanged; browser storage and clone failures become AppError; anything else is "unexpected".
 */
export function toAppError(e: unknown): Error {
  if (e instanceof DomainError || e instanceof StaleError || e instanceof AppError) return e;
  const name = (e as { name?: string } | null)?.name;
  if (name === "QuotaExceededError") return new AppError("storage_full", STORAGE_FULL_MESSAGE);
  if (name === "DataCloneError") return new AppError("data_clone", "Something went wrong saving this change (code DATA_CLONE). Nothing was saved.");
  return new AppError("unexpected", "Unexpected error (code UNEXPECTED). Nothing was saved.");
}

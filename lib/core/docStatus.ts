// Document status (docs/plan.md 3.3). Computed from the expiry date and today's date; never stored. Pure.
import { addDaysISO, daysBetween } from "./dates";

export type DocStatus = "valid" | "expiring" | "expired" | "no_expiry";

/** A document expiring within this many days is shown as "Expires in n days". */
export const EXPIRY_LEAD_DAYS = 30;

/**
 * No expiry date: "no_expiry". Expiry before today: "expired". Expiry within `leadDays` of today (today included): "expiring".
 * Otherwise "valid". `today` and the expiry date are India calendar dates ("2026-11-03"), compared as text.
 */
export function documentStatus(doc: { expiryDate?: string | null }, today: string, leadDays = EXPIRY_LEAD_DAYS): DocStatus {
  if (!doc.expiryDate) return "no_expiry";
  if (doc.expiryDate < today) return "expired";
  if (doc.expiryDate <= addDaysISO(today, leadDays)) return "expiring";
  return "valid";
}

/** Whole days from today to the expiry date (0 = expires today, negative = already expired); null without an expiry date. */
export function daysToExpiry(doc: { expiryDate?: string | null }, today: string): number | null {
  return doc.expiryDate ? daysBetween(today, doc.expiryDate) : null;
}

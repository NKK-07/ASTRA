// "First time here": the firm has no sealed trial record at this facility. One definition for the whole app.
import { istDate } from "../core/dates";
import type { Db, ISODate, Id } from "./types";

/**
 * True when the firm has no record sealed at the facility. With `before` (an India calendar date), only records
 * sealed on an earlier date count, so an allocation run as of a date is not changed by later seals.
 */
export function isFirstTimeAt(db: Db, firmId: Id, facilityId: Id, before?: ISODate): boolean {
  return !db.records.some((r) => {
    if (r.firmId !== firmId || r.facilityId !== facilityId || !r.seal) return false;
    return before === undefined || istDate(r.seal.signedAt) < before;
  });
}

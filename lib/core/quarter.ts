import { addDaysISO, isISODate } from "./dates";

// Indian financial year: 1 April to 31 March. Q1 = Apr-Jun, Q2 = Jul-Sep, Q3 = Oct-Dec, Q4 = Jan-Mar.

export interface FyQuarter {
  fy: string;        // "2026-27"
  q: 1 | 2 | 3 | 4;
  label: string;     // "Q4 FY2026-27 (Jan–Mar 2027)"
  start: string;     // first day, "2027-01-01"
  end: string;       // last day, "2027-03-31"
}

const SPANS: Record<1 | 2 | 3 | 4, { months: string; startMonth: number; endMonth: number; endDay: number }> = {
  1: { months: "Apr–Jun", startMonth: 4, endMonth: 6, endDay: 30 },
  2: { months: "Jul–Sep", startMonth: 7, endMonth: 9, endDay: 30 },
  3: { months: "Oct–Dec", startMonth: 10, endMonth: 12, endDay: 31 },
  4: { months: "Jan–Mar", startMonth: 1, endMonth: 3, endDay: 31 }
};

const pad = (n: number) => String(n).padStart(2, "0");

/** The financial-year quarter containing a calendar date ("YYYY-MM-DD"). */
export function fyQuarterOf(date: string): FyQuarter {
  if (!isISODate(date)) throw new RangeError(`Not a date: ${date}`);
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const fyStart = month >= 4 ? year : year - 1;
  const q = (month >= 4 ? Math.floor((month - 4) / 3) + 1 : 4) as 1 | 2 | 3 | 4;
  const span = SPANS[q];
  const calYear = q === 4 ? fyStart + 1 : fyStart;
  const fy = `${fyStart}-${pad((fyStart + 1) % 100)}`;
  return {
    fy,
    q,
    label: `Q${q} FY${fy} (${span.months} ${calYear})`,
    start: `${calYear}-${pad(span.startMonth)}-01`,
    end: `${calYear}-${pad(span.endMonth)}-${pad(span.endDay)}`
  };
}

/** Short quarter name stored on windows, e.g. "Q4 FY2026-27". */
export function quarterLabel(date: string): string {
  const { q, fy } = fyQuarterOf(date);
  return `Q${q} FY${fy}`;
}

/** True when every date falls in the same financial-year quarter. */
export function inOneQuarter(dates: string[]): boolean {
  if (dates.length === 0) return true;
  const first = fyQuarterOf(dates[0]);
  return dates.every((d) => d >= first.start && d <= first.end);
}

/** The day after a quarter ends: the first day of the next quarter. */
export const nextQuarterStart = (date: string): string => addDaysISO(fyQuarterOf(date).end, 1);

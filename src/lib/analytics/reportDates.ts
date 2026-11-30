// The Accounting report's dates. Receipts count on the business day a payment posts, and the
// server keeps those days in the venue's time zone (America/Detroit; Backend DateRange::businessTimezone,
// Web `michiganTodayKey`) — so "today" is the venue's today, not the phone's. The zone comes from
// lib/date/venueTime (IANA via Intl, so daylight saving is handled — no fixed offset).

import { venueToday } from "../date/venueTime.ts";

export type DatePreset = "today" | "yesterday" | "7d" | "month" | "custom";

/** Date -> "YYYY-MM-DD" from its local calendar fields. */
export function ymd(d: Date): string {
  return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, "0")}-${`${d.getDate()}`.padStart(2, "0")}`;
}

/** The venue's today as "YYYY-MM-DD" — where the report opens. */
export const venueTodayKey = (now: Date = new Date()): string => ymd(venueToday(now));

/** Start/end dates for a quick pick, counted from the venue's today ("Last 7 days" counts today in). */
export function presetDates(preset: Exclude<DatePreset, "custom">, now: Date = new Date()) {
  const today = venueToday(now);
  const shift = (days: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() + days);
    return ymd(d);
  };
  switch (preset) {
    case "today":
      return { start: ymd(today), end: ymd(today) };
    case "yesterday":
      return { start: shift(-1), end: shift(-1) };
    case "7d":
      return { start: shift(-6), end: ymd(today) };
    case "month":
      return {
        start: ymd(new Date(today.getFullYear(), today.getMonth(), 1)),
        end: ymd(today),
      };
  }
}

import type { BreakdownItem } from "../../services/metricsService";

// Client-built breakdown rows (web parity: components/admin/dashboard/breakdowns.ts).

export const percentageOf = (count: number, total: number): number =>
  total > 0 ? Math.round((count / total) * 100) : 0;

/** Rows with their share of the rows' own total; zero rows are dropped. */
export const buildBreakdown = (
  rows: { label: string; count: number }[],
): BreakdownItem[] => {
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  return rows
    .filter((row) => row.count > 0)
    .map((row) => ({
      label: row.label,
      count: row.count,
      percentage: percentageOf(row.count, total),
    }));
};

/**
 * Money that can move both ways — receipts net of refunds (Web `buildMoneyBreakdown`). Each row
 * keeps its signed amount; its share is of everything that moved, |value| / Σ|values|, so a refund
 * still has a length and the shares stay within 0–100. Zero rows are dropped. Refinement on Web: a
 * row whose amount is missing or not a finite number is dropped too (it is unavailable, not zero),
 * so no share can come out NaN or Infinity.
 */
export const buildMoneyBreakdown = (
  rows: { label: string; count: number | null | undefined }[],
): BreakdownItem[] => {
  const known = rows.filter(
    (row): row is { label: string; count: number } =>
      typeof row.count === "number" && Number.isFinite(row.count) && row.count !== 0,
  );
  const moved = known.reduce((sum, row) => sum + Math.abs(row.count), 0);
  return known.map((row) => ({
    label: row.label,
    count: row.count,
    percentage: percentageOf(Math.abs(row.count), moved),
  }));
};

/**
 * The server rows whose status slug (or, on an older payload, label) is one of
 * `keys`, re-percented over just those rows — e.g. confirmed / checked-in /
 * completed out of `packageStatusBreakdown`, without the pending share.
 */
export const rescaleBreakdown = (
  items: BreakdownItem[] | undefined,
  keys: string[],
): BreakdownItem[] => {
  const wanted = keys.map((k) => k.toLowerCase());
  const picked = (items ?? []).filter((item) =>
    wanted.includes(String(item.status ?? item.label).toLowerCase()),
  );
  return buildBreakdown(
    picked.map((item) => ({ label: item.label, count: item.count })),
  );
};

/** Count rows by a label, in first-seen order, as a breakdown. */
export function countBreakdown<T>(
  rows: T[],
  labelOf: (row: T) => string,
): BreakdownItem[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const label = labelOf(row);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return buildBreakdown(
    Array.from(counts, ([label, count]) => ({ label, count })),
  );
}

/** "checked-in" → "Checked-in"; a blank status reads as pending, as on the web. */
export const bookingStatusLabel = (
  status: string | null | undefined,
): string => {
  const raw = String(status || "pending").toLowerCase();
  return raw.charAt(0).toUpperCase() + raw.slice(1);
};

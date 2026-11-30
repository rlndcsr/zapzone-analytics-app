// Receipts by channel (Web Admin 47b70b1, Backend 2bbd0fa DailyReceiptsService). Receipts are the
// payments and refunds counted on the business day they POST — not sales, not what was billed.
// The server decides each payment's channel (Payment::channelFor) and adds every figure up; this
// module only reads and formats them. A value that is missing or not a number is "unavailable" and
// shows as an em dash — never as $0.00, and never replaced by another metric.
// See specs/lite/bang-1126-ws3-receipts-by-channel.md.

export type ReceiptsGroupBy = "location" | "item";

export const DEFAULT_RECEIPTS_GROUP_BY: ReceiptsGroupBy = "location";

export const RECEIPTS_GROUP_BY_OPTIONS: { value: ReceiptsGroupBy; label: string }[] = [
  { value: "location", label: "By location" },
  { value: "item", label: "By item" },
];

export const DAILY_RECEIPTS_EMPTY = "No payments or refunds posted on these dates.";

export const DAILY_RECEIPTS_HINT =
  "Each payment and refund counts on the business day it posts, whatever the visit date.";

/** The three channel columns, in Web's order, with Web's labels and explanations. */
export const RECEIPT_COLUMNS: {
  key: "online" | "inStore" | "unclassified";
  label: string;
  info: string;
}[] = [
  {
    key: "online",
    label: "Online Revenue",
    info: "Online payments posted for the selected business day, less online refunds posted that day. Includes tax and customer fees in those payments.",
  },
  {
    key: "inStore",
    label: "In-Store Collected",
    info: "Cash and venue-terminal payments recorded in ZapZone for the selected business day, less in-store refunds posted that day.",
  },
  {
    key: "unclassified",
    label: "Unclassified Receipts",
    info: "Posted payments and refunds whose collection channel still needs verification.",
  },
];

export type ReceiptAmounts = {
  online: number | null;
  inStore: number | null;
  unclassified: number | null;
  /** The server's own total of the three; never added up here. */
  total: number | null;
};

export type ReceiptRow = ReceiptAmounts & { key: string; label: string; type: string | null };

export type ReceiptDay = { date: string; rows: ReceiptRow[]; totals: ReceiptAmounts };

export type DailyReceipts = {
  groupBy: ReceiptsGroupBy;
  startDate: string;
  endDate: string;
  /** The server's flag: show the Unclassified column only when it says there is something in it. */
  hasUnclassified: boolean;
  days: ReceiptDay[];
  totals: ReceiptAmounts;
};

/** A money figure as the server sends it: a finite JSON number. Anything else is unavailable. */
export function receiptFigure(raw: unknown): number | null {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
}

/** "-$1,234.50" / "$0.00" / "—" — the sign before the symbol, as Web's signed money. */
export function signedMoney(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const negative = value < 0 && Math.abs(value) >= 0.005; // never "-$0.00"
  const text = Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${negative ? "-" : ""}$${text}`;
}

const asRecord = (raw: unknown): Record<string, unknown> | null =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;

function amountsOf(raw: unknown): ReceiptAmounts {
  const r = asRecord(raw) ?? {};
  return {
    online: receiptFigure(r.online),
    inStore: receiptFigure(r.in_store),
    unclassified: receiptFigure(r.unclassified),
    total: receiptFigure(r.total),
  };
}

/**
 * `primary.receipts` from GET /api/accounting-analytics/report. Null when the block is absent or
 * unreadable (an older server, or a malformed reply) — the screen then hides the section rather
 * than show an empty report that reads as "no receipts".
 */
export function mapDailyReceipts(raw: unknown): DailyReceipts | null {
  const r = asRecord(raw);
  if (!r || !Array.isArray(r.days)) return null;
  const groupBy = r.group_by;
  if (groupBy !== "location" && groupBy !== "item") return null;
  const days: ReceiptDay[] = [];
  for (const rawDay of r.days) {
    const day = asRecord(rawDay);
    if (!day || typeof day.date !== "string" || !Array.isArray(day.rows)) return null;
    days.push({
      date: day.date,
      rows: day.rows.map((rawRow, index) => {
        const row = asRecord(rawRow) ?? {};
        return {
          key: typeof row.key === "string" && row.key ? row.key : `row-${index}`,
          label: typeof row.label === "string" && row.label.trim() ? row.label : "—",
          type: typeof row.type === "string" && row.type.trim() ? row.type : null,
          ...amountsOf(row),
        };
      }),
      totals: amountsOf(day.totals),
    });
  }
  return {
    groupBy,
    startDate: typeof r.start_date === "string" ? r.start_date : "",
    endDate: typeof r.end_date === "string" ? r.end_date : "",
    hasUnclassified: r.has_unclassified === true,
    days,
    totals: amountsOf(r.totals),
  };
}

/** The first column's heading for a grouping, as Web labels it. */
export const receiptsRowHeading = (groupBy: ReceiptsGroupBy): string =>
  groupBy === "item" ? "Item" : "Location";

/**
 * Locations by their online revenue, highest first. One whose figure is unavailable goes last —
 * not ranked as if it had taken nothing. Ties keep their order.
 */
export function rankByOnlineRevenue<T extends { onlineRevenue: number | null }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.onlineRevenue == null || b.onlineRevenue == null) {
      return (a.onlineRevenue == null ? 1 : 0) - (b.onlineRevenue == null ? 1 : 0);
    }
    return b.onlineRevenue - a.onlineRevenue;
  });
}

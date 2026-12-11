// Manage Purchases table sorting — the web `/attractions/purchases` table
// (zappoint `AttractionPurchases.tsx` columns + `useAdminTable`), rule for rule.

/** The columns the web marks `sortable`, keyed as the web keys them. */
export type PurchaseSortKey =
  | "customer"
  | "attraction"
  | "quantity"
  | "total"
  | "paid"
  | "paymentMethod"
  | "purchaseDate"
  | "scheduled"
  | "status";

export type PurchaseSort = { key: PurchaseSortKey; direction: "asc" | "desc" } | null;

/** The fields a purchase is sorted on. */
export type SortablePurchase = {
  id: number;
  customerName: string;
  attractionName: string;
  quantity: number;
  totalAmount: number;
  amountPaid: number;
  paymentMethod: string;
  createdAt: string;
  scheduledDate: string | null;
  scheduledTime: string | null;
  status: string;
};

const time = (iso: string): number => new Date(iso || 0).getTime();

/**
 * Each column's web `sortValue`. Payment sorts on the stored method
 * ("authorize.net", "in-store"), not its label; Scheduled on "YYYY-MM-DD time"
 * text, blank when unscheduled — both exactly as the web does.
 */
const SORT_VALUES: Record<PurchaseSortKey, (p: SortablePurchase) => string | number> = {
  customer: (p) => p.customerName,
  attraction: (p) => p.attractionName,
  quantity: (p) => p.quantity,
  total: (p) => p.totalAmount,
  paid: (p) => p.amountPaid,
  paymentMethod: (p) => p.paymentMethod || "",
  purchaseDate: (p) => time(p.createdAt),
  scheduled: (p) =>
    p.scheduledDate ? `${p.scheduledDate.substring(0, 10)} ${p.scheduledTime || ""}` : "",
  status: (p) => p.status,
};

export const isPurchaseSortKey = (key: string): key is PurchaseSortKey =>
  Object.prototype.hasOwnProperty.call(SORT_VALUES, key);

/** Web `compareValues`: numbers by value, anything else as case-insensitive natural text. */
export function compareSortValues(a: string | number, b: string | number): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

/** Web `handleColumnSort`: a new column sorts ascending, then descending, then off. */
export function nextPurchaseSort(current: PurchaseSort, key: PurchaseSortKey): PurchaseSort {
  if (current?.key !== key) return { key, direction: "asc" };
  return current.direction === "asc" ? { key, direction: "desc" } : null;
}

/** A stable sort that never touches the input, whatever the engine's `Array.sort`. */
function stableSort<T>(rows: readonly T[], compare: (a: T, b: T) => number): T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => compare(a.row, b.row) || a.index - b.index)
    .map((entry) => entry.row);
}

/**
 * The rows in the web table's order. The web loads purchases newest id first
 * (`sort_by: id, sort_order: desc`), so that is the order ties keep. With no
 * column chosen the web's `defaultSort` lists the newest purchase date first;
 * otherwise the chosen column decides, ascending or descending.
 */
export function sortPurchases<T extends SortablePurchase>(rows: readonly T[], sort: PurchaseSort): T[] {
  const loaded = stableSort(rows, (a, b) => b.id - a.id);
  if (!sort) return stableSort(loaded, (a, b) => time(b.createdAt) - time(a.createdAt));
  const value = SORT_VALUES[sort.key];
  const direction = sort.direction === "asc" ? 1 : -1;
  return stableSort(loaded, (a, b) => compareSortValues(value(a), value(b)) * direction);
}

// Manage Purchases table sorting — the web `/attractions/purchases` table
// (zappoint `AttractionPurchases.tsx` columns + `useAdminTable`), rule for rule.

import {
  compareSortValues,
  nextColumnSort,
  sortByColumn,
  sortTime,
  stableSort,
  type ColumnSort,
} from "../table/adminSort.ts";

export { compareSortValues };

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

export type PurchaseSort = ColumnSort<PurchaseSortKey>;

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
  purchaseDate: (p) => sortTime(p.createdAt),
  scheduled: (p) =>
    p.scheduledDate ? `${p.scheduledDate.substring(0, 10)} ${p.scheduledTime || ""}` : "",
  status: (p) => p.status,
};

export const isPurchaseSortKey = (key: string): key is PurchaseSortKey =>
  Object.prototype.hasOwnProperty.call(SORT_VALUES, key);

/** Web `handleColumnSort`: a new column sorts ascending, then descending, then off. */
export const nextPurchaseSort = (current: PurchaseSort, key: PurchaseSortKey): PurchaseSort =>
  nextColumnSort(current, key);

/**
 * The rows in the web table's order. The web loads purchases newest id first
 * (`sort_by: id, sort_order: desc`), so that is the order ties keep. With no
 * column chosen the web's `defaultSort` lists the newest purchase date first;
 * otherwise the chosen column decides, ascending or descending.
 */
export function sortPurchases<T extends SortablePurchase>(rows: readonly T[], sort: PurchaseSort): T[] {
  const loaded = stableSort(rows, (a, b) => b.id - a.id);
  return sortByColumn(loaded, sort, SORT_VALUES, (a, b) => sortTime(b.createdAt) - sortTime(a.createdAt));
}

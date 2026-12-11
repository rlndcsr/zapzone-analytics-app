// Fee Supports table sorting — the web `/fee-supports` table (zappoint
// `FeeSupports.tsx` columns + `useAdminTable`), rule for rule.

import {
  nextColumnSort,
  sortByColumn,
  sortTime,
  type ColumnSort,
} from "../table/adminSort.ts";

/** The visible columns the web marks `sortable`; the app keys them as its table does. */
export type FeeSortKey =
  | "feeName"
  | "amount"
  | "calculation"
  | "application"
  | "chargeType"
  | "addOnDeposit"
  | "entityType"
  | "entities"
  | "location"
  | "status";

export type FeeSort = ColumnSort<FeeSortKey>;

/** The fields a fee support is sorted on (a `FeeSupportRow` has them all). */
export type SortableFee = {
  feeName: string;
  feeAmount: number;
  calculationType: string;
  applicationType: string;
  chargeType: string;
  depositFlag: string;
  entityType: string;
  appliesToAll: boolean;
  entityCount: number;
  locationName: string;
  status: string;
  createdAt: string | null;
};

/**
 * Each column's web `sortValue`: the stored values for the type columns
 * ("percentage", "additive", "fee"/"tax", "package"…), the shown words for
 * Add On Deposit and Status, "All Locations" for a company-wide fee, and an
 * "All" rule after every counted one.
 */
const SORT_VALUES: Record<FeeSortKey, (f: SortableFee) => string | number> = {
  feeName: (f) => f.feeName,
  amount: (f) => f.feeAmount,
  calculation: (f) => f.calculationType,
  application: (f) => f.applicationType,
  chargeType: (f) => f.chargeType,
  addOnDeposit: (f) => (f.depositFlag === "deposit" ? "Added on deposit" : "In order total"),
  entityType: (f) => f.entityType,
  entities: (f) => (f.appliesToAll ? Number.MAX_SAFE_INTEGER : f.entityCount),
  location: (f) => f.locationName || "All Locations",
  status: (f) => (f.status === "active" ? "Active" : "Inactive"),
};

export const isFeeSortKey = (key: string): key is FeeSortKey =>
  Object.prototype.hasOwnProperty.call(SORT_VALUES, key);

export const nextFeeSort = (current: FeeSort, key: FeeSortKey): FeeSort => nextColumnSort(current, key);

/**
 * The rows, given in the server's order (fee name A–Z, as the web loads them), in
 * the web table's order: the chosen column, or the web's `defaultSort` — newest
 * created first. Ties keep the server's order.
 */
export function sortFeeSupports<T extends SortableFee>(rows: readonly T[], sort: FeeSort): T[] {
  return sortByColumn(rows, sort, SORT_VALUES, (a, b) => sortTime(b.createdAt) - sortTime(a.createdAt));
}

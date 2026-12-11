// Column sorting shared by the tables that mirror the web admin's `useAdminTable`
// (zappoint `components/admin/table/useAdminTable.ts`), rule for rule.

export type SortDirection = "asc" | "desc";
export type ColumnSort<K extends string> = { key: K; direction: SortDirection } | null;

/** Web `compareValues`: numbers by value, anything else as case-insensitive natural text. */
export function compareSortValues(a: string | number, b: string | number): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

/** Web `handleColumnSort`: a new column sorts ascending, then descending, then off. */
export function nextColumnSort<K extends string>(current: ColumnSort<K>, key: K): ColumnSort<K> {
  if (current?.key !== key) return { key, direction: "asc" };
  return current.direction === "asc" ? { key, direction: "desc" } : null;
}

/** A stable sort that never touches the input, whatever the engine's `Array.sort`. */
export function stableSort<T>(rows: readonly T[], compare: (a: T, b: T) => number): T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => compare(a.row, b.row) || a.index - b.index)
    .map((entry) => entry.row);
}

/**
 * The web table's order for rows in the order they were loaded: the chosen column's
 * `sortValue`, ascending or descending, else the page's `defaultSort`. Ties keep the
 * loaded order, as the browser's stable sort does.
 */
export function sortByColumn<T, K extends string>(
  rows: readonly T[],
  sort: ColumnSort<K>,
  sortValues: Record<K, (row: T) => string | number>,
  defaultSort: (a: T, b: T) => number,
): T[] {
  if (!sort) return stableSort(rows, defaultSort);
  const value = sortValues[sort.key];
  const direction = sort.direction === "asc" ? 1 : -1;
  return stableSort(rows, (a, b) => compareSortValues(value(a), value(b)) * direction);
}

/** `new Date(iso || 0).getTime()`, the web's date sort value. */
export const sortTime = (iso: string | null | undefined): number => new Date(iso || 0).getTime();

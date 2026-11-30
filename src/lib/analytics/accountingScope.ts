export const ALL_LOCATIONS_SCOPE = "all";

export function accountingLocationParam(locationId: number | null): string {
  return locationId === null ? ALL_LOCATIONS_SCOPE : String(locationId);
}

/**
 * The query for GET /api/accounting-analytics/report. `receipts_group_by` (Backend 2bbd0fa,
 * `location` | `item`) rides with the same location, dates, view and category as the rest of the
 * report, so the receipts always cover exactly what the summary does.
 */
export function accountingReportQuery({
  locationId,
  startDate,
  endDate,
  viewMode,
  categoryFilter,
  receiptsGroupBy,
}: {
  locationId: number | null;
  startDate: string;
  endDate?: string;
  viewMode: "booked_on" | "booked_for";
  categoryFilter?: string;
  receiptsGroupBy: "location" | "item";
}): string {
  const qs = new URLSearchParams({
    location_id: accountingLocationParam(locationId),
    start_date: startDate,
    view_mode: viewMode,
  });
  if (endDate) qs.append("end_date", endDate);
  if (categoryFilter) qs.append("category_filter", categoryFilter);
  qs.append("receipts_group_by", receiptsGroupBy);
  return qs.toString();
}

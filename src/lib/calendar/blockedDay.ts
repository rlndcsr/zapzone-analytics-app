import type { ScheduleBlockedPeriod } from "../../services/scheduleWindowService";
import { buildBookingParams, CREATE_BOOKING_PATH } from "../bookings/bookingPrefill.ts";

/**
 * The web day grid's "Blocked on this day" banner (bng-fe
 * BlockedPeriodBanner + utils/blockBookingPath), kept as plain logic so the
 * screens and the tests share one copy.
 */
export type BlockBookingKind = "package" | "space" | "attraction" | "event";

const KIND_ORDER: BlockBookingKind[] = ["package", "space", "attraction", "event"];

export const BLOCK_KIND_LABELS: Record<BlockBookingKind, string> = {
  package: "Book a package inside this block",
  space: "Book a blocked space",
  attraction: "Sell attraction tickets",
  event: "Sell event tickets",
};

/** Which "book inside this block" buttons a day's blocks call for, in the web's order. */
export function blockKindsFor(periods: ScheduleBlockedPeriod[]): BlockBookingKind[] {
  const kinds = new Set<BlockBookingKind>();
  periods.forEach((period) => {
    if (period.scope === "rooms") kinds.add("space");
    else if (period.scope === "attractions") kinds.add("attraction");
    else if (period.scope === "events") kinds.add("event");
    else if (period.scope === "mixed") {
      kinds.add("package");
      kinds.add("space");
    } else kinds.add("package");
  });
  return KIND_ORDER.filter((kind) => kinds.has(kind));
}

/** The one venue every block belongs to, or null when they span several (or none say). */
export function sharedBlockLocationId(periods: ScheduleBlockedPeriod[]): number | null {
  const ids = distinctLocationIds(periods);
  return ids.length === 1 ? ids[0] : null;
}

/** The web names the venue on each line only when the blocks span more than one. */
export function blocksSpanLocations(periods: ScheduleBlockedPeriod[]): boolean {
  return distinctLocationIds(periods).length > 1;
}

function distinctLocationIds(periods: ScheduleBlockedPeriod[]): number[] {
  return Array.from(
    new Set(
      periods
        .map((period) => period.location_id)
        .filter((id): id is number => typeof id === "number"),
    ),
  );
}

/** One banner line: "Group — Scope: Window · Reason · set by Name" (venue first when several). */
export function blockedPeriodLine(
  period: ScheduleBlockedPeriod,
  showLocation: boolean,
): { prefix: string; name: string; detail: string } {
  return {
    prefix: showLocation && period.location_name ? `${period.location_name} · ` : "",
    name: period.group_name || "Blocked",
    detail:
      ` — ${period.scope_label}: ${period.window_label}` +
      (period.reason ? ` · ${period.reason}` : "") +
      (period.set_by?.name ? ` · set by ${period.set_by.name}` : ""),
  };
}

/** Where a banner button goes — the app's routes for the web's blockBookingPath. */
export function blockBookingRoute(
  kind: BlockBookingKind,
  locationId: number | null,
  date: string,
):
  | { pathname: "/bookings/manual-booking" }
  | { pathname: "/attractions/create-purchase" }
  | { pathname: "/events/create-purchase" }
  | { pathname: typeof CREATE_BOOKING_PATH; params: Record<string, string> } {
  if (kind === "space") return { pathname: "/bookings/manual-booking" };
  if (kind === "attraction") return { pathname: "/attractions/create-purchase" };
  if (kind === "event") return { pathname: "/events/create-purchase" };
  return {
    pathname: CREATE_BOOKING_PATH,
    params: buildBookingParams({ locationId, date, minute: Number.NaN }),
  };
}

import type { CalendarBooking } from "../../services/bookingsService";
import { keepKnownSpaces } from "./bookingSpaces.ts";

/** Latest booking date first, then newest id — the order the plain index (booking_date desc) returned. */
export function newestFirst(bookings: CalendarBooking[]): CalendarBooking[] {
  return [...bookings].sort(
    (a, b) => b.date.localeCompare(a.date) || b.id - a.id,
  );
}

/**
 * Apply the `updated_since` change feed to a cached list: deleted ids leave, changed rows replace or
 * join. A changed row with the server's full space set replaces the old one outright; a partial one
 * never shrinks a multi-room booking's known spaces (lib/bookings/bookingSpaces `keepKnownSpaces`).
 */
export function applyBookingChanges(
  cached: CalendarBooking[],
  changed: CalendarBooking[],
  deletedIds: number[],
): CalendarBooking[] {
  if (changed.length === 0 && deletedIds.length === 0) return cached;
  const byId = new Map(cached.map((booking) => [booking.id, booking]));
  for (const id of deletedIds) byId.delete(id);
  for (const booking of changed) byId.set(booking.id, keepKnownSpaces(booking, byId.get(booking.id)));
  return newestFirst([...byId.values()]);
}

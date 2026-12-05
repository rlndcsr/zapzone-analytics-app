/**
 * Booking fee (Requirements PDF 12-03; zapzone-backend@84e1e19, zappoint@78beb5d).
 *
 * A per-location percentage the Backend adds on top of booking-site card payments only.
 * `payments.booking_fee` holds it; `payments.amount` stays the amount before the fee, and the
 * card is charged (or refunded / voided) the amount plus the fee. Staff payers never pay it —
 * the Backend sets it to zero for them — so Mobile only ever *shows* it, never sends one.
 *
 * Every sum here is done in whole cents, the way the Backend's `BookingFee` does it.
 */

const toCents = (value: number): number => Math.round(value * 100);

/**
 * A stored fee as a number: a finite value above zero, or the Backend's `decimal:2` string form
 * ("1.75"). Anything else, including a missing column on an older server, is 0 (no fee).
 */
export function parseBookingFee(value: unknown): number {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^\s*\d+(\.\d+)?\s*$/.test(value)
        ? Number(value)
        : NaN;
  return Number.isFinite(n) && n > 0 ? toCents(n) / 100 : 0;
}

/** Amount plus fee, added in cents (web `withBookingFee`). */
export const withBookingFee = (amount: number, fee: number): number =>
  (toCents(amount) + toCents(fee)) / 100;

/** The small line under an amount, or null when the payment carries no fee (web Payments list). */
export function bookingFeeLine(fee: number, status: string): string | null {
  if (!(fee > 0)) return null;
  const returned = status === "refunded" || status === "voided";
  return returned
    ? `-$${fee.toFixed(2)} booking fee returned`
    : `+$${fee.toFixed(2)} booking fee`;
}

// The per-location booking fee *setting* was removed with Backend 2cb5913 / Web 1857a4d (spec 007,
// US4): fees on online card payments are now "Add on deposit" Fee Supports. Only the display of
// fees already recorded on payments remains here.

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

/** "3.5%" — at most two decimals, no trailing zeros (web `bookingFeePercentLabel`). */
export const bookingFeePercentLabel = (percent: number): string =>
  `${Number((Number(percent) || 0).toFixed(2))}%`;

/* ------------------------------------------------ location setting (company admins) */

/** The Backend's `BookingFee::MAX_PERCENT`. */
export const BOOKING_FEE_MAX_PERCENT = 10;

export const BOOKING_FEE_PERCENT_ERROR =
  "Enter a percentage from 0 to 10, with up to two decimals, for example 3.5.";

const FEE_RE = /^\d{1,2}(\.\d{1,2})?$/;

/** A stored or typed percentage as the field shows it: "0", "3.5", "2.25" (web `feeText`). */
export function bookingFeeText(value: unknown): string {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? String(Number(parsed.toFixed(2))) : "0";
}

/** What the field keeps of a keystroke: digits and the decimal point (web `onChange`). */
export const sanitizeBookingFeeInput = (text: string): string => text.replace(/[^\d.]/g, "");

/**
 * Validate the typed percentage the way the web form does (and the Backend's
 * `numeric|min:0|max:10|decimal:0,2`). Blank means 0, which turns the fee off.
 */
export function validateBookingFeePercent(
  input: string,
): { ok: true; percent: number } | { ok: false; error: string } {
  const text = input.trim() === "" ? "0" : input.trim();
  if (!FEE_RE.test(text) || Number(text) > BOOKING_FEE_MAX_PERCENT) {
    return { ok: false, error: BOOKING_FEE_PERCENT_ERROR };
  }
  return { ok: true, percent: Number(text) };
}

/**
 * Whether a save should send `booking_fee_percent`: only when the value changed, so an
 * unchanged form never asks the Backend for a permission it might refuse (web parity).
 * When the current value could not be loaded, nothing is sent.
 */
export function bookingFeePayload(
  input: string,
  loaded: number | null,
): { booking_fee_percent: number } | null {
  if (loaded === null) return null;
  const result = validateBookingFeePercent(input);
  if (!result.ok) return null;
  return bookingFeeText(result.percent) !== bookingFeeText(loaded)
    ? { booking_fee_percent: result.percent }
    : null;
}

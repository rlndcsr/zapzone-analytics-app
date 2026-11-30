/**
 * The Receipt Number a cashier copies from the card terminal or register
 * receipt when recording a counter payment (spec 005, web 47b70b1).
 *
 * Backend contract (PaymentController::store, 2bbd0fa): `external_reference`
 * is `nullable|string|max:100` — Laravel counts `max` in Unicode code points
 * (mb_strlen) on the value as sent — then trimmed, with empty stored as null.
 * Mobile trims before sending, so what the server measures is the trimmed
 * value; nothing is ever truncated to fit.
 *
 * The receipt number is staff-entered financial reference data: it is sent in
 * the request body and shown on screen, and nowhere else — never in notes, in
 * error reports, in logs or in storage.
 */

export const RECEIPT_NUMBER_MAX_LENGTH = 100;
export const RECEIPT_NUMBER_LABEL = "Receipt Number (Optional)";
export const RECEIPT_NUMBER_PLACEHOLDER = "From the card terminal or register receipt";

/** Characters as the Backend counts them: Unicode code points, not UTF-16 units. */
export function receiptNumberLength(value: string): number {
  return Array.from(value).length;
}

export type ReceiptNumberCheck =
  | { ok: true; value: string | null }
  | { ok: false; length: number };

/** The value that would be sent: trimmed, null when blank, refused when too long. */
export function checkReceiptNumber(raw: string | null | undefined): ReceiptNumberCheck {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return { ok: true, value: null };
  const length = receiptNumberLength(trimmed);
  return length > RECEIPT_NUMBER_MAX_LENGTH
    ? { ok: false, length }
    : { ok: true, value: trimmed };
}

/** The inline message for a value the server would refuse, or null when it is fine. */
export function receiptNumberError(raw: string | null | undefined): string | null {
  const check = checkReceiptNumber(raw);
  return check.ok
    ? null
    : `Receipt Number must be ${RECEIPT_NUMBER_MAX_LENGTH} characters or fewer (it has ${check.length}).`;
}

/**
 * The request fragment for a typed value. Empty when the field is hidden or
 * blank. A value over the limit is a caller bug — screens refuse to submit it —
 * so it throws rather than silently dropping or truncating what staff typed.
 */
export function receiptNumberPayload(
  raw: string | null | undefined,
  shown: boolean,
): { external_reference?: string } {
  if (!shown) return {};
  const check = checkReceiptNumber(raw);
  if (!check.ok) {
    throw new RangeError("Receipt number exceeds the maximum length");
  }
  return check.value ? { external_reference: check.value } : {};
}

/** A payment's stored receipt number for display, or null when it has none. */
export function receiptNumberOf(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

/* ------------------------------------------------------------------ CSV -- */

const FORMULA_TRIGGERS = new Set(["=", "+", "-", "@"]);

/** Whitespace and control characters a spreadsheet may skip before deciding a cell is a formula. */
function skippedBeforeFormula(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  return (
    /\s/.test(ch) ||
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0xfeff
  );
}

/**
 * A Receipt # cell a spreadsheet reads as text: an apostrophe goes in front of
 * a value that starts with a tab or carriage return, or whose first character
 * after any leading whitespace/control characters is `=`, `+`, `-` or `@`
 * (OWASP CSV injection). Export only — the stored, shown and searched value is
 * never changed.
 */
export function csvSafeCell(value: string): string {
  if (value.startsWith("\t") || value.startsWith("\r")) return `'${value}`;
  for (const ch of value) {
    if (skippedBeforeFormula(ch)) continue;
    return FORMULA_TRIGGERS.has(ch) ? `'${value}` : value;
  }
  return value;
}

/**
 * The Payments CSV's per-cell quoting, moved verbatim from payments.tsx so it
 * can be tested: every cell quoted, inner quotes doubled — which keeps commas
 * and line breaks inside the cell.
 */
export function quoteCsvCell(v: unknown): string {
  return `"${String(v ?? "").replace(/"/g, '""')}"`;
}

/* --------------------------------------------------------- request bodies -- */
// Each builder reproduces its flow's b738211 body exactly and appends
// `external_reference` last, only when a receipt is given.

const withReceipt = (externalReference: string | null | undefined) =>
  externalReference ? { external_reference: externalReference } : {};

export type BookingPaymentBodyParams = {
  bookingId: number;
  amount: number;
  locationId: number | null;
  customerId: number | null;
  method?: "in-store" | "authorize.net";
  notes?: string | null;
  referenceNumber?: string | null;
  /** Already checked and trimmed ({@link checkReceiptNumber}); null/absent = not sent. */
  externalReference?: string | null;
};

/** POST /api/payments body for a booking (Process Payment, check-in, create and manual booking). */
export function bookingPaymentBody(params: BookingPaymentBodyParams) {
  const method = params.method ?? "in-store";
  const defaultNote = params.referenceNumber
    ? `${method === "in-store" ? "In-store" : "Authorize.net"} payment for booking ${params.referenceNumber}`
    : "Recorded from analytics app";
  return {
    payable_id: params.bookingId,
    payable_type: "booking" as const,
    customer_id: params.customerId ?? undefined,
    location_id: params.locationId ?? undefined,
    amount: params.amount,
    currency: "USD" as const,
    method,
    status: "completed" as const,
    notes: params.notes?.trim() || defaultNote,
    ...withReceipt(params.externalReference),
  };
}

/** The counter-payment input a ticket-order flow passes to `recordPayment`. */
export type TicketOrderPaymentInput = {
  payable_id: number;
  payable_type: "ticket_order";
  amount: number;
  method: "cash" | "in-store";
  status?: "pending" | "completed";
  location_id?: number;
  customer_id?: number;
  notes?: string;
  external_reference?: string;
};

/** `recordPayment`'s body: the defaults, then the input (b738211 spread order). */
export function ticketOrderPaymentBody(input: TicketOrderPaymentInput) {
  return { currency: "USD" as const, status: "completed" as const, ...input };
}

/** The cash leg of a new bulk order (Create Purchase, order mode). */
export function orderCashPaymentInput(params: {
  orderId: number;
  amount: number;
  locationId: number;
  customerId: number | null;
  referenceNumber: string;
  externalReference?: string | null;
}): TicketOrderPaymentInput {
  return {
    payable_id: params.orderId,
    payable_type: "ticket_order",
    amount: params.amount,
    method: "in-store",
    status: "completed",
    location_id: params.locationId,
    customer_id: params.customerId ?? undefined,
    notes: `Collected at creation for order ${params.referenceNumber}`,
    ...withReceipt(params.externalReference),
  };
}

/** The remaining balance collected at the venue (ticket order details). */
export function orderVenuePaymentInput(params: {
  orderId: number;
  amount: number;
  locationId: number;
  referenceNumber: string;
  externalReference?: string | null;
}): TicketOrderPaymentInput {
  return {
    payable_id: params.orderId,
    payable_type: "ticket_order",
    amount: params.amount,
    method: "in-store",
    status: "completed",
    location_id: params.locationId,
    notes: `Venue payment for order ${params.referenceNumber}`,
    ...withReceipt(params.externalReference),
  };
}

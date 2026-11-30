import type { ClientErrorReport } from "./errorReporting";

/**
 * What a failed API call reports to POST /api/client-errors (spec 005, F4).
 * The Backend writes these reports to its log, so a request whose body carries
 * a staff-entered receipt number must not have the server's reply forwarded:
 * the duplicate-receipt refusal quotes the receipt number verbatim, and other
 * replies may too. Those requests report only the status and the names of the
 * request fields the server refused — both from fixed allowlists, never text the
 * server chose. Every other request reports exactly what it did before.
 *
 * No value scrubbing: the message is replaced, never searched.
 */

export const DUPLICATE_RECEIPT_REPORT = "Duplicate receipt refused";

/** The fields POST /api/payments validates (PaymentController::store, 2bbd0fa). */
const PAYMENT_REQUEST_FIELDS = new Set([
  "payable_id",
  "payable_type",
  "booking_id",
  "attraction_purchase_id",
  "event_purchase_id",
  "customer_id",
  "amount",
  "currency",
  "method",
  "status",
  "notes",
  "payment_id",
  "location_id",
  "signature_image",
  "terms_accepted",
  "external_reference",
]);

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * @param redact  The request carries sensitive reference data
 *                (`apiRequest`'s `redactErrorReport`).
 */
export function clientErrorReportMessage(
  status: number,
  data: unknown,
  redact: boolean,
): string {
  const body = isObject(data) ? data : null;

  // A safety net for every request: this reply always quotes the receipt.
  if (body?.error_code === "DUPLICATE_RECEIPT") return DUPLICATE_RECEIPT_REPORT;

  if (!redact) {
    // Unchanged from b738211.
    return (
      (typeof body?.message === "string" && body.message) ||
      `Request failed with status ${status}`
    );
  }

  // Only a fixed field name can appear: a server-chosen key (or error code)
  // could itself be a receipt number, whatever its shape.
  const fields = isObject(body?.errors)
    ? Object.keys(body.errors).filter((f) => PAYMENT_REQUEST_FIELDS.has(f))
    : [];
  const detail = fields.length ? `; fields ${fields.join(", ")}` : "";
  return `Payment recording refused (status ${Math.trunc(status)}${detail})`;
}

/** The whole report for a non-2xx reply — exactly what `apiRequest` sends. */
export function apiFailureReport(input: {
  status: number;
  data: unknown;
  method: string;
  path: string;
  requestId: string | null;
  redact: boolean;
}): ClientErrorReport {
  return {
    kind: "api",
    status: input.status,
    message: clientErrorReportMessage(input.status, input.data, input.redact),
    action: `${input.method} ${input.path.split("?")[0]}`,
    requestId: input.requestId,
  };
}

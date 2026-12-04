import { ApiError, apiRequest, apiUrl } from "../lib/api";
import { fetchAllPages, uniqueById } from "../lib/fetchAllPages";
import { parseBookingFee } from "../lib/payments/bookingFee";
import { formatCardLabel } from "../lib/payments/cardLabel";
import { getPaymentErrorMessage } from "../lib/payments/cardUtils";
import {
  chargeFailureNotice,
  chargeUnknownMessage,
  isChargeOutcomeUnknown,
} from "../lib/payments/chargeOutcome";
import { tokenizeCardWithAccept } from "../lib/payments/acceptTokenize";
import { checkoutTokenFor } from "../lib/payments/checkoutTokens";
import { executeRefund } from "../lib/payments/refundFlow";
import type { RefundOutcome } from "../lib/payments/refundOutcome";
import {
  receiptNumberOf,
  ticketOrderPaymentBody,
  type TicketOrderPaymentInput,
} from "../lib/payments/receiptNumber";
import {
  type GuardedOutcome,
  recordKey,
  recordWithGuard,
} from "../lib/payments/recordingGuard";
import type {
  RecordablePayable,
  RecordingFailure,
  RecordingReply,
} from "../lib/payments/recordingOutcome";
import { getToken } from "../lib/session";

/** Payment lifecycle status (backend `status` column). */
export type PaymentStatus =
  | "completed"
  | "pending"
  | "refunded"
  | "voided"
  | "failed"
  | string;

/** Flattened payment row backing the Payments list. */
export type PaymentRow = {
  id: number;
  /** Gateway transaction reference shown as the TRANSACTION number. */
  reference: string;
  /** The raw gateway `transaction_id` only — null when the row has none. */
  transactionId: string | null;
  /** Booking / event reference number (e.g. "BK2026…"), shown under the type. */
  payableReference: string | null;
  /** "Package Booking" / "Attraction" / "Event" from the payable type. */
  typeLabel: string;
  /** "19 guests" / "Qty: 3" — count phrased for the payable type. */
  countLabel: string | null;
  customerName: string;
  customerEmail: string;
  amount: number;
  /**
   * Booking fee on top of `amount` (Backend 84e1e19 `payments.booking_fee`): charged on a
   * booking-site card payment, returned on its refund / void rows. 0 when none.
   */
  bookingFee: number;
  /** Raw backend `method` ("authorize.net" / "cash" / …) — drives eligibility. */
  method: string;
  methodLabel: string;
  /** "Visa ending in 1234" — null for cash/in-store or a record with no card. */
  cardLabel: string | null;
  status: PaymentStatus;
  statusLabel: string;
  locationId: number | null;
  locationName: string;
  createdAt: string | null;
  /** Set for trashed rows (the DELETED AT column). */
  deletedAt: string | null;
  /** What this payment is for — refund/void/details all need the link. */
  payableId: number | null;
  payableType: string | null;
  notes: string | null;
  paidAt: string | null;
  refundedAt: string | null;
  updatedAt: string | null;
  /** Customer signature captured at checkout (storage path or data URI). */
  signatureImage: string | null;
  /** null when the payment predates terms capture. */
  termsAccepted: boolean | null;
  /** The register/terminal Receipt Number staff entered (`external_reference`); null when none. */
  receiptNumber: string | null;
};

type RawPayable = {
  quantity?: number | null;
  participants?: number | null;
  reference_number?: string | null;
  /** Attraction purchases have no reference number — they carry the gateway id. */
  transaction_id?: string | null;
  /** Ticket orders count their lines, and the tickets across those lines. */
  item_count?: number | null;
  ticket_count?: number | null;
  // Guest-checkout name/email live on the payable when there's no customer record.
  customer_name?: string | null;
  guest_name?: string | null;
  guest_email?: string | null;
} | null;

type RawPayment = {
  id: number;
  transaction_id?: string | null;
  payment_id?: string | null;
  payable_id?: number | null;
  payable_type?: string | null;
  amount?: number | string | null;
  /** Booking fee (Backend 84e1e19); absent on older servers. */
  booking_fee?: number | string | null;
  method?: string | null;
  status?: string | null;
  notes?: string | null;
  signature_image?: string | null;
  terms_accepted?: boolean | null;
  /** Receipt Number (Backend 2bbd0fa); absent on older servers. */
  external_reference?: unknown;
  card_type?: string | null;
  card_last_four?: string | null;
  card_label?: string | null;
  paid_at?: string | null;
  refunded_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  deleted_at?: string | null;
  customer?: {
    first_name?: string | null;
    last_name?: string | null;
    email?: string | null;
  } | null;
  location?: { id?: number; name?: string | null } | null;
  location_id?: number | null;
  // Laravel snake-cases relation keys on serialize; the camelCase spellings are
  // accepted too, so a payload taken straight off the relation still resolves.
  booking?: RawPayable;
  attraction_purchase?: RawPayable;
  attractionPurchase?: RawPayable;
  event_purchase?: RawPayable;
  eventPurchase?: RawPayable;
  /** Multi-item bulk order — one charge covering several ticket lines. */
  ticket_order?: RawPayable;
  ticketOrder?: RawPayable;
};

const TYPE_LABELS: Record<string, string> = {
  booking: "Package Booking",
  attraction_purchase: "Attraction",
  event_purchase: "Event",
  ticket_order: "Bulk Order",
  gift_card: "Gift Card",
};

/**
 * Reduce whatever `payable_type` arrives to one of the five morph-map keys. The
 * backend registers them as "booking" / "attraction_purchase" /
 * "event_purchase" / "ticket_order" / "gift_card", but a payload serialized
 * without the morph map spells them as class names, so match on substrings the
 * way the web's `normalizePayableType` does.
 */
function normalizePayableType(type: string | null | undefined): string | null {
  if (!type) return null;
  const t = type.toLowerCase();
  if (t.includes("ticketorder") || t.includes("ticket_order")) return "ticket_order";
  if (t.includes("attractionpurchase") || t.includes("attraction_purchase")) {
    return "attraction_purchase";
  }
  if (t.includes("eventpurchase") || t.includes("event_purchase")) {
    return "event_purchase";
  }
  if (t.includes("giftcard") || t.includes("gift_card")) return "gift_card";
  if (t.includes("booking")) return "booking";
  return t;
}

/** The relation this payment points at, whichever spelling it arrived in. */
function payableOf(raw: RawPayment, type: string | null): RawPayable {
  switch (type) {
    case "booking":
      return raw.booking ?? null;
    case "attraction_purchase":
      return raw.attraction_purchase ?? raw.attractionPurchase ?? null;
    case "event_purchase":
      return raw.event_purchase ?? raw.eventPurchase ?? null;
    case "ticket_order":
      return raw.ticket_order ?? raw.ticketOrder ?? null;
    default:
      // Unknown type — take whichever relation the payload happens to carry.
      return (
        raw.booking ??
        raw.attraction_purchase ??
        raw.attractionPurchase ??
        raw.event_purchase ??
        raw.eventPurchase ??
        raw.ticket_order ??
        raw.ticketOrder ??
        null
      );
  }
}

/** "1 guest" / "3 guests" — the Type column never reads "1 guests". */
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * The row's own reference, printed above the payable's kind and count. Falls
 * back to "<Kind> #<id>" so a payment whose relation never loaded still names
 * its payable instead of repeating the gateway transaction from the column to
 * its left.
 */
function payableReference(
  type: string | null,
  payable: RawPayable,
  payableId: number | null,
): string | null {
  switch (type) {
    case "booking":
      return (
        payable?.reference_number?.trim() ||
        (payableId ? `Booking #${payableId}` : null)
      );
    case "attraction_purchase":
      // Attraction purchases have no reference number, only the gateway id.
      return (
        payable?.transaction_id?.trim() ||
        (payableId ? `Purchase #${payableId}` : null)
      );
    case "event_purchase":
      return (
        payable?.reference_number?.trim() ||
        (payableId ? `Event #${payableId}` : null)
      );
    case "ticket_order":
      return (
        payable?.reference_number?.trim() ||
        (payableId ? `Order #${payableId}` : null)
      );
    default:
      return payable?.reference_number?.trim() || null;
  }
}

/** Humanize a snake_case / lowercase token into "Title Case". */
function humanize(v: string | null | undefined): string {
  if (!v) return "";
  return v
    .split(/[_\s]+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

/** Map the backend `method` value to its display label. */
function methodLabel(method: string | null | undefined): string {
  if (!method) return "—";
  const m = method.toLowerCase();
  if (m === "authorize_net" || m === "authorizenet" || m === "authorize.net") {
    return "Authorize.Net";
  }
  return humanize(method);
}

/**
 * Phrase the payable's count the way the web's Type column does: bookings show
 * guests, single purchases show a quantity, and a bulk order shows how many
 * lines it holds alongside the tickets those lines add up to.
 */
function countLabel(type: string | null, payable: RawPayable): string | null {
  if (!payable) return null;
  if (type === "booking") {
    return payable.participants != null
      ? plural(payable.participants, "guest")
      : null;
  }
  if (type === "ticket_order") {
    const parts = [
      payable.item_count != null ? plural(payable.item_count, "item") : null,
      payable.ticket_count != null ? plural(payable.ticket_count, "ticket") : null,
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(" · ") : null;
  }
  return payable.quantity != null ? `Qty: ${payable.quantity}` : null;
}

function mapPayment(raw: RawPayment): PaymentRow {
  // `payable_type` decides which relation is the real one: reading "whichever
  // is set" mislabels a bulk order, whose lines can load beside the order.
  const payableType = normalizePayableType(raw.payable_type);
  const payable = payableOf(raw, payableType);
  const payableId = raw.payable_id ?? null;
  // Prefer the linked customer; fall back to the payable's guest name/email for
  // guest checkouts (no customer record) so cards never read "Unknown".
  const customerFull = `${raw.customer?.first_name ?? ""} ${raw.customer?.last_name ?? ""}`.trim();
  const email = raw.customer?.email?.trim() || payable?.guest_email?.trim() || "";
  const name =
    customerFull ||
    payable?.customer_name?.trim() ||
    payable?.guest_name?.trim() ||
    email ||
    "Unknown";
  return {
    id: raw.id,
    reference: raw.transaction_id?.trim() || raw.payment_id?.trim() || `#${raw.id}`,
    transactionId: raw.transaction_id?.trim() || null,
    payableReference: payableReference(payableType, payable, payableId),
    typeLabel:
      TYPE_LABELS[payableType ?? ""] || humanize(payableType) || "Payment",
    countLabel: countLabel(payableType, payable),
    customerName: name,
    customerEmail: email,
    amount: Number(raw.amount ?? 0),
    bookingFee: parseBookingFee(raw.booking_fee),
    method: (raw.method ?? "").toLowerCase(),
    methodLabel: methodLabel(raw.method),
    cardLabel: formatCardLabel(raw.card_type, raw.card_last_four, raw.card_label),
    status: raw.status ?? "pending",
    statusLabel: humanize(raw.status) || "Pending",
    locationId: raw.location?.id ?? raw.location_id ?? null,
    locationName: raw.location?.name?.trim() || "",
    createdAt: raw.created_at ?? null,
    deletedAt: raw.deleted_at ?? null,
    payableId: payableId,
    payableType: payableType,
    notes: raw.notes?.trim() || null,
    paidAt: raw.paid_at ?? null,
    refundedAt: raw.refunded_at ?? null,
    updatedAt: raw.updated_at ?? null,
    signatureImage: raw.signature_image?.trim() || null,
    termsAccepted: raw.terms_accepted ?? null,
    receiptNumber: receiptNumberOf(raw.external_reference),
  };
}

/* ------------------------------------------------- per-row action eligibility */

/** A payment can only be acted on when it is linked to something payable. */
const hasPayable = (p: PaymentRow) => p.payableId != null && !!p.payableType;

/** Gateway refund — settled Authorize.Net charges only (web `canRefund`). */
export function canRefund(p: PaymentRow): boolean {
  return hasPayable(p) && p.status === "completed" && p.method === "authorize.net";
}

/**
 * Void — Authorize.Net only, before settlement. The web treats anything older
 * than two days as settled and hides the action (web `canVoid`).
 */
export function canVoid(p: PaymentRow): boolean {
  if (!hasPayable(p)) return false;
  if (p.status !== "completed" && p.status !== "pending") return false;
  if (p.method !== "authorize.net") return false;
  const when = p.paidAt ?? p.createdAt;
  if (when) {
    const twoDaysMs = 2 * 24 * 60 * 60 * 1000;
    if (Date.now() - new Date(when).getTime() > twoDaysMs) return false;
  }
  return true;
}

/** Manual refund — cash / in-store / card, recorded without a gateway call. */
export function canManualRefund(p: PaymentRow): boolean {
  return (
    hasPayable(p) &&
    p.status === "completed" &&
    ["in-store", "cash", "card"].includes(p.method)
  );
}

/** Refund/void bookkeeping rows the backend writes alongside the original. */
export function isRefundRecord(p: PaymentRow): boolean {
  return p.status === "refunded" && !!p.notes?.includes("Refund from Payment #");
}

export function isVoidRecord(p: PaymentRow): boolean {
  return p.status === "voided" && !!p.notes?.includes("Void of Payment #");
}

/** "#123" out of "Refund from Payment #123" / "Void of Payment #123". */
export function originalPaymentId(notes: string | null): string | null {
  const match = notes?.match(/(?:Refund from|Void of) Payment #(\d+)/);
  return match ? match[1] : null;
}

function looksLikePayment(v: unknown): v is RawPayment {
  return !!v && typeof v === "object" && typeof (v as { id?: unknown }).id === "number";
}

// GET /api/payments returns { success, data: { payments: [...], pagination } }.
// The list has no aggregate/summary endpoint and no server-side search, so every
// page is loaded and stats + search + paging are computed client-side (web:
// getAllPayments — id order, so a page boundary can't skip or repeat a row).
const PER_PAGE = 1000;
const MAX_PAGES = 50;

function extractPayments(res: unknown): {
  rows: RawPayment[];
  total: number;
  lastPage: number;
} {
  const root = (res ?? {}) as Record<string, unknown>;
  const data = (root.data ?? {}) as Record<string, unknown>;
  const asArray = (v: unknown): RawPayment[] | null =>
    Array.isArray(v) && (v.length === 0 || looksLikePayment(v[0]))
      ? (v as RawPayment[])
      : null;

  const rows =
    asArray(data.payments) ?? asArray(data.data) ?? asArray(root.data) ?? asArray(res) ?? [];
  const pagination = (data.pagination ?? {}) as Record<string, unknown>;
  const total = typeof pagination.total === "number" ? pagination.total : rows.length;
  const lastPage =
    typeof pagination.last_page === "number" ? pagination.last_page : 1;
  return { rows, total, lastPage };
}

export type PaymentList = { rows: PaymentRow[]; total: number };

/** Every page of a payments index, newest id first, each row once. */
async function fetchEveryPayment(
  token: string,
  path: string,
  locationId?: number | null,
): Promise<PaymentList> {
  let total = 0;
  // Web parity: the web sends the workspace location as `location_id`, so the
  // backend returns only that location's rows (and the stat cards follow).
  const scope = locationId != null ? `&location_id=${locationId}` : "";
  const rows = await fetchAllPages<RawPayment>(
    async (page) => {
      const res = await apiRequest<unknown>(
        `${path}?sort_by=id&sort_order=desc&per_page=${PER_PAGE}&page=${page}${scope}`,
        { token },
      );
      const extracted = extractPayments(res);
      if (page === 1) total = extracted.total;
      return { items: extracted.rows, lastPage: extracted.lastPage };
    },
    { maxPages: MAX_PAGES },
  );
  const unique = uniqueById(rows);
  return { rows: unique.map(mapPayment), total: Math.max(total, unique.length) };
}

/**
 * GET /api/payments — the payment transactions the user can access, scoped to
 * one location when `locationId` is given (null = every location).
 */
export async function fetchPayments(
  token: string,
  locationId?: number | null,
): Promise<PaymentList> {
  return fetchEveryPayment(token, "/api/payments", locationId);
}

/** GET /api/payments filtered to one payable (web `getPayments({payable_*})`). */
export async function fetchPaymentsForPayable(
  token: string,
  payableType: PaymentPayableType,
  payableId: number,
  signal?: AbortSignal,
): Promise<PaymentRow[]> {
  const res = await apiRequest<unknown>(
    `/api/payments?payable_type=${encodeURIComponent(payableType)}&payable_id=${payableId}&per_page=${PER_PAGE}`,
    { token, signal },
  );
  const { rows } = extractPayments(res);
  return rows
    .map(mapPayment)
    .filter((p) => p.payableId === payableId && p.payableType === payableType);
}

/** GET /api/payments/trashed — soft-deleted payments (the "View Deleted" list). */
export async function fetchTrashedPayments(
  token: string,
  locationId?: number | null,
): Promise<PaymentList> {
  const list = await fetchEveryPayment(token, "/api/payments/trashed", locationId);
  // Paged in id order for stability; shown most recently deleted first, as before.
  const deletedAt = (p: PaymentRow) =>
    p.deletedAt ? new Date(p.deletedAt).getTime() || 0 : 0;
  list.rows.sort((a, b) => deletedAt(b) - deletedAt(a) || b.id - a.id);
  return list;
}

/* ------------------------------------------------------------ row actions -- */

/**
 * PATCH /api/payments/{id}/refund — full gateway refund via Authorize.Net.
 * Resolves what actually happened: refunded, voided instead (an unsettled
 * charge), a confirmed failure, or unknown. One request, a 60s budget, and it
 * never throws for an HTTP or transport failure — see lib/payments/refundFlow.
 */
export function refundPayment(token: string, id: number): Promise<RefundOutcome> {
  return executeRefund(apiRequest, token, id);
}

/** PATCH /api/payments/{id}/manual-refund — record a cash / in-store refund. */
export async function manualRefundPayment(
  token: string,
  id: number,
  body: { amount?: number; reason?: string } = {},
): Promise<void> {
  await apiRequest(`/api/payments/${id}/manual-refund`, {
    method: "PATCH",
    token,
    body,
  });
}

/** PATCH /api/payments/{id}/void — cancel an unsettled Authorize.Net charge. */
export async function voidPayment(token: string, id: number): Promise<void> {
  await apiRequest(`/api/payments/${id}/void`, { method: "PATCH", token });
}

/** DELETE /api/payments/{id} — soft delete (restorable from "View Deleted"). */
export async function deletePayment(token: string, id: number): Promise<void> {
  await apiRequest(`/api/payments/${id}`, { method: "DELETE", token });
}

/**
 * Absolute URL for one payment's invoice PDF. `stream` picks the view endpoint
 * (inline) over the download one, matching the web's `getInvoice(id, stream)`.
 * Returns a PDF, so callers fetch it with expo-file-system, not apiRequest.
 */
export function invoiceUrl(paymentId: number, stream = false): string {
  return apiUrl(`/api/payments/${paymentId}/invoice${stream ? "/view" : ""}`);
}

/**
 * Absolute URL for one PDF containing the selected payments' invoices — the
 * endpoint behind the web's "View Selected" / "Download Selected" bulk actions
 * (`exportBulkInvoices`). `view_mode=individual` gives one invoice per page.
 */
export function bulkInvoicesUrl(paymentIds: number[], stream = false): string {
  const qs = new URLSearchParams({ view_mode: "individual" });
  paymentIds.forEach((id) => qs.append("payment_ids[]", String(id)));
  if (stream) qs.append("stream", "true");
  return apiUrl(`/api/payments/invoices/export?${qs.toString()}`);
}

/** PATCH /api/payments/{id}/restore — restore a soft-deleted payment. */
export async function restorePayment(token: string, id: number): Promise<void> {
  await apiRequest(`/api/payments/${id}/restore`, { method: "PATCH", token });
}

/** DELETE /api/payments/{id}/force-delete — permanently delete a payment. */
export async function forceDeletePayment(token: string, id: number): Promise<void> {
  await apiRequest(`/api/payments/${id}/force-delete`, { method: "DELETE", token });
}

/* ------------------------------------------------- card payments (Authorize.Net) */

/** Public Accept.js credentials for a location (web `getAuthorizeNetPublicKey`). */
export type AuthorizeNetPublicKey = {
  apiLoginId: string;
  clientKey: string;
  environment: "sandbox" | "production";
  acceptJsUrl: string;
};

/** Opaque payment nonce the charge endpoint requires (never the raw card). */
export type PaymentOpaqueData = {
  dataDescriptor: string;
  dataValue: string;
};

/** Payable kinds accepted by POST /api/payments/charge (web `PAYMENT_TYPE`). */
export const PAYMENT_TYPE = {
  BOOKING: "booking",
  ATTRACTION_PURCHASE: "attraction_purchase",
  EVENT_PURCHASE: "event_purchase",
  /** A multi-item ticket order — one charge covers all of its lines. */
  TICKET_ORDER: "ticket_order",
} as const;

export type PaymentPayableType =
  (typeof PAYMENT_TYPE)[keyof typeof PAYMENT_TYPE];

/** POST /api/payments/charge body (mirrors the web `PaymentChargeRequest`). */
export type PaymentChargeRequest = {
  location_id: number;
  opaqueData: PaymentOpaqueData;
  amount: number;
  order_id?: string;
  customer_id?: number;
  description?: string;
  customer?: {
    first_name?: string;
    last_name?: string;
    email?: string;
    phone?: string;
    address?: string;
    address2?: string;
    city?: string;
    state?: string;
    zip?: string;
    country?: string;
  };
  signature_image?: string;
  terms_accepted?: boolean;
  payable_id?: number;
  payable_type?: PaymentPayableType;
  send_email?: boolean;
  qr_code?: string;
};

export type PaymentChargeResponse = {
  success: boolean;
  message?: string;
  transaction_id?: string;
  auth_code?: string;
  /** False when the charge went through but its receipt email did not. */
  email_sent?: boolean;
};

type PublicKeyResponse = {
  api_login_id?: string;
  client_key?: string;
  environment?: string;
  accept_js_url?: string;
};

/** GET /api/authorize-net/public-key/{locationId} — same endpoint as the web. */
export async function fetchAuthorizeNetPublicKey(
  token: string,
  locationId: number,
  signal?: AbortSignal,
): Promise<AuthorizeNetPublicKey> {
  const res = await apiRequest<PublicKeyResponse>(
    `/api/authorize-net/public-key/${locationId}`,
    { token, signal },
  );
  const environment = res?.environment === "production" ? "production" : "sandbox";
  return {
    apiLoginId: res?.api_login_id ?? "",
    clientKey: res?.client_key ?? "",
    environment,
    acceptJsUrl:
      res?.accept_js_url ??
      (environment === "production"
        ? "https://js.authorize.net/v1/Accept.js"
        : "https://jstest.authorize.net/v1/Accept.js"),
  };
}

export type CardData = {
  cardNumber: string;
  month: string;
  year: string;
  cardCode: string;
};

/**
 * Turns card data into Authorize.Net opaque data — the mobile counterpart of
 * the web's `window.Accept.dispatchData`. Delegates to the Accept endpoint the
 * same way Authorize.Net's own mobile SDKs do; the card number goes device →
 * Authorize.Net and never reaches the ZapZone backend.
 */
export async function tokenizeCard(
  cardData: CardData,
  credentials: AuthorizeNetPublicKey,
): Promise<PaymentOpaqueData> {
  return tokenizeCardWithAccept(cardData, credentials);
}

/**
 * A charge round-trips through Authorize.Net, so it routinely outruns the
 * default 15s budget. The web uses axios with no timeout at all; this is
 * generous enough to behave the same without hanging forever.
 */
const CHARGE_TIMEOUT_MS = 60000;

/** POST /api/payments/charge — charges an already-tokenized card. */
export async function chargePayment(
  token: string,
  body: PaymentChargeRequest,
): Promise<PaymentChargeResponse> {
  // the token the create returned, so the server knows this checkout made the record
  const checkoutToken =
    body.payable_type && body.payable_id
      ? checkoutTokenFor(body.payable_type, body.payable_id)
      : undefined;
  return apiRequest<PaymentChargeResponse>("/api/payments/charge", {
    method: "POST",
    token,
    body: checkoutToken ? { ...body, checkout_token: checkoutToken } : body,
    timeoutMs: CHARGE_TIMEOUT_MS,
  });
}

/**
 * Whether a thrown charge failure leaves the outcome genuinely unknown (web
 * `PaymentOutcomeUnknownError`).
 *
 * Tokenization errors and most HTTP rejections prove no money moved: the first
 * never reaches our backend, the second was refused before or by the gateway.
 * Three answers are different — a transport failure (`ApiError.status === 0`,
 * a timeout or dropped connection), a 502/504 from a proxy, and a 409
 * CHARGE_IN_PROGRESS while another charge for the same record is still
 * running. The card may have been charged in each, so rolling back could delete
 * a record the customer actually paid for: callers must keep it and tell the
 * operator to verify. See `lib/payments/chargeOutcome`.
 */
export function chargeOutcomeUnknown(err: unknown): boolean {
  return err instanceof ApiError && isChargeOutcomeUnknown(err.status, err.body);
}

/**
 * The alert after a charge failure the record was rolled back for. The server's
 * own words are shown as they are; see `chargeFailureNotice`.
 */
export function chargeFailureMessage(
  err: unknown,
  subject: "booking" | "purchase" | "order",
): string {
  return chargeFailureNotice(
    getPaymentErrorMessage(err),
    err instanceof ApiError && err.status > 0 ? err.message : null,
    subject,
  );
}

export { chargeUnknownMessage };

/**
 * Tokenize then charge — the mobile equivalent of the web's
 * `PaymentService.processCardPayment`, so every screen runs the two legs in the
 * same order with the same payload.
 *
 * A resolved response with `success: false` means the gateway declined; callers
 * roll back the record they created, exactly as the web does. A thrown error
 * usually means the same, EXCEPT when {@link chargeOutcomeUnknown} holds — see
 * that function for why those must not be rolled back.
 */
export async function processCardPayment(
  token: string,
  cardData: CardData,
  credentials: AuthorizeNetPublicKey,
  payment: Omit<PaymentChargeRequest, "opaqueData">,
): Promise<PaymentChargeResponse> {
  const opaqueData = await tokenizeCard(cardData, credentials);
  return chargePayment(token, { ...payment, opaqueData });
}

/**
 * The web's post-decline copy: it maps the gateway message to a reason and
 * always states that the record was cancelled and no charge was made, so the
 * operator knows not to retry against a half-created booking/purchase.
 *
 * @param message  Raw `message` from the failed charge response.
 * @param subject  What was rolled back — "purchase" or "booking".
 */
export function declineMessage(
  message: string | undefined,
  subject: "purchase" | "booking",
): string {
  const raw = (message ?? "").toLowerCase();
  const cancelled = `The ${subject} has been cancelled and no charges were made.`;
  if (raw.includes("declin"))
    return `Your card was declined. ${cancelled} Please check the card details or try a different card.`;
  if (raw.includes("insufficient"))
    return `Insufficient funds on the card. ${cancelled} Please try a different card or payment method.`;
  if (raw.includes("expired") || raw.includes("expiration"))
    return `The card appears to be expired. ${cancelled} Please use a different card.`;
  if (raw.includes("cvv") || raw.includes("security code"))
    return `Invalid security code (CVV). ${cancelled} Please check the code on the card and try again.`;
  return `Payment could not be processed. ${cancelled} Please check the card details and try again.`;
}

/**
 * POST /api/payments body for money taken at the counter on a ticket order
 * (web `createPayment`); built by lib/payments/receiptNumber's
 * `orderCashPaymentInput` / `orderVenuePaymentInput`.
 */
export type RecordPaymentInput = TicketOrderPaymentInput;

/**
 * POST /api/payments — records a payment the gateway was not involved in, which
 * is how an in-store ticket order gets its money booked against it. Distinct
 * from {@link chargePayment}: nothing is tokenized and nothing is charged, the
 * row simply states what was collected.
 *
 * Resolves the reply body for the caller to classify; a failure is reported
 * without the server's message, which can quote the receipt number back.
 */
export async function recordPayment(
  token: string,
  input: RecordPaymentInput,
): Promise<RecordingReply> {
  let status: number | null = null;
  const body = await apiRequest<unknown>("/api/payments", {
    method: "POST",
    token,
    body: ticketOrderPaymentBody(input),
    redactErrorReport: true,
    onSuccessStatus: (s) => {
      status = s;
    },
  });
  return { status, body };
}

/** An `apiRequest` failure as the recording classifier sees it (null = not an API failure). */
export function describeRecordingError(err: unknown): RecordingFailure {
  if (!(err instanceof ApiError)) return null;
  // On a transport failure `body` holds the original exception, not a reply.
  return { status: err.status, body: err.status === 0 ? undefined : err.body };
}

/**
 * Records one counter payment through the shared guard (spec 005, F3): one
 * attempt per booking/order per session, an unconfirmed earlier attempt must be
 * acknowledged first, and a reply that lands after a sign-out or account
 * switch is "stale". Never throws and never retries — `send` is called at most
 * once.
 */
export function recordPaymentGuarded(params: {
  token: string;
  payableType: RecordablePayable;
  payableId: number;
  amount: number;
  /** The checked, trimmed receipt number being sent, or null. */
  receipt: string | null;
  acknowledgedUnconfirmed?: boolean;
  send: () => Promise<RecordingReply>;
}): Promise<GuardedOutcome> {
  const key = recordKey(params.payableType, params.payableId);
  if (key === null) {
    // Nothing is sent for a record without a valid id, so nothing was recorded.
    return Promise.resolve({
      kind: "rejected",
      reason: "This record couldn't be identified, so the payment was not sent.",
    });
  }
  const { token } = params;
  return recordWithGuard({
    owner: token,
    key,
    expected: {
      payableType: params.payableType,
      payableId: params.payableId,
      amount: params.amount,
      method: "in-store",
      receipt: params.receipt,
    },
    acknowledgedUnconfirmed: params.acknowledgedUnconfirmed,
    send: params.send,
    describeError: describeRecordingError,
    isOwnerCurrent: () => getToken() === token,
  });
}

/** Filters for the Package Invoices PDF export. */
export type PackageInvoiceParams = {
  packageId: number;
  startDate?: string;
  endDate?: string;
  status?: string;
  /** true → stream (view in browser); false/omitted → download attachment. */
  stream?: boolean;
};

/**
 * Absolute URL for GET /api/payments/package-invoices/export. The endpoint
 * returns a PDF stream, so callers download it with an Authorization header
 * (via expo-file-system) rather than {@link apiRequest}'s JSON handling.
 */
export function packageInvoicesUrl(params: PackageInvoiceParams): string {
  const qs = new URLSearchParams({ package_id: String(params.packageId) });
  if (params.startDate) qs.append("start_date", params.startDate);
  if (params.endDate) qs.append("end_date", params.endDate);
  if (params.status && params.status !== "all") qs.append("status", params.status);
  if (params.stream) qs.append("stream", "true");
  return apiUrl(`/api/payments/package-invoices/export?${qs.toString()}`);
}

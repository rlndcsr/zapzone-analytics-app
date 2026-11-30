import { ApiError, apiRequest } from "../lib/api";
import { cardLabelFromPayments, type CardBearingPayment } from "../lib/payments/cardLabel";
import { feeSupportIdOf } from "../lib/pricing/appliedFeeIdentity";
import { checkoutTokenBody, rememberCheckoutToken } from "../lib/payments/checkoutTokens";
import {
  followUpOf,
  type VisitFollowUpSummary,
} from "../lib/visitFollowUp/visitFollowUp";
import {
  mapSavedDiscount,
  type AppliedDiscount,
  type AppliedFee,
} from "./pricingService";

/** Booking lifecycle status, mirroring the backend `status` enum. */
export type EventPurchaseStatus =
  "pending" | "confirmed" | "checked-in" | "completed" | "cancelled";

/** Payment settlement state, mirroring the backend `payment_status` enum. */
export type EventPaymentStatus =
  "paid" | "partial" | "pending" | "refunded" | "voided";

/** Flattened event-purchase row backing the list + KPI cards. */
export type EventPurchaseRow = {
  id: number;
  referenceNumber: string;
  eventName: string;
  customerName: string;
  email: string;
  phone: string;
  quantity: number;
  /** Booking lifecycle (pending → confirmed → checked-in → completed). */
  status: EventPurchaseStatus;
  /** Payment settlement (paid / partial / pending / refunded / voided). */
  paymentStatus: EventPaymentStatus;
  totalAmount: number;
  amountPaid: number;
  paymentMethod: string;
  /** "Visa ending in 1234" — the most relevant paid card, or null. */
  cardLabel: string | null;
  createdAt: string;
  purchaseDate: string | null;
  purchaseTime: string | null;
  locationId: number | null;
  locationName: string;
  isGuest: boolean;
  ticketOrderId: number | null;
  deletedAt: string | null;
};

type RawEventPurchase = {
  id: number;
  reference_number?: string | null;
  quantity?: number | string | null;
  status?: string | null;
  payment_status?: string | null;
  total_amount?: number | string | null;
  amount_paid?: number | string | null;
  payment_method?: string | null;
  created_at?: string | null;
  deleted_at?: string | null;
  location_id?: number | null;
  purchase_date?: string | null;
  purchase_time?: string | null;
  ticket_order_id?: number | null;
  guest_name?: string | null;
  guest_email?: string | null;
  guest_phone?: string | null;
  location?: { name?: string | null } | null;
  event?: { name?: string | null } | null;
  customer?: {
    first_name?: string | null;
    last_name?: string | null;
    email?: string | null;
    phone?: string | null;
  } | null;
  payments?: CardBearingPayment[] | null;
};

// Web loads a single large page and filters/sorts client-side; mirror that.
const PER_PAGE = 100;

function mapPurchase(raw: RawEventPurchase): EventPurchaseRow {
  const customerName = raw.customer
    ? `${raw.customer.first_name ?? ""} ${raw.customer.last_name ?? ""}`.trim()
    : "";

  return {
    id: raw.id,
    referenceNumber: raw.reference_number?.trim() || "",
    eventName: raw.event?.name?.trim() || "Unknown Event",
    customerName: customerName || raw.guest_name?.trim() || "Walk-in Customer",
    email: raw.customer?.email ?? raw.guest_email ?? "",
    phone: raw.customer?.phone ?? raw.guest_phone ?? "",
    quantity: Number(raw.quantity ?? 0),
    status: (raw.status as EventPurchaseStatus) ?? "pending",
    paymentStatus: (raw.payment_status as EventPaymentStatus) ?? "pending",
    totalAmount: Number(raw.total_amount ?? 0),
    amountPaid: Number(raw.amount_paid ?? 0),
    paymentMethod: raw.payment_method ?? "",
    cardLabel: cardLabelFromPayments(raw.payments),
    createdAt: raw.created_at ?? "",
    purchaseDate: raw.purchase_date ?? null,
    purchaseTime: raw.purchase_time ?? null,
    locationId: raw.location_id ?? null,
    locationName: raw.location?.name?.trim() || "",
    isGuest: !raw.customer,
    ticketOrderId: raw.ticket_order_id ?? null,
    deletedAt: raw.deleted_at ?? null,
  };
}

// The /event-purchases response nests the list under `data.purchases`,
// `data.event_purchases`, or `data` — mirror the web's resilient reader.
function extractPurchases(res: unknown): RawEventPurchase[] {
  if (Array.isArray(res)) return res as RawEventPurchase[];
  const data = (res as { data?: unknown })?.data;
  if (Array.isArray(data)) return data as RawEventPurchase[];
  if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(obj.purchases))
      return obj.purchases as RawEventPurchase[];
    if (Array.isArray(obj.event_purchases))
      return obj.event_purchases as RawEventPurchase[];
    if (Array.isArray(obj.data)) return obj.data as RawEventPurchase[];
  }
  return [];
}

type FetchParams = {
  token: string;
  userId: number;
  locationId?: number;
  /** Inclusive `purchase_date` window — the web calendar's `start_date`. */
  startDate?: string;
  /** Inclusive end of that window (web `end_date`). */
  endDate?: string;
  signal?: AbortSignal;
};

/**
 * GET /api/event-purchases — the same endpoint the web Event Purchases page
 * uses. Returns all event purchases the user can access.
 */
export async function fetchEventPurchases({
  token,
  userId,
  locationId,
  startDate,
  endDate,
  signal,
}: FetchParams): Promise<EventPurchaseRow[]> {
  const params = new URLSearchParams({
    per_page: String(PER_PAGE),
    user_id: String(userId),
  });
  if (locationId != null) params.append("location_id", String(locationId));
  if (startDate) params.append("start_date", startDate);
  if (endDate) params.append("end_date", endDate);

  const res = await apiRequest<unknown>(
    `/api/event-purchases?${params.toString()}`,
    { token, signal },
  );
  return extractPurchases(res).map(mapPurchase);
}

/**
 * GET /api/event-purchases?search= — event tickets matching a free-text term,
 * for the check-in desk's "find the guest by name" lookup. One page only: the
 * desk is looking for a person, not aggregating, so paging every page (as
 * `fetchEventPurchases` must) would cost requests for rows nobody reads.
 */
export async function searchEventPurchases({
  token,
  term,
  limit = 25,
  locationId,
  signal,
}: {
  token: string;
  term: string;
  limit?: number;
  /** Narrow to the active location, as the web's guest search does. */
  locationId?: number;
  signal?: AbortSignal;
}): Promise<EventPurchaseRow[]> {
  const params = new URLSearchParams({
    search: term,
    per_page: String(limit),
  });
  if (locationId != null) params.append("location_id", String(locationId));
  const res = await apiRequest<unknown>(
    `/api/event-purchases?${params.toString()}`,
    { token, signal },
  );
  return extractPurchases(res).map(mapPurchase);
}

/** What `GET /api/event-purchases/verify/{reference}` resolves a code to. */
export type ScannedEventTicket = {
  id: number;
  referenceNumber: string;
  status: string;
  checkedInAt: string | null;
  guestName: string | null;
  guestEmail: string | null;
  guestPhone: string | null;
  quantity: number;
  purchaseDate: string | null;
  purchaseTime: string | null;
  totalAmount: number;
  amountPaid: number;
  paymentMethod: string | null;
  paymentStatus: string | null;
  notes: string | null;
  eventName: string | null;
  locationId: number | null;
  locationName: string | null;
  /**
   * Set when the ticket was bought as part of a bulk order. Such a ticket is
   * admitted through its order, never on its own — the web refuses it here too.
   */
  ticketOrderId: number | null;
};

type RawScannedEventTicket = {
  id?: number;
  reference_number?: string | null;
  status?: string | null;
  checked_in_at?: string | null;
  guest_name?: string | null;
  guest_email?: string | null;
  guest_phone?: string | null;
  quantity?: number | null;
  purchase_date?: string | null;
  purchase_time?: string | null;
  total_amount?: number | string | null;
  amount_paid?: number | string | null;
  payment_method?: string | null;
  payment_status?: string | null;
  notes?: string | null;
  event_name?: string | null;
  location_id?: number | null;
  location_name?: string | null;
  ticket_order_id?: number | null;
};

/**
 * GET /api/event-purchases/verify/{reference} — resolve a scanned `EVT-…` code
 * to its ticket. Returns `null` when nothing in scope matches (the server
 * answers 404), so a miss reads as "no ticket for that code", not an error.
 */
export async function verifyEventPurchaseByReference(
  token: string,
  reference: string,
  signal?: AbortSignal,
): Promise<ScannedEventTicket | null> {
  let res: { success?: boolean; data?: RawScannedEventTicket } | undefined;
  try {
    res = await apiRequest<{ success?: boolean; data?: RawScannedEventTicket }>(
      `/api/event-purchases/verify/${encodeURIComponent(reference.trim())}`,
      { token, signal },
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }

  const d = res?.data;
  if (!d?.id) return null;

  return {
    id: d.id,
    referenceNumber: d.reference_number?.trim() || "",
    status: d.status ?? "pending",
    checkedInAt: d.checked_in_at ?? null,
    guestName: d.guest_name?.trim() || null,
    guestEmail: d.guest_email?.trim() || null,
    guestPhone: d.guest_phone?.trim() || null,
    quantity: Number(d.quantity ?? 0),
    purchaseDate: d.purchase_date ?? null,
    purchaseTime: d.purchase_time ?? null,
    totalAmount: Number(d.total_amount ?? 0),
    amountPaid: Number(d.amount_paid ?? 0),
    paymentMethod: d.payment_method ?? null,
    paymentStatus: d.payment_status ?? null,
    notes: d.notes?.trim() || null,
    eventName: d.event_name?.trim() || null,
    locationId: d.location_id ?? null,
    locationName: d.location_name?.trim() || null,
    ticketOrderId: d.ticket_order_id ?? null,
  };
}

/**
 * GET /api/event-purchases/trashed — soft-deleted purchases (the web "View
 * Deleted" list). Read-only here; restore/force-delete come later.
 */
export async function fetchTrashedEventPurchases({
  token,
  userId,
  locationId,
  signal,
}: FetchParams): Promise<EventPurchaseRow[]> {
  const params = new URLSearchParams({
    per_page: String(PER_PAGE),
    user_id: String(userId),
  });
  if (locationId != null) params.append("location_id", String(locationId));

  const res = await apiRequest<unknown>(
    `/api/event-purchases/trashed?${params.toString()}`,
    { token, signal },
  );
  return extractPurchases(res).map(mapPurchase);
}

/** One add-on line on a new purchase. */
export type EventPurchaseAddonInput = {
  add_on_id: number;
  quantity: number;
  price_at_purchase: number;
};

/**
 * Payload for POST /api/event-purchases — mirrors the web on-site purchase.
 * Card purchases post this first (unpaid), then charge via
 * `POST /api/payments/charge`, exactly as the web `OnsitePurchaseEvent` does.
 * Fees and special-pricing discounts are computed server-side and echoed back
 * on submit as `applied_fees` / `applied_discounts` (same as the web).
 */
export type CreateEventPurchaseInput = {
  /** Redeemed server-side against this purchase's total when present. */
  gift_card_code?: string;
  event_id: number;
  customer_id?: number | null;
  guest_name: string;
  guest_email?: string;
  guest_phone?: string;
  location_id: number;
  purchase_date: string;
  purchase_time: string;
  quantity: number;
  total_amount: number;
  amount_paid: number;
  discount_amount?: number;
  payment_method: "in-store" | "paylater" | "authorize.net";
  payment_status?: string;
  status?: "confirmed";
  notes?: string;
  send_email: boolean;
  add_ons?: EventPurchaseAddonInput[];
  applied_fees?: AppliedFee[];
  applied_discounts?: AppliedDiscount[];
  /** One per checkout attempt (`lib/payments/checkoutKey`), so a retry cannot charge twice. */
  checkout_key?: string;
};

type CreatePurchaseResponse = {
  success: boolean;
  data: { id: number } & Record<string, unknown>;
  message?: string;
  /** Proves this caller created the purchase when it rolls back or charges it. */
  checkout_token?: unknown;
};

/** POST /api/event-purchases — create an on-site event purchase. */
export async function createEventPurchase(
  token: string,
  input: CreateEventPurchaseInput,
): Promise<{ id: number }> {
  const res = await apiRequest<CreatePurchaseResponse>("/api/event-purchases", {
    method: "POST",
    token,
    body: input,
  });
  rememberCheckoutToken("event_purchase", res.data.id, res.checkout_token);
  return { id: res.data.id };
}

/* ----------------------------------------------- purchase detail + delete -- */

/** A fee line applied to a purchase (mirrors web `applied_fees`). */
export type EventAppliedFee = {
  name: string;
  amount: number;
  /** Additive fees were added on top (shown red, "+"); inclusive sit inside the price. */
  applicationType: "additive" | "inclusive";
};
/** A discount line applied to a purchase (mirrors web `applied_discounts`). */
export type EventAppliedDiscount = {
  name: string;
  amount: number;
  /** e.g. "percentage" / "fixed" — the web prints it in brackets. */
  type: string;
};
/** One purchased add-on line on the detail screen. */
export type EventPurchaseAddonLine = {
  id: number;
  name: string;
  quantity: number;
  priceAtPurchase: number;
};

/**
 * Full event-purchase record backing the details screen — the flattened form of
 * GET /api/event-purchases/{id} (the same endpoint the web ViewEventPurchase
 * page uses).
 */
export type EventPurchaseDetail = {
  id: number;
  referenceNumber: string;
  status: EventPurchaseStatus;
  paymentStatus: EventPaymentStatus;
  customerName: string;
  email: string;
  phone: string;
  isGuest: boolean;
  eventName: string;
  locationName: string;
  quantity: number;
  createdAt: string;
  purchaseDate: string | null;
  purchaseTime: string | null;
  totalAmount: number;
  amountPaid: number;
  discountAmount: number;
  paymentMethod: string;
  /** "Visa ending in 1234" — the most relevant paid card, or null. */
  cardLabel: string | null;
  transactionId: string | null;
  notes: string;
  specialRequests: string;
  /** Parent bulk order, or null when this purchase stands alone. */
  ticketOrderId: number | null;
  /** This purchase's position within its bulk order. */
  linePosition: number | null;
  /**
   * What the ticket includes, straight off the parent event (`events.features`,
   * an array cast) — the same list the web ViewEventPurchase renders under
   * "Event Features". Empty when the event defines none.
   */
  eventFeatures: string[];
  /** The event's time slot length (`events.interval_minutes`), or null when absent. */
  eventIntervalMinutes: number | null;
  addOns: EventPurchaseAddonLine[];
  appliedFees: EventAppliedFee[];
  appliedDiscounts: EventAppliedDiscount[];
  /** The extra confirmation checkboxes and how they were answered. */
  customFieldResponses: { id: number; label: string; value: boolean }[];
};

type RawEventAddonLine = {
  id?: number;
  name?: string | null;
  price?: number | string | null;
  pivot?: {
    quantity?: number | string | null;
    price_at_purchase?: number | string | null;
  } | null;
};

type RawEventPurchaseDetail = RawEventPurchase & {
  transaction_id?: string | null;
  line_position?: number | null;
  discount_amount?: number | string | null;
  notes?: string | null;
  special_requests?: string | null;
  location?: { name?: string | null } | null;
  /** `show()` loads the whole event, so its `features` array rides along. */
  event?: {
    name?: string | null;
    features?: string[] | null;
    interval_minutes?: number | string | null;
  } | null;
  add_ons?: RawEventAddonLine[] | null;
  applied_fees?:
    | {
        fee_name?: string | null;
        fee_amount?: number | string | null;
        fee_application_type?: "additive" | "inclusive" | null;
      }[]
    | null;
  applied_discounts?:
    | {
        discount_name?: string | null;
        discount_amount?: number | string | null;
        discount_type?: string | null;
      }[]
    | null;
  custom_field_responses?:
    | { id?: number | string | null; label?: string | null; value?: unknown }[]
    | null;
};

function mapDetail(raw: RawEventPurchaseDetail): EventPurchaseDetail {
  const base = mapPurchase(raw);
  return {
    id: base.id,
    referenceNumber: base.referenceNumber,
    status: base.status,
    paymentStatus: base.paymentStatus,
    customerName: base.customerName,
    email: base.email,
    phone: base.phone,
    isGuest: base.isGuest,
    eventName: base.eventName,
    locationName: base.locationName,
    quantity: base.quantity,
    createdAt: base.createdAt,
    purchaseDate: base.purchaseDate,
    purchaseTime: base.purchaseTime,
    totalAmount: base.totalAmount,
    amountPaid: base.amountPaid,
    discountAmount: Number(raw.discount_amount ?? 0),
    paymentMethod: base.paymentMethod,
    cardLabel: base.cardLabel,
    transactionId: raw.transaction_id ?? null,
    notes: raw.notes?.trim() || "",
    specialRequests: raw.special_requests?.trim() || "",
    ticketOrderId: base.ticketOrderId,
    linePosition: raw.line_position ?? null,
    eventFeatures: (raw.event?.features ?? [])
      .filter((f): f is string => typeof f === "string")
      .map((f) => f.trim())
      .filter(Boolean),
    eventIntervalMinutes:
      raw.event?.interval_minutes != null
        ? Number(raw.event.interval_minutes)
        : null,
    addOns: (raw.add_ons ?? []).map((a, i) => ({
      id: a.id ?? i,
      name: a.name?.trim() || "Add-on",
      quantity: Number(a.pivot?.quantity ?? 1),
      priceAtPurchase: Number(a.pivot?.price_at_purchase ?? a.price ?? 0),
    })),
    appliedFees: (raw.applied_fees ?? []).map((f) => ({
      name: f.fee_name?.trim() || "Fee",
      amount: Number(f.fee_amount ?? 0),
      applicationType:
        f.fee_application_type === "inclusive" ? "inclusive" : "additive",
    })),
    appliedDiscounts: (raw.applied_discounts ?? []).map((d) => ({
      name: d.discount_name?.trim() || "Discount",
      amount: Number(d.discount_amount ?? 0),
      type: d.discount_type?.trim() || "",
    })),
    customFieldResponses: (raw.custom_field_responses ?? [])
      .filter((r) => !!r.label?.trim())
      .map((r, i) => ({
        id: r.id != null ? Number(r.id) : i,
        label: r.label!.trim(),
        // The column is a boolean cast, but a 0/1 or "1" still reaches us.
        value: r.value === true || r.value === 1 || r.value === "1",
      })),
  };
}

/**
 * Unwrap a single event-purchase from the show response. The backend `show()`
 * returns the model DIRECTLY (`response()->json($eventPurchase)`) — a bare
 * object with no `{ data }` envelope — unlike the attraction-purchase show,
 * which wraps in `{ success, data }`. Accept both (and a `{ data: {...} }`
 * fallback), mirroring the web ViewEventPurchase reader
 * `raw?.data ? raw.data : (raw?.id ? raw : null)`.
 */
function extractPurchase(res: unknown): RawEventPurchaseDetail | null {
  if (!res || typeof res !== "object") return null;
  const obj = res as Record<string, unknown>;
  if (obj.data && typeof obj.data === "object") {
    return obj.data as RawEventPurchaseDetail;
  }
  if (typeof obj.id === "number" || typeof obj.id === "string") {
    return obj as RawEventPurchaseDetail;
  }
  return null;
}

/** GET /api/event-purchases/{id} — full record for the details screen. */
export async function fetchEventPurchaseDetail(
  token: string,
  id: number,
  signal?: AbortSignal,
): Promise<EventPurchaseDetail | null> {
  const res = await apiRequest<unknown>(`/api/event-purchases/${id}`, {
    token,
    signal,
  });
  const raw = extractPurchase(res);
  return raw ? mapDetail(raw) : null;
}

/* ------------------------------------------------------- purchase edit --- */

/** Payment methods the web Edit Event Purchase form offers. */
export type EventPaymentMethod =
  "card" | "in-store" | "paylater" | "authorize.net";

/** Payment states the update endpoint accepts (`in:paid,partial,pending`). */
export type EditableEventPaymentStatus = "paid" | "partial" | "pending";

/** One add-on already on the purchase, with its frozen `price_at_purchase`. */
export type EventPurchaseAddOnPivot = {
  id: number;
  name: string;
  price: number;
  quantity: number;
  priceAtPurchase: number;
};

/**
 * The purchase as the Edit Event Purchase form needs it — every field the web
 * EditEventPurchase seeds its state from, flattened out of
 * GET /api/event-purchases/{id}.
 */
export type EventPurchaseEditRecord = {
  id: number;
  /** Set when this ticket is a line of a bulk order, which locks its edits. */
  ticketOrderId: number | null;
  linePosition: number | null;
  referenceNumber: string;
  eventId: number | null;
  customerId: number | null;
  /** "First Last" of the linked customer account, when there is one. */
  customerName: string | null;
  locationId: number | null;
  locationName: string;
  guestName: string;
  guestEmail: string;
  guestPhone: string;
  quantity: number;
  status: EventPurchaseStatus;
  paymentStatus: EditableEventPaymentStatus;
  paymentMethod: EventPaymentMethod;
  amountPaid: number;
  discountAmount: number;
  /** What the purchase was saved at, for working out an older row's ticket price. */
  totalAmount: number;
  /** The ticket price it was sold at (backend 44e1a85); null on older rows. */
  unitPrice: number | null;
  notes: string;
  specialRequests: string;
  /** YYYY-MM-DD, or "" when unscheduled. */
  purchaseDate: string;
  /** HH:MM, or "" when unscheduled. */
  purchaseTime: string;
  addOns: EventPurchaseAddOnPivot[];
  appliedFees: AppliedFee[];
  appliedDiscounts: AppliedDiscount[];
  /** The purchase's event — the fallback when GET /api/events/{id} fails. */
  event: {
    id: number;
    name: string;
    price: number;
    timeStart: string;
    timeEnd: string;
    locationName: string | null;
  } | null;
};

type RawEventEditPurchase = Omit<
  RawEventPurchaseDetail,
  "event" | "applied_fees" | "applied_discounts"
> & {
  ticket_order_id?: number | null;
  line_position?: number | null;
  event_id?: number | null;
  customer_id?: number | null;
  unit_price?: number | string | null;
  total_amount?: number | string | null;
  event?: {
    id?: number;
    name?: string | null;
    price?: number | string | null;
    time_start?: string | null;
    time_end?: string | null;
    location?: { name?: string | null } | null;
  } | null;
  applied_fees?:
    | {
        fee_name?: string | null;
        fee_amount?: number | string | null;
        fee_application_type?: "additive" | "inclusive" | null;
        /** The stored fee support id; validated by feeSupportIdOf before use. */
        fee_support_id?: unknown;
      }[]
    | null;
  applied_discounts?:
    | {
        discount_name?: string | null;
        discount_amount?: number | string | null;
        discount_type?: "fixed" | "percentage" | null;
        original_price?: number | string | null;
        special_pricing_id?: number | null;
        source?: string | null;
        discount_label?: string | null;
        unit_discount_amount?: number | string | null;
        quantity?: number | string | null;
      }[]
    | null;
};

function mapEditRecord(raw: RawEventEditPurchase): EventPurchaseEditRecord {
  const customer = raw.customer;
  const payment = raw.payment_status ?? "pending";
  return {
    id: raw.id,
    ticketOrderId: raw.ticket_order_id ?? null,
    linePosition: raw.line_position ?? null,
    referenceNumber: raw.reference_number?.trim() || "",
    eventId: raw.event_id ?? raw.event?.id ?? null,
    customerId: raw.customer_id ?? null,
    customerName: customer
      ? `${customer.first_name ?? ""} ${customer.last_name ?? ""}`.trim() ||
        null
      : null,
    locationId: raw.location_id ?? null,
    locationName: raw.location?.name?.trim() || "",
    guestName: raw.guest_name ?? "",
    guestEmail: raw.guest_email ?? "",
    guestPhone: raw.guest_phone ?? "",
    quantity: Number(raw.quantity ?? 1) || 1,
    status: (raw.status as EventPurchaseStatus) ?? "pending",
    // Only paid / partial / pending round-trip through the update endpoint.
    paymentStatus: (payment === "paid" || payment === "partial"
      ? payment
      : "pending") as EditableEventPaymentStatus,
    paymentMethod: (raw.payment_method || "in-store") as EventPaymentMethod,
    amountPaid: Number(raw.amount_paid ?? 0),
    discountAmount: Number(raw.discount_amount ?? 0),
    totalAmount: Number(raw.total_amount ?? 0),
    unitPrice:
      raw.unit_price != null && raw.unit_price !== "" ? Number(raw.unit_price) : null,
    notes: raw.notes ?? "",
    specialRequests: raw.special_requests ?? "",
    purchaseDate: raw.purchase_date ? raw.purchase_date.split("T")[0] : "",
    purchaseTime: raw.purchase_time ? raw.purchase_time.substring(0, 5) : "",
    addOns: (raw.add_ons ?? []).map((a, i) => ({
      id: a.id ?? i,
      name: a.name?.trim() || "Add-on",
      price: Number(a.price ?? a.pivot?.price_at_purchase ?? 0),
      quantity: Number(a.pivot?.quantity ?? 0),
      priceAtPurchase: Number(a.pivot?.price_at_purchase ?? a.price ?? 0),
    })),
    appliedFees: (raw.applied_fees ?? []).map((f) => ({
      fee_name: f.fee_name?.trim() || "",
      fee_amount: Number(f.fee_amount ?? 0),
      fee_application_type: f.fee_application_type ?? "additive",
      // kept so an edit doesn't erase which fee support this was (WS4 Phase 2)
      fee_support_id: feeSupportIdOf(f.fee_support_id),
    })),
    appliedDiscounts: (raw.applied_discounts ?? []).map(mapSavedDiscount),
    event: raw.event?.id
      ? {
          id: raw.event.id,
          name: raw.event.name?.trim() || "Unknown Event",
          price: Number(raw.event.price ?? 0),
          timeStart: raw.event.time_start ?? "",
          timeEnd: raw.event.time_end ?? "",
          locationName: raw.event.location?.name?.trim() || null,
        }
      : null,
  };
}

/**
 * GET /api/event-purchases/{id} — the same endpoint the web EditEventPurchase
 * loads, mapped to everything its form seeds from. Returns `null` when the
 * purchase can't be resolved (the web's "Purchase Not Found" state).
 */
export async function fetchEventPurchaseForEdit(
  token: string,
  id: number,
  signal?: AbortSignal,
): Promise<EventPurchaseEditRecord | null> {
  const res = await apiRequest<unknown>(`/api/event-purchases/${id}`, {
    token,
    signal,
  });
  const raw = extractPurchase(res) as RawEventEditPurchase | null;
  return raw ? mapEditRecord(raw) : null;
}

/**
 * Body for PUT /api/event-purchases/{id} — field-for-field the web
 * `UpdateEventPurchaseData` the EditEventPurchase form submits. The event and
 * location are immutable on an existing purchase, so neither is sent.
 */
/**
 * The only fields a bulk-order line may change — pricing, customer and status
 * belong to the order (web `EditEventPurchase` isOrderLine).
 */
export type UpdateEventOrderLineInput = {
  purchase_date: string;
  purchase_time: string;
  /** Null clears it; the endpoint only applies its rules to keys that arrive. */
  notes?: string | null;
  special_requests?: string | null;
};

export type UpdateEventPurchaseInput = {
  // nullable on this endpoint, unlike the attraction purchase's guest_name/email
  guest_name?: string | null;
  guest_email?: string | null;
  guest_phone?: string | null;
  quantity: number;
  purchase_date: string;
  purchase_time: string;
  /** Sent only when it changed (web parity), so an untouched status is left alone. */
  status?: EventPurchaseStatus;
  payment_status: EditableEventPaymentStatus;
  payment_method: EventPaymentMethod;
  amount_paid: number;
  total_amount: number;
  discount_amount: number;
  applied_fees: AppliedFee[] | null;
  applied_discounts: AppliedDiscount[] | null;
  notes?: string | null;
  special_requests?: string | null;
  /** Always sent; the endpoint `sync()`s the pivot from this list. */
  add_ons: EventPurchaseAddonInput[];
};

/**
 * PUT /api/event-purchases/{id} — save an edited event purchase. The backend
 * emails the customer on a date/time change or a move to Cancelled, and sends
 * the follow-up emails on a move to Completed (returned as `followUp`).
 */
export async function updateEventPurchase(
  token: string,
  id: number,
  input: UpdateEventPurchaseInput | UpdateEventOrderLineInput,
): Promise<{ ok: boolean; followUp?: VisitFollowUpSummary }> {
  const res = await apiRequest<{ success?: boolean } | null>(
    `/api/event-purchases/${id}`,
    { method: "PUT", token, body: input },
  );
  // A bare model (no envelope) still means success, like the web's reader.
  return { ok: res == null || res.success !== false, followUp: followUpOf(res) };
}

/**
 * PATCH /api/event-purchases/{id}/status — update a purchase's status. Mirrors
 * the web `updateStatus` the bulk bar loops over (no bulk-status endpoint).
 */
export async function updateEventPurchaseStatus(
  token: string,
  id: number,
  status: EventPurchaseStatus,
): Promise<VisitFollowUpSummary | undefined> {
  // The endpoint answers with the bare purchase, carrying `follow_up` after a completion.
  const res = await apiRequest(`/api/event-purchases/${id}/status`, {
    method: "PATCH",
    token,
    body: { status },
  });
  return followUpOf(res);
}

/**
 * DELETE /api/event-purchases/{id} — soft-delete a purchase. Same endpoint the
 * web Event Purchases uses (`deletePurchase`); no dedicated mobile route.
 */
export async function deleteEventPurchase(
  token: string,
  id: number,
): Promise<void> {
  await apiRequest(`/api/event-purchases/${id}`, {
    method: "DELETE",
    token,
    body: checkoutTokenBody("event_purchase", id),
  });
}

/**
 * DELETE /api/event-purchases/{id}/force-delete — permanent removal.
 *
 * Used only to roll back a purchase whose card payment failed, matching the
 * web's `forceDeletePurchase` cleanup: a soft delete would leave the row in the
 * "View Deleted" list looking like a real (recoverable) sale that never was.
 */
export async function forceDeleteEventPurchase(
  token: string,
  id: number,
): Promise<void> {
  await apiRequest(`/api/event-purchases/${id}/force-delete`, {
    method: "DELETE",
    token,
    body: checkoutTokenBody("event_purchase", id),
  });
}

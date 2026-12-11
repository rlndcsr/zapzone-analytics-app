/**
 * Accounting summary cards, Manage Cards and card drill-down (Requirements PDF 12-03).
 *
 * Sources: Web Admin zappoint@78beb5d (`AccountingAnalytics.tsx`, `CardDetailModal.tsx`,
 * `useCardPreferences.ts`) and Backend zapzone-backend@84e1e19
 * (`AccountingAnalyticsController::getCardDetail` / card preferences,
 * `AccountingReportService::cardDetail` / `categoryCards`).
 *
 * Pure helpers only, so they can be unit-tested; the screen and sheet render them.
 */
import type { FeatherIconName } from "../attractions/attractionDisplay";
import { accountingLocationParam } from "./accountingScope.ts";

/* ------------------------------------------------------------------ summary cards */

/** The Backend's card keys (`getCardDetail` validation), plus `category:<name>`. */
export type BaseCardKey =
  | "quantity_sold"
  | "discount_amount"
  | "tax_amount"
  | "total_billed"
  | "collected"
  | "booking_fee"
  | "deposits"
  | "collected_via_gateway"
  | "collected_via_gateway_net";

/** What the summary cards read off the report (raw Backend summary fields, already numeric). */
export type CardSummary = {
  qtySold: number;
  discounts: number;
  tax: number;
  totalBilled: number;
  /** Collected including booking fees (`summary.collected`, else grand_total + booking_fee). */
  collected: number;
  bookingFee: number;
  deposits: number;
  authorizePayment: number;
  gatewayNet: number;
};

/** One "Collected by category" card (`primary.category_cards[]`). */
export type CategoryCard = {
  key: string;
  name: string;
  collected: number;
  bookingFee: number;
  records: number;
  paymentCount: number;
};

export type AccountingCardView = {
  key: string;
  title: string;
  value: number;
  icon: FeatherIconName;
  isCurrency: boolean;
  /** Shown as a reduction ("-$12.00", red), like the web's Discounts card. */
  isNegative: boolean;
  info?: string;
  /** Category cards: "3 sales". */
  note?: string;
};

type BaseCardDef = Omit<AccountingCardView, "value" | "note" | "key"> & {
  key: BaseCardKey;
  read: (s: CardSummary) => number;
};

/** The web's BASE_CARDS, same order, wording and tooltips. Gross Sales and Customer Fees left the summary. */
export const ACCOUNTING_BASE_CARDS: BaseCardDef[] = [
  { key: "quantity_sold", title: "Qty Sold", icon: "hash", isCurrency: false, isNegative: false, info: "Total number of items sold", read: (s) => s.qtySold },
  { key: "discount_amount", title: "Discounts", icon: "tag", isCurrency: true, isNegative: true, info: "Total discounts applied", read: (s) => s.discounts },
  { key: "tax_amount", title: "Tax Charged", icon: "briefcase", isCurrency: true, isNegative: false, info: "Billed tax", read: (s) => s.tax },
  { key: "total_billed", title: "Total Billed", icon: "file", isCurrency: true, isNegative: false, info: "The bill after discounts", read: (s) => s.totalBilled },
  {
    key: "collected",
    title: "Collected",
    icon: "dollar-sign",
    isCurrency: true,
    isNegative: false,
    info: "Paid so far on these bookings and purchases, including booking fees and money kept on cancelled ones. Each payment is counted once.",
    read: (s) => s.collected,
  },
  {
    key: "booking_fee",
    title: "Booking Fee",
    icon: "percent",
    isCurrency: true,
    isNegative: false,
    info: "Booking fees charged on booking-site card payments, minus fees returned by refunds.",
    read: (s) => s.bookingFee,
  },
  {
    key: "deposits",
    title: "Deposits",
    icon: "inbox",
    isCurrency: true,
    isNegative: false,
    info: "First payments that did not pay the order in full, before the booking fee. A paid-in-full payment is not a deposit.",
    read: (s) => s.deposits,
  },
  {
    key: "collected_via_gateway",
    title: "Authorize Payment",
    icon: "credit-card",
    isCurrency: true,
    isNegative: false,
    info: "Total collected via Authorize.Net, including booking fees taken through Authorize.Net. In-store payments are not included.",
    read: (s) => s.authorizePayment,
  },
  {
    key: "collected_via_gateway_net",
    title: "Gateway Net",
    icon: "credit-card",
    isCurrency: true,
    isNegative: false,
    info: "Gateway collected minus fees and taxes. In-store payments are not included.",
    read: (s) => s.gatewayNet,
  },
];

export const CATEGORY_CARDS_INFO =
  "Collected, split by category, booking fees included. These cards add up to Collected and overlap the Deposits and Booking Fee cards, so don't add the two together.";

const plural = (count: number, one: string, many: string) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

/** The summary and category cards for a report (web `buildSummaryCards`, without comparison). */
export function buildAccountingCards(
  summary: CardSummary,
  categoryCards: CategoryCard[],
): { base: AccountingCardView[]; categories: AccountingCardView[] } {
  const base = ACCOUNTING_BASE_CARDS.map(({ read, ...card }) => ({ ...card, value: read(summary) }));
  const categories = categoryCards.map((card) => ({
    key: card.key,
    title: card.name,
    value: card.collected,
    icon: "layers" as FeatherIconName,
    isCurrency: true,
    isNegative: false,
    note: plural(card.records, "sale", "sales"),
  }));
  return { base, categories };
}

/** Raw `primary.category_cards` as cards; rows without a usable key or name are dropped. */
export function parseCategoryCards(value: unknown): CategoryCard[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    if (!isObject(raw)) return [];
    const key = typeof raw.key === "string" ? raw.key : "";
    const name = typeof raw.name === "string" ? raw.name : "";
    if (!key.startsWith("category:") || !name) return [];
    return [
      {
        key,
        name,
        collected: num(raw.collected),
        bookingFee: num(raw.booking_fee),
        records: num(raw.records),
        paymentCount: num(raw.payment_count),
      },
    ];
  });
}

/** The Collected card's value: the server's `collected`, else grand_total plus booking fee (web `collectedOf`). */
export function collectedWithFees(summary: Record<string, unknown>): number {
  if (summary.collected !== undefined && summary.collected !== null) return num(summary.collected);
  return Math.round((num(summary.grand_total) + num(summary.booking_fee)) * 100) / 100;
}

/* ------------------------------------------------------------------ Manage Cards */

/** A hidden-cards list as the server keeps it: unique strings only (web `cleanList`). */
export function cleanHiddenCards(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === "string"))]
    : [];
}

/** Flip one key in the hidden list. */
export const toggleHiddenCard = (hidden: string[], key: string): string[] =>
  hidden.includes(key) ? hidden.filter((item) => item !== key) : [...hidden, key];

/* ------------------------------------------------------------------ drill-down */

export type CardScope = {
  locationId: number | null;
  startDate: string;
  endDate: string;
  viewMode: "booked_on" | "booked_for";
  categoryFilter?: string;
};

/** GET /api/accounting-analytics/card-detail query: the report's scope plus `card` (web `buildReportQuery`). */
export function cardDetailQuery(card: string, scope: CardScope): string {
  const qs = new URLSearchParams({
    location_id: accountingLocationParam(scope.locationId),
    start_date: scope.startDate,
  });
  if (scope.endDate) qs.append("end_date", scope.endDate);
  qs.append("view_mode", scope.viewMode);
  if (scope.categoryFilter) qs.append("category_filter", scope.categoryFilter);
  qs.append("card", card);
  return qs.toString();
}

export type CardReversal = { id: number; kind: "refund" | "void"; at: string | null; amount: number; bookingFee: number };

export type CardPayment = {
  id: number;
  reference: string | null;
  category: string | null;
  kind: string;
  paidAt: string | null;
  method: string;
  status: string;
  amount: number;
  bookingFee: number;
  inReportAmount: number;
  inReportFee: number;
  cardLabel: string | null;
  reversals: CardReversal[];
};

export type CardRecord = {
  key: string;
  payableType: string;
  id: number;
  reference: string | null;
  name: string;
  category: string;
  date: string | null;
  quantity: number;
  totalBilled: number;
  discount: number;
  tax: number;
  amountPaid: number;
  bookingFee: number;
  collected: number;
  balance: number;
  /**
   * A cancelled booking or purchase listed only for the money kept on it (Backend 6b4bf29 /
   * 2fd8adc): it is not counted as a sale, and its balance is 0.
   */
  cancelled: boolean;
};

export type CardTotals = {
  paymentCount: number;
  deposits: number;
  fullPayments: number;
  balancePayments: number;
  bookingFee: number;
  bookingFeeCharged: number;
  bookingFeeRefunded: number;
  reversals: number;
  collected: number;
  unlinkedPaid: number;
  /** Only on the Gateway Net card. */
  gatewayDeductions: number | null;
};

export type CardDetail = {
  label: string;
  value: number | null;
  locationName: string;
  startDate: string;
  endDate: string;
  viewMode: "booked_on" | "booked_for";
  categoryFilter: string | null;
  totals: CardTotals;
  payments: CardPayment[];
  records: CardRecord[];
};

type JsonObject = Record<string, unknown>;
const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const num = (value: unknown): number => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};
const str = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value : null;
const list = (value: unknown): JsonObject[] => (Array.isArray(value) ? value.filter(isObject) : []);

/**
 * The card-detail `data` block, or null when it is not a readable detail. Missing numbers read as
 * 0 and missing rows as none — the same tolerance as the web modal (`toNumber`, `Array.isArray`).
 */
export function parseCardDetail(data: unknown): CardDetail | null {
  if (!isObject(data) || !isObject(data.totals)) return null;
  const t = data.totals;
  const location = isObject(data.location) ? data.location : {};
  const value = Number(data.value);
  return {
    label: str(data.label) ?? "",
    value: Number.isFinite(value) ? value : null,
    locationName: str(location.name) ?? "",
    startDate: str(data.start_date) ?? "",
    endDate: str(data.end_date) ?? "",
    viewMode: data.view_mode === "booked_for" ? "booked_for" : "booked_on",
    categoryFilter: str(data.category_filter),
    totals: {
      paymentCount: num(t.payment_count),
      deposits: num(t.deposits),
      fullPayments: num(t.full_payments),
      balancePayments: num(t.balance_payments),
      bookingFee: num(t.booking_fee),
      bookingFeeCharged: num(t.booking_fee_charged),
      bookingFeeRefunded: num(t.booking_fee_refunded),
      reversals: num(t.reversals),
      collected: num(t.collected),
      unlinkedPaid: num(t.unlinked_paid),
      gatewayDeductions: t.gateway_deductions === undefined ? null : num(t.gateway_deductions),
    },
    payments: list(data.payments).map((p) => ({
      id: num(p.id),
      reference: str(p.reference),
      category: str(p.category),
      kind: String(p.kind ?? ""),
      paidAt: str(p.paid_at),
      method: String(p.method ?? ""),
      status: String(p.status ?? ""),
      amount: num(p.amount),
      bookingFee: num(p.booking_fee),
      inReportAmount: num(p.in_report_amount),
      inReportFee: num(p.in_report_fee),
      cardLabel: str(p.card_label),
      reversals: list(p.reversals).map((r) => ({
        id: num(r.id),
        kind: r.kind === "void" ? "void" : "refund",
        at: str(r.at),
        amount: num(r.amount),
        bookingFee: num(r.booking_fee),
      })),
    })),
    records: list(data.records).map((r) => ({
      key: `${String(r.payable_type ?? "")}-${num(r.id)}`,
      payableType: String(r.payable_type ?? ""),
      id: num(r.id),
      reference: str(r.reference),
      name: String(r.name ?? ""),
      category: String(r.category ?? ""),
      date: str(r.date),
      quantity: num(r.quantity),
      totalBilled: num(r.total_billed),
      discount: num(r.discount),
      tax: num(r.tax),
      amountPaid: num(r.amount_paid),
      bookingFee: num(r.booking_fee),
      collected: num(r.collected),
      balance: num(r.balance),
      cancelled: r.cancelled === true,
    })),
  };
}

/** Cards whose drill-down lists the bookings and purchases as well as the payments (web `RECORD_CARDS`). */
const RECORD_CARDS = new Set(["quantity_sold", "discount_amount", "tax_amount", "total_billed", "collected"]);

export const cardShowsRecords = (key: string): boolean =>
  RECORD_CARDS.has(key) || key.startsWith("category:");

/**
 * The "Bookings & purchases" count (web `CardDetailModal`, zappoint 42a5eb7): only real sales are
 * counted, and cancelled rows that kept money are named separately — "3 sales + 1 cancelled, money kept".
 */
export function recordsCountLabel(records: readonly Pick<CardRecord, "cancelled">[]): string {
  const keptOnCancelled = records.filter((record) => record.cancelled).length;
  const sales = plural(records.length - keptOnCancelled, "sale", "sales");
  return keptOnCancelled > 0 ? `${sales} + ${keptOnCancelled} cancelled, money kept` : sales;
}

export const PAYMENT_KIND_LABELS: Record<string, string> = {
  deposit: "Deposit",
  full: "Full payment",
  balance: "Balance payment",
};

export const PAYABLE_LABELS: Record<string, string> = {
  booking: "Booking",
  attraction_purchase: "Attraction purchase",
  event_purchase: "Event purchase",
};

const METHOD_LABELS: Record<string, string> = {
  card: "Card",
  cash: "Cash",
  "authorize.net": "Authorize.Net",
  "in-store": "In-Store",
};

export const titleCase = (value: string): string =>
  value.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export const cardMethodLabel = (method: string): string =>
  METHOD_LABELS[method] ?? (method ? titleCase(method) : "—");

/** Two amounts that print the same to the cent. */
export const sameAmount = (a: number, b: number): boolean => Math.abs(a - b) < 0.005;

/**
 * The Gateway Net explanation (web `gateway-net-math`): card payments, minus the tax and customer
 * fees on them, equals Gateway Net. Null unless the server sent the deductions.
 */
export function gatewayNetMath(
  totals: CardTotals,
  value: number,
  money: (n: number) => string,
): string | null {
  if (totals.gatewayDeductions === null) return null;
  const card = Math.round((totals.deposits + totals.fullPayments + totals.balancePayments) * 100) / 100;
  return `Card payments ${money(card)} minus tax and customer fees on them ${money(totals.gatewayDeductions)} = ${money(value)} Gateway Net. Booking fees are not part of Gateway Net.`;
}

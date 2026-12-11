import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ACCOUNTING_BASE_CARDS,
  buildAccountingCards,
  cardDetailQuery,
  cardShowsRecords,
  cleanHiddenCards,
  collectedWithFees,
  gatewayNetMath,
  parseCardDetail,
  parseCategoryCards,
  recordsCountLabel,
  toggleHiddenCard,
  type CardSummary,
} from "./accountingCards.ts";

const SUMMARY: CardSummary = {
  qtySold: 4,
  discounts: 10,
  tax: 6,
  totalBilled: 200,
  collected: 153.5,
  bookingFee: 3.5,
  deposits: 50,
  authorizePayment: 103.5,
  gatewayNet: 94,
};

const money = (n: number) => `$${n.toFixed(2)}`;

describe("summary cards (web 78beb5d BASE_CARDS)", () => {
  it("keeps the web's cards and order, without Gross Sales or Customer Fees", () => {
    assert.deepEqual(
      ACCOUNTING_BASE_CARDS.map((c) => c.title),
      ["Qty Sold", "Discounts", "Tax Charged", "Total Billed", "Collected", "Booking Fee", "Deposits", "Authorize Payment", "Gateway Net"],
    );
  });

  it("reads each value and builds category cards", () => {
    const { base, categories } = buildAccountingCards(SUMMARY, [
      { key: "category:Parties", name: "Parties", collected: 120, bookingFee: 2, records: 1, paymentCount: 2 },
      { key: "category:Events", name: "Events", collected: 33.5, bookingFee: 1.5, records: 3, paymentCount: 3 },
    ]);
    assert.equal(base.find((c) => c.key === "booking_fee")?.value, 3.5);
    assert.equal(base.find((c) => c.key === "discount_amount")?.isNegative, true);
    assert.deepEqual(
      categories.map((c) => [c.key, c.title, c.value, c.note]),
      [
        ["category:Parties", "Parties", 120, "1 sale"],
        ["category:Events", "Events", 33.5, "3 sales"],
      ],
    );
  });

  it("reads category cards defensively", () => {
    assert.deepEqual(parseCategoryCards(null), []);
    assert.deepEqual(
      parseCategoryCards([{ key: "category:Parties", name: "Parties", collected: "12.5", records: 2 }, { key: "x", name: "Bad" }, "junk"]),
      [{ key: "category:Parties", name: "Parties", collected: 12.5, bookingFee: 0, records: 2, paymentCount: 0 }],
    );
  });

  it("uses the server's collected, else grand total plus booking fee", () => {
    assert.equal(collectedWithFees({ collected: 50, grand_total: 40, booking_fee: 2 }), 50);
    assert.equal(collectedWithFees({ grand_total: 40.1, booking_fee: 2.2 }), 42.3);
    assert.equal(collectedWithFees({}), 0);
  });
});

describe("Manage Cards list", () => {
  it("keeps unique strings only", () => {
    assert.deepEqual(cleanHiddenCards(["a", "a", 3, null, "b"]), ["a", "b"]);
    assert.deepEqual(cleanHiddenCards({ hidden: ["a"] }), []);
  });

  it("toggles a key", () => {
    assert.deepEqual(toggleHiddenCard(["a"], "b"), ["a", "b"]);
    assert.deepEqual(toggleHiddenCard(["a", "b"], "a"), ["b"]);
  });
});

describe("card drill-down", () => {
  it("asks for the report's own scope plus the card", () => {
    assert.equal(
      cardDetailQuery("category:Parties", { locationId: null, startDate: "2026-12-01", endDate: "2026-12-03", viewMode: "booked_for", categoryFilter: "Birthday" }),
      "location_id=all&start_date=2026-12-01&end_date=2026-12-03&view_mode=booked_for&category_filter=Birthday&card=category%3AParties",
    );
    assert.equal(
      cardDetailQuery("deposits", { locationId: 7, startDate: "2026-12-01", endDate: "", viewMode: "booked_on" }),
      "location_id=7&start_date=2026-12-01&view_mode=booked_on&card=deposits",
    );
  });

  it("lists sales only for the record cards and category cards", () => {
    assert.equal(cardShowsRecords("collected"), true);
    assert.equal(cardShowsRecords("category:Events"), true);
    assert.equal(cardShowsRecords("deposits"), false);
    assert.equal(cardShowsRecords("booking_fee"), false);
  });

  it("parses the Backend 84e1e19 detail", () => {
    const detail = parseCardDetail({
      card: "collected_via_gateway_net",
      label: "Gateway Net",
      value: 94,
      location: { id: 3, name: "Brighton" },
      start_date: "2026-12-01",
      end_date: "2026-12-03",
      view_mode: "booked_for",
      category_filter: null,
      totals: {
        payment_count: 2,
        deposits: 50,
        full_payments: "50",
        balance_payments: 0,
        booking_fee: 3.5,
        booking_fee_charged: 3.5,
        booking_fee_refunded: 0,
        reversals: 0,
        collected: 103.5,
        unlinked_paid: 0,
        gateway_deductions: 6,
      },
      payments: [
        {
          id: 11,
          reference: "BK1",
          category: null,
          kind: "deposit",
          paid_at: "2026-12-01T10:00:00Z",
          method: "authorize.net",
          status: "completed",
          amount: 50,
          booking_fee: 1.75,
          in_report_amount: 50,
          in_report_fee: 1.75,
          card_label: "Visa ending in 1111",
          reversals: [{ id: 12, kind: "void", at: null, amount: 50, booking_fee: 1.75 }],
        },
      ],
      records: [{ payable_type: "booking", id: 5, name: "Party", category: "Parties", total_billed: 100 }],
    });
    assert.ok(detail);
    assert.equal(detail.locationName, "Brighton");
    assert.equal(detail.viewMode, "booked_for");
    assert.equal(detail.totals.fullPayments, 50);
    assert.equal(detail.totals.gatewayDeductions, 6);
    assert.equal(detail.payments[0].category, null);
    assert.deepEqual(detail.payments[0].reversals, [{ id: 12, kind: "void", at: null, amount: 50, bookingFee: 1.75 }]);
    assert.equal(detail.records[0].key, "booking-5");
    assert.equal(detail.records[0].balance, 0);
    assert.equal(detail.records[0].cancelled, false);
    assert.equal(
      gatewayNetMath(detail.totals, 94, money),
      "Card payments $100.00 minus tax and customer fees on them $6.00 = $94.00 Gateway Net. Booking fees are not part of Gateway Net.",
    );
  });

  it("marks money kept on cancelled bookings and counts only real sales (Backend 2fd8adc, web 42a5eb7)", () => {
    const detail = parseCardDetail({
      totals: {},
      records: [
        { payable_type: "booking", id: 1, collected: 50, balance: 0, cancelled: true },
        { payable_type: "booking", id: 2, collected: 80 },
        { payable_type: "attraction_purchase", id: 3, collected: 20, cancelled: false },
      ],
    });
    assert.ok(detail);
    assert.deepEqual(detail.records.map((r) => r.cancelled), [true, false, false]);
    assert.equal(recordsCountLabel(detail.records), "2 sales + 1 cancelled, money kept");
    assert.equal(recordsCountLabel(detail.records.slice(1, 2)), "1 sale");
    assert.equal(recordsCountLabel(detail.records.slice(0, 1)), "0 sales + 1 cancelled, money kept");
    assert.equal(recordsCountLabel([]), "0 sales");
  });

  it("refuses an unreadable detail and omits the Gateway Net line without deductions", () => {
    assert.equal(parseCardDetail(null), null);
    assert.equal(parseCardDetail({ payments: [] }), null);
    const detail = parseCardDetail({ totals: {} });
    assert.ok(detail);
    assert.equal(detail.value, null);
    assert.equal(gatewayNetMath(detail.totals, 0, money), null);
  });
});

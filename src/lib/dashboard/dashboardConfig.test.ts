import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { DashboardData } from "../../services/metricsService";
import {
  cardSubtitle,
  computeAvgBooking,
  formatMetricValue,
  getCardInfo,
  getCardSections,
  getCardSubtitleFn,
  getDashboardConfig,
  METRIC_CARDS,
  newBookingBreakdowns,
  resolveMetricValue,
  sectionShowsTotal,
  withDerivedMetrics,
} from "./dashboardConfig.ts";

const manager = getDashboardConfig("location_manager");
const attendant = getDashboardConfig("attendant");
const company = getDashboardConfig("company_admin");

const row = (label: string, count: number, status?: string) => ({
  label,
  count,
  percentage: 0,
  ...(status ? { status } : {}),
});

const data = (overrides: Partial<DashboardData> = {}): DashboardData =>
  ({
    timeframe: { type: "today", date_from: null, date_to: null, description: "" },
    metrics: {
      totalBookings: 10,
      bookingRevenue: 300,
      purchaseRevenue: 100,
      eventPurchaseRevenue: 0,
      totalAttractionTickets: 12,
      completedWaivers: 4,
      pendingWaivers: 1,
      newCustomers: 3,
    },
    breakdowns: {
      packageStatusBreakdown: [
        row("Pending", 4, "pending"),
        row("Confirmed", 3, "confirmed"),
        row("Checked-in", 1, "checked-in"),
        row("Completed", 2, "completed"),
      ],
      packageBreakdown: [row("Birthday", 6), row("Field trip", 4)],
      attractionBreakdown: [row("Arcade", 12)],
      eventBreakdown: [],
      customerBreakdown: [row("New", 3), row("Returning", 5)],
      waiverStatusBreakdown: [row("Completed", 4), row("Checked in", 2)],
      waiverBreakdown: [row("Kiosk", 3), row("Online", 2)],
      waiverAgeBreakdown: [row("18-24", 1), row("25-34", 2)],
      waiverMinorAgeBreakdown: [],
    },
    ...overrides,
  }) as unknown as DashboardData;

const titles = (sections: { title: string }[] | null) =>
  (sections ?? []).map((s) => s.title);

/** The same data, from a server that sends receipts by channel (Backend 2bbd0fa). */
const receiptsData = (extra: Record<string, number> = {}): DashboardData => {
  const d = data();
  Object.assign(d.metrics as Record<string, unknown>, {
    totalRevenue: 999, // a different figure; must never be shown as Online Revenue
    onlineRevenue: 300,
    inStoreCollected: -100,
    unclassifiedReceipts: 0,
    ...extra,
  });
  return d;
};

describe("signed money format (receipts only)", () => {
  it("signs before the symbol; plain currency stays exactly as before", () => {
    assert.equal(formatMetricValue(1234.5, "signedCurrency"), "$1,234.50");
    assert.equal(formatMetricValue(-1234.5, "signedCurrency"), "-$1,234.50");
    assert.equal(formatMetricValue(Number.NaN, "signedCurrency"), "—");
    assert.equal(formatMetricValue(1234.5, "currency"), "$1,234.50");
    assert.equal(formatMetricValue(0, "currency"), "$0.00");
    assert.equal(formatMetricValue(42, "number"), "42");
  });
});

describe("manager dashboard", () => {
  it("carries the seven web cards, Waivers last", () => {
    assert.deepEqual(manager.cards, [
      "packages",
      "newBookings",
      "revenue",
      "customers",
      "confirmed",
      "avgBooking",
      "waivers",
    ]);
  });

  it("names the period once, in the picker — not under every card", () => {
    assert.equal(cardSubtitle(manager, "3 new", "Today"), "3 new");
    assert.equal(cardSubtitle(manager, "  ", "Today"), null);
    // The company dashboard still does.
    assert.equal(cardSubtitle(company, "3 new", "Today"), "3 new • Today");
  });

  it("shows new customers under Unique Customers", () => {
    const fn = getCardSubtitleFn(manager, METRIC_CARDS.customers);
    assert.equal(fn?.(data().metrics), "3 new");
  });

  it("uses its own separator on the Waivers sub-line, the company keeps its own", () => {
    const m = data().metrics;
    assert.equal(
      getCardSubtitleFn(manager, METRIC_CARDS.waivers)?.(m),
      "4 signed • 1 pending",
    );
    assert.equal(
      getCardSubtitleFn(company, METRIC_CARDS.waivers)?.(m),
      "4 signed · 1 pending",
    );
  });

  it("opens Online Revenue into receipts by channel, then tickets sold; empty blocks drop", () => {
    const sections = getCardSections(manager, METRIC_CARDS.revenue, receiptsData());
    assert.deepEqual(titles(sections), [
      "Receipts by channel",
      "Attraction tickets sold",
    ]);
    const money = sections![0];
    assert.equal(money.format, "signedCurrency");
    // the server's figures, signed; zero channels drop; no total row is added up on the device
    assert.equal(sectionShowsTotal(money), false);
    assert.deepEqual(
      money.items.map((i) => [i.label, i.count, i.percentage]),
      [
        ["Online revenue", 300, 75],
        ["In-store collected", -100, 25],
      ],
    );
  });

  it("shows the server's onlineRevenue, never totalRevenue, and — when it is missing", () => {
    const card = METRIC_CARDS.revenue;
    assert.equal(card.title, "Online Revenue");
    assert.equal(card.valueField, "onlineRevenue");
    assert.equal("fallbackField" in card, false); // no stand-in figure
    assert.equal(resolveMetricValue(receiptsData().metrics, card), 300);
    // an older server: no onlineRevenue — unavailable, not totalRevenue and not 0
    assert.equal(resolveMetricValue(data().metrics, card), null);
    assert.equal(formatMetricValue(-12.5, card.format), "-$12.50");
    assert.equal(formatMetricValue(0, card.format), "$0.00");
  });

  it("splits Confirmed by how far along, without the pending share", () => {
    const [section] = getCardSections(manager, METRIC_CARDS.confirmed, data())!;
    assert.equal(section.title, "How far along");
    assert.deepEqual(
      section.items.map((i) => [i.label, i.count, i.percentage]),
      [
        ["Confirmed", 3, 50],
        ["Checked-in", 1, 17],
        ["Completed", 2, 33],
      ],
    );
  });

  it("prints no total for overlapping waiver statuses, and labels the age totals", () => {
    const sections = getCardSections(manager, METRIC_CARDS.waivers, data())!;
    assert.deepEqual(titles(sections), [
      "By status",
      "By source",
      "Adult age brackets (signed)",
    ]);
    assert.equal(sectionShowsTotal(sections[0]), false);
    assert.equal(sectionShowsTotal(sections[1]), true);
    assert.equal(sections[2].totalLabel, "Adults with a birthdate");
  });

  it("has nothing to open on a waiver card the server could not count", () => {
    const d = data();
    (d.metrics as Record<string, unknown>).waiverMetricsAvailable = false;
    assert.deepEqual(getCardSections(manager, METRIC_CARDS.waivers, d), []);
  });

  it("does not open Avg Booking", () => {
    assert.deepEqual(getCardSections(manager, METRIC_CARDS.avgBooking, data()), []);
  });

  it("explains Waivers in the manager dashboard's words", () => {
    assert.match(
      getCardInfo(manager, METRIC_CARDS.waivers),
      /same rule the Waiver Records page uses/,
    );
    assert.equal(
      getCardInfo(company, METRIC_CARDS.waivers),
      METRIC_CARDS.waivers.info,
    );
  });
});

describe("attendant dashboard", () => {
  it("opens Online Revenue into receipts by channel only", () => {
    assert.deepEqual(
      titles(getCardSections(attendant, METRIC_CARDS.revenue, receiptsData())),
      ["Receipts by channel"],
    );
  });

  it("shows in-store (and unclassified only when it holds something) under Online Revenue", () => {
    const fn = getCardSubtitleFn(attendant, METRIC_CARDS.revenue);
    assert.equal(fn?.(receiptsData().metrics), "In-store: -$100.00");
    assert.equal(
      fn?.(receiptsData({ unclassifiedReceipts: 25.5 }).metrics),
      "In-store: -$100.00 • Unclassified: $25.50",
    );
    // a missing in-store figure is unavailable, not $0.00
    assert.equal(fn?.(data().metrics), "In-store: —");
  });

  it("keeps Avg Booking on booking revenue, untouched by the receipts change", () => {
    // bookingRevenue 300 / 10 bookings — online revenue and totalRevenue play no part
    assert.equal(computeAvgBooking(receiptsData({ onlineRevenue: -5000 }).metrics), 30);
  });

  it("counts tickets and their takings under Ticket Sales", () => {
    const fn = getCardSubtitleFn(attendant, METRIC_CARDS.ticketSales);
    assert.equal(fn?.(data().metrics), "12 tickets • $100.00");
    assert.deepEqual(
      titles(getCardSections(attendant, METRIC_CARDS.ticketSales, data())),
      ["Attraction tickets by category"],
    );
  });

  it("does not open Pending Approvals", () => {
    assert.deepEqual(getCardSections(attendant, METRIC_CARDS.pending, data()), []);
  });

  it("has no concerns panel; the manager does", () => {
    assert.equal(attendant.showConcerns, false);
    assert.equal(manager.showConcerns, true);
    assert.equal(company.showConcerns, false);
  });
});

describe("company dashboard", () => {
  it("keeps its own breakdown sheet", () => {
    assert.equal(getCardSections(company, METRIC_CARDS.packages, data()), null);
  });
});

describe("new bookings split", () => {
  it("counts by status and package, blank status as pending, no package as Other", () => {
    const split = newBookingBreakdowns([
      { status: "confirmed", packageNameRaw: "Birthday" },
      { status: "", packageNameRaw: null },
      { status: "confirmed", packageNameRaw: "Birthday" },
    ]);
    assert.deepEqual(
      split.newBookingsByStatus.map((i) => [i.label, i.count]),
      [
        ["Confirmed", 2],
        ["Pending", 1],
      ],
    );
    assert.deepEqual(
      split.newBookingsByPackage.map((i) => [i.label, i.count]),
      [
        ["Birthday", 2],
        ["Other", 1],
      ],
    );
  });

  it("rides along on the payload and feeds the New Bookings card", () => {
    const d = withDerivedMetrics(data(), {
      newBookings: 1,
      newBookingBreakdowns: newBookingBreakdowns([
        { status: "pending", packageNameRaw: "Birthday" },
      ]),
    });
    assert.equal(d.metrics.newBookings, 1);
    assert.deepEqual(
      titles(getCardSections(manager, METRIC_CARDS.newBookings, d)),
      ["By status", "By package"],
    );
  });

  it("has nothing to open when the bookings list could not be read", () => {
    assert.deepEqual(
      getCardSections(manager, METRIC_CARDS.newBookings, data()),
      [],
    );
  });
});

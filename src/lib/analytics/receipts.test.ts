import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DAILY_RECEIPTS_EMPTY,
  mapDailyReceipts,
  RECEIPT_COLUMNS,
  RECEIPTS_GROUP_BY_OPTIONS,
  rankByOnlineRevenue,
  receiptFigure,
  receiptsRowHeading,
  signedMoney,
} from "./receipts.ts";
import { accountingReportQuery } from "./accountingScope.ts";
import { presetDates, venueTodayKey } from "./reportDates.ts";

// What GET /api/accounting-analytics/report sends in data.primary.receipts (Backend 2bbd0fa).
const RECEIPTS = {
  group_by: "location",
  start_date: "2026-11-29",
  end_date: "2026-11-30",
  staff_card_column: "online",
  has_unclassified: true,
  days: [
    {
      date: "2026-11-30",
      rows: [
        { key: "location:1", label: "Canton", type: null, online: 120.5, in_store: -20, unclassified: 0, total: 100.5 },
        { key: "location:2", label: "Novi", type: null, online: 0, in_store: 40, unclassified: 5, total: 45 },
      ],
      totals: { online: 120.5, in_store: 20, unclassified: 5, total: 145.5 },
    },
    {
      date: "2026-11-29",
      rows: [{ key: "location:1", label: "Canton", type: null, online: -30, in_store: 0, unclassified: 0, total: -30 }],
      totals: { online: -30, in_store: 0, unclassified: 0, total: -30 },
    },
  ],
  totals: { online: 90.5, in_store: 20, unclassified: 5, total: 115.5 },
};

describe("receiptFigure / signedMoney", () => {
  it("keeps finite numbers exactly as the server sent them, zero and negatives included", () => {
    assert.equal(receiptFigure(12.34), 12.34);
    assert.equal(receiptFigure(0), 0);
    assert.equal(receiptFigure(-5), -5);
  });

  it("treats anything else as unavailable, never as 0", () => {
    for (const raw of [undefined, null, "12.34", "", Number.NaN, Number.POSITIVE_INFINITY, {}, true]) {
      assert.equal(receiptFigure(raw), null, String(raw));
    }
  });

  it("puts the sign before the symbol, shows $0.00 for zero and — for unavailable", () => {
    assert.equal(signedMoney(1234.5), "$1,234.50");
    assert.equal(signedMoney(-1234.5), "-$1,234.50");
    assert.equal(signedMoney(0), "$0.00");
    assert.equal(signedMoney(-0), "$0.00");
    assert.equal(signedMoney(-0.001), "$0.00"); // never "-$0.00"
    assert.equal(signedMoney(null), "—");
    assert.equal(signedMoney(undefined), "—");
    assert.equal(signedMoney(Number.NaN), "—");
  });
});

describe("mapDailyReceipts", () => {
  it("reads days, rows and the server's own totals, newest day first as sent", () => {
    const receipts = mapDailyReceipts(RECEIPTS)!;
    assert.equal(receipts.groupBy, "location");
    assert.equal(receipts.hasUnclassified, true);
    assert.deepEqual(
      receipts.days.map((d) => d.date),
      ["2026-11-30", "2026-11-29"],
    );
    assert.deepEqual(receipts.days[0].rows[0], {
      key: "location:1",
      label: "Canton",
      type: null,
      online: 120.5,
      inStore: -20,
      unclassified: 0,
      total: 100.5,
    });
    assert.deepEqual(receipts.days[1].totals, { online: -30, inStore: 0, unclassified: 0, total: -30 });
    // the grand total is the server's — not re-added from the rows
    assert.deepEqual(receipts.totals, { online: 90.5, inStore: 20, unclassified: 5, total: 115.5 });
  });

  it("reads item grouping with each row's type", () => {
    const receipts = mapDailyReceipts({
      ...RECEIPTS,
      group_by: "item",
      days: [
        {
          date: "2026-11-30",
          rows: [{ key: "item:package|birthday", label: "Birthday", type: "Package", online: 50, in_store: 0, unclassified: 0, total: 50 }],
          totals: { online: 50, in_store: 0, unclassified: 0, total: 50 },
        },
      ],
    })!;
    assert.equal(receipts.groupBy, "item");
    assert.equal(receipts.days[0].rows[0].type, "Package");
    assert.equal(receiptsRowHeading(receipts.groupBy), "Item");
    assert.equal(receiptsRowHeading("location"), "Location");
  });

  it("keeps an empty period as a real, empty report", () => {
    const receipts = mapDailyReceipts({ ...RECEIPTS, has_unclassified: false, days: [], totals: { online: 0, in_store: 0, unclassified: 0, total: 0 } })!;
    assert.deepEqual(receipts.days, []);
    assert.equal(receipts.hasUnclassified, false);
    assert.equal(receipts.totals.total, 0);
    assert.equal(DAILY_RECEIPTS_EMPTY, "No payments or refunds posted on these dates.");
  });

  it("is unavailable (null) when the block is missing or unreadable — never an empty report", () => {
    for (const raw of [undefined, null, "x", [], {}, { ...RECEIPTS, days: "x" }, { ...RECEIPTS, group_by: "channel" }, { ...RECEIPTS, days: [{ rows: [] }] }]) {
      assert.equal(mapDailyReceipts(raw), null, JSON.stringify(raw));
    }
  });

  it("shows an unreadable figure inside a row as unavailable, not as 0", () => {
    const receipts = mapDailyReceipts({
      ...RECEIPTS,
      days: [{ date: "2026-11-30", rows: [{ key: "k", label: "Canton", online: "12", in_store: null }], totals: {} }],
      totals: {},
    })!;
    const row = receipts.days[0].rows[0];
    assert.equal(row.online, null);
    assert.equal(row.inStore, null);
    assert.equal(row.total, null);
    assert.equal(receipts.totals.total, null);
  });
});

describe("Web wording", () => {
  it("uses Web's channel labels and grouping choices", () => {
    assert.deepEqual(
      RECEIPT_COLUMNS.map((c) => c.label),
      ["Online Revenue", "In-Store Collected", "Unclassified Receipts"],
    );
    assert.deepEqual(
      RECEIPTS_GROUP_BY_OPTIONS.map((o) => [o.value, o.label]),
      [
        ["location", "By location"],
        ["item", "By item"],
      ],
    );
  });
});

describe("rankByOnlineRevenue", () => {
  it("ranks by online revenue, negatives below zero, unavailable last, ties in order", () => {
    const rows = [
      { id: 1, onlineRevenue: 50 },
      { id: 2, onlineRevenue: null },
      { id: 3, onlineRevenue: -10 },
      { id: 4, onlineRevenue: 200 },
      { id: 5, onlineRevenue: 50 },
      { id: 6, onlineRevenue: 0 },
      { id: 7, onlineRevenue: null },
    ];
    assert.deepEqual(
      rankByOnlineRevenue(rows).map((r) => r.id),
      [4, 1, 5, 6, 3, 2, 7],
    );
    assert.deepEqual(rows.map((r) => r.id), [1, 2, 3, 4, 5, 6, 7]); // input untouched
  });
});

describe("accountingReportQuery (the request the service sends)", () => {
  it("adds receipts_group_by beside the unchanged location, dates, view and category", () => {
    const qs = new URLSearchParams(
      accountingReportQuery({
        locationId: 3,
        startDate: "2026-11-01",
        endDate: "2026-11-30",
        viewMode: "booked_for",
        categoryFilter: "Birthday",
        receiptsGroupBy: "item",
      }),
    );
    assert.equal(qs.get("location_id"), "3");
    assert.equal(qs.get("start_date"), "2026-11-01");
    assert.equal(qs.get("end_date"), "2026-11-30");
    assert.equal(qs.get("view_mode"), "booked_for");
    assert.equal(qs.get("category_filter"), "Birthday");
    assert.equal(qs.get("receipts_group_by"), "item");
  });

  it("keeps all-locations scope and leaves out empty optional filters", () => {
    const qs = new URLSearchParams(
      accountingReportQuery({ locationId: null, startDate: "2026-11-30", viewMode: "booked_on", receiptsGroupBy: "location" }),
    );
    assert.equal(qs.get("location_id"), "all");
    assert.equal(qs.has("end_date"), false);
    assert.equal(qs.has("category_filter"), false);
    assert.equal(qs.get("receipts_group_by"), "location");
  });
});

describe("venue-date report defaults (America/Detroit, daylight saving included)", () => {
  const at = (iso: string) => venueTodayKey(new Date(iso));

  it("turns the day at the venue's midnight, not the phone's or UTC's", () => {
    assert.equal(at("2026-12-01T04:59:00Z"), "2026-11-30"); // 23:59 EST
    assert.equal(at("2026-12-01T05:00:00Z"), "2026-12-01"); // 00:00 EST
  });

  it("follows the spring-forward day (8 Mar 2026)", () => {
    assert.equal(at("2026-03-08T04:59:00Z"), "2026-03-07"); // 23:59 EST
    assert.equal(at("2026-03-08T05:00:00Z"), "2026-03-08"); // 00:00 EST
    assert.equal(at("2026-03-09T03:59:00Z"), "2026-03-08"); // 23:59 EDT
    assert.equal(at("2026-03-09T04:00:00Z"), "2026-03-09"); // 00:00 EDT
  });

  it("follows the fall-back day (1 Nov 2026)", () => {
    assert.equal(at("2026-11-01T03:59:00Z"), "2026-10-31"); // 23:59 EDT
    assert.equal(at("2026-11-01T04:00:00Z"), "2026-11-01"); // 00:00 EDT
    assert.equal(at("2026-11-02T04:59:00Z"), "2026-11-01"); // 23:59 EST
    assert.equal(at("2026-11-02T05:00:00Z"), "2026-11-02"); // 00:00 EST
  });

  it("counts the quick picks from the venue's today", () => {
    const now = new Date("2026-12-01T05:00:00Z");
    assert.deepEqual(presetDates("today", now), { start: "2026-12-01", end: "2026-12-01" });
    assert.deepEqual(presetDates("yesterday", now), { start: "2026-11-30", end: "2026-11-30" });
    assert.deepEqual(presetDates("7d", now), { start: "2026-11-25", end: "2026-12-01" });
    assert.deepEqual(presetDates("month", now), { start: "2026-12-01", end: "2026-12-01" });
    // just before the venue's midnight it is still the previous day there
    assert.deepEqual(presetDates("today", new Date("2026-12-01T04:59:00Z")), {
      start: "2026-11-30",
      end: "2026-11-30",
    });
  });
});

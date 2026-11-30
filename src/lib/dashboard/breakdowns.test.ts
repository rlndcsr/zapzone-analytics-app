import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  bookingStatusLabel,
  buildBreakdown,
  buildMoneyBreakdown,
  countBreakdown,
  percentageOf,
  rescaleBreakdown,
} from "./breakdowns.ts";

describe("buildMoneyBreakdown (receipts by channel, Web parity)", () => {
  const view = (rows: { label: string; count: number | null | undefined }[]) =>
    buildMoneyBreakdown(rows).map((r) => [r.label, r.count, r.percentage]);
  const shareOk = (rows: { percentage: number }[]) =>
    rows.every((r) => Number.isFinite(r.percentage) && r.percentage >= 0 && r.percentage <= 100);

  it("shares positive receipts by size", () => {
    assert.deepEqual(view([{ label: "Online", count: 300 }, { label: "In-store", count: 100 }]), [
      ["Online", 300, 75],
      ["In-store", 100, 25],
    ]);
  });

  it("keeps a refund-driven negative signed, sharing by everything that moved", () => {
    assert.deepEqual(view([{ label: "Online", count: 150 }, { label: "In-store", count: -50 }]), [
      ["Online", 150, 75],
      ["In-store", -50, 25],
    ]);
    assert.deepEqual(view([{ label: "Online", count: -40 }]), [["Online", -40, 100]]);
  });

  it("drops zero rows, and returns nothing at all when everything is zero (no 0/0)", () => {
    assert.deepEqual(view([{ label: "Online", count: 0 }, { label: "In-store", count: 80 }]), [["In-store", 80, 100]]);
    assert.deepEqual(view([{ label: "Online", count: 0 }, { label: "In-store", count: 0 }]), []);
    assert.deepEqual(view([]), []);
  });

  it("drops unavailable amounts rather than show them as zero or let them poison the shares", () => {
    const rows = buildMoneyBreakdown([
      { label: "Online", count: 90 },
      { label: "In-store", count: null },
      { label: "Unclassified", count: undefined },
      { label: "Bad", count: Number.NaN },
      { label: "Worse", count: Number.POSITIVE_INFINITY },
      { label: "Other", count: 10 },
    ]);
    assert.deepEqual(
      rows.map((r) => [r.label, r.count, r.percentage]),
      [
        ["Online", 90, 90],
        ["Other", 10, 10],
      ],
    );
    assert.equal(shareOk(rows), true);
  });

  it("never rewrites the amounts it is given", () => {
    const rows = buildMoneyBreakdown([{ label: "Online", count: 12.345 }, { label: "In-store", count: -0.5 }]);
    assert.deepEqual(rows.map((r) => r.count), [12.345, -0.5]);
    assert.equal(shareOk(rows), true);
  });
});

describe("percentageOf", () => {
  it("rounds, and is 0 over an empty total", () => {
    assert.equal(percentageOf(1, 3), 33);
    assert.equal(percentageOf(2, 3), 67);
    assert.equal(percentageOf(5, 0), 0);
  });
});

describe("buildBreakdown", () => {
  it("drops zero rows but percents over the whole total", () => {
    assert.deepEqual(
      buildBreakdown([
        { label: "Package bookings", count: 75 },
        { label: "Attraction tickets", count: 25 },
        { label: "Event tickets", count: 0 },
      ]),
      [
        { label: "Package bookings", count: 75, percentage: 75 },
        { label: "Attraction tickets", count: 25, percentage: 25 },
      ],
    );
  });
});

describe("rescaleBreakdown", () => {
  const statusRows = [
    { label: "Pending", status: "pending", count: 5, percentage: 50 },
    { label: "Confirmed", status: "confirmed", count: 2, percentage: 20 },
    { label: "Checked-in", status: "checked-in", count: 1, percentage: 10 },
    { label: "Completed", status: "completed", count: 2, percentage: 20 },
  ];

  it("keys off the status slug and re-percents without the rest", () => {
    assert.deepEqual(
      rescaleBreakdown(statusRows, ["confirmed", "checked-in", "completed"]),
      [
        { label: "Confirmed", count: 2, percentage: 40 },
        { label: "Checked-in", count: 1, percentage: 20 },
        { label: "Completed", count: 2, percentage: 40 },
      ],
    );
  });

  it("falls back to the label when a row has no slug", () => {
    const rows = [{ label: "Confirmed", count: 3, percentage: 100 }];
    assert.deepEqual(rescaleBreakdown(rows, ["confirmed"]), [
      { label: "Confirmed", count: 3, percentage: 100 },
    ]);
  });

  it("is empty for a missing list", () => {
    assert.deepEqual(rescaleBreakdown(undefined, ["confirmed"]), []);
  });
});

describe("countBreakdown", () => {
  it("counts in first-seen order", () => {
    assert.deepEqual(
      countBreakdown(["b", "a", "b", "b"], (x) => x),
      [
        { label: "b", count: 3, percentage: 75 },
        { label: "a", count: 1, percentage: 25 },
      ],
    );
  });
});

describe("bookingStatusLabel", () => {
  it("capitalises the first letter and treats blank as pending", () => {
    assert.equal(bookingStatusLabel("checked-in"), "Checked-in");
    assert.equal(bookingStatusLabel("CONFIRMED"), "Confirmed");
    assert.equal(bookingStatusLabel(""), "Pending");
    assert.equal(bookingStatusLabel(null), "Pending");
  });
});

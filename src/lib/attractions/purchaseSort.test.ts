import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  compareSortValues,
  isPurchaseSortKey,
  nextPurchaseSort,
  sortPurchases,
  type SortablePurchase,
} from "./purchaseSort.ts";

const row = (id: number, over: Partial<SortablePurchase> = {}): SortablePurchase => ({
  id,
  customerName: "Guest",
  attractionName: "Skate Admission",
  quantity: 1,
  totalAmount: 10,
  amountPaid: 10,
  paymentMethod: "authorize.net",
  createdAt: "2026-12-01T10:00:00.000000Z",
  scheduledDate: null,
  scheduledTime: null,
  status: "confirmed",
  ...over,
});

const ids = (rows: SortablePurchase[]) => rows.map((r) => r.id);

describe("Manage Purchases sort (web AttractionPurchases + useAdminTable)", () => {
  it("cycles a header ascending, descending, then off; a new header starts ascending", () => {
    const asc = nextPurchaseSort(null, "total");
    assert.deepEqual(asc, { key: "total", direction: "asc" });
    const desc = nextPurchaseSort(asc, "total");
    assert.deepEqual(desc, { key: "total", direction: "desc" });
    assert.equal(nextPurchaseSort(desc, "total"), null);
    assert.deepEqual(nextPurchaseSort(desc, "customer"), { key: "customer", direction: "asc" });
  });

  it("sorts only the web's sortable columns", () => {
    for (const key of ["customer", "attraction", "quantity", "total", "paid", "paymentMethod", "purchaseDate", "scheduled", "status"]) {
      assert.equal(isPurchaseSortKey(key), true, key);
    }
    for (const key of ["actions", "id", "category", "duration", "toString"]) {
      assert.equal(isPurchaseSortKey(key), false, key);
    }
  });

  it("compares numbers by value and text case-insensitively with numbers in order", () => {
    assert.ok(compareSortValues(2, 10) < 0);
    assert.equal(compareSortValues("lisa", "Lisa"), 0);
    assert.ok(compareSortValues("Room 2", "Room 10") < 0);
  });

  it("lists the newest purchase date first by default, ties newest id first", () => {
    const rows = [
      row(1, { createdAt: "2026-12-01T10:00:00Z" }),
      row(3, { createdAt: "2026-11-30T09:00:00Z" }),
      row(2, { createdAt: "2026-12-01T10:00:00Z" }),
      row(4, { createdAt: "" }),
    ];
    assert.deepEqual(ids(sortPurchases(rows, null)), [2, 1, 3, 4]);
    // The input is left as it was.
    assert.deepEqual(ids(rows), [1, 3, 2, 4]);
  });

  it("sorts a column both ways and keeps ties newest id first, as the web loads them", () => {
    const rows = [
      row(1, { totalAmount: 19.93 }),
      row(2, { totalAmount: 14.27 }),
      row(3, { totalAmount: 52.44 }),
      row(4, { totalAmount: 14.27 }),
    ];
    assert.deepEqual(ids(sortPurchases(rows, { key: "total", direction: "asc" })), [4, 2, 1, 3]);
    assert.deepEqual(ids(sortPurchases(rows, { key: "total", direction: "desc" })), [3, 1, 4, 2]);
  });

  it("sorts customers, payment on the stored method, and status as text", () => {
    const rows = [
      row(1, { customerName: "thomas Kimball", paymentMethod: "in-store", status: "pending" }),
      row(2, { customerName: "Chelsea Tarrien", paymentMethod: "authorize.net", status: "checked-in" }),
      row(3, { customerName: "Lisa Andrus", paymentMethod: "", status: "confirmed" }),
    ];
    assert.deepEqual(ids(sortPurchases(rows, { key: "customer", direction: "asc" })), [2, 3, 1]);
    assert.deepEqual(ids(sortPurchases(rows, { key: "paymentMethod", direction: "asc" })), [3, 2, 1]);
    assert.deepEqual(ids(sortPurchases(rows, { key: "status", direction: "desc" })), [1, 3, 2]);
  });

  it("sorts Scheduled on date then time, unscheduled first when ascending", () => {
    const rows = [
      row(1, { scheduledDate: "2026-12-06T00:00:00.000000Z", scheduledTime: "13:00:00" }),
      row(2, { scheduledDate: "2026-12-06", scheduledTime: "12:00:00" }),
      row(3, { scheduledDate: null }),
      row(4, { scheduledDate: "2026-11-28", scheduledTime: null }),
    ];
    assert.deepEqual(ids(sortPurchases(rows, { key: "scheduled", direction: "asc" })), [3, 4, 2, 1]);
  });

  it("sorts quantity, paid and purchase date as numbers", () => {
    const rows = [
      row(1, { quantity: 10, amountPaid: 5, createdAt: "2026-12-06T09:54:00Z" }),
      row(2, { quantity: 2, amountPaid: 50, createdAt: "2026-11-29T01:54:00Z" }),
      row(3, { quantity: 5, amountPaid: 0, createdAt: "2026-12-01T00:30:00Z" }),
    ];
    assert.deepEqual(ids(sortPurchases(rows, { key: "quantity", direction: "asc" })), [2, 3, 1]);
    assert.deepEqual(ids(sortPurchases(rows, { key: "paid", direction: "desc" })), [2, 1, 3]);
    assert.deepEqual(ids(sortPurchases(rows, { key: "purchaseDate", direction: "asc" })), [2, 3, 1]);
  });
});

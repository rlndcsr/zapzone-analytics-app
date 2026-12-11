import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isFeeSortKey, nextFeeSort, sortFeeSupports, type SortableFee } from "./feeSupportSort.ts";

type Row = SortableFee & { id: number };

const fee = (id: number, over: Partial<SortableFee> = {}): Row => ({
  id,
  feeName: "Venue Fee",
  feeAmount: 4.87,
  calculationType: "percentage",
  applicationType: "additive",
  chargeType: "fee",
  depositFlag: "order",
  entityType: "package",
  appliesToAll: true,
  entityCount: 0,
  locationName: "",
  status: "active",
  createdAt: "2026-12-01T10:00:00.000000Z",
  ...over,
});

const ids = (rows: Row[]) => rows.map((r) => r.id);

describe("Fee Supports sort (web FeeSupports + useAdminTable)", () => {
  it("cycles a header ascending, descending, then off", () => {
    const asc = nextFeeSort(null, "amount");
    assert.deepEqual(asc, { key: "amount", direction: "asc" });
    const desc = nextFeeSort(asc, "amount");
    assert.deepEqual(desc, { key: "amount", direction: "desc" });
    assert.equal(nextFeeSort(desc, "amount"), null);
  });

  it("sorts the web's visible sortable columns, not Actions", () => {
    for (const key of ["feeName", "amount", "calculation", "application", "chargeType", "addOnDeposit", "entityType", "entities", "location", "status"]) {
      assert.equal(isFeeSortKey(key), true, key);
    }
    for (const key of ["actions", "toString"]) assert.equal(isFeeSortKey(key), false, key);
  });

  it("lists the newest created first by default; ties keep the server's name order", () => {
    // Server order: fee name A–Z.
    const rows = [
      fee(1, { feeName: "Booking Fee", createdAt: "2026-12-05T00:00:00Z" }),
      fee(2, { feeName: "Booking Fee", createdAt: "2026-12-05T00:00:00Z" }),
      fee(3, { feeName: "Sock and Waiver Fee", createdAt: "2026-11-01T00:00:00Z" }),
      fee(4, { feeName: "Venue Fee", createdAt: "2026-12-07T00:00:00Z" }),
      fee(5, { feeName: "Zeta Fee", createdAt: null }),
    ];
    assert.deepEqual(ids(sortFeeSupports(rows, null)), [4, 1, 2, 3, 5]);
    assert.deepEqual(ids(rows), [1, 2, 3, 4, 5]);
  });

  it("sorts amount as a number and fee name as case-insensitive text", () => {
    const rows = [
      fee(1, { feeName: "venue Fee", feeAmount: 4.87 }),
      fee(2, { feeName: "Booking Fee", feeAmount: 3.5 }),
      fee(3, { feeName: "Sock and Waiver Fee", feeAmount: 33.99 }),
    ];
    assert.deepEqual(ids(sortFeeSupports(rows, { key: "amount", direction: "asc" })), [2, 1, 3]);
    assert.deepEqual(ids(sortFeeSupports(rows, { key: "amount", direction: "desc" })), [3, 1, 2]);
    assert.deepEqual(ids(sortFeeSupports(rows, { key: "feeName", direction: "asc" })), [2, 3, 1]);
  });

  it("puts an All rule after every counted one, and company-wide reads All Locations", () => {
    const rows = [
      fee(1, { appliesToAll: true, locationName: "" }),
      fee(2, { appliesToAll: false, entityCount: 5, locationName: "Farmington | Zap Zone" }),
      fee(3, { appliesToAll: false, entityCount: 12, locationName: "Brighton | Zap Zone" }),
    ];
    assert.deepEqual(ids(sortFeeSupports(rows, { key: "entities", direction: "asc" })), [2, 3, 1]);
    assert.deepEqual(ids(sortFeeSupports(rows, { key: "location", direction: "asc" })), [1, 3, 2]);
  });

  it("sorts Add On Deposit and Status on the words the web shows, ties in server order", () => {
    const rows = [
      fee(1, { depositFlag: "order", status: "inactive" }),
      fee(2, { depositFlag: "deposit", status: "active" }),
      fee(3, { depositFlag: "not_reported", status: "active" }),
    ];
    // "Added on deposit" < "In order total" (unconfirmed reads as the order total, as on the web).
    assert.deepEqual(ids(sortFeeSupports(rows, { key: "addOnDeposit", direction: "asc" })), [2, 1, 3]);
    assert.deepEqual(ids(sortFeeSupports(rows, { key: "status", direction: "desc" })), [1, 2, 3]);
  });

  it("sorts the type columns on their stored values", () => {
    const rows = [
      fee(1, { entityType: "package", calculationType: "percentage", chargeType: "tax" }),
      fee(2, { entityType: "attraction", calculationType: "fixed", chargeType: "fee" }),
      fee(3, { entityType: "event", calculationType: "percentage", chargeType: "fee" }),
    ];
    assert.deepEqual(ids(sortFeeSupports(rows, { key: "entityType", direction: "asc" })), [2, 3, 1]);
    assert.deepEqual(ids(sortFeeSupports(rows, { key: "calculation", direction: "asc" })), [2, 1, 3]);
    assert.deepEqual(ids(sortFeeSupports(rows, { key: "chargeType", direction: "desc" })), [1, 2, 3]);
  });
});

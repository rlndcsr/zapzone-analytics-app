import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  appliedFeesFromBreakdown,
  appliedFeesFromDrafts,
  bookingFeePayload,
  feeDraftsFromSaved,
  feeRowKey,
  feeSupportIdOf,
  type BreakdownFeeRow,
  type FeeDraft,
  type QuoteFeeRow,
} from "./appliedFeeIdentity.ts";

// ---- Frozen copies of the mappings as they were at c2bf944, for the regression checks (F3) ----

/** pricingService.buildAppliedFees before WS4 Phase 2. */
const legacyCreateRows = (fees: readonly BreakdownFeeRow[]) =>
  fees.map((f) => ({
    fee_name: f.fee_name,
    fee_amount: f.fee_amount,
    fee_application_type: f.fee_application_type,
  }));

/** The updateBooking applied_fees mapping before WS4 Phase 2. */
const legacyBookingRow = (fee: QuoteFeeRow) => ({
  fee_name: fee.feeName,
  fee_amount: fee.feeAmount,
  fee_application_type: fee.feeApplicationType,
  ...(fee.feeLabel != null ? { fee_label: fee.feeLabel } : {}),
  ...(fee.feeCalculationType != null ? { fee_calculation_type: fee.feeCalculationType } : {}),
});

/** The edit-purchase screens' parser and save mapping before WS4 Phase 2. */
const num = (v: string) => parseFloat(v) || 0;
const legacyEditRows = (drafts: readonly FeeDraft[]) =>
  drafts.map((f) => ({
    fee_name: f.fee_name,
    fee_amount: num(f.fee_amount),
    fee_application_type: f.fee_application_type,
  }));

/** Everything a row sends except the approved new field. */
const withoutId = (row: object) => {
  const copy: Record<string, unknown> = { ...(row as Record<string, unknown>) };
  delete copy.fee_support_id;
  return copy;
};

const breakdownRow = (over: Partial<BreakdownFeeRow> = {}): BreakdownFeeRow => ({
  fee_support_id: 11,
  fee_name: "Service Fee",
  fee_amount: 4.5,
  fee_application_type: "additive",
  ...over,
});

describe("feeSupportIdOf (A1)", () => {
  it("keeps positive safe integers", () => {
    assert.equal(feeSupportIdOf(11), 11);
    assert.equal(feeSupportIdOf(1), 1);
    assert.equal(feeSupportIdOf(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
  });

  it("drops everything else, coercing nothing", () => {
    const rejected: unknown[] = [
      0,
      -3,
      1.5,
      "11",
      "",
      null,
      undefined,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 2,
      true,
      {},
      [11],
    ];
    for (const raw of rejected) assert.equal(feeSupportIdOf(raw), null, String(raw));
  });
});

describe("create payloads (LP2)", () => {
  it("gives every row its own breakdown id, in order — same names stay distinct", () => {
    const rows = appliedFeesFromBreakdown([
      breakdownRow({ fee_support_id: 11, fee_amount: 3.5 }),
      breakdownRow({ fee_support_id: 12, fee_amount: 1.2 }),
    ]);
    assert.deepEqual(rows, [
      { fee_name: "Service Fee", fee_amount: 3.5, fee_application_type: "additive", fee_support_id: 11 },
      { fee_name: "Service Fee", fee_amount: 1.2, fee_application_type: "additive", fee_support_id: 12 },
    ]);
  });

  it("sends null, never 0 or a guess, for a row without a valid id (verified nullable)", () => {
    const rows = appliedFeesFromBreakdown([
      breakdownRow({ fee_support_id: null }),
      breakdownRow({ fee_support_id: 0 as unknown as number }),
      breakdownRow({ fee_support_id: 7 }),
    ]);
    assert.deepEqual(
      rows.map((r) => r.fee_support_id),
      [null, null, 7],
    );
  });

  it("changes nothing but the id against the old builder (F3)", () => {
    const fees = [
      breakdownRow({ fee_amount: 4.875, fee_application_type: "inclusive" }),
      breakdownRow({ fee_support_id: null, fee_name: "Venue Fee", fee_amount: 0 }),
      breakdownRow({ fee_support_id: 12, fee_name: "Sales Tax", fee_amount: 1.06 }),
    ];
    assert.deepEqual(appliedFeesFromBreakdown(fees).map(withoutId), legacyCreateRows(fees));
    assert.deepEqual(appliedFeesFromBreakdown([]), []);
  });
});

describe("booking update payloads from the reprice quote (LP3)", () => {
  const quoteRow = (over: Partial<QuoteFeeRow> = {}): QuoteFeeRow => ({
    feeName: "Service Fee",
    feeLabel: "4.5%",
    feeAmount: 4.5,
    feeCalculationType: "percentage",
    feeApplicationType: "additive",
    feeSupportId: 11,
    ...over,
  });

  it("carries the server's id for each persist_fees row", () => {
    assert.deepEqual(bookingFeePayload(quoteRow()), {
      fee_name: "Service Fee",
      fee_amount: 4.5,
      fee_application_type: "additive",
      fee_label: "4.5%",
      fee_calculation_type: "percentage",
      fee_support_id: 11,
    });
  });

  it("omits the id when the quote row has none, as Web sends persist_fees as received", () => {
    for (const feeSupportId of [null, undefined, 0, -1]) {
      assert.equal("fee_support_id" in bookingFeePayload(quoteRow({ feeSupportId })), false);
    }
  });

  it("changes nothing but the id against the old mapping (F3)", () => {
    const rows = [
      quoteRow(),
      quoteRow({ feeLabel: null, feeCalculationType: null, feeSupportId: null, feeAmount: 2 }),
      quoteRow({ feeApplicationType: "inclusive", feeSupportId: 12 }),
    ];
    for (const row of rows) assert.deepEqual(withoutId(bookingFeePayload(row)), legacyBookingRow(row));
  });
});

describe("purchase edits: load → edit → save (LP4/LP5, F2)", () => {
  const saved = [
    { fee_name: "City Tax", fee_amount: 2, fee_application_type: "additive" as const, fee_support_id: 7 },
    { fee_name: "Legacy fee", fee_amount: 1, fee_application_type: "additive" as const },
    // the id of a fee support deleted since — still a valid reference the server resolves
    { fee_name: "Old service", fee_amount: 3, fee_application_type: "inclusive" as const, fee_support_id: 9001 },
  ];

  it("keeps each stored id on its own draft, and none on a historical row", () => {
    const drafts = feeDraftsFromSaved(saved);
    assert.deepEqual(drafts, [
      { fee_name: "City Tax", fee_amount: "2", fee_application_type: "additive", fee_support_id: 7 },
      { fee_name: "Legacy fee", fee_amount: "1", fee_application_type: "additive" },
      { fee_name: "Old service", fee_amount: "3", fee_application_type: "inclusive", fee_support_id: 9001 },
    ]);
  });

  it("never loads an invalid stored id", () => {
    const drafts = feeDraftsFromSaved([
      { fee_name: "A", fee_amount: 1, fee_application_type: "additive", fee_support_id: 0 },
      { fee_name: "B", fee_amount: 1, fee_application_type: "additive", fee_support_id: "7" as unknown as number },
    ]);
    assert.equal(drafts.some((d) => "fee_support_id" in d), false);
  });

  it("keeps the id through rename, amount and type edits made the screens' way (spread)", () => {
    const drafts = feeDraftsFromSaved(saved);
    drafts[0] = { ...drafts[0], fee_name: "City Tax (renamed)" };
    drafts[0] = { ...drafts[0], fee_amount: "2.50" };
    drafts[0] = { ...drafts[0], fee_application_type: "inclusive" };
    assert.deepEqual(appliedFeesFromDrafts(drafts, num)[0], {
      fee_name: "City Tax (renamed)",
      fee_amount: 2.5,
      fee_application_type: "inclusive",
      fee_support_id: 7,
    });
  });

  it("drops the id with a removed row, and a new manual row inherits none", () => {
    let drafts = feeDraftsFromSaved(saved);
    drafts = drafts.filter((_, i) => i !== 0); // Remove "City Tax"
    drafts = [...drafts, { fee_name: "", fee_amount: "0", fee_application_type: "additive" }]; // + Add Fee
    drafts[drafts.length - 1] = { ...drafts[drafts.length - 1], fee_name: "City Tax", fee_amount: "5" };
    const rows = appliedFeesFromDrafts(drafts, num);
    assert.deepEqual(
      rows.map((r) => [r.fee_name, r.fee_support_id]),
      [
        ["Legacy fee", undefined],
        ["Old service", 9001],
        ["City Tax", undefined], // same name as the removed row, still no id
      ],
    );
    assert.equal(rows.some((r) => r.fee_support_id === 7), false);
  });

  it("does not reassign ids between rows that share a name", () => {
    const drafts = feeDraftsFromSaved([
      { fee_name: "Service Fee", fee_amount: 1, fee_application_type: "additive", fee_support_id: 11 },
      { fee_name: "Service Fee", fee_amount: 2, fee_application_type: "additive", fee_support_id: 12 },
    ]);
    const swapped = [drafts[1], drafts[0]];
    assert.deepEqual(
      appliedFeesFromDrafts(swapped, num).map((r) => [r.fee_amount, r.fee_support_id]),
      [
        [2, 12],
        [1, 11],
      ],
    );
  });

  it("reads amounts with the screens' own parser, changing nothing but the id (F3)", () => {
    const drafts: FeeDraft[] = [
      { fee_name: "A", fee_amount: "12.345", fee_application_type: "additive", fee_support_id: 7 },
      { fee_name: "B", fee_amount: "", fee_application_type: "inclusive" },
      { fee_name: "C", fee_amount: "abc", fee_application_type: "additive", fee_support_id: 8 },
    ];
    assert.deepEqual(appliedFeesFromDrafts(drafts, num).map(withoutId), legacyEditRows(drafts));
  });
});

describe("feeRowKey (A3)", () => {
  const unique = (keys: string[]) => new Set(keys).size === keys.length;

  it("is unique for rows without ids, with a shared id, with shared names, and mixed", () => {
    assert.equal(unique([{}, { fee_support_id: null }, { fee_support_id: 0 }].map(feeRowKey)), true);
    assert.equal(unique([{ fee_support_id: 11 }, { fee_support_id: 11 }].map(feeRowKey)), true);
    assert.equal(
      unique([{ fee_support_id: 11 }, {}, { fee_support_id: 12 }, { fee_support_id: null }].map(feeRowKey)),
      true,
    );
    assert.equal(feeRowKey({ fee_support_id: 11 }, 2), "fs-11-2");
    assert.equal(feeRowKey({ fee_support_id: null }, 2), "fee-2");
  });
});

// Which fee support each applied fee came from (WS4 Phase 2, specs/004-checkout-fee-identification).
// Reports count an applied fee as a Customer Fee or as Tax Charged by its `fee_support_id`
// (Backend 2bbd0fa AccountingReportService::isTaxCharge); without it they fall back to the fee's
// name, which goes wrong when two fee supports share a name. So the id the server gave for a fee row
// travels with that same row, and with nothing else: never looked up, never matched by name or
// position, never invented. Amounts are copied, never computed, here.

export type FeeApplicationType = "additive" | "inclusive";

/**
 * A fee-support id as the server sends it: a JSON number that is a positive safe integer. Anything
 * else — 0, negative, fractional, a numeric string, NaN, Infinity, beyond the safe range, missing —
 * is no id. Nothing is coerced: an id that can't be trusted is dropped, never repaired.
 */
export function feeSupportIdOf(raw: unknown): number | null {
  return typeof raw === "number" && Number.isSafeInteger(raw) && raw > 0 ? raw : null;
}

const idField = (raw: unknown): { fee_support_id?: number } => {
  const id = feeSupportIdOf(raw);
  return id != null ? { fee_support_id: id } : {};
};

/** One row of a for-entity fee breakdown, as far as a checkout payload needs it. */
export type BreakdownFeeRow = {
  fee_support_id: number | null;
  fee_name: string;
  fee_amount: number;
  fee_application_type: FeeApplicationType;
};

/** A create-checkout `applied_fees` row (booking, attraction purchase, event purchase). */
export type CreateAppliedFeeRow = {
  fee_name: string;
  fee_amount: number;
  fee_application_type: FeeApplicationType;
  /** Always present on create, as Web sends it: the row's own id, else null. */
  fee_support_id: number | null;
};

/** Create payloads: one row per breakdown row, in order, each with its own id (or null). */
export function appliedFeesFromBreakdown(fees: readonly BreakdownFeeRow[]): CreateAppliedFeeRow[] {
  return fees.map((fee) => ({
    fee_name: fee.fee_name,
    fee_amount: fee.fee_amount,
    fee_application_type: fee.fee_application_type,
    fee_support_id: feeSupportIdOf(fee.fee_support_id),
  }));
}

/** A fee row of a booking reprice quote (`persist_fees`), as Mobile keeps it. */
export type QuoteFeeRow = {
  feeName: string;
  feeLabel: string | null;
  feeAmount: number;
  feeCalculationType: "fixed" | "percentage" | null;
  feeApplicationType: FeeApplicationType;
  feeSupportId?: number | null;
};

/**
 * A booking update `applied_fees` row: exactly what Edit Booking has always sent, plus the
 * quote row's own id when it has one (omitted otherwise, as Web sends `persist_fees` as received).
 */
export function bookingFeePayload(fee: QuoteFeeRow): Record<string, unknown> {
  return {
    fee_name: fee.feeName,
    fee_amount: fee.feeAmount,
    fee_application_type: fee.feeApplicationType,
    ...(fee.feeLabel != null ? { fee_label: fee.feeLabel } : {}),
    ...(fee.feeCalculationType != null ? { fee_calculation_type: fee.feeCalculationType } : {}),
    ...idField(fee.feeSupportId),
  };
}

/** A fee stored on a saved purchase, as loaded for editing. */
export type SavedFeeRow = {
  fee_name: string;
  fee_amount: number;
  fee_application_type: FeeApplicationType;
  fee_support_id?: number | null;
};

/**
 * One editable fee row on a purchase edit. The id rides on the row itself: the screens' edits copy
 * the row with a spread (rename, amount, type keep it), Remove filters the row out (its id goes with
 * it), and "+ Add Fee" appends a fresh row without one.
 */
export type FeeDraft = {
  fee_name: string;
  fee_amount: string;
  fee_application_type: FeeApplicationType;
  fee_support_id?: number;
};

export function feeDraftsFromSaved(saved: readonly SavedFeeRow[]): FeeDraft[] {
  return saved.map((fee) => ({
    fee_name: fee.fee_name,
    fee_amount: String(fee.fee_amount),
    fee_application_type: fee.fee_application_type,
    ...idField(fee.fee_support_id),
  }));
}

/** A purchase update `applied_fees` row: the draft's own id when it has one, omitted otherwise. */
export type EditAppliedFeeRow = {
  fee_name: string;
  fee_amount: number;
  fee_application_type: FeeApplicationType;
  fee_support_id?: number;
};

/** Purchase update payloads; the amount is read by the screen's own parser, exactly as before. */
export function appliedFeesFromDrafts(
  drafts: readonly FeeDraft[],
  parseAmount: (value: string) => number,
): EditAppliedFeeRow[] {
  return drafts.map((draft) => ({
    fee_name: draft.fee_name,
    fee_amount: parseAmount(draft.fee_amount),
    fee_application_type: draft.fee_application_type,
    ...idField(draft.fee_support_id),
  }));
}

/**
 * A React list key for a fee row — presentation only, never read to decide what is sent. The index
 * keeps it unique when rows share an id or a name, or have none.
 */
export function feeRowKey(fee: { fee_support_id?: number | null }, index: number): string {
  const id = feeSupportIdOf(fee.fee_support_id);
  return id != null ? `fs-${id}-${index}` : `fee-${index}`;
}

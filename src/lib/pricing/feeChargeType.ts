// A fee support's charge type: whether reports count it as a Customer fee or as Tax (Web Admin
// 47b70b1, Backend 2bbd0fa `fee_supports.charge_type`). Reading the stored value and deciding what
// a save sends are kept apart on purpose: what is SHOWN for an odd stored value is a fallback, and
// a fallback must never be written back by a save that did not touch it.
// See specs/lite/bang-1126-ws4-phase1-fee-charge-type.md.

export type FeeChargeType = "fee" | "tax";

/** What a new fee support is, unless staff say otherwise (Backend column default, Web form default). */
export const DEFAULT_FEE_CHARGE_TYPE: FeeChargeType = "fee";

/** The Web Admin choices, in its order and wording. */
export const FEE_CHARGE_TYPE_OPTIONS: { label: string; value: FeeChargeType }[] = [
  { label: "Customer fee", value: "fee" },
  { label: "Tax", value: "tax" },
];

/** The Web Admin hint under the choice. */
export const FEE_CHARGE_TYPE_HINT =
  "Reports count taxes as Tax Charged and every other charge as Customer Fees.";

export const isFeeChargeType = (value: unknown): value is FeeChargeType =>
  value === "fee" || value === "tax";

/**
 * How a stored value is shown — exactly as the server reports it (`FeeSupport::chargeType()`): only
 * `"tax"` is Tax; anything else, missing or not understood, is a Customer fee. Never read from the
 * fee's name.
 */
export function normalizeFeeChargeType(raw: unknown): FeeChargeType {
  return raw === "tax" ? "tax" : "fee";
}

export function feeChargeTypeLabel(type: FeeChargeType): string {
  return type === "tax" ? "Tax" : "Customer fee";
}

/**
 * The `charge_type` a save sends.
 * - Create: always, as Web does — the chosen value, or the default if somehow not a valid one.
 * - Edit: only when staff changed it from what the record opened with. Unchanged — including picked
 *   and then put back, or a record whose stored value was only shown by fallback — sends nothing,
 *   so the server keeps exactly what it has (`sometimes|in:fee,tax`). A record that never loaded has
 *   no starting point, so it sends nothing either.
 */
export function feeChargeTypePayload({
  editing,
  loaded,
  chosen,
}: {
  editing: boolean;
  /** The classification the edit form opened with; null until the record has loaded. */
  loaded: FeeChargeType | null;
  chosen: unknown;
}): { charge_type?: FeeChargeType } {
  if (!editing) {
    return { charge_type: isFeeChargeType(chosen) ? chosen : DEFAULT_FEE_CHARGE_TYPE };
  }
  if (loaded == null || !isFeeChargeType(chosen) || chosen === loaded) return {};
  return { charge_type: chosen };
}

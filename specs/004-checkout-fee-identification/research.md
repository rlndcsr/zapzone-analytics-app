# Research: Checkout Fee Identification (WS4 Phase 2)

Phase 0 for [plan.md](plan.md). The spec's evidence baseline already establishes the Backend and Web facts; this file
records the design decisions that follow from them and from the Mobile audit (F1–F4).

## R1 — What counts as a valid fee-support id (F1)

- **Decision**: `feeSupportIdOf(raw)` returns `raw` only when it is a JSON number for which
  `Number.isSafeInteger(raw)` holds and `raw > 0`. Otherwise it returns `null`. Strings, `0`, negatives, fractions,
  `NaN`, `Infinity`, booleans and objects all become `null`.
- **Rationale**:
  - The Backend serialises the Eloquent key as a JSON integer (`FeeSupport::getPriceBreakdown`: `$this->id`), and
    validates `integer`.
  - Accepting numeric strings would mean parsing data the server never sends.
  - Rejecting them can't fabricate an id; at worst the row falls back to name matching, which is today's behaviour.
- **Not claimed**: Mobile validation doesn't stop the Backend accepting a foreign or non-existent id. That
  limitation is recorded as **KL-PRICE-012**, and Backend remediation is out of scope.

## R2 — Where ids may come from (F1, FR-005)

- **Decision**: an id may only be copied from the **same row** of server data for the current transaction:
  - a create-flow row from its own `/fee-supports/for-entity` breakdown row;
  - an Edit Booking row from its own reprice `persist_fees` row;
  - a purchase-edit row from its own stored `applied_fees` row on that purchase.

  Mobile does no lookups, makes no new requests, and never matches by name or position.
- **Rationale**: these are the only places Web takes ids from.

## R3 — Null versus omission per endpoint

- **Decision**:
  - **create** flows send `fee_support_id: <id or null>` on every row, matching Web `buildAppliedFees` (`?? null`);
  - **edit** flows (booking update, purchase updates) send the id when valid and **omit** the key otherwise, matching
    Web, which sends the stored rows or `persist_fees` as-is; manual "+ Add Fee" rows have no key.
- **Rationale**: the Backend accepts both (`sometimes|nullable|integer`), and reporting treats `null` and absent the
  same (`!empty`). This mirrors Web exactly.

## R4 — Changing `mapFeeBreakdown` (LP1) safely (F3 audit)

- **Audit of `FeeBreakdownItem.fee_support_id` consumers**:
  - (a) `buildAppliedFees`;
  - (b) React list keys in 6 breakdown displays: `attractions/create-purchase.tsx:3120`, `purchase-page.tsx:1677`,
    `create-booking.tsx:3778` and `:4151`, `manual-booking.tsx:2866`, `events/create-purchase.tsx:1658`.

  No other reader, comparison or lookup exists.
- **Decision**: the type becomes `number | null`, through `feeSupportIdOf`. The six keys switch to a shared
  `feeRowKey(fee, index)`, which is `fs-<id>-<index>` or `fee-<index>`.
- **Rationale**: today a missing id maps to `0`, so two id-less rows already produce duplicate keys. With `null`, the
  keys would be `null`. An index-qualified key is unique in both cases and changes no displayed value.
- **Separate types, display only and untouched**: booking detail `AppliedFee` (`bookingsService.ts:137`, used by
  `BookingSummaryPanel`), attraction purchase detail `AppliedFee` (`attractionPurchasesService.ts:322`), and event
  `EventAppliedFee`.

## R5 — Purchase-edit identity (F2)

- **Observed lifecycle** (identical in `attractions/edit-purchase.tsx` and `events/edit-purchase.tsx`):
  - **load**: the saved mapper (`attractionPurchasesService.ts:607`, `eventPurchasesService.ts:743`) builds `FeeDraft[]`;
  - **rename, amount or type change**: `updated[index] = { ...updated[index], <field> }`;
  - **remove**: `filter((_, i) => i !== index)`;
  - **add**: append a literal `{ fee_name: "", fee_amount: "0", fee_application_type: "additive" }`;
  - **save**: map the drafts to `AppliedFee[]`.
- **Decision**:
  - add `fee_support_id?: number` to `FeeDraft`;
  - the saved mapper copies `feeSupportIdOf(stored.fee_support_id)`, keeping the key only when it is valid;
  - drafts are built by `feeDraftsFromSaved`, and saving goes through `appliedFeesFromDrafts(drafts, parseAmount)`.

  Both screens use those two helpers.
- **Why this holds**:
  - the spreads keep the id on its own row through edits;
  - `filter` removes the row together with its id;
  - the literal new row has no id, so it can't inherit one;
  - a historical row without an id stays without one;
  - an id of a since-deleted fee support is still a valid integer and is kept, because the Backend resolves
    soft-deleted rows.
- **Rationale**: this uses the existing form-state architecture, with no keyed rows or new state.

## R6 — Edit Booking (LP3)

- **Decision**:
  - `BookingQuoteFee` gains `feeSupportId: number | null`, which `toQuoteFee` sets via `feeSupportIdOf`;
  - the `updateBooking` body mapping moves into a pure `bookingFeePayload(fee)`, which emits exactly today's keys,
    plus `fee_support_id` when valid.
- **Rationale**:
  - Web sends `persist_fees` as received, so the ids are server-provided.
  - When the server reprices the update itself (`$serverPriced`), it replaces the rows with its own, which carry ids,
    so behaviour is identical either way.

## R7 — Financial invariants (F3)

- **Decision**: the helpers never compute amounts.
  - **Create rows** copy `fee_name`, `fee_amount` and `fee_application_type` from the breakdown row exactly as
    `buildAppliedFees` does today.
  - **Purchase-edit rows** take `fee_amount` from the screen's existing `num` parser, passed in.
  - **Booking-edit rows** copy the quote's values.
- **Regression tests**: each helper's output is compared with a frozen copy of today's output for the same fixtures,
  ignoring only `fee_support_id`.
- **Nothing else changes**: no change to totals, discounts, `combineFreshPricing`, checkout keys, payment calls or
  request order.

## R8 — Fresh baseline (F4)

Measured at `c2bf944` on 2026-11-30, before any change:
- `npm test`: 2,256 pass, 0 fail;
- `npx tsc --noEmit`: exactly 2 errors (`payments.tsx` 365, 366);
- `npm run lint`: 0 errors, 46 warnings.

The full lint output is kept for the post-implementation comparison. The four developer commits after `a98bd1c` are
preserved and touch no planned file.

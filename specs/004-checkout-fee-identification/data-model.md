# Data Model: Checkout Fee Identification (WS4 Phase 2)

These are client-side shapes only, with no API or schema change. Rules are in [research.md](research.md); the wire
format is in [contracts/applied-fees.md](contracts/applied-fees.md).

## Fee support id

| Rule | Value |
|---|---|
| Valid | A JSON number that is a safe integer and > 0 |
| Invalid | Anything else (`0`, negative, fractional, string, null, missing, `NaN`), which becomes `null` |
| Source | Only the same row's server data for this transaction (R2) |

## Modified shapes

| Shape | File | Change |
|---|---|---|
| `FeeBreakdownItem.fee_support_id` | `services/pricingService.ts` | `number` → `number \| null` (`feeSupportIdOf`; was `0` when missing) |
| `AppliedFee` (payload row) | `services/pricingService.ts` | + `fee_support_id?: number \| null`. Flows into the booking, attraction and event create/update payload types, which already alias it |
| `BookingQuoteFee` | `services/bookingsService.ts` | + `feeSupportId: number \| null` |
| Saved-purchase raw `applied_fees[]` | `attractionPurchasesService.ts`, `eventPurchasesService.ts` | + `fee_support_id?: unknown` |
| `FeeDraft` | `attractions/edit-purchase.tsx`, `events/edit-purchase.tsx` | + `fee_support_id?: number` |

## New pure helpers (`src/lib/pricing/appliedFeeIdentity.ts`)

| Helper | Contract |
|---|---|
| `feeSupportIdOf(raw)` | Returns the valid id or `null` |
| `appliedFeesFromBreakdown(fees)` | Create rows: `{fee_name, fee_amount, fee_application_type, fee_support_id: id \| null}`, one per breakdown row, in order. `pricingService.buildAppliedFees` delegates to it |
| `bookingFeePayload(fee)` | Booking update row: today's keys (`fee_label` and `fee_calculation_type` only when non-null), plus `fee_support_id` only when valid |
| `feeDraftsFromSaved(saved)` | Purchase-edit drafts: `fee_amount` stringified as today, plus `fee_support_id` only when valid |
| `appliedFeesFromDrafts(drafts, parseAmount)` | Purchase update rows: `fee_amount: parseAmount(draft.fee_amount)`, plus `fee_support_id` only when valid |
| `feeRowKey(fee, index)` | Display list key: `fs-<id>-<index>`, or `fee-<index>` when there is no id. The index makes it unique even for duplicate ids, duplicate names or missing ids. **Presentational only:** never read to decide what is submitted (A3) |

## Row lifecycle on a purchase edit

| Action | Effect on `fee_support_id` |
|---|---|
| Load a stored row with a valid id | Kept on that draft |
| Load a stored row without one (historical) | Absent |
| Rename, change amount, change type | Kept (object spread) |
| Remove | Gone with the row |
| "+ Add Fee" | Absent (new literal row) |
| Save | Sent when present; key omitted otherwise |

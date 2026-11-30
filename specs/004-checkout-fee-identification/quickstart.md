# Quickstart: Validating Checkout Fee Identification (WS4 Phase 2)

This is a validation guide only. Shapes are in [data-model.md](data-model.md) and payloads in
[contracts/applied-fees.md](contracts/applied-fees.md).

## Baseline (measured at `c2bf944`, 2026-11-30)

`npm test` 2,256 pass · `npx tsc --noEmit` 2 errors (`payments.tsx`) · `npm run lint` 0 errors, 46 warnings.

## Automated validation (after implementation)

```bash
node --test --no-warnings src/lib/pricing/appliedFeeIdentity.test.ts
npm test && npx tsc --noEmit && npm run lint
git diff --stat && git diff --check
```

## Fixture matrix for the tests

| # | Scenario | Expected |
|---|---|---|
| 1 | Ids `11`, `1`, `Number.MAX_SAFE_INTEGER` | Kept |
| 2 | `0`, `-3`, `1.5`, `"11"`, `null`, missing, `NaN`, `Infinity`, `MAX_SAFE_INTEGER + 2`, `true`, `{}` | `null` (never sent as a value; nothing coerced, A1) |
| 3 | Breakdown with "Service Fee" ids 11 and 12 | Two create rows, ids 11 and 12, in order |
| 4 | Breakdown row without an id | Create row has `fee_support_id: null` |
| 5 | Create rows vs a frozen copy of today's `buildAppliedFees` output | Identical apart from `fee_support_id` |
| 6 | Reprice `persist_fees` row with id 11; one with no id | The update row carries 11; the other has no key |
| 7 | `bookingFeePayload` vs today's body mapping | Identical apart from `fee_support_id` |
| 8 | Saved purchase rows (id 7, none) → drafts → rename row 1, amount row 2 → save | Row 1 keeps 7; row 2 has no id |
| 9 | Remove row 1, then "+ Add Fee" | The new row has no id; 7 is gone |
| 10 | A stored id of a deleted fee support (valid integer) | Kept |
| 11 | Draft amounts through `appliedFeesFromDrafts(num)` | `fee_amount` equals `num(draft)` exactly |
| 12 | `feeRowKey` for two id-less rows, or the same id | Unique keys |

## Integration and device verification (pending unless an authorised non-production environment exists)

Use synthetic fee supports and payments only, with no real card. Don't create production transactions.

1. Create a booking, an attraction purchase and an event purchase where two fee supports share a name but have
   different charge types. Confirm the stored `applied_fees` carry both ids.
2. Edit each purchase (rename a fee, add a manual fee). Confirm the stored ids persist and the manual row has none.
3. Edit a booking through a reprice. Confirm the stored rows carry ids.
4. **SC-006**: run the accounting report for that date. Each fee appears under Customer Fees or Tax Charged according
   to its fee support's charge type. **Pending** without an environment.
5. Confirm on device that amounts, totals and the payment flow are unchanged.

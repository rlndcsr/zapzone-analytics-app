# Tasks: Checkout Fee Identification (WS4 Phase 2)

**Input**: `specs/004-checkout-fee-identification/` ([plan.md](plan.md) approved 2026-11-30, [spec.md](spec.md),
[research.md](research.md), [data-model.md](data-model.md), [contracts/applied-fees.md](contracts/applied-fees.md),
[quickstart.md](quickstart.md))

**Tests**: requested (constitution VII; plan "Verification strategy"). All are pure `node --test` tests of the helpers
that production code calls.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no unmet dependency)
- **[Story]**: US1 (create flows) · US2 (edits)

## Phase 1: Setup

- [x] T001 Confirm the fresh baseline at `c2bf944` (measured 2026-11-30 during planning, with no source change before implementation): `npm test` 2,256 pass; `npx tsc --noEmit` 2 errors
  (`payments.tsx`); `npm run lint` 0 errors / 46 warnings, with the output saved for a line-by-line comparison (F4,
  research R8)

## Phase 2: Foundational (blocks every story)

- [x] T002 Create `src/lib/pricing/appliedFeeIdentity.ts` ([data-model.md](data-model.md) "New pure helpers") with:
  - `feeSupportIdOf`: a positive safe integer of type number, else `null`. No coercion (A1, R1, FR-001);
  - `appliedFeesFromBreakdown`, `bookingFeePayload`, `feeDraftsFromSaved` and `appliedFeesFromDrafts`;
  - `feeRowKey`, which is presentational only (A3).
- [x] T003 Create `src/lib/pricing/appliedFeeIdentity.test.ts` with [quickstart.md](quickstart.md) fixtures 1–12,
  plus:
  - A1 rejections: unsafe integers above `MAX_SAFE_INTEGER`, numeric strings;
  - A3 key uniqueness: several rows without ids, a duplicate valid id, identical names, mixed;
  - frozen copies of today's `buildAppliedFees` and `updateBooking` fee mapping, compared field by field with only
    `fee_support_id` excluded (F3).

  Depends on T002.

**Checkpoint**: T003 passes before any service or screen is touched.

## Phase 3: User Story 1 — New checkouts carry each fee's identity (P1) 🎯 MVP

**Goal**: FR-001, FR-002, FR-005–FR-008; SC-001, SC-003, SC-004. **Entry points**: Create Booking wizard, Manual
Booking (standard packages), attraction purchase create, event purchase create.

- [x] T004 [US1] LP1/LP2 in `src/services/pricingService.ts`:
  - `FeeBreakdownItem.fee_support_id: number | null`, via `feeSupportIdOf` in `mapFeeBreakdown`;
  - `AppliedFee` gains `fee_support_id?: number | null`;
  - `buildAppliedFees` delegates to `appliedFeesFromBreakdown` (create rows always carry `fee_support_id`: id or
    `null`, contract A2).

  No other field mapping changes. Depends on T002.
- [x] T005 [US1] Change the fee-breakdown list keys to `feeRowKey(f, i)` at:
  - `src/app/bookings/create-booking.tsx` (2 sites);
  - `src/app/bookings/manual-booking.tsx`;
  - `src/app/attractions/create-purchase.tsx`;
  - `src/app/attractions/purchase-page.tsx`;
  - `src/app/events/create-purchase.tsx`.

  Rendered values are unchanged (A3, R4). Depends on T004.
- [x] T006 [US1] Confirm that each create entry point builds `applied_fees` only through `buildAppliedFees`
  (`create-booking.tsx`, `manual-booking.tsx` package path, `attractions/create-purchase.tsx`, `purchase-page.tsx`,
  `useOnsitePricing.ts`, `events/create-purchase.tsx`). Confirm custom-package bookings still send
  `toAppliedFees` (null) unchanged (FR-009). Inspection, no edit expected.

## Phase 4: User Story 2 — Editing never erases a fee's identity (P1)

**Goal**: FR-003, FR-004, FR-005–FR-008; SC-002–SC-004. **Entry points**: Edit Booking, attraction purchase edit,
event purchase edit.

- [x] T007 [US2] LP3 in `src/services/bookingsService.ts`:
  - `BookingQuoteFee.feeSupportId`, set by `toQuoteFee` via `feeSupportIdOf`;
  - the `updateBooking` fee mapping goes through `bookingFeePayload` (today's keys, plus the id only when valid).

  The reprice request and the update sequence are unchanged. Depends on T002.
- [x] T008 [P] [US2] LP4 in `src/services/attractionPurchasesService.ts`: the saved-purchase raw type gains
  `fee_support_id?: unknown`, and the saved mapper keeps a valid stored id. The display mapper is untouched. Depends
  on T004.
- [x] T009 [P] [US2] LP5 in `src/services/eventPurchasesService.ts`: the same as T008. Depends on T004.
- [x] T010 [US2] LP4 in `src/app/attractions/edit-purchase.tsx`:
  - `FeeDraft` gains `fee_support_id?: number`;
  - load via `feeDraftsFromSaved`;
  - save via `appliedFeesFromDrafts(appliedFees, num)`;
  - the rename, amount, type, remove and add handlers are unchanged (R5).

  Depends on T008.
- [x] T011 [US2] LP5 in `src/app/events/edit-purchase.tsx`: the same as T010. Depends on T009.

## Phase 5: Polish and cross-cutting

- [x] T012 [P] Documentation:
  - `docs/business-rules/packages-and-pricing.md`: a BR-FEE-003 note, and a new BR-FEE-004 "Applied-fee
    identification";
  - `docs/features/packages-and-pricing.md`: Phase 2 status;
  - keep KL-PRICE-012/013 in `docs/KNOWN_LIMITATIONS.md` (recorded at planning).
- [x] T013 Automated verification:
  - the focused tests;
  - `npm test`, `npx tsc --noEmit` and `npm run lint`, with lint compared line by line against the saved baseline;
  - `git diff --stat` and `git diff --check`.
- [x] T014 Call-site review of every changed service and screen against FR-001–FR-009. Confirm:
  - no request is added, retried or reordered;
  - amounts, totals and checkout keys are untouched;
  - only the planned files changed;
  - the intervening developer commits are preserved.
- [x] T015 Update the feature artifacts (plan status, the spec's SC-006 note, task statuses) to match the real
  results.

## Pending integration and device verification (not done without an authorised non-production environment)

- [ ] I001 Quickstart integration step 1: create flows store both ids for same-named fees
- [ ] I002 Quickstart integration step 2: purchase edits keep stored ids, and manual rows have none
- [ ] I003 Quickstart integration step 3: a reprice booking edit stores ids
- [ ] I004 **SC-006**: accounting report places each synthetic fee under Customer Fees or Tax Charged correctly
- [ ] D001 Device: amounts, totals and the payment flow are unchanged on each affected create and edit screen

## Dependencies and order

- T001, then T002, then T003 (the gate).
- T004, then T005 and T006.
- T007; T008 and T009 [P], after T004; then T010 after T008, and T011 after T009.
- T012 [P], then T013, T014 and T015.
- **Shared files**: `pricingService.ts` is changed only by T004. Each screen file is changed by exactly one task.

## Requirement map

| Requirement | Tasks |
|---|---|
| FR-001 | T002, T004, T007–T009 |
| FR-002 | T004, T006 |
| FR-003 | T007 |
| FR-004 | T008–T011 |
| FR-005 | T002, T003, T010, T011 |
| FR-006 | T002, T004, T007 |
| FR-007 | T002, T014 |
| FR-008 | T003, T014 |
| FR-009 | T006, T014 |
| SC-001–SC-004 | T003 |
| SC-005 | T013 |
| SC-006 | I004 (pending) |

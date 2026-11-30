# Implementation Plan: Checkout Fee Identification (WS4 Phase 2)

**Branch**: none (spec directory `004-checkout-fee-identification`; Git stays on `main`; creating a branch is not
authorised) | **Date**: 2026-11-30 | **Spec**: [spec.md](spec.md) (approved 2026-11-30)

**Input**: Feature specification from `specs/004-checkout-fee-identification/spec.md`

**Status**: Approved 2026-11-30.
- **Implemented 2026-11-30** (uncommitted, awaiting final review): tasks T001–T015 done. A1–A4 were resolved in the
  consistency analysis; A2 explicit `null` and A4 compatibility were verified against source.
- **Automated checks:** 2,271 tests pass (2,256 + 15), `tsc` shows the 2 baseline errors, and lint is identical to
  the `c2bf944` baseline.
- **Pending:** integration I001–I004 (including SC-006) and device check D001, because no authorised non-production
  environment was available.

## Summary

Mobile drops `fee_support_id` at five points:
- **LP1**: missing ids become `0`;
- **LP2**: create payloads drop the id;
- **LP3**: Edit Booking drops it;
- **LP4/LP5**: purchase edits erase stored ids.

A small pure module (`src/lib/pricing/appliedFeeIdentity.ts`) owns id validation and the four row builders. The
services and the two edit screens call it in place of their inline mappings.

Only the id is added. Every other key and amount is produced exactly as today. That is proven by regression tests
against frozen copies of today's output.

## Technical Context

- **Language/Version**: TypeScript (Expo SDK 55, React Native). Unchanged.
- **Primary Dependencies**: existing only. No new dependency.
- **Storage**: none. Payload metadata only.
- **Testing**: `node --test` (pure modules), `npx tsc --noEmit`, `npm run lint`. The services can't load under
  `node --test` (TS parameter properties in their import graph), so the shared logic lives in `src/lib` and is
  tested there.
- **Target Platform**: Android (shipping) and platform-neutral JS. No iOS-specific surface.
- **Project Type**: mobile app.
- **Performance Goals**: none affected; the change is O(fees) per payload.
- **Constraints**:
  - Backend `2bbd0fa` is read-only.
  - Financial invariants (spec FR-008) must hold.
  - The developer commits after `a98bd1c` are preserved.
- **Scale/Scope**: 1 new module and its test file, 8 modified source files, documentation.

## Constitution Check

*Gate before Phase 0, re-checked after Phase 1: **PASS**. No violations.*

1. **Parity (I)**: yes.
   - Backend `2bbd0fa` is cited for validation, persistence, server-built fees and reporting precedence. Web
     `47b70b1` is cited for `buildAppliedFees`, the `persist_fees` pass-through and the purchase-edit spreads.
   - Discrepancies are recorded: the Backend has no id existence or tenant check (KL-PRICE-012), and Web's
     `fee_support_id: i` is display-only.
   - No cross-repository change.
2. **Track and scope (II)**: Full SDD, recorded. Bulk ticket orders, memberships, gift cards, custom packages
   (already parity) and other workstreams are out of scope. No `[NEEDS CLARIFICATION]` remains.
3. **Security (III)**:
   - Ids are forwarded only from the same transaction's server data.
   - Invalid ids are never sent.
   - No new data exposure, and no auth change.
   - The Backend referential and tenant gap is documented, **not** claimed as resolved.
4. **Contracts and integrity (IV)**:
   - The shared `apiRequest` client is unchanged, and no request is added.
   - Only Backend-validated keys are sent (no `charge_type`).
   - Null versus omission follows Web per endpoint (R3).
   - No duplicate-submission or idempotency change: the payload metadata isn't part of the checkout key.
5. **Platforms (V)**: platform-neutral. Android regression is covered by payload regression tests plus a pending
   device pass.
6. **Architecture and UX (VI)**:
   - One pure helper module removes duplicated mapping between the two edit screens and the service.
   - The existing form-state pattern is kept (R5). No new dependency or UI.
7. **Verification (VII)**:
   - Focused tests are requested (fixture matrix in the quickstart).
   - Fresh baseline: 2,256 tests, 2 TypeScript errors, lint 0/46.
   - SC-006 and the device checks stay pending without an authorised environment.
8. **Release (VIII)**: JS-only, so eligible for an OTA update on the current runtime; this is a build property, not
   a runtime test. Patch-level parity fix. **Backend compatibility, verified against source only (A4):**
   - `2bbd0fa`: all three create endpoints and both purchase updates validate `fee_support_id` as
     `sometimes|nullable|integer`.
   - Parent `09e2ff7`: bookings validate it; attraction and event purchases have no rule, so Laravel `~12.48`'s
     factory (`excludeUnvalidatedArrayKeys = true`) strips the key rather than rejecting it.

   Older Backend deployments are **not** claimed.
9. **Documentation (IX)**:
   - `docs/business-rules/packages-and-pricing.md`: update BR-FEE-003, and add a fee-identification rule.
   - `docs/features/packages-and-pricing.md`: Phase 2 status.
   - `docs/KNOWN_LIMITATIONS.md`: **KL-PRICE-012** (Backend accepts any integer `fee_support_id`) and
     **KL-PRICE-013** (Fee Support edit form saves defaults if its record fails to load; recorded, not fixed).
10. **Collaboration (X)**: no Git, build or publish action is planned.

## Project Structure

### Documentation (this feature)

```text
specs/004-checkout-fee-identification/
├── spec.md · checklists/requirements.md   # approved
├── plan.md                                # this file
├── research.md                            # R1–R8 (F1–F4)
├── data-model.md                          # id rule, modified shapes, helpers, edit lifecycle
├── contracts/applied-fees.md              # per-endpoint rows with synthetic payloads
├── quickstart.md                          # fixture matrix, integration/device checks
└── tasks.md                               # not created by /speckit-plan
```

### Source Code

```text
src/lib/pricing/appliedFeeIdentity.ts        NEW  feeSupportIdOf, appliedFeesFromBreakdown, bookingFeePayload,
                                                  feeDraftsFromSaved, appliedFeesFromDrafts, feeRowKey
src/lib/pricing/appliedFeeIdentity.test.ts   NEW
src/services/pricingService.ts               MOD  LP1 mapFeeBreakdown → feeSupportIdOf; FeeBreakdownItem id nullable;
                                                  AppliedFee + optional fee_support_id; LP2 buildAppliedFees delegates
src/services/bookingsService.ts              MOD  LP3 BookingQuoteFee.feeSupportId; toQuoteFee; updateBooking body
                                                  via bookingFeePayload
src/services/attractionPurchasesService.ts   MOD  LP4 saved mapper keeps valid stored id (raw type + mapping)
src/services/eventPurchasesService.ts        MOD  LP5 same
src/app/attractions/edit-purchase.tsx        MOD  LP4 FeeDraft id; load via feeDraftsFromSaved; save via appliedFeesFromDrafts
src/app/events/edit-purchase.tsx             MOD  LP5 same
src/app/bookings/create-booking.tsx, src/app/bookings/manual-booking.tsx,
src/app/attractions/create-purchase.tsx, src/app/attractions/purchase-page.tsx,
src/app/events/create-purchase.tsx           MOD  display list keys → feeRowKey (6 sites; R4). Payload code unchanged:
                                                  they already call buildAppliedFees
```

**Structure Decision**: the helpers live beside `feeChargeType.ts` in `src/lib/pricing`.
- The create screens need **no payload edits**: they already call `buildAppliedFees`, which now delegates.
- `useOnsitePricing` inherits the change through `buildAppliedFees`.
- Custom-package code (`customBooking.ts` `toAppliedFees`) is untouched.

## Design

1. **LP1, `mapFeeBreakdown`**: `fee_support_id: feeSupportIdOf(f.fee_support_id)`; the type becomes
   `number | null`. The other breakdown fields keep their current mapping. All consumers were audited (R4); only
   `buildAppliedFees` and the six display keys read it.
2. **LP2, create flows**: `buildAppliedFees(fb) = appliedFeesFromBreakdown(fb?.fees ?? [])`. It copies `fee_name`,
   `fee_amount` and `fee_application_type` unchanged, and adds `fee_support_id: id ?? null`. The empty-input result
   (`[]`) is unchanged, so each caller's `length ? … : null/undefined` logic behaves the same.
3. **LP3, Edit Booking**: `toQuoteFee` adds `feeSupportId: feeSupportIdOf(raw.fee_support_id)`. The `updateBooking`
   body maps the fees with `bookingFeePayload`, which carries today's keys verbatim plus the id when valid. The
   screen still passes `priceQuote.quote.persistFees` as before.
4. **LP4/LP5, purchase edits**:
   - the saved mappers add the valid stored id;
   - the screens build `FeeDraft[]` with `feeDraftsFromSaved` and save with `appliedFeesFromDrafts(appliedFees,
     num)`;
   - the existing rename, amount, type, remove and add handlers are unchanged. Their spreads and filter already give
     the F2 guarantees (R5).
5. **Display keys**: `key={feeRowKey(f, i)}` at the six sites.

## Verification strategy

- **`appliedFeeIdentity.test.ts`**: the fixture matrix in [quickstart.md](quickstart.md) (rows 1–12). It covers:
  - valid and invalid ids, missing and null;
  - duplicate names;
  - create-row and booking-row regressions against frozen copies of today's output;
  - server-repriced `persist_fees`;
  - the purchase load, edit and save lifecycle, removal and manual add;
  - historical rows, and deleted-fee-support ids;
  - amounts produced by the injected parser;
  - unique display keys.
- **Wiring** (services and screens): checked by `tsc` and diff review against FR-001–FR-009. That covers no new
  requests, an unchanged order, and amounts and totals untouched outside the helpers. Helper tests are **not**
  claimed as screen or transaction integration verification.
- **Project checks**: `npm test` (2,256 + new), `npx tsc --noEmit` (exactly the 2 baseline errors), `npm run lint`
  (compared line-by-line with the saved baseline output), `git diff --stat`, `git diff --check`.
- **SC-006 and device checks**: pending, per quickstart, unless an authorised non-production environment with
  synthetic data is provided.

## Documentation impact

- **BR-FEE-003**: add a note on fee identification. **New BR-FEE-004**, "Applied-fee identification": create flows
  send id or `null`; edits keep valid stored or quoted ids, and omit otherwise; never inferred.
- **Feature doc**: Phase 2 done, with the integration check pending.
- **KL-PRICE-012** and **KL-PRICE-013**, as above.

## Risks and limitations

- **KL-PRICE-012 (Backend)**: any integer id is accepted and used for classification. Mobile forwards only
  server-provided ids, but that doesn't fix the Backend gap.
- **Purchase edits keep a stored id when staff rename or re-amount a fee row.** This is Web behaviour: the row is
  still that fee support's charge, and reports classify it by the id.
- **Report placement (SC-006)** is expected, not proven, until integration testing.
- No material unresolved decision.

## Complexity Tracking

No violations; nothing to justify.

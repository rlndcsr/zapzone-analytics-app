# Feature Specification: Checkout Fee Identification (WS4 Phase 2)

**Feature Branch**: None created. Spec directory `004-checkout-fee-identification`. Creating a branch was not
authorised, and no `before_specify` hook is registered (`.specify/extensions.yml` does not exist).

**Created**: 2026-11-30 | **Status**: Approved 2026-11-30, then implemented, reviewed and committed (`9a7387f`).
SC-001–SC-005 are met by automated checks; **SC-006 is pending** integration testing in an authorised non-production
environment. No `[NEEDS CLARIFICATION]` markers. Verification status at closeout (2026-12-02):
[Testing and quality §4.1](../../docs/architecture/testing-and-quality.md).

**Track**: Full SDD, as directed by the developer. The work changes transaction payloads that feed financial
reporting (constitution "Tracks": payment-affecting changes). It is **identification metadata only**: no amount,
calculation or payment behaviour changes.

**Input**: Developer brief "WS4 Phase 2: Checkout Fee Identification". Mobile must preserve the authoritative
`fee_support_id` on applied fees, so the Backend can classify each fee as a Customer Fee or as Tax Charged by its own
rules, without changing what customers are charged.

This specification authorises no application, Web Admin, Backend, dependency, native, release or Spec Kit change, and
no live transaction.

---

## Context and Evidence Baseline

| Repository | Revision | Notes |
|---|---|---|
| Mobile | `main` @ `c2bf944` | Clean and in sync with origin. WS4 Phase 1 is `a98bd1c`; the later commits don't touch pricing or checkout |
| Web Admin | `zappoint@47b70b1` | Clean |
| Backend | `zapzone-backend@2bbd0fa` | Clean. Laravel `~12.48`; the validator factory sets `excludeUnvalidatedArrayKeys = true` |

All findings come from static source inspection. Nothing was run against a live or sandbox environment.

### Verified Backend contract and data path

1. **Validation.** `applied_fees.*.fee_support_id` is `sometimes|nullable|integer` on:
   - `POST` and `PUT /api/bookings` (`BookingController` L625, L2377; present since `dc1a6cc`);
   - `POST` and `PUT /api/attraction-purchases` (L285, L1028) and `/api/event-purchases` (L165, L836) (added in
     `2bbd0fa`).

   It is optional; null or absent is accepted. There is **no** existence, company or location check on the id. The
   other accepted keys are `fee_name`, `fee_amount` and `fee_application_type` (bookings also accept `fee_label` and
   `fee_calculation_type`). Unvalidated nested keys, such as `charge_type`, are **stripped**, because the factory
   excludes unvalidated array keys.
2. **Persistence.** The validated `applied_fees` are stored as sent:
   - bookings: store, and update when the server doesn't reprice;
   - attraction purchases: `create($validated)`, `update($validated)`;
   - event purchases: the same.

   `CheckoutTotalGuard` checks only totals: `client_applied_fees` is logged, not rewritten. Exceptions where the
   server writes its own fee rows, which already carry `fee_support_id`:
   - **ticket orders** (`TicketOrderPricer` → `FeeSupport::getFullPriceBreakdown`);
   - **booking updates the server reprices** (`BookingRepricer`; `$serverPriced` when
     `checkout.enforce_server_total_on_update` is on, or when no client total is sent and pricing changed);
   - **custom packages** (`CustomPackagePricer::appliedFees` sets `fee_support_id: null` by design).
3. **Source of ids.** `FeeSupport::getPriceBreakdown` returns `fee_support_id` (the fee support's own id) and
   `charge_type` on every fee row of:
   - `GET /api/fee-supports/for-entity`, which Mobile's `pricingService` calls;
   - booking reprice `quoted_fees` / `persist_fees`.
4. **Reporting** (`AccountingReportService::isTaxCharge`): a stored fee row is classified by:
   1. its own `charge_type`, if present (only server-built rows have one);
   2. else `fee_support_id` → that fee support's `charge_type`, read from all `fee_supports` rows by id
      (`DB::table`, so soft-deleted rows still resolve);
   3. else a name match against fee supports whose name maps to exactly one charge type;
   4. else a tax-like name heuristic (`nameLooksLikeTax`).

   A missing or invalid id therefore falls back to name matching, which is unreliable when names are duplicated or
   tax-like.

### Web Admin `47b70b1`

- `utils/fees.ts` `buildAppliedFees` sends `{fee_name, fee_amount, fee_application_type, fee_support_id:
  fee.fee_support_id ?? null}`, built from the for-entity breakdown. It is used by:
  - Book Package, Onsite Booking and Manual Booking (package);
  - Create Purchase and Purchase Attraction;
  - Onsite Purchase Event, and the customer Purchase Event.
- **Booking edit and duration changes** (`EditBooking.tsx` L1169, `Bookings.tsx` L2045) send the reprice
  `persist_fees` objects **as received**, ids included.
- **Purchase edits** (`EditPurchase.tsx`, `EditEventPurchase.tsx`) load the stored `applied_fees` as they are and edit
  rows with object spreads, so a stored `fee_support_id` is kept when the name or amount is edited. "+ Add Fee" rows
  carry no id. The `fee_support_id: i` at L290/L275 only feeds a display-only breakdown and is never submitted.
- **Custom packages** send `fee_support_id: null`.

### Mobile `c2bf944`: where the id is lost

| # | Location | Loss |
|---|---|---|
| LP1 | `pricingService.ts` `mapFeeBreakdown` | `fee_support_id: num(f.fee_support_id)` turns a missing id into **0**, which is a fabricated value if forwarded |
| LP2 | `pricingService.ts` `AppliedFee` and `buildAppliedFees` | The id is dropped. Feeds Booking create (`create-booking.tsx`, `manual-booking.tsx` package path), attraction purchase create (`attractions/create-purchase.tsx`, `purchase-page.tsx`, `useOnsitePricing`) and event purchase create (`events/create-purchase.tsx`) |
| LP3 | `bookingsService.ts` `toQuoteFee` / `BookingQuoteFee`, and the `updateBooking` body | The id in `persist_fees` is dropped on Edit Booking saves |
| LP4 | `attractionPurchasesService.ts` saved-purchase mapper, plus `attractions/edit-purchase.tsx` `FeeDraft` and the save builder | **Stored ids are erased** when a purchase is edited on Mobile |
| LP5 | `eventPurchasesService.ts` saved-purchase mapper, plus `events/edit-purchase.tsx` `FeeDraft` and the save builder | Same as LP4, for event purchases |

**Not applicable**:
- ticket orders (bulk), whose fees are built by the server;
- custom-package bookings, which send `null` already, matching Backend and Web;
- memberships and gift cards, which have no `applied_fees`;
- display-only mappers (booking detail `appliedFees`, purchase-detail lists).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - New checkouts carry each fee's identity (Priority: P1)

Staff create a booking, an attraction purchase or an event purchase on Mobile, and fee supports apply. Each applied fee
row sent to the Backend carries the id of the fee support it came from. Reports then count each fee as a Customer Fee
or as Tax Charged by that fee support's own classification.

**Why this priority**: today every Mobile checkout falls back to name matching, so two fee supports with the same name
but different classifications, or a tax not named like one, are misreported.

**Independent Test**: build the applied fees for a synthetic breakdown with two same-named fees of different ids, and
check the exact payload rows.

**Acceptance Scenarios**:

1. **Given** a breakdown with "Service Fee" (id 11, a fee) and "Service Fee" (id 12, a tax), **When** a booking,
   attraction purchase or event purchase is created, **Then** the payload's `applied_fees` contains both rows, in
   breakdown order, with `fee_support_id` 11 and 12 respectively.
2. **Given** a breakdown row without a valid id, **When** the payload is built, **Then** that row is sent with
   `fee_support_id: null`, as Web does, and never with 0 or a guessed id.
3. **Given** any create, **Then** `fee_name`, `fee_amount`, `fee_application_type`, the totals and the amount charged
   are identical to today.

**Before and after** (synthetic attraction purchase create):

```jsonc
// before
"applied_fees": [
  { "fee_name": "Service Fee", "fee_amount": 3.5, "fee_application_type": "additive" },
  { "fee_name": "Service Fee", "fee_amount": 1.2, "fee_application_type": "additive" }
]
// after
"applied_fees": [
  { "fee_name": "Service Fee", "fee_amount": 3.5, "fee_application_type": "additive", "fee_support_id": 11 },
  { "fee_name": "Service Fee", "fee_amount": 1.2, "fee_application_type": "additive", "fee_support_id": 12 }
]
```

---

### User Story 2 - Editing never erases a fee's identity (Priority: P1)

Staff edit an attraction purchase, an event purchase or a booking on Mobile. Fee rows that had a `fee_support_id` keep
it. Rows staff add by hand have none.

**Why this priority**: Mobile purchase edits currently wipe ids that Web or earlier checkouts stored. That degrades
reporting on records that were already correct.

**Independent Test**: load a saved purchase whose fees carry ids, edit an unrelated field, and inspect the save
payload.

**Acceptance Scenarios**:

1. **Given** a saved purchase with fees (id 11) and (id 12), **When** staff change the quantity and save, **Then**
   both rows are sent with their ids.
2. **Given** staff edit a stored fee row's name or amount, **Then** that row keeps its stored id, as Web does.
3. **Given** staff add a fee row by hand, **Then** it is sent without a `fee_support_id`. **Given** staff remove a
   row, **Then** it and its id are gone.
4. **Given** a stored row with no id (historical), **Then** it is sent without one. No id is inferred.
5. **Given** an Edit Booking save that uses the reprice quote's `persist_fees`, **Then** each row's server-provided
   `fee_support_id` is sent with it.

**Before and after** (synthetic event purchase edit, one stored row, one manual row):

```jsonc
// before
"applied_fees": [
  { "fee_name": "City Tax", "fee_amount": 2.0, "fee_application_type": "additive" },
  { "fee_name": "Late fee", "fee_amount": 5.0, "fee_application_type": "additive" }
]
// after
"applied_fees": [
  { "fee_name": "City Tax", "fee_amount": 2.0, "fee_application_type": "additive", "fee_support_id": 7 },
  { "fee_name": "Late fee", "fee_amount": 5.0, "fee_application_type": "additive" }
]
```

### Edge Cases

- **Duplicate names with different ids**: kept as separate rows with their own ids. Rows are never merged, matched or
  looked up by name.
- **Missing, null, 0, negative, fractional, string or other non-integer ids** from the server or a stored record are
  treated as **no id**. Create sends `null`; edit omits it. Mobile never sends 0 or an invented id.
- **Historical rows without ids** stay without ids. There is no backfill or name lookup.
- **A deleted fee support**: its id is still sent if the server provided it. The Backend resolves soft-deleted rows,
  and hard-deleted ones fall back to name matching.
- **Server-built fees** (ticket orders, repriced booking updates, custom packages): unchanged.
- **Payload validation**: Mobile sends only the keys the Backend validates. `charge_type` from the breakdown is
  **not** sent, because the Backend strips it and Web doesn't send it.
- **No id-based tenant check on the Backend**: Mobile only ever forwards ids the Backend gave it. The Backend
  limitation is recorded, not addressed.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Mobile MUST keep each fee row's `fee_support_id` from the Backend breakdown (`/fee-supports/for-entity`)
  and from reprice quotes, as a valid id (a positive integer) or none. It MUST NOT turn a missing id into 0.
- **FR-002**: The applied-fee rows of **booking create**, **attraction purchase create** and **event purchase
  create** MUST each include `fee_support_id`: the row's valid id, else `null`.
- **FR-003**: **Edit Booking** saves that send the reprice `persist_fees` MUST include each row's valid
  `fee_support_id`.
- **FR-004**: **Attraction and event purchase edits** MUST carry each stored row's valid `fee_support_id` through
  loading, editing and saving:
  - a stored row keeps its id when its name or amount is edited (Web parity);
  - a manual row has none;
  - a removed row is dropped.
- **FR-005**: Ids MUST come only from the row's own server data. Never from names, array positions or other records.
  Rows MUST stay in order and keep a one-to-one relationship with their ids.
- **FR-006**: Payloads MUST include only keys the Backend validates for that endpoint. No `charge_type`, and no new
  field on an endpoint that doesn't validate `fee_support_id`.
- **FR-007**: Mobile MUST NOT classify fees as fee or tax itself. Classification stays with the Backend.
- **FR-008**: Fee amounts, percentages, taxes, discounts, subtotals, rounding, totals, amounts charged, payment
  methods, payment processing, refunds, voids, checkout idempotency keys, submission order and error handling MUST be
  unchanged. No request is added, retried or reordered.
- **FR-009**: Custom-package bookings (`fee_support_id: null`), ticket orders (server-built), WS4 Phase 1 charge-type
  management, WS1, WS2 Phase 1 and Feature 002 MUST be unchanged.

### Key Entities

- **Applied fee row**: `fee_name`, `fee_amount`, `fee_application_type`, plus `fee_label` and
  `fee_calculation_type` for bookings, plus `fee_support_id` (a positive integer or none). It is one row per fee
  support applied.
- **Fee support id**: the Backend's identifier. It is opaque to Mobile, which forwards it and never derives it.

## Success Criteria *(mandatory)*

- **SC-001**: For 100% of synthetic breakdowns, every applied-fee row in the create payloads carries exactly its
  source row's id, or `null` when that id is invalid. Duplicate-name rows keep distinct ids.
- **SC-002**: For 100% of synthetic saved purchases, an edit that doesn't remove a row sends that row's stored id.
  Manual rows and historical rows without an id carry none.
- **SC-003**: For 100% of fixtures, fee amounts and totals in every payload are identical before and after the change.
- **SC-004**: No payload contains `fee_support_id: 0`, a non-integer id, or `charge_type`.
- **SC-005**: Project checks match the baseline: 2,256 passing tests plus the new ones, the 2 baseline TypeScript
  errors, and 0 lint errors.
- **SC-006** *(requires integration testing; not provable statically)*: in an authorised non-production environment,
  synthetic checkouts created and edited on Mobile store `fee_support_id` and appear under the correct Customer Fees
  or Tax Charged line in the accounting report.

## Assumptions

- Backend `2bbd0fa` is deployed, so attraction and event purchases validate `fee_support_id`. Without it, an
  unvalidated key would be stripped, not rejected, so sending it is still safe.
- Reporting precedence and soft-delete resolution are as verified in the source. Report results are **expected**, and
  need confirmation by SC-006.
- **Out of scope**:
  - WS3 (receipts reporting), WS5, WS2 Phase 2, WS6;
  - any fee-calculation change;
  - display of fee classification at checkout;
  - a Backend tenant check on `fee_support_id`.

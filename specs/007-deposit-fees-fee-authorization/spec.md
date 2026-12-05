# Feature Specification: Deposit Fees on Fee Supports and Fee Support Authorization

**Feature Branch**: None created. Spec directory `007-deposit-fees-fee-authorization`. Creating a branch was not
authorised.

**Created**: 2026-12-05 | **Status**: Approved 2026-12-05. The developer decided Q1–Q7, all as recommended (see
"Decisions"), and added safeguards S1–S8, which are folded into the requirements below. The plan was approved the
same day with corrections F1–F4, also folded in. Tasks: [tasks.md](tasks.md). Implementation was approved the same
day with final decisions D1–D3 (below); the developer confirmed the co-developer's approval of D3.
**Implemented 2026-12-05 (uncommitted)**: T001–T049 and T053 done; gates G1–G3 passed (see tasks.md Notes). Device
(G4), integration (G5) and release (G6) checks T050–T052 are pending and belong to the developer.

**Track**: Full SDD. The change touches fee configuration that the Backend charges to customers (payment-affecting),
and role-based authorization of fee mutations (constitution "Tracks").

**Input**: Developer brief "ZapZone Mobile — Web Admin Parity: Deposit Fees and Fee Support Authorization", for Web
Admin commit `zappoint@1857a4d` ("Fee Supports asks 'Add on deposit?'; checkouts show each deposit fee by name; only
admins edit fees").

This specification authorises no application, Web Admin, Backend, dependency, native, release or Spec Kit change, and
no live transaction.

## Decisions (2026-12-05)

| # | Decision | Effect on requirements |
|---|---|---|
| Q1 | **A** — full deposit fee configuration parity for company admins | FR-003–FR-012 |
| Q2 | **A** — an edit sends `add_on_deposit` only when it differs from a successfully loaded value; a failed load blocks save | FR-008, FR-010 |
| Q3 | **A** — `company_admin` only. The Backend also allows `admin`; that discrepancy is documented, not resolved | FR-014 |
| Q4 | **A** — unauthorised direct navigation shows a blocked screen with Back; no form, no save | FR-016 |
| Q5 | **A** — remove the obsolete venue booking fee configuration | FR-020, FR-021 |
| Q6 | **A** — named payment fee lines are excluded; payment views keep the generic "booking fee" wording | Out of scope |
| Q7 | **A** — release only after the developer confirms Backend `2cb5913` and its migration are deployed | Plan "Release prerequisites" |

Safeguards added with the approval:

| # | Safeguard | Where |
|---|---|---|
| S1 | A missing or malformed `add_on_deposit` is never treated as a confirmed "No" | FR-001, FR-002, FR-011, FR-012 |
| S2 | Web's exact Yes/No transitions; switching back to No restores the remembered values without creating invalid combinations | FR-005, FR-006, FR-006a |
| S3 | The create form decides deposit support from evidence returned by existing endpoints only; an ignored field is never assumed persisted | FR-012a, FR-011 |
| S4 | Authorization follows the current employee and session: PIN locking, employee switching, open forms, stale callbacks and late replies | FR-014–FR-018, FR-024–FR-028 |
| S5 | Venue booking fee configuration is removed; historical payment data and displays, and unrelated money behaviour, are preserved | FR-020, FR-021 |
| S6 | The migration's conversion is reviewed, and its limits and deployment checks are recorded | "Migration review" |
| S7 | Staff checkout, pricing, payment recording, `fee_support_id`, tax classification, multi-room, refunds and voids are preserved; any needed change there is reported before scope grows | FR-022, FR-023 |
| S8 | Exact Backend validation is confirmed and mirrored | FR-007 |

Plan corrections approved with the plan (2026-12-05):

| # | Correction | Where |
|---|---|---|
| F1 | An edit distinguishes a confirmed legacy server from a malformed or incomplete record; an unknown deposit configuration is never treated as false, and its configuration fields can't be changed | FR-012, FR-012b |
| F2 | Mutation ownership is bound to the authenticated session (not the employee): a lock, sign-out or session change invalidates outstanding dialogs, callbacks and replies, even if the same employee unlocks again; authoritative data is refreshed; nothing is retried or replayed | FR-024–FR-028 |
| F3 | Create-form support results are scoped to the session and company that produced them; "created, deposit setting not confirmed" is distinct from a failed create; users aren't steered into recreating a fee; legacy order-fee creates report success | FR-011, FR-012a, FR-011a |
| F4 | The destructive rollback is documented, and the release prerequisites include backup and recovery, verification of migrated rates, applicability and scope, and review of overlapping or deduplicated fees | "Migration review", plan "Release prerequisites" |

Final decisions approved with implementation (2026-12-05):

| # | Decision | Where |
|---|---|---|
| D1 | A fee whose deposit configuration is unknown is **fully read-only** on Mobile: no field (name and Active included) can change, and its status toggle and delete are unavailable, with a notice and "Check again". Normal editing needs a confirmed flag or reliably established legacy compatibility. One record missing the key is never proof of a legacy server: legacy needs **at least two distinct records** from the same server without the key and **none** carrying it (developer's choice). | FR-012, FR-012a, FR-012b, FR-015, FR-017 |
| D2 | Approved as designed: a lock, sign-out, account switch or any session change ends an open form and discards its unsaved input, even after a same-employee unlock. No authority is restored, no previous-session reply is applied, nothing is replayed, and data reloads under the new session. The only stale-reply effect is the reload marker, which carries no record data. | FR-024–FR-028 |
| D3 | Approved, including the co-developer's approval (confirmed by the developer on 2026-12-05): additive session and lock counters in `session.ts` and `terminalStore.ts`, with regression tests showing that the counters invalidate stale ownership without changing existing authentication behaviour. | FR-024, plan design 9 |

Approval record for D3: the developer was asked directly whether the co-developer had approved the shared-file
change and chose "Approved — implement all" ("Co-developer approval is confirmed"). No record from the co-developer
exists in the repository; the confirmation is the developer's.

Post-implementation corrections requested by the developer (2026-12-05), all within the approved behaviour:

| # | Correction | Where |
|---|---|---|
| R1 | The detail sheet's read is bound to the opening session: owner-token requests, late replies ignored, clear-and-close on any lock or session change, nothing restored on unlock. | FR-024–FR-027, data-model §8.5 |
| R2 | The older-server rule is documented as a compatibility heuristic, not version detection, and tightened: an id-less record's flag is no longer ignored. List rows enable changes only when loaded in the current session. | FR-012, FR-012a, FR-012b, data-model §3, §3b |
| R3 | Session lifecycle verified behaviourally against the real session and terminal stores (`sessionLifecycle.test.ts`). | FR-024–FR-028, data-model §8.4 |
| R4 | The unused deposit sort rank was removed; the list stays unsorted (out of scope). | FR-002, data-model §2 |
| R5 | Status 0 and 5xx (approved) are unknown outcomes for create, edit, status switch and delete alike (`feeReplyOutcome`): never a failure, never retried, the list reloads before another attempt. | FR-011a, data-model §6 |

---

## Context and Evidence Baseline

| Repository | Revision | Notes |
|---|---|---|
| Mobile | `main` @ `d550e56` | Clean, in sync with `origin/main`. App version `1.2.5`, `runtimeVersion.policy: appVersion` |
| Web Admin | `zappoint@67c6cfb` (HEAD) | Clean. Target commit `1857a4d` (parent `41b7fd7`); HEAD adds only `67c6cfb` (waiver export) on top |
| Backend | `zapzone-backend@2cb5913` (HEAD) | Clean. `2cb5913` is the Backend half of this change (parent `94a2273`) |

All findings come from static source inspection. Nothing was run against a live or sandbox environment. Whether
`2cb5913` and its migration are deployed to any server is **unknown** (see Q7).

Baselines at `d550e56` (run 2026-12-05): `npm test` 2479 pass / 0 fail; `npm run lint` 0 errors, 46 warnings;
`npx tsc --noEmit` 2 errors, both `TS2345` in `src/app/payments/payments.tsx` L387–388, caused by a stale, gitignored
`.expo/types/router.d.ts` (generated 2026-11-06; both route files exist). The two errors are environmental and
pre-existing.

### Backend `2cb5913` — verified contract

1. **Schema** (`database/migrations/2026_12_04_000001_move_booking_fee_to_fee_supports.php`):
   - adds `fee_supports.add_on_deposit` boolean, default `false` — every existing fee support stays an order fee;
   - adds nullable JSON `payments.booking_fee_lines`;
   - converts every `locations.booking_fee_percent > 0` into three active fee supports (package, attraction, event)
     named "Booking Fee", percentage, additive, `charge_type: fee`, `applies_to_all`, `add_on_deposit: true`, then
     **drops** `locations.booking_fee_percent`. The commit message states no live venue had a rate.
   - `down()` deletes every deposit fee (logged) so it is not charged as an order fee after a rollback.
2. **Route removed**: `GET /api/booking-fee` (`BookingFeeController` deleted, `routes/api.php`).
   `PUT /api/locations/{id}` no longer validates `booking_fee_percent`; a sent value is dropped silently by validation.
3. **Fee Support mutations** (`FeeSupportController`): `store` L129, `update` L207, `destroy` L286, `toggleStatus`
   L325, `bulkDelete` L420 all start with `denyFeeChanges` (L465): allowed only when
   `EnsureStaff::effectiveRole($user)` is `company_admin` or `admin`, else **403** `"Only company admins can add or
   change fees."`.
   - `effectiveRole` narrows a PIN-minted token to its terminal ceiling (`EnsureStaff` L40–73), so a company admin
     unlocked at a lower-ceiling terminal is refused.
   - Company isolation: `update` looks up within the user's company (404 otherwise); `show`, `destroy`, `toggleStatus`
     use `ownsFee` (404); `bulkDelete` refuses (403) if any id belongs to another company; `store` takes
     `company_id` from the user and ignores a sent one; `assertOwnLocation` (L496) rejects another company's
     `location_id` (422).
   - Reads are unchanged in role terms: `index` and `show` remain available to every staff role (`staff`
     middleware, `routes/api.php` L515–518). Backend test `FeeSupportDepositTest::test_only_company_admins_can_add_change_or_delete_fees`
     asserts 403 for `location_manager` and `attendant` on every mutation and 200 on `show`.
4. **Deposit fee rules** (`assertDepositFeeRules` L514), applied to the stored record merged with the request on
   update:
   - `fee_calculation_type` must be `percentage`; `fee_application_type` must be `additive`; `charge_type` must not
     be `tax`; `entity_type` must be `package`, `attraction` or `event` (not `membership`);
   - `fee_amount` > 0, ≤ `BookingFee::MAX_PERCENT` (10), at most two decimals; each failure is a field-keyed 422.
   - Exact order and wording (L538–546), checked on `trim((string) fee_amount)` — the value as received, so a JSON
     number `3.25` is checked as `"3.25"`:
     1. not `is_numeric`, or ≤ 0 → `fee_amount`: "Enter a percentage above 0." (the `min:0` rule uses the same
        message for a deposit fee, L511);
     2. > 10 → "A fee added on the deposit can be at most 10%.";
     3. fails `/^\d*(\.\d{0,2})?$/` → "Use at most two decimals, like 3.5 or 3.25.".
     The other locks are checked in the same pass, so one 422 can carry several field errors. Before them, Laravel's
     rules run (`store` L137–154: `fee_amount required|numeric|min:0`, `entity_type in:package,attraction,event,membership`,
     `charge_type sometimes|in:fee,tax`, `add_on_deposit sometimes|boolean`). On create the Backend then always
     sets `add_on_deposit` (L156), so a create response on a migrated server always carries the key.
   - On update, `add_on_deposit` is taken from the request only if present; **otherwise the stored value is kept**.
   - If the column is missing (migration not run), `add_on_deposit: true` is refused with 422 "Fees added on the
     deposit are not available yet…" and `false` is dropped (`withoutMissingDepositColumn` L553).
5. **Order pricing excludes deposit fees**: `FeeSupport::getFeesForEntity` adds `where add_on_deposit = false` and,
   when a location is given, company scoping. Every server pricing path (`GET /api/fee-supports/for-entity`,
   `CheckoutPricer`, `TicketOrderPricer`, special-pricing breakdowns) goes through it, so a deposit fee can never
   appear in `applied_fees` or an order total.
6. **Deposit fee charging** (`PaymentController::processCharge`, L2279 onward):
   - computed only when `! $staffPayer`, where `AddOnRuleService::isStaff` is simply "authenticated as a `User`";
   - base = `min(amount now, pre-fee order total − already settled)`, where pre-fee total = `total_amount` minus
     every `applied_fees` row (`BookingFee::baseCents` L263, `preFeeTotalCents` L246); each fee is a percentage of
     that base, grouped by (lower-cased name, basis points), rounded half-up in cents, ordered by fee support id
     (`BookingFee::compute` L102);
   - the client must send `booking_fee` equal (±1 cent) to the server's figure, else 422 `BOOKING_FEE_CHANGED`
     before the gateway is called. For staff the server figure is 0, so a staff charge that sends a non-zero
     `booking_fee` is refused (`BookingFeeChargeTest::test_staff_desk_card_payments_never_get_the_fee`);
   - the charged lines are stored in `payments.booking_fee_lines` (`fee_support_id`, `fee_name`, `percent`, `amount`,
     optional `by_line`), the total stays in `payments.booking_fee`.
7. **Quotes**: `GET /api/fee-supports/for-entity` adds `payment_fees` (rates) and `payment_fees_apply` (false for any
   authenticated `User`). `POST /api/ticket-orders/quote` adds per-line `payment_fees` and top-level
   `payment_fees_apply`, and accepts `respect_blocked_periods` (when true, staff lose their blocked-period override).
8. **Reporting**: `AccountingReportService`, `PaymentKindLedger`, `DailyReceiptsService` only change internal
   allocation of a cart payment's fee across lines (`booking_fee_lines.by_line`). No response keys were renamed or
   removed.

### Migration review (S6)

Source: `database/migrations/2026_12_04_000001_move_booking_fee_to_fee_supports.php` at `2cb5913`; old rate logic
`app/Support/BookingFee.php` at `94a2273` (`percentFor(Location)`); new logic `BookingFee::ratesFor`/`linesForPayable`
and `FeeSupport::paymentFeesFor` at `2cb5913`.

| Aspect | Before (`94a2273`) | After the migration (`2cb5913`) | Consequence |
|---|---|---|---|
| What a rate applies to | One percentage per **location**, applied to every customer card payment at that location | Three fee supports per converted location: `package`, `attraction`, `event`, each `applies_to_all: true` | A booking whose `package_id` is null gets no deposit fee (`ratesFor` returns `[]` without an entity id), and payable types outside booking/attraction/event purchase and ticket-order lines get none. That narrows scope compared to the venue rate |
| Scope | The location | `location_id` = that location, `company_id` copied from the location | `paymentFeesFor` matches `location_id` = the payment's location or null, same company. Company and location isolation hold |
| Which entity location | The payment's location | Attraction purchases use the attraction's `location_id`; bookings and event purchases use the payable's `location_id` | Same venue in practice; source-assessed only |
| Overlap | Not possible | Re-running skips a location+entity type that already has any deposit fee (idempotent). An existing **order** fee with the same purpose is left alone | Only a pre-existing order fee meant as the same surcharge could double-charge a customer (order total + deposit fee). The commit message says no live venue had a rate, so expected conversions = 0 |
| Same name and percent | — | `BookingFee::compute` groups lines by lower-cased name and basis points, and counts each group once per line | Two deposit fees with the same name and percent on the same item are charged once. Different names stack |
| Rollback (`down()`) | — | Re-adds `booking_fee_percent` with default 0 (rates **not** restored), drops `payments.booking_fee_lines`, deletes **every** deposit fee, including ones admins created later (logged) | A rollback loses deposit fee configuration and named-line history. `payments.booking_fee` totals survive |
| Evidence | — | `Log::info(... 'converted' => [...])` lists each converted location and percent | Deployment check: read that log entry, or count `fee_supports` with `add_on_deposit = 1` per company |

**Rollback is destructive (F4).** `down()` is not a reversal of `up()`:
- it permanently deletes every fee support with `add_on_deposit = true`, including the converted "Booking Fee" rows
  **and** every deposit fee an admin created afterwards (on Web or Mobile);
- it drops `payments.booking_fee_lines`, losing the per-fee breakdown of past charges (the `payments.booking_fee` totals
  remain);
- it re-adds `locations.booking_fee_percent` as 0 everywhere, so no venue rate comes back.
The only record of what was deleted is the `Log::warning` entry. Restoring the configuration after a rollback needs a
database backup. Mobile behaviour after a rollback: rows lose the key ("Not reported"), fees become legacy-editable
(two or more records, none with the key) or read-only (D1), and Yes becomes unavailable on create. Nothing on Mobile breaks, but the deposit configuration is gone.

Mobile can't verify any of this. It can only observe that list rows carry `add_on_deposit`. Deployment verification —
Backend revision, migration applied, a confirmed backup and recovery procedure, migrated rates, applicability and scope,
and overlapping or deduplicated fees — is a release prerequisite (Q7-A, F4, plan "Release prerequisites"). This
feature runs no migration or rollback and changes no production data.

### Web Admin `1857a4d` — what changed

| Area | Files | Staff or booking site |
|---|---|---|
| "Add on deposit?" Yes/No in the Fee Supports form; read-only list for non-admins | `pages/admin/fee-supports/FeeSupports.tsx`, `types/FeeSupport.types.ts` | Staff (`/fee-supports`, no route role guard; sidebar lists it for every staff role) |
| Venue booking fee field removed from Edit Location | `components/admin/users/EditLocationModal.tsx`, `services/LocationService.ts`, `services/PaymentService.ts` (`getBookingFeeRate` removed), `hooks/useBookingFeeRate.ts` (deleted) | Staff |
| Deposit fees in checkouts, by name, matching the server charge | `pages/admin/bookings/BookPackage.tsx`, `pages/admin/attractions/PurchaseAttraction.tsx`, `pages/customer/PurchaseEvent.tsx`, `pages/customer/Cart.tsx`, `utils/bookingFee.ts`, `components/payments/BookingFeeRow.tsx` | **Booking site** — public routes `/book/package/:location/:slug`, `/purchase/attraction/…`, `/purchase/event/…`, `/cart` (`App.tsx` L206–209) |
| Cart quote sends the login; booking-site quote respects closed days | `services/TicketOrderService.ts` (`quote(items, asStaff, respectBlockedPeriods)`) | Booking site |
| `booking_fee_lines` type only | `types/Payment.types.ts`, `types/Payments.types.ts`, `utils/cardLabel.ts` | No staff page renders named lines; Payments, ViewPayment, ViewBooking, TicketOrderDetails, RefundModal, VoidDialog and Accounting still say "booking fee" |

Fee Supports form behaviour (`FeeSupports.tsx`):

- `isCompanyAdmin = currentUser?.role === 'company_admin'` (L58) — **not** `admin`. Non-admins see a note "Only
  company admins can add or change fees.", no Create, no Edit/Delete actions, no row selection or bulk delete, and a
  non-interactive status badge.
- New column "Add On Deposit": "Added on deposit" / "In order total" (exported). This describes Web; Mobile's fee
  list has no sorting, and none is added (see Out of scope; R4, 2026-12-05).
- Create defaults `add_on_deposit: false`; edit loads the stored value. The form always sends `add_on_deposit`.
- `setAddOnDeposit(true)` remembers `fee_calculation_type`, `fee_application_type`, `charge_type`, `fee_amount` and,
  only when the entity type is `membership`, the entity selection; then sets percentage, additive, `fee`, and moves a
  membership fee to `package` with no items. The amount is **not** changed.
- `setAddOnDeposit(false)` restores everything remembered. If nothing was remembered (the fee was opened already
  as a deposit fee), only the flag flips and the locked values stay. Touching the item selection, "apply to all" or
  the entity type while on Yes forgets the remembered entity (`keepChosenItems`), so it is not restored.
- While Yes: Calculation, Charge Type and Application selects are disabled; "Membership Plans" is disabled; the
  amount input has no 100 % cap; validation is > 0, ≤ 10, ≤ 2 decimals; a surcharge warning is shown; the preview
  reads "$100 paid online … charged to the card".
- 403 and 422 messages from the server are shown (`feeErrorMessage`).

### Mobile `d550e56` — current behaviour and affected files

| # | Area | Evidence | Behaviour today |
|---|---|---|---|
| M1 | Fee list never reads `add_on_deposit` | `src/services/feeSupportService.ts` `RawFeeSupport` L42–60, `mapFeeSupport` L140–160 | A deposit fee is listed like any order fee; nothing shows it is charged only on online customer card payments |
| M2 | Create/edit form has no deposit control and never sends `add_on_deposit` | `src/app/pricing/create-fee-support.tsx` `submit` L277–326; `FeeSupportInput` L229–251 | Create stores `false` (default). Edit keeps the stored flag (Backend fact 4), and the Backend 422s any locked field change on a deposit fee |
| M3 | Edit form savable after a failed record load (KL-PRICE-013) | `create-fee-support.tsx` L201–207 (`finally(() => setReady(true))`) | Saves defaults over the record. With a deposit fee the Backend refuses (fixed calc), but if Mobile starts sending `add_on_deposit` this becomes a path to silently turn a deposit fee into an order fee |
| M4 | Create omits `company_id` (KL-PRICE-003) | `FeeSupportInput`; `git log -S company_id` finds no commit that ever sent it | Every Mobile create was refused by Backends before `2cb5913` (`'company_id' => 'required…'` at `94a2273`). From `2cb5913` the Backend derives it, so creates by company admins succeed |
| M5 | Every role sees every mutation | `fee-support.tsx` header New L652–660, empty-state action L805, `StatusBadge` L90–135 (pressable), card Edit/Delete L277–298, `FeeSupportTable` toggle/Edit/Delete L246–278, `FeeSupportDetailSheet` Edit/Delete L373–400; `pricing-hub.tsx` quick link "Create Fee Support" L14–18; route `/pricing/create-fee-support[?id=]` has no role check; Pricing is in every role's menu (`navMenuItems.ts` L64–69, L148–163) | Non-admins can open the form and press every action; the Backend now answers 403. Toggle is optimistic and reverts on failure (L540–562) |
| M6 | Venue booking fee in Edit Location (company admins) | `src/app/user-managements/attendants.tsx` L1257–1331, L2611–2640+; `src/services/locationsService.ts` `booking_fee_percent` L131–135, `fetchBookingFeePercent` L155–174; `src/lib/payments/bookingFee.ts` L45–93 | Reads `GET /api/booking-fee`. Against `2cb5913` that is a 404: the field locks with "The current booking fee couldn't be loaded…", saving still works without the fee, and each open sends a client error report (`api.ts` L303–318) |
| M7 | Payment display of `payments.booking_fee` | `paymentsService.ts` L58–61, L312; `payments.tsx`; `PaymentsTable.tsx`; `order-details.tsx` L999–1001; `refundOutcome.ts`; accounting cards | Generic "booking fee" wording — same as Web Admin staff pages at `1857a4d`. Unaffected by `booking_fee_lines` |
| M8 | Staff checkouts | `paymentsService.ts` `chargePayment` L674–689 (bearer always sent, no `booking_fee`); `ticketOrdersService.ts` `quoteTicketOrder` L374–390 (bearer, no `respect_blocked_periods`); `pricingService.ts` `fetchFeeBreakdown` L193–214 (reads `fees`/`total` only) | Server fee for staff is 0 = shown 0, so charges are unaffected; order fees from `/for-entity` exclude deposit fees; staff keep their closed-day override. No Mobile charge path is unauthenticated |
| M9 | Shared terminals | `src/components/staffTerminal/TerminalLockHost.tsx` L139–142 | After a PIN unlock the stored user's `role` is the server's `effective_role`, so a Mobile role check matches what `denyFeeChanges` sees |

---

## Parity Matrix

| Web Admin change | Backend contract (`2cb5913`) | Current Mobile behaviour | Required Mobile change | Risk | Applicability |
|---|---|---|---|---|---|
| A1. "Add on deposit?" Yes/No, default No | `add_on_deposit` boolean, `sometimes`; default `false`; kept on update when omitted | M2: not shown, not sent | Add the control to create/edit (company admins), offered only when the server's support is evidenced (FR-012, FR-012a) | M | **Full parity required** (Q1-A) |
| A2. Yes locks percentage / additive / customer fee; no membership | 422 per field (`assertDepositFeeRules`) on merged values | M2: no lock; server 422 on a deposit fee | Lock the three choices and disable Membership while Yes | M | **Full parity required** (Q1-A) |
| A3. Yes: amount > 0, ≤ 10 %, ≤ 2 decimals | Same rule server-side, field-keyed 422 | None | Client validation with the server's order and messages; server remains authoritative | M | **Full parity required** (Q1-A) |
| A4. No restores previous type, amount (and membership selection) | Not a server concept | None | Form-state restore as Web (FR-006), through Mobile's filtered item restore (FR-006a) | L | **Full parity required** (Q1-A) |
| A5. "Add On Deposit" column + export | `add_on_deposit` in list/show (absent if the column is missing or the server is older) | M1: not read | "Added on deposit" / "In order total" when reported; "Not reported" / "Unrecognised" otherwise (FR-002) | L | **Full parity required**, with a deliberate Mobile refinement for absent/malformed values (S1) |
| B1. Only company admins see Create/Edit/Delete/status switch | 403 for every non-`company_admin`/`admin` effective role, company-scoped | M5: all roles see everything | Hide every mutation entry point, show the blocked screen on the create/edit route, re-check in handlers; keep 403 handling | M | **Full parity required** (Q3-A, Q4-A) |
| B2. Read-only list for others | `index`/`show` open to all staff | M5 | Read-only list + detail sheet with the Web note | L | **Full parity required** |
| B3. `admin` role | Backend allows `admin`; Web hides UI for it | Mobile `UserRole` has no `admin` | None: read-only on Mobile, as on Web (Q3-A); discrepancy documented | L | **Decided** — Web parity |
| C1. Deposit fees shown by name in package/attraction/event/cart checkouts | `payment_fees` rates; `payment_fees_apply` false for staff; charge adds fee only for non-staff | M8: staff checkouts; fee is always 0 for Mobile | None | — | **Web-only / not applicable** (booking site) |
| C2. Amount sent equals server charge (`booking_fee`) | `BOOKING_FEE_CHANGED` if shown ≠ server | M8: sends none (= 0) | None; MUST keep sending no `booking_fee` | — | **Already implemented** |
| C3. Cart quote carries the login | Staff ⇒ `payment_fees_apply: false` | M8: bearer already sent | None | — | **Already implemented** |
| C4. Booking-site quote respects closed days | `respect_blocked_periods: true` drops the staff override | M8: not sent; staff override kept | None; MUST NOT send it | — | **Web-only / not applicable** |
| C5. Payments record `booking_fee_lines` | Stored on online customer charges only | M7: reads `booking_fee` total only | None (Web admin pages don't render named lines either) | L | **Web-only / not applicable** (Q6-A) |
| D1. Venue booking fee field removed | Column dropped (data migrated to deposit fee supports); `GET /api/booking-fee` removed; `PUT /locations` ignores the key | M6: field present, reads the removed route | Remove the field, its read, its payload key and the now-unused helpers; keep display helpers used by payments | L | **Full parity required** (Q5-A) |
| D2. Historical `payments.booking_fee` | Unchanged; refund/void share logic unchanged | M7 | None | — | **Already implemented** |
| (Backend only) Order fees exclude deposit fees | `getFeesForEntity` | M8 uses `/for-entity` `fees` | None | — | **Already implemented** (server-side) |
| (Discovered) Mobile create without `company_id` | Backend now derives it | M4 | None for new servers; doc update | — | **Already implemented** by Backend; older servers still refuse (KL-PRICE-003) |

No item is "Blocked by Backend dependency" in source terms: every contract Mobile needs exists in `2cb5913`. Deployment
of `2cb5913` + migration is a **release dependency** (Q7).

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Company admin configures a fee added on the deposit (Priority: P1)

A company admin creates or edits a fee support on Mobile and answers "Add on deposit?". Choosing Yes locks the fee to
a percentage, added on top, as a customer fee, for packages, attractions or events, at most 10 %. Choosing No again
restores what the fee was before.

**Why this priority**: it is the core configuration the Web Admin added; without it Mobile admins cannot see or set
the rule, and an edit can't explain why the server refuses a change.

**Independent Test**: drive the pure form-state module (FR-005–FR-009) with synthetic states, and check the exact
create/update payloads.

**Acceptance Scenarios**:

1. **Given** a new fee, **When** the form opens, **Then** "Add on deposit?" shows No.
2. **Given** a fixed, inclusive, Tax, membership fee with amount 25 on the form, **When** the admin picks Yes, **Then**
   calculation becomes Percentage, application Additive, charge type Customer fee, entity type Package with no items
   selected, the amount stays 25, those three choices and the Membership option can't be changed, and saving is
   refused with "A fee added on the deposit can be at most 10%." until the amount is ≤ 10.
3. **Given** step 2, **When** the admin picks No without touching the items, entity type or "apply to all", **Then**
   fixed, inclusive, Tax, amount 25, membership and its original items/"apply to all" are restored.
4. **Given** step 2, **When** the admin selects an item (or changes the entity type, or toggles "apply to all") and then
   picks No, **Then** type, application, charge type and amount are restored but the current entity selection is kept.
5. **Given** an existing deposit fee opened for editing, **When** the admin picks No, **Then** only the flag changes;
   the percentage/additive/customer-fee values stay.
6. **Given** Yes, **When** the amount is 0, 10.001, 3.255 or empty, **Then** the save is blocked with the Backend's
   wording; 0.01, 3.5, 3.25 and 10 are accepted.
7. **Given** any save, **When** the server answers 422, **Then** the first field message is shown, the form stays
   open with the user's input, and nothing is reported as saved.
8. **Given** step 2 with a membership fee at location A, **When** the admin changes the location to B and then picks
   No, **Then** membership is restored, and only the remembered plans that exist in B's plan list are re-selected
   (FR-006a). If none remain and "apply to all" was off, saving asks for an item as today.
9. **Given** a create form on a server that has not shown deposit support (FR-012a), **Then** "Add on deposit?" is
   shown at No with Yes unavailable and the reason stated; the admin can still create order fees.
10. **Given** an edit of a record whose `add_on_deposit` is absent, **When** the same session's probe shows at least
    one other record and no record carries the key (legacy server), **Then** the full form is offered without a
    deposit control and the save sends no `add_on_deposit` (FR-012).
11. **Given** a record whose `add_on_deposit` is malformed; or absent while any other record carries the key; or
    absent with no other record to corroborate it; or the probe fails, **Then** the form is fully read-only (name and
    Active included) with the explanation and "Check again", there is no Save, and nothing is sent. In the list, that
    fee has no status toggle and no Delete (FR-012b, D1).
12. **Given** a create whose reply reports the fee saved but doesn't confirm the deposit setting, **Then** the user is
    told the fee was created and not to create it again, and lands on the refreshed list (FR-011).

---

### User Story 2 - Only company admins can change fees; everyone else gets a read-only list (Priority: P1)

Location managers and attendants open Fee Supports and see the same list, filters, detail sheet and CSV export, with
the note "Only company admins can add or change fees." and no create, edit, delete or status controls.

**Why this priority**: the Backend now refuses those actions; offering them produces failures and, for the optimistic
toggle, a visible flip-and-revert.

**Independent Test**: unit-test the capability function for each role, then device-check each entry point per role.

**Acceptance Scenarios**:

1. **Given** a location manager or attendant (including a company admin unlocked at a lower-ceiling shared terminal),
   **When** they open Fee Supports, **Then** there is no New button, no empty-state create action, no Edit/Delete on
   cards, table rows or the detail sheet, and the status shows as a non-interactive badge.
2. **Given** the same user, **When** they open the Pricing hub, **Then** the "Create Fee Support" quick link is not
   offered.
3. **Given** the same user, **When** they reach `/pricing/create-fee-support` (with or without `id`) by any route,
   **Then** a blocked screen says "Only company admins can add or change fees." with a Back action; no form, no save
   action, no record load and no mutation request (Q4-A).
4. **Given** a company admin, **When** the server still answers 403 (role changed server-side, terminal ceiling),
   **Then** the server's message is shown and local state is left as the server reports it (the toggle reverts).
5. **Given** a role change through a shared-terminal PIN unlock, **When** the next person opens Fee Supports,
   **Then** controls reflect the new effective role.
6. **Given** a company admin's delete confirmation is open, **When** the terminal locks and any employee (including
   the same one) unlocks, **Then** pressing Delete in that leftover dialog sends nothing (FR-025, FR-026).
7. **Given** a company admin's save or toggle is in flight, **When** the terminal locks and any employee (including
   the same one) unlocks before the reply arrives, **Then** the reply shows no alert, performs no navigation and
   changes no row or form; the list reloads for the new session (FR-026, FR-028).
8. **Given** a company admin's create/edit form is open, **When** the terminal locks and the same admin unlocks,
   **Then** the form shows "session ended" with Back, says the outcome is unknown if a save was in flight, and
   neither resubmits nor reopens on its own (FR-027).

---

### User Story 3 - Staff can tell deposit fees from order fees (Priority: P2)

Every staff role sees, on each fee, whether it is "Added on deposit" or "In order total", in the card, table, detail
sheet and CSV.

**Why this priority**: a deposit fee is never part of a desk sale or order total; misreading it as an order fee leads
to wrong expectations at the counter.

**Independent Test**: map synthetic list rows with `add_on_deposit` true, false, `1`, `0`, absent, `null`, `"1"`,
`"true"`, `2` and an object.

**Acceptance Scenarios**:

1. **Given** a row with `add_on_deposit: true` (or `1`), **Then** it shows "Added on deposit".
2. **Given** `false` (or `0`), **Then** it shows "In order total".
3. **Given** an absent key (older server, or migration not run), **Then** it shows "Not reported", never "In order
   total" (S1).
4. **Given** any other value (`null`, a string, another number, an object), **Then** it shows "Unrecognised", never
   either confirmed label.

---

### User Story 4 - The venue booking fee setting is gone (Priority: P2)

Company admins no longer see a "Booking fee (%)" field in Edit Location, and the app no longer calls the removed
`GET /api/booking-fee`.

**Why this priority**: the setting no longer exists on the Backend; v1.2.5 currently shows a permanent "couldn't be
loaded" notice and files an error report every time the sheet opens.

**Independent Test**: source check that no request to `/api/booking-fee` and no `booking_fee_percent` key remains;
device check of Edit Location save.

**Acceptance Scenarios**:

1. **Given** a company admin, **When** they open Edit Location, **Then** no booking fee field or notice appears, and
   saving name/address/contact details works as before.
2. **Given** any payment with a stored `booking_fee`, **When** it is shown, refunded or voided, **Then** the existing
   booking-fee display and confirmations are unchanged.

---

### User Story 5 - Staff checkouts and records stay exactly as they are (Priority: P1, regression)

Bookings (single- and multi-room), attraction and event purchases, ticket orders, cash and card payments, refunds and
voids made on Mobile keep their current amounts, payloads and safeguards.

**Acceptance Scenarios**:

1. **Given** a deposit fee configured for an item, **When** staff sell it on Mobile with a card, **Then** the charge
   request carries no `booking_fee`, the server charges no fee, and the totals match today's.
2. **Given** a deposit fee configured for an item, **When** staff price it (`/for-entity`, ticket-order quote, booking
   create/edit), **Then** the deposit fee does not appear among the order fees, and `applied_fees` rows keep their
   `fee_support_id` (BR-FEE-004).
3. **Given** a staff ticket-order quote, **Then** `respect_blocked_periods` is not sent and the staff closed-day
   override and its confirmation flow are unchanged.

### Edge Cases

- **Older Backend** (before `2cb5913`): `add_on_deposit` absent from records; `GET /api/booking-fee` still exists.
  Mobile must not offer "Yes" on a record that lacks the key (FR-012), nor on create without evidence (FR-012a),
  because an older server would silently ignore the flag while saving the locked percentage as an **order** fee.
- **New Backend, migration not run**: `add_on_deposit` absent; the server refuses `true` with 422 and drops `false`.
- **Company with no fee supports at all**: the create probe returns no row, so support is unknown and Yes is
  unavailable until any fee exists (FR-012a; plan risk R-3).
- **Older server with a single fee**: one record without the key can't prove a legacy server (D1), so that fee is
  read-only on Mobile and create support stays unknown. Web remains available (KL-PRICE-019).
- **Malformed `add_on_deposit`** (`null`, a string, another number): shown as "Unrecognised"; read-only on Mobile
  (FR-012b). An absent key on a server whose other rows carry it is treated the same way.
- **Edit record fails to load**: no save is possible; a Retry is offered (FR-010).
- **Save response doesn't confirm the flag**: Mobile reports the mismatch instead of "saved" (FR-011).
- **Restored membership plans no longer exist at the chosen location**: only the ids present in the reloaded list are
  re-selected (FR-006a).
- **Employee switch, lock or late reply mid-action**: FR-024–FR-028; ownership ends even when the same employee
  unlocks again.
- **Network failure / timeout on save**: outcome unknown (FR-011a). The list is marked stale. A create disables Save
  and points to the list, because the fee may already exist; an edit stays open with the same warning. No automatic
  retry.
- **Deposit fee edited by an admin with the deposit control untouched**: Mobile omits `add_on_deposit`; the server keeps
  the stored value and enforces the locks.
- **Two deposit fees with the same name and percentage**: the server shows them as one checkout line; the Mobile list
  shows each fee support row as today.
- **Amount typed with a comma or more than two decimals**: rejected client-side with the Backend's wording.
- **`admin` role user**: read-only on Mobile, as on Web (Q3-A), although the Backend would accept their mutations.
- **Company admin at a terminal whose ceiling is below company admin**: read-only (FR-014 uses the stored effective
  role).
- **Stale role** (server-side role change without re-login): UI may show controls; the server's 403 is shown.

## Requirements *(mandatory)*

### Functional Requirements

**Display (all roles)**

- **FR-001**: Mobile MUST read `add_on_deposit` from `GET /api/fee-supports`, `GET /api/fee-supports/{id}` and the
  create/update responses into one of four states: **deposit** (`true` or `1`), **order** (`false` or `0`),
  **not reported** (key absent, or no `data` object), **unrecognised** (any other value, including `null` and strings).
  Only deposit and order are confirmed values (S1).
- **FR-002**: Mobile MUST show the state for each fee on the card view, the table (as a toggleable column), the detail
  sheet, and as a CSV column "Add On Deposit": "Added on deposit", "In order total" (Web's wording), "Not reported" or
  "Unrecognised". Unconfirmed states use a neutral style and MUST NOT read as either confirmed label.

**Fee form (company admins)** — Q1-A

- **FR-003**: The create/edit form MUST offer "Add on deposit?" No/Yes with Web's two hints; create defaults to No; edit
  starts from the stored value. Yes is selectable only as FR-012/FR-012a allow.
- **FR-004**: While Yes, the form MUST hold calculation = percentage, application = additive and charge type = customer
  fee, MUST prevent changing them, MUST not offer Membership Plans, MUST show Web's surcharge warning and MUST word the
  preview as "$100 paid online … charged to the card".
- **FR-005**: Switching to Yes MUST remember calculation, application, charge type, amount, and — only when the entity
  type is membership — the entity type, items and "apply to all"; then move a membership fee to Package with no items
  and "apply to all" off. The amount MUST NOT be changed.
- **FR-006**: Switching back to No MUST restore everything remembered: calculation, application, charge type, amount
  (the amount as it was before Yes, discarding an amount typed while Yes, as Web does) and, if still remembered, the
  entity type, items and "apply to all". Touching the items, Select/Clear All, "apply to all" or the entity type while
  on Yes MUST forget the remembered entity selection only. With nothing remembered (opened as a deposit fee), only
  the flag MUST change. Switching to the value already shown MUST change nothing.
- **FR-006a** (Mobile mechanics): restored items MUST go through the same filtered path as an edit prefill — only ids
  present in the item list loaded for the restored entity type and current location are re-selected. A restore MUST
  NOT produce an entity type outside the four allowed, a membership fee while Yes, item ids from another entity type,
  or locked values while No. Changing the location while Yes does not forget the remembered entity (Web parity); the
  filter covers ids that don't exist at the new location.
- **FR-007**: While Yes, the form MUST check the amount the way the Backend does, on the value that will be sent (the
  canonical string of the number parsed from the field), in this order: not a number or ≤ 0 → "Enter a percentage
  above 0."; > 10 → "A fee added on the deposit can be at most 10%."; not matching `^\d*(\.\d{0,2})?$` → "Use at most
  two decimals, like 3.5 or 3.25.". While No, Mobile's existing rules apply unchanged.
- **FR-008** (Q2-A): The create payload MUST include `add_on_deposit` (boolean). An edit payload MUST include it only
  when the loaded value is confirmed (deposit or order) **and** the chosen value differs from it. Otherwise it is
  omitted, and the Backend keeps the stored value. Legacy edits never send it (FR-012); a read-only record sends
  nothing at all (FR-012b).
- **FR-009**: Server 422 field errors MUST be shown (first message), and the user's input kept. Failure titles MUST
  name the action ("Couldn't create fee" / "Couldn't save changes"), never "Create failed" on an edit.
- **FR-010** (Q2-A): An edit whose record failed to load MUST NOT be savable: the form shows the load error and a Retry,
  with no editable fields and no Save (closes KL-PRICE-013 for this form). A record from a stale request (another fee
  id, or a session that has since changed) MUST NOT populate the form.
- **FR-011** (F3): After a 2xx create/update, Mobile MUST check the response's `data.add_on_deposit` against the
  expected state (data-model §6): the intended value when the flag was sent; the loaded confirmed value when it was
  not sent. A not-reported, unrecognised or different value MUST NOT be reported as a plain success:
  - the user is told the fee **was created/saved** but the server did not confirm its deposit setting, distinctly from
    a failure;
  - the message tells them not to create it again and to review it in the list;
  - the form closes to the list, which is refetched.
  Exceptions (plain success):
  - an order fee created while the support result was `unsupported` or `unknown` and the reply reports no flag
    (legacy-compatible: a server that omits the key has no deposit column, so it can't store a deposit fee);
  - a legacy edit (FR-012) whose reply also reports no flag.
  Mobile MUST NOT send a corrective mutation automatically.
- **FR-011a** (F3): A create whose outcome is unknown (network failure, timeout, or a session change while in flight)
  MUST NOT be presented as a failure that invites a retry. The form MUST say the fee may already exist, disable Save,
  and offer "Go to Fee Supports". An edit whose outcome is unknown says so and keeps the form open (a repeated PUT
  writes the same values). Nothing is retried automatically.
- **FR-012** (S1, F1, D1): Before an edit is editable, Mobile MUST classify the record's deposit configuration:
  - **confirmed**: the record's flag is `deposit` or `order` → full form with the deposit control, payload per FR-008;
  - **legacy**: the record's flag is not reported **and** the server-wide evidence says the deposit column is absent:
    a `GET /api/fee-supports?per_page=5` reply made in the same session holds at least one record other than this one,
    and none of those records carries the key (so at least two distinct records lack it). A server with the column
    returns the key on every record, and a server without it applies no deposit rules. → full form without the
    deposit control; the flag is never sent; a notice says this server doesn't support fees added on the deposit;
  - **unknown**: anything else: the record's flag is unrecognised; or it is not reported while any probe record
    carries the key (an incomplete record on a server that has the column); or no other record corroborates it; or
    the probe failed or was malformed → read-only (FR-012b).
  A single record missing the key MUST NOT by itself establish legacy (D1). An unknown configuration MUST NOT be
  treated as an order fee anywhere.
- **FR-012b** (F1, D1): A record whose configuration is unknown is **read-only** on Mobile:
  - the form shows every field read-only, including the name and Active; there is no Save and no request is sent;
  - the notice reads "The server didn't confirm whether this fee is added on the deposit, so it can't be changed in
    the app until that's confirmed." with a "Check again" action that reloads the record and re-runs the
    classification;
  - in the list (cards, table, detail sheet) the fee has no status toggle and no Delete. A row is unresolved when its
    flag is unrecognised, or not reported unless the list itself shows at least two distinct records and none
    carries the key. Edit stays available and opens the read-only form.
  This is a Mobile safeguard, not a security boundary; the Backend still accepts these mutations from company admins.
- **FR-012a** (S3, F3, D1): On create, Yes MUST be selectable only when deposit support is evidenced by existing
  endpoints: a `GET /api/fee-supports?per_page=5` reply in which every record carries a confirmed `add_on_deposit`.
  - At least two distinct records and none carrying the key means **unsupported** (older server or migration not run).
  - Anything else (no record, one record without the key, a mix, an unrecognised value, a failed probe) means
    **unknown**.
  - In both cases Yes is unavailable with the stated reason; unknown offers "Check again".
  - A support result belongs to the session and company that produced it (FR-024). It is held only by the form that
    requested it, is never cached across forms, and is discarded when the session changes.
  - No capability endpoint is invented, and Mobile never assumes a sent flag was stored (FR-011).
  - The Backend's 422 "Fees added on the deposit are not available yet…" is shown if reached.
- **FR-013**: Mobile MUST NOT compute, preview as authoritative, or send any deposit-fee amount in a staff checkout.

**Authorization (UX only; the Backend is authoritative)**

- **FR-014** (Q3-A): A single capability check `canManageFees(role)` MUST decide every fee-mutation affordance from the
  **current** session role (the PIN `effective_role` on shared terminals). Allowed role: `company_admin` only.
  `admin`, `location_manager`, `attendant`, a missing role and any unknown role are read-only. Rendering MUST react to
  session changes (`useCurrentUserRole`).
- **FR-015**: For users without the capability, Mobile MUST hide: the header New button, the empty-state create action,
  the Pricing hub "Create Fee Support" quick link, Edit and Delete on cards, table rows and the detail sheet, and MUST
  render status as a non-pressable badge. The list MUST show "Only company admins can add or change fees.". For
  company admins, an unresolved record (FR-012b) also gets a non-pressable status and no Delete.
- **FR-016** (Q4-A): `/pricing/create-fee-support` (with or without `id`) MUST render, for users without the
  capability, a blocked screen: the note "Only company admins can add or change fees." and a Back action. It MUST NOT
  load the record, probe support, render fields or offer Save, and MUST NOT navigate on its own. A session change while
  the form is open ends the form first (FR-027); the capability is then evaluated for the new session.
- **FR-017**: The mutation handlers (toggle, delete, create, update) MUST re-check the capability from the current
  session at the moment they would send, so a stale render cannot send one. Toggle and delete also re-check that the
  record isn't unresolved (FR-012b); update is never reachable for an unknown edit.
- **FR-018**: A 403 from any fee mutation MUST show the server's message and leave local state matching the server
  (optimistic toggle reverted, nothing removed, form kept open).
- **FR-019**: Read access (list, filters, detail sheet, CSV export) MUST remain available to every staff role, as Web.

**Session boundaries (S4, F2)** — the authenticated session that started an action owns it; an ended session never
affects the active interface

- **FR-024**: Every fee mutation, confirmation dialog, edit record load and create support probe MUST record a
  **session owner** when it starts: the session epoch, the terminal-lock epoch, the token, the user id and the company
  id. The two epochs are read-only counters: the session epoch advances on every `setSession` and `clearSession`
  (sign-in, account switch, PIN unlock, sign-out, invalidation); the lock epoch advances each time the terminal locks.
- **FR-025**: An owner is **current** only while both epochs and the token are unchanged and the terminal is
  unlocked. A lock, an unlock (which mints a new session), a sign-out or any session change therefore ends ownership
  permanently, **even if the same employee signs back in**.
- **FR-026**: A reply, callback or confirmation whose owner is not current MUST NOT touch the active interface: no
  alert, no navigation, no form change, no list row change, and no optimistic update or revert. It may only mark the
  fee list cache stale; that marker clears the cache and carries no record data, and the cache is keyed by user, so
  nothing from the previous session reaches another session or company (D2). A delete confirmation whose owner is
  not current sends nothing.
- **FR-027**: A create/edit form belongs to the session that opened it. When its owner stops being current, the form
  MUST end: inputs, the loaded record and the support result are discarded, and a "session ended" state is shown with
  Back. If a save was in flight, the state says the outcome is unknown and the fee list should be checked before
  trying again (FR-011a). After a same-employee unlock the form is not reopened or resubmitted automatically.
- **FR-028**: After authentication is restored (unlock, sign-in, account switch), the Fee Supports list MUST reload
  from the server for the new session, replacing any optimistic state left from the previous one. No mutation is
  retried or replayed. Shared-terminal PIN unlocks, account switches and sign-outs still reach these screens only
  through the session and terminal stores and the existing `/switch-account` remount. This feature adds no navigation
  of its own on session change, and never relies on the role a screen rendered with (FR-017).

**Venue booking fee removal** — Q5-A

- **FR-020**: Mobile MUST remove the Edit Location "Booking fee (%)" field, its state and copy, its
  `GET /api/booking-fee` read (`fetchBookingFeePercent`), the `booking_fee_percent` type and payload key, and the
  production-unused helpers in `src/lib/payments/bookingFee.ts`: `BOOKING_FEE_MAX_PERCENT`, `BOOKING_FEE_PERCENT_ERROR`,
  `bookingFeeText`, `sanitizeBookingFeeInput`, `validateBookingFeePercent`, `bookingFeePayload` and
  `bookingFeePercentLabel` (used only by its test on Mobile; on Web it serves only named fee lines, excluded by Q6-A).
  Their tests are removed with them.
- **FR-021**: Mobile MUST keep `parseBookingFee`, `withBookingFee`, `bookingFeeLine`, the unrelated `bookingFeePayload`
  in `src/lib/pricing/appliedFeeIdentity.ts`, and every payment, refund, void, order-details, receipt and accounting
  read or display of `payments.booking_fee`, unchanged. Historical payment data is never rewritten.

**Preservation (S7)**

- **FR-022**: Staff checkout requests (`POST /api/payments/charge`, `/api/ticket-orders/quote`, bookings and purchases
  create/update, payment recording) MUST be byte-for-byte unchanged by this feature: no `booking_fee`, no
  `respect_blocked_periods`, same `applied_fees` rows and `fee_support_id` values, same `charge_type` tax
  classification, same multi-room `room_ids`, same refund and void requests.
- **FR-023**: `charge_type` payload rules (BR-FEE-003), the list cache and its invalidation (`markFeeSupportsStale`,
  user-keyed cache, location purge on manager switch) MUST be preserved. If implementation finds that any FR-022 path
  needs a change, work stops and the developer is told before scope grows.

### Key Entities

- **Fee support**: `id`, `company_id`, `location_id` (null = company-wide), `fee_name`, `fee_amount`,
  `fee_calculation_type`, `fee_application_type`, `charge_type`, `entity_type`, `entity_ids`, `applies_to_all`,
  `is_active`, **`add_on_deposit`** (new; default false). A deposit fee is a percentage of each online customer card
  payment, before tax and other fees, never charged at the desk, and never part of `applied_fees` or an order total.
- **Payment**: `amount` (before the deposit fee), `booking_fee` (total deposit fee charged), **`booking_fee_lines`**
  (new; per fee support: `fee_support_id`, `fee_name`, `percent`, `amount`, optional `by_line`). Mobile reads
  `booking_fee` only.
- **Session role**: the stored user's `role`, which after a PIN unlock is the server's `effective_role`.

## Authorization and Data-Exposure Analysis

- **Enforcement**: source-level evidence that the Backend enforces company-admin-only fee mutations and company
  isolation at `2cb5913` (`FeeSupportController::denyFeeChanges`, `ownsFee`, `assertOwnLocation`, company-scoped
  `update`/`bulkDelete`, tests `FeeSupportDepositTest` L140–212). Runtime verification against a deployed server is
  required before calling it enforced in production. Mobile gating is UX only.
- **Discrepancy**: Backend allows `admin`; Web hides controls for it. Mobile follows Web (Q3-A). Recorded as a
  business-rule note, not resolved here.
- **Shared terminals**: `effectiveRole` narrows PIN tokens; Mobile stores that role (M9), so UI and server agree.
  `updateSessionUser` (location re-sync) keeps the stored role, because `withStaffLocation` spreads the user, and it
  does not notify. Role-reactive UI therefore changes only through `setSession`/`clearSession`, which do notify.
- **Late replies**: `api.ts` already drops 401s for a token the app has left, and holds new authenticated requests while
  the terminal is locked. It does **not** drop 2xx, 403 or 422 replies of requests sent before a lock or switch;
  FR-024–FR-028 cover those. A lock keeps the same token in memory until the unlock mints a new one
  (`TerminalLockHost.lock` only revokes it server-side), so token comparison alone can't tell "locked since" — hence
  the lock epoch.
- **Index scoping** (unchanged, pre-existing): managers and attendants see company-wide fees plus their **account**
  `location_id` fees, not the active location of a multi-location manager. Not changed by this feature.
- **Exposure**: no new personal data. `add_on_deposit` and the public `payment_fees` rates are configuration. Nothing
  sensitive is logged; the removal of `GET /api/booking-fee` removes a source of client error reports.
- **Pre-existing items affected**: KL-PRICE-011 (fee-support writes not tenant-scoped) — Backend `2cb5913` adds the
  scoping; candidate for "Resolved" after runtime verification. KL-PRICE-003 — resolved for servers at or after
  `2cb5913`.

## Financial Analysis

- **What changes in money terms for Mobile**: nothing. Mobile is staff-only; deposit fees are never charged on
  authenticated staff payments (`processCharge` `! $staffPayer`), and order pricing excludes them
  (`getFeesForEntity`). No Mobile formula is added (FR-013).
- **Duplicate charge risk (venue fee + deposit fee)**: none on the server — the migration moves the venue rate into
  deposit fee supports and drops the column in one step, and `GET /api/booking-fee` is removed. On Mobile, the only
  risk is configuration: an admin could create a deposit fee alongside an order fee of the same purpose; that is a
  product decision, as on Web.
- **Silent conversion risk**: the one new Mobile risk is sending `add_on_deposit` wrongly — turning a deposit fee
  (online card payments only) into an order fee (every sale, including the desk) or the reverse. FR-008, FR-010,
  FR-011, FR-012 and FR-012a address it (Q2-A, S1, S3).
- **Reports**: unchanged keys; accounting cards and drill-downs keep working.
- **Refunds/voids**: share logic unchanged (`BookingFee::refundShareCents`); Mobile display unchanged.
- **Idempotency**: fee-support saves are configuration writes. Duplicate submission is prevented by the existing
  `saving` guard; this feature must keep it. No payment idempotency path changes.

## Backward Compatibility and Release

| Combination | Behaviour |
|---|---|
| Mobile v1.2.5 + Backend `2cb5913` | Lists work; deposit fees look like order fees. Company-admin creates now succeed (were refused before). Non-admin mutations get 403 alerts; toggle flips then reverts. Editing a deposit fee's locked fields gets a clear 422. Edit Location shows "booking fee couldn't be loaded" and sends an error report per open; saving works. Charges unaffected |
| New Mobile + Backend before `2cb5913` | Records have no `add_on_deposit` → list shows "Not reported"; control hidden on edit (FR-012); on create Yes is unavailable (FR-012a); creates still refused for `company_id` (KL-PRICE-003); non-admin mutation controls hidden although the older server would allow some; booking-fee field gone from Edit Location while the server still supports it (Web made the same removal) |
| New Mobile + Backend `2cb5913` without migration | `add_on_deposit` absent → "Not reported"; control hidden on edit; on create Yes unavailable (probe records lack the key); fees legacy-editable with two or more records, otherwise
read-only (D1). If reached anyway, the server's 422 "not available yet" is shown; FR-011 catches any absent key |
| Older Mobile versions (before `bd8c7ce`) | No Edit Location fee field; otherwise as v1.2.5 |

- **Release class**: JavaScript-only. No native dependency, permission, config, or runtime change → eligible for an
  OTA update to the `1.2.5` runtime (`appVersion` policy), when separately authorised. No build or publish is part of
  this work.
- **Ordering** (Q7-A): ship only after the developer confirms Backend `2cb5913` and its migration are deployed to
  production (plan "Release prerequisites").

## Success Criteria *(mandatory)*

- **SC-001**: For every role (company admin, location manager, attendant, PIN-narrowed company admin), each fee-mutation
  entry point listed in FR-015/016 is present only for company admins (device-checked on Android).
- **SC-002**: Unit tests cover the four-state `add_on_deposit` parse (FR-001), the deposit form state machine and
  restore rules (FR-005–FR-006a), amount validation (FR-007), payload decision (FR-008, FR-012), create support
  evidence (FR-012a), response confirmation (FR-011), the capability check (FR-014) and the reply/confirm owner rules
  (FR-024–FR-028), the edit classification, list row mutability and server-wide evidence (FR-012, FR-012b) and the
  unknown-outcome states
  (FR-011a). All pass, and the suite stays at 0 failures.
- **SC-003**: No request to `/api/booking-fee` and no `booking_fee_percent` key remain in `src/` (source search).
- **SC-004**: Staff checkout payloads for single-room and multi-room bookings, attraction and event purchases and ticket
  orders are unchanged (existing tests pass; no `booking_fee`/`respect_blocked_periods` added).
- **SC-005**: `npx tsc --noEmit` shows no errors beyond the two stale-typed-route baseline errors; `npm run lint` shows
  0 errors.
- **SC-006**: On an authorised non-production server at `2cb5913` with the migration: a company admin creates, edits,
  toggles and deletes a deposit fee from Mobile; a location manager's direct mutation is refused with the server
  message; a staff card sale on an item with a deposit fee charges no fee. No real transaction or production data.

## Clarifications (all decided 2026-12-05 — see "Decisions")

Kept for the record. Each question was answered with its recommendation.

### Q1 — How much of "Add on deposit?" does Mobile get? — **Decided: A**

- **Decision**: full create/edit parity for company admins, or display-only on Mobile with deposit-fee editing left
  to Web.
- **Evidence**: Web `FeeSupports.tsx` at `1857a4d` (L564 `keepChosenItems`, L578 `setAddOnDeposit`, form L881–998); Mobile already has full create/edit
  (`create-fee-support.tsx`); Backend enforces all locks (`assertDepositFeeRules`).
- **Options**: (A) Full parity: FR-003–FR-012. (B) Display only: show the flag (FR-001/002), hide Edit for deposit fees
  on Mobile, create order fees only. (C) Display + edit allowed but no Yes/No control (today's behaviour plus labels).
- **Recommendation**: **A**. The constitution expects business-outcome parity where Mobile has the counterpart, and
  Mobile already edits fees. The Backend guards the locks; FR-010–FR-012 close the silent-conversion paths.
- **Implications**: A — financial configuration from a phone, guarded server-side; most test work. B — lowest risk, a
  documented parity gap. C — leaves admins unable to explain server 422s.

### Q2 — When does an edit send `add_on_deposit`? — **Decided: A**

- **Decision**: always (Web) or only when changed from the loaded value.
- **Evidence**: Web always sends the full form. Backend keeps the stored flag when the key is omitted
  (`FeeSupportController::update`). Mobile's precedent: `charge_type` is sent on edit only when changed
  (`feeChargeTypePayload`, BR-FEE-003). KL-PRICE-013: the form can save defaults after a failed load.
- **Options**: (A) Only when changed from a loaded value; never after a failed load. (B) Always, as Web.
- **Recommendation**: **A**, together with FR-010. It is an approved Mobile refinement pattern already, and it means a
  save that never touched the control can't flip a deposit fee into an order fee.
- **Implications**: A — a deliberate, documented deviation in payload shape (not in outcome). B — any stale or default
  form state rewrites the flag.

### Q3 — Does the `admin` role count as a company admin on Mobile? — **Decided: A**

- **Decision**: which roles see fee mutation controls.
- **Evidence**: Backend `denyFeeChanges` allows `company_admin` and `admin`; Web `FeeSupports.tsx` L58 checks
  `company_admin` only (the removed Edit Location check used both). Mobile `UserRole` lists no `admin`; only
  `photos/overlays.tsx` L352 checks it.
- **Options**: (A) `company_admin` only (Web parity). (B) `company_admin` and `admin` (Backend parity).
- **Recommendation**: **A**, and record the Web/Backend discrepancy as a business-rule note. An `admin` user loses
  nothing they can do on Web.
- **Implications**: A — an `admin` account is read-only on Mobile although the server would allow it. B — Mobile shows
  controls Web hides.

### Q4 — What happens when a non-admin reaches the create/edit route directly? — **Decided: A**

- **Decision**: guard behaviour for `/pricing/create-fee-support[?id=]`.
- **Evidence**: route has no role check (M5). Project memory: declarative redirects re-fire on every render and have
  caused navigation loops.
- **Options**: (A) Render a blocked state ("Only company admins can add or change fees." + Back), no form, no save.
  (B) Immediately navigate back with an alert. (C) Render the form read-only.
- **Recommendation**: **A** — no navigation side effects, works for deep links and stale stacks.
- **Implications**: UX only; the Backend refuses regardless.

### Q5 — Remove the Edit Location booking fee field now? — **Decided: A**

- **Decision**: remove unconditionally (Web parity) or keep it for older servers.
- **Evidence**: Web removed it in `1857a4d`; Backend dropped the column and route in `2cb5913`; v1.2.5 already shows a
  load error against `2cb5913` (M6).
- **Options**: (A) Remove entirely. (B) Keep, hide when the read fails. (C) Keep until Backend deployment is confirmed.
- **Recommendation**: **A**. The migration converts any rate into deposit fee supports, which Mobile (Q1-A) then shows
  and edits.
- **Implications**: A — against an older server a company admin can't change the venue rate from Mobile (still
  possible on an older Web). Spec `specs/lite/req-1203-…` §2 becomes superseded.

### Q6 — Should payment views name the fees? — **Decided: A**

- **Decision**: keep the generic "booking fee" wording, or show `booking_fee_lines` names on payments, order details,
  refunds and voids.
- **Evidence**: Web staff pages at `1857a4d` keep "booking fee" (Payments.tsx L819, ViewPayment.tsx L358,
  RefundModal.tsx, VoidDialog.tsx); only types were added.
- **Options**: (A) Keep generic wording (parity). (B) Show named lines when present.
- **Recommendation**: **A**; record B as a follow-up if Web adopts it.
- **Implications**: A — no change; B — Mobile ahead of Web, more refund/void copy to test.

### Q7 — Release sequencing — **Decided: A**

- **Decision**: what must be true before the Mobile change ships (OTA to 1.2.5 or a later build).
- **Evidence**: deployment state of Backend `2cb5913` and its migration is unknown to this investigation. The design is
  tolerant of older servers (Edge Cases).
- **Options**: (A) Ship only after the developer confirms `2cb5913` + migration are deployed to production. (B) Ship
  independently, relying on FR-011/012.
- **Recommendation**: **A**. Avoids admins seeing a deposit control the server can't store, and keeps Web and Mobile
  switching together.
- **Implications**: A — Mobile waits on Backend deployment; v1.2.5 shows the Edit Location notice until then.

## Out of Scope

- Booking-site checkouts, cart, customer portal, deposit-fee previews in staff checkouts (Web-only; Mobile is
  staff-only and never pays the fee).
- Sending `respect_blocked_periods`, changing staff closed-day overrides.
- Named fee lines on payments (Q6-B), sorting of the fee list, a deposit filter (Web has none).
- Fee list pagination beyond 100 rows (KL-PRICE-004), index scoping for multi-location managers.
- Any Backend or Web Admin change; any build, OTA publish, or EAS configuration change.

## Documentation impact (to apply with the implementation)

- `docs/business-rules/packages-and-pricing.md`: update BR-FEE-001 (company derived server-side; 10 % cap for deposit
  fees); add BR-FEE-005 (deposit fee rule and its exclusion from order pricing) and BR-FEE-006 (company-admin-only
  mutations; `admin` discrepancy).
- `docs/features/packages-and-pricing.md` "Fee Supports": roles, deposit flag, read-only mode, Web counterpart revision.
- `docs/KNOWN_LIMITATIONS.md`: KL-PRICE-003 resolved for servers ≥ `2cb5913` (evidence and date); KL-PRICE-011
  resolved-by-Backend candidate pending runtime verification; KL-PRICE-013 resolved for this form when FR-010 lands.
  New entries are proposed in the plan (KL-PRICE-014 to KL-PRICE-020).
- `specs/lite/req-1203-booking-fee-accounting-cards-waiver-text.md` §2: mark superseded by this spec.
- `docs/architecture/testing-and-quality.md` §4.1: record device checks per the developer's practice.

## Verification Plan (detailed in [quickstart.md](quickstart.md))

Automated (Node unit tests, pure `src/lib` modules — tests explicitly requested):

- `add_on_deposit` parse: true/false/1/0 (confirmed), absent (not reported), `null`/strings/2/object (unrecognised).
- Deposit form state machine: Yes/No transitions, membership move and restore, forget-entity rule (items, Select/Clear
  All, apply-to-all, entity type), no-memory case, amount untouched on Yes, locks while Yes, same-value no-op.
- Percentage validation boundaries and order: 0, 0.01, 3.5, 3.25, 3.250, 3.255, 10, 10.00, 10.001, 11, empty, "3,5",
  "1e1", negative.
- Payload decision (Q2-A): create always sends; edit sends only on a confirmed loaded value that changed; never after a
  failed load; never on a not-reported/unrecognised record; `charge_type` rules unchanged.
- Create support evidence (FR-012a): confirmed row → supported; row without key → unsupported; empty or failed →
  unknown.
- Response confirmation (FR-011): every row of the contracts confirmation table.
- Capability: `company_admin` true; `admin`, `location_manager`, `attendant`, null, unknown false.
- Edit classification (FR-012, D1): confirmed; legacy (record and at least one other record without the key, none
  with it); unknown (malformed; key missing on the record only; no corroborating record; probe failed or malformed).
  List row mutability (FR-012b) for the same cases.
- Session ownership (FR-024–FR-028): unchanged session → current; locked now; locked and unlocked by the same employee
  (new epoch) → not current; different employee; signed out; account switched back to the same token → not current;
  a same-session profile update or activity touch → still current (D3: existing auth behaviour unchanged).
- Regression: existing `appliedFeeIdentity`, `feeChargeType`, `bookingFee` (display helpers), `refundOutcome`,
  `accountingCards`, multi-room and checkout tests unchanged and passing; location-setting tests removed with their
  helpers.

Static checks: `npm test`, `npm run lint`, `npx tsc --noEmit` against the baselines above; source search for
`/api/booking-fee`, `booking_fee_percent`, `respect_blocked_periods`, and `booking_fee` in request bodies.

Android device (developer practice; no real transactions, non-production server only):

- Each role's Fee Supports list, detail sheet, Pricing hub and direct route; PIN-narrowed admin on a shared terminal.
- Create/edit order and deposit fees; Yes/No restore; boundary amounts; 422 and 403 messages; failed-load edit.
- Edit Location save without the fee field.
- Regression: single- and multi-room booking create/edit, attraction/event purchase with card and cash, ticket order,
  refund, void, payment recording with receipt number, payments list and accounting cards.
- Older-Backend compatibility if a pre-`2cb5913` environment is available; otherwise reported as not run.

## Assumptions

- The Web form semantics in "Web Admin `1857a4d`" are the parity target, including the restore edge cases.
- Mobile remains staff-only; no unauthenticated checkout path exists (verified: every charge and quote sends the bearer).
- The session role after a PIN unlock is the `effective_role` (verified in `TerminalLockHost.tsx` L139–143). The only
  other flows that rewrite the stored user, `validateStoredSession` and `staffLocationService.switchStaffLocation`,
  go through `updateSessionUser(withStaffLocation(user, …))`, which spreads the user and so keeps its role (verified
  2026-12-05).
- The fee list cache is keyed by user id and location (`useFeeSupports.ts` L15–16), so an employee switch never serves
  the previous employee's rows as fresh.

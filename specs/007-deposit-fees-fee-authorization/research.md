# Research: Deposit Fees on Fee Supports and Fee Support Authorization

**Date**: 2026-12-05 | **Plan**: [plan.md](plan.md) | **Spec**: [spec.md](spec.md)

Evidence revisions:
- Mobile `main` @ `d550e56`.
- Web Admin `zappoint@67c6cfb` (HEAD). The fee files are unchanged since `1857a4d`: `git diff --stat 1857a4d HEAD --
  src/pages/admin/fee-supports src/utils/bookingFee.ts src/types/FeeSupport.types.ts` is empty.
- Backend `zapzone-backend@2cb5913` (HEAD).

Both other repositories are clean and were read only. Everything here is static source inspection; nothing ran against
a server.

---

## R1 — Exact Backend validation (S8)

- **Decision**: Mobile mirrors the Backend's deposit amount check: the same order, the same messages, applied to the
  value it will send.
- **Evidence**: `app/Http/Controllers/Api/FeeSupportController.php`:
  - `store`, L137–154. Laravel rules: `fee_amount required|numeric|min:0`, `fee_calculation_type
    required|in:fixed,percentage`, `fee_application_type required|in:additive,inclusive`, `charge_type
    sometimes|in:fee,tax`, `entity_type required|in:package,attraction,event,membership`, `entity_ids` nullable array
    (required unless `applies_to_all`), `applies_to_all` boolean, `is_active` boolean, `add_on_deposit
    sometimes|boolean`.
  - `depositMessages` (L509–512) replaces the `fee_amount.min` message with "Enter a percentage above 0." when the
    request adds on deposit.
  - L156: `add_on_deposit` is always set on create (`filter_var(... ?? false)`).
  - `assertDepositFeeRules` (L514–551) on create (L159, with `charge_type` defaulting to `fee`) and on update (L246–253,
    stored values merged with the validated request). All errors in one pass:
    - `fee_calculation_type` ≠ `percentage` → "A fee added on the deposit must be a percentage."
    - `fee_application_type` ≠ `additive` → "A fee added on the deposit is added on top of the price, not included in
      it."
    - `charge_type` = `tax` → "A tax can't be added on the deposit."
    - `entity_type` ∉ {package, attraction, event} → "Fees added on the deposit apply to packages, attractions and
      events only."
    - `fee_amount`, on `trim((string) value)`:
      1. `!is_numeric || ≤ 0` → "Enter a percentage above 0.";
      2. `> BookingFee::MAX_PERCENT` (10) → "A fee added on the deposit can be at most 10%.";
      3. `!preg_match('/^\d*(\.\d{0,2})?$/')` → "Use at most two decimals, like 3.5 or 3.25.".
  - `withoutMissingDepositColumn` (L553–568): with no column, `true` → 422 `add_on_deposit` "Fees added on the deposit
    are not available yet. Please try again in a few minutes."; `false` is unset. On create it runs **after** the
    rules (L159 → L162).
  - The membership restriction is the `entity_type` rule above. A positive percentage, ≤ 10 % and two decimals are
    rules 1–3.
- **Mobile consequence**:
  - Mobile sends `fee_amount` as a JSON number, and PHP sees `(string)` of that float.
  - The client therefore validates `String(Number(text.trim()))`:
    - "3.250" → sends 3.25 → accepted by both;
    - "3.255" → rejected by both;
    - "1e1" → sends 10 → accepted by both;
    - "3,5" and empty → NaN → "Enter a percentage above 0." (the server would never see them).
- **Alternatives rejected**: validating the raw text (it would refuse "3.250", which the server accepts once sent as a
  number); Web's float check `Math.round(x*100)` (equivalent for normal input; the string check matches the server
  exactly).

## R2 — Four-state `add_on_deposit` (S1)

- **Decision**: parse the flag into four states. Only `true`/`1` and `false`/`0` are confirmed. A missing key is
  **not reported**; anything else is **unrecognised**. Neither is ever shown or handled as "In order total".
- **Evidence**:
  - The model casts the column to boolean, so a migrated server sends JSON `true`/`false`.
  - Before `2cb5913`, and on `2cb5913` without the migration, the key is absent (the column doesn't exist; `index`
    returns `paginate()->items()` model arrays).
  - Mobile's existing parsers treat a missing column as a default (`parseBookingFee` → 0). That is safe for a money
    display, but wrong for this flag, because "order" is a positive claim that the fee is charged in order totals.
- **Alternatives rejected**: absent → order (the draft spec; contradicts S1); a three-state with absent and malformed
  merged (loses the diagnostic difference between an older server and a broken one).

## R3 — Web Yes/No transitions (S2)

- **Decision**: port `setAddOnDeposit`, `keepChosenItems` and the locks exactly, as a reducer.
- **Evidence**: `src/pages/admin/fee-supports/FeeSupports.tsx` at `1857a4d`:
  - `openCreateModal` L518–536 and `openEditModal` L538–556 both clear the memory (`beforeDepositRef.current = null`).
    Edit takes the flag from `isAddedOnDeposit(fs)`.
  - `keepChosenItems` L564–568: forgets only `entity`.
  - `handleFormChange` L570–576: `entity_type` change → forget entity, clear ids.
  - `setAddOnDeposit` L578–616:
    - Same value → no-op.
    - Yes → remember `{calc, application, charge_type, fee_amount, entity: membership ? {entity_type, entity_ids,
      applies_to_all} : null}`. Then set percentage, additive and fee; membership → package with `[]` and
      `applies_to_all: false`. The amount is untouched.
    - No → no memory: flag only. Otherwise restore the four scalars plus `...entity`, set the flag false, and clear
      the memory.
  - `toggleEntity` L618–626 and `toggleSelectAllEntities` L628–639 forget the entity. The apply-to-all checkbox
    `onChange` does too (L1007–1011).
  - Locks:
    - Calculation `disabled` L919;
    - Charge Type `disabled` L953;
    - Application `disabled` L967;
    - Membership option `disabled` L998.
  - While Yes, the amount input has no 100 cap (L938).
  - Copy:
    - hints L884–885;
    - surcharge warning L907–908;
    - preview "Preview ($100 paid online): … charged to the card" L976–978.
  - `handleSubmit` L641–692: deposit checks L648–660 (the same three messages); non-deposit checks > 0 and ≤ 100 %
    (L661–670), which Mobile doesn't have today (R11).
- **Not a Web rule**: a location change forgets nothing (`handleFormChange('location_id')` doesn't call
  `keepChosenItems`).

## R4 — Mobile item restore (S2, FR-006a)

- **Decision**: restored ids go through the same filtered path as an edit prefill (`pendingIds ∩ loaded ids`), now
  inside the reducer. An item load for a stale entity type is ignored.
- **Evidence**: `create-fee-support.tsx`:
  - `loadEntities` (L211–254) re-runs on `entityType`, `locationId` and `editId`.
  - Without `pendingIdsRef` it resets `selectedIds([])` (L246–248). With it, it keeps the ids still present (L241–245).
  - A restore that only set the state would therefore be wiped by the reload the entity-type change triggers.
  - The reload is async, with no request identity, so a slower earlier load can overwrite a later one (pre-existing).
    The `itemsLoaded({entityType})` guard closes that for the entity-type case.
- **Invalid combinations excluded**:
  - membership while Yes (lock);
  - locked values while No (the restore puts back the user's own earlier values; non-deposit rules then apply);
  - ids from another type or a location that lacks them (filter);
  - an empty selection without apply-to-all (blocked by the existing "Select entities" check, not saved).

## R5 — Create support evidence (S3)

- **Decision** (revised by D1): Yes on create needs a `GET /api/fee-supports?per_page=5` reply in which every record
  carries a confirmed flag. At least two distinct records and none with the key → unsupported. Anything else (none,
  one record without the key, a mix, an unrecognised value, a failure) → unknown. The same server-wide evidence rule
  (`depositColumnEvidence`) serves the edit classification (R13) and the list (data-model §3b).
- **Evidence**:
  - `index` (L26–114) is open to every staff role, company-scoped, and accepts `per_page` (min with 500).
  - Rows are the full model (`with(['company','location'])`), so the column, when present, is in every row.
- **Why not rely on the 422s**:
  - `2cb5913` without the migration refuses `true` (R1): safe.
  - Backends before `2cb5913` ignore an unknown key. If such a server accepted the create, the locked values
    (percentage, additive, ≤ 10 %) would be stored as an **active order fee**, charged on every sale.
  - Mobile creates happen to be refused there today, for the missing `company_id` (`94a2273`: `'company_id' =>
    'required…'`; KL-PRICE-003). The developer asked not to rely on that accident.
- **Alternatives rejected**:
  - A capability endpoint: none exists; inventing one is forbidden.
  - `GET /api/fee-supports/for-entity` `payment_fees_apply` (L383–418): it needs a real `entity_id` and
    `base_price`, mixes pricing into a configuration screen, and proves only that `2cb5913` code is deployed, not that
    the migration ran.
  - `GET /api/fee-supports/location/{id}`: excludes deposit fees and only lists active ones; no better evidence.
  - Offer Yes and verify afterwards: by then the wrong fee exists.
- **Limitation**: a company with no fee supports can't pick Yes until any fee exists (KL-PRICE-015). Expected to be
  rare. After the migration, converted venue rates create rows, and any order fee created from Mobile on a migrated
  server returns a confirmed `false`.
- **Scoping (F3)**: the index is company-scoped by the requesting user (L33–36), so a result describes the company of
  the session that asked. The result is held by the form with its session owner (R8), is never cached between forms,
  and is discarded with the form on any session change. A stale result can't enable Yes for another employee or
  company.

## R6 — Save confirmation (FR-011)

- **Decision**: compare the reply's `data.add_on_deposit` with what should now be stored. Report anything other than
  a match as "Saved, but not confirmed", without an automatic fix.
- **Evidence**:
  - `store` returns `201 {success, message, data: $feeSupport}` (L186–190).
  - `update` returns `{success, message, data}` after `refresh()` (L255–283).
  - On a migrated server the key is always present.
- **Exception**: create of an order fee where the reply's flag is not reported, when the create form's support result
  was `unsupported` or `unknown`. That server has no deposit column, so the stored fee is necessarily an order fee.
  Plain success, while the list keeps showing "Not reported". When the support result was `supported`, a missing key
  contradicts R1 (store always sets it), so it is `not_confirmed`.
- **Wording (F3)**: an unconfirmed result says the fee **was created/saved** and must not be created again — distinct
  from a failure. A transport failure or timeout is an **unknown outcome** (the request may have been applied); a
  create then disables Save and points to the list (FR-011a). 4xx replies are definite failures.
- **Alternatives rejected**:
  - Auto-deactivate or delete on mismatch: a second mutation on top of an unexplained state.
  - A re-fetch to confirm: same evidence, one more request.

## R7 — Authorization (Q3-A, Q4-A)

- **Decision**: `canManageFees(role) = role === "company_admin"`. It is applied at render time
  (`useCurrentUserRole`) and at action time (`getCurrentUser()`). The direct route shows a blocked screen.
- **Evidence**:
  - Backend `denyFeeChanges` (L465–477) allows `EnsureStaff::effectiveRole` ∈ {company_admin, admin}; otherwise 403
    "Only company admins can add or change fees.".
  - It guards `store` (L129), `update` (L207), `destroy` (L286), `toggleStatus` (L325) and `bulkDelete` (L420).
  - Isolation: `update` company-scoped find → 404 "That fee could not be found."; `ownsFee` → 404; `assertOwnLocation`
    → 422 "That location is not part of your company.".
  - Web L58: `isCompanyAdmin = currentUser?.role === 'company_admin'`.
  - Mobile `UserRole` (`services/auth.ts` L20) has no `admin`.
  - Project memory: declarative redirects re-fire every render, hence the blocked screen.

## R8 — Session ownership (S4, revised by F2)

- **Decision**: every mutation, dialog, record load and support probe is owned by the **authenticated session** that
  started it: `{sessionEpoch, lockEpoch, token, userId, companyId}`. It is current only while both epochs and the token
  are unchanged and the terminal is unlocked. Two read-only counters are added: the session epoch (`setSession`,
  `clearSession`) and the lock epoch (lock).
- **Superseded draft**: the first plan keyed replies on the employee, so that a same-employee re-unlock would still
  show their outcome. F2 rejects that: an ended session must not affect the interface even for the same employee. The
  duplicate-create risk that motivated the draft is handled instead by the unknown-outcome state (FR-011a) and the
  list refresh (FR-028).
- **Lifecycle evidence**:
  - `TerminalLockHost.tsx`:
    - `lock` (L95–107) revokes the token server-side (`lockStaffTerminal`) but leaves it in memory, then
      `setTerminalLocked(true)`;
    - `submit` (L130–163): a PIN unlock mints a new token, stores `role: effective_role`, then unlocks. A different
      user → `router.dismissAll()` + `replace('/switch-account')`; the same user → the tree stays mounted;
    - `signInInstead` (L167–172) → `clearSession()`.
  - `switchAccount.ts` L76–92: `commitPendingSwitch` → `setSession(staged.token, …)` with the **saved** token of the
    target account (validated in L42–47). Switching away and back reuses the same token.
  - `setSession` callers: `LoginForm.tsx` L102, `TerminalLockHost.tsx` L143, `switchAccount.ts` L86. `clearSession`
    callers: `accounts.tsx` L142, `TerminalLockHost.tsx` L169, `session.ts` L154/L156/L259 (restore and
    invalidation), `auth.ts` L256 (sign-out).
  - `terminalStore.ts` L117–126: `setTerminalLocked` notifies only on a real change; the subscriber set is private;
    `useTerminalLocked()` is exported.
  - `api.ts`:
    - L212–220: new authenticated requests never settle while invalidated or locked;
    - L321–327: a 401 for a token the app has left is dropped;
    - 2xx, 403 and 422 for an earlier token are **not** dropped.
  - `session.ts`:
    - `setSession` notifies;
    - `updateSessionUser` does not notify, but only `validateStoredSession` and `switchStaffLocation` call it, both
      with `withStaffLocation(user, …)`, which spreads the user (role kept);
    - `useCurrentUserRole` = `useSyncExternalStore(subscribeAuth, getRoleSnapshot)`.
  - `isTerminalLocked()` is in `lib/staffTerminal/terminalStore.ts` L113.
  - `fee-support.tsx`: `handleDelete` (L575–613) reads `getToken()` inside the Alert's `onPress`, so a leftover dialog
    would send with the **new** employee's token.
  - `handleToggle` (L540–562) and `submit` (L277–326) alert and navigate unconditionally on reply.
  - The fee list cache key includes the user id (`useFeeSupports.ts` L15–16).
- **Why epochs, not the token alone** (the existing `isStaleSessionReply` pattern):
  - while locked, the token is unchanged, so a reply arriving during the lock would look current;
  - switching away and back to a saved account restores the same token, so a reply from the first stint would look
    current.
  The counters make each of those a new ownership period. `isTerminalLocked()` covers "locked right now".
- **Why not component-local tracking**: replies can arrive after the form or list unmounts (alerts are global), and
  confirmations live in native dialogs outside the React tree.
- **Reused patterns**: the `subscribeAuth` notification (for `useSessionEpoch`), `useTerminalLocked`, `mountedRef`,
  the user-keyed fee cache, `useFeeSupports().refetch`. `isStaleSessionReply` stays unchanged for its existing users.

## R9 — Venue booking fee removal (S5)

- **Decision**: remove the Edit Location field and everything that only served it. Keep every payment-side display.
- **Evidence (Mobile)**:
  - `attendants.tsx`: imports L42–48; state L540–546; `openEditLocation` L1257–1288; `saveEditLocation` L1290–1357
    (`canSetFee`, `feeChange`, spread into the PUT body L1329, `setFeeLoaded` L1331); UI L2611–2640+.
  - `locationsService.ts`: `booking_fee_percent?` L135; `fetchBookingFeePercent` L155–174.
  - `bookingFee.ts`: L41–93.
  - Production users of the location-setting helpers: only `attendants.tsx`. `bookingFeePercentLabel` has **no**
    production user (only `bookingFee.test.ts` L49–54). On Web it serves only named payment fee lines and public
    checkouts (`BookingFeeRow.tsx`, `utils/bookingFee.ts` L156–162), excluded by Q6-A.
  - `appliedFeeIdentity.ts` L65 has an unrelated `bookingFeePayload` (booking `applied_fees` rows): kept.
- **Evidence (servers)**: `GET /api/booking-fee` was removed in `2cb5913`, and `PUT /api/locations/{id}` no longer
  validates `booking_fee_percent`. Before `2cb5913` both existed. Removing the field simply stops Mobile from setting the
  venue rate on an older server, as Web did.
- **Preserved**: `parseBookingFee`, `withBookingFee` and `bookingFeeLine`, plus every reader of `payments.booking_fee`:
  - `paymentsService.ts` L58–61, L312;
  - `payments.tsx`, `PaymentsTable.tsx`;
  - `order-details.tsx` L999–1001;
  - `refundOutcome.ts`;
  - accounting cards.
  Historical data is never written.

## R10 — Migration conversion (S6)

- **Decision**: no Mobile change. Record the limitations and the deployment checks.
- **Evidence**: see the spec "Migration review": migration source, old `BookingFee::percentFor(Location)` at
  `94a2273`, new `BookingFee::ratesFor`/`linesForPayable` L32–61 and `FeeSupport::paymentFeesFor` at `2cb5913`.
- **Findings**:
  - Three `applies_to_all` deposit fees per converted location (package, attraction, event), scoped to that location
    and its company.
  - Idempotent per location + entity type.
  - A booking with no `package_id` gets no fee.
  - Same name + percent fees count once per line.
  - A pre-existing order fee with the same purpose would stack with the converted deposit fee.
  - `down()` deletes every deposit fee, drops `booking_fee_lines` and doesn't restore rates. It is **destructive**: the
    only trace is a `Log::warning`, and recovery needs a pre-migration backup (F4, RP-3).
  - The "converted" log entry is the deployment evidence (RP-4 to RP-7).

## R13 — Edit with an unconfirmed deposit configuration (F1, revised by D1)

- **Decision**: classify an edit as confirmed, legacy or unknown. Legacy: the record lacks the key **and** the
  same-session probe shows at least one other record, none carrying the key (two distinct records without it) → full
  edit, flag never sent. Unknown (malformed; key missing on the record only; no corroborating record; probe failed or
  malformed) → **read-only** (D1): no field can change and nothing is sent; in the list the fee has no toggle or
  Delete. The developer chose the "two records" threshold on 2026-12-05.
- **Superseded draft**: a restricted edit sending only `{fee_name, is_active}` (valid server-side, see below) was
  replaced by D1's fully read-only behaviour, because renaming or switching off a fee of unknown kind still changes
  what customers are charged or see.
- **Evidence**:
  - **Legacy is safe.** With no column, `FeeSupport::hasDepositColumn()` is false. `assertDepositFeeRules` reads
    `$feeSupport->add_on_deposit` as null → false → returns early (L516), and `getFeesForEntity` applies no deposit
    filter. Before `2cb5913` no deposit concept exists at all. Every fee is an order fee, so any edit is compatible.
  - **Absence is server-wide.** `index` and `show` both return the model (`paginate()->items()`, `data: $feeSupport`).
    With the column present, every row carries the key, so a record missing it while another record has it is an
    incomplete or malformed reply, not legacy.
  - **A partial update is valid.** `update` validates every field with `sometimes` (L227–240). It merges the stored
    values for the deposit check (L246–253) and updates only the validated keys (L255). A body of `{fee_name,
    is_active}` keeps every deposit-relevant field as stored.
- **Alternatives rejected**:
  - Name/Active restricted edit: superseded by D1 (above).
  - One record without the key as proof of legacy: rejected by D1; one reply could be incomplete.
  - Never establish legacy on Mobile: offered to the developer, who chose the two-record rule.
  - Allow every field and rely on 422s: a server with a different defect could store a converted fee.
  - Treat unknown as "order": forbidden by S1/F1.

## R11 — Preservation (S7)

- **Decision**: no change to any money request. If implementation finds that one is needed, stop and report.
- **Evidence**:
  - **Card charge**: `paymentsService.chargePayment` L674–689 sends the bearer and no `booking_fee`. Backend
    `processCharge` computes deposit fees only when `! $staffPayer` (`AddOnRuleService::isStaff` = authenticated
    `User`). A non-zero staff `booking_fee` → 422 `BOOKING_FEE_CHANGED` (`BookingFeeChargeTest`).
  - **Ticket-order quote**: `ticketOrdersService.quoteTicketOrder` L374–390 sends the bearer and no
    `respect_blocked_periods`.
  - **Order pricing**: `pricingService.fetchFeeBreakdown`/`mapFeeBreakdown` read `fees`/`total`.
    `FeeSupport::getFeesForEntity` excludes deposit fees, so `applied_fees`, `fee_support_id` (BR-FEE-004) and
    `charge_type` tax classification are unaffected.
  - **Multi-room** (`room_ids`), refunds and voids (`BookingFee::refundShareCents` unchanged) and payment recording
    don't touch fee supports.
- **Pre-existing gap (not in scope)**: Mobile has no client rule for order-fee amounts, where Web requires > 0 and
  ≤ 100 % for a percentage (Web L661–670). The Backend enforces `min:0` only. Logged as KL-PRICE-018, follow-up
  candidate.

## R12 — Release (Q7-A)

- **Decision**: JS-only change, OTA-eligible to `1.2.5`, released only after the developer confirms the Backend
  deployment and migration.
- **Evidence**: `app.json`/`app.config` `runtimeVersion.policy: appVersion`, version `1.2.5`. No dependency, native
  module, permission or config change is planned.

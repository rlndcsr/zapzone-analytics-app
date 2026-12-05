---
description: "Task list for Feature 007 — Deposit Fees on Fee Supports and Fee Support Authorization"
---

# Tasks: Deposit Fees on Fee Supports and Fee Support Authorization

**Input**: Design documents from `specs/007-deposit-fees-fee-authorization/`:
[spec.md](spec.md) (approved; Q1–Q7 = A; S1–S8; F1–F4), [plan.md](plan.md), [research.md](research.md),
[data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: requested. Spec SC-002 and the Verification Plan require unit tests for every pure module. Test tasks come
first in Phase 2 and must fail before their implementation task.

**Organization**: grouped by user story (spec priorities: US1 P1, US2 P1, US5 P1 regression, US3 P2, US4 P2).

**Ground rules for every task**:
- Web Admin and Backend are read-only.
- No branch, stage, commit, push, fetch, build or OTA; the developer commits.
- No production data, migration, rollback or real transaction.
- Static NativeWind classes only (no conditional `shadow-`/`dark:` toggles on persistent elements).
- If a task finds that any FR-022 money path needs a change, stop and report before continuing (FR-023).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: US1–US5 from spec.md
- Traceability tags in brackets name requirements (FR/SC), safeguards (S), plan corrections (F1–F4), reducer
  transitions (T1–T14 of `data-model.md` §4.2; task IDs are always three digits, T001–T053), contracts and scenarios
  (D/I/RP/G). Reducer test fixtures are FF1–FF17.

---

## Phase 1: Setup (pre-flight)

**Purpose**: safe tooling and evidence baselines before any edit.

- [x] T001 Pre-flight check (no Git changes):
  - confirm `tailwind.config.js`, `babel.config.js`, `metro.config.js` and `eslint.config.js` at the repo root contain
    no injected loader (e.g. `global.o=`), and that `.git/config` is normal — stop and report if not;
  - record baselines per quickstart §0 (`npm test`, `npm run lint`, `npx tsc --noEmit`) in
    `specs/007-deposit-fees-fee-authorization/tasks.md` Notes.
  [Constitution, quickstart §0]
- [x] T002 Re-confirm parity evidence, read-only:
  - `git -C ../zappoint diff --stat 1857a4d HEAD -- src/pages/admin/fee-supports src/utils/bookingFee.ts
    src/types/FeeSupport.types.ts` is empty;
  - `../zapzone-backend` HEAD still contains `FeeSupportController` L465–568 as cited in research R1/R7/R13;
  - stop and report any drift before Phase 2; record the result in Notes.
  [Constitution I]

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: the pure decision modules, the session epochs and the service contract that every story uses.

**⚠️ CRITICAL**: no story work starts before this phase passes T019.

### Tests first (must fail before T009–T016)

- [x] T003 [P] Write `src/lib/pricing/depositFee.test.ts` covering:
  - `parseDepositFlag` and labels for `data-model.md` FeeSupport.add_on_deposit / DepositFlag (§2);
  - `validateDepositPercent` for FeeFormState.amountText (§4.4: order, messages, canonical-string check; every
    quickstart §1.1 fixture);
  - `depositColumnEvidence` (§3, D1: one record is never proof);
  - `depositSupportFromRows` for DepositSupport (§3);
  - `classifyEditDeposit` for EditKind (§3a);
  - `isDepositResolved` for list rows (§3b);
  - `depositPayload` for FeeSupportInput.add_on_deposit (§5, every row);
  - `confirmDepositSave` rows C1–C13 (§6), never returning a failure for a 2xx.
  [FR-001, FR-002, FR-007, FR-008, FR-011, FR-012, FR-012a, FR-012b, S1, S3, S8, F1, F3, D1]
- [x] T004 [P] Write `src/lib/pricing/depositFeeForm.test.ts` covering quickstart §1.2 FF1–FF17 for every FeeFormState
  field in `data-model.md` §4.1 (calcType, amountText, applicationType, chargeType, entityType, selectedIds,
  appliesToAll, deposit, memory, pendingIds): transitions T1–T14 of §4.2, and invariants I-1 to I-4 asserted after
  every step. [FR-004, FR-005, FR-006, FR-006a, S2]
- [x] T005 [P] Write `src/lib/pricing/feePermissions.test.ts` covering the role table of quickstart §1.3 and
  `data-model.md` §7, and the read-only message equal to the Backend's 403 text. [FR-014, Q3-A]
- [x] T006 [P] Write `src/lib/sessionEpochs.test.ts` (quickstart §1.4a): counters advance by exactly 1 and are
  independent; `noteTerminalLockChange` advances only on false→true; lifecycle replays L1–L7 (stale ownership ends;
  profile update / activity / re-sync keep it). Write `src/lib/sessionEpochWiring.test.ts` (quickstart §1.4b), the
  source-level guard of the two shared stores. [FR-024, FR-025, F2, D3]
- [x] T007 [P] Write `src/lib/pricing/feeMutationOwner.test.ts` covering O1–O9 (quickstart §1.4) for
  `data-model.md` §8 SessionOwner.sessionEpoch, SessionOwner.lockEpoch, SessionOwner.token, SessionOwner.userId,
  SessionOwner.companyId, and SessionView.locked; plus "a null owner is never current".
  [FR-024, FR-025, FR-026, F2]
- [x] T008 Run `npm test` and confirm T003–T007 fail for the missing modules only; the existing suite stays green.
  [G1]

### Implementation

- [x] T009 [P] Create `src/lib/pricing/depositFee.ts`, part 1:
  - `DepositFlag`, `parseDepositFlag(record)` and `DEPOSIT_FLAG_LABEL` per `data-model.md` §2 (the sort rank
    first listed here was removed by R4: no consumer)
    (FeeSupport.add_on_deposit);
  - `DEPOSIT_FEE_MAX_PERCENT = 10` and `validateDepositPercent(text)` per §4.4 (FeeFormState.amountText);
  - `depositColumnEvidence(records)`, `DepositSupport` and `depositSupportFromRows(rows | null)` per §3;
  - `EditKind` and `classifyEditDeposit(record, probeRows | null)` per §3a;
  - `isDepositResolved(flag, evidence)` per §3b.
  [FR-001, FR-007, FR-012, FR-012a, FR-012b, S1, S3, S8, F1, D1, research R1/R2/R5/R13]
- [x] T010 Extend `src/lib/pricing/depositFee.ts`, part 2 (same file, after T009):
  - `depositPayload({mode, editKind, loaded, chosen})` per `data-model.md` §5 (FeeSupportInput.add_on_deposit);
  - `confirmDepositSave({mode, editKind, support, sent, loaded, reported})` per §6 rows C1–C13.
  [FR-008, FR-011, Q2-A, F1, F3, research R6]
- [x] T011 [P] Create `src/lib/pricing/depositFeeForm.ts`: the reducer and initial states for `data-model.md` §4.1
  FeeFormState (all ten fields), implementing transitions T1–T14 of §4.2 exactly (Web `FeeSupports.tsx` L518–639,
  L1007), including locks T9/T10, forget rule T7 and the stale-list guard T12.
  [FR-004, FR-005, FR-006, FR-006a, S2, research R3/R4]
- [x] T012 [P] Create `src/lib/pricing/feePermissions.ts`: `canManageFees(role) = role === "company_admin"` and
  `FEE_ADMIN_ONLY_MESSAGE = "Only company admins can add or change fees."`. [FR-014, Q3-A]
- [x] T013 [P] Create `src/lib/sessionEpochs.ts`: `advanceSessionEpoch`, `getSessionEpoch`, `advanceLockEpoch`,
  `getLockEpoch`, `noteTerminalLockChange(prev, next)` (pure, no imports). [FR-024, F2, D3]
- [x] T014 Create `src/lib/pricing/feeMutationOwner.ts` (pure, no store imports): `SessionOwner`, `SessionView`,
  `isOwnerCurrent`, `canConfirm`, per `data-model.md` §8 (SessionOwner.sessionEpoch, SessionOwner.lockEpoch,
  SessionOwner.token, SessionOwner.userId, SessionOwner.companyId, SessionView.locked). [FR-024, FR-025, FR-026, F2]
- [x] T015 Wire the epochs into the stores (additive only; depends on T013; **D3: co-developer approval confirmed by
  the developer 2026-12-05**):
  - `src/lib/session.ts`: call `advanceSessionEpoch()` at the top of `setSession` and `clearSession`; export
    `useSessionEpoch()` via the existing `subscribeAuth`;
  - `src/lib/staffTerminal/terminalStore.ts`: call `noteTerminalLockChange(locked, next)` in `setTerminalLocked`
    after its two guards, just before `locked = next`;
  - no existing line of either file changes or is removed.
  [FR-024, FR-025, F2, D3, plan design 9]
- [x] T016 Create `src/lib/pricing/feeSessionReader.ts`: `captureOwner()` (null when signed out) and
  `readSessionView()` from `getToken`, `getCurrentUser` (id, company_id), `isTerminalLocked`, `getSessionEpoch` and
  `getLockEpoch`. Depends on T014 and T015. [FR-024, F2, F3]
- [x] T017 Update `src/services/feeSupportService.ts` per contracts/fee-supports-api.md:
  - `RawFeeSupport.add_on_deposit?: unknown`;
  - `FeeSupportRow.depositFlag` and `FeeSupportDetail.depositFlag` via `parseDepositFlag` (`data-model.md`
    FeeSupport.add_on_deposit);
  - `FeeSupportInput.add_on_deposit?: boolean`;
  - `createFeeSupport` / `updateFeeSupport` return `{ reported: DepositFlag }` from `res.data`;
  - `fetchDepositProbeRows(token, signal)` = `GET /api/fee-supports?per_page=5` returning the raw rows array, or
    `null` on failure or a malformed reply.
  Existing callers keep compiling; no other request changes.
  [FR-001, FR-008, FR-011, FR-012, FR-012a, contracts]
- [x] T018 After T017, source-search `src/` and confirm that `add_on_deposit` is read or written only in
  `src/services/feeSupportService.ts` and `src/lib/pricing/depositFee*`. Screens and the CSV use
  `FeeSupportRow.depositFlag` / `FeeSupportDetail.depositFlag` only. [FR-001, FR-002, S1]
- [x] T019 Run `npm test`, `npm run lint` and `npx tsc --noEmit`: T003–T007 pass; baselines otherwise unchanged.
  [G1, G2]

**Checkpoint**: decision modules, epochs and service contract are ready.

---

## Phase 3: User Story 1 — Company admin configures a fee added on the deposit (Priority: P1) 🎯 MVP

**Goal**: "Add on deposit?" in create/edit with Web's exact transitions, validation, payloads, support evidence, edit
classification and save confirmation.

**Independent Test**: T003/T004 fixtures pass; device D4–D11, D17–D19 (quickstart §3).

- [x] T020 [US1] In `src/app/pricing/create-fee-support.tsx`, replace the fee-settings and Apply To `useState`s with
  the `depositFeeForm` reducer:
  - `loadEntities` dispatches `itemsLoaded({entityType, ids})`;
  - the edit prefill dispatches `loaded(detail)`;
  - remove `pendingIdsRef`;
  - `feeName`, `locationId` and `active` stay as state.
  [FR-005, FR-006, FR-006a, T1–T14, `data-model.md` §4.1 FeeFormState.selectedIds / FeeFormState.pendingIds]
- [x] T021 [US1] In `src/app/pricing/create-fee-support.tsx`, add edit load states `loading` / `failed` (message +
  Retry, no fields, no Save) / `ready`, set only on success. This replaces `.finally(() => setReady(true))`. Ignore a
  reply for another `id`. [FR-010, KL-PRICE-013]
- [x] T022 [US1] In `src/app/pricing/create-fee-support.tsx`, classify the edit with `classifyEditDeposit` (probe via
  `fetchDepositProbeRows` only when the record flag is not reported) and render the mode:
  - `confirmed` → full form + control;
  - `legacy` → full form, no control, legacy notice;
  - `unknown` → fully read-only (D1): every field including name and Active read-only, no Save, the FR-012b notice,
    "Check again" (reload record + probe).
  [FR-012, FR-012b, F1, D1, `data-model.md` §3a EditKind]
- [x] T023 [US1] In `src/app/pricing/create-fee-support.tsx`, run the create support probe on mount (company admins
  only) and drive the "Add on deposit?" availability:
  - `checking` / `supported` / `unsupported` / `unknown`, with the §3 reasons and "Check again";
  - the result is held only in this form with its owner.
  [FR-012a, S3, F3, `data-model.md` §3 DepositSupport]
- [x] T024 [US1] In `src/app/pricing/create-fee-support.tsx`, render the "Add on deposit?" No/Yes control:
  - Web's two hints and the surcharge warning while Yes;
  - Calculation, Application and Charge Type rendered disabled while Yes;
  - the Membership Plans chip disabled while Yes;
  - preview "Preview ($100 paid online): … charged to the card" while Yes.
  [FR-003, FR-004, research R3 copy]
- [x] T025 [US1] In `src/app/pricing/create-fee-support.tsx` `submit`:
  - while Yes, block on `validateDepositPercent` with its message;
  - build the body from `depositPayload` + `feeChargeTypePayload` (unchanged) for confirmed/legacy; refuse to send for
    unknown (defensive; no Save is rendered);
  - keep the `saving` single-flight guard;
  - failure titles "Couldn't create fee" / "Couldn't save changes", message `firstFieldError(err)` ?? `err.message`,
    input kept.
  [FR-007, FR-008, FR-009, FR-012b, FR-023, `data-model.md` FeeSupportInput.add_on_deposit]
- [x] T026 [US1] In `src/app/pricing/create-fee-support.tsx`, handle outcomes:
  - 2xx → `confirmDepositSave`: plain success, or the "Fee created / Changes saved — deposit setting not confirmed"
    alert (don't create again; review in list), then `markFeeSupportsStale()` + `router.back()`;
  - `ApiError` status 0, or any 5xx (`isUnknownSaveOutcome`) → `phase = outcome_unknown` (create: Save disabled, "may already exist", "Go to Fee
    Supports"; edit: warning, stays editable);
  - no automatic retry or corrective mutation.
  [FR-011, FR-011a, F3, `data-model.md` §6 C1–C13]

**Checkpoint**: US1 complete for a company admin with no session changes.

---

## Phase 4: User Story 2 — Only company admins change fees; session-bound actions (Priority: P1)

**Goal**: read-only Fee Supports for every other role, a blocked route, and session ownership of every dialog, reply
and form.

**Independent Test**: T005/T007 fixtures pass; device D1–D3, D12–D14, D17, D19, D20.

- [x] T027 [US2] In `src/app/pricing/create-fee-support.tsx`, render the blocked screen ("Only company admins can add
  or change fees." + Back) when `!canManageFees(useCurrentUserRole())`. Gate every effect (record load, probe,
  entity load) on the capability. No self-navigation. [FR-016, Q4-A]
- [x] T028 [US2] In `src/app/pricing/create-fee-support.tsx`, bind the form to its session:
  - `captureOwner()` on mount;
  - an effect on `useSessionEpoch()` and `useTerminalLocked()` sets `phase = session_ended` (with the unknown-outcome
    text when `saving`) and discards the reducer, record, support result and input;
  - every load, probe and save reply checks `isOwnerCurrent(owner, readSessionView())` and `mountedRef` before any
    state change, alert or navigation;
  - the submit handler re-checks `canManageFees(getCurrentUser()?.role)` before sending.
  [FR-017, FR-024, FR-025, FR-026, FR-027, F2, F3, `data-model.md` §8.3]
- [x] T029 [US2] In `src/app/pricing/fee-support.tsx`, derive `canManage` from `useCurrentUserRole()`:
  - hide the header New, the empty-state create action and card Edit/Delete;
  - `StatusBadge` non-pressable when `!canManage`;
  - show the read-only note;
  - compute `listEvidence = depositColumnEvidence(rows)` and, per row, `isDepositResolved`; an unresolved row gets a
    non-pressable status, no Delete and a short "changes paused" note; Edit stays;
  - list, filters, detail sheet and CSV stay available to every role.
  [FR-012b, FR-015, FR-019, D1, `data-model.md` §3b, §7]
- [x] T030 [P] [US2] In `src/components/ui/FeeSupportTable.tsx`, add a `canManage` prop that hides the status toggle
  and Edit/Delete when false, and an `isResolved(row)` prop that hides the toggle and Delete for unresolved rows.
  [FR-015, FR-012b, D1]
- [x] T031 [P] [US2] In `src/components/ui/FeeSupportDetailSheet.tsx`, add a `canManage` prop that hides Edit/Delete
  when false, and a `resolved` prop that hides Delete (and any status action) when false. [FR-015, FR-012b, D1]
- [x] T032 [P] [US2] In `src/app/pricing/pricing-hub.tsx`, filter the "Create Fee Support" quick link with
  `canManageFees(useCurrentUserRole())`. [FR-015]
- [x] T033 [US2] In `src/app/pricing/fee-support.tsx`, harden the handlers:
  - `handleToggle` and the delete confirm re-check `canManageFees(getCurrentUser()?.role)` and that the row is
    resolved in the current rows (D1);
  - capture the owner at start and when the delete Alert opens; its onPress sends only if `canConfirm`;
  - on reply, if the owner isn't current, only `markFeeSupportsStale()` (no `applyStatus`, revert, `remove` or
    alert);
  - a current 403 shows the server message and reverts the optimistic toggle;
  - titles "Couldn't update status" / "Couldn't delete fee".
  [FR-017, FR-018, FR-025, FR-026, F2]
- [x] T034 [US2] In `src/app/pricing/fee-support.tsx`, call `refetch()` from `useFeeSupports` when
  `useSessionEpoch()` changes or `useTerminalLocked()` turns false, replacing optimistic rows with server data. No
  replay of any mutation. [FR-028, F2]

**Checkpoint**: US1 + US2 complete; every mutation entry point is role- and session-guarded.

---

## Phase 5: User Story 5 — Staff checkouts and records stay exactly as they are (Priority: P1, regression)

**Goal**: prove that no money path changed.

**Order**: numbered by priority, not execution order. Run T035–T036 after Phases 6 and 7 are code complete.

**Independent Test**: regression suites green; source searches clean; D16; I4–I5.

- [x] T035 [US5] Confirm with `git diff --stat` and source searches that none of these changed:
  - `src/services/paymentsService.ts`, `src/services/ticketOrdersService.ts`, `src/services/pricingService.ts`;
  - `src/lib/pricing/appliedFeeIdentity.ts`, `src/lib/pricing/feeChargeType.ts`;
  - `src/lib/bookings/*`;
  - refund, void, receipt and accounting modules.
  Also confirm that no `booking_fee`, `respect_blocked_periods` or deposit-fee amount appears in any request body.
  Stop and report if any change is needed.
  [FR-013, FR-022, FR-023, S7, SC-004]
- [x] T036 [P] [US5] Run the regression suites in quickstart §1.5 (`appliedFeeIdentity`, `feeChargeType`,
  `bookingFee` display cases, `refundOutcome`, `refundFlow`, `restoreFlow`, `accountingCards`, `spaceSelection`,
  `bookingOutcome`, `bookingAttemptGuard`, `customBooking`, checkout-key tests, `staleSessionReply`) and confirm they
  are unchanged and green. [FR-022, SC-004, G1]

---

## Phase 6: User Story 3 — Staff can tell deposit fees from order fees (Priority: P2)

**Goal**: the four-state indicator everywhere a fee is shown or exported.

**Independent Test**: T003 parse/label fixtures; device D1–D2, D8, D10.

- [x] T037 [US3] In `src/app/pricing/fee-support.tsx`:
  - add the deposit indicator to the card (deposit chip; neutral gray for "Not reported" / "Unrecognised");
  - add `addOnDeposit` to `COLUMN_META` / `DEFAULT_COLS` (no sorting: the list has none; R4);
  - add the CSV column "Add On Deposit" with the four labels.
  [FR-002, S1, `data-model.md` §2 DepositFlag / FeeSupport.add_on_deposit]
- [x] T038 [P] [US3] In `src/components/ui/FeeSupportTable.tsx`, render the "Add On Deposit" column cell from
  `row.depositFlag` with the four labels and styles. [FR-002]
- [x] T039 [P] [US3] In `src/components/ui/FeeSupportDetailSheet.tsx`, show an "Add on deposit" row from
  `FeeSupportDetail.depositFlag` with the four labels. [FR-002, FR-001]

---

## Phase 7: User Story 4 — The venue booking fee setting is gone (Priority: P2)

**Goal**: remove the obsolete configuration and keep every historical payment display.

**Independent Test**: source searches (SC-003); D15; `bookingFee` display tests green.

- [x] T040 [P] [US4] In `src/app/user-managements/attendants.tsx`, remove the Edit Location booking fee:
  - imports L42–48 (fee parts), state L540–546, the `fetchBookingFeePercent` call in `openEditLocation`;
  - `canSetFee` / `feeChange` / `setFeeLoaded` in `saveEditLocation`, and the dependency list entries;
  - the field UI L2611–2640+.
  The location PUT body is otherwise byte-identical.
  [FR-020, Q5-A, contracts/venue-booking-fee-removal.md]
- [x] T041 [P] [US4] In `src/services/locationsService.ts`, remove `booking_fee_percent?` from the location input type
  and delete `fetchBookingFeePercent`. [FR-020]
- [x] T042 [US4] In `src/lib/payments/bookingFee.ts`, delete `BOOKING_FEE_MAX_PERCENT`, `BOOKING_FEE_PERCENT_ERROR`,
  `bookingFeeText`, `sanitizeBookingFeeInput`, `validateBookingFeePercent`, `bookingFeePayload` and
  `bookingFeePercentLabel`. In `src/lib/payments/bookingFee.test.ts`, delete only their cases. Keep `parseBookingFee`,
  `withBookingFee` and `bookingFeeLine` with their tests. Depends on T040. [FR-020, FR-021, S5]
- [x] T043 [US4] Confirm that historical payment reads and displays are untouched: every reader of
  `payments.booking_fee` listed in contracts/venue-booking-fee-removal.md "Kept" is absent from `git diff`; the
  unrelated `bookingFeePayload` in `src/lib/pricing/appliedFeeIdentity.ts` is unchanged. [FR-021, S5]

---

## Phase 8: Polish, documentation and verification gates

- [x] T044 [P] Update `docs/business-rules/packages-and-pricing.md` (plan "Documentation impact"):
  - BR-FEE-001: company derived server-side;
  - new BR-FEE-005: deposit fee rule, four-state display, edit classification, never charged at the desk;
  - new BR-FEE-006: company-admin-only changes, the `admin` discrepancy, session-bound mutations.
  [Constitution IX]
- [x] T045 [P] Update `docs/features/packages-and-pricing.md` §Fee Supports:
  - roles, read-only mode and the blocked route;
  - deposit control and its locks;
  - support evidence, edit kinds and the read-only unresolved fee (D1);
  - save confirmation and unknown outcomes;
  - session ownership;
  - indicator and CSV;
  - Edit Location without a booking fee;
  - Web counterpart `1857a4d`.
  [Constitution IX]
- [x] T046 [P] Update `docs/KNOWN_LIMITATIONS.md` (and the KL table in `docs/features/packages-and-pricing.md`):
  - KL-PRICE-003 resolved for servers ≥ `2cb5913`;
  - KL-PRICE-011 resolved by Backend, pending I3;
  - KL-PRICE-013 resolved for the fee form;
  - new KL-PRICE-014 to KL-PRICE-020 exactly as in plan.md.
  [Constitution IX, F1, F2, F4]
- [x] T047 [P] Mark §2 of `specs/lite/req-1203-booking-fee-accounting-cards-waiver-text.md` as superseded by spec 007.
  [Constitution IX]
- [x] T048 Run gates G1–G3 (quickstart §2, §6):
  - `npm test` 0 failures;
  - lint 0 errors;
  - `tsc` = 2 baseline errors;
  - every source search returns the expected result;
  - `git diff --stat` lists only the plan's files plus docs; `git diff --check` is clean;
  - the diff of `src/lib/session.ts` and `src/lib/staffTerminal/terminalStore.ts` is only the epoch import, the
    calls and `useSessionEpoch`, with 0 deleted lines (`git diff --numstat`, D3).
  Record the results in Notes. [SC-002, SC-003, SC-005, G1–G3]
- [x] T049 Self-review the full diff against `data-model.md` §2–§8 and contracts:
  - financial: no amount computed or sent, unknown never treated as order, no auto-retry;
  - authorization: every entry point gated at render and at action time;
  - session: every reply, dialog and form owner-checked.
  Fix findings or report them. [S1–S8, F1–F3]
- [ ] T050 Hand the Android scenarios D1–D20 (and optional D21–D23) in quickstart §3 to the developer. Record only the
  results the developer reports in `docs/architecture/testing-and-quality.md` §4.1; never tick from assumption.
  [SC-001, G4, developer practice]
- [ ] T051 Integration checks I1–I6 (quickstart §4), only on an authorised non-production server running `2cb5913`
  with the migration, run or authorised by the developer; record results; no production data or real transaction.
  [SC-006, G5, KL-PRICE-011]
- [ ] T052 Release prerequisite checklist RP-1 to RP-10 (plan "Release prerequisites"), confirmed by the developer:
  - Backend revision;
  - migration applied;
  - backup and recovery confirmed;
  - migrated rates, applicability and scope verified;
  - overlapping and deduplicated fees reviewed;
  - Web deployed;
  - G1–G5 passed;
  - OTA authorisation.
  Claude runs no migration, rollback, production change, build or OTA. [Q7-A, F4, G6]
- [x] T053 Update the status lines in `specs/007-deposit-fees-fee-authorization/spec.md` and `plan.md`, and
  `checklists/requirements.md` "Feature meets measurable outcomes", with the gate results; leave commits to the
  developer. [Constitution X]

---

## Dependencies & Execution Order

### Phase dependencies

- Phase 1 → Phase 2 → Phases 3, 4, 6, 7 → Phase 5 (US5 verification) → Phase 8.
- Phase 2 order: T003–T007 (parallel) → T008 → T009/T011/T012/T013 (parallel) → T010 (after T009), T014 (after
  T013's types), T015 (after T013) → T016 (after T014, T015) → T017 (after T009, T010) → T018 → T019.

### User story dependencies

| Story | Depends on | Notes |
|---|---|---|
| US1 (P1) | Phase 2 | T020 → T021 → T022 → T023 → T024 → T025 → T026 (same file, sequential) |
| US2 (P1) | Phase 2; T027–T028 after T026 (same file) | T029 → T033 → T034 sequential (same file); T030, T031, T032 parallel |
| US5 (P1) | Phases 3, 4, 6, 7 code complete | Verification only |
| US3 (P2) | Phase 2; T037 after T034 (same file) | T038 after T030; T039 after T031 (same files) |
| US4 (P2) | Phase 2 checkpoint (T019), per the phase rule; no code dependency on the fee modules | T040, T041 parallel → T042 → T043 |

### Within each story

Tests (Phase 2) fail first. Pure modules come before the service, the service before the screens, and screens before
verification.

---

## Parallel Examples

```text
# Phase 2 tests together:
T003 depositFee.test.ts | T004 depositFeeForm.test.ts | T005 feePermissions.test.ts | T006 sessionEpochs.test.ts | T007 feeMutationOwner.test.ts

# Phase 2 modules together:
T009 depositFee.ts (part 1) | T011 depositFeeForm.ts | T012 feePermissions.ts | T013 sessionEpochs.ts

# US2 components together:
T030 FeeSupportTable.tsx | T031 FeeSupportDetailSheet.tsx | T032 pricing-hub.tsx

# US4 can run alongside US1/US2 (different files):
T040 attendants.tsx | T041 locationsService.ts

# Docs together:
T044 | T045 | T046 | T047
```

---

## Implementation Strategy

1. **MVP**: Phases 1–2, then US1 and US2 together. Do not ship US1 without US2: a deposit control without role and
   session guards is not acceptable on a shared terminal.
2. Add US3 (indicator) and US4 (removal). Both are independent and low-risk.
3. Run US5 verification and the gates G1–G3 (T048), then the self-review (T049).
4. Device (G4), integration (G5) and release (G6) gates are the developer's. The feature ships only after RP-1 to
   RP-10.

---

## Traceability Matrix

| Requirement / item | Tasks |
|---|---|
| FR-001 four-state parse | T003, T009, T017, T039 |
| FR-002 labels, column, CSV | T003, T018, T037, T038, T039 |
| FR-003 control + hints | T024 |
| FR-004 locks, membership, warning, preview | T004, T011, T024 |
| FR-005 / FR-006 / FR-006a transitions and restore | T004, T011, T020 |
| FR-007 validation | T003, T009, T025 |
| FR-008 payload (Q2-A) | T003, T010, T025 |
| FR-009 error copy | T025, T033 |
| FR-010 failed load blocks save | T021 |
| FR-011 save confirmation | T003, T010, T026 |
| FR-011a unknown outcome | T026, T028 |
| FR-012 edit classification | T003, T009, T017 (probe), T022 |
| FR-012a create support evidence | T003, T009, T017, T023 |
| FR-012b read-only unresolved fee (D1) | T003, T009, T022, T025, T029, T030, T031, T033 |
| FR-013 no deposit amount in checkout | T035 |
| FR-014 `canManageFees` | T005, T012, T027, T029 |
| FR-015 hidden entry points | T029, T030, T031, T032 |
| FR-016 blocked route | T027 |
| FR-017 action-time check | T028, T033 |
| FR-018 403 handling | T033 |
| FR-019 read access for all | T029 |
| FR-020 venue fee removal | T040, T041, T042 |
| FR-021 historical display kept | T042, T043 |
| FR-022 / FR-023 preservation | T025 (single-flight, charge_type), T035, T036 |
| FR-024 – FR-027 session ownership | T006, T007, T013, T014, T015, T016, T028, T033 |
| FR-027 form closes on session change | T028 |
| FR-028 refresh after restore | T034 |
| SC-001 | T050 |
| SC-002 | T003–T007, T019, T048 |
| SC-003 | T048 |
| SC-004 | T035, T036 |
| SC-005 | T019, T048 |
| SC-006 | T051 |
| S1 | T003, T009, T022, T037 |
| S2 | T004, T011, T020 |
| S3 | T009, T023 |
| S4 / F2 | T006, T007, T013–T016, T028, T033, T034 |
| S5 | T040–T043 |
| S6 / F4 | T046, T052 |
| S7 | T035, T036 |
| S8 | T003, T009 |
| F1 | T003, T009, T010, T022, T025 |
| F3 | T023, T026, T028 |
| D1 read-only unknown, two-record legacy rule | T003, T009, T022, T029–T031, T033, T046 |
| D2 session ends the form; data-free reload marker | T028, T033, T034 |
| D3 additive counters + regression tests | T006, T013, T015, T048 |
| Transitions T1–T14, invariants I-1 to I-4 | T004, T011, T020 |
| Contract fee-supports-api | T017, T025, T026, T033 |
| Contract venue-booking-fee-removal | T040–T043 |
| Authorization matrix (data-model §7) | T005, T012, T027, T029–T032 |
| Device D1–D23 | T050 |
| Integration I1–I6 | T051 |
| Release RP-1 – RP-10 | T052 |
| Docs (BR/KL) | T044–T047 |

## Notes

- [P] = different files, no dependency on an incomplete task.
- Commit points are the developer's; no task performs a Git write.
- Baselines (T001) and gate results (T048) are recorded here when run.
- **T001 baseline (2026-12-05)**: 2,479 tests passing; `tsc` 2 errors (`src/app/payments/payments.tsx` L387/L388,
  typed routes); lint 0 errors / 46 warnings. Pre-flight: root JS configs and `.git/config` clean (no `global.o=`
  loader). T002: Web fee files unchanged since `1857a4d` (HEAD `67c6cfb`); Backend at `2cb5913`, clean.
- **T048 gates (2026-12-05)**:
  - `npm test`: 2,566 tests, 2,566 pass, 0 fail (baseline 2,479 + 93 new spec 007 tests − 6 removed booking-fee
    setting cases).
  - `tsc --noEmit`: the same 2 baseline errors, nothing new.
  - `npm run lint`: 0 errors, 46 warnings (baseline). Correction (R-pass): one of the 46 is in a file this feature
    touches — `useFeeSupports.ts`, `react-hooks/exhaustive-deps` on the `requestIdRef.current` effect cleanup. It is
    pre-existing: linting HEAD's copy reports the same warning (HEAD L112).
  - `git diff --check`: clean. `git diff --numstat`: `src/lib/session.ts` 11/0, `src/lib/staffTerminal/terminalStore.ts`
    4/0 (D3: additive only).
  - Source searches: `add_on_deposit` only in `feeSupportService.ts`, `depositFee.ts`, `create-fee-support.tsx` and
    tests; `booking_fee_percent`, `/api/booking-fee`, `fetchBookingFeePercent` and `respect_blocked_periods` absent
    from `src/`; `booking_fee` only in the unchanged payment and accounting readers.
  - Diff limited to the plan's files plus docs. `attendants.tsx` is byte-identical to its state before `bd8c7ce`.
- **T049 self-review**: no finding needing a code change at the time. T037's "§2 sort rank" had nowhere to apply;
  resolved by R4 below.
- **Post-implementation corrections R1–R5 (2026-12-05)** — details in `spec.md` "Post-implementation corrections":
  - R1: the detail sheet's reads are bound to the opening session (`feeDetailLoader.ts`); the sheet closes and clears
    on any session or lock change; late replies, failures and names are dropped.
  - R2: legacy evidence counts distinct ids only; any record carrying the key, or a malformed value, rules out
    legacy; list rows and the fee-support cache are owned by the session that fetched them. Documented as a
    compatibility heuristic, not version detection.
  - R3: behavioural lifecycle test on the real `session.ts` / `terminalStore.ts` (`sessionLifecycle.test.ts`, via
    in-process module hooks). Mutation check: dropping the `setSession` counter fails 2 tests, the lock counter 1;
    the `clearSession` counter is defence in depth (the token is already gone), pinned by the wiring test. Shared
    files unchanged in this pass: `session.ts` +11/−0, `terminalStore.ts` +4/−0. Co-developer approval of D3 is
    recorded as the developer's confirmation only (see `spec.md`).
  - R4: unused `DEPOSIT_FLAG_SORT_RANK` and its test removed; spec, data-model, plan and T009/T037 reconciled.
  - R5: `feeReplyOutcome` decides stale / success / unknown / rejected for create, edit, status and delete; unknown
    reloads the list, never retries, never reverts, and tells the user to check the record first.
  - Gates: `npm test` 2,613 tests, 2,613 pass, 0 fail (+47); `tsc` the 2 baseline errors; lint 0 errors / 46
    warnings (unchanged); `git diff --check` clean. Web `67c6cfb` and Backend `2cb5913` clean and untouched.
- T050–T052 are not ticked: no device, integration or release evidence exists yet.

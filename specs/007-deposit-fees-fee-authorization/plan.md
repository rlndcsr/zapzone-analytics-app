# Implementation Plan: Deposit Fees on Fee Supports and Fee Support Authorization

**Branch**: none (spec directory `007-deposit-fees-fee-authorization`; Git stays on `main`) | **Date**: 2026-12-05 |
**Spec**: [spec.md](spec.md) (approved 2026-12-05; Q1–Q7 = A; safeguards S1–S8)

**Input**: Feature specification from `specs/007-deposit-fees-fee-authorization/spec.md`

**Status**: Approved 2026-12-05 with corrections F1–F4 and final decisions D1–D3, all applied below. Tasks:
[tasks.md](tasks.md). Implementation approved 2026-12-05; the developer confirmed the co-developer's approval of the
shared session/lock counters (D3). **Implemented 2026-12-05 (uncommitted)**: G1–G3 passed; G4–G6 pending (developer).

## Summary

Mobile gets Web `1857a4d` parity for the Backend `2cb5913` deposit fee rule. The work covers four things only:

1. **Fee Supports authorization**: company admins only.
2. **Deposit fee configuration**: "Add on deposit?" in create/edit.
3. **Deposit indicators**: list, table, detail sheet, CSV.
4. **Venue booking fee removal**: Edit Location.

Four small pure modules in `src/lib/pricing` (plus `src/lib/sessionEpochs.ts`, below) hold every decision, so each
can be unit-tested:

| Module | Owns |
|---|---|
| `depositFee.ts` | Four-state `add_on_deposit` parse and labels; amount validation in the Backend's order; server-wide evidence (D1); create support; edit classification (confirmed / legacy / unknown, F1, D1); list row resolution (D1); payload decision (Q2-A); save confirmation (F3) |
| `depositFeeForm.ts` | The form's fee-settings and Apply To state as a reducer: Web's Yes/No transitions, memory, forget rules, locks, filtered item restore, stale item-load guard |
| `feePermissions.ts` | `canManageFees(role)` and the read-only message |
| `feeMutationOwner.ts` | The session owner of a mutation, dialog, load or probe, and whether it is still current (F2) |

A fifth pure module, `src/lib/sessionEpochs.ts`, holds two counters (F2): `advanceSessionEpoch` /
`getSessionEpoch` and `advanceLockEpoch` / `getLockEpoch`. Two shared modules each gain one call, with no other
behaviour change:
- `session.ts` calls `advanceSessionEpoch()` in `setSession` and `clearSession`, and exports `useSessionEpoch()`
  (through its existing `subscribeAuth`);
- `terminalStore.ts` calls `noteTerminalLockChange(locked, next)` in `setTerminalLocked` after its guards, which
  advances the lock epoch only when `locked` turns true.

The screens consume these modules:
- `create-fee-support.tsx` (blocked screen, load states, deposit section);
- `fee-support.tsx`, `FeeSupportTable`, `FeeSupportDetailSheet` and `pricing-hub.tsx` (gating, indicator, CSV);
- `attendants.tsx` and `locationsService.ts` (removal).

`feeSupportService.ts` reads and returns `add_on_deposit`, and gains the support probe.

There is no new endpoint, no new dependency, and no change to any checkout, payment, refund or void request.

## Technical Context

- **Language/Version**: TypeScript (Expo SDK 55, React Native, Expo Router). Unchanged.
- **Primary Dependencies**: existing only (NativeWind, `@expo/vector-icons`, `expo-file-system/legacy` for the existing
  CSV export).
- **Storage**: none new. The fee list cache stays as is: module memory keyed by user id and location.
- **Testing**:
  - `node --test` on pure `src/lib` modules (`npm test`), plus `npx tsc --noEmit` and `npm run lint`.
  - Screens and services can't load under `node --test`, so they consume the tested helpers; their wiring is checked
    by `tsc`, review and Android device checks.
- **Target Platform**: Android (shipping) and platform-neutral JS.
- **Project Type**: mobile app (single Expo project, `src/`).
- **Performance Goals**: one extra lightweight request, `GET /api/fee-supports?per_page=5`, when a company admin opens
  the create form, or an edit of a record whose flag is not reported.
- **Constraints**:
  - Web Admin and Backend are read-only.
  - No Git action, build or OTA.
  - Staff checkout payloads must stay byte-for-byte unchanged (FR-022).
  - Static NativeWind classes; no conditional `shadow-`/`dark:` toggling on persistent elements (css-interop note).
- **Scale/Scope**:
  - 6 new pure modules with 8 test files (the D3 wiring guard and the R3 lifecycle test included; R1 added the
    detail loader).
  - About 11 modified source files (2 of them one-call epoch hooks) and 1 modified test file.
  - Documentation.
- **Baselines (2026-12-05, `d550e56`)**:
  - `npm test`: 2479 pass / 0 fail.
  - Lint: 0 errors / 46 warnings.
  - `tsc`: 2 pre-existing errors (stale `.expo/types/router.d.ts`, `payments.tsx` L387–388).

## Constitution Check

*Gate before Phase 0: **PASS**. Re-checked after Phase 1 design: **PASS**.*

1. **Parity (I)**:
   - Backend `2cb5913` and Web `1857a4d` are cited by file and line ([research.md](research.md) R1–R12,
     [contracts/](contracts/)). Web is unchanged for these files through HEAD `67c6cfb` (`git diff --stat 1857a4d HEAD`
     is empty).
   - Deliberate deviations, each recorded:
     - payload shape: send the flag only on change (Q2-A);
     - "Not reported" / "Unrecognised" labels (S1);
     - Yes on create only with evidence (S3);
     - blocked screen (Q4-A);
     - save confirmation (FR-011).
2. **Track and scope (II)**:
   - Full SDD: payment-affecting configuration and role-based authorization.
   - Scope is the four approved areas. Named payment fee lines (Q6), booking-site checkouts and every checkout path are
     excluded.
   - No unresolved clarification.
3. **Security (III)**:
   - Backend enforcement is authoritative and cited (`denyFeeChanges`, `ownsFee`, `assertOwnLocation`).
   - Mobile gating is UX plus defence in depth: render-time check, action-time check, and session ownership of every
     dialog, callback and reply (F2).
   - No new data is exposed, nothing is logged, no secret is touched.
   - The `admin` role discrepancy is documented, not resolved.
4. **Contracts and integrity (IV)**:
   - Only Backend-validated keys are sent (`add_on_deposit`). No capability endpoint is invented.
   - The removed `GET /api/booking-fee` is no longer called.
   - Every money request is untouched.
   - Silent deposit↔order conversion is closed by FR-008, FR-010, FR-011, FR-012, FR-012a and FR-012b. An unknown
     deposit configuration never defaults to "order" (F1).
5. **Platforms (V)**: platform-neutral JS. Android device checks are planned; iOS is not in scope (spec 001 pending).
6. **Architecture and UX (VI)**:
   - Pure helpers live beside the existing `feeChargeType.ts` and `appliedFeeIdentity.ts`.
   - The form state moves into a reducer because the transitions must be testable.
   - Reused patterns: the flat module kit, `Alert`, the existing Segmented/chip styles, the session store's
     `subscribeAuth` notification, `useTerminalLocked`, `mountedRef` guards, and `useFeeSupports().refetch`.
   - **New shared state:** two read-only counters (session epoch, lock epoch), justified by F2 in Complexity Tracking.
7. **Verification (VII)**: a fixture matrix per module, static checks against the baselines, Android scenarios D1–D20,
   integration checks I1–I6 on an authorised non-production server, and gates G1–G6 ([quickstart.md](quickstart.md)).
8. **Release (VIII)**:
   - JavaScript-only, so eligible for OTA to the 1.2.5 runtime (`appVersion` policy) when separately authorised.
   - Gated on the Backend deployment, migration, backup and data verification (Q7-A, F4: RP-1 to RP-10).
9. **Documentation (IX)**:
   - BR-FEE-001 update; new BR-FEE-005 and BR-FEE-006; the feature doc.
   - KL-PRICE-003/011/013 status changes; new KL-PRICE-014 to KL-PRICE-020.
   - Lite spec 12-03 §2 marked superseded; testing §4.1.
   - All applied with the implementation, not now.
10. **Collaboration (X)**: no branch, stage, commit, push, fetch, build or publish. The developer commits.

## Project Structure

### Documentation (this feature)

```text
specs/007-deposit-fees-fee-authorization/
├── spec.md                     # approved specification (updated 2026-12-05)
├── plan.md                     # this file
├── research.md                 # R1–R12 decisions with evidence
├── data-model.md               # entities, four-state flag, form state machine, matrices
├── quickstart.md               # unit fixtures, static checks, Android + integration scenarios, release checks
├── contracts/
│   ├── fee-supports-api.md     # list/show/create/update/toggle/delete/bulk as Mobile uses them
│   └── venue-booking-fee-removal.md  # removed route, PUT /locations without booking_fee_percent
└── checklists/requirements.md
```

### Source Code (repository root)

```text
src/
├── lib/pricing/
│   ├── depositFee.ts               NEW  parse, labels, validation, support evidence, payload, confirmation
│   ├── depositFee.test.ts          NEW
│   ├── depositFeeForm.ts           NEW  reducer: transitions, memory, locks, filtered restore
│   ├── depositFeeForm.test.ts      NEW
│   ├── feePermissions.ts           NEW  canManageFees, read-only message
│   ├── feePermissions.test.ts      NEW
│   ├── feeMutationOwner.ts         NEW  SessionOwner/SessionView types, isOwnerCurrent, canConfirm (pure)
│   ├── feeMutationOwner.test.ts    NEW
│   ├── feeDetailLoader.ts          NEW (R1) detail-sheet read bound to its session owner (pure, injected fetchers)
│   ├── feeDetailLoader.test.ts     NEW (R1)
│   └── feeSessionReader.ts         NEW  captureOwner() / readSessionView(): the only impure part (reads session,
│                                        terminal store and sessionEpochs); loaded only by sessionLifecycle.test.ts
├── lib/payments/
│   ├── bookingFee.ts               EDIT remove location-setting helpers + bookingFeePercentLabel
│   └── bookingFee.test.ts          EDIT remove their tests; keep parse/with/line tests
├── lib/
│   ├── sessionEpochs.ts            NEW  pure session + lock epoch counters and their advance rules (F2, D3)
│   ├── sessionEpochs.test.ts       NEW  counters + lifecycle regression (D3)
│   ├── sessionEpochWiring.test.ts  NEW  source-level guard: the shared stores call the counters exactly where
│   │                                    planned and nothing else changed shape (D3)
│   ├── sessionLifecycle.test.ts    NEW (R3) behavioural: drives the real session/terminal stores (native packages
│   │                                    stubbed via module.registerHooks in that file only)
│   ├── session.ts                  EDIT additive: advanceSessionEpoch() in setSession/clearSession; useSessionEpoch()
│   └── staffTerminal/terminalStore.ts  EDIT additive: noteTerminalLockChange(locked, next) in setTerminalLocked
├── services/
│   ├── feeSupportService.ts        EDIT add_on_deposit in row/detail/input; create/update return reported flag; probe
│   └── locationsService.ts         EDIT remove booking_fee_percent + fetchBookingFeePercent
├── app/pricing/
│   ├── create-fee-support.tsx      EDIT blocked screen, load states, deposit section, reducer, owner rules
│   ├── fee-support.tsx             EDIT capability gating, read-only note, indicator, column, CSV, handler checks
│   └── pricing-hub.tsx             EDIT hide "Create Fee Support" for non-admins
├── app/user-managements/
│   └── attendants.tsx              EDIT remove Edit Location booking fee field, state, read, payload
├── lib/hooks/
│   └── useFeeSupports.ts           EDIT (R2/R3) rows carry the session that loaded them (`rowsOwner`); ended-session
│                                        replies neither cached nor shown; another user's rows cleared during a load
└── components/ui/
    ├── FeeSupportTable.tsx         EDIT canManage prop; "Add On Deposit" column
    └── FeeSupportDetailSheet.tsx   EDIT canManage prop; deposit row; (R1) session-bound read, clear-and-close
```

**Unchanged by design (S7)**:
- `paymentsService.ts` (`chargePayment` and recording) and `ticketOrdersService.ts`;
- `pricingService.ts`;
- `lib/pricing/appliedFeeIdentity.ts` (including its own `bookingFeePayload`) and `lib/pricing/feeChargeType.ts`;
- `lib/bookings/*` (multi-room);
- refund, void, receipts and accounting code;
- `lib/api.ts`, `lib/staleSessionReply.ts`, `TerminalLockHost.tsx`, `lib/accounts/switchAccount.ts`;
- the existing behaviour of `lib/session.ts` and `terminalStore.ts` (only the read-only counters are added);
- `useFeeSupports.ts` (its existing `refetch` is used for F2's reload).

**Structure Decision**: the single Expo project as it is. Pure logic goes in `src/lib/pricing`, next to the existing fee
helpers. The UI changes stay in the screens and components that already own these surfaces.

## Design

1. **Four-state flag (S1, FR-001/002).**
   - `parseDepositFlag(record)` returns `deposit` (`true`/`1`), `order` (`false`/`0`), `not_reported` (no key, or the
     record isn't an object) or `unrecognised` (anything else).
   - Labels: "Added on deposit", "In order total", "Not reported", "Unrecognised". The last two use a neutral gray
     style.
   - The CSV writes the same text.
   - No sort order: Mobile's fee list has no sorting, so none is defined (R4, 2026-12-05; sorting stays out of
     scope).
2. **Create support evidence (S3, FR-012a).**
   - When the create form opens for a company admin, it sends `GET /api/fee-supports?per_page=5` (an existing
     endpoint, existing parameter).
   - `depositColumnEvidence(records)` (D1, data-model §3): `present` when every record has a confirmed flag; `absent`
     when at least two distinct records all lack the key; otherwise `inconclusive`.
   - `depositSupportFromRows(rows | null)`: `present` → `supported`; `absent` → `unsupported`; `inconclusive`,
     malformed or failed → `unknown`.
   - While `checking`, Yes is disabled with "Checking…". `unsupported` says "Fees added on the deposit aren't
     available on this server yet." `unknown` says "Couldn't confirm that this server supports fees added on the
     deposit." with "Check again".
   - The probe reply is owner-checked (design 9). The result lives only in the form that asked for it, with its owner
     (session epoch, lock epoch, token, user, company). It is never cached between forms, and the form ends when the
     owner stops being current (F3).
   - Rejected alternatives ([research.md](research.md) R5):
     - a capability endpoint (invented);
     - the `/for-entity` `payment_fees_apply` key (an unrelated pricing endpoint with an arbitrary entity, and it
       proves code deployment, not the migration);
     - offering Yes and trusting the reply (an ignored flag would already have stored an order fee).
3. **Edit load, classification and list resolution (FR-010, FR-012, FR-012b — F1, D1).**
   - The record load has explicit states: `loading`, `failed` (message + Retry; no fields, no Save) and `ready`.
     `ready` is set only on success, which replaces today's `.finally(() => setReady(true))`.
   - `classifyEditDeposit(record, probeRows | null)` → `confirmed` | `legacy` | `unknown`:
     - a confirmed record flag → `confirmed`; no probe is needed;
     - record `unrecognised` → `unknown`; no probe is needed;
     - record `not_reported` → the `?per_page=5` probe runs (same owner); `legacy` only when
       `depositColumnEvidence(probe records + this record)` is `absent` (so at least one **other** record exists and
       none carries the key); anything else, including a failed or malformed probe, → `unknown`.
   - Modes:
     - `confirmed` → full form with the deposit control (Q2-A payload);
     - `legacy` → full form, no deposit control, notice "This server doesn't support fees added on the deposit.", flag
       never sent;
     - `unknown` → **read-only** (D1): every field, name and Active included, is read-only; no Save; the FR-012b
       notice; "Check again" reloads the record and re-runs the probe. No update request exists for this kind.
   - **List** (D1): `isDepositResolved(flag, listEvidence)` per row, where `listEvidence =
     depositColumnEvidence(all rows of the current list response)`. An unresolved row has no status toggle and no
     Delete in the card, table and detail sheet; Edit opens the read-only form. `handleToggle` and the delete confirm
     re-check resolution from the current rows before sending.
   - Why legacy is safe: with no column, the Backend's `assertDepositFeeRules` sees `add_on_deposit` as false, and
     `getFeesForEntity` applies no deposit filter. Every fee on that server is an order fee by construction, so a full
     edit can't conflict with a deposit configuration. Two distinct records are required because a server with the
     column serialises the key on every record; one record alone could be an incomplete reply (D1).
   - Why unknown is read-only (D1): if the record really is a deposit fee, any change, including turning it on or off
     or renaming the line customers see, would act on a configuration Mobile can't describe. Web stays available.
   - A reply for another `id`, or one whose owner is no longer current, is ignored.
4. **Form reducer (S2, FR-004–FR-006a).**
   - `depositFeeForm.ts` owns: `calcType`, `amountText`, `applicationType`, `chargeType`, `entityType`,
     `selectedIds`, `appliesToAll`, `deposit`, `memory` and `pendingIds`.
   - Actions: `loaded(detail)`, `setDeposit(bool)`, `setCalcType`, `setApplicationType`, `setChargeType`,
     `setEntityType`, `toggleItem`, `setAllItems(ids)`, `setAppliesToAll`, `setAmountText` and
     `itemsLoaded({entityType, ids})`.
   - Exact Web rules, with one Mobile mechanism:
     - **Yes** remembers calc, application, charge type, amount text and — only for membership — `{entityType,
       selectedIds, appliesToAll}`. It then sets percentage, additive and `fee`, and moves membership → package with
       no items and apply-to-all off. The amount is untouched.
     - **No** restores the scalars. If the entity is remembered, it sets `entityType` and `appliesToAll`, and puts the
       remembered ids in `pendingIds`. Then memory is cleared. With no memory, only the flag flips.
     - **Forget entity**: `toggleItem`, `setAllItems`, `setAppliesToAll` and `setEntityType` clear `memory.entity`.
     - **Locks while Yes**: `setCalcType`, `setApplicationType`, `setChargeType` and `setEntityType('membership')`
       are no-ops; the UI also renders them disabled.
     - **`itemsLoaded`** applies only if its `entityType` equals the current one (a stale list is ignored). It
       selects `pendingIds ∩ ids`, else `[]`, and clears `pendingIds`. The edit prefill uses the same path, which
       replaces `pendingIdsRef`.
   - **Location** stays outside the reducer. A location change reloads items as today; memory is not forgotten (Web);
     restored ids are filtered by the new list.
5. **Amount validation (S8, FR-007).**
   - While Yes, `validateDepositPercent(amountText)` parses `Number(text.trim())` and checks `String(n)`, which is what
     the server receives, in the Backend's order:
     1. not finite or ≤ 0;
     2. greater than 10;
     3. fails `^\d*(\.\d{0,2})?$`.
   - It uses the Backend's three messages and returns the number to send.
   - While No, the existing behaviour is unchanged (`Number(amount) || 0`, no client amount rule); see risk R-6.
6. **Payload (Q2-A, FR-008).**
   - `depositPayload({mode, loaded, chosen})`:
     - create → `{add_on_deposit: chosen}`;
     - edit with a confirmed `loaded` and `chosen ≠ loaded` → `{add_on_deposit: chosen}`;
     - otherwise → `{}`.
   - The payload is merged into the existing `FeeSupportInput`. `feeChargeTypePayload` is unchanged (on Yes,
     `chargeType` becomes `fee`, so a Tax fee switched to Yes sends `charge_type: "fee"` as a change).
7. **Save confirmation and unknown outcomes (FR-011, FR-011a — F3).**
   - `createFeeSupport` and `updateFeeSupport` return `parseDepositFlag(res.data)`.
   - `confirmDepositSave({mode, editKind, support, sent, loaded, reported})` returns `confirmed`, `not_confirmed` or
     `mismatch` ([data-model.md](data-model.md) §6).
     - An order-fee create whose reply has no flag is `confirmed` when the support result was `unsupported` or
       `unknown` (legacy-compatible), and `not_confirmed` when it was `supported`. A server that has the column
       always returns the key on create (R1), so a missing key there is a defect.
   - `confirmed` → today's success path (`markFeeSupportsStale()`, `router.back()`).
   - `not_confirmed` / `mismatch` → `markFeeSupportsStale()`, then an alert titled "Fee created — deposit setting not
     confirmed" (create) or "Changes saved — deposit setting not confirmed" (edit). The text says the fee exists, must
     not be created again, and should be reviewed in the list. Then `router.back()`. No automatic corrective mutation.
   - Unknown outcome (`ApiError` status 0, timeout): `markFeeSupportsStale()`.
     - Create → the form enters `outcome_unknown`: Save disabled, text "We couldn't confirm whether this fee was
       created. It may already exist — check Fee Supports before creating it again.", and "Go to Fee Supports".
     - Edit → the same warning, but the form stays editable (a repeated PUT writes the same values).
     - Nothing retries automatically.
   - 4xx with a body (403, 404, 422) is a definite failure (FR-009, FR-018): the form stays open with the input.
8. **Authorization (Q3-A, Q4-A, FR-014–FR-019).**
   - `canManageFees(role) = role === "company_admin"`.
   - Render-time: every surface reads `useCurrentUserRole()`, which re-renders on `setSession`/`clearSession`.
     - `fee-support.tsx` hides New, the empty-state action and card Edit/Delete; it passes `canManage` to
       `FeeSupportTable` and `FeeSupportDetailSheet`; `StatusBadge` becomes non-pressable; a read-only note shows
       when `!canManage`.
     - `pricing-hub.tsx` filters its quick links.
     - `create-fee-support.tsx` renders `FeeAdminOnlyBlocked` (note + Back) before any effect runs. Its effects are
       gated on the capability, so there is no record load and no probe.
   - Action-time: `handleToggle`, the delete confirm, and `submit` re-check `canManageFees(getCurrentUser()?.role)`
     immediately before sending.
9. **Session ownership (S4, F2, FR-024–FR-028).**
   - **Lifecycle verified first** (research R8):
     - `TerminalLockHost.lock` revokes the token server-side but leaves it in memory, then `setTerminalLocked(true)`;
     - every unlock calls `setSession(newToken, …)` (a new token, even for the same employee), then unlocks;
     - "Sign in instead" calls `clearSession()`;
     - account switches call `setSession` with the stored token of the target account, so switching back to an
       account **reuses its old token**;
     - `api.ts` holds new authenticated requests while locked and drops stale 401s only.
     Token comparison alone therefore misses "locked since start" (same token until unlock) and "switched away and
     back" (same token again). Hence two counters.
   - **Counters (additive, no behaviour change; D3 approved by both developers):** `sessionEpochs.ts` (pure) holds
     both counters and the rule for when the lock counter moves (`noteTerminalLockChange(prev, next)` advances only on
     a false→true change), so the rules are unit-tested.
     - `session.ts` calls `advanceSessionEpoch()` at the top of `setSession` and `clearSession`, and exports
       `useSessionEpoch()` = `useSyncExternalStore(subscribeAuth, getSessionEpoch)`. `updateSessionUser`,
       `touchSession`, `restoreSession` and the TTL logic are untouched (no epoch change).
     - `terminalStore.ts` calls `noteTerminalLockChange(locked, next)` inside `setTerminalLocked` after its two
       guards (no terminal; no change), just before `locked = next`. Existing `useTerminalLocked()` serves reactivity.
     - Regression (D3): `sessionEpochs.test.ts` replays each real lifecycle through the counters and the owner rule
       (lock; same-employee unlock; different employee; sign-out; switch away and back with the same token; profile
       update and activity touch staying current). `sessionEpochWiring.test.ts` reads the two store files as text and
       asserts each call sits exactly where planned. T048 confirms `git diff --numstat` shows no deleted lines in
       either file. The existing suites (`staleSessionReply`, saved accounts, terminal) stay green.
   - **Pure rules** (`feeMutationOwner.ts`): `SessionOwner = {sessionEpoch, lockEpoch, token, userId, companyId}`;
     `SessionView` = the same fields plus `locked`. `isOwnerCurrent(owner, view)` = both epochs equal, token equal and
     non-null, the company unchanged, and not locked. `canConfirm(owner, view, capable)` = `isOwnerCurrent &&
     capable`. A thin `captureOwner()` / `readSessionView()` pair in `feeSessionReader.ts` reads the stores; it is the
     only impure part.
   - **Wiring:**
     - **List** (`fee-support.tsx`): capture the owner before toggle/delete. On reply, if not current, only
       `markFeeSupportsStale()` — no `applyStatus`, no revert, no `remove`, no alert. The delete Alert captures the
       owner when opened and its onPress requires `canConfirm`. A `useEffect` on `useSessionEpoch()` and the
       `useTerminalLocked()` false-transition calls `refetch()`, so authoritative rows replace any optimistic state
       after authentication is restored (F2 refresh).
     - **Form** (`create-fee-support.tsx`): the owner is captured on mount. A `useEffect` on `useSessionEpoch()` and
       `useTerminalLocked()` moves the form to `session_ended` as soon as the owner stops being current: the reducer,
       loaded record, support result and input are discarded, and the screen shows "Your session ended, so this form
       was closed." + Back. If `saving` was true, it shows the unknown-outcome text instead (FR-011a). Every reply
       (load, probe, save) re-checks `isOwnerCurrent` and `mountedRef` before any state change, alert or navigation.
     - Nothing is retried or replayed. Re-opening the form after unlock is a user action.
   - A different employee's unlock still remounts via `/switch-account` (unchanged); these rules also cover the
     same-employee case, which doesn't remount.
10. **Venue booking fee removal (Q5-A, S5, FR-020/021).**
    - In `attendants.tsx`, delete the fee state (`feeInput`, `feeLoaded`, `feeState`, `feeError`), the
      `fetchBookingFeePercent` call in `openEditLocation`, the `canSetFee`/`feeChange` logic in `saveEditLocation`
      (the location PUT body otherwise unchanged), and the field UI (L2611–2640+).
    - In `locationsService.ts`, delete the `booking_fee_percent` input type and `fetchBookingFeePercent`.
    - In `bookingFee.ts`, delete the seven helpers. `parseBookingFee`, `withBookingFee` and `bookingFeeLine` stay.
    - In `bookingFee.test.ts`, delete only their cases.
11. **Error copy (FR-009, FR-018).**
    - Titles: "Couldn't create fee", "Couldn't save changes", "Couldn't update status", "Couldn't delete fee".
    - The message is `firstFieldError(err)` (`api.ts` L132), else the `ApiError` message (the server's `message`),
      else a generic message.
    - A 403 also shows the server text. The form stays open with the user's input.

## Release prerequisites (Q7-A, F4)

All are developer-confirmed. Claude runs no migration, rollback or production data change.

| # | Prerequisite | Evidence to record |
|---|---|---|
| RP-1 | Production Backend is at `2cb5913` or later | Deployed revision |
| RP-2 | Migration `2026_12_04_000001_move_booking_fee_to_fee_supports` applied successfully | Migration status; `fee_supports.add_on_deposit` exists; `locations.booking_fee_percent` gone; `GET /api/booking-fee` → 404 |
| RP-3 | Database backup taken **before** the migration, and a recovery procedure confirmed | Backup id/time; who restores and how. Required because `down()` is destructive: it deletes every deposit fee, drops `payments.booking_fee_lines`, and doesn't restore venue rates (spec "Migration review") |
| RP-4 | Migrated deposit fee **rates** verified | The "converted" log entry lists each location and percent; each matches a pre-migration `booking_fee_percent` (expected none, per the commit message) |
| RP-5 | Migrated **entity applicability** verified | For each converted location: exactly three rows (package, attraction, event), `applies_to_all = 1`, `entity_ids = []`, percentage, additive, `fee`, active |
| RP-6 | Migrated **company/location scope** verified | Each row's `location_id` = the converted location and `company_id` = that location's company |
| RP-7 | **Overlapping or deduplicated fees** reviewed | Per converted location: any active order fee with the same purpose (would stack with the deposit fee); any deposit fees with the same name and percent on the same items (charged once by `BookingFee::compute`) |
| RP-8 | Web `1857a4d` or later deployed (recommended, keeps clients in step) | Deployed revision |
| RP-9 | Mobile verification gates G1–G5 passed, including integration I1–I6 on an authorised non-production server running `2cb5913` with the migration | quickstart §1–§4; testing-and-quality §4.1 |
| RP-10 | Explicit authorisation for an OTA to the `1.2.5` runtime (`appVersion` policy); no new build is required | Developer approval |

## Verification strategy

Summary only; details and fixtures are in [quickstart.md](quickstart.md).

- **Unit**: six new test files (including `sessionEpochs` and `sessionEpochWiring`; `depositFee` also covers the
  server-wide evidence, edit classification, list resolution and C1–C13; `feeMutationOwner` covers O1–O9).
  - `depositFee`: about 40 cases covering parse, labels, validation order and boundaries, support evidence, payload
    matrix and confirmation matrix.
  - `depositFeeForm`: about 25 transition cases.
  - `feePermissions`: role table.
  - `feeMutationOwner`: owner-currency (`isOwnerCurrent`) and confirm (`canConfirm`) matrices, O1–O9.
  - `bookingFee.test.ts` keeps its display-helper cases.
- **Regression (unchanged and passing)**: `appliedFeeIdentity`, `feeChargeType`, `bookingFee` display helpers,
  `refundOutcome`/`refundFlow`, `accountingCards`, multi-room (`spaceSelection`, `bookingOutcome`,
  `bookingAttemptGuard`), checkout idempotency and `staleSessionReply`.
- **Static**:
  - `npm test` 0 failures;
  - lint 0 errors;
  - `tsc` = the 2 baseline errors only;
  - source searches: `/api/booking-fee`, `booking_fee_percent`, `respect_blocked_periods`, `booking_fee:` in
    request bodies, removed helper names;
  - `git diff --stat` limited to the planned files.
- **Device (Android)**: D1–D20 by role, terminal and server state. No real transactions; non-production server only.
- **Integration**: I1–I6 on an authorised non-production `2cb5913` server.
- **Gates** (quickstart §6):
  - G1: unit and regression tests green;
  - G2: static checks at baseline;
  - G3: source searches clean and diff limited to planned files;
  - G4: device scenarios reported by the developer;
  - G5: integration checks;
  - G6: release prerequisites RP-1 to RP-10.
  G1–G3 gate review; G4–G5 gate release readiness; G6 gates the OTA.

## Documentation impact (applied with the implementation)

| Document | Change |
|---|---|
| `docs/business-rules/packages-and-pricing.md` | **BR-FEE-001**: company derived server-side from `2cb5913`. **BR-FEE-005 (new)**: a fee is either an order fee or a deposit fee. A deposit fee is percentage, additive and a customer fee; only package, attraction or event; > 0, ≤ 10, two decimals. It is charged only on online customer card payments, never at the desk; it is excluded from `/for-entity`, `applied_fees` and order totals. Mobile shows it and never sends a fee amount. Four-state display. **BR-FEE-006 (new)**: only `company_admin` changes fees on Web and Mobile; the Backend also accepts `admin` (documented discrepancy); reads are open to all staff; the server is authoritative |
| `docs/features/packages-and-pricing.md` §Fee Supports | Roles, read-only mode, deposit control and its locks, create support evidence, save confirmation, indicator, CSV column, Web counterpart `1857a4d`; Edit Location no longer has a booking fee |
| `docs/KNOWN_LIMITATIONS.md` | **KL-PRICE-003** → resolved for servers ≥ `2cb5913`. **KL-PRICE-011** → resolved by Backend `2cb5913`, pending runtime verification (I3). **KL-PRICE-013** → resolved for the fee form by FR-010. **New:** KL-PRICE-014 `admin` role read-only on Mobile and Web but allowed by Backend; KL-PRICE-015 Yes unavailable on create for a company with no fee supports (no evidence row); KL-PRICE-016 Backend rollback is destructive (deletes every deposit fee including admin-created ones, drops `booking_fee_lines`, venue rates not restored; recovery needs a backup); KL-PRICE-017 deposit fees don't apply to bookings without a package, and same-name+percent deposit fees count once (Backend behaviour, differs from the old venue rate); KL-PRICE-018 order-fee amounts have no client rule on Mobile (Web: > 0, ≤ 100 %), pre-existing; KL-PRICE-019 a fee whose deposit configuration can't be confirmed is read-only on Mobile (no edit, toggle or delete), including every fee on an older server that has only one fee (D1); KL-PRICE-020 a lock, unlock or session change closes an open fee form and discards its input, even for the same employee (F2) |
| `specs/lite/req-1203-booking-fee-accounting-cards-waiver-text.md` §2 | Marked superseded by spec 007 |
| `docs/architecture/testing-and-quality.md` §4.1 | Record the device checks the developer reports (developer practice) |
| `docs/README.md` / `docs/features` index | No structural change expected |

## Risks and limitations

| ID | Risk | Mitigation / status |
|---|---|---|
| R-1 | Backend deployment and migration state unknown | Release gated (Q7-A); Mobile tolerates older servers (S1, S3) |
| R-2 | A server ignores `add_on_deposit` yet returns a confirmed `false` (would need a deposit column with different semantics) | Not seen in any source revision; FR-011 reports the mismatch; no auto-correction |
| R-3 | Company with zero fee supports can't pick Yes on Mobile | Accepted (KL-PRICE-015); create any fee first, or use Web |
| R-4 | Native `Alert` dialogs can outlive navigation | Session-owner guard on confirm and reply (FR-025, FR-026) |
| R-4a | Same-employee lock/unlock discards an open form's input (F2 strictness) | Approved (D2, KL-PRICE-020); idle locks follow inactivity, so little input is at stake |
| R-4b | Adding counters to `session.ts` / `terminalStore.ts` (shared auth modules) | Approved by both developers (D3). Additive only; no existing export, timing or notification changes; lifecycle and wiring regression tests; `git diff --numstat` shows no deleted lines |
| R-4d | An unresolved fee is read-only on Mobile (D1), including every fee on an older server with a single fee | Accepted (KL-PRICE-019); release follows the migration (Q7-A), after which every record carries the key; Web stays available |
| R-4c | A save in flight across a session change has an unknown outcome | FR-011a state; list refreshed; no retry; the user checks before recreating |
| R-5 | `updateSessionUser` doesn't notify | It never changes the role (verified); action-time checks read the session directly |
| R-6 | Order-fee amount has no client rule (pre-existing) | Out of scope; KL-PRICE-018; Backend `min:0` still applies |
| R-7 | Reducer refactor of a working form | Reducer covers only fee settings and Apply To; full transition tests; device scenarios D4–D9 |
| R-8 | Backend accepts `admin`, Mobile hides | Documented (KL-PRICE-014); Web parity |
| R-9 | Migration narrowed fee scope versus the old venue rate | Backend behaviour; documented (KL-PRICE-017); not a Mobile change |
| R-10 | Index scoping uses the account role and location, not the PIN effective role or a manager's active location | Pre-existing Backend behaviour; read-only data; unchanged |

## Complexity Tracking

No constitution violations. Two choices are justified here:

| Choice | Why needed | Simpler alternative rejected because |
|---|---|---|
| Form reducer instead of the existing `useState`s for fee settings and Apply To | Web's transitions span six fields plus memory and the filtered item restore; S2 requires them to be exact and testable | Patching individual setters can't be unit-tested under `node --test` and would spread memory rules across handlers |
| Session owner with two epochs (`feeMutationOwner.ts` + additive counters; approved by the developer with the co-developer's approval, D3, 2026-12-05) | F2: an ended session must never affect the active interface, even for the same employee; `api.ts` drops only stale 401s | `isStaleSessionReply` (token only, the existing pattern) misses a lock that hasn't been unlocked yet (the token is unchanged while locked), and a switch away and back to the same saved account (the same token comes back). Component-local lock tracking misses replies that arrive after unmount |

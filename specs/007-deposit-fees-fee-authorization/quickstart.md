# Quickstart and Verification: Deposit Fees and Fee Support Authorization

**Plan**: [plan.md](plan.md) | **Data model**: [data-model.md](data-model.md)

Rules for every check here:
- no real transactions;
- no production data;
- non-production server only;
- the developer runs device checks and decides what is recorded (developer practice: record in
  `docs/architecture/testing-and-quality.md` §4.1);
- Web Admin and Backend are not modified.

## 0. Before running any tooling

1. Confirm that the root JS configs (`tailwind.config.js`, `babel.config.js`, `metro.config.js`, `eslint.config.js`)
   contain no injected loader (for example `global.o=`), and that `.git/config` is normal. Checked clean on
   2026-12-05; re-check before each run.
2. Baselines at `d550e56`:
   - `npm test` 2479 pass / 0 fail;
   - `npm run lint` 0 errors / 46 warnings;
   - `npx tsc --noEmit` 2 errors (`payments.tsx` L387–388, stale `.expo/types/router.d.ts`; don't regenerate).

## 1. Unit tests (`npm test`)

### 1.1 `depositFee.test.ts`

| Group | Fixtures → expected |
|---|---|
| `parseDepositFlag` | `{add_on_deposit: true}` → deposit; `1` → deposit; `false` → order; `0` → order; `{}` → not_reported; `null` record / `undefined` / `"x"` → not_reported; `{add_on_deposit: null}` → unrecognised; `"1"`, `"true"`, `"false"`, `2`, `-1`, `[]`, `{}` → unrecognised |
| Labels | the four labels exactly; "In order total" only for order |
| `validateDepositPercent` | `"0"` → above-0; `"-1"` → above-0; `""` → above-0; `"3,5"` → above-0; `"abc"` → above-0; `"0.01"` ok 0.01; `"3.5"` ok; `"3.25"` ok; `"3.250"` ok 3.25; `"3.255"` → two-decimals; `"10"` ok; `"10.00"` ok 10; `"10.001"` → at-most-10 (order: max before decimals); `"11"` → at-most-10; `"1e1"` ok 10; `" 4 "` ok 4; `"0.001"` → two-decimals |
| `depositColumnEvidence` (D1) | `[]` → inconclusive; `[{id:1,nr}]` → inconclusive (one record is never proof); `[{id:1,nr},{id:1,nr}]` → inconclusive (same id); `[{id:null,nr},{id:null,nr}]` → inconclusive (no ids); `[{id:1,nr},{id:2,nr}]` → absent; `[{id:1,order}]` → present; `[{id:1,deposit},{id:2,order}]` → present; `[{id:1,order},{id:2,nr}]` → inconclusive (mix); `[{id:1,nr},{id:2,unrecognised}]` → inconclusive |
| `depositSupportFromRows` | `null` (failed) → unknown; not an array → unknown; `[]` → unknown; `[{id:1}]` → unknown (one record); `[{id:1},{id:2}]` → unsupported; `[{id:1,add_on_deposit:false}]` → supported; `[{id:1,add_on_deposit:true},{id:2,add_on_deposit:0}]` → supported; `[{id:1,add_on_deposit:"1"}]` → unknown; `[{id:1,add_on_deposit:true},{id:2}]` → unknown |
| `classifyEditDeposit` (F1, D1) | record deposit/order → confirmed (probe ignored); record unrecognised → unknown (probe ignored); record `{id:7}` (not reported) + probe `[{id:3}]` → legacy; + `[{id:7}]` → unknown (only itself); + `[]` → unknown; + `null` → unknown; + `[{id:3,add_on_deposit:false}]` → unknown; + `[{id:3,add_on_deposit:null}]` → unknown; + `[{id:3},{id:4,add_on_deposit:true}]` → unknown |
| `isDepositResolved` (D1) | deposit/order → true under any evidence; unrecognised → false under any evidence; not_reported → true only for `absent` evidence |
| `depositPayload` | every row of data-model §5, including legacy (no key) |
| `confirmDepositSave` | every row C1–C13 of data-model §6; never returns a "failed" outcome for a 2xx |

### 1.2 `depositFeeForm.test.ts`

Fixture IDs use the `FF` prefix (form fixtures) so they don't collide with the plan corrections F1–F4. `T1`–`T14` here
are the reducer transitions of data-model §4.2, not task IDs (`T001`–`T053`).

| # | Scenario | Expected |
|---|---|---|
| FF1 | Create initial | §4.2 T13 values; deposit false; memory null |
| FF2 | fixed/inclusive/tax/package, amount "25" → Yes | percentage/additive/fee; amount "25"; package and items kept; memory scalars only |
| FF3 | FF2 → No | fixed/inclusive/tax/"25" restored; memory null |
| FF4 | membership, ids [3,4], all=false → Yes | package, [] , all=false; memory.entity = {membership,[3,4],false} |
| FF5 | FF4 → No | membership, all=false, selectedIds [], pendingIds [3,4]; then `itemsLoaded(membership,[3,4,5])` → [3,4] |
| FF6 | FF4 → No, then `itemsLoaded(membership,[4,9])` | selectedIds [4] (filtered) |
| FF7 | FF4 → `toggleItem(1)` → No | scalars restored; entity stays package with [1]; no pendingIds |
| FF8 | FF4 → `setAllItems([...])` / `setAppliesToAll(true)` / `setEntityType(event)` → No | entity memory forgotten in each case; scalars restored |
| FF9 | membership, all=true → Yes → No | membership, all=true restored; pendingIds [] → `itemsLoaded` → [] |
| FF10 | Edit `loaded` deposit fee → No | only deposit flips; percentage/additive/fee kept |
| FF11 | FF10 → Yes → No | second Yes remembered current values; No restores them |
| FF12 | Yes → `setCalcType(fixed)`, `setApplicationType(inclusive)`, `setChargeType(tax)`, `setEntityType(membership)` | all no-ops |
| FF13 | Yes twice / No twice | no-op; memory unchanged |
| FF14 | Yes → amount "4" → No | amount restored to the pre-Yes value (Web) |
| FF15 | `itemsLoaded(package, …)` while entityType = event | ignored |
| FF16 | Edit `loaded(detail ids [1,2])` → `itemsLoaded(type,[2,3])` | [2] |
| FF17 | After every step of FF1–FF16 | invariants I-1 to I-4 hold |

### 1.3 `feePermissions.test.ts`

`company_admin` → true; `location_manager`, `attendant`, `admin`, `""`, `null`, `undefined`, `"COMPANY_ADMIN"`,
`"super_admin"` → false. The read-only message equals the Backend's 403 text.

### 1.4 `feeMutationOwner.test.ts` (F2)

Owner `O = {sessionEpoch: 3, lockEpoch: 1, token: "a", userId: 1, companyId: 9}`.

| # | View | `isOwnerCurrent` | `canConfirm` (capable) |
|---|---|---|---|
| O1 | same epochs, token "a", user 1, unlocked | true | true |
| O2 | O1 but not capable | true | false |
| O3 | same epochs and token, **locked** | false | false |
| O4 | lock epoch 2, token "a", unlocked (locked and unlocked without a token change) | false | false |
| O5 | session epoch 4, lock epoch 2, token "b", **same user 1** (same employee re-unlocked) | false | false |
| O6 | session epoch 4, token "c", user 2 (different employee) | false | false |
| O7 | session epoch 4, token null (signed out) | false | false |
| O8 | session epoch 5, token **"a"** again, user 1 (switched away and back) | false | false |
| O9 | same epochs, token "a", companyId 10 (impossible in practice; defensive) | false | false |

Also: `captureOwner()` returns null when signed out, and a null owner is never current.

### 1.4a `sessionEpochs.test.ts` (D3 regression)

- Each counter advances by exactly 1 per call; the two counters are independent.
- `noteTerminalLockChange(prev, next)`: false→true advances the lock epoch; true→true, false→false and true→false
  don't.
- Lifecycle replays (owner captured with the counters, then the event applied, then `isOwnerCurrent`):
  - L1 lock (lock epoch +1, locked) → not current;
  - L2 lock then same-employee unlock (session epoch +1, new token, same user) → not current;
  - L3 lock then different employee → not current;
  - L4 sign-out (session epoch +1, token null) → not current;
  - L5 switch away and back (two session advances, the **same** token and user) → not current;
  - L6 profile update / activity touch / location re-sync (no counter moves) → **still current** (existing behaviour
    unchanged);
  - L7 an owner captured after the unlock → current (new authority only for new actions).

### 1.4b `sessionEpochWiring.test.ts` (D3 regression)

`session.ts` and `terminalStore.ts` load native SecureStore, so they can't be imported under `node --test`. This test
reads both files as text and asserts:
- `advanceSessionEpoch()` appears exactly twice in `session.ts`: once in the body of `setSession`, once in
  `clearSession`; it appears in no other function (`updateSessionUser`, `touchSession`, `restoreSession`,
  `invalidateSession`);
- `useSessionEpoch` is exported and uses `subscribeAuth`;
- `terminalStore.ts` calls `noteTerminalLockChange` once, inside `setTerminalLocked`, after the no-op guard;
- both files import only the planned names from `sessionEpochs`.

G3 also requires `git diff --numstat` to show **0 deleted lines** for both files, and D13, D14, D17, D19, D20 cover
runtime.

### 1.4c `sessionLifecycle.test.ts` (R3 behavioural regression, added 2026-12-05)

The text guard above shows *where* the counters are called; this test shows *what they do*. It loads the real
`session.ts`, `terminalStore.ts`, `sessionEpochs.ts`, `feeSessionReader.ts`, `feeMutationOwner.ts` and
`feeDetailLoader.ts`, replacing only `expo-secure-store`, `expo-file-system` and `react` with in-memory stand-ins via
`module.registerHooks` (registered in that test file; `node --test` isolates each file in its own process). In the
app's call order it checks that ownership survives activity, a same-account profile refresh and a no-op unlock, and
ends on: lock (token still in memory), same-employee unlock (new or same token), different-employee unlock,
sign-out, "sign in instead", account switch (including another company), switching away and back to the same saved
token, and a 401. It also covers late mutation replies, a stale delete confirmation, an optimistic toggle whose old
reply neither confirms nor rolls back, a late detail reply, and that sign-in/sign-out and the persisted lock flag
behave as before.

### 1.4d `feeDetailLoader.test.ts` (R1)

Deferred replies against a session that locks, re-unlocks (same and different employee), switches company, signs out
or switches away and back: a late record, failure or names reply is `stale` and nothing is shown; the names lookup
isn't sent once the session has ended; a newer request supersedes an older one; only the opening token is used.

### 1.5 Regression (must stay green, unchanged)

- `appliedFeeIdentity`, `feeChargeType`;
- `bookingFee` (parse / with / line cases only);
- `refundOutcome`, `refundFlow`, `restoreFlow`;
- `accountingCards`;
- `spaceSelection`, `bookingOutcome`, `bookingAttemptGuard`, `customBooking`;
- checkout-key tests;
- `staleSessionReply`;
- saved-account, account-switch and staff-terminal suites (existing authentication behaviour, D3).

The total test count changes only by the added cases minus the removed location-setting cases.

## 2. Static checks

```text
npm test                 → 0 failures
npm run lint             → 0 errors (warnings ≤ baseline 46, none new in touched files)
npx tsc --noEmit         → only the 2 baseline errors
```

Source searches over `src/` (expected result):

| Search | Expected |
|---|---|
| `/api/booking-fee` | none |
| `booking_fee_percent` | none |
| `fetchBookingFeePercent`, `validateBookingFeePercent`, `sanitizeBookingFeeInput`, `bookingFeeText`, `BOOKING_FEE_MAX_PERCENT`, `BOOKING_FEE_PERCENT_ERROR`, `bookingFeePercentLabel` | none |
| `bookingFeePayload` | only `lib/pricing/appliedFeeIdentity.ts`, its test, and `lib/bookings/bookingUpdateBody.ts` |
| `respect_blocked_periods` | none |
| `booking_fee` in request bodies (`body:` objects in services) | none |
| `add_on_deposit` | only `feeSupportService.ts` and `lib/pricing/depositFee*` |
| `canManageFees` | used by `fee-support.tsx`, `create-fee-support.tsx`, `pricing-hub.tsx`; table and sheet receive `canManage` |

`git status` / `git diff --stat`: only the files listed in the plan's Project Structure plus docs. `git diff --numstat`
for `src/lib/session.ts` and `src/lib/staffTerminal/terminalStore.ts`: 0 deleted lines (D3). `git diff --check`: clean.

## 3. Android device scenarios (non-production server at `2cb5913` with migration)

Accounts needed: a company admin, a location manager, an attendant, and a shared terminal whose PIN ceiling is below
company admin.

| ID | Role / setup | Steps | Expected |
|---|---|---|---|
| D1 | Company admin | Open Pricing hub → Fee Supports | "Create Fee Support" link, New, Edit/Delete, status switch present; deposit fees show "Added on deposit" |
| D2 | Location manager | Same | No create link/New/Edit/Delete; status is a badge; note "Only company admins can add or change fees."; list, filters, detail sheet, CSV work; CSV has "Add On Deposit" |
| D3 | Attendant | Same as D2; then open `/pricing/create-fee-support` and `?id=<id>` via any reachable path (stack restore or dev deep link) | Blocked screen with Back; no request in the server log |
| D4 | Company admin, create | Fixed/inclusive/Tax/membership, amount 25 → Yes | Percentage/additive/Customer fee, Package, no items, locks visible, Membership disabled, surcharge warning, preview "paid online … charged to the card" |
| D5 | D4 → No | — | Fixed/inclusive/Tax/25/membership with its plans restored |
| D6 | D4 → pick an item → No | — | Scalars restored; package + chosen item kept |
| D7 | Yes, amounts 0, 10.001, 3.255, 11, empty | Save each | Backend wording in the same order; nothing sent |
| D8 | Yes, 3.25, Package, apply to all → Create | — | Success; row "Added on deposit"; server row `add_on_deposit = 1` |
| D9 | Edit the D8 fee, change only the name | Save | Saved; still deposit; request body has no `add_on_deposit` (proxy log or server log) |
| D10 | Edit the D8 fee → No → Save | — | Saved as order fee; request has `add_on_deposit: false`; row "In order total" |
| D11 | Edit, record load fails (airplane mode on open) | — | Error + Retry; no fields, no Save; Retry after reconnect loads |
| D12 | Shared terminal, admin PIN at a lower ceiling | Open Fee Supports | Read-only as D2 |
| D13 | Shared terminal: admin opens Delete confirm → idle-lock → **same admin** unlocks → press Delete in the leftover dialog (if still visible); repeat with an attendant unlocking | — | Nothing deleted, no request, in both cases |
| D14 | Shared terminal: admin toggles a fee's status → lock immediately (background past the idle time) → same admin unlocks | — | No alert; no revert or reconcile from the old reply; list reloads and shows the server's state |
| D15 | Company admin, Edit Location | Open, change the phone, save | No booking fee field or notice; save works; no `/api/booking-fee` request and no error report |
| D16 | Regression | Single-room and multi-room booking create/edit with card (sandbox) and cash; attraction and event purchase; ticket order; refund; void; record payment with receipt number; payments list; accounting cards | Same totals and behaviour as before; card charges carry no `booking_fee`; deposit-fee items show no fee at the desk |
| D17 | Shared terminal: admin opens the create form, types a name → lock → same admin unlocks | — | Form shows "Your session ended…" + Back; input gone; nothing sent; reopening starts fresh (new probe) |
| D18 | Admin presses Create, then the network drops (airplane mode) before the reply | — | "We couldn't confirm whether this fee was created…"; Save disabled; "Go to Fee Supports"; after reconnect the list shows whether it exists; no automatic retry |
| D19 | Admin presses Create → lock before the reply → same admin unlocks | — | Form shows "session ended" with the unknown-outcome text; list reloads; no alert from the old reply |
| D20 | Admin switches to another saved account and back while a Fee Supports list is open with a pending toggle | — | No effect from the old reply; list reloads for the current session |

Optional, if an environment is available (report "not run" otherwise):
- D21: a pre-`2cb5913` server with at least two fees. Expected: "Not reported" labels; edit is `legacy` (full form,
  no control, notice); toggle and delete available; Yes unavailable on create; order-fee create (if the server accepts it) reports plain success; Edit Location without
  the field.
- D22: `2cb5913` without the migration. Expected: same as D21.
- D21/D22 with a **single** fee in the company. Expected: that fee is read-only (form, toggle, delete) and Yes is
  unavailable on create with "Couldn't confirm…" (D1, KL-PRICE-019).
- D23: an unknown record (only reproducible with a proxy that strips or corrupts `add_on_deposit` on `GET
  /fee-supports/{id}` or on one list row). Expected: read-only form with the notice and "Check again", no Save, no
  request; in the list, no toggle and no Delete for that fee.

## 4. Integration checks (authorised non-production server, `2cb5913` + migration)

| ID | Check | Expected |
|---|---|---|
| I1 | Company admin: create, edit, toggle and delete a deposit fee from Mobile | All 2xx; replies carry `add_on_deposit`; save confirmation "confirmed" |
| I2 | Location manager token: PUT/PATCH/DELETE a fee (from the app's hidden path, or a manual request with that token) | 403 "Only company admins can add or change fees." |
| I3 | Company admin of company A: show/update/delete a fee id of company B | 404 "That fee could not be found." (runtime evidence for KL-PRICE-011) |
| I4 | Staff card sale (sandbox gateway) on an item with an active deposit fee | Charge request has no `booking_fee`; payment `booking_fee = 0`; `booking_fee_lines` null |
| I5 | `/for-entity` for that item | `fees` excludes the deposit fee; `payment_fees_apply: false` |
| I6 | `GET /api/booking-fee` | 404; Mobile never calls it |

## 5. Release prerequisites (Q7-A, F4) — developer-confirmed, never Claude-run

RP-1 to RP-10 in [plan.md](plan.md) "Release prerequisites":
- Backend revision deployed and migration applied;
- **database backup taken before the migration, and a recovery procedure confirmed**, because the rollback is
  destructive;
- migrated rates, entity applicability and company/location scope verified against the "converted" log;
- overlapping order fees and same-name+percent deposit fees reviewed;
- Web deployed (recommended);
- gates G1–G5 passed;
- explicit OTA authorisation.
No migration, rollback or production data change is part of this feature's work.

## 6. Verification gates

| Gate | Passes when | Blocks |
|---|---|---|
| G1 | §1 unit tests and §1.5 regression all green (`npm test` 0 failures) | Review |
| G2 | §2 static checks at baseline (lint 0 errors, tsc = 2 baseline errors) | Review |
| G3 | §2 source searches clean; `git diff --stat` limited to the planned files | Review |
| G4 | D1–D20 reported by the developer (D21–D23 run or reported as not run) | Release |
| G5 | I1–I6 on an authorised non-production server | Release |
| G6 | RP-1 to RP-10 confirmed | OTA |

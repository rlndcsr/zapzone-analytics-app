# Data Model: Deposit Fees on Fee Supports and Fee Support Authorization

**Plan**: [plan.md](plan.md) | **Contracts**: [contracts/](contracts/)

Nothing here is persisted on the device. These are the shapes the pure modules and screens use.

## 1. Fee support (server record, as Mobile reads it)

| Field | Type on the wire | Mobile row (`FeeSupportRow`) | Notes |
|---|---|---|---|
| `id` | number | `id` | |
| `company_id` | number | — | Derived server-side on create (`2cb5913`); Mobile never sends it |
| `location_id` | number \| null | `locationId` | null = company-wide ("All Locations") |
| `fee_name` | string | `feeName` | |
| `fee_amount` | number \| decimal string | `feeAmount` | |
| `fee_calculation_type` | `fixed` \| `percentage` | `calculationType` | |
| `fee_application_type` | `additive` \| `inclusive` | `applicationType` | |
| `charge_type` | `fee` \| `tax` | `chargeType` | BR-FEE-003; unchanged |
| `entity_type` | `package` \| `attraction` \| `event` \| `membership` | `entityType` | |
| `entity_ids` | number[] (or JSON string) | `entityCount` | |
| `applies_to_all` | boolean | `appliesToAll` | |
| `is_active` | boolean | `status` | |
| **`add_on_deposit`** | boolean, or **absent** | **`depositFlag: DepositFlag`** | New. Four-state (§2) |

`FeeSupportDetail` (edit form and detail sheet) gains `depositFlag` the same way. `FeeSupportInput` gains an optional
`add_on_deposit?: boolean`, present only per §5.

## 2. `DepositFlag` (four states)

| Raw value of `add_on_deposit` | `DepositFlag` | Confirmed? | Label (card, table, sheet, CSV) | Style |
|---|---|---|---|---|
| `true`, `1` | `deposit` | yes | "Added on deposit" | Blue-tinted chip, as Web's emphasis |
| `false`, `0` | `order` | yes | "In order total" | Plain |
| key absent; record not an object; no `data` in a reply | `not_reported` | no | "Not reported" | Neutral gray |
| `null`, any string (`"1"`, `"true"`), any other number, array, object | `unrecognised` | no | "Unrecognised" | Neutral gray |

Rules:
- Only confirmed states drive the form or the save confirmation.
- Unconfirmed states never become "In order total" anywhere.
- No sort order is defined: Mobile's fee list has no sorting (out of scope). The unused sort rank was removed in the
  post-implementation corrections (R4, 2026-12-05).

## 3. Server-wide evidence and deposit support (D1)

`DepositEvidenceRecord = { id: number | null, flag: DepositFlag }`. `depositColumnEvidence(records)`:

| Records (only distinct ids count toward a minimum; **every** record's flag counts, with or without an id) | Evidence |
|---|---|
| At least one distinct id, and every record's flag is `deposit` or `order` | `present` |
| At least **two distinct ids**, and every record's flag is `not_reported` | `absent` (consistent with a server without the deposit column) |
| Anything else: no record; one distinct id (duplicates of it don't add up); a mix; any `unrecognised`; an id-less record that carries the key or a malformed value; the same id reported two ways | `inconclusive` |

Why two: a Backend with the column serialises the key on every record (`FeeSupport` has no `$hidden`, and index/show
return the full model), so consistent absence across distinct records suggests a server-wide absence. One record
alone is never enough (D1).

**This is a compatibility heuristic, not Backend version detection** (R2, 2026-12-05). Mobile has no capability or
version endpoint and adds none; the rule reads only replies of existing endpoints and can say only what they are
consistent with. It is deliberately one-sided: anything short of a clean result is `inconclusive`, which never
enables Yes on create and keeps an unconfirmed record read-only. Post-implementation review (R2) tightened it so an
id-less record's flag is no longer ignored. Evidence is used only by the form or list of the session that loaded it
(§8): the create and edit probes are owner-checked, and list evidence counts only rows loaded in the current session
(`useFeeSupports` `rowsOwner`).

**Create form** (`depositSupportFromRows`; probe `GET /api/fee-supports?per_page=5`):

| Probe result | `DepositSupport` | "Add on deposit?" on create |
|---|---|---|
| In flight | `checking` | No selected; Yes disabled, "Checking…" |
| Evidence `present` | `supported` | No/Yes both selectable |
| Evidence `absent` | `unsupported` | Yes disabled: "Fees added on the deposit aren't available on this server yet." |
| Evidence `inconclusive`, or the request failed or was malformed | `unknown` | Yes disabled: "Couldn't confirm that this server supports fees added on the deposit." + "Check again" |
| A reply whose session owner is no longer current (§8) | ignored | the form has already ended (§8.3); nothing is reused |

`DepositSupport` is held only by the create form that requested it, together with its `SessionOwner` (§8). It is never
cached between forms and never survives a session change (F3).

On edit, the same probe runs only when the record's flag is `not_reported`, to classify the edit (§3a).

## 3a. Edit classification (`classifyEditDeposit`, F1, D1)

| Record flag | Probe (same session) | `EditKind` | Form |
|---|---|---|---|
| `deposit` / `order` | not sent | `confirmed` | Full form + deposit control; payload §5 |
| `not_reported` | evidence over probe records **plus this record** is `absent` (so at least one other record, none with the key) | `legacy` | Full form, no deposit control, notice "This server doesn't support fees added on the deposit."; flag never sent |
| `not_reported` | evidence `present` or `inconclusive` (another record carries the key; no other record; a mix) | `unknown` | Read-only |
| `not_reported` | failed or malformed | `unknown` | Read-only |
| `unrecognised` | (not needed) | `unknown` | Read-only |

**Read-only record** (FR-012b, D1):
- every field read-only, including `feeName` and `active`; no Save; no update request exists for this kind;
- notice "The server didn't confirm whether this fee is added on the deposit, so it can't be changed in the app until
  that's confirmed." and "Check again" (reloads the record and re-runs the probe; a now-confirmed or legacy result
  unlocks the form).

## 3b. List row mutability (`isDepositResolved`, D1)

For each list row: `deposit`/`order` → resolved; `unrecognised` → unresolved; `not_reported` → resolved only when
`depositColumnEvidence` over **all rows of the current list response** is `absent`. An unresolved row has no status
toggle and no Delete (card, table, detail sheet); Edit opens the read-only form. Handlers re-check at send time
(FR-017).

Rows carry the session that loaded them (`useFeeSupports` → `rowsOwner`, R2/R3). Rows from an earlier session — before
a lock, unlock, sign-out or switch — may stay visible while the list reloads, but enable no status switch, Delete or
Edit until they are reloaded in the current session. A reply for an ended session is neither cached nor shown, and
another user's rows are cleared rather than kept on screen during a load.

## 4. Fee form state machine

### 4.1 State

```text
FeeFormState {
  calcType: "fixed" | "percentage"
  amountText: string
  applicationType: "additive" | "inclusive"
  chargeType: "fee" | "tax"
  entityType: "package" | "attraction" | "event" | "membership"
  selectedIds: number[]
  appliesToAll: boolean
  deposit: boolean
  memory: null | {
    calcType, amountText, applicationType, chargeType,
    entity: null | { entityType: "membership", selectedIds: number[], appliesToAll: boolean }
  }
  pendingIds: number[] | null   // ids to re-select when the next matching item list arrives
}
```

Outside the reducer, unchanged: `feeName`, `locationId`, `active`, `saving`.

New screen-level state:
- `load: "loading" | "failed" | "ready"` (edit only);
- `editKind: EditKind` (edit only, §3a);
- `support: DepositSupport` (create only);
- `loadedFlag: DepositFlag | null` (edit only);
- `phase: "editing" | "outcome_unknown" | "session_ended"` (FR-011a, FR-027);
- `owner: SessionOwner` (captured on mount, §8).

### 4.2 Transitions (exact Web parity unless marked *Mobile*)

| # | From (relevant part) | Action | To | Memory |
|---|---|---|---|---|
| T1 | `deposit = x` | `setDeposit(x)` | unchanged | unchanged |
| T2 | `deposit = false`, entity ≠ membership | `setDeposit(true)` | `calcType = percentage`, `applicationType = additive`, `chargeType = fee`, `deposit = true`; amount, entity, items, apply-to-all unchanged | `{calc, amount, app, charge, entity: null}` |
| T3 | `deposit = false`, entity = membership | `setDeposit(true)` | as T2, plus `entityType = package`, `selectedIds = []`, `appliesToAll = false`, `pendingIds = null` | `{calc, amount, app, charge, entity: {membership, ids, all}}` |
| T4 | `deposit = true`, memory = null (opened as a deposit fee) | `setDeposit(false)` | `deposit = false` only | null |
| T5 | `deposit = true`, memory with `entity = null` | `setDeposit(false)` | calc, amount, app, charge restored; `deposit = false`; entity, items, apply-to-all as they are now | null |
| T6 | `deposit = true`, memory with `entity` | `setDeposit(false)` | as T5, plus `entityType = membership`, `appliesToAll = remembered`, `selectedIds = []`, `pendingIds = remembered ids` (*Mobile*: filled by T12) | null |
| T7 | `deposit = true`, memory present | `toggleItem`, `setAllItems`, `setAppliesToAll`, `setEntityType(≠ membership)` | the action's normal effect (`setEntityType` also clears `selectedIds` and `pendingIds`) | `memory.entity = null`; scalars kept |
| T8 | `deposit = false` | `toggleItem`, `setAllItems`, `setAppliesToAll`, `setEntityType` | normal effect | null (none exists) |
| T9 | `deposit = true` | `setCalcType`, `setApplicationType`, `setChargeType` | **no-op** (lock) | unchanged |
| T10 | `deposit = true` | `setEntityType(membership)` | **no-op** (lock) | unchanged |
| T11 | any | `setAmountText(t)` | `amountText = t` | unchanged (the Yes→No restore puts the remembered amount back, as Web does) |
| T12 | any | `itemsLoaded({entityType: e, ids})` (*Mobile*) | if `e ≠ entityType`: ignored. Else `selectedIds = pendingIds ? pendingIds ∩ ids : []`, `pendingIds = null` | unchanged |
| T13 | initial (create) | — | `fixed`, `"0"`, `additive`, `fee`, `package`, `[]`, `false`, `deposit = false`, memory null, pendingIds null | null |
| T14 | initial (edit) | `loaded(detail)` | detail's values; `deposit = (detail.depositFlag === "deposit")`; `pendingIds = detail.entityIds` | null (Web `openEditModal`) |
| *Mobile* | any | location change (outside the reducer) | items reload → T12 with `pendingIds` (if any) filtered by the new location's list | unchanged (Web parity) |

Invariants (checked in tests after every transition):
- I-1: `deposit ⇒ calcType = percentage ∧ applicationType = additive ∧ chargeType = fee ∧ entityType ≠ membership`.
- I-2: `memory ≠ null ⇒ deposit`.
- I-3: `memory.entity ≠ null ⇒ memory.entity.entityType = membership`.
- I-4: `selectedIds` holds only ids from the last list loaded for the current entity type.

### 4.3 Deposit control availability

| Mode | Condition | Control |
|---|---|---|
| any | user lacks capability | whole form replaced by the blocked screen |
| edit | `load = loading` | spinner; no fields, no Save |
| edit | `load = failed` | error + Retry; no fields, no Save |
| edit | `editKind = confirmed` | No/Yes, starting at the loaded value |
| edit | `editKind = legacy` | no control; notice "This server doesn't support fees added on the deposit." |
| edit | `editKind = unknown` | no control; whole form read-only, no Save (§3a) |
| any | `phase = session_ended` | whole form replaced by "Your session ended, so this form was closed." + Back |
| create | `phase = outcome_unknown` | Save disabled; "may already exist" text; "Go to Fee Supports" |
| create | `support = supported` | No/Yes |
| create | `support ∈ {checking, unsupported, unknown}` | No selected, Yes disabled with the §3 reason |

### 4.4 Amount validation while Yes (`validateDepositPercent`)

Input `amountText`. Let `n = Number(amountText.trim())` and `s = String(n)`.

| Order | Condition | Message |
|---|---|---|
| 1 | `!Number.isFinite(n)` or `n ≤ 0` | "Enter a percentage above 0." |
| 2 | `n > 10` | "A fee added on the deposit can be at most 10%." |
| 3 | `!/^\d*(\.\d{0,2})?$/.test(s)` | "Use at most two decimals, like 3.5 or 3.25." |
| — | otherwise | ok, send `n` |

While No, the existing behaviour is unchanged: `fee_amount: Number(amountText) || 0`.

## 5. Payload decision (`depositPayload`, Q2-A)

| Mode | `loadedFlag` | Chosen | Sent |
|---|---|---|---|
| create | — | No | `add_on_deposit: false` |
| create | — | Yes (only reachable when `supported`) | `add_on_deposit: true` |
| edit | `deposit` | Yes | — (omitted) |
| edit | `deposit` | No | `add_on_deposit: false` |
| edit | `order` | No | — (omitted) |
| edit | `order` | Yes | `add_on_deposit: true` |
| edit (`legacy`) | `not_reported` | (no control) | — (omitted); other fields as today |
| edit (`unknown`) | `not_reported` / `unrecognised` | (no control) | nothing is sent (read-only, no Save) |
| edit | load failed | (no Save) | nothing is sent |

`charge_type` keeps its own rule (`feeChargeTypePayload`: always on create; on edit only when changed). All other
fields are sent as today.

## 6. Save confirmation (`confirmDepositSave`)

Applies only to a 2xx reply. `expected`:
- the chosen value, if the flag was sent;
- else, on a `confirmed` edit, `loadedFlag`;
- on a `legacy` edit, "not reported".

An `unknown` edit never saves (§3a), so it has no row here.

| # | Case | Reply flag | Outcome | User sees |
|---|---|---|---|---|
| C1 | expected = deposit (create or edit) | deposit | `confirmed` | normal success |
| C2 | expected = deposit | order | `mismatch` | "Fee created — deposit setting not confirmed" / "Changes saved — deposit setting not confirmed": the server reports it as part of the order total; don't create it again; review it in the list |
| C3 | expected = deposit | not reported / unrecognised | `not_confirmed` | as C2, "the server didn't confirm it is added on the deposit" |
| C4 | create order fee, support `supported` | order | `confirmed` | normal success |
| C5 | create order fee, support `supported` | not reported / unrecognised | `not_confirmed` | as C2 (a server with the column always returns the key) |
| C6 | create order fee, support `unsupported` / `unknown` | not reported | `confirmed` | normal success (legacy-compatible; list shows "Not reported") |
| C7 | create order fee, support `unsupported` / `unknown` | order | `confirmed` | normal success |
| C8 | create order fee, support `unsupported` / `unknown` | deposit / unrecognised | `mismatch` / `not_confirmed` | as C2 |
| C9 | `confirmed` edit, expected = order | order | `confirmed` | normal success |
| C10 | `confirmed` edit, expected = x | the other confirmed value | `mismatch` | as C2 |
| C11 | `confirmed` edit, expected = x | not reported / unrecognised | `not_confirmed` | as C2 |
| C12 | `legacy` edit | not reported | `confirmed` | normal success |
| C13 | `legacy` edit | deposit / order / unrecognised | `not_confirmed` | as C2 ("the server now reports a deposit setting; review it") |

In every case the list is marked stale. When the session owner is current (§8), the form closes after the alert. An
unconfirmed result is never shown as a failure, and never offers "try again".

**Not a 2xx** (FR-011a, FR-009):

| Result | Create | Edit |
|---|---|---|
| 4xx with a body (403, 404, 422) | Definite failure: message shown, input kept, Save enabled | Same |
| Transport error / timeout (`ApiError` status 0), or any 5xx (`isUnknownSaveOutcome`: the server may have applied the change before failing) | `phase = outcome_unknown`: Save disabled, "We couldn't confirm whether this fee was created. It may already exist — check Fee Supports before creating it again.", "Go to Fee Supports" | Warning "We couldn't confirm the save — check Fee Supports" with "Go to Fee Supports"; form stays editable (a repeated PUT can't create a duplicate) |
| Session ended while in flight | `phase = session_ended` with the unknown-outcome text | Same |

The decision is `feeReplyOutcome(owner, view, status)` in `feeMutationOwner.ts` (R5): `stale` (session ended — only
`markFeeSupportsStale()`), `success` (2xx), `unknown` (status 0 or ≥ 500), `rejected` (4xx). The form, the status
switch and Delete all use it. List actions with an unknown outcome (R5):

| Action | Unknown outcome |
|---|---|
| Status switch | No revert and no retry; the list reloads; "Status change not confirmed — … check this fee before changing it again." |
| Delete | No retry; the list reloads and the detail sheet closes; "Delete not confirmed — … check it before trying again." |

A 4xx on either is a definite refusal: the toggle reverts and the server's message is shown.

## 7. Authorization matrix (`canManageFees`, Q3-A)

| Current session role | Read list, filters, detail, CSV | New / empty-state create / Pricing hub quick link | Edit, Delete, status switch | `/pricing/create-fee-support[?id]` | Backend on mutation |
|---|---|---|---|---|---|
| `company_admin` | yes | shown | shown | form | allowed (own company) |
| `company_admin` PIN-narrowed by a terminal ceiling (stored role = effective role, e.g. `location_manager`) | yes | hidden | hidden; status read-only | blocked screen | 403 |
| `location_manager` | yes | hidden | hidden | blocked screen | 403 |
| `attendant` | yes | hidden | hidden | blocked screen | 403 |
| `admin` (not in Mobile `UserRole`) | yes | hidden | hidden | blocked screen | **allowed** (documented discrepancy, KL-PRICE-014) |
| null / unknown | yes (if the list loads) | hidden | hidden | blocked screen | 403 or 401 |

The read-only note "Only company admins can add or change fees." shows on the list whenever the capability is absent.
For a company admin, an unresolved row (§3b) additionally has no status switch and no Delete.

## 8. Session ownership (`feeMutationOwner`, F2)

```text
SessionOwner { sessionEpoch: number, lockEpoch: number, token: string, userId: number, companyId: number | null }
SessionView  { sessionEpoch, lockEpoch, token: string | null, userId: number | null, companyId, locked: boolean }
```

- `sessionEpoch` comes from `session.ts`: incremented by every `setSession` and `clearSession`.
- `lockEpoch` comes from `terminalStore.ts`: incremented each time the terminal locks.
- The owner is captured when a mutation starts, a confirmation opens, a record load or probe starts, or a form mounts.
- `isOwnerCurrent(owner, view)` = `view.sessionEpoch === owner.sessionEpoch && view.lockEpoch === owner.lockEpoch &&
  view.token === owner.token && view.token !== null && view.userId === owner.userId &&
  view.companyId === owner.companyId && !view.locked`.
- `canConfirm(owner, view, capable)` = `isOwnerCurrent(owner, view) && capable`.

### 8.1 Reply handling

| Situation when the reply arrives | Owner current? | Allowed effects |
|---|---|---|
| Nothing changed | yes | As designed: alerts, close form, reconcile toggle, drop deleted row |
| Terminal locked now | no | `markFeeSupportsStale()` only |
| Locked and unlocked again — **same** employee (new token, new epochs) | no | `markFeeSupportsStale()` only |
| Different employee unlocked | no | `markFeeSupportsStale()` only |
| Signed out | no | `markFeeSupportsStale()` only |
| Switched to another account and back (same token, new session epoch) | no | `markFeeSupportsStale()` only |
| Component unmounted | (any) | no React state updates (`mountedRef`); a non-current owner also suppresses alerts |

"Not current" suppresses **all** interface effects: alerts, navigation, form changes, list row changes, and the
optimistic toggle's reconcile or revert. Nothing is retried or replayed.

The reload marker `markFeeSupportsStale()` sets the module cache to `null` and raises a boolean; it holds no record
data. The list cache key is `userId|locationId`, so even a cache written by a late previous-session fetch is never
served to another user, and FR-028's forced reload replaces it for the same user (D2).

### 8.2 Confirmation guard (delete)

| When Delete is pressed in the dialog | Sends? |
|---|---|
| `canConfirm` true | yes |
| Anything else (lock since opened, any unlock, sign-out, switch, capability lost) | no; the dialog closes without effect |

### 8.3 Form lifecycle

| Event while a create/edit form is open | Form |
|---|---|
| Owner stops being current, no save in flight | `phase = session_ended`; reducer, record, support result and input discarded |
| Owner stops being current, save in flight | `phase = session_ended`, with the unknown-outcome text (FR-011a) |
| Later reply for that form | Ignored (owner not current) |
| User presses Back, then reopens | New mount → new owner → fresh load and probe |

### 8.4 Event coverage (lifecycle verified in research R8)

| Event | Mechanism | Fee screens' behaviour |
|---|---|---|
| Idle lock (shared terminal) | `lock`: server revoke, token kept in memory, `setTerminalLocked(true)` → lock epoch +1; new requests held by `api.ts` | Owners end; open forms switch to `session_ended` at once; the detail sheet clears and closes; pending replies suppressed |
| Same employee unlocks | `setSession(newToken)` → session epoch +1, notify; tree stays | List refetches (FR-028); forms stay `session_ended`; old dialogs can't confirm |
| Different employee unlocks | `setSession` → notify; `dismissAll` + `/switch-account` | Screens remount for the new session; late replies suppressed |
| Account switch (including back to a previous account) | `setSession(savedToken)` → session epoch +1 | As above |
| Sign-out / invalidation | `clearSession` → session epoch +1 | As above |
| Location re-sync (`updateSessionUser`) | no notify, role and token preserved, epochs unchanged | Nothing changes |
| Server-side role change without re-login | not visible until the next session | Server 403 shown (FR-018) |

**Behavioural verification (R3, 2026-12-05).** `src/lib/sessionLifecycle.test.ts` drives the real `session.ts`,
`terminalStore.ts`, `sessionEpochs.ts`, `feeSessionReader.ts` and `feeMutationOwner.ts` (native packages replaced by
in-memory stand-ins through `module.registerHooks`, in that test process only) through every row above in the app's
call order, plus late replies, stale delete confirmations, optimistic-toggle rollbacks and a late detail reply.
Mutation check on a scratch copy: removing the `setSession` counter fails 2 tests and removing the lock counter
fails 1. Removing the `clearSession` counter fails none: sign-out also nulls the token, which already ends ownership,
so that call is extra protection; `sessionEpochWiring.test.ts` still pins it.

### 8.5 Detail sheet (R1)

`FeeSupportDetailSheet` reads through `loadOwnedFeeDetail` (`src/lib/pricing/feeDetailLoader.ts`):
- the record and the entity-name lookup use the opening session's token (`captureOwner()`);
- every step checks "latest request and owner current" before any state change, so a late success, failure or names
  reply from an ended session changes nothing — no detail, no error, no loading change;
- the loaded detail is rendered only while its owner is current;
- any session-epoch or lock change disowns the request, clears the sheet and closes it; reopening loads afresh, so an
  unlock — even by the same employee — never restores the old detail. The list screen also closes it on lock.
## 9. Venue booking fee (removed)

| Item | Before | After |
|---|---|---|
| `locations.booking_fee_percent` | Read via `GET /api/booking-fee`, written via `PUT /api/locations/{id}` | Not read, not written, not typed |
| Edit Location "Booking fee (%)" | Company admins | Removed |
| `payments.booking_fee` | Read for display, refunds, voids, receipts, accounting | Unchanged |
| `payments.booking_fee_lines` | Not read | Not read (Q6-A) |

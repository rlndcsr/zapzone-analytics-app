# Feature Specification: Payment Receipt Number and Duplicate Payment Handling (WS5)

**Feature Branch**: None created. Spec directory `005-payment-receipt-number`. Creating a branch was not authorised,
and no `before_specify` hook is registered (`.specify/extensions.yml` does not exist).

**Created**: 2026-12-01 | **Status**: Approved 2026-12-01 with the final refinements for F1–F6, then implemented,
reviewed and committed (`d4964e9`). See [plan.md](plan.md) for the verification status, and
[Testing and quality §4.1](../../docs/architecture/testing-and-quality.md) for the status at closeout (2026-12-02). No
`[NEEDS CLARIFICATION]` markers remain.

**Track**: Full SDD. The work changes what staff are told about recorded money, the request bodies of six
payment-recording flows, and their failure handling.

**Input**: Developer brief "WS5: Receipt Number and Duplicate Payment Handling", then the "WS5 — Final Plan
Refinements" brief. Approved decision **D3**: only the six existing Mobile flows that call `POST /api/payments`.

This specification authorises no Web Admin, Backend, dependency, native, release or Spec Kit change, and no live or
sandbox transaction.

## Clarifications

### Session 2026-12-01

- **Q1 = A.** Partial success is reported only. There is no recovery or retry action.
- **Q2 = A.** Receipt Number appears in the Payments detail, table, CSV and Mobile search. Search is an approved
  enhancement beyond Web.
- **Q3 = A.** A confirmed matching existing payment is distinguished from a newly recorded one: "A matching payment
  already exists. No new payment was added."
- **Approved**:
  - Receipt # is visible by default.
  - Deleted Payments is unchanged.
  - The redacted diagnostic wording is "Duplicate receipt refused".
  - Unknown-outcome marks are session-only.
  - There are four shared modules (`receiptNumber.ts`, `recordingOutcome.ts`, `recordingGuard.ts`,
    `reportRedaction.ts`).
  - Ticket-order reload errors are separated from the recording outcome.
- **Final refinements F1–F6** are applied as FR-005a (F1), FR-005b (F2), FR-008 and FR-010 (F3), FR-012 (F4), FR-013a
  (F5), and FR-007, FR-009, FR-011, FR-015 and FR-016 (F6).
- **Final verification (2026-12-01, R1–R6)**:
  - New versus matching existing comes from the HTTP status (201 or 200) via an opt-in `onSuccessStatus` on
    `apiRequest`, never from the message.
  - Marks clear only on an acknowledged, confirmed **new** payment.
  - Redacted reports keep only allowlisted field names.
  - The receipt-not-saved copy says not to record the payment again.
  - FR-017 is explicitly approved.
- **Analysis remediation**: when M1's server reply is a matching existing payment, M1 doesn't send its follow-up
  booking update that adds the amount again (FR-017). It would raise `amount_paid` for a payment the server says it
  did not add.

---

## Context and Evidence Baseline

| Repository | Revision | Notes |
|---|---|---|
| Mobile | `main` @ `b738211` | Clean apart from this spec directory before implementation. Ahead of origin by 2 unpushed commits (`9a7387f`, `b738211`), both preserved |
| Web Admin | `zappoint@47b70b1` | Clean |
| Backend | `zapzone-backend@2bbd0fa` | Clean |

All findings come from static source inspection. No real receipt reference was used.

### Verified Backend contract: `POST /api/payments` (`PaymentController::store`)

1. **Route.**
   - `Route::apiResource('payments', …)->middleware('staff')` (`routes/api.php` L628), inside the authenticated group.
   - No throttle middleware applies.
   - `LogApiFailures` (on every API route) logs the response `message` of every response ≥ 400.
2. **Validation** (L159–181).
   - `external_reference`: `nullable|string|max:100`. Laravel counts `max` for strings with `mb_strlen` (Unicode code
     points) and checks it on the value **as sent**.
   - After validation the value is `trim()`-med, and empty becomes `null`.
3. **Refusals before any write.**

   | Status | Source | Body |
   |---|---|---|
   | 401 | `bootstrap/app.php` L89 (auth) | `{message:"Unauthenticated.", error:"…"}` |
   | 403 | `EnsureStaff` (three cases); `denyForeignRecord` (`ScopesByAuthUser` L90); `guardCompanyAccess` (L269) | `{success:false, message:<string>}` (and optionally `switch_location_id`) |
   | 422 | `$request->validate` (Laravel default renderer; no custom handler) | `{message:<string>, errors:{<field>:[…]}}` |
   | 422 | order-line guard (L233–251), only for `attraction_purchase` and `event_purchase` payables (not sent by M1–M6) | `{success:false, message}` |
   | 409 | duplicate receipt (L253–266) | `{success:false, message:"Receipt <ref> is already recorded on this booking or purchase (payment #<id>).", error_code:"DUPLICATE_RECEIPT"}` |

4. **Matching existing payment** (L207–231): a `completed` payment on the same payable, with the same `amount` and
   `method`, created within 2 minutes, and with the same `external_reference` (or both null). The reply is
   **200** `{success:true, message:"Payment already exists", data:<existing payment + customer + location>}`.
5. **Created** (L279, L402–406): **201** `{success:true, message:"Payment created successfully", data:<payment>}`.
   - `data` carries `id`, `payable_type`, `payable_id`, `amount` (cast `decimal:2`, so serialised as a string such as
     `"40.00"`), `method`, `status`, and `external_reference` (the trimmed value or `null`).
   - The `external_reference` key is **absent** when the column is missing (the model's `creating` hook unsets it).
6. **After the create**, outside any transaction:
   - a ledger sync or order settle;
   - notifications;
   - an activity log;
   - an email.

   No code after L279 returns a 4xx (no `abort`, `findOrFail`, `validate` or `authorize`), so a **5xx can follow a
   committed row**.
7. **Persistence.**
   - The index on `(location_id, external_reference)` is non-unique, and there is no lock.
   - Comparison is `=` under `utf8mb4_unicode_ci` on MySQL (case- and trailing-space-insensitive). The tests likely
     run on SQLite.
   - Duplicate detection ignores soft-deleted, refunded, voided and failed payments.
8. **Ledger.** `PayableLedger::sync` changes nothing on a payable with no payment rows. `PUT /api/bookings/{id}` stores
   a sent `amount_paid` (`sometimes|numeric|min:0`) as given.

### Web Admin `47b70b1`

- **Field.**
  - Label "Receipt Number (Optional)", `maxLength={100}`, placeholder "From the card terminal or register receipt".
  - Sent when trimmed non-empty and in-store (Check-in, Space Schedule and the Attendant Dashboard also send it for
    `card`).
- **Errors.** The server message is shown only for `DUPLICATE_RECEIPT`, and the modal keeps the receipt. Onsite
  Booking and Manual Booking swallow a post-create recording failure.
- **Display.** A sortable, exportable "Receipt #" column, visible by default, with a raw CSV value; "Receipt Number"
  in View Payment. Web search excludes the receipt number.

### Mobile `b738211`: the six flows (no seventh found)

| # | Flow (screen → service) | Payable | When it records | Guard against repeat taps | Failure handling at `b738211` |
|---|---|---|---|---|---|
| M1 | Process Payment sheet (`ProcessPaymentSheet.tsx`; from Bookings `$` and `BookingDetailSheet`) → `recordBookingPayment` | booking | On submit, then a status `PUT` (`amountPaid + value`) | `saving` state only | Any recording error → "Payment failed" |
| M2 | Check-in Add Payment (`check-in.tsx` → `useBookingCheckIn.ts`) → `recordBookingPayment` | booking | On submit, then a detail re-read | `paying` state (stale closure); the sheet is dismissable mid-request | "Payment failed" |
| M3 | Create Booking, in-store (`create-booking.tsx`) | new booking | After `createBooking` | `submitLockRef` + 3 s | **Swallowed** → "Booking created" |
| M4 | Manual Booking, in-store (`manual-booking.tsx`) | new booking | After `createBooking` | `submitLockRef` + 3 s | **Swallowed** → "Booking created/recorded" |
| M5 | Create Purchase, order cash leg (`attractions/create-purchase.tsx`) → `recordPayment` | new ticket_order | After order creation | `submitLockRef` + 3 s | "…Record it against the order from Payments" (no such action) |
| M6 | Ticket order "Record payment" (`attractions/order-details.tsx`) → `recordPayment` | ticket_order | After a confirmation dialog | `acting` set after confirm (so two dialogs can open) | "Payment failed"; **`load()` inside the same try** |

**Shared behaviour** (`lib/api.ts`):

- Timeout or network failure → `ApiError(status 0)`.
- A 2xx with an unparseable body → `null`.
- A 401 → teardown, and the request never settles.
- **`reportClientError` receives `data.message` for every non-2xx** at one call site. `/api/client-errors` is logged
  by the Backend.
- The global 409 `BLOCKED_PERIOD` and 422 `change_reason` handlers don't apply to this endpoint and log nothing.

**Payments.**

- `fetchPayments` loads every page up to its page cap; search, filters and the CSV work on the loaded rows.
- The mapper drops `external_reference`.
- Deleted Payments has its own table.
- The existing Feature 002 `createSingleFlight` (`lib/singleFlight.ts`) is a synchronous, owner-scoped, ticketed lock,
  and is reusable as is.

---

## Recording Outcomes

| # | Outcome | Evidence (F1/F2) | What staff are told | Money |
|---|---|---|---|---|
| 1 | **Recorded** | Resolved with HTTP **201** (new) or **200** (matching existing) — reported by `apiRequest`'s `onSuccessStatus` — and the body is an object with `success === true` and a `data` object with a positive integer `id`. Each of `data.payable_type`, `payable_id`, `amount` (±0.005), `method` and `status` (`completed`), when present and non-null, must match the request. `data.external_reference`, when a non-empty string, must equal the sent receipt (trimmed, case-insensitive), and must not exist when none was sent. Any other or missing status, or a message that contradicts the status (201 + "Payment already exists", 200 + "Payment created successfully"), is unknown | The flow's success copy. A **matching existing payment** (status 200, whatever the wording) → "A matching payment already exists. No new payment was added." Receipt sent but `data.external_reference` absent, null or blank → "The payment is recorded, but its receipt number wasn't saved with it. Don't record the payment again to add the receipt number." | Collected and recorded |
| 2 | **Rejected** | 403 with `{success:false, message:string}`, **or** 422 with `{message:string, errors:<non-empty object>}` | "Payment not recorded", the server's reason, and that the money collected is unaffected | Collected, not recorded |
| 2a | **Rejected: duplicate receipt** | 409 with top-level `error_code === "DUPLICATE_RECEIPT"` | "Receipt already recorded", the server's reason, and an instruction to check the existing payment. Never "recorded" | Collected; the earlier payment needs checking |
| 3 | **Unknown** | Everything else: status 0, any 5xx, other statuses, 403 or 422 without the verified body, a 409 without that code, a non-`ApiError` throw, or a resolved reply that fails outcome 1 | "Payment status unknown": verify the record's payments before recording again | Collected; record unconfirmed |
| 4 | **Record created, payment not recorded or confirmed** | M3, M4 or M5 after a successful create with outcome 2, 2a or 3 | The reference, the amount, what happened, and what to do (FR-011) | Collected; record missing or unconfirmed |
| 5 | Charge processed, recording unconfirmed | Not reachable in M1–M6 | n/a; card handling is unchanged | n/a |

**Guard results (F3)** send no request:
- **Blocked**: another recording for the same record and session is in flight.
- **Needs acknowledgement**: the record has an unconfirmed mark, and the attempt was not acknowledged.
- **Stale**: the session changed before the reply; nothing is shown and nothing is recorded in the registry.

A 401 keeps today's global handling.

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Record a counter payment with its receipt number (Priority: P1)

**Independent Test**: in each of M1–M6, enter a receipt number and inspect the body. Blank, hidden or over-limit values
behave as specified.

**Acceptance Scenarios**:

1. **Given** "  R-1042 " in any of M1–M6, **Then** the body carries `external_reference: "R-1042"`, and is otherwise
   identical to the frozen `b738211` body for that flow.
2. **Given** a blank or whitespace-only value, **Then** the key is absent, and the body equals the frozen body.
3. **Given** more than 100 Unicode code points after trimming, **Then** the field shows an inline error, submission is
   refused with that reason, and **nothing is truncated or sent**.
   - Leading or trailing spaces beyond the limit are fine, provided the trimmed value is at most 100.
   - Astral characters such as emoji count once each.
4. **Given** M3, M4 or M5 with the method switched away from in-store (or nothing collected), **Then** the field is
   hidden, and a previously typed value is **never sent**.
5. **Given** a confirmed recording in M1, M2 or M6, **Then** the field is cleared. Opening a form for a new payment or
   another record starts empty.
6. **Given** a 200 reply that satisfies outcome 1, **Then** staff see "A matching payment already exists. No new
   payment was added.", whatever the reply's wording (final verification R1).
   - The status, not the message, tells new from existing, so a reworded Backend message can never make an existing
     payment count as new.
   - Payment ids are never parsed from messages.
7. **Given** a receipt was sent and the confirmed `data` has no non-empty `external_reference`, **Then** the success
   copy adds "The payment is recorded, but its receipt number wasn't saved with it. Don't record the payment again to
   add the receipt number." Not a failure, and no new recording is suggested (R6).

### User Story 2 - A rejected or duplicate receipt never reads as success (Priority: P1)

**Independent Test**: simulate 409 `DUPLICATE_RECEIPT`, 409 without a code, 403 and 422 (with and without the
verified bodies) in M1, M2 and M6.

**Acceptance Scenarios**:

1. **Given** 409 `DUPLICATE_RECEIPT` in M1, M2 or M6, **Then**:
   - staff see "Receipt already recorded" with the server's explanation;
   - the form or field keeps every value;
   - nothing is retried or altered;
   - nothing says the payment was recorded.
2. **Given** a 403 or 422 with the verified body, **Then** staff see "Payment not recorded" with the reason, and the
   values are kept.
3. **Given** a 403 or 422 whose body doesn't match, or a 409 without `DUPLICATE_RECEIPT`, **Then** the outcome is
   unknown.
4. **Given** any rejection, **Then** no copy says "failed", "declined" or "not charged", or that no money was
   collected, and none suggests repeating a checkout.

### User Story 3 - Unknown outcomes are reported and protected (Priority: P1)

**Independent Test**: simulate status 0, 500, 504, a `null` 2xx and contradictory 2xx bodies, then attempt further
recordings for the same and for other records.

**Acceptance Scenarios**:

1. **Given** an unknown outcome in M1, M2 or M6, **Then**:
   - staff see "Payment status unknown";
   - the values are kept;
   - the record's authoritative data is refreshed where the screen has a refresh (M1 `onProcessed`, M2 detail re-read,
     M6 `load()`), or marked stale (M3, M4, M5).
2. **Given** an unknown outcome for a record, **When** a later attempt for that record starts from any of M1, M2 or M6
   in the same session, **Then**:
   - staff must first acknowledge "An earlier payment of $X on this booking/order could not be confirmed and may
     already be recorded. Verify its payments before recording another payment.";
   - Cancel sends nothing.
3. **Given** a refresh that fails, or that shows no change, **Then** the mark stays.
   - Finding a matching payment, while browsing or as a 200 reply, never clears it, and neither does the
     acknowledgement alone, a later rejection, duplicate refusal or unknown outcome (the original mark is kept).
   - Only an acknowledged later attempt that the server confirms created a **new** payment (201) drops it. That
     means the warning has done its job; it never claims the earlier payment was reconciled (final verification
     R3).
4. **Given** a recording in flight for a record, **When** a second attempt for the same record starts from any flow in
   the same session, **Then** it is refused and no request is sent. Different records, including a booking and an
   order with the same numeric id, are independent.
5. **Given** a reply that arrives after a sign-out or account switch, **Then**:
   - it changes no registry state and shows nothing;
   - it can't release a lock held by the newer session.
6. **Given** a sign-out, an account switch or an app restart, **Then** marks don't carry over (documented
   limitation).

### User Story 4 - Created records without a recorded payment are never plain success (Priority: P1)

**Independent Test**: after a successful create in M3, M4 and M5, force the recording to each non-recorded outcome.

**Acceptance Scenarios**:

1. **Given** a rejection, **Then** staff see "<Booking|Order> created, payment not recorded" with the reference, the
   amount and the reason.
   - The copy says the money collected is unaffected.
   - **M3/M4**: the booking may show the amount as paid with no payment record, so an administrator should reconcile
     it.
   - **M5**: record it with the order's Record payment action, or ask an administrator to reconcile it.
2. **Given** a duplicate rejection, **Then** staff see "<…> created, payment not added", with the reason and an
   instruction to verify the record's payments before any further action.
3. **Given** an unknown outcome, **Then** staff see "<…> created, payment not confirmed": verify its payments before
   any further action, and don't record it again until checked. The record is marked unconfirmed (Story 3 AS2).
4. **Given** any of these, **Then**:
   - the create is neither retried nor rolled back, and no new recovery or retry action exists;
   - every post-create step still runs;
   - key rotation and navigation behave as after a success;
   - the warning is the screen's final, non-dismissable-by-accident alert, and leaving happens only from its button;
   - it never suggests repeating the checkout.
5. **Given** a matching existing payment, **Then** the success copy adds "A matching payment already exists. No new
   payment was added."

### User Story 5 - The receipt number is visible, searchable and exportable (Priority: P2)

**Acceptance Scenarios**:

1. The payment detail shows "Receipt Number" when present; historical payments without one show no row.
2. The Payments table has a "Receipt #" column, visible by default; an empty value shows "—". Deleted Payments is
   unchanged.
3. Payments search matches a receipt number case-insensitively within the **loaded** rows (all pages up to the
   existing page cap). Every existing search, filter and scope behaves as before.
4. The CSV adds a "Receipt #" column after "Transaction".
   - A value whose first character is a tab or carriage return, or whose first character after any leading
     whitespace or control characters is `=`, `+`, `-` or `@`, gets a leading apostrophe **in the export only**.
   - Every cell keeps today's quoting (commas, quotes and line breaks are escaped).
   - API data, the detail, the table and search show the original value.
5. A non-string, empty or whitespace-only server value is absent.

### Edge Cases

- **Cross-record reuse, case and spacing differences, receipts reused after a reversal, and two-device concurrency**
  are Backend behaviours. Mobile adds no check (KL-PAYMENT-011, KL-PAYMENT-012).
- **Unmigrated server**: the receipt is dropped (Story 1 AS7), and a 5xx from the duplicate query is unknown.
- **401**: global teardown; marks belong to the session.
- **The global 409/422 resend handlers** (`BLOCKED_PERIOD`, `change_reason`) never match this endpoint's replies, so no
  automatic resend can occur.
- **Feature 002** refund, void and restore behaviour and their own single-flight instances are untouched.

---

## Requirements *(mandatory)*

### Functional Requirements

**Receipt input and request integrity**

- **FR-001**: M1–M6 MUST offer an optional field:
  - label "Receipt Number (Optional)";
  - placeholder "From the card terminal or register receipt";
  - no auto-correct and no capitalisation;
  - **no input truncation**.

  It MUST be shown only per the Input Placement table.
- **FR-002**: The value MUST be trimmed (JavaScript `trim`).
  - Empty after trimming → the key is omitted.
  - More than 100 Unicode code points after trimming → an inline error, and submission refused before **any** request,
    including M3/M4/M5's create.
  - Otherwise, the value MUST be sent as `external_reference` only when the field is shown at submission.
- **FR-003**: With no receipt, every body MUST equal the frozen `b738211` body for that flow. That covers the amounts,
  method, status, notes, ids, ordering, fees and discounts, create bodies, checkout keys, authorisation and gateway
  calls. No recording request MAY be added, retried or reordered.
- **FR-004**: No other endpoint MAY carry the receipt.

**Outcome classification (F1, F2)**

- **FR-005**: Each recording result MUST map to exactly one outcome or guard result.
- **FR-005a (F1)**: Outcome 1 MUST require exactly the evidence in the Recording Outcomes table: the status (201 or
  200) **and** the verified body. Status alone, message text and identifiers parsed from text MUST NOT establish
  success. New versus matching existing MUST be decided by the status (201 or 200), never by the message. A missing
  or unexpected status, or a contradictory, malformed or incomplete reply, MUST be unknown.
- **FR-005b (F2)**: Rejection MUST be limited to the source-verified status **and** body shapes in the table (403,
  422, 409 `DUPLICATE_RECEIPT`). Everything else MUST be unknown. Message text MUST NOT decide classification.

**Presentation**

- **FR-006**: No outcome 2, 2a, 3 or 4 copy MAY say "failed", "declined" or "not charged", say that no money was
  collected, or suggest repeating a checkout. A duplicate MUST NOT be presented as this payment's confirmation.
- **FR-007 (F6)**: After outcomes 2, 2a and 3, M1, M2 and M6 MUST keep the amount, notes and receipt. Nothing MAY be
  retried, and the receipt MUST NOT be altered. M1's amount MUST NOT be re-seeded by a refresh once a submission has
  been attempted since the sheet opened.

**Single-flight and unknown-outcome protection (F3)**

- **FR-008**: All six flows MUST record through one shared guard.
  - Its synchronous lock is keyed by `payable_type:payable_id` (a booking and an order can't collide) and owned by the
    session token.
  - It reuses Feature 002's `createSingleFlight` as a separate instance, whose ticket rule stops an older attempt from
    releasing a newer lock.
  - Each screen also holds a synchronous ref from tap to outcome. M6 MUST NOT open a second confirmation dialog.
- **FR-010**: An unknown outcome MUST set a session-scoped mark `{amount, at}` on the record. It never holds a receipt
  and is never persisted.
  - A later attempt on a marked record MUST require explicit acknowledgement; without it, no request is sent.
  - Only an acknowledged attempt that confirms a **new** payment (outcome 1, not matching existing) clears the mark.
    Refreshes, the acknowledgement alone, rejections, duplicates, matching-payment replies, blocked or stale results,
    and browsing never clear it. A later unknown keeps the original mark.
  - A reply that completes after the session changed MUST be **stale**: nothing is shown and no registry state changes.
  - After outcomes 2, 2a and 3, the record's data MUST be refreshed or marked stale.

**Form lifecycle and partial success (F6)**

- **FR-009**: A form MUST NOT be dismissable while its recording is in flight; M2 gains this guard. An outcome MUST
  still be reported if the screen is left.
- **FR-011**: M3, M4 and M5 MUST report outcome 4 as described in Story 4. There is no retry or recovery action; the
  record is never rolled back; post-create steps, key rotation and navigation behave as on success.
- **FR-015**: A failure in a step after a confirmed recording (M1's PUT, M2's re-read, M6's reload) MUST NOT change
  the recording outcome. M6's reload MUST run outside the recording's error handling.
- **FR-016**: M6's dialog MUST show the exact amount and receipt that will be sent. Both are captured when the dialog
  opens, and the request uses those captured values.
- **FR-017**: When M1's reply is a matching existing payment, the follow-up booking update MUST NOT be sent. The
  server reports that no new payment was added, so adding the amount to `amount_paid` would overstate it. The booking
  is refreshed instead.

**Privacy (F4)**

- **FR-012**: The receipt reference MUST NOT reach client error reports, console or debug output, persistent storage,
  the guard registry or payment notes.
  - Both recording services MUST mark their requests so that any non-2xx report carries only the status and
    validation field names from a fixed allowlist (the endpoint's own request fields). Duplicates carry "Duplicate
    receipt refused". No server-chosen error code or key is ever repeated, whatever its shape (final verification
    R4).
  - Every other request's reporting, and 401 handling, MUST be unchanged, except that a `DUPLICATE_RECEIPT` body on
    any request is reported as "Duplicate receipt refused".
  - No regular-expression scrubbing of values MAY be relied on.
  - The Backend's `LogApiFailures` exposure is recorded (KL-SEC-008) and not changed.

**Display (Q2, F5)**

- **FR-013**: The Payments mapper MUST carry `receiptNumber` (absent when not a non-empty string). Payments MUST show
  it in the detail and in a default-visible table column, and MUST search it within the loaded rows. The CSV MUST add
  a "Receipt #" column.
- **FR-013a (F5)**: The CSV "Receipt #" cell MUST be neutralised per Story 5 AS4 before the existing quoting. The
  existing quoting MUST be preserved byte for byte for every cell. No other column changes.

**Invariants**

- **FR-014**: Card flows, gateway processing, Feature 002 refund, void and restore behaviour, WS1–WS4, and all
  amounts MUST be unchanged.

### Input Placement

| Flow | Placement | Shown when | Sent when |
|---|---|---|---|
| M1 | Below the amount, above Notes | Always (in-store fixed) | Non-empty |
| M2 | Below "Payment amount" | Always | Non-empty |
| M3 | In the In-Store Payment box, after the amount | in-store and due now > 0 | in-store and amount paid > 0 (the recording condition) |
| M4 | After the Total/Amount Paid row | in-store and amount paid > 0 | in-store and paid now > 0 (the recording condition) |
| M5 | After Amount Paid | order mode and in-store | order mode and in-store (the recording condition) |
| M6 | Above the action row | Record payment is offered | Captured when the dialog opens |

### Key Entities

- **Receipt number**: optional, trimmed, at most 100 code points; server field `external_reference`.
- **Recording outcome**: recorded (matched existing / receipt not saved), rejected, duplicate or unknown, plus the
  guard results blocked, needs-acknowledgement and stale.
- **Unconfirmed mark**: `{amount, at}` for one `payable_type:payable_id`, owned by the session token. In memory only.

---

## Success Criteria *(mandatory)*

- **SC-001**: For all six flows, a receipt-less body equals its frozen `b738211` body (deep equality and key order),
  and a valid shown receipt adds only `external_reference`.
- **SC-002**: Every fixture reply in the quickstart matrix maps to its specified outcome (100%).
- **SC-003**: No non-recorded copy contains "failed", "declined", "not charged" or "try again".
- **SC-004**: M3 and M4 never end with plain success copy when the recording isn't outcome 1.
- **SC-005**: No receipt reaches a report message, the registry or notes. Every report for an unmarked request is
  unchanged.
- **SC-006**: A second attempt that is blocked, or needs acknowledgement and isn't acknowledged, sends nothing. Stale
  replies change nothing.
- **SC-007**: Every formula-leading receipt produces a quoted CSV cell beginning with an apostrophe, and every other
  cell is byte-identical.
- **SC-008** *(integration, pending)*: a Mobile receipt appears in Web's Receipt #; a repeat after 2 minutes gives
  `DUPLICATE_RECEIPT`, and one within 2 minutes gives the matching-payment copy.

---

## Out of Scope

- In-sale attraction and event payments (D3).
- Card flows and Feature 002.
- Deleted Payments.
- Any Backend change.
- Recovery or retry actions.
- CSV neutralisation of other columns.
- Server-side search.
- WS2 Phase 2 and WS6.

## Documentation and Known Limitations

KL ids available at `b738211`: KL-PAYMENT ≤ 010 and KL-SEC ≤ 006 are taken. BR-PAYMENT ≤ 010 is taken. New:

- **KL-PAYMENT-011**: duplicate-receipt concurrency (no unique constraint or lock).
- **KL-PAYMENT-012**: per-record duplicate scope; reversed or deleted payments don't count; collation differences.
- **KL-PAYMENT-013**: the two-minute matching-payment window merges genuine repeats.
- **KL-PAYMENT-014**: non-atomic recording and ledger update (a 5xx after a commit); an unmigrated server drops the
  reference.
- **KL-PAYMENT-015**: bookings created "paid" without a payment row can't be recorded later once nothing is
  outstanding. Web still swallows the failure.
- **KL-PAYMENT-016**: embedded in-sale payments can't carry a receipt (D3).
- **KL-PAYMENT-017**: unknown-outcome protection is session-only and per device.
- **KL-SEC-007**: client error reports forward server messages for unmarked requests.
- **KL-SEC-008**: the Backend's `LogApiFailures` logs the duplicate message, including the receipt.
- **KL-SEC-009**: the CSV neutralises only Receipt #.

BR-PAYMENT-011 covers receipt rules and BR-PAYMENT-012 covers outcome classification and protection. The feature docs
for Payments, Bookings and Attractions/Check-in are updated.

## Assumptions

- Backend `2bbd0fa`, with its migration, is deployed. Older servers (source-assessed, not runtime-verified):
  - **Pre-`2bbd0fa` code** ignores the unvalidated key and still answers 201. The payment is recorded, with
    "receipt not saved" (Story 1 AS7). The 201/200 statuses are unchanged back to `5ef2c4c`.
  - **`2bbd0fa` code on an unmigrated database** fails the duplicate query with a 500 before writing anything. That is
    shown as "status unknown", which is the conservative direction.
- Money is collected at the counter before submission in all six flows.
- The server's duplicate message is fit to show to signed-in staff (Web shows it).

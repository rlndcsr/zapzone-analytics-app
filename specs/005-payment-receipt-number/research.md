# Research: Payment Receipt Number and Duplicate Payment Handling (WS5)

Static source inspection only: Mobile `b738211`, Web `47b70b1`, Backend `2bbd0fa`. No live or sandbox request was
made.

## R1 — The confirmed-success contract (F1)

- **Evidence.** Both success replies carry `success: true`, a human `message`, and `data` set to the payment model:
  - L227–230 returns 200 with the existing row, plus its customer and location.
  - L402–406 returns 201 with the created model.

  The model serialises:
  - `id`, `payable_type`, `payable_id`, `method` and `status`;
  - `amount`, cast `decimal:2`, so it arrives as a string such as `"40.00"`;
  - `external_reference`: the trimmed value or `null`, and **absent** when the column is missing (`Payment.php`
    L33–37 unsets it).
- **Decision.**
  - **Required**: `success === true`, a `data` object, and `data.id` as a positive safe integer (number, or a string
    of digits).
  - **Checked when present and non-null**:
    - `payable_type` equals the value sent;
    - `payable_id` numerically equals the value sent;
    - `amount` within half a cent of the value sent;
    - `method` equals the value sent;
    - `status === "completed"`;
    - `external_reference`, when it is a non-empty string, equals the sent receipt (trimmed, case-insensitive, per the
      MySQL collation), and is not present when none was sent.
  - Anything else that resolved is **unknown**.
  - **New vs existing comes from the HTTP status** (final verification R1). `apiRequest` resolves only the body, so
    an opt-in `onSuccessStatus` callback reports the 2xx status. 201 is new and 200 is matching existing; the
    contract has been unchanged since `5ef2c4c`.
    - Any other or missing status is unknown, and so is a message contradicting the status.
    - The message never decides, so a reworded "Payment already exists" can't make an existing payment count as new
      and be added to a booking's amount paid again (`addsNewPayment`).
  - `receiptNotSaved` is set when a receipt was sent and `data.external_reference` is absent, null or blank.
- **Rejected alternatives.**
  - Trusting any 2xx: `apiRequest` resolves an unparseable 2xx as `null`.
  - Requiring the 201 status: the 200 reply is a genuine confirmed state, and `apiRequest` doesn't expose the status.
  - Parsing ids from messages: forbidden.

## R2 — Verified pre-write rejections (F2)

| Status | Required body | Sources (all before L279) |
|---|---|---|
| 403 | object, `success === false`, string `message` | `EnsureStaff` (3 branches); `denyForeignRecord` (both branches); `guardCompanyAccess` |
| 422 | object, string `message`, non-empty object `errors` | `$request->validate`, rendered by Laravel's default (`bootstrap/app.php` renders only `AuthenticationException`) |
| 409 | top-level `error_code === "DUPLICATE_RECEIPT"` | L253–266 |

- The order-line 422 (`{success:false, message}` with no `errors`) applies only to purchase payables, which M1–M6
  never send. It is unknown if ever seen.
- A 401 never reaches a caller (`apiRequest` tears down and never settles); if it did, it would be unknown.
- No code after L279 can produce a 4xx. Everything not in the table is **unknown**.

## R3 — Single-flight and marks (F3)

- **Reuse.** `lib/singleFlight.ts` `createSingleFlight()` (Feature 002) already provides:
  - a synchronous lock taken before `fn`;
  - owner scoping, so an older session never blocks a newer one;
  - ticketed release, so an old attempt can't free a newer lock.

  WS5 creates **its own instance** in `recordingGuard.ts`. The refund and restore instances and code are untouched.
- **Keys** are `${payableType}:${payableId}` for positive safe integer ids only: `booking:5` ≠ `ticket_order:5`.
- **Owner** is the session token string. `isOwnerCurrent()` is checked when the reply arrives. If the session
  changed, the result is `stale`: no mark change and no UI. The lock release is still ticket-safe.
- **Marks**: `Map<key, {owner, amount, at}>`.
  - Readers see only their own owner's mark.
  - Entries from other owners are pruned on the next guarded attempt.
  - An unknown outcome sets the mark.
  - Only an acknowledged attempt that confirms a NEW payment (201) clears it. Rejections, duplicates, matching
    (200) replies, a later unknown (which keeps the original mark) and the acknowledgement alone never do
    (final verification R3).
  - Nothing else clears it: refreshes, blocked or stale results, or matches seen while browsing.
- **Acknowledgement** is enforced by the guard itself. A marked record without `acknowledgedUnconfirmed` returns
  `needsAcknowledgement` without sending. Screens ask first, via a shared `Alert` prompt.
- **Refresh** after non-recorded outcomes: M1 `onProcessed()` (the caller refetches), M2 detail re-read, M6 `load()`;
  M3 and M4 `markBookingsStale()`; M5 `markOrderListsStale()`. These are existing reads; no recording request is
  added.
- **Limits**: per device and per session (KL-PAYMENT-017). This doesn't address Backend concurrency.

## R4 — Error-report privacy (F4)

**Audit.**

| Path | Finding | Action |
|---|---|---|
| `apiRequest` → `reportClientError` | `data.message` for every non-2xx at one call site, sent to `/api/client-errors` and logged server-side | Request option `redactErrorReport`: the report message comes from `clientErrorReportMessage(status, data, redact)` |
| Transport failure report | Fixed text, no body | Unchanged |
| `authDebug` | Method, path and status only | Unchanged |
| `console.warn` (`__DEV__`, transport) | The fetch exception, no body | Unchanged |
| Global error and promise handlers | Report uncaught errors' messages | Not reached: `recordWithGuard` catches every `send` error, and screens don't rethrow |
| Global 409 `BLOCKED_PERIOD` and 422 `change_reason` handlers | Don't log; never match this endpoint | Unchanged |
| Caller catch blocks | No logging | None added |
| Request-body logging | None exists | None added |
| Default payment notes | No receipt | Unchanged |

**Decision.**
- Redacted message for marked requests: `Payment recording refused (status N)`, plus `; fields a, b` listing only
  `errors` keys that are in the endpoint's own validated-field allowlist (`PaymentController::store` rules). Server
  error codes and other keys are never repeated: a shape check alone would let a receipt-shaped code through
  (final verification R4).
- `apiFailureReport` builds the whole payload `apiRequest` sends, so tests can check it end to end with sentinel
  receipts.
- Any request whose body has `error_code === "DUPLICATE_RECEIPT"` reports "Duplicate receipt refused" (safety net).
- Unmarked requests are byte-identical. No value scrubbing is used.

**Backend**: `LogApiFailures` logs the same message server-side (KL-SEC-008). It is unchanged and out of Mobile's
control.

## R5 — CSV safety (F5)

- `csvSafeCell(v)` prefixes `'` when `v` starts with `\t` or `\r`, or when the first character after any run of
  whitespace or control characters (`\s`, U+0000–U+001F, U+007F–U+009F, U+FEFF) is one of `= + - @`.
- The existing per-cell quoting in `payments.tsx` (`"…"` with `"` doubled) moves verbatim into `quoteCsvCell` in
  `receiptNumber.ts`, so it is testable. `payments.tsx` uses it as `esc`, so every other cell's output is
  byte-identical.
- **Limits**: spreadsheet behaviour varies. The apostrophe is visible in some tools, and full-width or other lookalike
  operators aren't covered. Documented under KL-SEC-009.

## R6 — Lifecycle per flow (F6)

| Flow | Reset | Kept after 2, 2a, 3 | Cleared | Dismissal while in flight | Partial success |
|---|---|---|---|---|---|
| M1 | On `[visible, bookingId]`; the amount re-seeds only until the first submission | Amount, notes, receipt | On recorded (the sheet closes) | Blocked (existing) | PUT failure → the existing "Payment recorded…" notice. Matching existing payment → no PUT (FR-017) |
| M2 | `openPayment` | Amount, receipt | On recorded (the sheet closes) | **Blocked (new)** | Re-read failure → the existing notice |
| M3/M4 | Screen state | n/a (the screen pops after the alert) | n/a | Submit lock (existing) | Outcome-4 copy replaces the success copy; everything else is unchanged |
| M5 | Screen state | n/a | n/a | Submit lock (existing) | Outcome-4 copy on the existing early-return path |
| M6 | Screen state | Receipt | On recorded | Dialog ref plus `acting` | `load()` moved after the try (FR-015) |

- **Hidden values.** The "sent when" condition is evaluated at submit time, so a stale value is never serialised.
- **Validation.** Over-limit values are refused before any request, including M3, M4 and M5's create.
- **Account change.** The owner token scopes the guard, and stale replies are inert.

## R7 — Copy (FR-006)

| Outcome | Title | Body |
|---|---|---|
| Rejected | "Payment not recorded" | The reason, then: "This payment was not added. The money you collected is not affected." |
| Duplicate | "Receipt already recorded" | The reason, then: "This payment was not added. Check the {booking's / order's} payments to confirm the earlier payment with this receipt before recording anything else." |
| Unknown | "Payment status unknown" | "The app couldn't confirm whether this payment was recorded. Check the {…} payments before recording it again; it may already be there." |
| Matching existing payment | "Already recorded" | "A matching payment already exists. No new payment was added." |
| Blocked | "Payment in progress" | "A payment for this {…} is already being recorded. Wait for it to finish." |
| Unconfirmed prompt | "Earlier payment unconfirmed" | "An earlier payment of $X on this {…} could not be confirmed and may already be recorded. Verify its payments before recording another payment." Buttons: "Cancel", "Record anyway" |

Outcome 4 (M3, M4, M5) uses "<Booking created | Booking recorded | Order created>, payment <not recorded | not added |
not confirmed>". The body carries the reference, the amount and the next step from spec Story 4.

## R8 — Frozen bodies

- `bookingPaymentBody(params)` holds M1–M4's literal and default-note logic verbatim. `recordBookingPayment` calls it.
- `ticketOrderPaymentBody(input)` holds `{currency, status, ...input}` verbatim. `recordPayment` calls it.
- `orderCashPaymentInput` and `orderVenuePaymentInput` hold M5's and M6's call-site literals verbatim.
- Tests compare each flow's receipt-less body with a frozen copy of the `b738211` literal (deep equality and key
  order).

## R9 — Payments display

- `fetchPayments` loads every page up to `MAX_PAGES`. Search works on the loaded rows only.
- Column visibility is in memory, seeded from `DEFAULT_PAYMENT_COLUMNS`; there are no stored preferences.
- Deleted Payments has its own table and is untouched.

## R10 — Baseline

Measured at `b738211` (2026-12-01):
- `npm test`: 2,295 tests passing;
- `npx tsc --noEmit`: 2 errors, `payments.tsx` L365 and L366;
- lint: 0 errors and 46 warnings, identical line by line to the saved WS3 output.

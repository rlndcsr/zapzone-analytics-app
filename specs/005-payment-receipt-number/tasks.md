# Tasks: Payment Receipt Number and Duplicate Payment Handling (WS5)

**Input**: `specs/005-payment-receipt-number/` ([plan.md](plan.md), [spec.md](spec.md), [research.md](research.md),
[data-model.md](data-model.md), [contracts/payments-recording.md](contracts/payments-recording.md),
[quickstart.md](quickstart.md))

**Tests**: requested (constitution VII; quickstart fixture matrix). They are pure `node --test` tests of the helpers
that the production services and screens call.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no unmet dependency).
- **[Story]**: US1 (receipt input) · US2 (rejection and duplicate) · US3 (unknown and guard) · US4 (created but not
  recorded) · US5 (Payments display).

## Phase 1: Setup

- [x] T001 Baseline at `b738211` (R10): 2,295 tests, 2 `tsc` errors (`payments.tsx` L365/L366), lint 0/46 saved for
  a line-by-line comparison.

## Phase 2: Foundational (blocks every story)

- [x] T002 [P] `src/lib/payments/receiptNumber.ts`. Covers FR-001–FR-003 and FR-013a, data-model `ReceiptNumber.value`,
  `.maxLength`, `.absent`, `.sent`, `.display` and `.csv`. Contents:
  - constants, `receiptNumberLength` (code points), `checkReceiptNumber`, `receiptNumberPayload`, `receiptNumberOf`;
  - `csvSafeCell`, and `quoteCsvCell` (verbatim `esc`);
  - the frozen body builders `bookingPaymentBody`, `ticketOrderPaymentBody`, `orderCashPaymentInput` and
    `orderVenuePaymentInput` (R8).
- [x] T003 [P] `src/lib/payments/recordingOutcome.ts`. Covers FR-005, FR-005a, FR-005b and FR-006, with R1, R2 and
  R7:
  - `classifyRecordingReply` and `classifyRecordingFailure`;
  - `recordingNotice`, `recordedNote`, `createdRecordNotice`, `unconfirmedPromptCopy`, `blockedNotice` and
    `MATCHING_PAYMENT_COPY`.
- [x] T004 `src/lib/payments/recordingGuard.ts`. Covers FR-008 and FR-010, with R3 and data-model `RecordingGuard.flight`
  and `RecordingGuard.marks`:
  - `recordKey`, `unconfirmedRecordingFor`, `recordWithGuard`, `resetRecordingGuard`;
  - its own `createSingleFlight()` instance.

  Depends on T003.
- [x] T005 [P] `src/lib/reportRedaction.ts`. Covers FR-012 and R4: `DUPLICATE_RECEIPT_REPORT` and
  `clientErrorReportMessage`.
- [x] T006 [P] Tests `src/lib/payments/receiptNumber.test.ts`: quickstart rows 1–11, including the frozen `b738211`
  bodies for M1–M6. Covers SC-001 and SC-007.
- [x] T007 [P] Tests `src/lib/payments/recordingOutcome.test.ts`: rows 12–23. Covers SC-002 and SC-003.
- [x] T008 [P] Tests `src/lib/payments/recordingGuard.test.ts`: rows 24–33. Covers SC-006 and SC-005 (registry).
- [x] T009 [P] Tests `src/lib/reportRedaction.test.ts`: rows 34–36. Covers SC-005 (reports).
- [x] T010 `src/lib/api.ts`. Adds the `redactErrorReport` option, threads it through both internal resends, and takes
  the report message from `clientErrorReportMessage` (FR-012). The default path stays byte-identical.

  Depends on T005.
- [x] T011 Services. Depends on T002–T004 and T010.
  - `recordBookingPayment` takes `externalReference`, builds its body with `bookingPaymentBody`, returns the reply body,
    and sets `redactErrorReport`.
  - `recordPayment` builds its body with `ticketOrderPaymentBody`, returns the reply body, and sets
    `redactErrorReport`.
  - New in `paymentsService`: `describeRecordingError` and `recordPaymentGuarded`.
- [x] T012 [P] UI helpers. Covers FR-001 and FR-010.
  - `src/components/ui/ReceiptNumberField.tsx`: no `maxLength`, inline length error.
  - `src/lib/payments/unconfirmedPrompt.ts`: `confirmDespiteUnconfirmed`.

**Checkpoint**: T006–T009 pass before any screen is touched.

## Phase 3: US1 + US2 + US3, standalone recording (M1, M2, M6) 🎯 MVP

Covers FR-001–FR-010, FR-015, FR-016 and FR-017, plus Story 1 AS1–AS3, AS5–AS7; Story 2 AS1–AS4; Story 3 AS1–AS5.

- [x] T013 [US1][US2][US3] M1 `src/components/ui/ProcessPaymentSheet.tsx`:
  - the field (below the amount), reset on `[visible, bookingId]`, `attemptedRef` stops amount re-seeding;
  - an `inFlightRef` lock and the acknowledgement prompt;
  - `recordPaymentGuarded`; recorded → the existing PUT path, except a matching existing payment, which skips the PUT
    (FR-017);
  - non-recorded → the notice, `onProcessed()`, and the sheet stays open;
  - stale → nothing.
- [x] T014 [US1][US2][US3] M2:
  - `src/lib/hooks/useBookingCheckIn.ts`: `addPayment(amount, receipt)` returns the outcome kind; a `payingRef` lock;
    the guard; a re-read after non-stale outcomes; notices.
  - `src/app/check-in.tsx`: the field, reset in `openPayment`, `onClose` ignored while paying, close only on recorded,
    and the success notes.
- [x] T015 [US1][US2][US3] M6 `src/app/attractions/order-details.tsx`:
  - the field above the action row;
  - a `dialogRef`, with the amount and receipt captured and shown in the dialog;
  - the prompt, then the guard;
  - `load()` outside the recording error handling;
  - the field clears on recorded.

## Phase 4: US4, recording after create (M3, M4, M5)

Covers FR-002, FR-008, FR-010, FR-011 and FR-014, plus Story 1 AS4 and Story 4 AS1–AS5.

- [x] T016 [US4][US1] M3 `src/app/bookings/create-booking.tsx`:
  - the field in the In-Store box (in-store and due now > 0), validated before the create;
  - sent only when in-store and the amount paid > 0;
  - `recording` result feeds the final alert (`createdRecordNotice` or success + `recordedNote`).
- [x] T017 [US4][US1] M4 `src/app/bookings/manual-booking.tsx`: as T016, with the "Booking recorded" variant for
  flexible mode.
- [x] T018 [US4][US1] M5 `src/app/attractions/create-purchase.tsx`:
  - the field when order mode and in-store, validated before the order is created;
  - the guarded cash leg; `createdRecordNotice` on the existing early-return path;
  - a matching payment adds the note to the success alert.

## Phase 5: US5, Payments display (Q2, F5)

Covers FR-013 and FR-013a, plus Story 5 AS1–AS5.

- [x] T019 [US5] `src/services/paymentsService.ts`: `RawPayment.external_reference` and
  `PaymentRow.receiptNumber` via `receiptNumberOf`.
- [x] T020 [US5] `src/components/ui/PaymentsTable.tsx`: the `receipt` column (Identifiers, after Transaction) and
  `DEFAULT_PAYMENT_COLUMNS`.
- [x] T021 [US5] `src/app/payments/payments.tsx`: the detail row, the search clause, and the CSV "Receipt #" column via
  `csvSafeCell`, with `esc` set to `quoteCsvCell`.

## Phase 6: Polish and cross-cutting

- [x] T022 Docs. Ids were verified free first.
  - `docs/KNOWN_LIMITATIONS.md`: KL-PAYMENT-011–017 and KL-SEC-007–009.
  - `docs/business-rules/dashboard-administration-analytics-and-payments.md`: BR-PAYMENT-011/012.
  - The feature docs for Payments, Bookings, and Attractions/Check-in.
- [x] T023 Automated verification: focused tests, `npm test`, `npx tsc --noEmit`, `npm run lint` (line by line),
  `git diff --check`, `git diff --stat`, an LF check, and a review of the full diff for scope.
- [ ] T024 Integration I001–I004 and device D001–D007 (quickstart). **Pending**: no authorised non-production
  environment.

## Dependencies

- T002, T003, T005 → T004 and T006–T009 → T010 → T011.
- T012 → T013–T018. T019 → T020 and T021. Everything → T022 and T023.
- US4 depends on the same foundation as US1–US3, but not on Phase 3's screens.

## Parallel examples

- T002, T003 and T005 are independent modules.
- T006–T009 are independent test files.
- T013, T014 and T015 touch different screens, as do T016, T017 and T018.

## Implementation strategy

Foundation and tests first (checkpoint), then the standalone screens (MVP), then the post-create screens, then
Payments, then docs and verification.

## Traceability

| Requirement | Tasks | Tests (quickstart rows) | Pending checks |
|---|---|---|---|
| FR-001/002 (F6), Unicode limit | T002, T012–T018 | 1–5 | D001 |
| FR-003 frozen bodies, M1–M6 | T002, T011 | 10, 11 | I001 |
| FR-005a (F1) | T003 | 12–18 | I003 |
| FR-005b (F2) | T003 | 19–22 | I002 |
| FR-006 copy | T003 | 23 | D005 |
| FR-007, FR-015, FR-016 (F6) | T013–T015 | — (diff review) | D003 |
| FR-008, FR-010 (F3) | T004, T013–T018 | 24–33 | D002, D004, D007 |
| FR-009 | T014 | — | D003 |
| FR-011 (Q1, F6) | T003, T016–T018 | 23 | D005 |
| FR-012 (F4) | T005, T010, T011 | 34–36 | I004 |
| FR-013, FR-013a (Q2, F5) | T002, T019–T021 | 6–9, 37 | D006 |
| FR-014 invariants | all | full `npm test` (refund and restore suites) | — |
| FR-017 | T013 | — (diff review) | I003 |

## Analysis (`/speckit-analyze`, 2026-12-01)

**Pass 1 findings**, all remediated in the artifacts before implementation:

- **A1 (High, integrity).** After a matching existing payment, M1's follow-up PUT would add the amount to
  `amount_paid` again. Remediation: FR-017, T013, and quickstart I003.
- **A2 (Medium).** The plan put CSV escaping inline in `payments.tsx`, so the brief's escaping test was impossible.
  Remediation: `quoteCsvCell` moved verbatim and tested (R5, row 9).
- **A3 (Medium).** The earlier draft used `maxLength={100}`, which silently truncates pasted text and counts UTF-16
  units. Remediation: no `maxLength`, a code-point check, an inline error (FR-001/002, rows 3–4).
- **A4 (Medium).** The earlier draft cleared marks on *any* later confirmed outcome, conflicting with "requires
  explicit acknowledgement". Remediation: only an acknowledged attempt clears (FR-010, rows 27–30).
- **A5 (Medium).** M1's amount re-seeding conflicted with value retention plus refresh. Remediation: `attemptedRef`
  (FR-007).
- **A6 (Low).** The spec claimed Deleted Payments shares `PaymentsTable`. Corrected.
- **A7 (Low).** Report redaction was limited to duplicates. Remediation: request-level marking (FR-012).

**Pass 2**: no critical, high or medium findings. Every FR maps to a task and to a test or a named pending check.
Constitution gates pass. No contract conflict, security concern, architectural change or scope expansion requires
approval.

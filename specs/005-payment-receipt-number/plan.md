# Implementation Plan: Payment Receipt Number and Duplicate Payment Handling (WS5)

**Branch**: none (spec directory `005-payment-receipt-number`; Git stays on `main`) | **Date**: 2026-12-01 |
**Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/005-payment-receipt-number/spec.md`

**Status**: Conditionally approved 2026-12-01, with the final refinements applied. The analysis gate passed (see
[tasks.md](tasks.md) "Analysis").

**Implemented 2026-12-01** (uncommitted, awaiting final review): T001–T023 done; T024 (integration I001–I004, device
D001–D007) pending.
- **Tests**: 2,346 pass (2,295 + 51), then 2,351 after the final verification R1–R6 corrections:
  - success status exposed via `onSuccessStatus` (201 new vs 200 matching);
  - marks cleared only by an acknowledged new payment;
  - allowlisted report fields and the `apiFailureReport` payload;
  - the receipt-not-saved copy;
  - KL-PAYMENT-018 recorded.
- **`tsc`**: the 2 baseline errors only (`payments.tsx`, now L366/L367 after one added import line).
- **Lint**: 0 errors and 46 warnings, identical line by line to the baseline.
- **`git diff --check`**: clean. No edited file has mixed line endings; each kept its working-tree style
  (`core.autocrlf=true`), and the new files are LF.

## Summary

Four approved pure modules in `src/lib` own every decision:

| Module | What it owns |
|---|---|
| `payments/receiptNumber.ts` | Receipt rules, the frozen body builders, the CSV guard and the moved CSV quoting |
| `payments/recordingOutcome.ts` | The F1/F2 classifiers and all the copy |
| `payments/recordingGuard.ts` | The session-scoped guard, built on Feature 002's `createSingleFlight` (F3) |
| `reportRedaction.ts` | The report message (F4) |

Two thin UI helpers avoid six copies of the same code:
- `components/ui/ReceiptNumberField.tsx`: the field and its inline error;
- `lib/payments/unconfirmedPrompt.ts`: the acknowledgement `Alert` as a promise.

The services build bodies through the frozen builders and mark their requests for report redaction. The six screens
record through `recordPaymentGuarded` and show the copy the helpers return.

## Technical Context

- **Language/Version**: TypeScript (Expo SDK 55, React Native). Unchanged.
- **Dependencies**: existing only.
- **Storage**: none persisted. The guard is module memory owned by the session token, and never holds a receipt.
- **Testing**: `node --test` on pure `src/lib` modules, plus `tsc` and lint. Services, `lib/api.ts` and screens can't
  load under `node --test` (TS parameter properties and RN imports), so they consume tested helpers and are checked
  by `tsc` and diff review.
- **Target Platform**: Android (shipping) and platform-neutral JS.
- **Constraints**:
  - Backend and Web are read-only.
  - FR-003 frozen bodies and FR-014 invariants must hold.
  - The unpushed `9a7387f` and `b738211` are preserved.
- **Scale/Scope**: 6 new modules (4 logic modules, 2 UI helpers), 4 test files, about 13 modified source files, and
  docs.

## Constitution Check

*Gate before Phase 0, re-checked after design and after implementation: **PASS**.*

1. **Parity (I)**:
   - The Backend contract is cited line by line (R1, R2), and Web's field, errors and Payments column are cited.
   - Deviations are recorded: M3 and M4 surface failures; search includes the receipt (Q2); the CSV is neutralised;
     the M1 matching-payment PUT is suppressed (FR-017).
2. **Track and scope (II)**: Full SDD; D3's six flows only; Deleted Payments, Feature 002, card flows, WS2 Phase 2 and
   WS6 are untouched.
3. **Security (III)**:
   - Report redaction is request-level, with a duplicate safety net.
   - The receipt never reaches logs, storage or the registry.
   - The Backend log exposure is documented, not claimed fixed.
   - CSV neutralisation covers the new column.
4. **Contracts and integrity (IV)**:
   - Only the optional validated key is added; bodies are frozen.
   - There is no new, retried or reordered recording request.
   - Classification is conservative.
   - The single-flight reuses the proven Feature 002 helper.
   - `apiRequest` gains one opt-in reporting option. The default path is byte-identical.
5. **Platforms (V)**: platform-neutral; Android device checks are pending.
6. **Architecture and UX (VI)**:
   - Shared helpers replace six inline error paths.
   - The existing BottomSheet, `Alert`, input styles and NativeWind are reused.
   - No new screen or dependency.
7. **Verification (VII)**:
   - a 37-row fixture matrix;
   - the baseline: 2,295 tests, 2 TypeScript errors, lint 0/46;
   - integration I001–I004 and device D001–D007 pending.
8. **Release (VIII)**: JS-only, so OTA-eligible.
   - `2bbd0fa` validates and stores the field.
   - Older servers build the row from `$validated`, which excludes unvalidated keys, so the receipt is ignored and
     Story 1 AS7 says so.
9. **Documentation (IX)**: KL-PAYMENT-011–017, KL-SEC-007–009, BR-PAYMENT-011/012, and the feature docs (ids checked
   free at `b738211`).
10. **Collaboration (X)**: no Git, build or publish actions.

## Project Structure

```text
specs/005-payment-receipt-number/
  spec.md, checklists/requirements.md, plan.md, research.md, data-model.md,
  contracts/payments-recording.md, quickstart.md, tasks.md

src/lib/payments/receiptNumber.ts(+.test.ts)     NEW  RECEIPT_NUMBER_*, receiptNumberLength, checkReceiptNumber,
                                                      receiptNumberPayload, receiptNumberOf, csvSafeCell, quoteCsvCell,
                                                      bookingPaymentBody, ticketOrderPaymentBody,
                                                      orderCashPaymentInput, orderVenuePaymentInput
src/lib/payments/recordingOutcome.ts(+.test.ts)  NEW  types, classifyRecordingReply, classifyRecordingFailure,
                                                      MATCHING_PAYMENT_COPY, recordingNotice, recordedNote,
                                                      createdRecordNotice, unconfirmedPromptCopy, blockedNotice
src/lib/payments/recordingGuard.ts(+.test.ts)    NEW  recordKey, unconfirmedRecordingFor, recordWithGuard,
                                                      resetRecordingGuard (tests)
src/lib/reportRedaction.ts(+.test.ts)            NEW  DUPLICATE_RECEIPT_REPORT, clientErrorReportMessage
src/lib/payments/unconfirmedPrompt.ts            NEW  confirmDespiteUnconfirmed (Alert → Promise<boolean>)
src/components/ui/ReceiptNumberField.tsx         NEW  label, input (no maxLength), inline length error
src/lib/api.ts                                   MOD  redactErrorReport option (+ passed through both resends);
                                                      report message via clientErrorReportMessage
src/services/bookingsService.ts                  MOD  recordBookingPayment: + externalReference, body via
                                                      bookingPaymentBody, returns body, redactErrorReport
src/services/paymentsService.ts                  MOD  recordPayment via ticketOrderPaymentBody (returns body,
                                                      redactErrorReport); describeRecordingError;
                                                      recordPaymentGuarded; PaymentRow.receiptNumber
src/components/ui/ProcessPaymentSheet.tsx        MOD  M1
src/lib/hooks/useBookingCheckIn.ts, src/app/check-in.tsx                 MOD  M2
src/app/bookings/create-booking.tsx              MOD  M3
src/app/bookings/manual-booking.tsx              MOD  M4
src/app/attractions/create-purchase.tsx          MOD  M5
src/app/attractions/order-details.tsx            MOD  M6
src/components/ui/PaymentsTable.tsx              MOD  receipt column + default
src/app/payments/payments.tsx                    MOD  detail row, search clause, CSV column, esc = quoteCsvCell
docs/KNOWN_LIMITATIONS.md, docs/business-rules/dashboard-administration-analytics-and-payments.md,
docs/features/{dashboard-administration-analytics-and-payments,bookings-and-scheduling,attractions-events-and-checkin}.md  MOD
```

## Design

1. **Validation and serialisation.**
   - `checkReceiptNumber(raw)` returns `{ok:true, value:string|null}` or `{ok:false, length}`.
   - Screens validate before any request (M3, M4 and M5 before the create). They pass `value` to the service only when
     the field's "sent when" condition holds at submit time.
   - The body builders append `external_reference` last when given a non-empty value.
2. **Guarded recording.** `recordPaymentGuarded({token, payableType, payableId, amount, receipt, acknowledged,
   send})` in `paymentsService` wraps `recordWithGuard`, with:
   - `owner` set to the token;
   - `isOwnerCurrent` as `getToken() === token`;
   - `describeError` as `describeRecordingError`.

   Screens:
   1. take their ref lock;
   2. check `unconfirmedRecordingFor` and ask `confirmDespiteUnconfirmed` (M1, M2, M6);
   3. call `recordPaymentGuarded`, then switch on the result.
3. **M1.**
   - Recorded and not `matchedExisting`: the existing PUT path, with the existing partial-success notice.
   - `matchedExisting`: no PUT (FR-017), then `onProcessed`, close, and the matching copy.
   - Other outcomes: the notice, then `onProcessed()` (refresh), and the sheet stays open.
   - `attemptedRef` stops the amount re-seeding after the first submission.
4. **M2.**
   - `addPayment(amount, receipt)` returns the outcome kind. It re-reads the detail after every non-stale outcome, and
     shows the notice for non-recorded outcomes.
   - `check-in.tsx` closes only on `recorded`, and appends the matching or receipt notes.
   - A ref lock replaces the stale-closure guard. The sheet's `onClose` is ignored while `paying`.
5. **M3 and M4.** The recording result is stored in `recording`. The final `Alert` uses `createdRecordNotice` when
   `recording` isn't recorded, and the success copy plus `recordedNote` otherwise. Nothing else moves.
6. **M5.** The catch block becomes a switch on the guarded outcome. The early return, key rotation, stale marking and
   navigation are unchanged; the copy comes from `createdRecordNotice`. A matching payment adds the note to the final
   success alert.
7. **M6.**
   - `dialogRef` stops a second dialog.
   - The amount and receipt are captured when the dialog opens and shown in it.
   - The recording runs under the guard.
   - `load()` runs after the outcome is handled, in its own try.
   - The receipt clears only on recorded.
8. **Privacy.** `apiRequest`'s report message is `clientErrorReportMessage(status, data, redactErrorReport)`. The two
   recording services set `redactErrorReport: true`.
9. **Payments.** The mapper, the column with its default, the detail row, the search clause, and the CSV column
   (`csvSafeCell`), with `esc` replaced by the identical `quoteCsvCell`.

## Verification strategy

- The quickstart fixture matrix (rows 1–37) across the four test files.
- `npm test`, `tsc` (2 baseline errors), lint (line by line), `git diff --check`, `git diff --stat`, and an LF check.
- Diff review of every screen against FR-002/003/007/009/011/015/016/017.
- Helper tests are **not** claimed as screen, request-path or device verification. I001–I004 and D001–D007 stay
  pending.

## Risks and limitations

- **Conservative success (F1)** may show unknown if the Backend's reply shape changes. That is the safe direction.
- **Exact-message dependence**: the matching-payment copy needs the exact text, and otherwise falls back to the normal
  success copy.
- **The guard is per device and per session** (KL-PAYMENT-017). Backend gaps remain (KL-PAYMENT-011–015, KL-SEC-008).

## Complexity Tracking

No violations.
- The guard registry is the only new shared state. It is required by FR-008 and FR-010.
- The two UI helpers remove duplication and add no behaviour.

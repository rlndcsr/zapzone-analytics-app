# Tasks: Multi-room Booking Creation and Editing (WS2 Phase 2)

**Input**: `specs/006-multi-room-booking-management/` ([plan.md](plan.md), [spec.md](spec.md),
[research.md](research.md), [data-model.md](data-model.md), [contracts/booking-spaces.md](contracts/booking-spaces.md),
[quickstart.md](quickstart.md))

**Tests**: requested (constitution VII). They are pure `node --test` tests of the helpers that production screens and
services call.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no unmet dependency).
- **[Story]**: US1 (create) · US2 (conflicts and approval) · US3 (edit spaces) · US4 (unknown outcomes and guard).

## Phase 1: Setup

- [x] T001 Baseline at `d4964e9` (research R10): 2,351 tests, 2 `tsc` errors (`payments.tsx` L366/367), lint 0/46
  (the saved WS3 output; the tree is identical to WS5's).

## Phase 2: Foundational

- [x] T002 [P] `src/lib/bookings/spaceSelection.ts` (data-model SpaceSelection, SpaceFlag, Edit space fields,
  approval binding): `MAX_SPACES`, `normalizeSelection`, `toggleSpace`, `flagSelection`, `selectionBlocker`,
  `createSpaceFields`, `editSpaceFields` (single-space rule), `spacesFingerprint`, `approvalFor`, `SPACE_MESSAGES`.
  Covers FR-001 to FR-005, FR-008a, FR-010, F1, F4 and F5.
- [x] T003 [P] `src/lib/bookings/bookingOutcome.ts`: create and update reply and failure classification, plus the
  copy. Covers FR-013, FR-014a, R2 and F2.
- [x] T004 `src/lib/bookings/bookingAttemptGuard.ts`: its own `createSingleFlight` instance; marks with the
  fingerprint hash and checkout key; the clearing policy. Covers FR-014 to FR-016, R1 and R5.
- [x] T005 [P] `src/lib/bookings/customBooking.ts`:
  - `customBookingRequest` (verbatim extraction);
  - `isCustomSlotClosed` accepts several rooms (backward compatible).

  Covers FR-004, FR-007, FR-009 and F6.
- [x] T006 [P] Tests:
  - `spaceSelection.test.ts` (quickstart rows 1–10, 21);
  - `bookingOutcome.test.ts` (rows 11–13);
  - `bookingAttemptGuard.test.ts` (rows 14–17, 22);
  - `customBookingRequest.test.ts` (rows 18, 20).
- [x] T007 `src/services/bookingsService.ts` (R3):
  - `CreateBookingInput.room_ids`;
  - `createBookingWithOutcome` and `createdBookingFrom` (`createBooking` untouched);
  - `updateBooking` gains an optional `roomIds` (only when non-empty) and `onReply`;
  - `BookingDetail.isCustomPackage`.
- [x] T008 [P] `src/components/bookings/SpaceChips.tsx` and `src/lib/bookings/attemptPrompt.ts`: shared UI.

**Checkpoint**: T006 passes before the screens change.

## Phase 3: US1 + US2 + US4 — Manual Booking (P1)

- [x] T009 [US1] `CustomSpacePicker` becomes multi-select through `SpaceChips`, with the Main tag, ordered summary,
  flags and reset notice. Covers FR-001, FR-002 and Q3.
- [x] T010 [US1] `manual-booking.tsx`:
  - `customRoomIds`;
  - toggle and append;
  - flags and the blocker in submit;
  - deliberate resets (location, entering or leaving the custom builder; not the mode toggle);
  - the closure warning over every space;
  - `customBookingRequest`.

  Covers FR-001 to FR-004, FR-009 and F1.
- [x] T011 [US2] `manual-booking.tsx`: `approvalRef` bound to the fingerprint; the gate stores the fingerprint and
  owner; `onApproved` recomputes the request; the token is cleared after use. Covers FR-008a and R4.
- [x] T012 [US4] `manual-booking.tsx`:
  - `attemptFingerprint` and `keyForAttempt` (R1);
  - `runBookingAttempt` around `createBookingWithOutcome`;
  - outcomes: unknown keeps the form and takes no payment; an existing booking or `ALREADY_BOOKED` names the booking
    and takes no payment; refusals go to the existing handlers; 201 runs the existing payment sequence.

  Covers FR-013, FR-014, FR-014a and R2.

## Phase 4: US3 + US2 + US4 — Edit Booking (P1)

- [x] T013 [US3] `edit-booking.tsx`:
  - `loadedRoomIds` and `roomIds`, seeded only from a fresh, complete custom detail;
  - `roomsStatus`, flags and the blocker;
  - `SpaceChips`;
  - the summary;
  - the location rules (multi blocked, moved means a single space);
  - `withSpaceFields` (`editSpaceFields` or `lockedEditFields`).

  Covers FR-005, FR-005a, FR-010, FR-012 and Q1.
- [x] T014 [US2] `edit-booking.tsx`: `buildSaveInput`; a gate bound to the fingerprint, booking and owner;
  `onApproved` compares the current form. Covers FR-008a and R4.
- [x] T015 [US4] `edit-booking.tsx`:
  - a save lock and `runBookingAttempt`;
  - reply classification through `onReply`;
  - unknown: keep the form, mark the lists stale, offer "Reload booking";
  - an acknowledgement prompt;
  - mount-guarded state.

  Covers FR-015 and FR-016.

## Phase 5: Polish

- [x] T016 Docs: BR-BOOKING-021 (new) and a pointer in BR-BOOKING-020; the feature doc; KL-BOOK-020 to 026 (ids
  verified free); the Phase 1 status.
- [x] T017 Spec artifacts reconciled with R1–R5 (spec, plan, research R11, data model, contract, quickstart).
- [x] T018 Automated verification: focused tests, `npm test`, `tsc`, lint (line by line), `git diff --check` and
  `--stat`, and line endings.
- [x] T019 Shared-caller audit (R3): `createBooking` (wizard, untouched); `updateBooking` (Edit Booking,
  `EditDurationSheet`, `ProcessPaymentSheet`, unaffected by the optional parameters).
- [x] T020 Full-diff review for scope: WS2 Phase 2 only; WS1–WS5 and Feature 002 untouched.
- [x] T022 V1: `verifyAssignedSpaces` (Phase 1 resolver). Manual Booking checks a new multi-space create before
  any payment; Edit Booking checks an explicit replacement set. Copy `createdSpacesUnconfirmedNotice` and
  `updatedSpacesUnconfirmedNotice`. Tests in `spaceSelection.test.ts` and `bookingOutcome.test.ts`.
- [x] T023 V2: `existingBookingNotice(reference)`: "this attempt didn't start a payment", with no claim about the
  earlier attempt. The unknown-create copy is aligned.
- [x] T024 V3: `src/lib/bookings/bookingUpdateBody.ts`, a verbatim extraction plus explicit room rules.
  `updateBooking` uses it, and Edit Booking checks it before the guard. Tests in `bookingUpdateBody.test.ts`
  (existing callers' bodies, omitted, valid and empty or invalid lists, `room_id` 0).
- [x] T025 V4: guard entries per request, up to 20 (`unresolvedAttemptsFor`, `unresolvedAttemptFor(…, fingerprint)`);
  callers and prompt updated. Tests in `bookingAttemptGuard.test.ts` (A unknown → B unknown → back to A; B succeeds
  while A stays; cap; session).
- [ ] T021 Integration I001–I006 and device D001–D007. **Pending**: no authorised non-production environment. I006
  (older, pre-`2bbd0fa` server) runs only if an authorised server of that kind exists.

## Dependencies

T002–T005 → T006 → T007, T008 → T009–T012 (Manual Booking) and T013–T015 (Edit Booking) → T016–T020.

## Traceability

| Requirement | Refinement | Tasks | Tests (quickstart rows) | Pending checks |
|---|---|---|---|---|
| FR-001, FR-002, FR-002a | F1, Q3 | T002, T009, T010, T013 | 1–5 | D001, D002 |
| FR-003 | — | T007, T013 | 7 (package) | I002 |
| FR-004, FR-007 | F6 | T005, T010 | 6, 8, 20 | I001 |
| FR-005, FR-005a | F4 | T002, T013 | 7, 21 | D004, I002 |
| FR-006 | R1 | T012 | 9, 22 | I005 |
| FR-008, FR-008a | F3, R4 | T002, T011, T014 | 10 | D003, I004 |
| FR-009 | — | T005, T010 | 18 | D001 |
| FR-010 | F5 | T002, T013 | 3, 4 | I003 |
| FR-011, FR-012 | Q1 | T013 | Phase 1 suite | D004 |
| FR-013, FR-014, FR-014a | F2, R2 | T003, T004, T012 | 11–17, 22 | D005, I005 |
| FR-015, FR-016 | F2, R5 | T004, T015 | 14–17 | D006, D007 |
| FR-017 | R3 | T007, T019 | full `npm test` | — |
| FR-018 | V1 | T022 | `spaceSelection.test.ts` (`verifyAssignedSpaces`) | I001, I006 |

## Analysis (`/speckit-analyze`, 2026-12-01)

**Pass 1**, all remediated before or during implementation:
- **B1 (High, payment integrity).** The draft treated a 200 replay as a confirmed create, so Manual Booking would
  have started a card charge or payment record for an existing pending booking. A charge whose outcome was unknown
  may have no payment row yet. Remediation: FR-014a, and the existing booking takes no payment (R2).
- **B2 (High, R3).** The plan changed `createBooking` and `updateBooking`, which other screens use (the wizard,
  `EditDurationSheet`, WS5's `ProcessPaymentSheet`). Remediation: a new `createBookingWithOutcome`; optional
  parameters on `updateBooking`.
- **B3 (Medium, R4).** Edit Booking's gate replayed the captured input even if the form had changed. Remediation:
  recompute and compare the form when the approval arrives.
- **B4 (Medium, R1).** Leaving and reopening Manual Booking lost the unresolved attempt's key. Remediation: the mark
  keeps the fingerprint hash and key; `keyForAttempt` restores the key for the same request.
- **B5 (Medium, F1).** The plan cleared spaces in `resetSchedule`, which the mode toggle also calls (a silent
  change). Remediation: spaces reset only on a location change or entering or leaving the custom builder.
- **B6 (Medium, F6).** `editSpaceFields` would have turned a single-space room change into `room_ids:[x]`.
  Remediation: single stays single.
- **B7 (Low).** An `Alert` inside a state updater; JSX apostrophes (3 lint errors). Both fixed.

**Pass 2**: no critical, high or medium findings. Every FR maps to a task and to a test or named pending check.
Constitution gates pass. No contract conflict, payment-integrity issue, security concern, architectural change or
scope expansion requires approval.

**Final targeted verification (V1–V4)**: one bounded correction for each, all tested. No contract conflict, no new
request, no retry and no recovery workflow. 2,402 tests pass, `tsc` shows the 2 baseline errors, lint is identical.

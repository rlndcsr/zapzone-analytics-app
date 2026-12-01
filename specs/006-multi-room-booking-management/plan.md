# Implementation Plan: Multi-room Booking Creation and Editing (WS2 Phase 2)

**Branch**: none (spec directory `006-multi-room-booking-management`; Git stays on `main`) | **Date**: 2026-12-01 |
**Spec**: [spec.md](spec.md) (conditionally approved; Q1–Q3 = A; F1–F6 applied)

**Input**: Feature specification from `specs/006-multi-room-booking-management/spec.md`

**Status**: Conditionally approved 2026-12-01 with R1–R5, then implemented, reviewed and committed (`2bd5e81`). The
analysis gate passed ([tasks.md](tasks.md)). T001–T020 and T022–T025 are done; T021 (integration and device checks)
is pending.

**As built, versus the draft:**
- **R3:** `createBooking` is untouched. Manual Booking uses the new `createBookingWithOutcome` and
  `createdBookingFrom`. `updateBooking` gains an optional `roomIds` and a reply observer.
- **R2:** a 200 existing booking and `ALREADY_BOOKED` start no payment.
- **R4:** both screens recompute the request when the approval arrives.
- **R1:** the guard mark keeps the fingerprint hash and checkout key, so an unchanged request reuses its key after
  navigation.
- `editSpaceFields` keeps single-space edits on today's request.
- `components/bookings/SpaceChips.tsx` and `lib/bookings/attemptPrompt.ts` are shared by both screens.
- `isCustomSlotClosed` accepts several rooms (backward compatible).

## Summary

Three small pure modules in `src/lib/bookings` carry every decision:

| Module | Owns |
|---|---|
| `spaceSelection.ts` | Ordered selection, cap, switched-off and stale flags, create and edit space serialisation, fingerprint piece, approval binding |
| `bookingOutcome.ts` | Create and update reply classification (F2), and the copy |
| `bookingAttemptGuard.ts` | Session-owned single-flight and unknown-outcome marks, on Feature 002's `createSingleFlight` |

The changes elsewhere:
- Manual Booking's custom request builder is extracted (verbatim) into `customBooking.ts`, so the single-room request
  can be frozen in a test.
- `CustomSpacePicker` becomes multi-select.
- Manual Booking and Edit Booking wire the helpers.
- `createBooking` and `updateBooking` gain a reply-identity check and the `room_ids` field.

There is no new API, no availability engine and no capacity rule.

## Technical Context

- **Language/Version**: TypeScript (Expo SDK 55, React Native). Unchanged.
- **Dependencies**: existing only.
- **Storage**: none persisted. The attempt guard is module memory owned by the session token; its summary holds no
  payment data.
- **Testing**: `node --test` on pure modules, plus `tsc` and lint. Screens and services can't load under `node --test`,
  so they consume the tested helpers, and their wiring is checked by `tsc` and review.
- **Target Platform**: Android (shipping) and platform-neutral JS.
- **Constraints**:
  - Backend and Web are read-only.
  - WS1, WS2 Phase 1, WS3, WS4 and WS5 and Feature 002 are preserved.
  - The 3 unpushed commits are preserved; the developer commits.
- **Scale/Scope**: 3 new modules and 3 test files, 1 extracted builder plus its test, about 7 modified source files,
  and docs.

## Constitution Check

*Gate before Phase 0, re-checked after Phase 1: **PASS**.*

1. **Parity (I)**:
   - The Backend create, update, checkout-key and override contracts are cited (research R1–R4).
   - Web's chips, ordered fingerprint and edit rule are cited.
   - Deliberate deviations are recorded: the Main tag (Q3); unknown-outcome handling and the attempt guard (Q2); the
     approval bound to the request; stale flags instead of silent drops; no location moves (Q1).
2. **Track and scope (II)**:
   - Full SDD.
   - The scope is exactly the approved one: Manual Booking custom create and Edit Booking custom room set.
   - The exclusions are listed.
   - No unresolved clarification.
3. **Security (III)**:
   - No auth change.
   - The override stays manager-token-only; Mobile's binding is integrity, not authorisation (KL).
   - The guard summary holds no payment data and isn't persisted.
4. **Contracts and integrity (IV)**:
   - Only the Backend-validated `room_ids` is added.
   - The single-room request is frozen.
   - Serialisation can't emit an empty set.
   - There is no new, retried or reordered booking or payment request.
   - Payment starts only after a confirmed id.
   - Outcome classification is conservative.
5. **Platforms (V)**: platform-neutral. Android device checks are pending.
6. **Architecture and UX (VI)**:
   - Small pure helpers beside `bookingSpaces.ts` and `customBooking.ts`.
   - The existing chip styles, `Alert`, override modal and BottomSheet patterns are reused.
   - Static classes only (NativeWind note).
   - **New shared state:** one guard registry, justified by FR-014–FR-016 (session-wide unresolved-create protection
     across form resets and screen re-entry). A screen ref can't provide that. It mirrors WS5's proven pattern.
7. **Verification (VII)**:
   - A 19-row fixture matrix.
   - The baseline: 2,351 tests, 2 TypeScript errors, lint 0/46.
   - I001–I005 and D001–D007 pending.
8. **Release (VIII)**: JS-only, so OTA-eligible. Older servers are source-assessed (spec Assumptions).
9. **Documentation (IX)**: BR-BOOKING-021 (new) plus a note in BR-BOOKING-020; the bookings feature doc;
   KL-BOOK-020 to 026 (free); the Phase 1 status updates.
10. **Collaboration (X)**: no Git actions; the developer commits.

## Project Structure

```text
specs/006-multi-room-booking-management/
  spec.md, checklists/requirements.md, plan.md, research.md, data-model.md,
  contracts/booking-spaces.md, quickstart.md            (tasks.md later)

src/lib/bookings/spaceSelection.ts (+ .test.ts)        NEW  MAX_SPACES, toggleSpace, flagSelection, selectionBlocker,
                                                            createSpaceFields, editSpaceFields, spacesFingerprint,
                                                            bindApproval, approvalFor
src/lib/bookings/bookingOutcome.ts (+ .test.ts)        NEW  classifyBookingReply, classifyBookingFailure,
                                                            unknownCreateNotice, unknownUpdateNotice,
                                                            unresolvedPromptCopy, alreadyBookedNotice
src/lib/bookings/bookingAttemptGuard.ts (+ .test.ts)   NEW  attemptKey, unresolvedAttemptFor, runBookingAttempt,
                                                            resetBookingAttempts (tests)
src/lib/bookings/customBooking.ts (+ test)             MOD  customBookingRequest (verbatim extraction of the
                                                            manual-booking custom body + spaces);
                                                            isCustomSlotClosed accepts several rooms (any closed);
                                                            validateCustomTerms takes roomIds
src/services/bookingsService.ts                        MOD  createBooking: reply-identity check (typed
                                                            UnconfirmedBookingReply); updateBooking: optional
                                                            roomIds → room_ids, reply-identity check
src/components/bookings/CustomPackageFields.tsx        MOD  CustomSpacePicker: multi-select chips, Main tag,
                                                            ordered summary, flags, cap notice
src/app/bookings/manual-booking.tsx                    MOD  custom selection state, fingerprint, builder, bound
                                                            approval, outcome classification, guard,
                                                            payment-after-confirmed
src/app/bookings/edit-booking.tsx                      MOD  custom + complete chips, editSpaceFields, flags, outcome
                                                            classification, guard, Reload booking, save lock
docs/business-rules/bookings-and-scheduling.md, docs/features/bookings-and-scheduling.md,
docs/KNOWN_LIMITATIONS.md                              MOD
```

**Reused as is:**
- `resolveBookingSpaces`, `keepKnownSpaces`, `isMultiSpace`, `lockedEditFields` (incomplete and non-custom paths),
  `locationChangeBlocked`, `MULTI_ROOM_*` (`bookingSpaces.ts`);
- `createSingleFlight` (`lib/singleFlight.ts`);
- `overlapGateConflicts` (`lib/overridePin`);
- `OverlapOverrideModal`;
- `newCheckoutKey`;
- `markBookingsStale`;
- WS5's `recordPaymentGuarded`, unchanged.

## Design

1. **Selection state ownership.**
   - Manual Booking owns `customRoomIds: number[]` for the custom builder. `selectedRoomId` stays for package bookings.
   - Edit Booking owns `roomIds: number[]` plus `loadedRoomIds` (from the fresh detail when `spacesComplete`) for
     custom bookings. `roomId` stays for packages and incomplete data.
   - The picker is controlled: `selected`, `onToggle`, `flags` and `assigned` are props.
2. **Primary and order.** The tap order is the order, and `ids[0]` is the main space. The picker renders the "Main"
   tag on `ids[0]` and an ordered summary.
3. **Complete-data rule.** Edit unlocks the chips only if `detail.spacesComplete && isCustom` from the fresh
   `fetchBookingDetail`. A failed detail load keeps today's read-only path.
4. **Stale flags.**
   - `flagSelection(ids, listState, assigned)` runs on each render from the current list state. It flags only for a
     `ready` list.
   - The submit and save buttons check `selectionBlocker`.
   - A location change or leaving the builder are the only resets, with a notice when the selection was non-empty.
5. **Create request.**
   - `customBookingRequest({...today's inputs, spaces})` returns today's object literal unchanged, with
     `...createSpaceFields(spaces)` where `room_id` sat.
   - The test compares the 1-space output with a frozen copy of the `d4964e9` literal (key order included).
6. **Checkout key.**
   - The custom attempt array swaps `selectedRoomId ?? null` for `spacesFingerprint(ids)` (`"12,15,9"`).
   - Rotation stays at submit time (`checkoutAttemptRef`), so re-renders can't rotate.
   - After an unknown outcome the key is kept; an unchanged resubmission reuses it.
7. **Approval binding.**
   - On a 409 `requires_override`, Manual Booking stores `{conflicts, fingerprint}`.
   - `onApproved(token)` binds `{token, fingerprint}`. It continues only if the current fingerprint equals the gate's;
     otherwise it discards the token and tells staff the booking changed and must be submitted again.
   - The request includes the token only via `approvalFor(binding, currentFingerprint)`.
   - The effect-based resets stay as extra safety.
   - Edit Booking's input replay is unchanged.
8. **Outcome classification.**
   - **Services:** `createBooking` returns as today but throws `UnconfirmedBookingReply` when `data.id` isn't a
     positive integer; `updateBooking` does the same when `data.id` ≠ the booking.
   - **Screens:** call `classifyBookingFailure({status, body} | null)` in their catch, before their existing specific
     handlers, which stay for the refused codes: staff-only, price mismatch, staff login, `BOOKED_SAME_TIME`.
9. **Attempt guard.** `runBookingAttempt({owner: token, key, acknowledged, summary, send, classify, isOwnerCurrent})`:
   - a synchronous single-flight;
   - mark rules per data-model;
   - returns `{blocked | needsAcknowledgement | stale}` without sending, or the outcome.

   Screens:
   - ask `confirmUnresolvedAttempt` (an `Alert` promise, like WS5's `unconfirmedPrompt`) before sending when
     `unresolvedAttemptFor` returns a mark;
   - pass `acknowledged`.
10. **Payment ordering.** The card charge and WS5 `recordPaymentGuarded` code paths are reached only after a
    confirmed create, because the reply-identity check throws first. Their code is untouched. `ALREADY_BOOKED` shows
    the existing booking's reference, with "This attempt recorded no payment — check the booking's payments." No
    automatic recording.
11. **Edit unknown.**
    - Show "Changes not confirmed", with "Keep editing" (default) and "Reload booking" (re-seeds from a fresh detail by
      explicit choice).
    - `markBookingsStale()`.
    - The mark is set; the form is untouched.
12. **Late replies.** The guard's owner check, plus `mountedRef` and a `bookingId` match in Edit Booking and a
    `mountedRef` in Manual Booking, before any state update or alert.

## Verification strategy

- The quickstart matrix rows 1–19 across `spaceSelection.test.ts`, `bookingOutcome.test.ts`,
  `bookingAttemptGuard.test.ts` and `customBooking.test.ts` (extended).
- **Regressions:** the existing WS4, WS5, Phase 1 and Feature 002 suites must pass unchanged.
- `npm test`, `tsc` (the 2 baseline errors), lint (line by line), `git diff --check` and `--stat`, and no mixed line
  endings.
- **Screen wiring** checked by `tsc` and by diff review against FR-002 to FR-016. Helper tests are **not** claimed to
  prove reservation integrity, concurrency or device behaviour.
- **Pending:** I001–I006 and D001–D007 (I006 only if an authorised pre-`2bbd0fa` server exists).

## Documentation impact

- **BR-BOOKING-021** (new): multi-room create and edit, request rules, key and approval binding, outcomes and guard.
- **BR-BOOKING-020**: a pointer to it.
- **Feature doc**: the multi-room section, Manual Booking and Edit Booking.
- **New Known Limitations:**
  - KL-BOOK-020: no room-capacity check for custom bookings;
  - KL-BOOK-021: an empty room list on update deletes every slot;
  - KL-BOOK-022: concurrent set edits are last-write-wins;
  - KL-BOOK-023: no multi-room location moves on Mobile (Q1);
  - KL-BOOK-024: the override token is bound to the location only;
  - KL-BOOK-025: booking idempotency (a one-day cache key; the replay match ignores rooms; a changed key creates a
    new booking);
  - KL-BOOK-026: the attempt guard is session-only.
- KL-BOOK-008 and KL-BOOK-019 stay.

## Risks and limitations

- **Extracting the custom request builder** touches the most sensitive code in Manual Booking. It is mitigated by a
  verbatim move and a frozen-literal test.
- **The guard is advisory and per session.** The Backend checkout-key cache is the only cross-session protection.
- **The approval binding is client-side.** The Backend token has location scope only.
- **No blockers.** The card sequence doesn't conflict with F2 (research R5).

## Complexity Tracking

| Item | Why it's needed | Simpler alternative rejected because |
|---|---|---|
| `bookingAttemptGuard` registry (new shared state) | FR-014–FR-016: an unresolved create must be remembered across form edits and screen re-entry for the session | A screen ref is lost on leaving the screen; reusing WS5's `recordingGuard` would modify committed payment code |
| `customBookingRequest` extraction | FR-004 / SC-001 frozen single-room request | An inline object can't be tested under `node --test` |

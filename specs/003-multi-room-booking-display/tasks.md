# Tasks: Multi-room Booking Display and Availability (WS2 Phase 1)

**Input**: Design documents from `specs/003-multi-room-booking-display/`

**Prerequisites**: [plan.md](plan.md) (conditionally approved, F1–F5), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/booking-spaces.md](contracts/booking-spaces.md), [quickstart.md](quickstart.md)

**Tests**: requested (constitution VII; plan "Verification strategy"). Tests are pure `node --test` modules, written
alongside the helper they cover and run before the dependent screen tasks.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: US1 schedules · US2 display · US3 cache · US4 actions

## Phase 1: Setup

- [x] T001 Record the baseline (taken from the WS1 final verification on `3f363df`; lint compared against its saved output): `npm test` (2,202 pass), `npx tsc --noEmit` (2 errors in `src/app/payments/payments.tsx`), `npm run lint` (0 errors, 46 warnings)

## Phase 2: Foundational (blocks every story)

- [x] T002 Create `src/lib/bookings/bookingSpaces.ts` with:
  - `resolveBookingSpaces`, applying the union order and F2 completeness ([data-model.md](data-model.md) `BookingSpaces.ids`, `BookingSpaces.names`, `BookingSpaces.complete`);
  - `spacesText`, `bookingSpaceFields`, `assignedRoomIds`, `isMultiSpace`, `holdsRoom`, `combinedCapacity`;
  - `keepKnownSpaces` (data-model cache transition table);
  - `lockedEditFields`, `locationChangeBlocked`, `MULTI_ROOM_LOCATION_MESSAGE`, `MULTI_ROOM_SPACES_NOTICE`.
- [x] T003 Create `src/lib/bookings/bookingSpaces.test.ts` (depends on T002). It covers:
  - fixtures 1–5 in [quickstart.md](quickstart.md);
  - Backend-shaped index, show, trashed, malformed (`room_ids` not an array, `"x"` ids, non-object slot) and inconsistent (`room_ids` not in the slots) payloads through `bookingSpaceFields` (F5);
  - capacity with one space, several, and an unknown capacity;
  - every `keepKnownSpaces` transition;
  - `lockedEditFields` and `locationChangeBlocked`, single and multi.
- [x] T004 Extend `CalendarBooking`, `BookingDetail` and `ScheduleBooking`, plus the raw types, in `src/services/bookingsService.ts` with `roomIds`, `roomNames` and `spacesComplete` ([data-model.md](data-model.md) "Booking view types"). Wire `mapBooking`, `mapBookingDetail` and `mapScheduleBooking` through `bookingSpaceFields`, keeping each mapper's existing `roomId` expression and `roomName` fallback (depends on T002).

**Checkpoint**: shared types and resolution are in place, and T003 passes.

## Phase 3: User Story 1 — every occupied space on the schedules (P1) 🎯 MVP

**Goal**: FR-006–FR-013, FR-021–FR-023. **Independent test**: quickstart fixtures 6–11.

- [x] T005 [US1] In `src/lib/bookings/spaceScheduleGrid.ts`:
  - add `columnKeysFor`;
  - use it in `buildColumns` (hide-empty counting by id), `arrangeBookingsByColumn` (placement and neighbours) and `computeDaySummary` (unassigned = no known assigned id);
  - add a pure `mergeConflictsById` (depends on T002).
- [x] T006 [US1] In `src/lib/calendar/dayGrid.ts`, make `placeByColumn` place and find neighbours via `columnKeysFor` (depends on T005).
- [x] T007 [US1] In `src/lib/calendar/dayGridSlots.ts`, make `buildOccupancy` produce one range per key with that column's turnaround, and make `areaStaggerClash` match any assigned space (depends on T005).
- [x] T008 [P] [US1] Extend `src/lib/bookings/spaceScheduleGrid.test.ts`: a booking in two columns, per-column turnaround conflicts, hide-empty keeping a secondary space, the day summary counting once and unassigned, `mergeConflictsById`, and single-room output unchanged (depends on T005).
- [x] T009 [P] [US1] Extend `src/lib/calendar/dayGrid.test.ts` (multi placement and conflicts) and `src/lib/calendar/dayGridSlots.test.ts` (occupancy with per-space turnaround; area stagger through a secondary space) (depends on T006, T007).
- [x] T010 [US1] In `src/app/(tabs)/calendar.tsx`:
  - combined capacity at `headCount`;
  - walk-in clash filter via `columnKeysFor(...).includes`;
  - area "is here" via `holdsRoom`

  (depends on T005–T007).
- [x] T011 [US1] In `src/app/bookings/space-schedule.tsx`:
  - `occupancyByColumn` per key with that key's space turnaround;
  - walk-in clash filter;
  - area "is here";
  - combined capacity;
  - `infoSummary` conflicts through `mergeConflictsById`

  (depends on T005–T007).

## Phase 4: User Story 4 — actions never drop a space (P1)

**Goal**: FR-017–FR-020 (Q1 = A, Q2 = A, F4).

- [x] T012 [US4] In `src/app/bookings/edit-booking.tsx`:
  - multi-space: a read-only spaces notice replaces the picker;
  - the slot handler keeps the spaces;
  - `handleLocationChange` returns early;
  - the company-admin location selector and the request form are replaced by `MULTI_ROOM_LOCATION_MESSAGE`;
  - the request handler is guarded;
  - `lockedEditFields` is applied to the save payload (the override retry reuses it);
  - the current-space option label uses the primary's own name (F1)

  (depends on T004).
- [x] T013 [P] [US4] In `src/app/bookings/bookings.tsx`, make `onLocationPress` show an alert instead of opening the sheet when `locationChangeBlocked` (depends on T004).
- [x] T014 [P] [US4] In `src/components/ui/ChangeLocationSheet.tsx`, add a defensive `locationChangeBlocked` guard: notice, Save disabled, and `save` returning early (depends on T004).

## Phase 5: User Story 2 — every space shown (P2)

**Goal**: FR-014–FR-016 (display through the joined `roomName`, plus F3 search).

- [x] T015 [US2] Change the CSV export Room column in `src/app/bookings/bookings.tsx` to use `spacesText(resolveBookingSpaces(row))`, and add `room_ids`/`time_slots` to the export row type (depends on T002, T013 for the same file).
- [x] T016 [P] [US2] Give the `src/lib/checkin/checkInWaiverList.ts` search row an optional `roomNames` and match every assigned name. Extend `src/lib/checkin/checkInWaiverList.test.ts` (depends on T004).

## Phase 6: User Story 3 — space set stays accurate (P2)

**Goal**: FR-005, US3.

- [x] T017 [US3] Make `applyBookingChanges` in `src/lib/bookings/bookingSync.ts` apply `keepKnownSpaces` per changed row (depends on T002).
- [x] T018 [P] [US3] Extend `src/lib/bookings/bookingSync.test.ts`: quickstart fixtures 12–15, plus a malformed partial that never shrinks the set (depends on T017).

## Phase 7: Polish and cross-cutting

- [x] T019 Documentation:
  - `docs/features/bookings-and-scheduling.md`;
  - `docs/business-rules/bookings-and-scheduling.md` (new BR-BOOKING-020; notes in BR-BOOKING-017/018);
  - `docs/KNOWN_LIMITATIONS.md` (new KL-BOOK-019; KL-BOOK-008/013 unchanged).
- [x] T020 Automated verification: the focused tests, then `npm test`, `npx tsc --noEmit`, `npm run lint`, `git diff --stat` and `git diff --check`, compared with T001.
- [x] T021 Diff review against FR-001–FR-023 and SC-001–SC-007. Confirm single-room paths are unchanged and nothing outside the plan's file list was touched.

## Pending device verification (tracked separately; not performed without an authorised non-production environment)

- [ ] D001 Quickstart device step 1: schedules
- [ ] D002 Quickstart device step 2: display surfaces and CSV
- [ ] D003 Quickstart device step 3: Edit Booking. **Partly superseded by Feature 006** (`2bd5e81`): read-only spaces
  now apply only to multi-room bookings **without** a complete custom space set (non-custom, or incomplete room
  data). Complete custom bookings have editable spaces, verified under Feature 006 D004 and I002.
- [ ] D004 Quickstart device step 4: three location routes
- [ ] D005 Quickstart device step 5: delete, then restore (non-production only)
- [ ] D006 Quickstart device step 6: single-room regression

## Dependencies and order

- T001, then T002, then T003 and T004.
- Then **US1** (T005, then T006 and T007, then T008–T011).
- Then **US4** (T012–T014).
- Then **US2** (T015–T016; T015 after T013 because both edit `bookings.tsx`).
- Then **US3** (T017–T018). It can run at any point after T002.
- Then T019–T021.
- Parallel-safe groups, each in distinct files: {T008, T009}, {T013, T014, T016}, {T018}.

## Implementation strategy

MVP is Phase 2 plus US1, which removes the integrity risk. US4 follows, because existing actions must not drop
spaces. US2 and US3 complete the display and cache guarantees. A single pass is planned; device checks D001–D006
stay pending until an environment is available.

**Out of scope**: Phase 2 (multi-room create or edit spaces), WS3–WS6, KL-BOOK-008, KL-BOOK-013, and full spaces for
trashed bookings.

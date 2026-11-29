# Implementation Plan: Multi-room Booking Display and Availability (WS2 Phase 1)

**Branch**: none (spec directory `003-multi-room-booking-display`; Git stays on `main`; branch creation not
authorised) | **Date**: 2026-11-29 | **Spec**: [spec.md](spec.md) (conditionally approved 2026-11-29; Q1 = A, Q2 = A)

**Input**: Feature specification from `specs/003-multi-room-booking-display/spec.md`

**Status**: **Conditionally approved 2026-11-29**, with review findings F1–F5 incorporated:
- **F1**: `roomName` audit in research R7; the one identity-like read is fixed.
- **F2**: completeness needs well-formed and consistent room data (data model, R1).
- **F3**: room-filter consumers in research R6b.
- **F4**: submission-level guards (`lockedEditFields`, `locationChangeBlocked`) in research R7b.
- **F5**: mapper room fields go through the tested `bookingSpaceFields`, plus pure edit and location guards.

Implementation authorised subject to the approval conditions.

## Summary

Mobile drops `time_slots`/`room_ids` when it maps a booking, so a multi-room custom booking created on Web Admin is
treated as using one space. Its other spaces look free on the day grid and in Space Schedule, and every list shows
one space name.

Approach:
- **One resolver.** A single pure module (`bookingSpaces.ts`) turns a booking response into an ordered, validated
  space set with a completeness flag. The three space-carrying mappers and the CSV export call it.
- **Same field names.** `roomId` stays the primary id; `roomName` becomes the joined display text. Every display
  surface is therefore correct with no edits.
- **Schedules.** Placement switches from one column key to Web's `columnKeysFor`. The existing column-based
  turnaround and conflict machinery then covers each space as it does on Web. Capacity, area stagger, Space
  Schedule's own occupancy map and its info overlay get small targeted changes.
- **Actions.** Edit Booking and all location-change routes get the approved Q1/Q2 restrictions.
- **No new rules.** No client-side refusal and no API, schema or dependency change.

## Technical Context

**Language/Version**: TypeScript (Expo SDK 55, React Native). Unchanged.

**Primary Dependencies**: existing only: expo-router, NativeWind, the shared `apiRequest` client. No new dependency.

**Storage**: in-memory booking list cache (`bookingListCache.ts`) and Space Schedule's day cache. Unchanged shape
apart from the new fields.

**Testing**: `node --test` over `src/**/*.test.ts` (pure modules), `npx tsc --noEmit`, `npm run lint`.

**Target Platform**: Android (shipping), platform-neutral JS. iOS (spec 001) isn't affected and needs no
platform-specific work.

**Project Type**: mobile app (single Expo project, `src/`).

**Performance Goals**: no perceptible change. Resolution is O(slots) per booking at map time. Placement adds one
entry per extra space, and multi-room bookings are rare.

**Constraints**:
- Backend `2bbd0fa` is read-only.
- Single-room output must not change (FR-016).
- Mobile indicators stay advisory (FR-022).

**Scale/Scope**: about 14 source files and 6 test files (listed below), plus documentation.

## Constitution Check

*Gate before Phase 0, re-checked after Phase 1 design: **PASS** with no violations.*

1. **Parity (I)**: yes.
   - Web Admin `47b70b1` (`DayScheduleGrid`, `SpaceSchedule`, `bookingSpaces`, Bookings, CheckIn, dashboards) and
     Backend `2bbd0fa` (`Booking`, `BookingController`, `CustomPackagePricer`, `LocationChangeRequestController`)
     are cited with revisions in spec, research and contract.
   - Discrepancies are recorded: trashed responses carry only the primary space (KL-BOOK-019), and Mobile has no
     room filter on Manage Bookings, which is not added.
   - No cross-repository change.
2. **Track and scope (II)**: Full SDD, recorded. Phase 2, WS3–WS6, KL-BOOK-008/013 and trashed full spaces are
   explicitly out of scope. No `[NEEDS CLARIFICATION]` remains; Q1 and Q2 were decided by the developer.
3. **Security (III)**:
   - No authentication or authorisation change. Location-change role gating is untouched, and multi-room bookings
     only lose actions the Backend refuses anyway.
   - No new data exposure: space names were already displayed.
   - No new weakness. KL-BOOK-012 (request review roles) is unaffected.
4. **Contracts and integrity (IV)**:
   - The shared `apiRequest` client is unchanged and no new calls are made.
   - Empty, partial, malformed and inconsistent responses are covered (R1, R2, data model).
   - Loading and failure states are unchanged.
   - No duplicate-submission risk: Phase 1 only removes or locks room and location inputs; save flows and the
     override token handling are untouched.
   - Payment idempotency isn't touched (no payment path changes).
5. **Platforms (V)**:
   - Platform-neutral JS. Android regression is protected by single-room snapshot fixtures (FR-016) and a device
     pass.
   - No native or platform-sensitive surface.
6. **Architecture and UX (VI)**:
   - Reuses the existing mappers, the column/turnaround/conflict machinery, `headCount`, `SelectField` and the alert
     patterns.
   - One new pure module replaces what would otherwise be duplicated room logic.
   - No unrelated refactor and no new dependency or pattern.
7. **Verification (VII)**:
   - Focused tests are requested for every changed business-logic module (below).
   - `npm test`, `tsc` and lint are compared with the baseline.
   - The device pass needs a non-production environment and is recorded as pending if none is available.
8. **Release (VIII)**: JS-only change, OTA-compatible with the current runtime (no native or config change).
   Release impact: **patch-level feature fix**; publishing is not part of this work.
9. **Documentation (IX)**:
   - `docs/features/bookings-and-scheduling.md` gets multi-room display, schedules and restrictions.
   - `docs/business-rules/bookings-and-scheduling.md`: a new `BR-BOOKING-020` (multi-room spaces) and notes in
     `BR-BOOKING-017` and `-018`.
   - `docs/KNOWN_LIMITATIONS.md` gets `KL-BOOK-019` (trashed primary-only).
   - The `FEATURE_CATALOG.md` row status is updated if it lists Space Schedule or the calendar capabilities.
10. **Collaboration (X)**: no Git, build or publish action is planned. Commit happens after the developer's final
    review.

## Project Structure

### Documentation (this feature)

```text
specs/003-multi-room-booking-display/
├── spec.md                  # conditionally approved; Q1/Q2 + safeguards incorporated
├── checklists/requirements.md
├── plan.md                  # this file
├── research.md              # R1–R9 decisions
├── data-model.md            # BookingSpaces, view-type fields, cache transitions, column rules
├── contracts/booking-spaces.md  # consumed Backend contract + refusals
├── quickstart.md            # validation guide and fixture matrix
└── tasks.md                 # not created by /speckit-plan
```

### Source Code (repository root)

```text
src/lib/bookings/
├── bookingSpaces.ts          NEW  resolveBookingSpaces, spacesText, assignedRoomIds, isMultiSpace,
│                                  holdsRoom, combinedCapacity, keepKnownSpaces
├── bookingSpaces.test.ts     NEW
├── bookingSync.ts            MOD  applyBookingChanges keeps complete spaces over a partial same-primary record
├── bookingSync.test.ts       MOD
├── spaceScheduleGrid.ts      MOD  columnKeysFor; buildColumns counts, arrange placement + neighbours,
│                                  computeDaySummary.unassigned
└── spaceScheduleGrid.test.ts MOD
src/lib/calendar/
├── dayGrid.ts                MOD  placeByColumn placement + neighbours via columnKeysFor
├── dayGrid.test.ts           MOD
├── dayGridSlots.ts           MOD  buildOccupancy per key; areaStaggerClash over all assigned spaces
└── dayGridSlots.test.ts      MOD
src/services/bookingsService.ts   MOD  view types + raw types; mapBooking, mapBookingDetail, mapScheduleBooking
src/app/(tabs)/calendar.tsx       MOD  combined capacity at headCount; walk-in clash filter; area "is here"
src/app/bookings/space-schedule.tsx MOD occupancyByColumn per key; walk-in clash filter; area "is here";
                                       combined capacity; info overlay merges conflicts across columns
src/app/bookings/bookings.tsx     MOD  CSV Room column via resolver; location cell blocked for multi-room
src/components/ui/ChangeLocationSheet.tsx MOD  defensive multi-room guard (no save, notice)
src/app/bookings/edit-booking.tsx MOD  Q1: read-only spaces, slot pick keeps spaces, primary always sent;
                                       Q2: location selector + request form replaced by notice;
                                       F4 guards in handlers/payload; F1 label at the current-space option
src/lib/checkin/checkInWaiverList.ts MOD  search row gains roomNames (F3)
```

**Structure Decision**: extend the existing `src/lib/bookings` and `src/lib/calendar` pure modules and the screens
that call them. The new module sits beside the other booking helpers. No new directory or layer.

## Design

### 1. `bookingSpaces.ts` (pure, fully unit-tested)

- `resolveBookingSpaces(raw)` → `{ ids, names, complete }`, per R1/R2 and the data model. It accepts `unknown` for
  `room_ids` and `time_slots`, validates positive integers, and applies the F2 completeness rule.
- `bookingSpaceFields(raw)`: the mappers' single source for `roomIds`, `roomNames`, `spacesComplete` and the
  display text.
- `lockedEditFields(detail, form)` and `locationChangeBlocked(b)` (F4).
- `mergeConflictsById(lists)`: the info-overlay merge, kept pure for testing.
- `spacesText(spaces)`: names joined with ", ".
- `assignedRoomIds(b)` and `isMultiSpace(b)`, which work on any `{ roomId, roomIds? }`.
- `holdsRoom(b, roomId)`.
- `combinedCapacity(b, columnCapacity, capacityById)`, per R5.
- `keepKnownSpaces(incoming, cached)`, implementing the data-model transition table.
- `MULTI_ROOM_LOCATION_MESSAGE = "Changing the location of a multi-room booking is not currently supported."` and
  the edit notice text, so screens share the exact wording.

### 2. Mappers (`bookingsService.ts`)

- `mapBooking`, `mapBookingDetail` and `mapScheduleBooking` call the resolver once. They set:
  - `roomId` to the existing primary expression (unchanged);
  - `roomName` to `spacesText` (falling back to today's value when the set is empty);
  - `roomIds`, `roomNames` and `spacesComplete` from the resolver.
- `mapScheduleBooking` keeps `roomId: raw.room_id ?? null` exactly as today.
- Raw types gain `room_ids?: unknown` and `time_slots?: unknown`.
- `mapScanBooking` is unchanged: it has no space data.

### 3. Cache

- `applyBookingChanges` maps each changed row through `keepKnownSpaces(row, cached.get(row.id))`.
- `mergeBookingInto` is unchanged: it spreads the patch only, and its single caller patches `internalNotes`.
- Range and full loads replace the cache wholesale with complete index records, as today.
- Restore relies on the existing `onChanged` → refetch.

### 4. Schedules

- `columnKeysFor` (`spaceScheduleGrid.ts`) replaces `columnKeyFor` at every placement, occupancy, neighbour and
  count site. `columnKeyFor` stays as its fallback and for virtual-column naming. Sites:
  - `buildColumns`, `arrangeBookingsByColumn` and `computeDaySummary`;
  - `placeByColumn` and `buildOccupancy`;
  - calendar line ~1678 and space-schedule line ~2403, as `columnKeysFor(b, known).includes(column.key)`;
  - Space Schedule's `occupancyByColumn`, which uses the key's own space for turnaround.
- `areaStaggerClash` matches when any assigned space is a peer. The "is here" checks (calendar ~1686, space-schedule
  ~2411) use `holdsRoom(fit.areaClash, column.roomId)`.
- Capacity: both screens pass `combinedCapacity(booking, column.capacity, capacityById)` to `headCount`. The
  `capacityById` map is built from the space list each screen already holds.
- Space Schedule's `infoSummary` merges conflicts across every column holding the booking, de-duplicated by the
  other booking's id and keeping the largest overlap.

### 5. Display and export

- No edits are needed in the display surfaces, because `roomName` is now the joined text.
- CSV export (`bookings.tsx`): the Room cell becomes `spacesText(resolveBookingSpaces(b))`, and the raw row type
  gains the two fields.

### 6. Existing actions (Q1 = A, Q2 = A)

- **Edit Booking** (when `isMultiSpace(detail)`):
  - the Space Assignment `SelectField` is replaced by read-only text (`detail.roomName`) and a one-line notice
    that spaces can't be changed here;
  - the slot handler skips `setRoomId`;
  - `submitUpdate` sends `roomId: detail.roomId`;
  - the company-admin Location selector and the non-admin request form are replaced by
    `MULTI_ROOM_LOCATION_MESSAGE`.

  The existing 409 override gate and the "Save failed" alert carry Backend refusals verbatim.
- **Bookings table**: the location cell handler (`onLocationPress`) shows `Alert.alert("Change Location",
  MULTI_ROOM_LOCATION_MESSAGE)` for multi-room bookings instead of opening the sheet.
- **ChangeLocationSheet**: a defensive guard renders the notice and disables Save if it is ever opened for a
  multi-room booking.
- Single-room paths are unchanged.

## Verification strategy

- **New `bookingSpaces.test.ts`**:
  - resolver: legacy, multi, inconsistent union, malformed, explicitly empty, nameless slot, order;
  - `spacesText`, `assignedRoomIds`, `isMultiSpace`, `holdsRoom`;
  - `combinedCapacity` (one space, several, any unknown);
  - `keepKnownSpaces`, covering all five transitions.
- **`bookingSync.test.ts`**: a change feed replacing A,B with A,C; a partial same-primary record keeping A,B; a
  primary change replacing.
- **`spaceScheduleGrid.test.ts`**:
  - multi placement in two columns;
  - per-column turnaround conflicts;
  - hide-empty counting a secondary space;
  - day summary once per booking, and unassigned;
  - single-room output unchanged.
- **`dayGrid.test.ts`**: `placeByColumn` multi placement and conflicts.
- **`dayGridSlots.test.ts`**: occupancy per key with each space's turnaround; area stagger matching a secondary
  space.
- **Integration (F5)**:
  - `bookingSpaceFields` is tested with Backend-shaped payloads: index, show, trashed, malformed and inconsistent.
    All three mappers call it.
  - Grid tests build bookings through it.
  - The `applyBookingChanges` cache tests cover every transition.
  - `lockedEditFields` and `locationChangeBlocked` are tested as the functions Edit Booking and the location
    routes call.
  - `mergeConflictsById` is tested.
- **Screen wiring** (JSX, alerts): checked by `tsc`, diff review against FR-012/FR-017–FR-019, and the pending
  device pass in [quickstart.md](quickstart.md). Helper tests are **not** claimed as screen verification.
- **Project checks**: `npm test` (all pass), `npx tsc --noEmit` (exactly the 2 baseline errors), `npm run lint`
  (0 errors), `git diff --stat` and `git diff --check`.
- **Device verification**: pending unless an authorised non-production environment with a Web-created multi-room
  booking is available. No production booking operations.

## Documentation impact (implementation tasks)

- `docs/features/bookings-and-scheduling.md`: how multi-room bookings appear, the schedules, and the Edit and
  location restrictions.
- `docs/business-rules/bookings-and-scheduling.md`: new `BR-BOOKING-020` (multi-room space set, Mobile
  read-only); notes in `BR-BOOKING-017` and `-018` on the multi-room refusal.
- `docs/KNOWN_LIMITATIONS.md`: `KL-BOOK-019`, deleted bookings show the primary space only (Backend `trashed`
  omits time slots).

## Risks and limitations

- **Advisory indicators.** Mobile's indicators mirror Web but aren't enforcement. A single-room booking created on
  Mobile into a secondary space of a multi-room booking is only refused by the Backend when
  `booking_rules.slot_conflict=enforce` and the venue has an override approver. Otherwise it is logged. This is existing behaviour and out of scope; the schedules now show the occupancy.
- **Deleted view** shows the primary space only (KL-BOOK-019, Backend).
- **Space Schedule's 5-minute day cache** (KL-BOOK-013) can show an older space set until it expires. This is
  unchanged.
- **Edit Booking on custom bookings** still can't reprice custom terms (KL-BOOK-008). This is unchanged.
- **Device verification** depends on a non-production environment with a Web-created multi-room booking.
- No material unresolved decision.

## Complexity Tracking

No violations; nothing to justify.

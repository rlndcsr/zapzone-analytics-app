# Feature Specification: Multi-room Booking Display and Availability (WS2 Phase 1)

**Feature Branch**: None created. Spec directory `003-multi-room-booking-display`. Creating a branch was not authorized,
and no `before_specify` hook is registered (`.specify/extensions.yml` does not exist).

**Created**: 2026-11-29

**Status**: **Conditionally approved by the developer on 2026-11-29.** Q1 (FR-018) and Q2 (FR-019) are both
resolved as Option A. The developer's safeguards are incorporated in FR-005, FR-021–FR-023 and the Edge Cases. No
`[NEEDS CLARIFICATION]` markers remain. **Closeout (2026-12-02):** implemented, reviewed and committed (`78b7d06`).
Edit Booking's read-only spaces were later partly superseded by Feature 006 for complete custom bookings (see the
note on D003 in [tasks.md](tasks.md)). Verification status:
[Testing and quality §4.1](../../docs/architecture/testing-and-quality.md).

**Track**: Full SDD, approved by the developer on 2026-11-29. The work touches booking integrity, availability
shown to staff, shared booking data and several modules (constitution, "Tracks" table).

**Input**: Developer brief "BANG Handoff 11-26 — WS2 Phase 1" for Web Admin `47b70b1` and Backend `2bbd0fa`.
Mobile must recognise, display and account for every space assigned to an existing multi-room custom booking,
without ever showing an occupied space as free. Creating multi-room bookings and editing their spaces belong to
Phase 2 and are out of scope.

This specification authorises no application, Web Admin, Backend, dependency, native, release or Spec Kit change. It
authorises no live booking or payment operation.

---

## Context and Evidence Baseline

| Repository | Revision | Notes |
|---|---|---|
| Mobile | `main` @ `3f363df` (WS1 committed) | Clean working tree |
| Web Admin | `zappoint@47b70b1` | Clean; the reference experience |
| Backend | `zapzone-backend@2bbd0fa` | Clean; the source of truth for the contract |

All findings below come from static source inspection. Nothing was run against a live or sandbox environment.

**Verified Backend contract (`2bbd0fa`)**

- **Which bookings can have several spaces.** Only custom-package bookings can hold more than one space. Each assigned
  space is one time-slot record with the booking's own date, start time and length. When the space set changes,
  `syncRoomSlots` moves all of them together.
- **How the space set is returned.** Booking responses carry:
  - `time_slots: [{ id, booking_id, room_id, status, room: { id, name } }]`;
  - `room_ids: number[]`, an attribute on every serialised booking: the primary `room_id` first, then the other
    slot spaces, with no duplicates;
  - the legacy `room_id` / `room`.

  `room_ids` reflects every space **only when the time slots are loaded**. Otherwise it falls back to `[room_id]`.
- **Which Mobile endpoints load the slots.**
  - They do: index (full list, ranges, day lists and the `updated_since` change feed), show, location-date, search,
    export, check-in, status, payment-status, cancel, complete, location, update, store and restore.
  - They don't: **trashed** (deleted bookings). For those, only the primary space is available.
- **What staff edits do with several spaces.**
  - **Update.** A `room_id` equal to the current primary keeps the extra spaces. A different `room_id` on a
    multi-room booking is refused with 422 "This booking uses several spaces. Change its spaces in Edit Booking."
  - **Date or time moves.** These move every space and check each one. A conflict returns 409 "These spaces are not
    free then: …" with `conflicts` and `requires_override`, and a manager-PIN override still applies.
  - **Location.** `PATCH /location` and location change requests on a multi-room booking are refused with 422
    `MULTI_ROOM_MOVE_MESSAGE` ("…Open Edit Booking to move it, so you can choose its spaces at the new location.").
  - **Single slot moves.** Moving one slot of a multi-room booking is refused.
  - **Change feed.** A change to the space set touches the booking, so the change feed returns it.

**Web Admin reference (`47b70b1`)**

- `bookingSpaces` / `bookingSpaceNames` take a booking's spaces from its time slots, with no duplicates, and fall
  back to `room`. They are used in lists, detail views, check-in, dashboards, the Activity panel, search, the room
  filter and CSV export.
- `DayScheduleGrid` and `SpaceSchedule`:
  - put a booking in **every** assigned space that has a column; with no such space, the single fallback column is
    used as before;
  - use the column's own space for turnaround and conflicts;
  - use **combined** capacity (the sum of the spaces' capacities, unknown if any one is unknown) when there is more
    than one space;
  - count a booking towards area spacing and walk-in fit in any of its spaces;
  - count a space as non-empty if any booking holds it.

**Mobile today (`3f363df`)**

- The four booking mappers in `bookingsService.ts` copy only `room_id` / `room.name`, dropping `time_slots` and
  `room_ids` before caching. These are `mapBooking`, `mapBookingDetail`, `mapScheduleBooking` and `mapScanBooking`.
- The day grids, `(tabs)/calendar` and Space Schedule, put each booking in exactly one column via
  `spaceScheduleGrid.ts` and `dayGrid.ts`. Occupancy, turnaround, overlap, area spacing, walk-in fit and capacity
  therefore all ignore a booking's other spaces.
- Single space names are shown in these places:
  - `BookingsTable`, `BookingDetailSheet`, `BookingFullView` and `VerifyBookingDetails`;
  - `CategoryActivityPanel`;
  - desk search (`checkInWaiverList.ts`);
  - Edit Booking's "other bookings that day" list;
  - `ChangeLocationSheet`;
  - CSV export (`b.room?.name`).
- Edit Booking ([edit-booking.tsx](../../src/app/bookings/edit-booking.tsx)) has a single space picker. Choosing a
  time slot can also switch the space (line 1535).
- Change Location (`ChangeLocationSheet`) and location change requests (Edit Booking) send a single space.
- Related documentation: `BR-BOOKING-006` (sync contract), `-011` (override), `-015` (custom packages), `-017`
  (move location), `-018` (location requests), `BR-CAL-001`…`005`; `KL-BOOK-008` (Edit can't handle custom
  terms), `KL-BOOK-013` (Space Schedule day cache staleness; out of scope).

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See every space a booking occupies on the schedules (Priority: P1)

A manager opens the day grid or Space Schedule for a day that has a custom booking that Web Admin booked into Party
Room A and Party Room B. The booking appears in both columns, both spaces show as occupied for the booking's time
plus each space's own turnaround, and neither space is offered as free for a walk-in during that time.

**Why this priority**: today Mobile shows Party Room B as free while it is occupied. A single-space booking that
clashes is, by default, only logged by the Backend, so staff could double-book the space. This is the integrity risk
that justifies the phase.

**Independent Test**: load a day containing a multi-room booking and a single-room booking, then check column
placement, occupancy, turnaround, free time, walk-in fit, area spacing and capacity against the expected results.

**Acceptance Scenarios**:

1. **Given** a booking assigned to spaces A and B, **When** the day grid or Space Schedule shows that day, **Then**
   the booking appears in column A and column B with the same time and length, and tapping either one opens the same
   booking.
2. **Given** spaces A (15 min turnaround) and B (30 min turnaround), **When** occupancy is drawn, **Then** A is
   blocked for the booking length + 15 min and B for the booking length + 30 min.
3. **Given** another booking in B that overlaps the multi-room booking, **When** conflicts are computed, **Then** the
   overlap shows in column B and the day's overlap summary counts that pair once.
4. **Given** a multi-room booking of 40 guests in A (capacity 20) and B (capacity 30), **When** its block is drawn,
   **Then** the guest count reads against combined capacity 50 and isn't flagged over capacity. If any assigned
   space's capacity is unknown, no capacity figure or over-capacity flag is shown.
5. **Given** a multi-room booking in B and B is in an area group with C, **When** a booking starts in C inside the
   group's spacing window, **Then** the area-spacing notice appears as it would for a single-room booking in B.
6. **Given** "Hide empty spaces" is on, **When** B's only booking is a multi-room booking whose primary space is A,
   **Then** column B is still shown.
7. **Given** a booking assigned to spaces where only A has a column in the current view, **Then** it appears only in
   column A. **Given** none of its spaces has a column, **Then** it uses the same fallback column as today.

---

### User Story 2 - See every space a booking uses wherever bookings are shown (Priority: P2)

Staff looking at a booking in a list, a detail view, check-in, the Activity panel, desk search or a CSV export see all
its spaces, not only the first.

**Why this priority**: it fixes misleading information. It is not an availability risk on its own.

**Independent Test**: open the same multi-room booking in each surface and check that every assigned space name is
listed in a consistent order.

**Acceptance Scenarios**:

1. **Given** a booking with spaces A (primary) and B, **When** it is shown in the bookings table, booking detail sheet,
   full view, check-in verification, Activity panel or Edit Booking's other-bookings list, **Then** the space text
   reads "A, B".
2. **Given** desk search (check-in, calendars, Space Schedule), **When** staff search "B", **Then** the booking matches.
3. **Given** a CSV export of bookings, **When** it includes this booking, **Then** it has exactly one row, whose space
   column lists "A, B".
4. **Given** a single-room booking, **Then** every surface shows exactly what it shows today.

---

### User Story 3 - Keep the space set accurate as bookings change (Priority: P2)

A booking's spaces are changed on Web Admin (B swapped for C). After the next normal refresh, Mobile shows A and C.
The booking is never shown with B (stale) and C (new) together, and never loses A.

**Why this priority**: placement and display depend on the cached room set being current and complete.

**Independent Test**: feed the cache a full list, then a change-feed update with a different space set, then an
action response without slot data. Check the resulting space set after each step.

**Acceptance Scenarios**:

1. **Given** a cached booking with spaces A and B, **When** the change feed returns it with A and C, **Then** the
   cached booking has exactly A and C.
2. **Given** a cached multi-room booking, **When** a booking action response or partial update arrives that carries
   no space information, **Then** the cached space set is kept unchanged.
3. **Given** a cancelled or completed multi-room booking, **Then** the existing status rules decide whether it
   occupies space, and they apply equally to every one of its spaces.
4. **Given** a multi-room booking that is restored, **Then** the restored booking shows its full space set from the
   restore response.

---

### User Story 4 - Existing booking actions never silently drop a space (Priority: P1)

Staff use Edit Booking, Change Location or a location change request on a multi-room booking. Mobile never sends
anything that would quietly reduce the booking to one space. Whenever the Backend refuses, its message is shown.

**Why this priority**: losing a space assignment corrupts the venue's schedule.

**Independent Test**: open each action for a multi-room booking and check what is offered, what is sent and what is
shown on refusal.

**Acceptance Scenarios**:

1. **Given** a multi-room booking in Edit Booking, **When** it opens, **Then** all assigned spaces are shown
   read-only and no control can add, remove or change a space.
2. **Given** that editor, **When** staff choose a different time slot, **Then** the assigned spaces don't change.
3. **Given** that editor, **When** staff save a date, time, participant, customer or notes change, **Then** the
   request carries the current primary space, so the Backend keeps every other space.
4. **Given** the Backend replies 409 "These spaces are not free then: …", **When** saving an edit, **Then** the
   existing manager-override gate shows the Backend's conflict list, and nothing is saved without approval. Any
   other refusal (such as a 422) is shown verbatim.
5. **Given** a multi-room booking, **When** staff try to change its location from the bookings table, from Edit
   Booking's location selector, or by requesting a location change, **Then** no change or request is offered or
   sent, and staff see "Changing the location of a multi-room booking is not currently supported."
6. **Given** a single-room booking, **Then** Edit Booking, Change Location and location change requests behave and
   are authorised exactly as today.

---

### Edge Cases

- **Legacy booking** (no `time_slots`, no `room_ids`): one space from `room_id` / `room`, exactly as today.
- **Inconsistent data**: `room_ids` and the time slots disagree, for example `room_ids: [A]` while the slots name A
  and B. The booking is treated as holding **every** space named by either, plus `room_id`, so an occupied space is
  never shown as free.
- **Malformed data**: entries that aren't positive integers, duplicate ids, slots without a room, or names missing or
  blank. Invalid ids are ignored and duplicates are removed. A space without a name is labelled from the location's
  space list, or "Space #id" when unknown. It still occupies its column.
- **Unknown space**: an assigned space that isn't in the location's current space list (removed, or at another
  location) gets no column. It still appears in name lists.
- **Deleted bookings view**: this is a Backend limitation. Trashed responses don't include time slots, so Mobile
  receives and shows only the primary space. Mobile does **not** claim complete spaces for deleted bookings.
- **Restored bookings**: restore and the list refresh after it return the booking with its time slots. The restored
  booking then shows its complete space set.
- **Complete vs partial room data**: a response whose time-slot list (even an empty one) is well-formed and agrees
  with `room_ids` is **complete**: it replaces whatever was known. A response without the list, or with malformed or
  inconsistent room data, is **partial**; its `room_ids` may be only the Backend's single-space fallback. A partial
  response is unioned with the known set for the same booking and primary space, and never shrinks it. It replaces
  the set if the primary space differs.
- **Explicitly empty**: an empty time-slot list with no `room_id` means the booking holds no space. With a
  `room_id`, it means that one space, exactly as the Backend's own rule does.
- **Inconsistent data**: within one response, every space named by `room_ids`, the time slots or `room_id` is
  held. A new complete response fully replaces the earlier set, so obsolete spaces are never kept.
- **Stale caches**: a complete update always replaces the space set. A partial update follows the rule above. Space
  Schedule's own 5-minute day cache (`KL-BOOK-013`) is unchanged.
- **Room-specific time slots**: every slot shares the booking's date, time and length (Backend `syncRoomSlots`).
  Mobile uses the booking's time for every space. Only turnaround differs per space.
- **Cancelled, completed or checked-in bookings**: today's rules about which statuses occupy space apply per booking
  to all of its spaces.

## Requirements *(mandatory)*

### Functional Requirements

**Recognising the space set**

- **FR-001**: Mobile MUST work out each booking's assigned spaces from the data the Backend sends. In order:
  1. the primary space;
  2. then the other spaces in the server's space-list order;
  3. then any further spaces named only by time slots, in the order received.

  The result is the union of all three sources, with duplicates removed.
- **FR-002**: Ids that aren't positive integers and duplicate ids MUST be ignored. A booking with no valid space has no
  assigned space, as today.
- **FR-003**: Each space's display name MUST come from, in order:
  1. its time-slot space name;
  2. the primary space name, if it is the primary;
  3. "Space #id".

  The location's space list isn't used, because the Backend always names slot spaces; this keeps the mappers
  self-contained.

  Space names MUST be shown in assigned order, separated by ", ".
- **FR-004**: The space set MUST survive every booking mapping used by lists, detail views, day lists, schedules,
  check-in and search, and the booking cache.
- **FR-005**: Each mapped booking MUST record whether its space set is complete. A response is complete only when
  all of these hold:
  - it carries a well-formed time-slot list;
  - any `room_ids` it carries is valid;
  - that `room_ids` agrees with the slots and the primary.

  Then:
  - A complete record MUST replace the cached space set, removing obsolete spaces.
  - A partial record (omitted, malformed or inconsistent room data) for the same booking and primary space MUST NOT
    shrink the known set. It is unioned with it until the next complete record.
  - A partial record whose primary space differs replaces the set.
  - A patch that carries no space data MUST leave the set untouched.

**Schedules (day grid and Space Schedule)**

- **FR-006**: A booking MUST be placed in the column of every assigned space shown in the view. If none of its spaces
  has a column, it MUST fall back to today's single-column rule.
- **FR-007**: In each space's column, occupancy, free time and conflicts MUST use that space's own turnaround.
- **FR-008**: Walk-in fit and tap-to-book availability MUST treat every assigned space as occupied for the booking's
  time plus that space's turnaround.
- **FR-009**: Area-spacing checks MUST treat the booking as starting in each of its assigned spaces.
- **FR-010**: Capacity display and the over-capacity flag MUST use:
  - the column's capacity for a single-space booking (unchanged);
  - the sum of all assigned spaces' capacities for a multi-space booking;
  - no capacity figure when any assigned space's capacity is unknown.
- **FR-011**: "Hide empty spaces" MUST keep any space that holds at least one booking, whether or not it is the
  booking's primary space.
- **FR-012**: Every rendering of a booking MUST open and act on the same booking record, whichever column it is in.

**One booking stays one booking**

- **FR-013**: These MUST count each booking exactly once, however many spaces it holds:
  - booking counts, guest counts, revenue figures, KPIs and day summaries;
  - week-strip counts, dashboards and analytics;
  - CSV export rows;
  - overlap-pair summaries;
  - action menus.

  The day summary's "unassigned" count MUST mean "no assigned space".

**Display**

- **FR-014**: These MUST show all assigned space names:
  - the bookings table and list cards;
  - the booking detail sheet and full view;
  - check-in verification;
  - the Activity panel;
  - Edit Booking's other-bookings list;
  - Change Location's destination bookings;
  - the CSV export's space column.
- **FR-015**: Desk search MUST match a booking by any of its assigned space names.
- **FR-016**: For single-space and legacy bookings, every surface MUST look and behave exactly as before this feature.

**Existing actions**

- **FR-017**: No existing action MUST send a space change that would drop a multi-room booking's other spaces without
  the staff member seeing it. Backend refusal messages (422 multi-room messages, 409 "spaces not free") MUST be shown
  verbatim. The existing override gate MUST be used for 409 conflicts.
- **FR-018** (Q1 = A, approved 2026-11-29): For a multi-room booking, Edit Booking MUST:
  - allow every edit it supports today except spaces, with all assigned spaces shown read-only;
  - offer no control that adds, removes or changes a space;
  - never let time-slot selection change the space;
  - always send the current primary space, so the Backend keeps the others;
  - keep Backend conflict validation and the existing manager override;
  - show Backend refusals verbatim.

  It MUST NOT gain any new editing capability.
- **FR-019** (Q2 = A, approved 2026-11-29): For a multi-room booking, Change Location MUST be unavailable. This
  covers the bookings-table location cell and Change Location sheet, Edit Booking's company-admin location
  selector, and Edit Booking's location change request. Staff MUST see "Changing the location of a multi-room
  booking is not currently supported." Single-room behaviour and authorisation stay unchanged.
- **FR-020**: Phase 1 MUST NOT add any way to create a multi-room booking or to change a booking's space set.
- **FR-021**: Malformed or unknown room data MUST NOT be read as proof that a space is free. Every valid id from any
  source is held (FR-001). An id that can't be attributed to a space can't free one.
- **FR-022**: Mobile's availability, conflict and walk-in indicators are advisory. They MUST NOT replace the
  Backend's conflict enforcement or bypass it. No client-side refusal is added, and the Backend's 409/422 remain
  the final word.
- **FR-023**: Combined capacity, per-space turnaround, area spacing and walk-in fit MUST reproduce Web Admin
  `47b70b1` (`DayScheduleGrid`, `SpaceSchedule`) and Backend `2bbd0fa` semantics. No new rule is introduced.

### Key Entities

- **Booking**: one reservation; the unit for every count, total, export row and action.
- **Assigned space**: a space the booking occupies, with its id, display name and its own turnaround and capacity
  from the location's space settings. A booking has zero, one or several of these, and the first is the primary.
- **Space column**: a per-space lane on the day grid or Space Schedule. A booking appears in one column per assigned
  space shown in the view.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For 100% of test fixtures with multi-room bookings, every assigned space that has a column shows the
  booking as occupied for its time plus that space's turnaround. No fixture offers an occupied space as free.
- **SC-002**: For 100% of fixtures, booking, guest, revenue and export-row totals are identical whether the bookings
  are single-room or the same bookings are spread over several spaces.
- **SC-003**: For 100% of single-room and legacy fixtures, placement, occupancy, conflicts, capacity and displayed
  text are unchanged from today.
- **SC-004**: In every surface listed in FR-014, a multi-room booking shows all its space names, in assigned order.
- **SC-005**: Across the cache scenarios in User Story 3, the cached space set always equals the latest server space
  set, and is never lost or mixed with an older one.
- **SC-006**: No existing action produces a request that reduces a multi-room booking to one space or moves its
  location. Every Backend refusal is shown to staff.
- **SC-007**: Unrelated booking, pricing and payment behaviour is unchanged. Project checks match the current
  baseline: tests all pass, 2 baseline TypeScript errors, 0 lint errors.

## Assumptions

- The Backend `2bbd0fa` contract above is current. Web Admin `47b70b1` is the reference for display and schedule
  semantics. No Backend or Web Admin change is needed.
- Every space of a booking shares the booking's date, time and length. Per-slot `status` is not used for occupancy:
  the booking's status decides, as today and as on Web Admin.
- Manage Bookings has no room filter today and none is added. On Mobile, room-based filtering means Space Schedule's
  "Hide empty spaces" and desk search by space name.
- Turnaround, capacity and area-group settings come from the location's existing space and day-window data that
  Mobile already loads.
- **Out of scope**:
  - Phase 2 (choosing several spaces at creation, editing the space set);
  - WS3–WS6;
  - `KL-BOOK-013`;
  - `KL-BOOK-008`;
  - showing all spaces for trashed bookings (blocked by the Backend);
  - new filters or analytics.
- Device verification needs an authorised non-production environment with a multi-room booking created on Web Admin.
  If none is available, it is recorded as pending.

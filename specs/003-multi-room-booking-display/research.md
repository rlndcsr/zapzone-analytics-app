# Research: Multi-room Booking Display and Availability (WS2 Phase 1)

Phase 0 for [plan.md](plan.md). The Technical Context has no open unknowns. Each entry below records a design
decision and the source evidence behind it, from static inspection of Mobile `3f363df`, Web Admin `47b70b1` and
Backend `2bbd0fa`.

## R1 — Where the space set comes from, and when it is complete

- **Decision**: treat a booking response as **complete** for spaces when it carries a `time_slots` array. A response
  without one is **partial**.
- **Rationale**:
  - `Booking::getRoomIdsAttribute` derives `room_ids` from `timeSlots` only when that relation is loaded. Otherwise
    it returns `[room_id]`, so `room_ids` alone can't tell a single-room booking from an unloaded multi-room one.
  - The time-slot list is present exactly when the relation was loaded. That makes it the authority marker.
  - Every endpoint Mobile maps loads the relation except `GET /bookings/trashed`: index (and the `updated_since`
    feed, which shares index's `with`), show, location-date, search, export, update, store, status, payment-status,
    check-in, cancel, complete, location and restore.
- **Alternatives rejected**:
  - Trusting `room_ids` alone: it can't distinguish a fallback from a single room.
  - Re-fetching detail for every booking: too costly, and unnecessary.

**Refinement (F2, plan approval 2026-11-29)**: the presence of `time_slots` alone doesn't make a response
authoritative. A response is **complete** only if:
- `time_slots` is an array of well-formed entries (a slot with no room is allowed; a non-integer id is not);
- `room_ids` is absent or valid;
- `room_ids` agrees with the slots and the primary.

The last check is the Backend's own invariant: `room_ids` is built from the loaded slots, with the primary first
when it is among them. Malformed or inconsistent responses are **partial**. They are unioned with the known set and
never shrink it (FR-021). A later complete response removes obsolete spaces.

## R2 — Resolution order and inconsistent data

- **Decision**: assigned ids are the **union** of:
  1. the primary (`room_id`, else `room.id`);
  2. `room_ids` (valid entries only);
  3. slot ids (`slot.room_id`, else `slot.room.id`).

  Order follows that list, with duplicates removed. Names come from the slot's room name, then `room.name` for the
  primary, then `Space #id`.
- **Rationale**:
  - This matches the Backend's own ordering (`room_ids` puts the primary first, then slot order) and Web's
    `bookingSpaces` (slots first, falling back to `room`).
  - Taking the union inside one response means disagreement can only add spaces. An occupied space is never shown as
    free (FR-021).
  - The union is computed per response and never merged with older cached data. A new complete response therefore
    drops obsolete spaces.
- **Alternatives rejected**:
  - Web's "slots, else room" only: it ignores `room_ids`.
  - A union with the cached set: it would keep obsolete spaces.

## R3 — Cache preservation

- **Decision**:
  - `applyBookingChanges` keeps the existing space set when the incoming record is partial, the cached record is
    complete, and the primary room is unchanged. Otherwise the incoming record wins.
  - `mergeBookingInto` already spreads only the patch, and its only caller patches `internalNotes`, so the space set
    survives unchanged.
- **Rationale**:
  - Today every cache writer is either a complete index record (full list, ranges, change feed) or that notes patch.
    The rule adds safety without changing any current path.
  - A space-set change touches the booking (`$booking->touch()` when `roomSetChanged`), so the change feed delivers
    the new complete record.
- **Restore**: `restore` loads `SPACE_RELATIONS`. Mobile's restore flow then calls `onChanged` (the list refetch),
  whose index response is complete.
- **Deleted view**: trashed rows are partial (primary only) and live outside the main cache. This is recorded as
  **KL-BOOK-019** (Backend limitation).

## R4 — Schedule placement (Web parity)

- **Decision**: add `columnKeysFor(booking, knownRoomIds)`. It returns `room-<id>` for each assigned id in
  `knownRoomIds`. If there are none, it returns today's single `columnKeyFor` fallback (package or unassigned).
  Every place that uses `columnKeyFor` for placement, occupancy, neighbours or counting switches to it.
- **Rationale**: this is Web's `columnKeysFor` in `DayScheduleGrid.tsx` and `SpaceSchedule.tsx`.
- **Per-space turnaround and conflicts already follow from this.** Mobile's `turnaroundFor(column)`,
  `schedule.turnaround` and `conflictsWith` already use the column's space for both bookings, the same as Web's
  `column.roomId ?? booking.room_id`. Only Space Schedule's screen-level `occupancyByColumn` reads `b.roomId`
  directly, and it changes to the key's space.

## R5 — Capacity, area spacing and walk-in fit

- **Capacity**:
  - Web's `capacityFor`: with more than one assigned id, sum every space's capacity, and return null if any is
    unknown. Otherwise use the column's capacity.
  - **Decision**: Mobile gets the same helper, fed from the space list the screens already hold.
  - The Backend has no combined-capacity refusal, so this is display parity only (FR-022).
- **Area spacing**:
  - Web's stagger check matches any of the booking's spaces against the peers, using `room_ids` or `[room_id]`.
  - **Decision**: Mobile's `areaStaggerClash` does the same, and the "clash is in this space" test uses the full
    set.
  - The Backend checks every room for stagger (`staggeredRooms`) and only logs it; it is never refused.
- **Walk-in fit and the walk-in clash prompt**: both are column-based. They follow from R4 once neighbour filters
  use `columnKeysFor(...).includes(column.key)`, as on Web.

## R6 — One booking stays one booking

- **Already counted once** (each iterates bookings, not columns), so no change is needed:
  - the day summary's count and guests;
  - Manage Bookings KPIs and week-strip counts;
  - dashboards, which are server metrics;
  - CSV export (one row per raw record);
  - the calendar overlap summary, which de-duplicates by sorted booking-id pair.
- **Must change**:
  - `computeDaySummary.unassigned` moves to "no known assigned space".
  - `buildColumns` must count every assigned space, so "Hide empty spaces" keeps them.
  - Space Schedule's info overlay currently reads conflicts from the first column found. It will merge a booking's
    conflicts across its columns, de-duplicated by the other booking's id and keeping the largest overlap.
- **Rendering**: a booking drawn in two columns uses per-column list keys, and tapping either opens the same booking
  id. No action is duplicated.

## R6b — Room filtering consumers (F3)

Every consumer that filters or groups bookings by space:

| Consumer | Change |
|---|---|
| "Hide empty spaces" (`buildColumns`, used by both schedules) | Counts every assigned **id** |
| Column placement, occupancy and neighbours (both schedules) | `columnKeysFor` over assigned **ids** |
| Walk-in clash lists (calendar ~1678, space-schedule ~2403) | `columnKeysFor(...).includes(column.key)` |
| Area stagger and "clash is here" | `assignedRoomIds` / `holdsRoom` by **id** |
| Day summary "unassigned" | No known assigned **id** |
| Desk search (`checkInWaiverList.ts`) | Free-text match. The row gains `roomNames`, so every assigned name is searched, not only the display string |

- Manage Bookings, the calendars' category filters and check-in lists have **no** room filter. None is added; Web's
  room filter on Bookings has no Mobile counterpart (spec Assumptions).
- Identity, keys, lookups and payloads use `roomId` / `roomIds`, never `roomName`.

## R7 — Display without touching every surface

- **Decision**:
  - The mappers keep `roomId` as the **primary** id, which is what update requests need.
  - `roomName` becomes the **joined display text** ("A, B"). New fields are `roomIds`, `roomNames` and
    `spacesComplete`.
- **Rationale**:
  - Every `roomName` consumer only displays or searches it. Nothing compares or keys on it: the bookings table,
    detail sheet, full view, check-in verification, Activity panel, desk search, Edit Booking's other-bookings list
    and Change Location's destination list.
  - Single-room text is unchanged.
- **CSV export**: its raw rows (`/api/bookings/export`, which loads time slots) use the same resolver for the Room
  column.
- **Not affected**:
  - The scanner's `ScanBooking` carries no space data, and its screen loads the detail.
  - Escape-room `roomName` fields come from other sources.
- **F1 audit (2026-11-29)**: every booking `roomName` read was checked.
  - Display or free-text search only: `BookingsTable:347`, `BookingDetailSheet:640`, `BookingFullView:441`,
    `VerifyBookingDetails:624`, `CategoryActivityPanel:251`, `ChangeLocationSheet:299`, `edit-booking:1330`
    (other bookings) and `checkInWaiverList:175` (search).
  - Not booking-mapper fields: `create-booking` / `manual-booking` / `editBookingAvailability` slot `roomName`,
    `location-requests` request `roomName`, and escape-room `roomName` (`escapeRoomService`).
  - The one identity-like read is `edit-booking:692`, which labels the current space's picker option. It switches
    to `detail.roomNames[0]` (the primary's own name); for a single space that is the same string.
  - No `roomName` is compared, used as a key or lookup, or sent in a payload. The change is safe.

## R7b — Edit Booking safeguards (F4)

Restrictions are enforced in submission logic as well as in the UI:
- `lockedEditFields` forces the primary space and location into every save payload for multi-space bookings,
  including the override retry, which reuses the guarded payload.
- `handleLocationChange` and the slot handler return early.
- The location-request handler refuses when `locationChangeBlocked`.
- `onLocationPress` and `ChangeLocationSheet.save` check `locationChangeBlocked` before any request.

The guard is derived from the loaded `detail` at the moment of use, so stale form state or late async data (slots,
locations) can't change spaces or location. While `detail` is loading, saving is already impossible (`handleSave`
returns early).

## R8 — Existing actions (Q1 = A, Q2 = A)

- **Edit Booking**:
  - Today `updateBooking` sends `room_id` whenever it is set. Backend `update` keeps the extra spaces when `room_id`
    equals the current primary, and returns 422 when it differs.
  - The time-slot picker sets `roomId` from the slot (`edit-booking.tsx:1535`).
  - **Decision**: when `detail.roomIds.length > 1`:
    - show the spaces read-only instead of the picker;
    - ignore the slot's room;
    - always send `detail.roomId`.
  - A time move is checked for every space by the Backend. Its 409 `conflicts`/`requires_override` already drives
    `overlapGateConflicts` → manager override. Any other refusal reaches the existing "Save failed" alert verbatim.
- **Location**:
  - `PATCH /location` (`moveRefusal`) and `POST /location-change-requests` both return 422
    `MULTI_ROOM_MOVE_MESSAGE`.
  - Edit Booking's company-admin location selector resets the space and sends `location_id`. The Backend refuses it
    with "Choose spaces at this location." (`CustomPackagePricer::assess`).
  - **Decision**: for multi-room bookings, all three routes are blocked with the approved wording:
    - the bookings-table location cell shows an alert instead of opening the sheet;
    - the sheet itself carries a defensive guard;
    - the selector and the request form in Edit Booking are replaced by the notice.
  - Single-room paths and their role gating are unchanged.

## R9 — Availability stays advisory

- **Decision**: Phase 1 adds **no** client-side refusal.
- **Rationale**:
  - Booking create flows rely on server availability slots (`available_room_ids`), which the Backend computes per
    room. `isRoomTakenAtTime` and `onlineStartsLost` are therefore unaffected.
  - The Backend's 409/422 remain the final word (FR-022). For multi-room bookings, the Backend always refuses an
    unapproved conflict, with no 'log' let-through.

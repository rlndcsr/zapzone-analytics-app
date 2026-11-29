# Data Model: Multi-room Booking Display and Availability (WS2 Phase 1)

These are client-side shapes only. No API, schema or storage change. Rationale is in [research.md](research.md);
the consumed Backend shape is in [contracts/booking-spaces.md](contracts/booking-spaces.md).

## BookingSpaces (new, `src/lib/bookings/bookingSpaces.ts`)

The resolved space set of one booking response.

| Field | Type | Rule |
|---|---|---|
| `ids` | `number[]` | Union of primary, `room_ids` and slot ids, in that order, without duplicates. Only positive integers (R2) |
| `names` | `string[]` | Same length and order as `ids`. Taken from the slot's room name, then `room.name` for the primary, then `Space #<id>` |
| `complete` | `boolean` | Authoritative only when **all** of these hold (R1, F2):<br>1. `time_slots` is an array;<br>2. every entry is an object whose space id (`room_id`, else `room.id`) is absent/null (a roomless slot) or a positive integer;<br>3. `room_ids` is absent, or an array of positive integers;<br>4. every `room_ids` entry is among the slot ids or the primary (the Backend accessor's own invariant).<br>Anything else is **partial** |

Derived values:
- **Display text**: `names.join(", ")`; empty when there is no space.
- **Primary**: `ids[0] ?? null`, which equals `room_id` whenever `room_id` is valid.

**Explicitly empty**: `time_slots: []` with no `room_id` gives `{ ids: [], names: [], complete: true }`.
`time_slots: []` with `room_id: 5` gives `{ ids: [5], …, complete: true }`, matching the Backend accessor.

## Booking view types (modified, `src/services/bookingsService.ts`)

The fields below are added to `CalendarBooking`, `BookingDetail` and `ScheduleBooking`. `ScanBooking` has no space
data and is unchanged.

| Field | Before | After |
|---|---|---|
| `roomId` | primary id | unchanged (primary; used in update requests) |
| `roomName` | primary name | **display text** of every space (identical for one space) |
| `roomIds` | none | `BookingSpaces.ids` |
| `roomNames` | none | `BookingSpaces.names` |
| `spacesComplete` | none | `BookingSpaces.complete` |

Raw types gain optional `room_ids?: unknown` and `time_slots?: unknown`, which the resolver validates. The CSV
export's raw row type gains the same.

## Assigned rooms for logic (new helper)

`assignedRoomIds(b: { roomId: number | null; roomIds?: readonly number[] })` returns `roomIds` when it isn't empty,
otherwise `[roomId]` when `roomId` is set, otherwise `[]`. The grid helpers' generic constraints add an optional
`roomIds`, so existing callers and tests with only `roomId` behave exactly as before (FR-016).

`isMultiSpace(b)` is `assignedRoomIds(b).length > 1`.

`lockedEditFields(detail, form)` (F4): for a multi-space booking it returns `{ roomId: detail.roomId, locationId:
detail.locationId }` whatever the form holds; otherwise it returns the form's values. Edit Booking applies it when
building every save payload, including the override retry, which reuses that payload.

`locationChangeBlocked(b)` is `isMultiSpace(b)`. It guards all three location routes in their handlers, not only
in the UI.

`bookingSpaceFields(raw)` is the single function every mapper uses for room fields: `roomIds`, `roomNames`,
`spacesComplete` and the display text. It is unit-tested with Backend-shaped payloads (F5), because the services
module can't load under `node --test`.

## Cache state transition (`applyBookingChanges`)

| Cached | Incoming | Result |
|---|---|---|
| none | any | incoming |
| any | complete | incoming (replaces the set; obsolete spaces dropped) |
| known spaces | partial (omitted, malformed or inconsistent), same `roomId` | incoming, with spaces = cached ∪ incoming (cached order first). `spacesComplete = false`, so the next complete record removes anything obsolete |
| known spaces | partial, different `roomId` | incoming. The server changed the primary, so the old set is obsolete |

A patch without space fields leaves the set untouched (`mergeBookingInto` spreads the patch only).

## Schedule column membership

`columnKeysFor(booking, knownRoomIds)` is `room-<id>` for every assigned id in `knownRoomIds`. When that is empty,
it is `[columnKeyFor(booking, knownRoomIds)]` (unchanged fallback: package or unassigned).

| Concern | Rule |
|---|---|
| Placement | One placement per key that has a column |
| Turnaround and conflicts | The column's own space (unchanged mechanism) |
| Occupancy | One range per key, with that key's space turnaround |
| "Hide empty spaces" | A space counts if any booking's keys include it |
| Day summary | `count` and `guests` once per booking; `unassigned` means no known assigned space |
| Capacity | One space: the column's capacity. More than one: the sum of each assigned space's capacity, or null if any is unknown |
| Area stagger | Matches if any assigned space is in the column's area group; "clash is here" means the clashing booking holds the column's space |
| Info overlay | Conflicts merged across the booking's columns, de-duplicated by the other booking's id, keeping the largest overlap |

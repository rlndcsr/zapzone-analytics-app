# Data Model: Multi-room Booking Creation and Editing (WS2 Phase 2)

No persisted data model changes. These are the in-app shapes.

## SpaceSelection (`lib/bookings/spaceSelection.ts`)

| Field / rule | Value |
|---|---|
| `SpaceSelection.ids` | `number[]`: positive integers, distinct, in tap order, length ≤ `MAX_SPACES` (20) |
| `SpaceSelection.main` | `ids[0]`; removing it promotes `ids[1]` |
| `SpaceSelection.toggle` | Tap on a selected id removes it; on an unselected id it appends, unless it is at the cap (`refused: "max"`) or switched off and not assigned (`refused: "switchedOff"`) |
| `SpaceSelection.reset` | Only on a location change or when leaving the custom builder (deliberate) |

## RoomListState

`{ status: "loading" | "error" } | { status: "ready"; rooms: { id; name; isAvailable }[] }`. Only `ready` is
authoritative.

## SpaceFlag

`{ id: number; reason: "missing" | "switchedOff" }`.
- `missing`: the id isn't in a `ready` list.
- `switchedOff`: listed with `isAvailable === false` **and** not in `assigned`.
- An assigned switched-off space shows an informational "Switched off" badge. It isn't a blocking flag.

## Create space fields

`createSpaceFields(ids)`:
- `[]` throws a `RangeError` (callers validate first);
- `[a]` returns `{ room_id: a }`;
- `[a, …]` returns `{ room_id: a, room_ids: [a, …] }`.

## Edit space fields

`editSpaceFields({ custom, complete, loaded, primary, selection })`:

| Condition | Result |
|---|---|
| `!custom` or `!complete` | `{ roomId: <today's value> }`: the caller keeps its existing field (`lockedEditFields` for multi-room) |
| `loaded.length ≤ 1` and `selection.length === 1` | `{ roomId: selection[0] }` (today's single-room request) |
| `selection` equals `loaded` (same ids, same order) | `{ roomId: loaded[0] }` |
| Otherwise (`selection.length ≥ 1`) | `{ roomId: selection[0], roomIds: selection }` |
| `selection.length === 0` | throws (callers block the save first) |

## Request fingerprint (Manual Booking)

Today's custom attempt array, with `selectedRoomId ?? null` replaced by `selection.join(",")`. That makes it
order-sensitive, as on Web. The package fingerprint is unchanged.

## Approval binding

`{ token: string; fingerprint: string }`, held in a ref. `approvalFor(binding, current)` returns the token only when
`binding.fingerprint === current`, and `null` otherwise (the binding is then discarded).

## BookingOutcome (`lib/bookings/bookingOutcome.ts`)

```ts
| { kind: "confirmed"; id: number; referenceNumber: string | null; replay: boolean }
| { kind: "approvable"; conflicts: string[] }
| { kind: "refused"; status: number; code: string | null; message: string | null;
    existingBookingId: number | null; existingReference: string | null }   // ALREADY_BOOKED carries these
| { kind: "unknown" }
```

## BookingAttemptGuard (`lib/bookings/bookingAttemptGuard.ts`, module memory)

| Field | Shape |
|---|---|
| `flight` | Its own `createSingleFlight()` |
| `marks` | `Map<"create:manual" \| "update:<id>", { owner; at; summary; fingerprint (FNV-1a hash); checkoutKey (create only) }>`. No customer or payment data |

| Event | Mark |
|---|---|
| Attempt on a marked key without acknowledgement | `needsAcknowledgement` (nothing sent) |
| `unknown` | Set if absent (the original kept) |
| `confirmed` after acknowledgement, for the **same** fingerprint and key | Deleted |
| `confirmed` replay, or `refused` `ALREADY_BOOKED` for the same key, naming the original | Deleted (the server identified it) |
| Other `refused`, `approvable`, `blocked`, `stale`, refreshes | Unchanged |
| A new owner's attempt | Other owners pruned |

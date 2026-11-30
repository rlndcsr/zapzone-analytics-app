# Research: Multi-room Booking Creation and Editing (WS2 Phase 2)

Static source inspection only: Mobile `d4964e9`, Web `47b70b1`, Backend `2bbd0fa`. Line numbers refer to
`app/Http/Controllers/Api/BookingController.php` unless stated otherwise.

## R1 — Create contract

- **Validation (L596–597):** `room_ids` is `nullable|array|max:20`; `room_ids.*` is `integer|distinct|exists:rooms,id`.
- **Normalisation (L672–690):**
  - The list is deduplicated, keeping the first occurrence.
  - More than one room without a custom package gets a 422.
  - With no `room_ids`, a `room_id` alone becomes `[room_id]`.
  - The primary is `room_id = roomIds[0]`.
- **Custom assessment** (`CustomPackagePricer::assess` L393–420):
  - It needs at least one room, and every room at the location (422 `room_ids`/`room_id`).
  - Switched-off rooms that aren't in `kept_room_ids` get a 422 (`ROOM_SWITCHED_OFF_MESSAGE`).
  - The price is `price(terms, participants, lines)`. **Rooms play no part.** Participants are checked against the
    terms only; **there's no room-capacity check**.
- **Conflicts (L1020–1100):**
  - `roomConflicts(roomIds, …)`, per room.
  - Multi-room with conflicts and no approver token gets a **409**: `{success:false, message:"These spaces are not
    free then: …. Nothing was saved.", requires_override: locationHasApprover, conflicts}`.
  - A single room keeps its enforce/log rules.
  - Area-group stagger is logged only.
  - A past date skips refusal.
- **Atomicity (L1209–1260):**
  - Inside `DB::transaction`, the rooms are locked with `lockForUpdate` (id order).
  - Late conflicts throw `SlotTakenException`, which becomes a 409 after rollback.
  - One `PackageTimeSlot` is written per room.
  - A `QueryException` gives a 422 "We could not save this right now" (rolled back).
- **After commit (L1408):** `rememberCheckoutKey`, notifications and others run, then the response is **201**. No 4xx
  can follow the commit; a failure there is a 500.

## R2 — Checkout key (F2)

- **Storage:** `Cache::put('…'.key, booking_id, now()->addDay())`, **after** commit (L2011–2018). The lookup returns
  `null` on a cache failure.
- **`earlierAttempt` (L1754):**
  - With a key, it looks the cached booking up.
  - `isSameCheckout` (L1785) compares package, location, customer, guest email and name, and the custom-terms
    signature. **It doesn't compare rooms.**
  - If the earlier booking differs, a staff request just creates a new booking.
- **Went through** (`bookingWentThrough`: status confirmed, checked-in or completed, or charged) gives a **409
  `ALREADY_BOOKED`** with `reference_number`, `booking_id` and a staff message.
- **Pending and unchanged** (`isUnchangedRetryOf` L1927: rooms compared as **sorted sets**, lines, text, 30 minutes,
  not charged) gives a **200** `{success:true, message:"Booking already exists", data}`.
- **Consequences:**
  - An unchanged Mobile retry with the same key returns the original booking or names it.
  - A changed request needs a new key (otherwise a pending earlier booking with other rooms isn't an "unchanged
    retry", and a second booking would be created anyway).
  - The cache is the only store: a cache flush or a day's delay removes protection.
- **Decision:** keep Web's ordered fingerprint (the order sets the primary). Rotate only on a submitted fingerprint
  change. Keep the key after an unknown outcome. Record the limits as a KL.

## R3 — Update contract (F4, F5)

| Request | Lines | Result |
|---|---|---|
| `room_ids` present (with or without `room_id`) | L2417–2447 | Full replacement; `room_id = room_ids[0]`; more than one on a non-custom booking gets a 422 |
| Only `room_id` = current primary | L2430–2443 | The set is kept (`[primary, …rest]`) |
| Only `room_id` ≠ primary, multi-room | L2430–2436 | 422 "This booking uses several spaces. Change its spaces in Edit Booking." |
| Neither field | L2449 | `targetRoomIds = currentRoomIds` (`assignedRoomIds` L3262: slot rooms, primary first) |
| `room_id` empty or `room_ids: []` | L2439–2441, L3021 | `PackageTimeSlot::where(booking)->delete()`: **every slot is deleted**. A custom booking is refused by `assess` (needs a room), so Mobile must never send it |
| Add, remove, replace | L3023 `syncRoomSlots` (L3270+) | Removed rooms' slots deleted, new ones created, kept ones re-timed, all in the transaction |
| Reorder only | L2655–2661 | `slotMoved` (the primary changed); `roomsToCheck` = newly occupied = none, so no conflict check |
| Re-time, same set | L2734–2741 | Every room checked, excluding the booking's own slots (`ownSlotIds`), then re-timed by `syncRoomSlots` |
| Custom place edit | L2545–2563 | `assess` with `kept_room_ids = currentRoomIds` and no `client_total`, so the stored total is kept (`keepStoredTotal`). **No reprice** |
| Location change | L2449–2458, pricer L565 | Allowed through PUT with new rooms at the target; refused by `PATCH /location` and location requests. **Mobile keeps it blocked (Q1)** |

**Switched-off rooms (F5):**
- **Kept** = the DB set before the update. So an assigned switched-off room is accepted in an unrelated edit, can be
  re-sent in a changed list, and can be removed or replaced.
- A switched-off room that isn't assigned gets a 422.
- On create, there are no kept rooms, so any switched-off room gets a 422.

**After the transaction:** a 409 (race or `SlotTaken`) or 422 (`RuntimeException`), all rolled back. Success is a
**200** (`array_filter([...])`). No 4xx can follow the commit.

**Responses:** `GET /bookings/{id}` (show) loads `timeSlots:id,booking_id,room_id,status`, so the Phase 1 resolver
marks a fresh detail as `complete`.

## R4 — Override approval (F3)

- **The token** (`OverridePinController` L125–133, L160–195):
  - an encrypted `{purpose:"overlap_override", jti, approver_id, location_id, requested_by, expires_at: now+300}`;
  - accepted only for the same location and before expiry;
  - burnt on first acceptance (`Cache::add('override-token:'.jti)`), even if the save is then refused for another
    reason.
  - **It isn't bound to the booking, rooms, date or time.**
- **Mobile today:**
  - Manual Booking clears `overrideTokenRef` through effects on package, date, time, `selectedRoomId`, location and
    `isCustom`, but **not** on duration, custom terms or participants. `onApproved` re-runs `handleSubmit` with the
    current form.
  - Edit Booking's gate captures `input` and replays exactly it, with the token.
- **Decision:**
  - Manual Booking binds the token to the checkout **fingerprint** captured at the 409. The fingerprint already covers
    location, date, time, duration, ordered rooms, terms, participants, add-ons and package.
  - `onApproved` continues only if the current fingerprint equals the captured one. The token is sent only for that
    fingerprint.
  - Edit Booking already binds by replaying the captured input.
  - The Backend's location-only scope is recorded as a KL: Mobile adds integrity, not authorisation.

## R5 — Outcome classification (F2)

- **Create confirmed:** a 201, or the 200 replay, with `data.id` a positive integer.
  - Today `createBooking` reads `res.data.id` unvalidated. A missing `data` throws a `TypeError`, which currently
    reads as "Failed to create booking", and an id-less `data` would carry on into payment.
  - A guard in the service makes a 2xx without a valid id a typed "unconfirmed reply".
- **Update confirmed:** a 200 with `success: true` and `data.id` equal to the booking id.
- **Refused** (a pre-commit 4xx with a verified body): 403, 409 or 422 with `{success:false, message}` or
  `{message, errors}`. This covers:
  - `ALREADY_BOOKED`, `BOOKED_SAME_TIME` and the custom codes;
  - a staff-login refusal;
  - a declined blocked period (`apiRequest` throws a 409 with the body);
  - the change-reason handling (global).
- **Approvable:** a 409 with `requires_override === true`, through the existing `overlapGateConflicts`.
- **Everything else is unknown:** status 0, 5xx, 404, 429, any other shape, a non-API throw, or an unconfirmed reply.
- **401** is global and never settles.
- **Card and WS5 ordering:** the card charge and `recordPaymentGuarded` already run only after `createBooking`
  resolves. With the id guard they never run on an unknown outcome. **No conflict with the card sequence.**

## R6 — Unknown-outcome guard (F2)

- **Reuse:** `lib/singleFlight.ts` `createSingleFlight` (Feature 002, also behind WS5's guard). It gives a
  synchronous, owner-scoped, ticketed lock.
- **New state:** a small module `lib/bookings/bookingAttemptGuard.ts` holding marks
  `Map<key, {owner, at, summary}>`.
  - Keys are `create:manual` and `update:<id>`.
  - The summary is non-sensitive: guest initials, date, time and number of spaces. It never holds payment data.
- **Why not reuse WS5's `recordingGuard`:** it is shaped around payment replies and payment copy. Generalising it would
  touch committed WS5 code; this module copies its proven lifecycle instead.
- **Lifecycle:**
  - An unknown outcome sets the mark (a later unknown keeps the original).
  - Clearing happens on an acknowledged confirmed create or update, or when the server identifies the original
    booking (200 replay, or `ALREADY_BOOKED` sent with the original key).
  - Refreshes, refusals (other than `ALREADY_BOOKED` for the same key) and changed keys never clear it.
  - A different owner prunes it.
- **Late replies:** the owner check (token), plus a screen check (mounted, and for Edit the same booking id).

## R7 — Stale selection (F1)

- **Manual Booking custom rooms** come from the location list (`customRooms`, with status `idle|loading|ready|error`)
  and Edit Booking's from `fetchRooms`. `RoomOption` carries `isAvailable`.
- **Decision:** a pure `flagSelection(selection, list, assigned)`:
  - only when the list status is `ready`, it flags `missing` (not listed) and `switchedOff` (listed, unavailable, and
    not assigned);
  - otherwise it returns no flags.
  - Submission is blocked while any flag exists.
  - The location change and leaving the builder stay deliberate resets (with a short notice when something was
    selected).

## R8 — Pricing independence (F6)

- Mobile's custom quote is `customQuoteFromInput(terms, participants, lines)`, with no rooms.
  `validateCustomTerms` uses `roomId` only to require a space; it takes `roomIds.length > 0` instead.
- Edit Booking adds no money field for room changes, and the Backend keeps the stored total.
- Fees, `fee_support_id` (WS4) and WS5 bodies are untouched.

## R9 — Presentation

- Chips reuse the existing chip styling in `CustomSpacePicker` and Manual Booking's flexible picker. The "Main" tag
  is a small static `Text`.
- **No dynamic classes on persistent elements:** NativeWind post-mount upgrade note.
- **No availability preview:** there's no API for custom-space availability, Web has none, and no new API is allowed.
  The server's 409 is authoritative.
- `combinedCapacity` may show "Combined capacity N" as information only; there's no enforcement.

## R10 — Baseline

At `d4964e9`: 2,351 tests, 2 TypeScript errors (`payments.tsx` L366/367), lint 0/46. The tree is identical to the
WS5 implementation (`5ac1027`), so it doesn't need re-measuring.

## R11 — Existing-booking recovery (R2) and shared callers (R3)

- **The 200 replay.** `isUnchangedRetryOf` requires a pending booking, not "charged" (`bookingWasCharged`: completed
  or refunded payment rows only), unchanged, under 30 minutes.
  - A gateway charge whose outcome was unknown may have no payment row yet. Re-charging on a 200 could then charge
    twice.
  - **Decision:** a 200 or `ALREADY_BOOKED` starts **no** payment and names the booking. Staff take payment from it
    (Process Payment in-store; card via the existing tools).
  - This needs no new workflow and changes no gateway call; it only stops an automatic charge in this one replay
    case.
- **Callers.**
  - `createBooking`: Create Booking wizard (unchanged) and Manual Booking (now `createBookingWithOutcome`).
  - `updateBooking`: Edit Booking, `EditDurationSheet`, `ProcessPaymentSheet` (WS5). The new parameters are
    optional; no other caller's body or behaviour changes (`room_ids` is only serialised when non-empty).

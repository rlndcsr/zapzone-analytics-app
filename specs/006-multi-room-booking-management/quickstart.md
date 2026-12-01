# Quickstart: Validating Multi-room Booking Creation and Editing (WS2 Phase 2)

Use synthetic data in an authorised non-production environment only. Make no real bookings or payments.

## Baseline (`d4964e9`)

- `npm test`: 2,351 tests passing;
- `npx tsc --noEmit`: 2 errors (`payments.tsx` L366/367);
- lint: 0 errors and 46 warnings.

## Automated validation

1. `node --test` on the new test files.
2. `npm test`.
3. `npx tsc --noEmit`: the 2 baseline errors only.
4. `npm run lint`: compared line by line.
5. `git diff --check`, `git diff --stat`, and no mixed line endings in any file.

## Fixture matrix

| # | Module | Case | Expected |
|---|---|---|---|
| 1 | spaceSelection | toggle in order; tap again removes; remove the main promotes the next | ordered ids; main = `[0]` |
| 2 | spaceSelection | a duplicate tap; the 21st space | no duplicates; `refused: "max"` |
| 3 | spaceSelection | newly select a switched-off space; an assigned switched-off space stays and can be re-added | `refused: "switchedOff"`; allowed |
| 4 | spaceSelection | flag with a `ready` list missing an id / listing it unavailable; with `loading` or `error` | flags; **none** |
| 5 | spaceSelection | blockers: empty; flagged | messages; submit blocked |
| 6 | spaceSelection | `createSpaceFields([])` / `[a]` / `[a,b,c]` | throws / `{room_id}` / `{room_id, room_ids}` |
| 7 | spaceSelection | edit: package; incomplete; unchanged; add; remove; main change; replace; reduce; empty | as in contracts (empty throws) |
| 8 | spaceSelection | Manual Booking custom body with 1 space vs the frozen `d4964e9` builder output; with 3 spaces | byte-identical; differs only by `room_ids` |
| 9 | spaceSelection | custom fingerprint: same set and order; reordered; added | equal; differs; differs |
| 10 | spaceSelection | approval binding: same fingerprint; changed rooms, date, duration or terms | token; `null` |
| 11 | bookingOutcome | 201 / 200 replay with a valid id; 2xx without `data`; id 0 or string; PUT id mismatch | confirmed (replay flag); unknown |
| 12 | bookingOutcome | 409 `requires_override:true` + conflicts; 409 without the flag; `ALREADY_BOOKED`; 403 and 422 shapes; 422 `errors` | approvable; refused; refused with the existing reference; refused |
| 13 | bookingOutcome | 0, 404, 429, 500, 502, 504; HTML 403; a non-API throw | unknown |
| 14 | bookingAttemptGuard | same key in the same tick | second `blocked` |
| 15 | bookingAttemptGuard | unknown sets the mark; a later attempt without acknowledgement gives `needsAcknowledgement` and sends nothing | — |
| 16 | bookingAttemptGuard | acknowledged + confirmed clears; replay or `ALREADY_BOOKED` (same key) clears; other refused, approvable or unknown keeps the original | — |
| 17 | bookingAttemptGuard | owner change gives stale (nothing set); a new owner prunes | — |
| 18 | customBooking | `isCustomSlotClosed` with several rooms: any closed | warning |
| 20 | customBookingRequest | 1 space vs the frozen `d4964e9` literal; 3 spaces; fees with `fee_support_id`; empty | byte-identical; `room_ids` after `room_id` only; money fields equal; throws |
| 21 | spaceSelection | edit single-space stays single; reduce to one from several | `{roomId}`; `{roomId, roomIds:[x]}` |
| 22 | bookingAttemptGuard | same request after navigation keeps fingerprint and key; a changed request or key confirmed doesn't clear; `identified` with another key doesn't clear | per data-model |
| 23 | spaceSelection | `verifyAssignedSpaces`: same set (any order, same main); other main; first-only (older server); no slots; null | confirmed; contradicted; contradicted; unconfirmed; unconfirmed |
| 24 | bookingUpdateBody | Edit Duration and Process Payment bodies; omitted, valid, empty, duplicate, zero or misplaced `room_id` | unchanged; no `room_ids`; ordered; RangeError |
| 25 | bookingAttemptGuard | A unknown → B unknown → back to A (A's key); B confirmed or identified keeps A; cap 20 | per data-model |
| 26 | bookingOutcome | existing-booking and spaces-unconfirmed copy | reference; "This attempt didn't start a payment"; no checkout-again wording |
| 19 | regression | WS4 fee rows and `fee_support_id`; WS5 bodies and outcome tests; Feature 002 suites; Phase 1 `bookingSpaces` tests | unchanged, passing |

## Device checks (pending)

- **D001.** Manual Booking: select 3 spaces, see the Main tag and the order, remove the main one, hit the 20 cap,
  change location (reset notice).
- **D002.** Remove a selected space at the location in another tab, then refresh: the chip is flagged and submit is
  blocked. With the network off during the refresh: nothing changes.
- **D003.** A conflict on one of 3 spaces: the gate lists it. Change the time, then approve: the token isn't used, and
  staff are told to resubmit.
- **D004.** Edit Booking: add, remove, change the main space, reduce to one, edit notes only. A booking whose detail
  is incomplete stays read-only.
- **D005.** Network off during create: "Booking status unknown"; no payment starts; the next submit asks for
  acknowledgement; an unchanged retry returns the original booking.
- **D006.** Network off during an edit save: "Changes not confirmed"; the form is kept; acknowledgement is needed;
  "Reload booking" re-seeds.
- **D007.** Sign out during a pending create: nothing appears for the next account.

## Integration checks (pending, non-production)

- **I001.** Create with 3 spaces: `room_ids`, `time_slots`, the calendar and Space Schedule agree.
- **I002.** Edit add, remove, main change, reduce and re-time: the server set matches each time; an unrelated edit
  keeps every space.
- **I003.** An assigned switched-off space survives an unrelated edit and a changed list; a newly selected one gets a
  422.
- **I004.** A multi-room conflict refused (409); the approved retry with the bound token succeeds once.
- **I005.** A pending custom create times out, then an unchanged retry: 200 "Booking already exists". A confirmed one:
  `ALREADY_BOOKED` with its reference.
- **I006.** Against an older (pre-`2bbd0fa`) server, if one exists: a 3-space create is reported "saved — check its
  spaces", and no payment starts.

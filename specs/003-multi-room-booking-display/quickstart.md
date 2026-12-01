# Quickstart: Validating Multi-room Booking Display (WS2 Phase 1)

A validation guide only. Shapes are in [data-model.md](data-model.md) and [contracts/booking-spaces.md](contracts/booking-spaces.md).

## Baseline (record before implementation)

From the repository root:

```bash
npm test                 # expect all passing (count recorded at implementation start)
npx tsc --noEmit         # expect exactly the 2 baseline errors in src/app/payments/payments.tsx
npm run lint             # expect 0 errors (46 warnings baseline)
```

## Automated validation (after implementation)

```bash
node --test --no-warnings src/lib/bookings/bookingSpaces.test.ts
node --test --no-warnings src/lib/bookings/bookingSync.test.ts src/lib/bookings/spaceScheduleGrid.test.ts
node --test --no-warnings src/lib/calendar/dayGrid.test.ts src/lib/calendar/dayGridSlots.test.ts
npm test && npx tsc --noEmit && npm run lint
git diff --stat && git diff --check
```

Expected: every new and existing test passes; `tsc` and lint match the baseline; the diff touches only the files
listed in [plan.md](plan.md).

## Fixture scenarios the tests must cover

| # | Scenario | Expected |
|---|---|---|
| 1 | Legacy: `room_id` 3, no `time_slots`/`room_ids` | ids `[3]`, partial; placement, occupancy, capacity and text identical to today |
| 2 | Multi: `room_id` 3, slots 3 and 5 | ids `[3,5]`, complete, "A, B"; in columns 3 and 5 |
| 3 | Inconsistent: `room_ids [3]`, slots 3 and 5 | ids `[3,5]` (union) |
| 4 | Malformed: ids `"x"`, `0`, `-1`, duplicates, nameless slot | ignored or de-duplicated; nameless gives `Space #id` |
| 5 | Explicitly empty: `time_slots []`, `room_id` null, then `room_id` 3 | `[]` complete, then `[3]` complete |
| 6 | Per-space turnaround: 15 min in A, 30 min in B | occupancy end = length + 15 in A, + 30 in B |
| 7 | Conflict in B only | clash in column B; overlap summary has one pair |
| 8 | Capacity: 20 + 30, 40 guests | 40/50, not over; any unknown capacity gives no figure |
| 9 | Area stagger: multi-room booking in B, peer C | clash found for column C; "here" in B |
| 10 | Hide empty: B held only as a secondary space | column B kept |
| 11 | Day summary | count and guests once per booking; unassigned = no known space |
| 12 | Cache: complete A,B then complete A,C | A,C (B dropped) |
| 13 | Cache: complete A,B then partial A (same primary) | A,B kept |
| 14 | Cache: complete A,B then partial C (primary changed) | C |
| 15 | Cache: notes patch | space set untouched |

## Device verification (pending unless an authorised non-production environment exists)

Use a multi-room custom booking **created on Web Admin** in a non-production environment. Don't create or change
bookings in production.

1. **Day grid and Space Schedule for its date.** The booking shows in every assigned space. Each space shows its own
   turnaround band. A walk-in isn't offered in either space during the booking.
2. **Bookings table, detail sheet, full view, check-in verify, Activity panel, desk search ("B") and CSV export.**
   All spaces are listed, and there is one CSV row.
3. **Edit Booking** (a multi-room booking **without** a complete custom space set; since Feature 006, complete custom
   bookings have editable spaces, covered by Feature 006 D004 and I002).
   - Spaces show read-only, and choosing a time slot doesn't change them.
   - Saving a notes change keeps every space. Confirm with a reload, or on Web Admin.
4. **Location changes.** The location cell, Edit Booking's location selector, and the request form each show
   "Changing the location of a multi-room booking is not currently supported." No request is sent.
5. **Delete, then restore** (non-production only). The deleted view shows the primary space only (KL-BOOK-019). After
   restore and refresh, every space is back.
6. **Single-room bookings.** Every surface and action is unchanged.

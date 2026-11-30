# Contract: booking spaces as Mobile sends and reads them (WS2 Phase 2)

Source: `zapzone-backend@2bbd0fa`. The Backend is unchanged. All values below are synthetic.

## Create (`POST /api/bookings`, Manual Booking custom path)

| Selection | Fields added to today's body |
|---|---|
| `[12]` | `room_id: 12` (**today's request, byte-identical**) |
| `[12, 15, 9]` | `room_id: 12, room_ids: [12, 15, 9]` |
| `[]` | Never sent (blocked) |

Every other key is unchanged: `custom_package`, participants, duration, `total_amount`, `amount_paid`,
`applied_fees` (with `fee_support_id`), add-ons, `checkout_key`, `overlap_override_token` (bound) and so on.

## Update (`PUT /api/bookings/{id}`, Edit Booking)

| Booking | Selection vs loaded | Fields |
|---|---|---|
| Package booking | — | Today's `room_id` |
| Custom, incomplete data | — | Today's (`lockedEditFields`: the loaded primary) |
| Custom, complete, single space | `[12]` → `[15]` | `room_id: 15` (today's request) |
| Custom, complete | Unchanged `[12,15]` | `room_id: 12` (set kept; re-timed if the date or time changes) |
| Custom, complete | Add: `[12,15,9]` | `room_id: 12, room_ids: [12,15,9]` |
| Custom, complete | Remove: `[12]` | `room_id: 12, room_ids: [12]` |
| Custom, complete | Main changed: `[15,12]` | `room_id: 15, room_ids: [15,12]` |
| Custom, complete | Replace: `[20,21]` | `room_id: 20, room_ids: [20,21]` |
| Any | `[]` | Never sent: `bookingUpdateBody` refuses an empty or invalid set or a `room_id` ≤ 0 before any request (V3) |

`location_id` is never changed for a multi-room booking (Q1).

## Replies

| Reply | Mobile outcome |
|---|---|
| 201 `{success:true, data:{id>0, reference_number, room_ids, time_slots…}}` | confirmed create. With several spaces, only if `data`'s complete space set equals the request (main first); otherwise saved, check its spaces, **no payment** (V1) |
| 200 `{success:true, message:"Booking already exists", data:{id>0…}}` | existing booking: **no payment started**, reference shown (R2) |
| 200 `{success:true, data:{id === booking}}` on PUT | confirmed update. With an explicit `room_ids`, its complete space set must match; otherwise "Changes saved — check the spaces" (V1) |
| 2xx without a valid `data.id` (or id ≠ booking on PUT) | **unknown** |
| 409 `{requires_override:true, conflicts:[…]}` | approvable (bound gate) |
| 409 `{success:false, code:"ALREADY_BOOKED", reference_number, booking_id, message}` | refused (names the original booking; clears the create mark for the same key) |
| 403, 409 or 422 with `{success:false, message}` or `{message, errors}` | refused (the message is shown) |
| 401 | global teardown |
| 0, 5xx, 404, 429, other | **unknown** |

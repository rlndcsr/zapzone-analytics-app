# Consumed Contract: Booking Space Fields and Multi-room Refusals (Backend `2bbd0fa`)

Mobile **consumes** this contract and doesn't change it. Sources:
- `app/Models/Booking.php` (`getRoomIdsAttribute`, `$appends`);
- `app/Http/Controllers/Api/BookingController.php` (`SPACE_RELATIONS`, `update`, `updateLocation`);
- `app/Services/Checkout/CustomPackagePricer.php` (`assess`, `moveRefusal`);
- `app/Http/Controllers/Api/LocationChangeRequestController.php` (`store`).

## Booking space fields

```jsonc
{
  "room_id": 12,                         // primary space, or null
  "room": { "id": 12, "name": "Party Room A" },
  "room_ids": [12, 15],                  // appended on every booking; complete ONLY when time_slots was loaded
  "time_slots": [                        // present only when the relation was loaded
    { "id": 901, "booking_id": 77, "room_id": 12, "status": "booked", "room": { "id": 12, "name": "Party Room A" } },
    { "id": 902, "booking_id": 77, "room_id": 15, "status": "booked", "room": { "id": 15, "name": "Party Room B" } }
  ]
}
```

- `room_ids` puts the primary first (when it is among the slots), then the slot rooms by slot id.
- Without loaded slots, it is `[room_id]`, or `[]` when there is no room.
- Every slot shares the booking's date, start time and length.
- Several spaces are possible only for custom-package bookings.

## Endpoint coverage (Mobile callers)

| Endpoint | `time_slots` | Mobile mapper |
|---|---|---|
| `GET /api/bookings` (list, ranges, day lists, `updated_since` feed) | yes | `mapBooking`, `mapScheduleBooking` |
| `GET /api/bookings/{id}` | yes | `mapBookingDetail` |
| `GET /api/bookings/location-date` | yes | `mapScheduleBooking` |
| `GET /api/bookings/export` | yes | CSV raw rows |
| `GET /api/bookings/search` | yes | (waiver linking; display only) |
| status / payment-status / check-in / location / update / restore responses | yes | (refresh paths) |
| `GET /api/bookings/trashed` | **no**: primary only | `mapBooking` (partial; KL-BOOK-019) |

## Refusals Mobile must surface (never bypass)

| Call | Condition | Response |
|---|---|---|
| `PUT /api/bookings/{id}` | `room_id` ≠ current primary on a multi-room booking | 422 "This booking uses several spaces. Change its spaces in Edit Booking." |
| `PUT /api/bookings/{id}` | time/date move clashes in any space, no approval | 409 `{ message: "These spaces are not free then: …", conflicts[], requires_override }` |
| `PUT /api/bookings/{id}` | `location_id` change on a multi-room custom booking | 422 `room_ids` "Choose spaces at this location." |
| `PATCH /api/bookings/{id}/location` | multi-room custom booking | 422 `MULTI_ROOM_MOVE_MESSAGE` |
| `POST /api/bookings/{id}/location-change-requests` | multi-room custom booking | 422 `MULTI_ROOM_MOVE_MESSAGE` |

Phase 1 sends neither `room_ids` nor a changed `room_id` for multi-room bookings. It doesn't offer location changes
for them (FR-018, FR-019).

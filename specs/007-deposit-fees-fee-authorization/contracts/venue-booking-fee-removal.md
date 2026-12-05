# Contract: Venue booking fee removal (Q5-A)

## Removed server contract (`2cb5913`)

| Before (`94a2273`) | After (`2cb5913`) | Mobile today (`d550e56`) | Mobile after this feature |
|---|---|---|---|
| `GET /api/booking-fee?location_id=N` → the location's `booking_fee_percent` (`BookingFeeController`) | Route and controller deleted → 404 | `fetchBookingFeePercent` called on every Edit Location open by a company admin; against `2cb5913` it fails, the field locks with "The current booking fee couldn't be loaded…", and an error report is filed | Not called. `fetchBookingFeePercent` deleted |
| `PUT /api/locations/{id}` validates `booking_fee_percent` (`numeric|min:0|max:10|decimal:0,2`, company admins) | Key no longer validated, so dropped silently; the column is dropped by the migration | Sent only when changed from a loaded value (`bookingFeePayload`) | Never sent. The rest of the PUT body is byte-identical to today's body without the fee key |
| `locations.booking_fee_percent` | Dropped; any rate > 0 converted into three deposit fee supports (spec "Migration review") | Typed in `locationsService.ts` L135 | Type removed |

## Kept (historical data, display and money paths)

| Data / helper | Where | Status |
|---|---|---|
| `payments.booking_fee` (total deposit fee charged on a customer card payment) | `paymentsService.ts` L58–61, L312; `payments.tsx`; `PaymentsTable.tsx`; `order-details.tsx` L999–1001; `refundOutcome.ts`; accounting cards; receipts | Unchanged |
| `parseBookingFee`, `withBookingFee`, `bookingFeeLine` | `src/lib/payments/bookingFee.ts` L12–39 | Kept, with their tests |
| `bookingFeePayload` (booking `applied_fees` row serialiser) | `src/lib/pricing/appliedFeeIdentity.ts` L65 | Unrelated; kept |
| `payments.booking_fee_lines` | — | Not read (Q6-A) |

## Removed Mobile code (production-unused after the field goes)

| Symbol | File | Only users |
|---|---|---|
| `fetchBookingFeePercent` | `src/services/locationsService.ts` L155–174 | `attendants.tsx` |
| `booking_fee_percent?` (input type) | `src/services/locationsService.ts` L131–135 | `attendants.tsx` |
| `BOOKING_FEE_MAX_PERCENT`, `BOOKING_FEE_PERCENT_ERROR`, `bookingFeeText`, `sanitizeBookingFeeInput`, `validateBookingFeePercent`, `bookingFeePayload` | `src/lib/payments/bookingFee.ts` L45–93 | `attendants.tsx`, `bookingFee.test.ts` |
| `bookingFeePercentLabel` | `src/lib/payments/bookingFee.ts` L41–43 | `bookingFee.test.ts` only (Web uses it only for named lines, Q6-A) |
| Edit Location fee state, load, validation, payload and UI | `src/app/user-managements/attendants.tsx` L42–48, L540–546, L1257–1288 (fee parts), L1290–1357 (fee parts), L2611–2640+ | — |

Acceptance (SC-003): a source search of `src/` finds no `/api/booking-fee`, no `booking_fee_percent` and none of the
removed symbols. `parseBookingFee`, `withBookingFee` and `bookingFeeLine` still resolve.

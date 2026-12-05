# Requirements PDF 12-03 — booking fee, accounting cards, waiver text editor

**Track:** Lightweight SDD for the display-only and settings parts. The booking-fee items change what staff see
about money on refunds and voids, so they touch payments: **developer approval of this record is still
required** (constitution II/IV). Mobile sends no booking fee and changes no amount it charges, refunds or voids.
**Status:** Implemented 2026-12-03 at the developer's request ("align the app with the website and backend").
Approval pending. **Device check pending.**

**Parity source:** Web Admin `zappoint@78beb5d`, Backend `zapzone-backend@84e1e19`, Mobile base `c5bdb7c`.

## Parity classification

| Web/Backend change | Mobile |
| --- | --- |
| Booking fee charged at customer checkouts (package, attraction, event, cart), `BOOKING_FEE_CHANGED` refusal | **Not applicable.** Mobile is staff-only. Backend `PaymentController::charge` sets the fee only when `! $staffPayer`, and `GET /api/booking-fee` answers `applies: false` to staff. Mobile keeps sending no `booking_fee` (server fee 0 = shown fee 0). |
| Customer portal, confirmation and already-booked screens | **Not applicable** (customer web only). |
| Party page opens with the link key alone; key kept out of URL and analytics | **Not applicable** (customer web page). |
| Check-in QR in the email body (Backend only) | **No Mobile change.** |
| Admin payments, refunds, voids show the fee and the total with it | **Implemented.** |
| Location settings booking fee field (company admins) | **Implemented.** |
| Accounting: Booking Fee, Deposits, per-category cards; Gross Sales and Customer Fees leave the summary; Manage Cards; card drill-down | **Implemented.** |
| Waiver text editor: preview, validation, per-location versions, restore | **Implemented** in SMS Notifications. |

## Behaviour

### 1. Booking fee display
- `PaymentRow.bookingFee` from `payments.booking_fee` (`parseBookingFee`: number or decimal string above 0, else 0).
- Payments cards and table: "+$x booking fee" under the amount; "-$x booking fee returned" on refunded and voided
  rows. Order details: "+ $x booking fee [returned]". Stat totals add the fee (web `charged`). CSV gains
  "Booking Fee".
- Payment detail sheet: "Booking fee" / "Charged to card" (or "Booking fee returned" / "Returned to card").
- Refund confirmation: Mobile refunds in full, so the whole fee goes back (`BookingFee::refundShareCents`); the
  message names amount + fee and the card total. Void confirmation names the whole charge with the fee.
- Refund outcome reads `booking_fee_refunded` / `booking_fee_voided` (optional `bookingFee` on the outcome) and
  words the notices as the web RefundModal does. `amount` stays the server's pre-fee amount.

### 2. Location booking fee (Edit Location sheet, `attendants.tsx`)

> **Superseded by spec 007** (`specs/007-deposit-fees-fee-authorization/`, 2026-12-05). Backend `2cb5913` and
> Web `1857a4d` removed the per-location booking fee setting; fees on online card payments are now "Add on deposit"
> Fee Supports. Mobile removed this field, `fetchBookingFeePercent` and the setting helpers in `bookingFee.ts`.
> The display of fees already recorded on payments (§1) is unchanged. The text below is kept as history.

- Shown to `company_admin` only (the Backend refuses others with 403). The current value comes from
  `GET /api/booking-fee?location_id=` (`percent`), because `/api/mobile/locations` does not carry it.
- Validation as the web/Backend: 0–10, up to two decimals, blank = 0. Sent only when changed. If the current
  value can't be loaded the field is locked and a save leaves the fee untouched. Surcharge warning copied from web.

### 3. Accounting
- Cards (web order): Qty Sold, Discounts, Tax Charged, Total Billed, Collected (incl. booking fees), Booking Fee,
  Deposits, Authorize Payment, Gateway Net, then "Collected by category" from `primary.category_cards`.
- Manage Cards: per-user hidden list via `GET/PUT /api/accounting-analytics/card-preferences`, shared with the web;
  optimistic, one save at a time, rolls back to the last confirmed list on failure.
- Every card opens a drill-down sheet (`GET /api/accounting-analytics/card-detail`) scoped to the figures shown
  (the loaded selection, not a newer one still loading): totals chips, unlinked-paid note, Gateway Net math,
  bookings & purchases (record and category cards), payments with refunds/voids, 200-row limit with Show all.
- The category rows keep showing gross sales, so the web's "Collected (before booking fee)" relabel has no
  Mobile counterpart.

### 4. Waiver text editor (SMS Notifications)
- Segment label "Waivers"; location-version badge; `{{waiver_link}}` first among merge fields for waiver texts.
- Debounced (350 ms) `POST /api/sms-notifications/preview`: sample-rendered text, counts, and server problems;
  Save is disabled while the current draft has problems.
- Company-wide waiver texts with a `default_key` list their location versions (open one to edit) and can add a
  version for a free location (`POST …/{id}/location-versions`). A version can be deleted (confirmation) so the
  location uses the company wording again. "Restore default" applies to defaults and location versions
  (`canRestoreDefault`, Backend `isBodyCustomized` / `resetDefault`).

## Authorization and data exposure
No new data leaves the device. Fee setting: Backend-enforced company-admin check (403). Card detail / preferences:
`staff` middleware and `resolveReportScope`. SMS location versions: Backend `denyStaffElsewhere` and company
location rules. Mobile role checks are UX only.

## Known gaps / open items
- **Refund confirmation after earlier partial refunds** (pre-existing): Mobile's confirmation names the payment's
  full amount, not the remaining refundable amount; the fee line inherits that. The server decides the real
  amounts and the outcome notice reports them.
- Void success still shows no notice on Mobile (pre-existing); the confirmation names the total.
- Accounting comparison period is not offered on Mobile (pre-existing), so cards have no "vs" line.

## Verification
- `npx tsc --noEmit`: clean. ESLint on changed files: no errors.
- `npm test`: 2479 pass, 0 fail. New/updated: `bookingFee.test.ts`, `accountingCards.test.ts`,
  `refundOutcome.test.ts`, `smsText.test.ts`.
- **Not done:** Android/iOS device checks and requests against a live non-production server.

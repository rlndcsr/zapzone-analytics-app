# WS1 — Custom-package categories compatibility

**Track:** Lightweight SDD · **Status:** Approved 2026-11-29; implemented, reviewed and committed (`3f363df`) · **Date:** 2026-11-29 · Verification status at closeout (2026-12-02): [Testing and quality §4.1](../../docs/architecture/testing-and-quality.md)
**Parity source:** Web Admin `47b70b1` (BANG handoff 11-26) · Backend `2bbd0fa` · Mobile base `83672a6`

## Problem and evidence

The Backend now accepts only a fixed list of custom-package categories. Mobile still offers the venue's general
categories, so a custom booking from Mobile is refused unless a category happens to share a fixed label's exact name.

- Backend: `CustomPackagePricer::CUSTOM_CATEGORIES` (`app/Services/Checkout/CustomPackagePricer.php:49`) is the
  list. `normalizeTerms` (line 171) accepts `custom_package.category` only if it is in that list, compared exactly.
  Otherwise it returns 422 `custom_package.category` "Choose a category from the list.". The one exception is an edit
  that keeps the booking's stored category.
- Backend: `GET /api/bookings/custom-package/categories` (`routes/api.php`, inside the `staff` group) returns
  `{ success: true, data: string[] }` (`BookingController::customPackageCategories`, line 2210).
- Web: `ManualBooking.tsx` and `EditBooking.tsx` switched to `bookingService.getCustomPackageCategories()`. It drops
  any non-string or blank entry.
- Mobile: `src/app/bookings/manual-booking.tsx:761-778` loads the list from `GET /api/categories` (`fetchCategories`).
  It sends `custom_package.category` (`customBooking.ts:449`). `validateCustomTerms` (`customBooking.ts:525`) only
  checks that a category is present.
- Other Mobile custom-package workflows: none. Only Manual Booking creates custom bookings, and Edit Booking doesn't
  send `custom_package`. The other `fetchCategories` callers are attraction and package management, which are out of
  scope.

**Evidence level:** the incompatibility is confirmed from source. No production failure was observed, and no live
request was made.

## Intended behaviour

1. When the custom-package form is active, Manual Booking loads its category options from
   `GET /api/bookings/custom-package/categories`. It shows them in the order the Backend returns them and sends the
   chosen value byte-for-byte. Mobile does not hardcode the labels.
2. Mobile parses the response defensively. It keeps string entries that aren't blank and drops duplicates, without
   rewriting the values. An unexpected shape counts as an empty list, not a crash. A body marked
   `success: false` counts as a failed load and shows the error/Retry state. This refinement was added during
   implementation, following the approval note that unsuccessful responses must be handled safely.
3. The existing loading, error-with-Retry and empty-list states stay. The empty-list hint no longer says to "Add one on
   Create Package", because the list is now Backend-defined.
4. Each time a list loads, a selected category that isn't in it is cleared. Validation then shows "Choose a category."
5. Validation is refused when the selected category isn't in the loaded list, including while the list is loading or
   has failed. The message matches the Backend's: "Choose a category from the list.". Submission stays blocked as it
   is today when `customErrors` is non-empty.

## Scope

**In scope:** loading, parsing, selection handling, validation and messages for the custom-package category in Manual
Booking.

**Out of scope:**
- `GET /api/categories` and its other callers (attractions, packages).
- Non-custom bookings.
- Pricing, fees, discounts, payments, checkout keys and the rest of the booking payload.
- Edit Booking.
- WS2–WS6.
- Any Backend or Web change.

**Proposed files:**
- `src/lib/bookings/customBooking.ts`: a pure parser for the response, a "keep the selection only if listed" helper,
  a `categories` validation context, and message updates.
- `src/services/bookingsService.ts`: `fetchCustomPackageCategories(token)` through `apiRequest`.
- `src/app/bookings/manual-booking.tsx`: switch the loader, clear a stale selection after each load, and pass the
  loaded list and status to `validateCustomTerms`.
- `src/lib/bookings/customBooking.test.ts`: focused tests.

## Acceptance criteria

- AC1: Custom mode requests `/api/bookings/custom-package/categories`, and nothing else for categories.
- AC2: The options equal the Backend list after defensive filtering, in the Backend's order.
- AC3: The submitted `custom_package.category` is exactly one of the loaded values.
- AC4: The loading, error/Retry and empty states behave as before; Retry fetches the list again.
- AC5: While the list is loading, has failed or is empty, no category can be chosen and the booking can't be
  submitted.
- AC6: A selection that isn't in a newly loaded list is cleared and the booking can't be submitted until a valid
  category is chosen.
- AC7: Non-custom Manual Booking and every other screen that uses `/api/categories` are unchanged.
- AC8: Outside the category code, the diff doesn't touch pricing, fees, discounts, payment or submission logic.

## Verification

- Unit tests (`node --test`):
  - The parser handles a valid list, mixed or invalid entries, blanks, duplicates, `{data}` vs a bare array, and
    `null`/an unexpected shape.
  - The stale-selection helper keeps, clears and handles an empty selection.
  - `validateCustomTerms` handles a listed category, an unlisted one, no list loaded and a missing category.
- Regression: `npm test`, `npx tsc --noEmit` (the 2 baseline TypeScript errors are recorded, not fixed), `npm run lint`,
  and `git diff --stat` / `git diff --check`, confirming that only the proposed files changed.
- Device check (pending unless an authorized non-production environment is available):
  - The options match the Backend list.
  - Turning off network access shows Retry.
  - A custom booking submits without a 422.
  - No real booking is created in production.

## Unresolved decisions

None material.

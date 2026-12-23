# Booking site welcome pop-up setting (`welcome_popup_enabled`)

**Track:** Lightweight SDD. One company setting on the Settings screen, using an existing Backend route: no booking,
payment or session change.

**Status:** Requested by a developer on 2026-12-23 ("add the website's new change to the analytics app"). Implemented
and verified automatically the same day. Developer review and a device check are pending.

**Parity source:** Web Admin `a804358` and Backend `7ecd4a3`, both 2026-12-23. In this developer's layout they are
the sibling `bng-fe` and `bng-be` checkouts, not the `zappoint` and `zapzone-backend` folders that
`DEVELOPMENT_GUIDELINES.md` names. The developer pointed at these repositories for this change.

## Objective and evidence

Company admins can turn the booking site's welcome pop-up on or off from Mobile, as they can on Web. When it is on,
first-time visitors to a location page are asked for their name and phone number.

**Backend `7ecd4a3`:**
- **Column:** `companies.welcome_popup_enabled boolean default false` (migration `2026_12_23_000001`). The `Company`
  model makes it fillable and casts it to `boolean`.
- **Read:** `GET /api/companies/{id}` (`staff` middleware plus the controller's company guard) returns the company
  model. The key is absent when the column doesn't exist.
- **Write:** `PUT /api/companies/{id}` (`staff:company_admin|admin|location_manager`), with the rule
  `welcome_popup_enabled: sometimes|required|boolean`.
  - When the field is sent, any role other than company_admin and admin gets a 403: "Only a company admin can turn the
    welcome pop-up on or off."
  - The reply is the updated company.
- **Booking site:** `GET /api/storefront/brand` reports the value, and `false` when the column is missing.

**Web Admin `a804358`:** Settings > **Booking Site** card, shown to `company_admin` only.
- The row reads "Welcome pop-up", with these status lines:
  - "On — first-time visitors to a location page are asked for their name and phone number"
  - "Off — visitors go straight to the location page"
  - "Checking…" while loading, and an error line if the read fails.
- A Turn On / Turn Off button sends `{ welcome_popup_enabled }`.
- Reads use `=== true`, so a missing value is off.
- A save counts only when the reply states the sent value. Otherwise it shows "could not be saved yet". A failed
  request shows the server's message or a fallback.
- A successful save shows the toast "Welcome pop-up turned on" or "Welcome pop-up turned off".

**Mobile `588f208`:** no support.

## Intended behaviour (implemented)

1. A **Booking Site** section sits above Integrations on Settings and is shown only when the role is `company_admin`.
   It reacts to account switches.
2. The row has Web's label and status lines. It uses a switch, the Mobile convention for on/off rows (Dark Mode), in
   place of Web's text button.
3. The switch is disabled while loading or saving. It moves only after the reply confirms the sent value.
4. **Read failure:** the row shows "Couldn't check right now — tap to try again" and retries on tap. Web says to reload
   the page, which has no Mobile equivalent.
5. **Save outcomes:**
   - An unconfirmed reply shows Web's "could not be saved yet" alert.
   - A failed request shows the server's message (for example the 403), the network or timeout message, or Web's
     fallback.
   - A success shows Web's toast for 3 seconds.
6. Double taps are guarded. A reply that arrives after an account switch is ignored.

## Scope and affected files

- **New:**
  - `src/lib/settings/welcomePopup.ts` and its test: parsing, reply confirmation, role gate, copy and error message.
  - `src/services/companySettingsService.ts`: GET and PUT through `apiRequest`.
  - `src/components/settings/BookingSiteCard.tsx`.
- **Changed:** `src/app/settings/settings.tsx` adds the section and the success toast.
- **Docs:**
  - **BR-STAFF-010** (new).
  - **KL-ADMIN-011** (new): the server also allows `admin`, but neither app shows that role the switch.
  - The Settings feature entry.
- **Out of scope:**
  - The pop-up itself, which is booking-site only.
  - Any other company field.
  - Any Backend or Web change.

## Acceptance criteria

1. Only a `company_admin` sees Settings > Booking Site.
2. The row shows the server's value. A missing value shows off.
3. Turning the switch on sends exactly `{ "welcome_popup_enabled": true }` and turning it off sends `false`. The
   switch flips only when the reply states that value.
4. An unconfirmed reply, a 403, a 422 or a network failure leaves the switch where it was and shows a message.
5. A read failure shows the retry line, and tapping the row reloads.

## Verification

- `src/lib/settings/welcomePopup.test.ts`: 12 tests.
- `npm test` passed: 2,765 of 2,765.
- `npx tsc --noEmit`: no errors.
- `expo lint` on the changed files: no problems.
- **Pending:** an Android device check against a server with migration `2026_12_23_000001`:
  - turn the pop-up on and off;
  - reload Settings;
  - confirm the booking site's location page follows the setting;
  - confirm that a location manager doesn't see the section.

## Compatibility and release

- JavaScript-only change, so OTA-compatible. No native or configuration change.
- **Backend `7ecd4a3` with its migration is a prerequisite** for saving.
  - On an older server, the row shows off and a save reports "could not be saved yet".
  - With the new code but no migration, the save fails with the server's error.

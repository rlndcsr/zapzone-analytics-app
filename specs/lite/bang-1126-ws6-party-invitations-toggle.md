# WS6 — Party invitations package toggle (`party_invites_enabled`)

**Track:** Lightweight SDD. The change is one package setting in create, edit and duplicate: no booking, payment or
pricing change. The customer-facing Party Organizer stays out of scope (approved decision D4).

**Status:** Approved 2026-12-01 with decisions D1–D2 and refinements F1–F3 (below). Implemented and verified
automatically on 2026-12-01, then reviewed and committed (`6e5e699`). Integration and scenario-level device checks are
pending; see [Testing and quality §4.1](../../docs/architecture/testing-and-quality.md) for the status at closeout
(2026-12-02).

**Parity source:** Web Admin `47b70b1` (BANG handoff 11-26), Backend `2bbd0fa`, Mobile base `2bd5e81`.
- Web Admin's checkout is now `0c2c955`: 11 later commits ("fix form validation issues", PayPal and Stripe card
  fields). None touch party invitations (checked: no `party_invite` in `47b70b1..0c2c955`).

## Objective and evidence

Staff can switch a package's party invitations on or off from Mobile, as on Web. When on, the booking confirmation
email links the customer to the Party Organizer (`EmailNotificationService` L777, `PartyOrganizerController` L251).

**Backend `2bbd0fa`:**
- **Column:** `party_invites_enabled boolean default false`, after `invitation_download_link` (migration
  `2026_11_27_000004`). The `Package` model makes it fillable and casts it to `boolean`.
- **Validation:** `sometimes|boolean` in `StorePackageRequest` (L47) and `UpdatePackageRequest` (L48).
  - Omitted on create: the default `false`.
  - Omitted on update: unchanged, because `$package->update($validated)` only writes validated keys.
  - `null` or a non-boolean: 422.
- **Responses:** store, show and update return `PackageResource` with `'party_invites_enabled' => (bool) …`, and so
  does the list (`index`).
  - On an unmigrated database the cast turns a missing value into `false`, which is misleading.
  - Before `2bbd0fa` the key is **absent** from responses and the rule doesn't exist, so a sent value is silently
    dropped from `$validated`: no error, and nothing saved.
- **Package types:** there's no type condition in validation or the model, so it applies to every package. Custom
  packages are booking terms, not `Package` rows, so they never have it.
- **Authorisation:** unchanged. It goes through the existing package store and update routes, with their staff and
  location checks.

**Web Admin `47b70b1`:**
- **Create and Edit Package:** a checkbox labelled **"Send party invitations and waivers"**, with the helper text
  "When on, the booking confirmation email includes a link where the customer signs in to invite their party guests,
  send waiver links and see who has signed."
  - It sits right after the invitation template, before Online availability (Create) or Display Order (Edit).
  - The create default is `false`, and it is always sent.
  - Edit starts from `pkg.party_invites_enabled ?? false` and always sends it.
  - It shows for every package type, with no role condition.
- **Duplicate** (`Packages.tsx` L573): reloads the package (`getPackage`) and sends
  `party_invites_enabled: original.party_invites_enabled ?? false`. That copies the original's value.
- **Lists and detail:** no column, filter or export for this field.

**Mobile `2bd5e81`:** no support anywhere (`party_invites` appears nowhere in `src`).
- **Create** (`app/packages/create-packages.tsx`, `createPackage`): the field isn't sent, so new packages get the
  Backend default `false`. That matches Web's default, but staff can't turn it on.
- **Edit** (`app/packages/edit-packages.tsx`, `updatePackage`): the field is never sent, so an edit always keeps the
  stored value. That's safe, but staff can't change it.
  - A failed detail load shows the existing error state, and the form isn't shown.
  - `available_online` already uses the model to follow: send only when changed, then check the reply
    (`onlineNotApplied`).
- **Duplicate** (`duplicatePackage` in `services/packagesService.ts`, called only from
  `components/ui/PackageActionsSheet.tsx`, which `app/packages/packages.tsx` opens): the field
  isn't copied, so a copy of an enabled package comes out **disabled**. That is a parity gap with Web.
- **Detail mapping** (`fetchPackageDetail` in `services/packagesService.ts`): the field isn't mapped.
- `app/packages/create-custom-packages.tsx` is a placeholder stub and isn't applicable.

## Intended behaviour

1. **Reading the value:** a new pure helper maps the response field. `true` or `false` gives a boolean; a missing,
   null or non-boolean value gives **unknown** (`null`), never a guessed default.
2. **Create:**
   - The toggle starts **off**, as on Web.
   - The create request always carries `party_invites_enabled` as the toggle's boolean (Web parity).
   - The reply is checked in both directions (F1). If it doesn't state the sent value (contradicted, missing or
     malformed), the package is still reported created, and the message adds the "could not be confirmed" note. That
     includes the existing "Partly saved" message for a schedule failure.
   - All other fields are unchanged.
3. **Edit:**
   - The toggle starts from the package's fresh detail.
   - If the value is **unknown**, the toggle is shown disabled with "The current setting couldn't be determined, so it
     can't be changed here.", and the field is **never sent**.
   - If known, the field is sent **only when staff changed it** (D1, the `available_online` pattern). Unrelated edits,
     and a change that was switched back, keep the stored value by omission.
   - After saving a change, the reply is checked in both directions (F1), with the same note.
   - If the form stays open after saving (the existing "online setting not applied" case), the switch is re-based on
     what the reply stated, or disabled if it stated nothing, so a second save can't resend or mis-compare.
   - A failed detail load keeps the existing error state: no form, no save.
4. **Duplicate:**
   - Copies the original's value from the reloaded detail when it is known (`true` or `false`) (D2).
   - Omits the field when unknown, so the Backend default `false` applies, and the "Duplicated" message says the
     original setting couldn't be verified or copied (F2).
   - When a known value was sent, the reply is checked in both directions (F1), with the same note.
   - No extra request and no retry.
5. **Placement and copy (Web parity):** the label "Send party invitations and waivers" and Web's helper text, right
   after the invitation link field on both forms. It uses the existing Mobile switch or checkbox row style, for every
   package type, with no role gating beyond the existing package permissions.
6. **No other surface:** no list column, filter, detail row or export (Web has none).

## Scope and affected files

**In scope (changed files as implemented):**
- **New** `src/lib/packages/partyInvites.ts`, and its test:
  - `partyInvitesFrom(raw)`: `boolean | null` (strict `typeof`, no truthiness);
  - `partyInvitesCreateField(value)`;
  - `partyInvitesEditValue(loaded, current)`: the value, or `undefined` when unknown or unchanged;
  - `partyInvitesDuplicateField(source)`: `{}` when unknown;
  - `confirmPartyInvites(sent, returned)`: `confirmed`, `contradicted` or `unconfirmed`;
  - `partyInvitesReplyCheck(sent | undefined, returned)`: `null` when nothing was sent;
  - `partyInvitesAfterSave(sent, check)`: the edit form's new baseline;
  - `partyInvitesNote(check, { sourceUnknown })`: the partial-success line, or `null`;
  - copy strings (Web's label and helper text, the unknown note, the two feedback notes).
- **New** `src/lib/packages/duplicatePackageBody.ts`, and a frozen-payload test: the duplicate body moved verbatim
  out of `duplicatePackage`, plus the D2 field.
- **New** `src/components/ui/PartyInvitesField.tsx`: label, helper text, switch, and the disabled unknown state.
  The shared `ToggleRow` is unchanged.
- `src/services/packagesService.ts`:
  - `PackageDetail.partyInvitesEnabled: boolean | null`;
  - `CreatePackageInput.partyInvitesEnabled: boolean` (required; one caller) and optional
    `UpdatePackageInput.partyInvitesEnabled`;
  - `createPackage` and `updatePackage` also return the reply check (`partyInvites`);
  - `duplicatePackage` uses the builder and also returns `partyInvites` and `partyInvitesNotCopied`.
  - Existing return fields are unchanged, and every caller was audited (one each).
- `src/app/packages/create-packages.tsx`, `src/app/packages/edit-packages.tsx`: the field, its state and the notes.
- `src/components/ui/PackageActionsSheet.tsx`: the "Duplicated" message adds the note when it applies.
- Docs:
  - `docs/business-rules/packages-and-pricing.md`: **BR-PKG-015** (new), the party invitations setting.
  - `docs/features/packages-and-pricing.md`: package definitions.
  - `docs/KNOWN_LIMITATIONS.md`: **KL-PKG-025** (new). An older or unmigrated server can't store the setting; the
    unmigrated `(bool)` cast reports `false`. IDs checked free.

**Out of scope:**
- The customer Party Organizer, public party routes, guest invitations, waiver bulk invites, notifications and
  messaging.
- Any Backend or Web change.
- Package list or table redesign.
- Custom-package bookings (they have no package row).

## Acceptance criteria

1. Create with the toggle untouched sends `party_invites_enabled: false`; switched on, it sends `true`. Every other
   key in the create request is unchanged.
2. Edit starts the toggle from the fresh detail (`true` or `false`).
   - An unchanged toggle sends no `party_invites_enabled`, so unrelated edits preserve the stored value.
   - A changed toggle sends the new boolean.
3. A detail without a boolean value shows the toggle disabled with the note, and never sends the field.
4. A failed detail load shows the existing error and no form.
5. Duplicate copies a known value (`true` or `false`) and omits an unknown one, saying it wasn't copied. Every other
   duplicate key is unchanged.
6. Whenever a value was sent (create, a changed edit, a duplicate of a known source), a reply that contradicts it or
   doesn't state a boolean shows the "could not be confirmed" note. The save itself is still reported as done, and
   nothing is retried.
7. No list, filter, export or detail-view change.
8. WS1–WS5, WS2 Phase 2 and Feature 002 are unaffected.

## Edge cases

- **Unmigrated database on new code:** the reply's `(bool)` cast says `false`. A requested `true` then shows the
  note, and a requested `false` looks confirmed although nothing was stored (harmless: the email link stays off).
- **Older Backend (pre-`2bbd0fa`):** the field is silently dropped, and the reply has no key. Every create shows the
  note, a duplicate says the setting wasn't copied, and edit shows the toggle disabled.
- **Package toggled on Web while open on Mobile:** Mobile sends only a changed value, so it never reverts Web's
  change unless staff changed the toggle too (last write wins: an existing package-edit limitation).

## Verification

- **Focused tests** (`partyInvites.test.ts`, 33 with `duplicatePackageBody.test.ts`):
  - create default and explicit `true`/`false`;
  - strict parsing, and known `false` versus unknown;
  - edit unchanged, false → true, true → false, changed-then-reverted and unknown;
  - duplicate with `true`, `false` and unknown;
  - confirmation matched and contradicted in both directions, and missing or malformed replies;
  - the post-save baseline, partial-success feedback and unknown-source feedback;
  - Web's copy verbatim.
- **Request regression:** `duplicatePackageBody.test.ts` freezes the pre-WS6 duplicate body and checks that only
  `party_invites_enabled` was added. Create and update wiring is checked by `tsc` and review, because the services
  and screens can't load under `node --test`.
- **Project checks:** `npm test` (baseline 2,402), `npx tsc --noEmit` (the 2 baseline errors in `payments.tsx`),
  `npm run lint` (0/46, line by line), `git diff --check`.
- **Integration and device (pending, authorised non-production server and synthetic data only):**
  - create enabled and disabled packages, then reload them to check the stored value;
  - enable and disable existing packages;
  - an unrelated edit keeps the setting;
  - duplicate enabled and disabled packages;
  - unknown-value and older-Backend behaviour;
  - control placement and interaction on Android;
  - the confirmation email's Party Organizer link, where applicable. No real customer invitations, waivers or
    notifications.

## Compatibility and release

- **Backend `2bbd0fa` or later (with migration `2026_11_27_000004`) is a release prerequisite** for the setting to
  take effect.
- On older servers Mobile stays safe: it never claims the setting was saved, it disables the edit toggle, and it
  never sends a guessed value on edit.

## Approved decisions (deliberate differences from Web Admin's requests)

- **D1 — Edit sends the field only when changed.** Approved 2026-12-01. Web always sends it. Mobile sends it only
  when the loaded value is known and staff changed it; an unchanged or switched-back value is omitted, which is the
  Backend's verified "keep" path and can't overwrite an unknown value.
- **D2 — Duplicate copies a known value and omits an unknown one.** Approved 2026-12-01. Web sends
  `original.party_invites_enabled ?? false`. Mobile never substitutes a guessed value.

## Final refinements (approved 2026-12-01)

- **F1 — Confirmation in both directions.** Every sent value (`true` or `false`) is compared with the reply's
  boolean: confirmed, contradicted, or unconfirmed when missing or malformed. Missing, null, numeric and string values
  are never read as booleans. A contradicted or unconfirmed result keeps the save reported as done and adds "The
  package was saved, but the party invitation setting could not be confirmed. Please check the package settings." No
  retry, and no prompt to repeat the create or duplicate.
- **F2 — Unknown duplicate source.** The field is omitted, the duplicate proceeds unchanged, and the message says "The
  original package's party invitation setting couldn't be verified, so it wasn't copied. Please check the copy's
  settings." It never claims the setting is on or off.
- **F3 — Backend and migration compatibility.** Verified against Backend `2bbd0fa`:
  - before it, the field is dropped silently and is absent from replies;
  - with it, every package response returns the field;
  - without migration `2026_11_27_000004`, the `(bool)` cast returns a misleading `false`.
  A matching reply proves only the serialised value, not that the database stored it. Backend `2bbd0fa` or later,
  with the migration applied, is a release prerequisite (KL-PKG-025). A non-production persistence check (reload after
  save) stays pending.

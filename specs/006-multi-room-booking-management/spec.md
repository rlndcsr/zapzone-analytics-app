# Feature Specification: Multi-room Booking Creation and Editing (WS2 Phase 2)

**Feature Branch**: None created. Spec directory `006-multi-room-booking-management`. Creating a branch was not
authorised, and no `before_specify` hook is registered.

**Created**: 2026-12-01 | **Status**: The plan was conditionally approved 2026-12-01 with the final refinements
R1–R5, then implemented, reviewed and committed (`2bd5e81`). Q1 = A, Q2 = A and Q3 = A, F1–F6 and R1–R5 are applied.
No `[NEEDS CLARIFICATION]` markers remain. Verification status at closeout (2026-12-02):
[Testing and quality §4.1](../../docs/architecture/testing-and-quality.md).

**Track**: Full SDD (booking creation, editing, availability, conflict handling and checkout integrity).

**Input**: Developer brief "WS2 Phase 2: Multi-room Booking Creation and Editing", then "WS2 Phase 2 — Specification
Approval and Technical Planning". Approved decision D1: read side first (Feature 003, committed), then create and
edit.

This specification authorises no Web Admin, Backend, dependency, native, release or Spec Kit change, and no live or
sandbox booking or payment.

## Clarifications

### Session 2026-12-01

- **Q1 = A.** Edit Booking keeps cross-location moves of multi-room custom bookings blocked. Change Location, the
  location sheet and location requests stay blocked. No add-on reconciliation or location-transfer work.
- **Q2 = A.** Manual Booking and Edit Booking get accurate unknown-outcome handling **with** the transaction
  safeguards in F2, not just new wording.
- **Q3 = A.** The main (primary) space carries a small "Main" tag, and the ordered selection summary is kept. This is
  an approved Mobile UX enhancement beyond Web parity.
- **Approved scope:**
  - Manual Booking creates multi-room custom bookings.
  - Edit Booking edits a custom booking's room assignment only, and only with complete authoritative space data:
    add, remove, replace, reorder, change the main space, reduce to one, and keep the rooms through unrelated edits
    and re-times.
  - At most 20 unique rooms.
  - The existing authorised override flow.
  - Package bookings stay single-room.
- **Final refinements (plan approval):**
  - **R1** (checkout-key lifecycle and its limits): FR-006 and FR-014.
  - **R2** (existing-booking recovery and payment integrity): FR-014a.
  - **R3** (shared service compatibility): FR-017.
  - **R4** (approval bound in both screens to the current form): FR-008a.
  - **R5** (warning lifecycle): FR-014 to FR-016.
- **Final targeted verification (approved, 2026-12-01):**
  - **V1** (multi-space persistence): FR-018.
  - **V2** (existing-booking wording): FR-014a.
  - **V3** (empty-list boundary): FR-019.
  - **V4** (several unresolved requests): FR-014 and FR-016.
- **Refinements:**
  - **F1** (stale selection): FR-002 and FR-002a.
  - **F2** (unknown outcomes and the checkout key): FR-006 and FR-013–FR-016.
  - **F3** (binding the override approval): FR-008a.
  - **F4** (authoritative space data): FR-005 and FR-005a.
  - **F5** (switched-off rooms): FR-010.
  - **F6** (pricing and payment regression): FR-004 and FR-007.

---

## Context and Evidence Baseline

| Repository | Revision | Notes |
|---|---|---|
| Mobile | `main` @ `d4964e9` | Clean apart from this spec directory. Ahead of origin by 3 unpushed commits (`9a7387f`, `b738211`, `d4964e9`), all preserved |
| Web Admin | `zappoint@47b70b1` | Clean |
| Backend | `zapzone-backend@2bbd0fa` | Clean |

All findings come from static source inspection. See [research.md](research.md) for line references.

### Phase 1 (Feature 003, committed) as it stands

`src/lib/bookings/bookingSpaces.ts`:
- `resolveBookingSpaces` returns ordered `ids` (primary first), `names`, and `complete`. `complete` is true only for a
  well-formed `time_slots` list that agrees with `room_ids`.
- The other helpers are `keepKnownSpaces` (a cache merge that never shrinks), `isMultiSpace`, `combinedCapacity`,
  `lockedEditFields`, `locationChangeBlocked`, `MULTI_ROOM_SPACES_NOTICE` and `MULTI_ROOM_LOCATION_MESSAGE`.

The rule is BR-BOOKING-020; the limitation is KL-BOOK-019.

### Verified Backend contract (summary; details and lines in research.md)

**Create**:
- **Request:**
  - `room_ids` is an array of at most 20 distinct, existing ids. A duplicate gets a 422.
  - More than one room on a non-custom booking gets a 422.
  - The primary is `room_ids[0]` in request order. `room_id` alone means one room.
- **Custom assessment:**
  - At least one room is required, and every room must be at the booking's location (422).
  - A switched-off room gets a 422.
  - The price depends only on terms, participants and add-ons, so it is independent of rooms.
  - **No room capacity is checked.**
- **Conflicts:** every room is checked. A multi-room conflict is always a 409 `{success:false, message,
  requires_override, conflicts}` unless an override token is sent.
- **Atomicity:** rooms are locked, conflicts re-checked, and one slot per room written, all in one transaction.
- **Responses:** 201 with `data` (the booking, including `room_ids` and `time_slots`). An unchanged keyed retry of a
  pending booking returns 200 "Booking already exists" with the same booking. A keyed retry of a booking that went
  through gets a 409 `ALREADY_BOOKED` with `reference_number` and `booking_id`.
- **Checkout key:** a cache entry (one day) written **after** commit. The replay match ignores rooms, and the
  unchanged-retry check compares rooms as **sorted sets**.

**Update**:

| Sent | Result |
|---|---|
| `room_ids` (both fields, or alone) | `room_ids` wins: full replacement, and the primary becomes `[0]` |
| Only `room_id`, equal to the current primary | The set is kept and re-timed when the date or time moves |
| Only `room_id`, different from the primary, on a multi-room booking | 422 |
| Neither field | The set is kept |
| `room_id` empty, or `room_ids: []` | **Every slot is deleted** (a custom booking is then refused by the assessment) |

- **Custom place edits** are assessed with `kept_room_ids` = the current set:
  - a switched-off room the booking already holds stays allowed;
  - a switched-off room that is newly added gets a 422;
  - the stored total is kept (no reprice).
- **Conflict scope:** when the time is unchanged, only newly occupied rooms are checked; when the time moves, all
  rooms are. The same multi-room 409 applies.
- **Atomicity:** slots are synchronised inside the transaction (`syncRoomSlots`). A race or a rollback gives a 409 or
  422.
- **Statuses:** a success is a 200. Every 4xx is returned before commit or after a rollback; a failure after commit
  can only be a 500.

**Override token**:
- An encrypted payload with purpose and **location only**.
- It expires after 300 s and is single-use: it is burnt on first acceptance, even if that save is then refused.
- It is **not bound to the booking, rooms, date or time**.

**`GET /bookings/{id}`** loads `timeSlots`, so a fresh detail resolves as `complete`.

### Web Admin `47b70b1`

- **Manual Booking and Edit Booking (custom bookings):**
  - Toggle chips in selection order; the primary is the first.
  - Edit sends `room_ids` when the booking was loaded from the server or the selection changed.
  - The fingerprint includes the ordered ids.
  - There's no cap, no primary marker and no availability preview.
- A custom location change clears the rooms (excluded on Mobile, Q1).

### Mobile `d4964e9` entry points (in scope)

| Entry point | Today | Phase 2 |
|---|---|---|
| Manual Booking, custom builder (`app/bookings/manual-booking.tsx`, `CustomSpacePicker` in `components/bookings/CustomPackageFields.tsx`) | Single `selectedRoomId`; `room_id`; fingerprint has `selectedRoomId`; the approval token is cleared by effects (but not by duration, terms or participants); `createBooking` reads `res.data.id` unvalidated; every failure shows "Failed to create booking" | Multi-select; `room_ids`; ordered fingerprint; bound approval; classified outcomes and guard |
| Edit Booking (`app/bookings/edit-booking.tsx`) | Single room select (`fetchRooms`, with `isAvailable`); Phase 1 locks spaces and location for multi-room bookings; the override gate replays the captured input; other failures show "Save failed" | Custom and complete: chips plus set-aware serialisation; classified outcomes and guard |
| Create Booking wizard, Change Location, location requests | Packages only, or refused for multi-room bookings | Unchanged |

---

## Booking-operation outcomes (F2)

| Outcome | Evidence | What staff see |
|---|---|---|
| **Confirmed create** | 201, or 200 "Booking already exists", with an object `data` holding a positive integer `id` | The success copy plus every space. Only now may WS5 recording or a card charge start |
| **Confirmed update** | 200 with `success: true` and an object `data` holding the booking's `id` | The success copy |
| **Approvable conflict** | 409 with `requires_override === true` and a `conflicts` list | The override gate, bound to the request (F3) |
| **Confirmed refusal** | 403, 409 or 422 with a JSON body `{success:false, message:string}` or `{message:string, errors:{…}}`. This includes `ALREADY_BOOKED` (whose reference is shown), the custom codes, a non-approvable conflict, a race or rollback, and a declined blocked-period prompt | The server's message (or the existing specific copy). The form is kept |
| **Unknown** | Everything else: status 0, any 5xx, a 2xx without a valid `data.id`, any other status or body shape, a non-API throw | "Booking status unknown" / "Changes not confirmed" (FR-013–FR-016) |

The 401 handling (global teardown) is unchanged.

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Book a custom package across several spaces (Priority: P1)

**Independent Test**:
- build the create request for 1, 2 and 20 spaces through the production builder;
- compare the 1-space request with the frozen `d4964e9` request;
- refuse a 21st space and an empty set;
- check stale-room flagging.

**Acceptance Scenarios**:

1. **Given** a custom package, **When** staff tap spaces, **Then** each becomes selected in tap order. The first shows
   a **"Main"** tag, and the summary lists them in order.
2. **Given** a selection, **When** staff tap a selected space, **Then** it is removed. Removing the main space promotes
   the next.
3. **Given** 20 selected, **When** staff tap another, **Then** it isn't added, and staff see "A booking can hold at
   most 20 spaces."
4. **Given** none selected, **Then** submission is blocked by the existing "select a space" validation, and nothing is
   sent.
5. **Given** one space, **Then** the request is byte-identical to today's single-room custom request.
6. **Given** two or more spaces, **Then** the request differs only by `room_ids` (ordered) and `room_id = room_ids[0]`.
7. **Given** a location change, or leaving the custom builder, **Then** the selection is deliberately reset (shown to
   staff).
8. **Given** a successful refresh of the location's spaces that no longer lists a selected space, or lists it as
   switched off, **Then** that chip is flagged ("No longer available at this location" / "Switched off"), and
   submission is blocked until staff remove or replace it. Nothing is dropped silently.
9. **Given** a failed or incomplete refresh, **Then** nothing is flagged or removed.
10. **Given** an added space, **Then** it is appended to the selection.
11. **Given** a date and time, **Then** the blocked-period warning considers every selected space.
12. **Given** a confirmed create, **Then** the confirmation, detail, calendar and Space Schedule show every space, and
    WS5 recording runs exactly as today.

---

### User Story 2 - Conflicts, and approvals bound to the request (Priority: P1)

**Independent Test**: simulate the 409 shapes; approve; change rooms, date, time, duration or terms before
continuing; confirm the token isn't sent.

**Acceptance Scenarios**:

1. **Given** a 409 with `requires_override: true`, **Then** the gate lists the server's conflicts.
   - Approving resends **once**, with the token, **only if** the request fingerprint (location, date, time, duration,
     ordered rooms, terms, participants, add-ons, package) is unchanged since the conflict.
   - Otherwise the token is discarded, and staff are told the booking changed and must be submitted again.
2. **Given** an approval token held for one fingerprint, **When** any approval-relevant field changes, **Then** the
   token is discarded and never sent.
3. **Given** a 409 without `requires_override` (or false), **Then** staff see the server's message, the selection is
   kept, there's no gate and nothing is retried.
4. **Given** a 422 for a space (wrong location, switched off, deleted), **Then** its message is shown and the
   selection kept.
5. **Given** any client-side space status, **Then** it is never presented as a guarantee that the booking will
   succeed.

---

### User Story 3 - Change a custom booking's spaces in Edit Booking (Priority: P1)

**Independent Test**: from a complete detail, run each operation through the production edit serialiser. Unrelated
edits and incomplete data produce today's request, and empty sets are refused.

**Acceptance Scenarios**:

1. **Given** a custom booking with complete space data from the fresh detail, **Then**:
   - chips show the location's spaces;
   - the assigned ones are selected in order, with the main one tagged;
   - assigned spaces missing from the list or switched off are still shown, flagged.
2. **Given** add, remove, replace, reorder (main changed) or reduce-to-one, **Then** the save sends `room_ids`
   (ordered) and `room_id = room_ids[0]`.
3. **Given** unrelated edits or a re-time with the spaces untouched, **Then** the save omits `room_ids` and sends
   `room_id` = the loaded main space. The server keeps (and re-times) every space.
4. **Given** an empty selection, **Then** the save is refused locally, and nothing is sent.
5. **Given** an assigned switched-off space, **Then** it may stay selected or be removed. It may be re-added before
   saving, because it is still held. A switched-off space that isn't assigned can't be selected.
6. **Given** incomplete space data (`spacesComplete` false, or the detail refresh failed), **Then** the spaces stay
   read-only with the Phase 1 notice, and the save sends today's locked `room_id`.
7. **Given** a non-custom booking, **Then** today's single select is kept, and `room_ids` is never sent.
8. **Given** a room-only change, **Then** no money field is added. The server keeps the stored total, and the terms
   stay non-editable (KL-BOOK-008).
9. **Given** a multi-room booking, **Then** the location selector stays blocked (Q1 = A).

---

### User Story 4 - Unknown booking outcomes are protected, not reported as failures (Priority: P1)

**Independent Test**: simulate status 0, 5xx and malformed 2xx for create and update; check the copy, the kept form,
the guard prompts, the key lifecycle, and that no payment starts.

**Acceptance Scenarios**:

1. **Given** Manual Booking's create ends **unknown**, **Then**:
   - staff see "Booking status unknown — it may have been saved. Check Bookings before creating it again.";
   - the form and checkout key are kept;
   - no card charge or payment recording starts;
   - nothing is retried;
   - the session is marked with an unresolved create.
2. **Given** an unresolved create, **When** staff submit any Manual Booking in the same session (changed or not),
   **Then** they must first acknowledge "An earlier booking (guest, date, time) could not be confirmed. Verify Bookings
   before creating another." Cancel sends nothing.
3. **Given** the acknowledged resubmission is unchanged (even after leaving and reopening Manual Booking), **Then**
   it reuses the original checkout key, so the server's replay can return the original booking (200, or
   `ALREADY_BOOKED` with its reference). That resolves the uncertainty, the reference is shown, and **no payment is
   started** for it (FR-014a).
4. **Given** the form changed, **Then** a new key is used. A changed key never resolves the earlier uncertainty: the
   mark is cleared only by a confirmed create **after** acknowledgement, or by the server identifying the original
   booking.
5. **Given** Edit Booking's save ends unknown, **Then**:
   - staff see "Changes not confirmed — reopen the booking to check whether they were saved.";
   - the form keeps the intended changes;
   - the booking lists are marked stale;
   - a resubmission of that booking needs acknowledgement;
   - nothing is retried.
6. **Given** a refresh after an unknown update (whether it fails or shows no change), **Then** it doesn't count as
   proof that the update failed, and it doesn't clear the mark. Reloading the form from the server is an explicit
   staff action.
7. **Given** a reply that arrives after a sign-out or account switch, or after the screen moved to another booking,
   **Then** it shows nothing and changes no state.
8. **Given** a confirmed create followed by a WS5 recording outcome, **Then** the WS5 copy is unchanged.

---

### Edge Cases

- **Duplicate chip taps** toggle; the selection never holds duplicates (Backend `distinct` as backstop).
- **A space deleted after selection** is flagged by an authoritative refresh. Otherwise the server's 422 is shown.
- **Two devices editing one booking**: the Backend locks and re-checks; the last write wins for the set (KL).
- **Capacity**: there's no Backend check for custom bookings, and Mobile adds no rule. Combined capacity may be
  shown for information only.
- **Past dates**: the Backend skips conflict refusal.
- **Feature 002** restore, and KL-BOOK-019, are unchanged.
- **Card payment in Manual Booking**: the charge starts only after a confirmed create (today's order), never after an
  unknown one.

---

## Requirements *(mandatory)*

### Functional Requirements

**Selection**

- **FR-001**: Custom-package space selection MUST be multi-select chips in selection order:
  - no duplicates, at most 20, at least one;
  - the first carries a "Main" tag, and removing it promotes the next;
  - the summary is ordered.
- **FR-002 (F1)**: The selection MUST be reset only by a deliberate location change or by leaving the custom
  builder. Stale ids MUST NOT be dropped silently. An authoritative (successful) room-list response that omits a
  selected id, or marks a **newly selected** one switched off, MUST flag that chip with the reason and block
  submission until staff remove or replace it.
- **FR-002a (F1)**: A failed, loading or partial room-list response MUST NOT flag or remove anything. An empty set
  MUST never be sent.
- **FR-003**: Package bookings MUST keep single-space behaviour everywhere and MUST NOT send `room_ids`.

**Requests (F4, F6)**

- **FR-004**: The Manual Booking custom request with one space MUST equal the frozen `d4964e9` request. With two or
  more, it differs only by `room_ids` (ordered) and `room_id = room_ids[0]`.
- **FR-005 (F4)**: Edit Booking MUST send `room_ids` (ordered), with `room_id = [0]`, only when **all** of these hold:
  - the booking is custom;
  - its space data is complete from the fresh detail;
  - the selection differs from the loaded set in membership or order;
  - the booking holds or will hold more than one space.

  A single-space booking that stays single sends today's `room_id` only. Otherwise it MUST send exactly today's
  fields (the loaded primary as `room_id` for multi-room bookings). The
  serialiser MUST refuse to produce an empty `room_ids` or a null or empty `room_id` for a custom booking with spaces.
- **FR-005a (F4)**: Editing MUST NOT be unlocked by a failed refresh, by cached data, or by `spacesComplete === false`.
  A replacement list MUST never be built from incomplete data.
- **FR-006 (F2)**: Manual Booking's checkout fingerprint MUST include the ordered room ids.
  - The key rotates only when a submitted fingerprint differs from the last submitted one. Re-renders never rotate it.
  - An unchanged resubmission keeps it, including after an unknown outcome.
  - Booking idempotency is separate from WS5 payment recording.
- **FR-007 (F6)**: The following MUST be unchanged by spaces:
  - quote and total;
  - terms, category, participants and duration;
  - discounts, fees and taxes, and `fee_support_id`;
  - checkout and payment request ordering;
  - WS5 receipt handling, classification, single-flight, privacy and partial-success copy;
  - Feature 002.

  Changing only spaces MUST NOT trigger a quote refresh: the quote depends on terms, participants and add-ons only.

**Availability and conflicts**

- **FR-008**: The Backend is authoritative. There MUST be no automatic retry and no override without a manager's token.
  Every refusal MUST keep the selection.
- **FR-008a (F3, R4)**:
  - An approval MUST be bound to the request fingerprint captured with the conflict, **and to the session and (Edit)
    the booking**.
  - When the approval arrives, **both** screens MUST recompute the current request from the form. If it no longer
    matches, or the session or booking changed, the approval MUST be discarded, staff told, and nothing sent.
  - An unchanged request is sent once with the token. The token is cleared after any request that carried it,
    because the server spends it.
  - The Backend's token binds location only (300 s, single-use), so this is client-side integrity, not
    authorisation (KL-BOOK-024).
- **FR-009**: The blocked-period warning MUST consider every selected space.
- **FR-010 (F5)**:
  - A switched-off space MUST NOT be newly selectable.
  - An **assigned** switched-off space MUST stay visible (flagged), MAY stay in a changed list or be removed, and MAY
    be re-added before saving.
  - On create, switched-off spaces are never selectable.

**Phase 1 compatibility**

- **FR-011**: Phase 1 readers, the cache merge, turnaround and occupancy MUST stay unchanged. After a confirmed
  create or update, the lists MUST be refreshed or marked stale as today.
- **FR-012**: The spaces notice and read-only mode MUST remain for incomplete data. All location-change routes for
  multi-room bookings MUST stay blocked (Q1 = A).

**Outcomes (F2)**

- **FR-013**: Manual Booking and Edit Booking MUST classify every create or update per "Booking-operation outcomes".
  A confirmed refusal requires the verified status **and** body shape.
- **FR-014 (R1, R5, V4)**: Manual Booking MUST:
  - take a synchronous submit lock (the existing lock and cooldown, plus the guard's single-flight);
  - start WS5 recording or a card charge only after a **confirmed new create (201) with a valid id**;
  - on an unknown outcome, keep the form and key, take no payment, and set a session mark holding the request's
    fingerprint hash and checkout key (no customer or payment data);
  - when the same request is submitted again in the session, even after leaving and reopening the screen, reuse that
    key, and require acknowledgement before any later create;
  - clear the mark only on evidence about the **original** request: the same request and key confirmed after
    acknowledgement, or the server naming the booking that key made (200 replay or `ALREADY_BOOKED`). A changed
    request, a new key, a refusal, another unknown or a refresh never clears it.
  - keep **each** unknown request as its own entry (V4), up to 20 per operation per session. A later request never
    replaces an earlier one, and returning to an earlier request reuses its own key. Past the cap a further unknown
    isn't added, but the existing entries and the acknowledgement they require remain.
- **FR-014a (R2, V2)**: A 200 (the server's existing pending booking) and a 409 `ALREADY_BOOKED` MUST NOT start a card
  charge or a payment record. Staff see "Booking <reference> already exists. This attempt didn't start a payment.
  Check the booking's payments before collecting or recording any payment."
  - It says nothing about whether an earlier attempt took a payment, and never suggests checking out again.
  - There is no automatic retry and no new recovery workflow.
- **FR-018 (V1)**: A booking id proves a booking exists, not that every space was reserved: an older server keeps
  only the first.
  - For a **multi-space create** and an **explicit replacement set on edit**, Mobile MUST check the reply's own space
    set (`room_id`/`room_ids`/`time_slots`, through the Phase 1 resolver). It is **confirmed** only when the set is
    complete, equals the requested set, and has the requested main space first.
  - **Contradicted** (another complete set) and **unconfirmed** (no or malformed slots) create: the booking is
    reported saved, but "check its spaces". **No payment starts**, the reference is shown, and staff are told not to
    create it again.
  - Edit: "Changes saved — check the spaces", with Reload booking.
  - There is no retry and no compensating request.
  - A single-space create and an edit that sends no replacement set keep today's behaviour.
- **FR-015**: Edit Booking MUST:
  - take a synchronous save lock;
  - on an unknown outcome, keep the form, mark the lists stale and set a mark on that booking;
  - require acknowledgement before resubmitting it;
  - never treat a refresh as proof of failure;
  - offer an explicit "Reload booking".
- **FR-016**: The guard MUST be owned by the session token. A reply for an earlier session MUST be stale: nothing
  shown, nothing changed. Edit Booking guards its state updates by mount, and its approval by booking id. Marks are
  memory-only.
- **FR-019 (V3)**: The update body MUST distinguish three cases, before any request:
  - an omitted space list sends no `room_ids` (spaces kept);
  - a non-empty replacement list sends it, ordered, with `room_id` first;
  - an empty or invalid list, or a `room_id` that isn't a positive id, is refused (a `RangeError` in
    `bookingUpdateBody`, checked by Edit Booking before the guard).

  It is never converted into an unrelated edit. Other callers' bodies are unchanged.
- **FR-017 (R3)**: The shared services MUST stay compatible for every other caller:
  - `createBooking` is unchanged (the Create Booking wizard uses it); Manual Booking uses the new
    `createBookingWithOutcome`;
  - `updateBooking` gains an optional `roomIds`, serialised only when non-empty, and an optional reply observer.
    `EditDurationSheet` and `ProcessPaymentSheet` (WS5) are unaffected.

### Key Entities

- **Space selection**: an ordered list of distinct ids, at most 20; `[0]` is the main space.
- **Loaded space set**: Edit Booking's set from a fresh, complete detail.
- **Chip flag**: `missing` (absent from an authoritative list) or `switchedOff` (newly selected, or assigned).
- **Request fingerprint**: Manual Booking's checkout attempt string. It is the key-rotation and approval binding.
- **Booking attempt mark**: `{owner, at, summary}` for `create:manual` or `update:<id>`, memory-only.

---

## Success Criteria *(mandatory)*

- **SC-001**: The 1-space custom request is byte-identical to `d4964e9`. The multi-space request differs only by
  `room_ids`.
- **SC-002**: The selection never exceeds 20 or holds duplicates. Authoritative stale ids are flagged and block
  submission; failed refreshes change nothing.
- **SC-003**: The edit serialiser sends `room_ids` exactly for complete custom set changes, and today's fields
  otherwise. It never emits an empty set.
- **SC-004**: The key is stable for unchanged fingerprints and rotates on any change, ordered rooms included.
- **SC-005**: An approval token is sent only for its captured fingerprint.
- **SC-006**: Every outcome shape classifies as specified. No payment starts without a confirmed id. Marks follow the
  lifecycle, and stale replies are inert.
- **SC-007**: Pricing, fee and WS5 regressions all pass.
- **SC-008** *(integration, pending)*:
  - create with 3 spaces;
  - add, remove, change the main space, reduce to one, re-time;
  - after each step, the server's `room_ids` and `time_slots`, the calendar and Space Schedule agree;
  - an occupied space gets the bound gate;
  - an unknown create followed by an unchanged retry returns the original booking.

---

## Out of Scope

- Custom-term editing and repricing (KL-BOOK-008).
- Multi-room bookings for packages.
- The Create Booking wizard.
- Location moves of multi-room bookings (Q1).
- A new availability API or client availability engine.
- Capacity enforcement.
- Backend changes.
- WS6.

## Documentation and Known Limitations (at implementation)

- **BR-BOOKING-021** (new): multi-room create and edit rules, request rules, the key and approval binding, and
  outcomes.
- **BR-BOOKING-020**: a note pointing to it.
- **Feature doc** `bookings-and-scheduling.md`: Manual Booking, Edit Booking and the multi-room section.
- **Known Limitations** (free ids KL-BOOK-020 onward, checked at implementation):
  - no room-capacity check for custom bookings;
  - an empty room list on update deletes every slot;
  - concurrent edits to a set are last-write-wins;
  - Mobile doesn't move multi-room bookings to another location (Q1);
  - the override token binds location only;
  - booking idempotency is a one-day cache key, its replay match ignores rooms, and a changed key creates a new
    booking;
  - the unknown-outcome guard is session-only.

  KL-BOOK-008 and KL-BOOK-019 stay.
- **Phase 1:**
  - `MULTI_ROOM_SPACES_NOTICE` and read-only spaces are **resolved for complete custom bookings**, and kept otherwise.
  - `lockedEditFields` is kept for the incomplete and non-custom paths.
  - `locationChangeBlocked` is kept.

## Assumptions

- **Release prerequisite:** Backend `2bbd0fa` or later (validated `room_ids`, slot persistence, `room_ids` and
  `time_slots` in replies) MUST be deployed before this Mobile build or OTA. On an older server, FR-018 stops
  payment and tells staff to check the spaces, but multi-space bookings would still be saved with one space.
- On a server without `room_ids` (source-assessed), the key is excluded during validation, so only the first space is
  held. The Phase 1 readers would show that after the refresh.

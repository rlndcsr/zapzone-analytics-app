# Contract: Fee Supports API as Mobile uses it (Backend `2cb5913`)

Source: `zapzone-backend@2cb5913` `app/Http/Controllers/Api/FeeSupportController.php` and `routes/api.php` L515–518
(reads under `staff` middleware). Every request carries `Authorization: Bearer <session token>` through `apiRequest`.
No endpoint, parameter or key here is new to the Backend; Mobile starts reading or sending only what is marked
**new for Mobile**.

## Common error shapes

| Status | Body | Mobile handling |
|---|---|---|
| 401 | — | Existing global handling (`api.ts`): teardown, or dropped if the token is stale |
| 403 | `{success: false, message: "Only company admins can add or change fees."}` | Alert with that message; local state as the server left it (FR-018) |
| 404 | `{success: false, message: "That fee could not be found."}` (other company, or deleted) | Alert with message; list marked stale |
| 422 | `{message, errors: {field: [msg, …]}}` | `firstFieldError(err)` shown; form stays open with input (FR-009) |
| network / timeout | — | `ApiError(status 0)`: **unknown outcome** (the request may have been applied). List marked stale. Create → Save disabled, "may already exist", "Go to Fee Supports"; edit → warning, form stays editable. No automatic retry (FR-011a) |

Every reply below is handled only if its session owner is still current ([data-model.md](../data-model.md) §8);
otherwise the only effect is `markFeeSupportsStale()`.

## GET /api/fee-supports (list) — read, all staff roles

Request: `?per_page=100[&location_id=N]`. Unchanged for the list screen.

**New for Mobile**: the probe `?per_page=5` (company admins only; the Backend honours `per_page`, capped at 500,
L29). It is used by the create form for deposit support (data-model §3), and by the edit form only when the record's
flag is not reported, to classify legacy vs unknown (data-model §3a). Legacy needs at least two distinct records and
none carrying the key (D1). The result belongs to the form and session that requested it.

The list screen also derives row mutability from its own `?per_page=100` response (data-model §3b); no extra request.

Response `200`:

```json
{ "success": true,
  "data": { "fee_supports": [ { "id": 7, "fee_name": "Booking Fee", "fee_amount": "3.50",
      "fee_calculation_type": "percentage", "fee_application_type": "additive", "charge_type": "fee",
      "entity_type": "package", "entity_ids": [], "applies_to_all": true,
      "add_on_deposit": true,
      "is_active": true, "location_id": 2, "location": {"id": 2, "name": "…"},
      "company": {"id": 1, "company_name": "…"}, "created_at": "…" } ],
    "pagination": { "current_page": 1, "last_page": 1, "per_page": 100, "total": 1 } } }
```

- `add_on_deposit` is present on every row only when the migration has run. It is absent on older servers and on
  `2cb5913` before the migration.
- Scoping: company of the user. `location_manager`/`attendant` (account role) see their account location and
  company-wide rows.
- Mobile reads `add_on_deposit` through `parseDepositFlag` ([data-model.md](../data-model.md) §2).
- Probe evidence → `DepositSupport` (data-model §3).

## GET /api/fee-supports/{id} (show) — read, all staff roles

Response `200 {success: true, data: <fee support>}`; `404` if not the user's company (`ownsFee`).

**New for Mobile**: `data.add_on_deposit` → `FeeSupportDetail.depositFlag`. The edit form and the detail sheet use it.

## POST /api/fee-supports (create) — `company_admin` / `admin` effective role

Request body Mobile sends (unchanged keys plus **`add_on_deposit`**, always on create):

```json
{ "fee_name": "Online card fee", "location_id": 2, "fee_calculation_type": "percentage", "fee_amount": 3.25,
  "fee_application_type": "additive", "entity_type": "package", "entity_ids": [], "applies_to_all": true,
  "is_active": true, "charge_type": "fee", "add_on_deposit": true }
```

- Mobile never sends `company_id`; the Backend derives it (L161) and ignores a sent one.
- Rules: see [research.md](../research.md) R1. With `add_on_deposit: true`, every lock failure is a field-keyed 422 in
  one response:
  - `fee_calculation_type`, `fee_application_type`, `charge_type`, `entity_type`;
  - `fee_amount`: "Enter a percentage above 0." | "A fee added on the deposit can be at most 10%." | "Use at most two
    decimals, like 3.5 or 3.25.".
- With no column: `true` → 422 `add_on_deposit` "Fees added on the deposit are not available yet. Please try again in
  a few minutes."; `false` → dropped.
- `location_id` of another company → 422 `location_id` "That location is not part of your company.".

Response `201`:

```json
{ "success": true, "message": "Fee support created successfully", "data": { "id": 42, "add_on_deposit": true, "…": "…" } }
```

**New for Mobile**: `createFeeSupport` returns `parseDepositFlag(res.data)` for the save confirmation.

## PUT /api/fee-supports/{id} (update) — `company_admin` / `admin` effective role

- Request: the same keys, all optional server-side (`sometimes`), by edit kind (data-model §3a, §5):
  - `confirmed`: today's set, plus `charge_type` only when changed (BR-FEE-003), plus **`add_on_deposit` only when
    the choice differs from the loaded value** (Q2-A);
  - `legacy`: today's set; never `add_on_deposit`;
  - `unknown`: **no request** — the record is read-only on Mobile (D1).
- The server takes `add_on_deposit` from the request if present, else from the stored record. It runs
  `assertDepositFeeRules` on the stored values merged with the request.
- So:
  - editing a deposit fee's name, items or active flag with the flag omitted keeps it a deposit fee;
  - changing a locked value without switching it to No → 422.
- Response `200 {success, message: "Fee support updated successfully", data: <refreshed record>}`. `404` for another
  company.

**New for Mobile**: `updateFeeSupport` returns `parseDepositFlag(res.data)`.

## Save confirmation

The canonical table is [data-model.md](../data-model.md) §6, rows C1–C13. Summary:

| Expected | Reply `data.add_on_deposit` | Result |
|---|---|---|
| deposit | `true` | confirmed |
| deposit | `false`, absent or malformed | "Fee created / Changes saved — deposit setting not confirmed" (never a failure; don't create again) |
| order (create; support `supported`) | `false` | confirmed |
| order (create; support `supported`) | absent / malformed | not confirmed |
| order (create; support `unsupported`/`unknown`) | absent or `false` | confirmed (legacy-compatible) |
| order (confirmed edit) | `false` | confirmed |
| order (confirmed edit) | `true`, absent, malformed | not confirmed / mismatch |
| legacy edit | absent | confirmed |
| unknown (read-only) | — | nothing is sent |

Mobile never sends a corrective request automatically.

## PATCH /api/fee-supports/{id}/toggle-status — `company_admin` / `admin` effective role

- No body. Response `200 {success, message, data: <record>}`; Mobile reads `data.is_active` (unchanged).
- 403 for other roles; 404 for another company.
- **New for Mobile**: not sent for an unresolved row (data-model §3b, D1). The Backend would accept it; this is a
  Mobile safeguard only.
- Mobile reverts its optimistic flip on any failure (unchanged), but only while the reply's owner is current
  (data-model §8.1). Otherwise the list is only marked stale and reloads after authentication is restored (FR-028).

## DELETE /api/fee-supports/{id} — `company_admin` / `admin` effective role

- Response `200 {success, message: "Fee support deleted successfully"}`. 403 / 404 as above.
- **New for Mobile**: sent only if the confirmation guard passes (data-model §8.2, `canConfirm`: same session owner,
  unlocked, capability held) and the row is resolved (data-model §3b, D1).

## POST /api/fee-supports/bulk-delete — not used by Mobile

Mobile has no bulk delete for fee supports. Listed for completeness: `denyFeeChanges`; 403 if any id belongs to another
company.

## GET /api/fee-supports/for-entity — read; unchanged for Mobile

- `pricingService.fetchFeeBreakdown` reads `fees` and `total` only.
- `2cb5913` adds `payment_fees` (deposit fee rates) and `payment_fees_apply`, which is `false` for any authenticated
  `User`. Mobile ignores both.
- Deposit fees never appear in `fees` (`getFeesForEntity` excludes them). Not used as a support probe (research R5).

## Untouched money endpoints (FR-022)

- `POST /api/payments/charge`: no `booking_fee` sent; the staff server fee is 0.
- `POST /api/ticket-orders/quote`: no `respect_blocked_periods`.
- Booking and purchase create/update: same `applied_fees` rows with `fee_support_id`; multi-room `room_ids`.
- Refund, void and payment recording.

No byte of these requests changes in this feature.

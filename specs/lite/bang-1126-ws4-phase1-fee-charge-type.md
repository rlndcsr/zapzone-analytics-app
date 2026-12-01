# WS4 Phase 1 — Fee Supports charge type (Fee / Tax)

**Track:** Lightweight SDD. The change is fee-support management and display only: no fee amount, calculation,
checkout or transaction change. **Status:** Approved 2026-11-30, including the edit-payload refinement. Implemented,
reviewed and committed (`a98bd1c`). **Date:** 2026-11-30. Verification status at closeout (2026-12-02):
[Testing and quality §4.1](../../docs/architecture/testing-and-quality.md).

**Implementation notes (2026-11-30):**
- Display mapping (`normalizeFeeChargeType`) and the save decision (`feeChargeTypePayload`) are separate functions
  in `src/lib/pricing/feeChargeType.ts`. The form and the service both use them.
- The edit form keeps the classification it opened with (`loadedChargeType`, set together with the selection when
  the record loads). A save sends `charge_type` only when the final choice differs from it. That covers an
  unchanged choice, a choice put back, a fallback-displayed value, and a record that never loaded, which sends
  none.
- "Charge Type" joins the existing column-visibility toggles (cards and table).
- **Sorting doesn't apply:** Mobile's fee-support screens have no sorting architecture, so none was added.
- **Device check pending:** no authorised non-production environment was available.

**Parity source:** Web Admin `47b70b1` (BANG handoff 11-26), Backend `2bbd0fa`, Mobile base `78b7d06`.

## Objective and evidence

Web Admin lets staff mark each fee support as a **Customer fee** or a **Tax**. Accounting reports now use that
classification to split "Customer Fees" from "Tax Charged". Mobile can't see or set it, so every fee support created
on Mobile is stored as `fee`, including taxes. The incompatibility is confirmed from source; no live request was
made.

**Backend `2bbd0fa`:**
- **Column:** `fee_supports.charge_type`, `string(10)`, default `'fee'`, not null. The migration also set existing
  rows to `'tax'` once, by name (`FeeSupport::nameLooksLikeTax`).
- **Validation:**
  - `store`: `'charge_type' => 'sometimes|in:fee,tax'`; omitted means the database default `fee`.
  - `update`: the same rule; omitted leaves the stored value untouched.
  - Any other value returns 422 on `charge_type`.
- **Responses:** index, show and update return the model, including `charge_type`; update calls `refresh()`.
  `store` doesn't refresh, so its response only carries `charge_type` when the request sent it.
- **Meaning:** `FeeSupport::chargeType()` treats `'tax'` as tax and **everything else as fee**. Reports classify
  applied fees by `charge_type`, then by `fee_support_id`, then by name.
- **Unchanged:** authorisation and location scoping. Index scopes managers and attendants to their location plus
  company-wide rows.

**Web Admin `47b70b1` (`FeeSupports.tsx`):**
- The create form defaults to `charge_type: 'fee'` and always sends it.
- The edit form loads `fs.charge_type === 'tax' ? 'tax' : 'fee'` and sends it.
- A "Charge Type" select offers "Customer fee" and "Tax", with the hint "Reports count taxes as Tax Charged and every
  other charge as Customer Fees."
- The table has a sortable, exportable "Charge Type" column showing `Tax` or `Customer fee`.
- No filter and no duplicate action.

**Mobile `78b7d06`:**
- `feeSupportService.ts`: no `charge_type` in the raw type, row, detail or input. Edit sends a full `PUT`.
- `create-fee-support.tsx` is the create and edit form. `fee-support.tsx` is the list cards and CSV export.
  `FeeSupportTable.tsx` is the table and `FeeSupportDetailSheet.tsx` the detail.
- No duplicate action and no role logic in these screens.

## Intended behaviour

1. **One meaning for the stored value.** A shared pure helper maps the stored value the Backend's way: `"tax"` →
   Tax; anything else, including missing, null or unsupported, → Customer fee. Mobile never infers the
   classification from the fee's name.
2. **Display.** "Charge Type" shows `Customer fee` or `Tax` in the table (new column), on each list card, in the
   detail sheet, and in the CSV export (new column, Web wording).
3. **Create.** The form offers a Charge Type control (Customer fee / Tax, default **Customer fee**) with Web's
   hint. It always sends `charge_type` (`"fee"` or `"tax"`), as Web does.
4. **Edit.**
   - The control starts at the record's stored classification.
   - `charge_type` is sent **only when staff changed it**. Otherwise it is omitted, so the Backend keeps the stored
     value exactly (`sometimes`).
   - Web always re-sends the loaded value. For valid stored values the outcome is identical; omitting it also
     means a save of unrelated fields can never rewrite the classification.
5. **Errors.** A Backend rejection (such as a 422) is shown through the form's existing error alert, with the
   server message.
6. **Unchanged:** amounts, calculation and application types, the preview maths, entities, location scoping,
   authorisation, toggle and delete, and every checkout or pricing path.

## Scope and affected files

**In scope:**

| File | Change |
|---|---|
| `src/lib/pricing/feeChargeType.ts` (new) | `FeeChargeType` (`"fee" \| "tax"`), `normalizeFeeChargeType`, `feeChargeTypeLabel`, `FEE_CHARGE_TYPE_OPTIONS`, `chargeTypeForUpdate(loaded, chosen)` |
| `src/lib/pricing/feeChargeType.test.ts` (new) | Focused tests |
| `src/services/feeSupportService.ts` | `charge_type` on the raw type; `chargeType` on the row and detail; optional `charge_type` on the input |
| `src/app/pricing/create-fee-support.tsx` | The control and hint; build the payload per behaviour 3 and 4 |
| `src/components/ui/FeeSupportTable.tsx`, `src/app/pricing/fee-support.tsx`, `src/components/ui/FeeSupportDetailSheet.tsx` | Display and CSV column |
| `docs/features/packages-and-pricing.md` and the matching business rule | Document the field |

**Out of scope (Phase 2 or other workstreams):**
- `fee_support_id` in checkout `applied_fees` (`pricingService.buildAppliedFees`, the edit-purchase fee builders);
- any applied-fee serialisation;
- booking, attraction or event checkout;
- fee or tax calculation, and payments;
- accounting reports (WS3);
- filters or sorting by charge type, which Web doesn't have.

## Acceptance criteria

- **AC1:** a stored `"tax"` shows as **Tax**; `"fee"`, missing, null or any other value shows as **Customer fee**.
  This applies in the table, cards, detail sheet and CSV.
- **AC2:** a new fee support defaults to Customer fee and its create request includes `charge_type: "fee"`, or
  `"tax"` when chosen.
- **AC3:** editing a fee support starts at its stored classification. Saving without touching Charge Type sends no
  `charge_type`. Changing it sends the chosen value.
- **AC4:** only `"fee"` or `"tax"` is ever sent. Nothing is derived from the fee name.
- **AC5:** a Backend validation error on save is shown to staff, and nothing is reported as saved.
- **AC6:** amounts, labels, preview, calculation and application types, entities, status, location and delete
  behave exactly as before. No pricing or checkout file changes.

## Edge cases

- **`store` response:** create doesn't use it; the list reloads after saving.
- **Missing classification in a list or show response** (a Backend without the column): it displays as Customer
  fee. An edit leaves it untouched unless staff choose a value. Create still sends `charge_type`, as Web does, and
  assumes the Backend migration is deployed.
- **Stored `"tax"` with a name that doesn't look like tax**, or the reverse: the display follows the stored value
  only.

## Verification

- **Unit tests** (`node --test`, pure helper):
  - normalisation: `"tax"`, `"fee"`, `"TAX"`, `" tax "`, `null`, `undefined`, `""`, `"vat"`, a number;
  - labels;
  - option values exactly `fee`/`tax`;
  - `chargeTypeForUpdate`: unchanged → `undefined`, changed → the chosen value.
- **Service mapping and payload wiring** (the service can't load under `node --test`): checked by `tsc` and diff
  review against AC1–AC6.
- **Project checks:** `npm test` (baseline 2,244 passing), `npx tsc --noEmit` (exactly the 2 baseline errors in
  `payments.tsx`), `npm run lint` (0 errors, 46 warnings), `git diff --check`, and `git diff --stat` limited to the
  files above.
- **Device check** (authorised non-production environment only; pending otherwise):
  - create a Tax fee and a Customer fee;
  - edit an unrelated field on each and confirm the classification is kept;
  - change a classification;
  - check the table, cards, detail and CSV.

## Material unresolved decisions

None. Sending `charge_type` on edit only when it was changed is a safety refinement with the same outcome as Web for
valid data.

## Phase 2 dependencies (recorded, not implemented)

- Reports classify a checkout's applied fees by `charge_type`, then `fee_support_id`, then name. Mobile's
  `buildAppliedFees` (`pricingService.ts`) and the edit-purchase fee builders drop `fee_support_id`. So fees from
  Mobile checkouts still fall back to lookup by fee name, which works only when the name is unique.
- `getForEntity` price breakdowns now include `charge_type`. Mobile ignores it, which is harmless for Phase 1.

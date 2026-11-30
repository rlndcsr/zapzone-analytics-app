# Quickstart: Validating Payment Receipt Number and Duplicate Payment Handling (WS5)

Use synthetic values only, such as `TEST-0001`. Never use real receipt numbers, production records or real payments.

## Baseline (`b738211`, 2026-12-01)

- `npm test`: 2,295 tests passing;
- `npx tsc --noEmit`: 2 errors (`payments.tsx` L365 and L366);
- lint: 0 errors and 46 warnings, saved for a line-by-line comparison.

## Automated validation

1. `node --test` on the four new test files.
2. `npm test`: the baseline plus the new tests, all passing.
3. `npx tsc --noEmit`: exactly the 2 baseline errors.
4. `npm run lint`: 0 errors and 46 warnings, identical apart from line numbers in edited files.
5. `git diff --check`, `git diff --stat`, and LF line endings in every edited file.

## Fixture matrix

| # | Area | Case | Expected |
|---|---|---|---|
| 1 | Receipt | `"  TEST-1 "` | `"TEST-1"` |
| 2 | Receipt | `""`, `"   "`, `null`, `undefined`, `"\t\n"` | absent |
| 3 | Receipt | 100 ASCII characters; 100 emoji (200 UTF-16 units); 100 characters padded with spaces | valid, unchanged |
| 4 | Receipt | 101 characters; 101 emoji | invalid, length reported, nothing truncated |
| 5 | Receipt | `receiptNumberPayload` hidden or blank | `{}`; over-limit → throws (callers validate first) |
| 6 | Receipt | `receiptNumberOf(42 \| null \| "" \| " x ")` | `null`, `null`, `null`, `"x"` |
| 7 | CSV | `csvSafeCell` of `=1+1`, `+1`, `-1`, `@a`, `\t1`, `\r1`, `" =1"`, `"\u0000=1"`, `"﻿@x"` | apostrophe prefix |
| 8 | CSV | `TEST-1`, `""`, `"a=b"` | unchanged |
| 9 | CSV | `quoteCsvCell` of `a,b`, `a"b`, `"a\nb"`, `null`, `5` | `"a,b"`, `"a""b"`, `"a\nb"`, `""`, `"5"`, the same as the `b738211` `esc` |
| 10 | Body | M1–M6 receipt-less bodies | equal to the frozen `b738211` literals (deep equality and key order) |
| 11 | Body | M1–M6 with a receipt | frozen body plus a trailing `external_reference` |
| 12 | Outcome | 201 consistent (amount `"40.00"`, string id digits) | recorded |
| 13 | Outcome | 200 "Payment already exists", consistent | recorded, matchedExisting |
| 14 | Outcome | 200 with another message, consistent; 201 + "Payment already exists"; 200 + "Payment created successfully"; status null, 202 or 204 | recorded and matchedExisting; unknown; unknown; unknown |
| 15 | Outcome | 200 "Payment already exists" but contradictory | unknown |
| 16 | Outcome | receipt sent, `external_reference` absent, null or `""` | recorded, receiptNotSaved |
| 17 | Outcome | `external_reference` differing; present when none was sent; same value in different case | unknown, unknown, recorded |
| 18 | Outcome | `null`, `"ok"`, `[]`, `{}`, `{success:false}`, no data, `id` 0, -1, 1.5 or `"x"`; mismatched type, id, amount, method; status `pending` | unknown |
| 19 | Outcome | 409 DUPLICATE_RECEIPT; 409 nested code; 409 other code; 409 without a body | duplicate, unknown, unknown, unknown |
| 20 | Outcome | 403 verified body; 403 HTML (`null`); 403 `{message}` only | rejected, unknown, unknown |
| 21 | Outcome | 422 with errors; 422 order-line shape; 422 empty errors | rejected, unknown, unknown |
| 22 | Outcome | 0, 400, 401, 404, 429, 500, 502, 504; a `null` failure | unknown |
| 23 | Copy | every non-recorded notice and outcome 4 (booking, manual, order × rejected, duplicate, unknown) | no "failed", "declined", "not charged", "try again" or "checkout"; outcome 4 includes the reference and amount |
| 24 | Guard | two attempts on the same key in the same tick | second `blocked`, `send` called once |
| 25 | Guard | `booking:5` and `ticket_order:5` concurrently | both run |
| 26 | Guard | old owner's attempt in flight, new owner starts the same key, old one settles | the new lock is still held (a third new-owner attempt is blocked); the old result is `stale` |
| 27 | Guard | unknown → mark; later unacknowledged → `needsAcknowledgement`, nothing sent | — |
| 28 | Guard | acknowledged → NEW recorded (201) | mark cleared; acknowledged → 200 match, 403, 422 or duplicate → mark kept |
| 29 | Guard | acknowledged → unknown | original mark kept unchanged |
| 30 | Guard | blocked or stale results; repeated reads | mark kept |
| 31 | Guard | another owner reads | `null`; a new owner's attempt prunes |
| 32 | Guard | `send` throws or rejects | lock released, unknown, mark set |
| 33 | Guard | the mark's shape | exactly `{amount, at}` exposed; no receipt anywhere in the module state |
| 34 | Redaction | DUPLICATE_RECEIPT (marked or unmarked) | "Duplicate receipt refused" |
| 35 | Redaction | marked replies echoing sentinel receipts in the message, `error`, `error_code`, `errors` keys and values, and nested data | the full `apiFailureReport` payload contains no sentinel; only allowlisted field names |
| 36 | Redaction | unmarked 401, 422, 500, `null`, empty message | byte-identical to the `b738211` expression |
| 37 | Display | `receiptNumber` mapping; search over loaded rows | per spec Story 5 |

## Device checks (pending unless an authorised non-production environment exists)

- **D001.** Each of M1–M6 shows the field only per Input Placement. Pasting more than 100 characters shows the inline
  error, and nothing is truncated.
- **D002.** Rapid double taps in each flow send one request; two entry points to the same booking (Bookings `$` and
  check-in) can't overlap.
- **D003.** M2's sheet can't be dismissed while recording. Leaving M1 or M6 mid-request still shows the outcome.
- **D004.** Network off mid-request:
  - "Payment status unknown" appears;
  - reopening and submitting shows the acknowledgement prompt;
  - Cancel sends nothing;
  - a refresh doesn't clear the prompt.
- **D005.** In M3, M4 and M5, a failed recording shows outcome-4 copy, then Done leaves the screen; the booking or
  order exists.
- **D006.** Payments shows the Receipt # column, detail, search and CSV. A `=1+1` test receipt opens as text in a
  spreadsheet.
- **D007.** Sign out (or switch account) during a pending recording: nothing appears for the new account, and no
  prompt is carried over.

## Integration checks (non-production only, synthetic data)

- **I001.** Record `TEST-0001` from M1: Web Admin shows it in Receipt # and View Payment.
- **I002.** The same receipt on the same booking after 2 minutes gives "Receipt already recorded", and the form keeps
  its values.
- **I003.** An identical repeat within 2 minutes gives "A matching payment already exists…", and the booking's
  `amount_paid` is not increased.
- **I004.** Client-error reports for a refused recording contain no receipt (check the `/api/client-errors` log
  entry).

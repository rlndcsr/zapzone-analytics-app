# WS3 — Receipts-by-channel reporting

**Track:** Lightweight SDD. Mobile only requests and displays figures the Backend calculates and classifies. There
is no client-side financial calculation, channel classification, aggregation rule or transaction change.
**Status:** Approved 2026-12-01. Implemented, reviewed and committed (`b738211`). **Date:** 2026-12-01. Verification
status at closeout (2026-12-02): [Testing and quality §4.1](../../docs/architecture/testing-and-quality.md).

**Implementation notes (2026-12-01):**
- **Shared helpers:** `src/lib/analytics/receipts.ts` (mapping, `receiptFigure`, `signedMoney`, ranking, labels),
  `accountingScope.ts` (`accountingReportQuery`, used by the service), `reportDates.ts` (venue-day default and
  presets), and `breakdowns.ts` (`buildMoneyBreakdown`).
- **Bounded refinements on Web:**
  - (F1) `buildMoneyBreakdown` also drops missing or non-finite amounts, so shares can never be NaN or Infinity.
  - (F3) Signed money is a **separate** `signedCurrency` format, used only for receipts. Plain `currency` and its
    other consumers are byte-for-byte unchanged.
  - (F4) The "Receipts: By location / By item" switch sits with the filters, outside the dimmed figures block, so it
    stays usable while a reply loads or fails.
  - The header and Sales-by-Category subtitles adopt Web's wording, which follows the date basis. The old text said
    "Purchases made on" even in Booked For mode.
- **F2:** the venue zone is `America/Detroit`, the same in all three places (Mobile `VENUE_TIME_ZONE`, Web
  `toMichiganDate`, Backend `DateRange::businessTimezone`). It is resolved through IANA `Intl`, with no fixed offset.
  Tested at midnight and on both 2026 DST switches. `venueToday()` gained an optional `now` argument, with no
  behaviour change for existing callers.
- **Pending (not executed; needs an authorised non-production environment with synthetic data):**
  - dashboard channel figures;
  - Locations ranking;
  - Daily Receipts grouping;
  - negative receipts and refunds;
  - unclassified receipts;
  - server totals matching Web;
  - venue-date initialisation on a device outside Eastern time;
  - rapid filter and grouping changes.

**Parity source:** Web Admin `47b70b1`, Backend `2bbd0fa`, Mobile base `9a7387f` (WS4 Phase 2; local `main` is one
commit ahead of origin, unpushed). Approved decision D2: follow Web's Online Revenue presentation, using
server-provided figures.

## Objective and evidence

Web replaced its "Total Revenue" dashboard figures with **receipts by channel** (Online / In-Store / Unclassified),
and added a **Daily Receipts** table to Accounting. Mobile still shows Total Revenue with a Bookings / Tickets /
Events split, and Accounting has no receipts.

### Backend `2bbd0fa`

The figures are **receipts**: payments and refunds counted on the business day they **post**, whatever the visit or
sale date. They are not sales and not billed amounts.

- **Channel** is decided server-side:
  - `Payment::channelFor` records it on every payment: `online`, `in_store`, `staff_card` or `unverified`.
  - `DailyReceiptsService::columnFor` maps a channel to `online`, `in_store` or `unclassified`.
  - `staff_card` goes to `online` by default (`accounting.staff_card_channel`). `unverified` and unknown methods go
    to `unclassified`.
- **Refunds and voids** are **negative** amounts, posted on their refund date. Captures already reversed in place
  are handled server-side, and duplicate in-store receipt numbers are excluded.
- **Sums** are in cents, returned rounded to 2dp. Each row's `total` = online + in-store + unclassified, computed by
  the server.
- **Posting day** is the location's own timezone, falling back to the business timezone.

**Metrics** (`GET /api/metrics/dashboard/{user}` and `/metrics/attendant`, `MetricsController`):
- `metrics.onlineRevenue`, `metrics.inStoreCollected`, `metrics.unclassifiedReceipts` and `metrics.receiptsTotal`
  cover the dashboard's own timeframe window, posted within `[from, to]`, for the request's location (or all).
- `locationStats[id]` gains `onlineRevenue`, `inStoreCollected` and `unclassifiedReceipts`.
- `totalRevenue`, `bookingRevenue`, `purchaseRevenue` and `eventPurchaseRevenue` are **unchanged and still
  returned**; they are amounts paid on orders placed in the period.

**Accounting** (`GET /api/accounting-analytics/report`, `AccountingAnalyticsController`):
- **Request:** new optional `receipts_group_by` ∈ {`location`, `item`}, default `location`; anything else returns
  422. Scope and authorisation are unchanged (`resolveReportScope`). The value is part of the server cache key.
- **Response:** `data.primary.receipts` is:

  ```
  { group_by, start_date, end_date, staff_card_column, has_unclassified,
    days: [{ date, rows: [{ key, label, type|null, online, in_store, unclassified, total }],
             totals: {…} }],
    totals: { online, in_store, unclassified, total } }
  ```

  - Days come newest first, and rows are sorted by label.
  - With `item` grouping, `type` is Package, Attraction, Event or Gift card.
- **Summary:** unchanged fields (`net_sales` is still returned). Web merely relabels `fee_amount` as "Customer
  Fees" and `tax_amount` as "Tax Charged" (now classified by `charge_type`, WS4), and `balance_due` as "Open
  Balance".

### Web Admin `47b70b1`

**Manager and Attendant dashboards:**
- The "Total Revenue" card becomes **"Online Revenue"**: value `onlineRevenue`, sub-line
  `In-store: <signed> [• Unclassified: <signed> when ≠ 0]`, signed money (`-$X.XX`), and a new explanation text.
- The breakdown "Where it came from" becomes **"Receipts by channel"** (`buildMoneyBreakdown`):
  - rows Online revenue / In-store collected / Unclassified receipts;
  - zero rows dropped;
  - share = |value| / Σ|values|;
  - **no total row**.
- The manager card keeps its attraction and event ticket sections.

**Company dashboard (Mobile's Locations tab ports it):**
- Locations are ranked by `onlineRevenue`. The headline shows Online with "In-store" beneath it.
- The card footer changes from Bkgs / Tix / Events to Online / In-store (/ Unclassified when ≠ 0).

**Accounting:**
- A **Daily Receipts** section above the summary:
  - a By location / By item toggle (it re-requests);
  - Online / In-Store / Unclassified tiles, with Unclassified only when `has_unclassified`;
  - per-day rows: label, type, each channel, total;
  - a day heading and day total only when there is more than one day;
  - a grand TOTAL row;
  - empty text "No payments or refunds posted on these dates."
- **Summary tiles:** Net Sales removed; Fees → **Customer Fees**; Tax → **Tax Charged**. Total Billed and Collected
  keep their names, with new tooltips.
- **Default start date:** the venue's (Michigan) today (`michiganTodayKey`).
- **Web-only, no Mobile counterpart:**
  - the comparison-period change in `calculateChange`;
  - the CSV `receipts_group_by`;
  - the category-table column changes (Mobile shows gross only);
  - the "Open Balance" label.

### Mobile `9a7387f`

**Dashboard** (`lib/dashboard/dashboardConfig.ts`):
- The `revenue` card ("Total Revenue", `totalRevenue`, Bkgs/Tix/Events sub-line, "Where it came from" breakdown with
  a "Collected" total) is used by the location manager and attendant dashboards.
- Company admin has no revenue card.
- `totalRevenue` has **no other consumer**. Avg Booking reads `bookingRevenue`, which is unchanged.

**Locations tab** (`app/(tabs)/location.tsx`): ranks and shows `revenue` with Bookings / Tickets / Events Rev.

**Accounting** (`analyticsService.fetchAccountingReport`, `analytics-reports/accounting-analytics.tsx`):
- It doesn't send `receipts_group_by` or read `primary.receipts`.
- It has 10 tiles, including Net Sales, Fees and Tax.
- Its default date and presets use the **device** date.

**Formatting and fields:**
- `formatMetricValue("currency")` would show a negative as `$-12.00`.
- Missing metric values already render as "—" on Home.

## Intended behaviour

1. **Dashboard card (manager and attendant).**
   - Rename "Total Revenue" to **Online Revenue**, with value `onlineRevenue`.
   - Sub-line: `In-store: <signed>`, plus ` • Unclassified: <signed>` only when it is a number ≠ 0.
   - Replace the info text with Web's explanation.
   - Replace the "Where it came from" section with **"Receipts by channel"**: signed rows, zero rows dropped,
     |value| shares, no total.
   - Keep the manager's ticket sections.
2. **Locations tab.**
   - Map `onlineRevenue`, `inStoreCollected` and `unclassifiedReceipts`, and rank by `onlineRevenue`.
   - The headline is Online. The breakdown cells become Online / In-store / Unclassified, with Unclassified only
     when ≠ 0.
3. **Accounting.**
   - Send `receipts_group_by` (`location` by default, or `item`).
   - Map `primary.receipts` and show a **Daily Receipts** section with the Web structure and empty text. The
     By location / By item toggle reloads through the existing request path. The grouping joins the request key
     and the stale-response guard, so it shares the report's dates, view mode, category and location.
   - Summary tiles: remove Net Sales, rename to **Customer Fees** and **Tax Charged**, and add Web's tooltip texts
     where the tile supports one.
   - The default date and presets use the **venue's today** (existing `venueToday()`), as Web does.
4. **Signed money.** Currency formatting puts the sign before the symbol (`-$12.00`) wherever negatives can appear:
   `formatMetricValue`, and the receipts section. Non-negative output is unchanged.

## Financial safeguards

- Every channel figure is the Backend's own field, shown as sent: rounded and signed by the server.
- **Display-only computation:** Mobile never adds, nets or reclassifies figures. Row, day and grand totals come from
  the server. The only computation is the presentational share in "Receipts by channel" (Web's
  `buildMoneyBreakdown`) and the Locations ranking.
- **Missing vs zero:**
  - A field that is missing or not a finite number is **unavailable**: it shows "—", sorts last on Locations, and
    is never replaced by `totalRevenue` or 0.
  - A real `0` shows `$0.00`.
  - If `primary.receipts` is missing (an older Backend), the Daily Receipts section is hidden, not shown empty.
- **Unchanged:** `totalRevenue`, `bookingRevenue`, `purchaseRevenue`, `eventPurchaseRevenue` and `net_sales` keep
  their meaning. They are simply no longer displayed where Web stopped displaying them. Avg Booking is unchanged.
- **Unchanged rules:** dates, location scope, view mode and authorisation are the existing report's. No channel is
  classified on Mobile. WS4 fee classification and identification are untouched.

## Scope and affected files

| File | Change |
|---|---|
| `src/lib/analytics/receipts.ts` (new) | Pure helpers: `mapDailyReceipts(raw)` (validated `DailyReceipts \| null`); `receiptFigure(raw)` (finite number or null); `signedMoney(value \| null)`; `RECEIPT_COLUMNS` (labels and tooltips) |
| `src/lib/analytics/receipts.test.ts` (new) | Tests |
| `src/lib/dashboard/breakdowns.ts` (+ test) | `buildMoneyBreakdown` (Web parity) |
| `src/lib/dashboard/dashboardConfig.ts` (+ test) | Online Revenue card, sub-line, info, "Receipts by channel" section; signed `formatMetricValue` |
| `src/services/metricsService.ts` | Optional typed fields (`onlineRevenue`, `inStoreCollected`, `unclassifiedReceipts`, `receiptsTotal`) on the totals and `LocationStat` |
| `src/services/analyticsService.ts` | `receiptsGroupBy` param, `receipts` on `AccountingReport` (via `mapDailyReceipts`) |
| `src/app/analytics-reports/accounting-analytics.tsx` | Daily Receipts section, group toggle, tile changes, venue-today default and presets |
| `src/app/(tabs)/location.tsx` | Channel mapping, ranking, display |
| `docs/features/*`, `docs/business-rules/*` | Accounting and dashboard rules |

**Excluded:**
- WS5 (Receipt Number), WS2 Phase 2, WS6;
- payments, refunds and voids;
- fee and tax calculation;
- Backend accounting logic;
- API, database or dependency changes;
- comparison periods and accounting CSV export (not on Mobile);
- dashboard redesigns.

## Acceptance criteria

- **AC1:** the manager and attendant dashboards show **Online Revenue** = `metrics.onlineRevenue`. The sub-line
  shows In-store, plus Unclassified when ≠ 0, as signed money. A missing value shows "—".
- **AC2:** "Receipts by channel" lists the non-zero channels with signed values and |value| shares, with no total.
  The manager's ticket sections are unchanged.
- **AC3:** the Locations tab ranks by `onlineRevenue` (missing last) and shows Online / In-store / Unclassified
  (≠ 0) from `locationStats`. No Bookings / Tickets / Events revenue cells remain.
- **AC4:** the Accounting request includes `receipts_group_by=location`, or `item` after the toggle. Dates, view
  mode, category and location are unchanged. Toggling reloads, and a stale reply never overwrites a newer one.
- **AC5:** Daily Receipts shows the server's tiles, rows (label, type), day totals (when more than one day) and
  grand total. Unclassified appears only when `has_unclassified`. With no days, it shows Web's empty text. With no
  `receipts` block, the section is hidden.
- **AC6:** summary tiles: no Net Sales; "Customer Fees" = `fee_amount`; "Tax Charged" = `tax_amount`. The other
  tile values are unchanged.
- **AC7:** negative values show as `-$X.XX` and zero as `$0.00`. Missing or invalid values are never shown as
  `$0.00`.
- **AC8:** the default report date and the presets follow the venue's today.
- **AC9:** no figure is summed or reclassified on Mobile. `totalRevenue` and the other legacy fields are unchanged
  in type and meaning.

## Verification

- **Unit tests** (`node --test`):
  - `mapDailyReceipts`: full payload, `item` rows with type, a missing block → `null`, malformed rows and
    non-numeric values → unavailable rather than 0, `has_unclassified`;
  - `receiptFigure` and `signedMoney`: negative, zero, missing, `NaN`;
  - `buildMoneyBreakdown`: signed rows, zero filtering, |value| shares;
  - `dashboardConfig`: the card's title, value field, sub-line (with and without unclassified, missing in-store),
    the section with no total, and signed `formatMetricValue` (non-negative output unchanged);
  - the request query includes `receipts_group_by` (extracted query builder).
- **Screen wiring** (Accounting, Locations): checked by `tsc` and diff review against AC1–AC9. Helper tests are not
  claimed as screen verification.
- **Project checks:** `npm test` (baseline 2,271), `npx tsc --noEmit` (2 baseline errors), `npm run lint` (0 / 46,
  compared line by line), `git diff --check`, and `git diff --stat` limited to the files above.
- **Integration and device** (authorised non-production environment only; pending otherwise):
  - with synthetic online, in-store and refund payments, the dashboard, Locations tab and Daily Receipts figures
    match Web Admin for the same scope and dates;
  - negatives show correctly;
  - the grouping toggle works.

## Material unresolved decisions

None. The venue-today default (AC8) and dropping the Bookings / Tickets / Events revenue split (AC3) are Web
behaviour, under the approved D2.

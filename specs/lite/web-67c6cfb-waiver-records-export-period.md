# Web 67c6cfb — Waiver Records export holds exactly the chosen period

**Track:** Lightweight SDD. This is a Web Admin parity change bounded to one screen (Waiver Records). It changes
what the client-side CSV export contains (constitution: "data export" is at least Lightweight). It reads the
spec 007 session-ownership helpers but does not change them. It changes no authentication, session or
authorization behaviour, no Backend contract and no shared infrastructure.
**Status:** Approved by the developer 2026-12-06 (D1–D5 decided, safeguards F1–F4 added; see §13 and §13a).
Implemented 2026-12-06, uncommitted. **Device and integration checks not run.**

**Parity source:** Web Admin `zappoint@67c6cfb` (parent `1857a4d`), Backend `zapzone-backend@2cb5913`, Mobile
base `da19173`.

## 1. Problem

The Web Admin commit fixes four ways the Waiver Records export could hold rows that do not belong to the period
on screen. It also makes two smaller changes: a note on the signed-date filter and a CSV phone rule.

Mobile has a different architecture. The Web walks **every page** of the period into memory and filters on the
client. Mobile shows **one server page** at a time (5–50 rows) and exports only that page. Because of this, some
Web defects cannot happen on Mobile. Mobile does have its own form of the main defect:

- **Defect M1 (confirmed by source reading):** when the period, status, search, source, marketing filter, page or
  page size changes, `useWaivers` starts a new request but leaves the previous scope's rows in `waivers` state
  until the request settles (`src/lib/hooks/useWaivers.ts` L103–105). The screen hides them behind a skeleton.
  The **Export CSV** shortcut stays active, though, and exports `displayed`, which is derived from those old rows
  (`src/app/waivers/waivers.tsx` L359–385, L421–469, L575–581). Tapping Export while "Last 24 Hours" is loading
  exports Today's rows.
- **Defect M2:** the screen does not refresh at the venue's midnight. A "Today" list loaded at 23:50 Michigan
  time and exported at 00:10 holds the previous day's rows, labelled as today.
- **Defect M3:** a failed load right after midnight can keep the previous day's "Today" page on screen and make
  it exportable. The page cache has no day in its key (`useWaivers.ts` L92), and on failure the rows stay up
  whenever a cache entry exists (L124).
- **Defect M4:** the CSV filename uses the UTC date (`waivers.tsx` L447). From the Philippines, this is a day
  ahead of Michigan for 8–12 hours of every day.
- **Gap M5:** the waiver CSV has **no** spreadsheet formula protection. Every cell is quoted (`esc`, L434), but
  quoting does not stop a spreadsheet from evaluating `=…`, `+…`, `-…` or `@…`. The Web's phone exception only
  makes sense on top of protection that Mobile does not have.

## 2. Web Admin evidence (`zappoint@67c6cfb`)

Changed files: `src/pages/admin/waivers/WaiversSearch.tsx`, `src/services/WaiverCacheService.ts` and
`src/components/admin/table/csv.ts`. The change is frontend-only.

| Topic | Before (`1857a4d`) | After (`67c6cfb`) | Evidence |
| --- | --- | --- | --- |
| Cross-period promise sharing | One global `isSyncing`/`syncPromise`. A request for period B made while A was syncing **was given A's promise**, so B was shown A's rows. | `inflight: Map<signature, Promise>`, one per filter signature. `syncScheduled` is a `Set<signature>`. | `WaiverCacheService.ts` L54, L126–150, L192–206 |
| Stale responses on screen | No request identity in `load`. | `listRequest` counter. Every await is followed by `if (listCall !== listRequest.current) return`. Toasts, row clears and `loading` are applied only for the latest call. | `WaiversSearch.tsx` L140, L190–260 (L232, L241) |
| What a load does | Non-forced loads used SWR with a 60 s staleness window. | After painting from cache, every load calls `forceRefresh` (network). | `WaiversSearch.tsx` L241 |
| Failed load | `catch` returned the cache or `[]`. **Failures looked like empty results.** Failed later pages were silently skipped, giving partial lists. | `fetchAllPages` throws on any failed page (L157, L169). `load` shows a toast and clears rows **only if they belong to another scope** (`shownScope !== currentScope`, L249). | as cited |
| Duplicates | Concurrent page walks over an offset-paged list could fetch the same waiver twice when rows shifted between pages. | Deduplicated by `waiver.id`, first occurrence kept (order preserved). | `WaiverCacheService.ts` L174–179 |
| Cache identity | Signature: all, timeframe, start/end, status, location. | Adds `day: michiganTodayKey()` for `today` and `last_24h` only. | `WaiverCacheService.ts` L28–37 |
| Export readiness | Exported whatever rows were in memory. | Refuses while `loading`, or while `freshScope !== currentScope` (the last network result is for a different scope). For `today`/`last_24h`/`last_7d`/`last_30d`, if the list was fetched on an earlier Michigan day: info toast, `setFreshScope(null)`, `load()`, then "export again when it finishes". The export does **not** continue on its own. | `WaiversSearch.tsx` L565–577 |
| Scope identity | — | `currentScope = timeframe\|from\|to\|status\|locationId`. Search and table filters are client-side over the loaded rows and are not part of it. | L147 |
| Auto-refresh overlap | The 30 s timer could start a load while one was running. | Skips the tick while `listInFlight` is set. | L273 |
| Signed-date note | — | Shown when the period is not All Time: "Signed date only searches the visit period chosen above. To search every signed date, set Visit period to All Time." | L832–836 |
| CSV | `'` added before `=`, `+`, `@`, tab or CR first, and before non-numeric `-…` (protection present since `421935b`, 2026-08-27). | Exception: a value matching `^\+\d{7,15}$` is written without the apostrophe. It applies to **any** cell, not only phone. | `csv.ts` L7–8 |
| Filename | `waivers-<scope>-<UTC date>.csv` | `waivers-<scope>-<michiganTodayKey()>.csv` | L581 |

The Michigan helpers are `michiganTodayKey()` (`utils/dashboardTimeframe.ts` L46) and `toMichiganDate`
(`utils/timeFormat.ts` L147–153, `MICHIGAN_TZ`).

**Known Web limitations, not copied as defects:** the day check only reloads on a new Michigan day. A
"Last 24 Hours" list loaded at 09:00 and exported at 17:00 on the same day is not refreshed. The table filters
(including signed date) narrow only the loaded period, which is why the note was added.

## 3. Backend evidence (`zapzone-backend@2cb5913`)

No Backend change accompanies the commit. The latest Backend commit (2026-12-04 16:56) is about fees.

- `GET /api/waivers` (`WaiverController::index` L134–153) resolves `timeframe` through
  `WaiverMetricsService::applyTimeframe` (L70–96) in `config('app.timezone')`, which defaults to
  `America/Detroit` (`config/app.php` L70):
  - `today`: the visit day today (falls back to the signing day when there is no visit date).
  - `last_24h`/`last_7d`/`last_30d`: **rolling windows by signing time** (`COALESCE(submitted_at, created_at)`).
  - `custom`: whole visit days. `all=1`: no bound.

  A rolling period is not a calendar day. Its result changes continuously, not only at midnight.
- Ordering is `submitted_at DESC, id DESC` (L167–169), so offset pages are deterministic. Duplicates arise only
  when rows are inserted between two page requests.
- `GET /api/waivers/export` (L709–800) exists. It applies the same timeframe rule, `applyAuthScope`,
  `applyLocationScope` and search, returns JSON rows (default 10,000, max 50,000) and is gated by
  `guardPrintExport` (company_admin/admin; location_manager only when `manager_print_export_enabled`). Neither the
  Web nor Mobile uses it. See D5.

## 4. Current Mobile behaviour (base `da19173`)

- **List:** `useWaivers` (`src/lib/hooks/useWaivers.ts`) makes one request per filter/page/page-size key. It has
  a request sequence (`requestIdRef`, L72–83) and an effect cleanup that invalidates the previous request
  (L135–140). Stale successes and failures never reach state. There is no shared cross-scope promise, so the
  Web's main defect (period B shown period A's rows) **does not exist** on Mobile.
- **Cache:** module memory `pageCache`, keyed `userId|{filters,page,perPage}`, TTL 60 s. A fresh entry is painted
  with no network call; a stale one is painted and then replaced. `clearWaiverCache()` runs on every mutation and
  on manager location switches (`markWaiversStale`).
- **Failure:** clears the rows and shows an error only when no cache entry exists for the key (L124–127). A cache
  entry has the same key, so it holds the same scope. Rows from **another** scope are therefore already cleared on
  failure. This matches the Web rule, except for the day boundary (M3).
- **Out-of-order writes:** a stale response still writes `pageCache` (L109). If request A1 finishes after a newer
  A2 for the same key, A1's older rows replace A2's in the cache for up to 60 s. Same scope, so no wrong period,
  only older data.
- **Display while loading:** the skeleton replaces the list, header and pagination (L748–808), so the screen
  never shows another scope's rows, counts or pagination. Only Export reads them (M1).
- **Export:** builds the file on the device from `displayed`: the **current page** after the client-side filters
  and workspace location. No network call. 12 columns, every cell quoted, LF rows, no BOM, no formula protection.
  The filename uses the UTC date. Export is shown to every role (KL-WAIVER-002).
- **Empty vs failed:** after a failed load `waivers` is `[]`, so Export says "There are no waivers to export",
  which is misleading because the load failed.
- **Signed-date filter:** "Submitted Date" in `WaiverFiltersSheet` (L218–226) is applied client-side over the
  **current page only** (KL-WAIVER-001), for every period, All Time included. There is no explanatory text.
- **Michigan time:** `VENUE_TIME_ZONE = "America/Detroit"` (`src/lib/date/venueTime.ts` L17). `venueDateKey`
  (L191) and `venueTodayKey()` (`src/lib/dashboard/dashboardTimeframe.ts` L24, an exact port of
  `michiganTodayKey`) already exist. **No new timezone code is needed.**
- **Session:** the cache key includes the user id. A different employee's PIN unlock or an account switch remounts
  the tree through `/switch-account` (`TerminalLockHost.tsx` L149–155). Requests started while the terminal is
  locked never settle (`src/lib/api.ts` L218–220). `captureOwner()` / `isOwnerCurrent()`
  (`src/lib/pricing/feeSessionReader.ts`, `feeMutationOwner.ts`) already express "is this still the session that
  started the action?".

## 5. Parity matrix

| Web change | Mobile classification | Notes |
| --- | --- | --- |
| Per-signature in-flight map (no cross-period promise) | **Already implemented** (by design) | Mobile has no shared sync promise. Each request is owned by its hook call. |
| Latest-request-wins for rows, toasts and loading | **Already implemented** | `requestIdRef` + cleanup. Covered by new tests (FR-1). |
| Stale responses must not overwrite newer data | **Partial** | Screen state is safe. The cache can take an older same-key reply (FR-2). |
| Auto-refresh skips while a load is in flight | **Not applicable** | Mobile has no auto-refresh timer. |
| Load always hits the network after the cache paint | **Not required** | Mobile keeps its 60 s TTL. The export guard (FR-4) covers freshness for export. |
| Failed load clears another period's rows | **Already implemented**, except the day boundary | FR-3 closes M3. |
| Failure distinct from empty | **Partial** | List: yes (error banner). Export: no (M1/FR-5). |
| Day in cache key for `today`/`last_24h` | **Full parity required** | FR-3. |
| Export waits for the chosen period | **Full parity required** | FR-4 (M1). |
| Export reloads a list fetched on an earlier Michigan day | **Full parity required** | FR-4 / D4 (M2). |
| Duplicate rows dropped (by `id`) | **Not applicable structurally**, defensive copy recommended | One server page with deterministic order. FR-6 dedupes the export only. |
| Signed-date note | **Partial: Requires clarification (D1)** | The Web text is untrue on Mobile: All Time still searches only the current page. |
| Plain international phone without apostrophe | **Requires clarification (D2)** | Mobile has no apostrophe protection to exempt from (M5). |
| Filename uses the Michigan date | **Full parity required** | FR-8. Scope label: D3. |
| Full-period export (Web exports every loaded row) | **Existing discrepancy, excluded** | D5. |

## 6. Scope

**In scope:** `useWaivers` request and cache identity, export readiness, the export file (cells, dedupe,
filename), the signed-date note, and new pure helpers with tests.

**Out of scope (explicit):**
- Exporting more than the current page (D5; KL-WAIVER-001/-002 stay open).
- Gating Export by role or setting (KL-WAIVER-002).
- Sending `location_id` for the list (KL-WAIVER-001).
- An auto-refresh timer, midnight auto-reload of the list, or a CSV column change.
- Changes to the summary panel, KPIs, check-in, delete, print, kiosk, templates, invites or returning customers.
- Formula protection for other modules' exports (KL-SEC-009 stays open outside waivers).
- Custom-range defaults (`todayKey()` is device-local, as the Web's `todayStr()` is browser-local; not part of
  this commit).
- Any change to the session, lock or epoch modules.

## 7. Functional requirements

**FR-1. Request ownership (characterise and keep).** Only the latest request for the current key may change rows,
total, last page, error or loading. A stale success or failure changes nothing on screen. This covers A→B, A→B→A,
rapid switching, refresh during a load and unmount.

**FR-2. No older-over-newer cache writes.** Each cache entry records the sequence number of the request that
wrote it. A reply may write the entry only if its sequence is higher than the stored one. Stale replies may still
fill an empty entry for their own key, as today.

**FR-3. Day-scoped cache identity.** For `today` and `last_24h` the cache key includes `venueTodayKey()` at
request start (Web parity). Other periods are unchanged. The key keeps the user id. A cache entry records the
venue day of the fetch that produced it.

**FR-4. Export readiness.** The hook exposes the identity of the rows in state (`settledKey`), the venue day
they were fetched on (`settledDay`) and whether they came from a successful load. Export is allowed only when:
(a) not loading, (b) the current request did not fail, and (c) `settledKey` equals the current key. Otherwise
Export shows "The list for this period has not finished loading. Wait a moment or pull to refresh, then export
again." and writes nothing.

For `today`, `last_24h`, `last_7d` and `last_30d`: if `settledDay !== venueTodayKey()`, Export shows "This list
was loaded on an earlier day. Loading today's list now — tap Export again when it finishes." It then reloads from
the network, bypassing the cache and showing the loading state. It does **not** continue automatically (D4).
`custom` and `all_time` have no day check, as on the Web. *(As built, F1/F2 add one refusal: rows loaded under a
session that has since ended (`settledSession`) reload in the same way, with their own message.)*

**FR-5. Failed versus empty.** If the current load failed, Export says the list could not be loaded (retry
first). "Nothing to export" is reserved for a successful load with zero displayed rows.

**FR-6. Defensive dedupe.** Export rows are deduplicated by `waiver.id`. The first occurrence is kept and order is
preserved. Distinct ids are never merged.

**FR-7. CSV cells (subject to D2).** Quoting is unchanged: every cell is wrapped in double quotes, inner quotes
are doubled, commas and line breaks are kept inside the cell, rows are LF-separated, and the 12 columns stay in
their current order. Every **string** cell passes through the existing `csvSafeCell`. The Phone column only skips
the apostrophe when the whole value matches `^\+\d{7,15}$`. Numbers (ID, Minors) are written as today. Values are
never changed outside the file.

**FR-8. Filename.** The file is named with the Michigan date (`venueTodayKey()` at export time). Format per D3.

**FR-9. Session ownership.** Export captures `captureOwner()` at the tap and checks `isOwnerCurrent()` before
building the CSV, after writing the file and again immediately before opening the share sheet (F3). If the owner has ended (lock, unlock, sign-out,
account or employee switch), the export stops silently: no file, no share sheet, no alert. A tap with no owner
(locked or signed out) does nothing. The spec 007 helpers are reused unchanged.

**FR-10. Signed-date note (D1).** Under "Submitted Date" in `WaiverFiltersSheet`, always shown: "Submitted date
only filters the records on the current page within the selected period. It does not search other pages." The
field label stays "Submitted Date".

**FR-11. No new logging.** No waiver rows, search terms, names, emails or phones are added to logs. The existing
`console.error("Waivers error:", err)` stays as it is.

## 8. Request ownership and stale-response rules

| Event | Rows / total / pagination | Error / loading | Cache | Export |
| --- | --- | --- | --- | --- |
| Key change, cache hit | cached rows (same key) | cleared / false | — | allowed if day check passes |
| Key change, cache miss | unchanged in state, hidden by skeleton | — / true | — | refused (loading, `settledKey` ≠ key) |
| Current success | replaced | cleared / false | written (FR-2) | allowed |
| Current failure, no entry | `[]` | message / false | — | refused, "could not be loaded" (FR-5) |
| Current failure, same-key entry | kept (same scope and day) | none / false | — | allowed (rows are the period's last good page) |
| Stale success | — | — | written only if newer (FR-2) | — |
| Stale failure | — | — | — | — |
| Pull-to-refresh | kept while refreshing | — | — | allowed on the settled key |
| Unmount / user change | discarded (remount) | — | user-keyed | owner check fails (FR-9) |

## 9. Time zone and rolling periods

- The venue day is always `venueTodayKey()` (America/Detroit through `Intl`), whatever the device's zone.
- DST: day keys come from wall-clock dates in America/Detroit, so the 23-hour and 25-hour days need no special
  case.
- Rolling periods are evaluated by the Backend at request time. Mobile only decides when a fetched result is too
  old to export, and like the Web it only uses the day boundary. **Known limitation (kept):** a rolling list
  fetched earlier on the same Michigan day is exported as fetched. The cache TTL (60 s) limits this only for
  re-entry, not for an open screen.

## 10. Proposed implementation files

| File | Change |
| --- | --- |
| `src/lib/waivers/recordsExport.ts` (new, pure) | `isDayRelativePeriod`, `cacheDayFor(scope, today)`, `exportReadiness(state)`, `dedupeById`, `waiverCsvCell`, `buildWaiverCsv`, `waiverExportFilename` |
| `src/lib/waivers/recordsExport.test.ts` (new) | Unit tests (§12) |
| `src/lib/waivers/recordsLoad.ts` (new, pure) + test | The `useWaivers` sequencing/cache decisions as an injectable controller (fetch, clock, today), so the A→B→A, out-of-order and failure cases can be tested under `node --test` |
| `src/lib/hooks/useWaivers.ts` | Use the controller. Day-scoped key, sequence-guarded writes, expose `settledKey`/`settledDay`/`failed` and a cache-bypassing `reload()` |
| `src/app/waivers/waivers.tsx` | `exportCsv` uses readiness, owner checks, dedupe, the CSV builder and the filename helper |
| `src/components/ui/WaiverFiltersSheet.tsx` | Optional `submittedNote` text under Submitted Date |

No new dependencies, native modules, config, endpoints or session changes.

## 11. Acceptance criteria

1. Switch Today → Last 24 Hours and tap Export before the list settles: the "not finished loading" notice appears
   and no file is written.
2. A→B→A with replies arriving B, A1, A2 in any order: the screen shows A2. The cache for A holds A2's rows.
3. A stale failure after a current success changes nothing. A current failure with no entry clears the rows and
   Export reports a failed load, not "nothing to export".
4. A Today list fetched on Michigan day D and exported on day D+1 is not exported. It reloads, and the next
   export after settling contains day D+1's rows. The same applies to Last 24 Hours, 7 Days and 30 Days. Custom
   and All Time export without reload.
5. Today's cache entries from day D are never painted on day D+1.
6. The CSV for synthetic rows `+15551234567` (Phone) has no apostrophe. `+1 555 123 4567`, `=HYPERLINK(...)`,
   `@SUM(...)`, `-2+3` and a leading tab or CR in any string column (Name, Email, Template…) get one. A name
   `+15551234567` gets one too, because the exception applies to Phone only.
7. The filename uses the Michigan date. At 2026-12-07 09:00 Asia/Manila (= 2026-12-06 20:00 EST) the file is
   dated 2026-12-06.
8. Locking the terminal or switching employee between the Export tap and the share sheet produces no file and no
   share sheet.
9. Duplicate ids in the export input appear once. Distinct ids with identical content both appear.
10. Signed-date note shown as decided in D1.
11. Baselines hold: all existing tests pass, no new TypeScript errors (2 existing typed-route errors) and no new
    lint errors.

## 12. Verification plan

**Automated (`node --test`, synthetic records only):**
- Controller: rapid A→B→C, A→B→A, out-of-order successes, a stale failure after a current success, concurrent
  same-key requests, refresh during a load, unmount, no-token.
- Cache: key separation by period, status, search, page, page size and user. Day included only for
  `today`/`last_24h`. Older replies rejected.
- Readiness matrix: loading, failed, key mismatch, day mismatch per period, custom, all_time.
- Day boundaries: 23:59:59 / 00:00:00 America/Detroit. DST 2026-03-08 and 2026-11-01. A Manila-ahead instant.
- CSV: phone pattern accept/reject (7 and 15 digits accepted, 6 and 16 rejected, spaces, `ext`, parentheses,
  leading zero, blank, null), formula triggers after leading whitespace or control characters, quotes, commas,
  CR/LF inside cells, numeric cells unchanged, column order unchanged.
- Dedupe: duplicates, order, distinct ids.
- Filename: Michigan vs UTC vs Manila dates, and each period's label if D3 = B.
- Owner: tap with no owner, owner ending before write, owner ending before share.

**Android device (developer):** switch periods quickly and tap Export during loading. Export with airplane mode
after a period change. Leave Today open across a simulated day (device clock set in the Michigan zone) and
export. Lock the terminal during export. Open the CSV in Sheets or Excel to confirm the phone display and the
apostrophe on formula-like synthetic values.

**Non-production integration:** against staging, with synthetic waivers only. Never export real customer data.

## 13. Decisions (resolved 2026-12-06)

| # | Decision |
| --- | --- |
| D1 | **B, with the developer's wording**, always shown under Submitted Date: "Submitted date only filters the records on the current page within the selected period. It does not search other pages." It says "selected period", not "visit period", because the rolling periods are signing-time windows. Filter semantics are unchanged. |
| D2 | **A.** `csvSafeCell` on every string cell of the waiver CSV. Only the Phone column skips the apostrophe, and only for a whole value matching `^\+\d{7,15}$`. Quoting, delimiters and column order are unchanged. Other export flows are untouched. Raw CSV text does not guarantee that Excel keeps a leading `+` or leading zeros. |
| D3 | **B.** `waivers-<period>-<Michigan date>.csv` with the Web identifiers (`WaiversSearch.tsx` L661–665): `today`, `last_24h`, `last_7d`, `last_30d`, `all`, `<from>_to_<to>`. |
| D4 | **A.** Earlier-day lists are blocked and reloaded, and the user taps Export again. There is no automatic resume or share sheet. A failed reload leaves the stale rows ineligible. |
| D5 | **A.** Current-page export after the client-side filters. `/api/waivers/export` is not used. The discrepancy is documented. |

The options as originally drafted are kept below for the record.

### 13a. Additional safeguards (developer, 2026-12-06)

- **F1 — Snapshot identity.** Readiness is tied to: the server request scope (period, custom dates, status,
  search, source, marketing, page, page size); the session that loaded it; the Michigan day it was fetched on;
  and a successful load. At the tap, the export freezes the rows (deduplicated) and a selection key. The
  selection key covers the server scope, the client-side filters (check-in, template, location, submitted range)
  and the workspace location. If the selection key changes before the file is written or shared, the export is
  cancelled. Active load, failed load, stale day, stale session and successful-but-empty each get their own
  outcome. A synchronous in-flight guard allows one export at a time.
- **F2 — Cache and request ownership.** The spec 007 owner (`captureOwner` / `isOwnerCurrent`) is captured when
  each request starts. A reply whose owner has ended writes neither state nor cache. Cache keys carry the
  session and lock epochs plus user and company, so entries from an ended session are never painted. Lock,
  same-employee unlock (new session epoch), sign-out, account switch and saved-token reuse all change the key.
  Writes are guarded by a request sequence and a cache generation (`clearWaiverCache`). Client-side filters
  cause no requests. No shared auth module is changed.
- **F3 — File privacy.** Ownership is checked at the tap, before the CSV is built, after the file is written,
  and immediately before `shareAsync`. On a session or selection change the export stops: the file is deleted
  and nothing is shared. Stale alerts are suppressed when the session has ended. Exports go to
  `cacheDirectory/waiver-exports/`. That folder is emptied before each new export, and when sharing is
  unavailable or the export is abandoned. A file already handed to another app cannot be revoked. The last
  shared file stays in the app cache until the next export, because the receiving app may still be reading it.
- **F4 — Shared hook.** `useWaivers` has one consumer (`src/app/waivers/waivers.tsx`). Other modules import only
  `markWaiversStale` / `clearWaiverCache`, whose behaviour is unchanged. `useWaiverStats`,
  `useWaiverPeriodSummary`, check-in, kiosk, scanner and customer flows are untouched.

### Original options (for the record)

- **D1 — Signed-date note wording.**
  - A: Web verbatim, hidden on All Time. Its advice ("set Visit period to All Time") is false on Mobile.
  - B (recommended): Mobile-true text, always shown: "Submitted date only narrows the waivers on this page of the
    visit period chosen above. It doesn't search other pages or dates."
  - C: no note.
- **D2 — CSV formula protection.**
  - A (recommended): apply `csvSafeCell` to every string cell of the waiver CSV, with the plain-international-phone
    exception on Phone only. This matches the Web's protection and narrows its exception.
  - B: Web-exact: protection with the phone exception on any cell.
  - C: no change, and record it under KL-SEC-009.
- **D3 — Filename.**
  - A: `waivers-export-<MichiganDate>.csv` (date fix only).
  - B (recommended): Web format `waivers-<today|last_24h|last_7d|last_30d|all|FROM_to_TO>-<MichiganDate>.csv`, so
    the file names its period.
- **D4 — After the earlier-day reload.**
  - A (recommended): Web parity. Reload, then the user taps Export again.
  - B: continue the export automatically when the reload settles. This needs a cancellable pending export and an
    owner re-check, and adds a share sheet the user did not just tap for.
- **D5 — Current-page export.**
  - A (recommended): keep current-page export in this change and record the discrepancy.
  - B: a separate spec for full-period export through `GET /api/waivers/export`. It is server-gated and capped at
    50,000 rows, and would also close KL-WAIVER-002. Column mapping, the `limited` flag and role UX need product
    decisions.

## 14. Documentation updates (on implementation)

- **BR-WAIVER-003:** export holds exactly the settled page for the chosen scope; readiness and earlier-day reload;
  Michigan-dated filename; formula protection with the phone exception.
- **BR-WAIVER-001 / KL-WAIVER-001:** note that the Submitted Date filter now explains its current-page reach (the
  limitation itself is unchanged).
- **KL-SEC-009 (correction):** "Web neutralises none" is outdated. Web `csv.ts` has neutralised `=`, `+`, `@`, tab,
  CR and non-numeric `-` since `421935b` (2026-08-27), with the phone exception since `67c6cfb`. Add the waiver
  export to the protected list if D2 = A or B.
- **New KL (Limitation):** rolling-period exports are refreshed only on a new Michigan day (Web the same).
- **New KL (Parity gap):** Mobile exports the current page; the Web exports the whole period (D5).
- **`docs/architecture/caching-and-synchronization.md` L19 (correction):** the waivers page key is
  `userId|{filters,page,perPage}` with no location, plus the venue day for today/last_24h after this change.
- **`docs/architecture/testing-and-quality.md` §4.1:** device scenarios once run.

## 15. Release compatibility

JavaScript only. `expo-file-system/legacy` and `expo-sharing` are already shipped. There are no native, config or
permission changes, so the change is **OTA-compatible** with the current runtime. It uses only the existing
`GET /api/waivers`, so it works against the current and older Backends. Rollback is a revert.

## 16. Authorization and data exposure

Role and location restrictions are unchanged: server-side scoping (`applyAuthScope`) and the client-side
location filter (KL-WAIVER-001) both stay as they are. Export remains ungated on Mobile (KL-WAIVER-002, Web the
same). FR-9 prevents a stale export from appearing under another session. Cached pages stay keyed by user and are
discarded on remount. No PII is added to logs or files beyond the CSV the user explicitly shares.

## 17. Implementation record (2026-12-06, uncommitted)

**Files:**
- New pure modules:
  - `src/lib/waivers/recordsLoad.ts`: the controller. It covers request sequence, owner per request, the
    day/session-scoped cache key, sequence- and generation-guarded writes, and failure rules.
  - `src/lib/waivers/recordsExport.ts`: readiness and refusal texts, `dedupeById`, `waiverCsvCell` /
    `buildWaiverCsv`, the filename, `runWaiverExport` (the checked pipeline), `createExportGate` and
    `SUBMITTED_DATE_NOTE`.
- Changed:
  - `src/lib/hooks/useWaivers.ts`: `useWaivers` now uses the controller and returns `reload` and `snapshot`.
    Other exports are unchanged.
  - `src/app/waivers/waivers.tsx`: `exportCsv`, `selectionKey`, the export gate.
  - `src/components/ui/WaiverFiltersSheet.tsx`: the note.
- Tests:
  - `recordsLoad.test.ts`: 42.
  - `recordsExport.test.ts`: 65.
  - `recordsWiring.test.ts`: 16. These are source-level checks of the hook, screen, sheet and `useWaivers`
    consumers.

**Unchanged:**
- `session.ts`, `sessionEpochs.ts`, `terminalStore.ts`, `feeMutationOwner.ts`, `feeSessionReader.ts` (reused
  as-is) and `api.ts`.
- Services, endpoints, dependencies and native config.
- Payments and other CSV exports.

**Automated verification:**

| Check | Result | Baseline |
| --- | --- | --- |
| Tests | 2,736 pass, 0 fail | 2,613 + 123 new |
| TypeScript | 2 errors | the existing typed-route errors in `payments.tsx` L387–388 |
| Lint | 0 errors, 45 warnings | 46; the old `useWaivers` cleanup-ref warning is gone |
| `git diff --check` | clean | — |

A mutation check confirmed the tests catch three regressions:
- removing the sequence guard: 5 failures;
- removing the loading refusal: 2 failures;
- extending the phone exception to every column: 2 failures.

**Not done:** Android device scenarios and the non-production integration run (§12). No evidence has been recorded
for either.

**Known gaps kept:** KL-WAIVER-001, -002, -014 (current-page export) and -015 (rolling freshness by day only).
- A file already handed to the share sheet cannot be revoked. The last shared file stays in
  `cacheDirectory/waiver-exports/` until the next export empties the folder.
- Sign-out does not delete it (shared teardown is out of scope; see KL-SEC-004).

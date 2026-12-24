# Mobile API host recovery (replacement Backend)

**Track:** Lightweight SDD. This is a release-configuration and API-host change. Under the constitution, release
configuration, API contract usage and session behaviour can't be Direct maintenance. No application source changes.

**Status:** Specification **approved (G0) on 2026-12-24**, after the developer's clarifications C1–C5 were added:
- C1: dependency-installation security (SR-8, G10);
- C2: existing-session verification (FR-7, §8.1 item 9, AC-11);
- C3: automated regression baseline (§8.3);
- C4: refund/void release gate (G7, §11.2);
- C5: security-aware rollback (§10).

**Amendment 1 (2026-12-24, approved):** the release also hides the unavailable refund and void actions. See §15, which
takes precedence wherever an earlier section says "configuration-only" or "unchanged source".

**Progress:** Increments A (admin testing only), B and C are done. The Increment C export is superseded (§15.6).
**Published 2026-12-24 17:02 (UTC+8):** `dist-recovery-1.3.1-r2` from `d87b069`, Android, runtime 1.3.1, `preview`, 100%,
update group `0511ab1c-5b5c-4bde-b008-62697d25e043`. Delivery to an installed app (Increments D.3 and E) is not yet verified.

**Release classification (Principle VIII):** JavaScript-only OTA. The bundle is built from `588f208` plus one reviewed
commit (§15), with the inlined `EXPO_PUBLIC_API_URL` changed. Android only, runtime `1.3.1`, channel
`preview`, environment `preview`. No native change, no version bump, no new APK.

**Sources:**
- **Read-only investigation, 2026-12-23 and 2026-12-24:**
  - repository inventory and static security preflight;
  - Mobile API trace;
  - Backend and Web Admin comparisons;
  - unauthenticated connectivity checks (N1);
  - EAS inspection.
- **Replacement Backend:** `bng-be@7ecd4a3`, in particular:
  - `e94005c`, which names `bng-be-7vlhxlu6.on-forge.com` as the new backend in its CORS lists;
  - `3199571`, which turns refunds and voids off.
- **Replacement Web Admin:** `bng-fe@a804358`.
- **Path convention:** in a developer's layout these are the sibling checkouts `../zapzone-bng-be` and
  `../zapzone-bng-fe`. The predecessors `zapzone-backend` and `zappoint` are now historical. The documentation update
  is a separate increment (§12).

## 1. Objective and evidence

Restore data loading on installed Android 1.3.1 apps by pointing them at the replacement Backend, without shipping
any other change.

**Confirmed evidence:**
- **Error text:** Home and Bookings show "Something went wrong" / "Could not load bookings" over the server's
  `message`, which `apiRequest` passes through verbatim (`src/lib/api.ts`).
- **Old host:** `zapzone-backend-yt1lm2w5.on-forge.com` answers `/up` with 200. Its database-backed
  `GET /api/mobile/version` returns 500 `{"message":"Server Error"}`. Observed 2026-12-23 and again 2026-12-24.
- **Replacement host:** `bng-be-7vlhxlu6.on-forge.com` answers:
  - `/up` with 200;
  - `GET /api/mobile/version` with 200 JSON, from a database read;
  - `GET /api/user` without a token with 401 JSON.
- **Unchanged contracts:** the replacement Backend is the old Backend's code with small changes. Authentication,
  Sanctum, `EnsureStaff`, `MetricsController`, the bookings index and the mobile controllers are byte-identical. Home
  and Bookings need no contract change.
- **Where Mobile gets the host:** it is inlined at bundle time from `EXPO_PUBLIC_API_URL`.
  - In the EAS project-level `preview` environment, that variable is **Sensitive** and still holds the **old host**
    (last updated Jul 13).
  - `EXPO_PUBLIC_WEB_URL` is plain text, `https://booking.zap-zone.com`, and correct.
  - No account-level variables exist.
  - The `production` and `development` environments are empty.
  - `eas.json` sets no `env` or `environment`, so `preview` is the default.
- **The installed builds:** both Android 1.3.1 builds were made from source tree `4b24584`:
  - `fe807b67-eb6e-4501-b365-a36ffab8e3aa` from `588f208`;
  - `f9bd7cc6-b6ee-4c32-ad5c-43d5694d6063` from `9a17863`, its amended twin.

  Both use the `preview` profile, runtime `1.3.1` and channel `preview`. No update exists yet for runtime `1.3.1`. The
  last OTAs are for runtime `1.2.5` (2026-12-03 to 2026-12-09).
- **Native code:** native configuration is identical between the 1.2.5 build (`9c5d955`) and 1.3.1. `package.json`,
  `package-lock.json`, `app.json` and `eas.json` are byte-identical between `588f208` and the current `main`
  (`538f30a`).

**Not verified (authenticated behaviour was not tested):**
- logged-in API behaviour on the replacement host;
- whether existing tokens carried over;
- which 1.3.1 artifact was actually distributed;
- how many devices run each version.

## 2. Decisions recorded

| ID | Decision | Made by |
|---|---|---|
| D1 | Recovery OTA source is `588f208` (identical tree to both 1.3.1 builds). `main` at `538f30a` (welcome pop-up) stays untouched and ships in a later regular release. **Amended by §15:** source is `588f208` plus one commit. | Developer, 2026-12-24 |
| D2 | Update the **existing** project-level `EXPO_PUBLIC_API_URL` in `preview` in place. Keep **Sensitive** visibility. Don't delete, recreate or duplicate it. | Developer |
| D3 | Leave `EXPO_PUBLIC_WEB_URL`, the `production` and `development` environments, the project, channels, branch mappings, runtime policy and signing unchanged. | Developer |
| D4 | Intended values: `EXPO_PUBLIC_API_URL=https://bng-be-7vlhxlu6.on-forge.com` and `EXPO_PUBLIC_WEB_URL=https://booking.zap-zone.com`, **subject to gate G1**. | Developer |
| D5 | Use a separate Git worktree for the recovery release, created only after approval. | Developer |
| D6 | Refund/void compatibility is a separate Lightweight SDD. Whether those actions may stay visible during recovery is an open gate (G7). **Amended by §15:** hidden as part of this recovery. | Developer |
| D7 | For 1.2.5 and older, the first choice is manual installation of 1.3.1 (§10). | Developer |

## 3. Scope

**In scope:**
1. A recovery worktree at `588f208` and its local `.env`.
2. Local verification against the replacement host with a fresh, authorized test session.
3. Updating the existing EAS `preview` variable `EXPO_PUBLIC_API_URL`.
4. Exporting, inspecting and publishing one Android update for runtime `1.3.1` on channel `preview`, with a rollout
   percentage you approve.
5. Device and post-release verification, monitoring, and rollback readiness.
6. Updating both developers' local `.env` API host in their main checkouts, after G5.
7. A recovery plan and communication for devices on 1.2.5 and older.

**Out of scope:**
- Any change to application source beyond §15, or to `app.json`, `eas.json`, the version, `versionCode`, the runtime policy, channels,
  branches, signing or native configuration.
- Any Frontend or Backend repository change.
- The Backend actions in §11. Those are external dependencies, coordinated rather than performed.
- Refund/void handling in Mobile beyond hiding the actions (§15).
- The welcome pop-up feature (`538f30a`).
- Documentation and reference updates (separate increment, §12).
- Changes to the iOS platform, the `production` channel or environment, or the `development` environment.
- Reverting, resetting or rewriting `main`.

## 4. Requirements

### Functional (FR)

- **FR-1:** After the update is applied, every API request from a 1.3.1 install goes to
  `https://bng-be-7vlhxlu6.on-forge.com`, and none to the old host. This includes `apiUrl`, `mediaUrl` and client
  error reports.
- **FR-2:** Customer purchase links are still built on `https://booking.zap-zone.com` (`webUrl`).
- **FR-3:** For an authorized staff account, Home loads its metrics and Bookings loads its list with no
  "Server Error" banner.
- **FR-4 (amended by §15):** Existing behaviour is otherwise unchanged, apart from the hidden actions. The bundle comes from `588f208`, byte-for-byte the same source
  as the installed APK, so no other functional change is permitted or expected.
- **FR-5:** Login, logout, a 401 teardown and session expiry behave as they do today (`src/lib/session.ts`,
  `src/lib/api.ts`). This includes the known KL-ARCH-001 behaviour on a wrong password.
- **FR-6:** Company and location isolation, and role-based access (company admin, location manager, attendant), are
  enforced as today. The Backend authorization code is unchanged, so this is verified, not changed.
- **FR-7 (C2):** An existing signed-in 1.3.1 installation behaves as the token policy decided under G4 says, once it
  applies the update.
  - **If tokens carried over:** the stored session keeps working against the replacement Backend, showing the same
    account, company and location as before.
  - **If tokens were revoked or don't exist on the new database:** the first validation (`GET /api/user` at launch)
    or the first API call gets a 401. That leads to exactly one teardown and the login screen.
    - No login loop.
    - No stale account, company or location data shown after the teardown.
    - No data from another company at any point.
  - Saved accounts (`SavedAccountsStrip`) that hold revoked tokens must ask for a password again, not resume
    silently.

### Release (RR)

- **RR-1:** Android only. Every publish and rollback command carries `--platform android`, which addresses KL-PLAT-004.
- **RR-2:** Runtime `1.3.1`. It is derived from `app.json` `version: "1.3.1"` at `588f208` under the `appVersion`
  policy. No version or runtime change.
- **RR-3:** Channel `preview` → branch `preview`, with the existing mapping. Environment `preview`, passed explicitly
  with `--environment preview`. SDK 55 requires this, and it makes EAS ignore local `.env` files.
- **RR-4:** The published bundle is exactly the bundle inspected in Increment C, published with `--skip-bundler`
  from the inspected directory. That directory is never the stale, git-ignored `dist/` in the main checkout.
- **RR-5:** No new APK, no version bump. If any check suggests a new binary is needed, stop and report before
  changing strategy.
- **RR-6:** The rollout percentage is chosen by the developer after Increments A and C pass (§9).
- **RR-7:** The release message states what the recovery changes (§15.6) and names the source commit.

### Security (SR)

- **SR-1:** No stored or existing token is sent to a host before G1 passes. Local testing starts from a **fresh**
  session: sign out, or clear app storage on the test client, before pointing it at the replacement host.
- **SR-2:** Authenticated tests use only an authorized test staff account (G5), and only read-only actions.
- **SR-3:** No production mutations during verification: no bookings, payments, refunds, voids, check-ins,
  deletions, notifications, emails or SMS.
- **SR-4:** A successful health check or public version endpoint is not evidence that authenticated endpoints work.
  Only the authenticated checks in Increment A count.
- **SR-5:** Before any project script runs in the worktree, repeat the static preflight:
  - `.git/config`: no `hooksPath`, `fsmonitor` or filters;
  - no active hooks;
  - the root configs (`tailwind`, `babel`, `metro`, `eslint`) are free of the `global.o=` loader and identical to
    `588f208`.

  Never check out `origin/feat/web-parity-customers-waivers-memberships`.
- **SR-6:** No credentials, tokens or Sensitive values in logs, reports, the spec or commits. Report hostnames only.
- **SR-7:** TLS verification stays on. Never disable certificate checks or authorization, and never fake success, to
  make the app appear to work.
- **SR-8 (C1):** Before `npm ci` or any project script runs in the recovery worktree, complete these checks and
  report the results:
  1. **Lockfile:** `package-lock.json` at `588f208` is blob `565b0ac1ea…`, byte-identical to the lockfile the
     developers already build with.
     - Every `resolved` URL points to `https://registry.npmjs.org/`. None may be a git URL, tarball URL, file path or
       other registry.
     - Every entry has an `integrity` hash.
     - Look out for any unexpected packages.
  2. **Dependency sources:** `package.json` has no `git+`, `github:`, `file:` or `link:` specifiers, and no
     `overrides` or `resolutions` that point outside the registry.
  3. **Lifecycle scripts:**
     - List every package in the lockfile marked `hasInstallScript`.
     - List the root `package.json` scripts and any `pre`/`post` install hooks.
     - Flag anything new or unexplained for review.
  4. **npm execution configuration:** no project or user `.npmrc` that changes the registry, sets `ignore-scripts`
     unexpectedly, or adds `node-options`. No `NODE_OPTIONS` or similar injection in the environment.
  5. **Git:** the worktree's `.git` file and the main repository's `.git/config` show no `hooksPath`, `fsmonitor`
     or filters. No active hooks.
  6. **Loader scan:** repeat the `global.o=` and obfuscation scan on `tailwind.config.js`, `babel.config.js`,
     `metro.config.js`, `eslint.config.js` and `app.json` plugins. Confirm they are identical to `588f208`.
  7. **Environment (G2):** the machine that runs the install, Metro and the export must be confirmed as a trusted
     execution environment.

  A clean working tree or a clean static inspection does **not** prove the execution environment is trustworthy.
  Installing dependencies needs its own approval (G10).

## 5. Approval gates

No increment starts until its gates are recorded as passed, with who approved and when.

| Gate | Condition | Owner | Blocks |
|---|---|---|---|
| **G0** | Developer approves this specification. **Satisfied 2026-12-24**, with C1–C5 added. | You | Everything |
| **G1** | Lead developer confirms that `bng-be-7vlhxlu6.on-forge.com` belongs to our organization, is the intended long-term API host, and is authorized for Mobile. If a custom domain is planned, record whether to wait for it. | Lead developer | A (any request against the host), B, D |
| **G2** | Incident containment confirmed: the replacement Backend deployment and the release environment are considered trustworthy. The release environment covers the developer machine that will run install, Metro and the export (SR-8.7), the EAS account, and Git hosting. | Lead developer / deployment administrator | A, B, C, D |
| **G3** | The old host's ownership and containment status is known, with a decision on its future (keep, shut down, or return a maintenance 503). Installed apps send it stored tokens until the OTA applies. | Deployment administrator | D |
| **G4** | A coordinated decision on existing Sanctum tokens: carried over, revoked, or forced re-login. Users must be told to expect a re-login if tokens don't carry over. | Backend developer + lead developer | D |
| **G5** | An authorized test staff account is available, ideally one per role: company admin, location manager, attendant | Lead developer | A |
| **G6** | Reliable network for testing and publishing. `api.expo.dev` and both hosts must be reachable consistently. | You | A, C, D |
| **G7** | **Mandatory gate for the general release** (C4). Keeping Refund, Manual refund and Void visible is acceptable only if **all four** conditions in §11.2 are met. Otherwise stop and reconsider the recovery scope. | You + lead developer + Backend team | D (any rollout percentage) |
| **G8** | Separate approval to change the EAS variable | You | B |
| **G9** | Separate approval to publish, with the rollout percentage | You | D |
| **G10** | Separate approval to install dependencies and run project scripts in the worktree (`npm ci`, the app, tests, lint, export). Given only after the SR-8 checks pass and are reported, and G2 is satisfied. | You | A steps 3 and 5–7, C |

The recorded status of each gate is in §15.4.

Stored tokens may not be sent anywhere (local test client or OTA) until G1, G2 and G3 are satisfied and G4 is
decided (SR-1, C2).

## 6. Implementation increments

### Increment A — Local recovery verification

**Gates:** G0, G1, G2, G5, G6.

1. **Create the worktree** with a detached HEAD at `588f208`, outside the main working tree. For example, a sibling
   folder such as `../zapzone-analytics-app-recovery` (D5). This leaves `main`/`538f30a` and the main checkout's
   `.env` untouched. Prefer a folder outside OneDrive sync if possible, because `node_modules` is large.
2. **Preflight** (SR-5 and SR-8) in the worktree. Confirm `git -C <worktree> rev-parse HEAD^{tree}` = `4b24584…`.
   Report the SR-8 findings, and wait for G10.
3. **Install dependencies.** Needs G10. The lockfile is byte-identical to the one in use, blob `565b0ac1ea…`.
   Choose one:
   - **(a)** `npm ci` in the worktree, the reproducible option. It runs dependency install scripts from the same
     lockfile.
   - **(b)** Reuse the main checkout's installed tree via a directory junction. This avoids a network install, but
     Metro's handling of linked `node_modules` must be checked.

   **Recommendation:** (a).
4. **Configure the worktree:** create its local `.env` (git-ignored) with the D4 values. The main checkout's `.env`
   is not changed in this increment.
5. **Start from a fresh session (SR-1):** on the Android test client, sign out or clear stored data. Then run the
   app from the worktree with the developers' usual local method. Confirm the dev log line `[api] base URL = …`
   shows the replacement host.
6. **Run the checks in §8.1** with the authorized test account(s), items 1–8. Read-only actions only (SR-3).
   - Item 9 (existing sessions) needs a test install that holds a stored session. It runs only after G1–G3 and the
     G4 decision.
   - Where possible, simulate it locally with a test account's own session, never a real staff member's.
   - Otherwise it moves to Increment D.
7. **Run the automated regression baseline (§8.3)** in the worktree and classify every result.

**Exit:** all of §8.1 and §8.3 pass, or every failure is explained and accepted by you.

### Increment B — EAS environment configuration

**Gates:** A passed, G8.

1. Update the existing variable in place (command in §9.1). Same name, same environment, project scope, visibility
   stays Sensitive.
2. Verify with `eas env:list preview --format long`:
   - exactly one `EXPO_PUBLIC_API_URL` in `preview`: Sensitive, project scope;
   - `EXPO_PUBLIC_WEB_URL` unchanged.

   Confirm the API host with `--include-sensitive`, displaying the host only (SR-6).
3. Confirm there are no conflicting definitions: no account-level variables, `production` and `development` still
   empty, `eas.json` unchanged.

### Increment C — Bundle preparation and verification

**Gates:** B done, G6.

1. In the worktree, export the Android bundle with the EAS `preview` values to a fresh directory, for example
   `dist-recovery-1.3.1` (command in §9.2).
2. **Inspect the bundle.** Hermes bytecode keeps string literals readable with `grep -a`.
   - **C-1:** the replacement API host is present.
   - **C-2:** the old API host is absent from the whole export.
   - **C-3:** `https://booking.zap-zone.com` is present.
   - **C-4:** `metadata.json` lists a single Android bundle and its assets.
   - **C-5:** `npx expo config --type public` in the worktree reports `version` `1.3.1`, `runtimeVersion.policy`
     `appVersion`, and `updates.url` for project `60075b7b…`.
   - **C-6:** `git -C <worktree> status` is clean apart from the ignored `.env`, `node_modules` and the export
     directory, and HEAD is `588f208`. This shows no unrelated source is included.
   - **C-7:** record SHA-256 checksums of every exported file. The directory must not change between inspection and
     publish.
3. If C-1 to C-7 can't all be met, stop and report. Don't publish.

### Increment D — Controlled OTA publication

**Gates:** C passed, G3, G4, G7, G9.

1. Recheck C-7 checksums. Then publish the inspected directory with the §9.3 command, using the percentage approved
   under G9.
2. Verify the published group with `eas update:list --branch preview --runtime-version 1.3.1 --json` and
   `eas update:view <group> --json`:
   - one Android update;
   - runtime `1.3.1`;
   - branch `preview`;
   - the expected message;
   - the rollout percentage as approved.
3. **Physical device check** on a 1.3.1 install. Confirm it is inside the rollout. At 100% that is guaranteed;
   below 100%, assignment isn't controllable.
   - Launch once to download the update, then fully close and relaunch to apply it.
   - Repeat the core §8.1 checks.
   - Include §8.1 item 9 on a test install that was already signed in before the update (C2).
4. Monitor and decide whether to expand or roll back (§9.4, §10).

Publishing to `preview` reaches **every** device on runtime 1.3.1 within the rollout percentage, not one test
device. There is no documented way to target a single installed device without a different build.

### Increment E — Post-release verification

See §8.2.

## 7. Acceptance criteria

- **AC-1:** With the worktree pointed at the replacement host, an authorized test account can:
  - log in;
  - open Home with metrics and no error banner;
  - open Bookings with the list and no error banner.
- **AC-2:** Bookings pull-to-refresh and the incremental sync complete without error. The booking count for a chosen
  location and date range matches the Web Admin.
- **AC-3:** A location manager sees only their location(s). An attendant sees the attendant dashboard. A company
  admin's location selector scopes data correctly. No cross-company data appears.
- **AC-4:** A purchase link copied in the app starts with `https://booking.zap-zone.com/`.
- **AC-5:** Images load and photo previews open, following any Spaces redirect.
- **AC-6:** Logout returns to the login screen, and a request after logout does not reuse the token. A 401 still
  produces one silent teardown.
- **AC-7:** The exported bundle passes C-1 to C-7.
- **AC-8:** The published update group matches §6 D.2, and a device inside the rollout meets AC-1 after
  relaunching.
- **AC-9:** No startup crash on devices that applied the update. Updated devices send no requests to the old host.
- **AC-10:** `main` still points at `538f30a` (or later developer commits), with no recovery artefacts committed.
- **AC-11 (C2):** A signed-in 1.3.1 test install that applies the update behaves as the G4 policy says (§8.1 item 9):
  - if tokens carried over, it stays signed in with the correct account, company and location;
  - otherwise, one teardown to login, then a clean fresh session.

  Neither case shows a loop, stale account data, or another company's data.
- **AC-12 (C3):** The regression baseline (§8.3) is recorded, with every failure classified. There are no
  recovery-related regressions, and no application code was changed to clear unrelated failures.

## 8. Verification and regression plan

### 8.1 Local (Increment A) and device (Increment D) checks

All read-only. Use a fresh session (SR-1).

1. **Connectivity:** the dev log shows the replacement base URL. No request goes to the old host.
2. **Authentication:**
   - login with a valid test account;
   - logout;
   - wrong password: today's known behaviour, KL-ARCH-001, recorded rather than fixed;
   - relaunch with a stored session, where `GET /api/user` validates the token;
   - session expiry behaviour unchanged (KL-SEC-001 noted).
3. **Home:** metrics for each role available.
   - The persisted metrics cache (`metricsCacheService`, on the file system) may briefly show a pre-incident
     snapshot before fresh data replaces it.
   - Confirm the fresh figures replace it and match the Web Admin for the same filters.
4. **Bookings:**
   - first load;
   - pull-to-refresh;
   - the `updated_since` incremental sync;
   - the deleted-bookings view;
   - a booking detail sheet.

   The booking-list cache is in memory and owned by the token, so a new session starts empty.
5. **Isolation:**
   - company admin with the location selector;
   - location manager limited to their location(s);
   - attendant dashboard;
   - multi-location manager switching, read-only.
6. **Spot checks, viewing only:**
   - Calendar and Space Schedule;
   - Check-In lookup, but no check-in;
   - Customers and Customer Analytics;
   - Waivers;
   - Attractions, Events, Packages and Memberships lists and details;
   - Accounting and Performance Analytics;
   - Payments list and details;
   - Settings;
   - the update dialog, which should not prompt on 1.3.1.
7. **Media:** attraction, package and event images, location logos and photo previews.
8. **Links:** copy or open a purchase link and confirm the host (AC-4).
9. **Existing sessions (C2, FR-7):** a 1.3.1 install already signed in before the update, using a test account.
   - **Tokens carried over:** after the update applies, the app opens signed in. Account, company and location match
     the stored session, and Home and Bookings load.
   - **Tokens revoked or missing:**
     - one teardown to the login screen, with the "session expired" notice;
     - no repeated redirect or logout loop;
     - no banner storm;
     - after a fresh login, only the new account's company and location data appear;
     - the metrics cache from the previous session isn't shown for a different account.
   - **Saved accounts:** a saved account holding a revoked token asks for its password. A saved account belonging
     to a different company never shows that company's data under the active account.
   - **Wrong password** on re-login: record the known KL-ARCH-001 behaviour, and confirm it doesn't cause a loop.

### 8.2 Post-release (Increment E)

1. **Adoption:** `eas update:view <group> --insights` shows launches of the new update. Ask staff on 1.3.1 to
   relaunch twice.
2. **Correct host:** at least one updated device per role passes AC-1 and AC-3.
3. **Health:** no crash reports, and staff confirm Home and Bookings load.
   - Client error reports now reach the replacement Backend's `/api/client-errors`. Ask the Backend developer to
     watch for spikes.
   - Updated devices should send no traffic to the old host. Ask the deployment administrator to check its access
     logs if it is still running.
4. **Authentication:** users either stay signed in (tokens carried over) or see the login screen once (tokens
   revoked), matching the G4 decision. No repeated logouts.
5. **No critical regressions** in the §8.1 spot checks after 24 hours.

### 8.3 Automated regression

No application code changes, so no new tests are required. These checks run in the recovery worktree after G10
because they execute project scripts:

| Check | Command | Recorded result |
|---|---|---|
| Unit test suite | `npm test` (`node --test` over `src/**/*.test.ts`) | Pass and fail counts, with failing test names |
| TypeScript | `npx tsc --noEmit` | Error count and files |
| ESLint | `npm run lint` (`expo lint`) | Error and warning counts |
| Source identity | `git -C <worktree> rev-parse HEAD` = `588f208…`; `git -C <worktree> diff --stat 588f208` and `git -C <worktree> status --short` | Empty diff; only ignored files (`.env`, `node_modules`, the export directory) |
| Main checkout untouched | `git status --short` and `git rev-parse HEAD` in the main checkout | `main` unchanged; nothing unexpected |

**Classifying failures:**
- The worktree's source is byte-identical to the shipped 1.3.1 source (tree `4b24584`). Any failure in the unit
  tests, TypeScript or ESLint is therefore **pre-existing** by definition: it exists in the APK users already have.
- Pre-existing failures are recorded as baseline facts, raised for a separate fix if needed, and never fixed in this
  increment.
- **Recovery-related regressions** can come only from:
  - the configuration change, meaning the inlined host values (§8.1, C-1 to C-3);
  - the new Backend's runtime behaviour (§8.1);
  - the export and publish process (C-4 to C-7, §6 D.2).

  These are investigated as possible recovery blockers.
- If any test does exercise the configured hosts, compare it with a run on `main` before classifying it.

The bundle checks C-1 to C-7 act as automated release tests and must be recorded in the completion report.

## 9. Proposed commands (not executed)

All are run from the recovery worktree with eas-cli 20.3.0, the version installed today. Every flag below was
checked against this CLI's `--help`. The Expo docs (environment variables, rollouts, runtime versions) were read
2026-12-24.

### 9.1 EAS variable (Increment B, after G8)

```sh
eas env:update preview --variable-name EXPO_PUBLIC_API_URL --variable-environment preview \
  --value https://bng-be-7vlhxlu6.on-forge.com --visibility sensitive --scope project --non-interactive
eas env:list preview --format long        # one EXPO_PUBLIC_API_URL, Sensitive, project scope; WEB_URL unchanged
```

### 9.2 Export (Increment C)

```sh
eas env:exec preview "npx expo export --platform android --output-dir dist-recovery-1.3.1" --non-interactive
```

- `eas env:exec` runs the command with the `preview` variables, which are inlined at export time (docs).
- Expo CLI also loads a local `.env`. Values already in the process environment generally take precedence, but this
  is **not confirmed for this setup**. So the worktree `.env` must hold the same D4 values, and C-1 to C-3 are the
  final proof.
- The export runs Metro, which loads the root configs. SR-5 must pass first.

### 9.3 Publish (Increment D, after G9)

```sh
eas update --skip-bundler --input-dir dist-recovery-1.3.1 \
  --channel preview --environment preview --platform android \
  --rollout-percentage <N approved under G9> \
  --message "Recovery: API host -> replacement Backend (config-only, source 588f208)" --non-interactive
```

- `--skip-bundler --input-dir` publishes the inspected export, satisfying RR-4.
- `--environment` is still passed, because SDK 55 requires it.
- For a full rollout, omit `--rollout-percentage`.
- The runtime (`1.3.1`) comes from the worktree's `app.json`.

### 9.4 Rollout control and rollback

```sh
eas update:edit <group> --rollout-percentage <M>            # expand; 100 finishes the rollout
eas update:revert-update-rollout --channel preview          # cancel an in-progress rollout
eas update:roll-back-to-embedded --channel preview --runtime-version 1.3.1 --platform android
eas update:list --branch preview --runtime-version 1.3.1 --json
eas update:view <group> --json [--insights]
```

- The revert and roll-back commands are **decisions, not reflexes**. See §10 (C5) before running either.
- Replacing an active rollout in one step (`--force-end-active-rollout`) needs eas-cli 24.9.0 or later. With 20.3.0,
  revert or finish the rollout first. Upgrading the global CLI needs separate approval.
- **Optional unauthenticated manifest check:** request the update manifest from `u.expo.dev` for this project with
  the headers `expo-runtime-version: 1.3.1`, `expo-channel-name: preview` and `expo-platform: android`. Then compare
  the launch asset hash with C-7. Only with approval.

## 10. Rollout and rollback strategy

**How the rollout works (Expo docs, rollouts page):**
- With `--rollout-percentage N`, N% of 1.3.1 devices receive the update. The others keep the bundle embedded in the
  APK, because runtime 1.3.1 has no earlier update on the branch.
- Only one rollout can run per branch, platform and runtime.
- The docs don't say how devices are assigned, so a specific device can't be chosen.

**What rollback restores, and what it doesn't (C5):**
- Reverting the rollout, or rolling back to embedded, returns devices to the **APK's embedded bundle**. That
  **restores communication with the previous Backend** (`zapzone-backend-yt1lm2w5.on-forge.com`).
  - Devices start sending their stored bearer tokens, the client error reports, and every API request to that host
    again.
  - It **does not restore data loading**, because that host's database routes return 500.
- **Rollback is never automatic.** Before any revert or roll-back-to-embedded, the developer weighs:
  - **G3 status:** is the previous host owned and contained?
  - **Token exposure:** does that host receive tokens that are still valid on the replacement Backend (G4)? If
    tokens carried over, rolling back sends live credentials to the old host.
  - **The alternative:** a forward fix (a corrected update), or leaving the rollout where it is.

  Rollback is reasonable only for a **crash or critical functional regression** caused by the update, when the old
  host is known to be contained. In every other case, prefer a forward fix.
- **For a wrong value** (such as a mistyped host), publish a corrected update. That needs another export, inspection
  and G9.
- **Security events take precedence.** For suspected **cross-company data exposure**, **suspected credential
  compromise**, or any sign that the replacement or previous host isn't under our control, **don't roll back
  reflexively**. Instead:
  1. Stop expanding the rollout.
  2. Escalate immediately to the lead developer and the deployment administrator.
  3. Prioritize containment, for example Backend-side token revocation, blocking the affected host, or pausing the
     channel. That is decided with them, not by the Mobile developers alone.

  Any Mobile-side release action then needs fresh approval.

**Options for the developer (RR-6), to be chosen after A and C:**

| Option | Rollout | Fits when |
|---|---|---|
| R1 | 100% at once | A and C passed cleanly. The device fleet is small, so a small percentage may reach no one. The status quo is already fully broken and rollback is available. |
| R2 | 25–50%, then 100% after 24 hours of clean monitoring | You want observation time before everyone gets it |
| R3 | Pause | Any gate G1–G4 or G7 is unresolved |

**Triggers that call for a decision, never automatic action:**
- a startup crash on an updated device: weigh a rollback against a forward fix, per the rules above;
- any request from an updated device to the old host: stop the rollout and investigate;
- cross-company or cross-location data: handle as a security event, per the rules above;
- authentication loops: stop the rollout and investigate together with the G4 token policy.

## 11. External dependencies and coordination

### 11.1 Backend and deployment

- **E1:** Register Android **1.3.1** in the replacement Backend's version table.
  - Today it reports latest `1.2.5`, minimum `1.0.0`, `force_update false`.
  - Set `apk_url` to the confirmed distributed artifact (`fe807b67` or `f9bd7cc6`).
  - Keep `force_update` off unless decided otherwise. The app only prompts when it is below the latest version.
- **E2:** Confirm which 1.3.1 artifact was distributed, and that its download URL works.
- **E3:** Token migration and revocation decision (G4).
- **E4:** Old host containment and future (G3).
- **E5:** Whether refunds and voids are off temporarily or permanently (Backend `3199571`), with an expected date.

### 11.2 Financial actions (G7, input to D6)

The replacement Backend has no routes for `PATCH /api/payments/{id}/refund`, `/manual-refund` or `/void`, so Laravel
answers 404 before any controller code runs. Mobile still shows Refund, Manual refund and Void in
`src/app/payments/payments.tsx`. The membership refund/void routes are not called by Mobile.

**What staff would see:**
- **Refund:** the 404 is classified as a definite failure (F3, `src/lib/payments/refundOutcome.ts`), and staff see
  Laravel's "route could not be found" message.
- **Manual refund and Void:** the same raw message.

**Why this isn't automatically harmless:**
- These paths have no server-side handler, so in source no money can move through them. But that holds only if the
  deployed routes match source. That needs to be confirmed (for example by the Backend developer, or with approval
  using a non-mutating request).
- The operational risks remain:
  - staff may believe a refund is pending, or retry repeatedly;
  - staff may refund through another channel (the gateway or Web) without a record in Mobile, risking a double
    refund;
  - customers may be told a refund was made when it wasn't;
  - the raw route message is confusing.
- Note that these actions already fail today on the old host, with 500.

**G7 is a mandatory gate for the general release (C4).** Keeping Refund, Manual refund and Void visible during
recovery is **conditionally acceptable only when all four of these are met and recorded**:

1. **Lead developer approval:** the lead developer explicitly approves the temporary arrangement.
2. **Staff instructions:** staff get clear written instructions not to use Refund, Manual refund or Void in Mobile,
   and what to do instead, until further notice.
3. **Deployed behaviour confirmed:** the Backend team confirms how the **deployed** replacement Backend behaves for
   `PATCH /api/payments/{id}/refund`, `/manual-refund` and `/void`. Expected: 404, no handler, no gateway call, no
   database write. Source alone is not enough.
4. **Compatibility increment planned:** the separate refund/void Lightweight SDD (D6) is planned, with an owner.

**If any condition is not met, stop and reconsider the recovery scope.** The alternative is to hide or disable the
actions first, as Web does (`REFUNDS_ENABLED`/`VOIDS_ENABLED = false`).
- That is a source change, with its own Lightweight SDD.
- It moves the recovery baseline off `588f208`, changes this spec's release class, and needs this spec to be
  re-approved.

The recovery OTA must not be published at any rollout percentage while G7 is open.

## 12. Follow-up: documentation and references (separate increment)

This is not part of the recovery baseline.
- **Replacement repositories:**
  - Frontend `../zapzone-bng-fe` (`github.com/zzdv2/bng-fe`);
  - Backend `../zapzone-bng-be` (`github.com/zzdv2/bng-be`).
- **Files to update:**
  - `AGENTS.md`;
  - `docs/DEVELOPMENT_GUIDELINES.md` §1;
  - `docs/README.md`;
  - `docs/reference/BACKEND_OVERVIEW.md`;
  - `docs/reference/FRONTEND_OVERVIEW.md`, which still states the old API host.
- **Constitution:** amend lines 28 and 270–271 through `/speckit-constitution`, following its approval tier.
- **Known limitations:** record the disabled refund/void routes and this host change in `docs/KNOWN_LIMITATIONS.md`.
- **Keep as history:** existing `zappoint@<sha>` and `zapzone-backend@<sha>` citations in docs and specs.
- **Per-developer:** `.claude/settings.local.json` entries are updated by each developer, not committed.

## 13. Risks

| Risk | Mitigation |
|---|---|
| The wrong host or a typo gets inlined | C-1 to C-3 before publishing; a corrected update after publishing |
| An unrelated change gets shipped | Baseline `588f208`, C-6, `--skip-bundler` of the inspected directory |
| Stored tokens are sent to an unowned host | G1 before any request; SR-1 fresh test sessions |
| Users are logged out at scale | G4 decision and user communication |
| Stale data: persisted Home metrics cache, booking sync cursor | §8.1 items 3–4; pull-to-refresh forces a full reload |
| OTA reaches iOS | `--platform android` on every command (KL-PLAT-004) |
| Native mismatch | Identical native config since 1.2.5; same runtime as both APKs (KL-PLAT-006 checked) |
| The update applies late | It needs a second cold start; tell staff |
| An unstable network during publishing | G6; rely on `update:list`/`update:view` rather than CLI exit status alone |
| A stale `dist/` in the main checkout gets published | Explicit `--input-dir` to the inspected directory (RR-4) |
| A compromised dependency or execution environment during install, Metro or export | SR-8 inspection, G2 trusted environment, separate G10 approval (C1) |
| Rollback re-exposes stored tokens to the previous host | Rollback is never automatic; G3 and G4 are weighed first; forward fix preferred (§10, C5) |
| Revoked tokens cause login loops or stale data | §8.1 item 9, AC-11 (C2) |
| Staff use the unsupported financial actions | G7: all four §11.2 conditions, including written staff instructions (C4) |

## 14. Affected registers

**Known limitations:**
- KL-PLAT-004: shared channels, mitigated by `--platform android`.
- KL-PLAT-006: runtime sharing, checked.
- KL-ARCH-001: wrong-password teardown, expected during auth checks.
- KL-SEC-001: temporary 30-day inactivity window, unchanged.
- KL-SEC-005: involuntary teardown keeps push registration.
- KL-UPDATE-002: update verdict untested, which matters for E1.
- KL-PAYMENT-005/009/010: the payments actions in §11.2.

**Business rules:** no BR changes.

**New KL entries** are proposed for the documentation increment (§12).

## 15. Amendment 1 — hide unavailable refunds and voids (2026-12-24)

**Approved by:** the developer, as recovery owner. **Why:** the G7 decision is to hide the actions instead of
accepting the four conditions in §11.2.

### 15.1 Evidence

- **Backend** (`bng-be@7ecd4a3`): `3199571` comments out `PATCH payments/{payment}/refund`, `/manual-refund` and
  `/void`, and the two membership routes. Deployed behaviour is **not verified**.
- **Web Admin** (`bng-fe@a804358`): `REFUNDS_ENABLED` and `VOIDS_ENABLED` are `false`. They hide the payment
  actions and the bulk "Refund" status on attraction purchases. The single-purchase "Refunded" status stays.
- **Mobile** (`588f208`): the three payment actions open only from the Payments actions sheet. The bulk "Refund" chip is
  in `PurchasesBulkBar`. Mobile has no membership refund or void.

### 15.2 Requirements and acceptance criteria

- **FR-8:** Refund, Manual Refund and Void are not offered for any payment. The bulk "Refund" status is not offered on
  attraction purchases.
- **FR-9:** While switched off, the refund and void request functions send nothing, whatever calls them.
- **FR-10:** Unchanged: refund and void history, statuses, totals, filters, exports, permissions, View Details, Delete
  and Restore, recording payments, and the single-purchase "Refunded" status.
- **FR-11:** Turning the switches on restores the previous eligibility rules and requests.
- **AC-13:** Automated tests prove FR-8, FR-9 and FR-11 against the real service module.
- **AC-14:** On a device, completed card, cash and in-store payments show no refund or void action, and FR-10 holds.

### 15.3 Implementation and payment impact

One commit on top of `588f208`, four files:
- `src/lib/payments/reversalAvailability.ts` (new): the two switches, the eligibility rules moved from the service, and
  the send guard;
- `src/lib/payments/reversalAvailability.test.ts` (new);
- `src/services/paymentsService.ts`: uses the rules, and guards the three request functions;
- `src/components/ui/PurchasesBulkBar.tsx`: hides the bulk chip.

**Payment impact (Principle IV):** the change only removes requests.
- **Decline, timeout, retry, duplicates:** no reversal is sent, so none can be declined, time out or repeat. The refund
  outcome handling from spec 002 is kept unchanged for later.
- **False success:** a blocked attempt reports a failure that says nothing was sent.
- **Charges, recording, idempotency keys, caches and sessions:** not touched.
- **Authorization:** hiding is not a security control. The Backend remains the authority.

**Exception (Principles II and IV):** payment-affecting changes follow Full SDD.
- **Reason:** this incident change only withdraws actions the server no longer supports, and D6 already planned it as
  Lightweight SDD.
- **Rejected alternative:** separate Full SDD artifacts, which would add delay without adding a check to this section.
- **Scope and expiry:** these four files; it ends when this recovery is published. Re-enabling needs its own
  specification.
- **Approved by:** the developer, 2026-12-24.

### 15.4 Gate status

"Confirmed" means stated by the developer as recovery owner. It is not independent technical evidence.

| Gate | Status, 2026-12-24 |
|---|---|
| G1, G2 | Confirmed. The developer states they hold independent authority for these decisions. No lead developer or deployment administrator sign-off is claimed. |
| G3 | Confirmed by the developer: contained, and the organization keeps control of the hostname. Not independently verified. Earlier the same day the host still answered unauthenticated requests. |
| G4 | **Revised again:** existing tokens are kept. Revocation is **deferred, not done**, as a security follow-up. The developer explicitly accepts the residual risk: tokens sent to the previous host may have been exposed, they have no expiry, and past exposure is not ruled out. Existing-session behaviour (AC-11, tokens carried over) is checked after publication. |
| G5 | Confirmed for the admin account only. Location manager, attendant and company isolation (AC-3) are not tested. |
| G7 | Decided: hide the actions. Satisfied when §15.5 is complete. |
| G8 | Approved and applied. |
| G9 | Approved: 100%, export `dist-recovery-1.3.1-r2` from `d87b069` only. |

**Deferred, not passed:** location manager, attendant and company isolation checks on a device (AC-3), until after the
recovery. The developer confirms a single-company deployment.

**Separate Backend security follow-up, not part of this recovery:** missing company checks recorded as KL-ANALYTICS-002,
KL-PRICE-010, KL-PKG-021, KL-PKG-022, KL-MEMBER-002 and KL-PAYMENT-002 (still present in `bng-be@7ecd4a3`). They must be
fixed before a second company uses the deployment. Also open: revoke the tokens issued before the migration, and give
staff login tokens an expiry (`config/sanctum.php` sets none).

**Passwords:** anyone who tried to sign in on the previous host during the outage changes their password, unless its
exposure is ruled out. Nobody enters credentials until the app has applied the update.

### 15.5 Revised G7 (replaces the four conditions in §11.2)

1. AC-13 and AC-14 pass.
2. Staff have been told that refunds and voids are unavailable in the app, what to do instead, and that Delete Payment
   does not return money. **The developer confirms the notice was sent, 2026-12-24.**

A dedicated restoration owner is **not required** (product decision, 2026-12-24). Mobile follows the Backend and Web Admin
(§15.7).

Confirmation of the deployed routes is recommended but no longer blocks publication.

### 15.6 Export and publication

- The first export, `dist-recovery-1.3.1`, is **superseded and must not be published**. Keep it and its checksums.
- After the commit, export to `dist-recovery-1.3.1-r2` and repeat C-1 to C-7. For C-6, HEAD is the new commit, its
  parent is `588f208`, and only the four files differ.
- Hidden labels may still exist as text in the bundle. AC-13 and AC-14 are the proof, not a text search.
- §8.3 no longer lets a failure in these four files, or caused by them, be treated as pre-existing.
- In §9.2 and §9.3, use the new folder and this message: `Recovery: replacement Backend, refunds and voids hidden (source
  <commit>)`.

### 15.7 Restoring refunds and voids later

Mobile keeps these actions hidden until the Backend and Web Admin support them again. Restoring them is then a normal Web
Admin parity task, not a separate initiative. It needs the Backend routes back, the Web switches on, and Mobile's manual refund fixed first (KL-PAYMENT-009: the required
`notes` is not sent).

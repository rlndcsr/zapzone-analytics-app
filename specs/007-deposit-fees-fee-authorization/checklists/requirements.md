# Specification Quality Checklist: Deposit Fees on Fee Supports and Fee Support Authorization

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-05 | **Updated**: 2026-12-05 (Q1–Q7 recorded, S1–S8 folded in, plan approved with F1–F4, tasks
generated and analyzed)
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] No implementation details in the requirements beyond what parity evidence needs. The evidence sections cite
      sources deliberately (constitution Principle I); `canManageFees` and file names name a check, not a design.
- [x] Focused on user value and business needs (correct fee configuration, clear permissions, no change to charges)
- [x] Written for the developers who approve it (stories, matrix, decisions)
- [x] All mandatory sections completed

## Requirement Completeness

- [x] No [NEEDS CLARIFICATION] markers remain — Q1–Q7 decided 2026-12-05 (all A)
- [x] Requirements are testable and unambiguous
- [x] Success criteria are measurable
- [x] Success criteria are technology-agnostic where possible (SC-006 explicitly integration-only)
- [x] All acceptance scenarios are defined (US1 1–12, US2 1–8, US3 1–4, US4, US5)
- [x] Edge cases are identified (older Backend, missing migration, company without fee supports, malformed flag,
      failed load, unconfirmed save, restored plans missing at a location, timeout, PIN-narrowed role, stale role,
      `admin` role, same-name deposit fees, employee switch / lock / late reply)
- [x] Scope is clearly bounded (four areas; parity matrix applicability; out-of-scope list)
- [x] Dependencies and assumptions identified (Backend `2cb5913` + migration deployment, Q7-A; assumptions verified)

## Financial and Authorization Integrity (risk-specific)

- [x] Mobile computes and sends no deposit-fee amount; staff checkout payloads are invariant (FR-013, FR-022, SC-004)
- [x] Silent conversion between deposit and order fees is addressed (FR-008, FR-010, FR-011, FR-012, FR-012a)
- [x] A missing or malformed `add_on_deposit` is never treated as a confirmed "No" (FR-001, FR-002, FR-011, FR-012)
- [x] An edit separates a confirmed legacy server from a malformed or incomplete record; unknown configuration gets
      read-only on Mobile, with no toggle or delete; legacy needs two distinct records without the key (FR-012,
      FR-012b; F1, D1)
- [x] Create-form support is decided from existing endpoints only, scoped to the form and session; an ignored flag is
      never assumed stored (FR-012a; F3)
- [x] "Saved, deposit setting not confirmed" and "outcome unknown" are distinct from a failed save, and never steer
      the user into creating a duplicate (FR-011, FR-011a; F3)
- [x] Backend authorization is cited at a revision and described as authoritative; Mobile gating is UX only (FR-014–018)
- [x] Every mutation entry point and handler is enumerated (M5, FR-015–FR-017)
- [x] Shared-terminal effective role, lock/unlock (same or different employee), sign-out, account switch, open dialogs
      and late replies are covered; ownership is the session, not the employee (FR-024–FR-028; F2)
- [x] Migration conversion reviewed and its limits recorded, including the destructive rollback and the release
      prerequisites RP-1–RP-10 (spec "Migration review", plan "Release prerequisites"; F4)
- [x] Affected `KL-*` / `BR-*` items are listed (KL-PRICE-003, -011, -013; new KL-PRICE-014–020; BR-FEE-001; new
      BR-FEE-005/006)

## Feature Readiness

- [x] All functional requirements have clear acceptance criteria
- [x] User scenarios cover configuration, permissions, display, removal and regression
- [ ] Feature meets measurable outcomes defined in Success Criteria — SC-002, SC-003, SC-004 (automated part) and
      SC-005 met by gates G1–G3 on 2026-12-05; SC-001 (device) and SC-006 (integration) pending the developer
- [x] Release class recorded (JavaScript-only, OTA-eligible to the 1.2.5 runtime when authorised, after Backend
      deployment)

## Notes

- Validation iteration 1 (2026-12-05): every item passed except the open clarifications.
- Iteration 2 (2026-12-05): developer approved Q1–Q7 as recommended and added S1–S8. Spec updated, `/speckit-plan`
  artifacts produced (plan, research, data-model, contracts, quickstart). Next: developer review of the plan, then
  `/speckit-tasks` when authorised.
- Iteration 3 (2026-12-05): plan approved subject to F1–F4; all four folded into spec, plan, research, data-model,
  contracts and quickstart. `tasks.md` generated (53 tasks) and `/speckit-analyze` run. Documentation-level
  inconsistencies fixed (FR ranges, stale "disposition" wording, fixture IDs renamed FF1–FF17, phase-order
  contradictions). Next: developer approval before `/speckit-implement`.
- Iteration 4 (2026-12-05): implementation approved with D1–D3; implemented (uncommitted). G1–G3 passed: 2,566 tests,
  0 failures; `tsc` = the 2 baseline errors; lint 0 errors / 46 warnings (baseline); `git diff --check` clean;
  `session.ts` +11/−0 and `terminalStore.ts` +4/−0. Next: device, integration and release checks (T050–T052).
- Iteration 5 (2026-12-05): post-implementation corrections R1–R5 applied (uncommitted): detail-sheet session
  isolation, tightened legacy evidence, behavioural session-lifecycle test, sort rank removed, unknown outcomes for
  every fee action. Gates: 2,613 tests, 0 failures; `tsc` = 2 baseline errors; lint 0 errors / 46 warnings;
  `git diff --check` clean. Shared auth files unchanged in this pass. T050–T052 still open.

# Specification Quality Checklist: Payment Receipt Number and Duplicate Payment Handling (WS5)

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-01 | **Updated**: 2026-12-01. The final F1–F6 refinements and the approved decisions are
recorded.
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] No implementation details in the requirements. The evidence section cites sources deliberately (Principle I).
- [x] Focused on user value: reconcilable counter payments, no misleading success, no double recording.
- [x] Written for non-technical stakeholders (stories, outcome table, placement table).
- [x] All mandatory sections completed, plus a Clarifications session.

## Requirement Completeness

- [x] No [NEEDS CLARIFICATION] markers remain.
- [x] Requirements are testable and unambiguous.
- [x] Success criteria are measurable.
- [x] Success criteria are technology-agnostic (SC-008 is integration-only).
- [x] All acceptance scenarios are defined.
- [x] Edge cases are identified.
- [x] Scope is clearly bounded: six flows, D3, Deleted Payments excluded.
- [x] Dependencies and assumptions identified.

## Financial and Payment Integrity (risk-specific)

- [x] **F1:** the success contract matches the verified 201 and 200 bodies; contradictory or malformed replies are
      unknown; nothing is inferred from status or text (FR-005a).
- [x] **F2:** rejection requires the verified status **and** body shape (FR-005b).
- [x] **F3:**
  - shared lock keyed `type:id`, owned by the session, ticketed, reusing `createSingleFlight` (FR-008);
  - marks with explicit acknowledgement; only an acknowledged, confirmed new payment clears them; refreshes,
    rejections, duplicates and matches don't; stale replies are inert (FR-010, final verification R3).
- [x] **F4:** request-level report protection for both recording services, plus a duplicate safety net; the Backend
      exposure is recorded (FR-012).
- [x] **F5:** export-only neutralisation of the new column, with existing quoting preserved (FR-013a).
- [x] **F6:** per-flow lifecycle, hidden values never sent, dismissal guard, captured dialog values, partial-success
      isolation (FR-007, FR-009, FR-011, FR-015, FR-016).
- [x] The M1 matching-payment PUT is suppressed, so `amount_paid` can't be overstated (FR-017).
- [x] Receipt-less bodies are frozen for all six flows (FR-003, SC-001).
- [x] No retry or recovery action, and no repeat-the-checkout guidance (FR-006, FR-011).
- [x] Card and Feature 002 behaviour are invariant (FR-014).

## Feature Readiness

- [x] All functional requirements have clear acceptance criteria.
- [x] User scenarios cover the primary flows.
- [x] The feature meets the measurable outcomes in Success Criteria. Automated criteria were verified at
      implementation; SC-008 is pending integration.
- [x] No implementation details leak into the requirements.

## Notes

- Validation iteration 3: all items pass.
- Final verification R1–R6 (2026-12-01): FR-005a (status-based new vs existing), FR-010 (clearing) and FR-012
  (allowlisted fields) tightened; all items still pass.

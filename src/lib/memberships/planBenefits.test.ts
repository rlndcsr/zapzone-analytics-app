import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  benefitFormError,
  benefitRequestBody,
  benefitTypeTitle,
  clampValue,
  describeBenefit,
  EMPTY_BENEFIT_FORM,
  formFromBenefit,
  intOrNull,
  scopeOptionsFor,
  scopeTargetLabel,
  showsMaxRedemptions,
  showsPeriod,
  targetSelectionSummary,
  valueModeOptionsFor,
  withBenefitType,
  withScopeType,
  withTargetToggled,
  withValueMode,
  type PlanBenefit,
} from "./planBenefits.ts";

const benefit = (over: Partial<PlanBenefit> = {}): PlanBenefit => ({
  id: 1,
  benefit_type: "package_discount",
  label: null,
  scope_type: "any",
  scope_id: null,
  scope_ids: null,
  scope_category: null,
  value_mode: "percent",
  value: "10.00",
  period: "per_term",
  max_redemptions: null,
  priority: 0,
  is_stackable: false,
  is_active: true,
  requires_manual_redemption: false,
  ...over,
});

describe("the new-benefit form", () => {
  it("starts where the web starts: package discount, 10% off, all packages", () => {
    assert.equal(EMPTY_BENEFIT_FORM.value_mode, "percent");
    assert.equal(EMPTY_BENEFIT_FORM.value, 10);
    assert.equal(EMPTY_BENEFIT_FORM.period, "per_term");
    assert.deepEqual(scopeOptionsFor("package_discount"), [
      { value: "any", label: "All packages" },
      { value: "package", label: "Specific package" },
      { value: "category", label: "Category" },
    ]);
  });

  it("offers only the value modes the backend allows, labelled like the web", () => {
    assert.deepEqual(
      valueModeOptionsFor("birthday_reward").map((m) => m.label),
      ["Percent off (%)", "Fixed amount off ($)", "Free (100% off)", "Number of passes"],
    );
    assert.deepEqual(valueModeOptionsFor("guest_pass").map((m) => m.value), ["count"]);
    assert.deepEqual(scopeOptionsFor("priority_booking"), [
      { value: "any", label: "Any (all items)" },
    ]);
  });
});

describe("changing the benefit type", () => {
  it("keeps a still-valid mode, value and scope", () => {
    const next = withBenefitType(
      { ...EMPTY_BENEFIT_FORM, value: 25, scope_type: "category", scope_category: "Parties" },
      "attraction_discount",
    );
    assert.equal(next.value_mode, "percent");
    assert.equal(next.value, 25);
    assert.equal(next.scope_type, "category");
    assert.equal(next.scope_category, "Parties");
  });

  it("resets an invalid mode to its default, drops the cap, and clears an invalid scope", () => {
    const next = withBenefitType(
      { ...EMPTY_BENEFIT_FORM, max_redemptions: 3, scope_type: "package", scope_ids: [4] },
      "guest_pass",
    );
    assert.equal(next.value_mode, "count");
    assert.equal(next.value, 1);
    assert.equal(next.max_redemptions, null);
    assert.equal(next.scope_type, "any");
    assert.equal(next.scope_ids, null);
  });
});

describe("value mode, scope and targets", () => {
  it("a new mode takes its default value", () => {
    assert.equal(withValueMode(EMPTY_BENEFIT_FORM, "fixed").value, 5);
    assert.equal(withValueMode({ ...EMPTY_BENEFIT_FORM, max_redemptions: 2 }, "free").max_redemptions, 2);
  });

  it("a new scope clears what the old one picked", () => {
    const next = withScopeType({ ...EMPTY_BENEFIT_FORM, scope_ids: [1, 2] }, "category");
    assert.equal(next.scope_ids, null);
    assert.equal(next.scope_type, "category");
  });

  it("ticks and unticks targets, none meaning all", () => {
    let form = withScopeType(EMPTY_BENEFIT_FORM, "package");
    form = withTargetToggled(form, 7);
    form = withTargetToggled(form, 9);
    assert.deepEqual(form.scope_ids, [7, 9]);
    assert.equal(targetSelectionSummary(form), "2 packages selected");
    form = withTargetToggled(withTargetToggled(form, 7), 9);
    assert.equal(form.scope_ids, null);
    assert.equal(targetSelectionSummary(form), "Applies to all packages");
  });

  it("shows the cap only for discounts, and Resets for passes or a set cap", () => {
    assert.equal(showsMaxRedemptions("free"), true);
    assert.equal(showsMaxRedemptions("count"), false);
    assert.equal(showsPeriod({ value_mode: "count", max_redemptions: null }), true);
    assert.equal(showsPeriod({ value_mode: "percent", max_redemptions: null }), false);
    assert.equal(showsPeriod({ value_mode: "percent", max_redemptions: 2 }), true);
  });
});

describe("numbers", () => {
  it("clamps the value as the web input does", () => {
    assert.equal(clampValue("percent", 150), 100);
    assert.equal(clampValue("count", 2.7), 2);
    assert.equal(clampValue("count", 0), 1);
    assert.equal(clampValue("fixed", -3), 0);
  });

  it("reads optional whole numbers", () => {
    assert.equal(intOrNull("", 1), null);
    assert.equal(intOrNull("0", 1), 1);
    assert.equal(intOrNull("4.9", 0), 4);
  });

  it("uses the web's save messages", () => {
    assert.equal(benefitFormError(EMPTY_BENEFIT_FORM), null);
    assert.equal(
      benefitFormError({ ...EMPTY_BENEFIT_FORM, value: 101 }),
      "Percent off cannot exceed 100",
    );
    assert.equal(
      benefitFormError({ ...EMPTY_BENEFIT_FORM, value_mode: "count", value: 0 }),
      "Number of passes must be a whole number of at least 1",
    );
  });
});

describe("saving", () => {
  it("sends the whole form, a blank label as null", () => {
    const body = benefitRequestBody({ ...EMPTY_BENEFIT_FORM, label: "  " });
    assert.equal(body.label, null);
    assert.equal(body.period, "per_term");
    assert.equal(body.scope_ids, null);
    assert.equal(body.requires_manual_redemption, false);
  });

  it("pre-fills an edit, turning a single target into the list", () => {
    const form = formFromBenefit(
      benefit({ scope_type: "package", scope_id: 5, value: "15.50", period: "monthly" }),
    );
    assert.deepEqual(form.scope_ids, [5]);
    assert.equal(form.value, 15.5);
    assert.equal(form.period, "per_term");
  });
});

describe("benefit rows", () => {
  it("describes the value like the web", () => {
    assert.equal(describeBenefit(benefit()), "10% off");
    assert.equal(describeBenefit(benefit({ value_mode: "fixed", value: 5 })), "$5.00 off");
    assert.equal(
      describeBenefit(benefit({ value_mode: "count", value: 2, period: "per_day" })),
      "2 passes / per day",
    );
    assert.equal(describeBenefit(benefit({ value_mode: "flag" })), "Access grant");
    assert.equal(benefitTypeTitle("member_only_access"), "Member only access");
  });

  it("names the scope", () => {
    assert.equal(scopeTargetLabel(benefit(), {}), "All packages");
    assert.equal(
      scopeTargetLabel(benefit({ scope_type: "category", scope_category: "Laser" }), {}),
      "category: Laser",
    );
    assert.equal(
      scopeTargetLabel(
        benefit({ scope_type: "package", scope_ids: [1, 2, 3] }),
        { package: [{ id: 1, name: "Gold" }, { id: 2, name: "Silver" }] },
      ),
      "package: Gold, Silver +1",
    );
    assert.equal(
      scopeTargetLabel(
        benefit({ scope_type: "package", scope_ids: [3], scope_targets: [{ id: 3, name: "Bronze" }] }),
        {},
      ),
      "package: Bronze",
    );
  });
});

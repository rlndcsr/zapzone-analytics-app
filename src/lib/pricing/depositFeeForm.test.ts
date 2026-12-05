import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  INITIAL_FEE_FORM,
  feeFormReducer,
  type FeeFormAction,
  type FeeFormState,
  type LoadedFeeDetail,
} from "./depositFeeForm.ts";

/**
 * Applies actions one by one, asserting invariants I-1..I-4 after every step.
 * `lastLoaded` tracks the ids of the last item list loaded for the current entity type (I-4).
 */
function run(start: FeeFormState, actions: FeeFormAction[], loaded: number[] | null = null): FeeFormState {
  let s = start;
  let lastLoaded: { entityType: string; ids: number[] } | null =
    loaded ? { entityType: start.entityType, ids: loaded } : null;
  checkInvariants(s, lastLoaded);
  for (const a of actions) {
    s = feeFormReducer(s, a);
    if (a.type === "itemsLoaded" && a.entityType === s.entityType) {
      lastLoaded = { entityType: a.entityType, ids: a.ids };
    }
    checkInvariants(s, lastLoaded);
  }
  return s;
}

function checkInvariants(s: FeeFormState, lastLoaded: { entityType: string; ids: number[] } | null) {
  if (s.deposit) {
    assert.equal(s.calcType, "percentage", "I-1 calc");
    assert.equal(s.applicationType, "additive", "I-1 application");
    assert.equal(s.chargeType, "fee", "I-1 charge");
    assert.notEqual(s.entityType, "membership", "I-1 entity");
  }
  if (s.memory) assert.ok(s.deposit, "I-2");
  if (s.memory?.entity) assert.equal(s.memory.entity.entityType, "membership", "I-3");
  if (lastLoaded && lastLoaded.entityType === s.entityType) {
    for (const id of s.selectedIds) assert.ok(lastLoaded.ids.includes(id), `I-4 ${id}`);
  }
}

const base = (over: Partial<FeeFormState> = {}): FeeFormState => ({ ...INITIAL_FEE_FORM, ...over });

const membershipForm = () =>
  run(INITIAL_FEE_FORM, [
    { type: "setCalcType", value: "fixed" },
    { type: "setApplicationType", value: "inclusive" },
    { type: "setChargeType", value: "tax" },
    { type: "setAmountText", value: "25" },
    { type: "setEntityType", value: "membership" },
    { type: "itemsLoaded", entityType: "membership", ids: [3, 4, 5] },
    { type: "toggleItem", id: 3 },
    { type: "toggleItem", id: 4 },
  ]);

const depositDetail = (over: Partial<LoadedFeeDetail> = {}): LoadedFeeDetail => ({
  calculationType: "percentage",
  feeAmount: 3.5,
  applicationType: "additive",
  chargeType: "fee",
  entityType: "package",
  entityIds: [1, 2],
  appliesToAll: false,
  depositFlag: "deposit",
  ...over,
});

describe("depositFeeForm — Web's Yes/No transitions (S2, FR-004–FR-006a)", () => {
  it("FF1: a new form starts at T13 values with No and no memory", () => {
    assert.deepEqual(INITIAL_FEE_FORM, {
      calcType: "fixed",
      amountText: "0",
      applicationType: "additive",
      chargeType: "fee",
      entityType: "package",
      selectedIds: [],
      appliesToAll: false,
      deposit: false,
      memory: null,
      pendingIds: null,
    });
  });

  it("FF2: Yes locks calc/application/charge, keeps the amount and a package selection", () => {
    const s = run(base(), [
      { type: "setCalcType", value: "fixed" },
      { type: "setApplicationType", value: "inclusive" },
      { type: "setChargeType", value: "tax" },
      { type: "setAmountText", value: "25" },
      { type: "itemsLoaded", entityType: "package", ids: [1, 2] },
      { type: "toggleItem", id: 1 },
      { type: "setDeposit", value: true },
    ]);
    assert.equal(s.deposit, true);
    assert.equal(s.calcType, "percentage");
    assert.equal(s.applicationType, "additive");
    assert.equal(s.chargeType, "fee");
    assert.equal(s.amountText, "25");
    assert.equal(s.entityType, "package");
    assert.deepEqual(s.selectedIds, [1]);
    assert.deepEqual(s.memory, {
      calcType: "fixed",
      amountText: "25",
      applicationType: "inclusive",
      chargeType: "tax",
      entity: null,
    });
  });

  it("FF3: No restores the remembered scalars and clears the memory", () => {
    const yes = run(base(), [
      { type: "setCalcType", value: "fixed" },
      { type: "setApplicationType", value: "inclusive" },
      { type: "setChargeType", value: "tax" },
      { type: "setAmountText", value: "25" },
      { type: "setDeposit", value: true },
    ]);
    const s = run(yes, [{ type: "setDeposit", value: false }]);
    assert.equal(s.deposit, false);
    assert.equal(s.calcType, "fixed");
    assert.equal(s.applicationType, "inclusive");
    assert.equal(s.chargeType, "tax");
    assert.equal(s.amountText, "25");
    assert.equal(s.memory, null);
  });

  it("FF4: Yes on a membership fee moves it to Package with no items and remembers the entity", () => {
    const s = run(membershipForm(), [{ type: "setDeposit", value: true }]);
    assert.equal(s.entityType, "package");
    assert.deepEqual(s.selectedIds, []);
    assert.equal(s.appliesToAll, false);
    assert.equal(s.pendingIds, null);
    assert.deepEqual(s.memory?.entity, { entityType: "membership", selectedIds: [3, 4], appliesToAll: false });
  });

  it("FF5: No restores membership; the plans come back through the next item load", () => {
    const yes = run(membershipForm(), [{ type: "setDeposit", value: true }]);
    const no = run(yes, [{ type: "setDeposit", value: false }]);
    assert.equal(no.entityType, "membership");
    assert.equal(no.appliesToAll, false);
    assert.deepEqual(no.selectedIds, []);
    assert.deepEqual(no.pendingIds, [3, 4]);
    assert.equal(no.calcType, "fixed");
    assert.equal(no.amountText, "25");
    const loaded = run(no, [{ type: "itemsLoaded", entityType: "membership", ids: [3, 4, 5] }]);
    assert.deepEqual(loaded.selectedIds, [3, 4]);
    assert.equal(loaded.pendingIds, null);
  });

  it("FF6: restored plans missing from the reloaded list are dropped (FR-006a)", () => {
    const no = run(membershipForm(), [
      { type: "setDeposit", value: true },
      { type: "setDeposit", value: false },
      { type: "itemsLoaded", entityType: "membership", ids: [4, 9] },
    ]);
    assert.deepEqual(no.selectedIds, [4]);
  });

  it("FF7: touching an item while Yes forgets the entity but still restores the scalars", () => {
    const s = run(membershipForm(), [
      { type: "setDeposit", value: true },
      { type: "itemsLoaded", entityType: "package", ids: [1, 2] },
      { type: "toggleItem", id: 1 },
      { type: "setDeposit", value: false },
    ]);
    assert.equal(s.entityType, "package");
    assert.deepEqual(s.selectedIds, [1]);
    assert.equal(s.pendingIds, null);
    assert.equal(s.calcType, "fixed");
    assert.equal(s.chargeType, "tax");
    assert.equal(s.amountText, "25");
  });

  it("FF8: Select/Clear All, apply-to-all and an entity type change each forget the entity", () => {
    const forgetters: FeeFormAction[] = [
      { type: "setAllItems", ids: [1, 2] },
      { type: "setAppliesToAll", value: true },
      { type: "setEntityType", value: "event" },
    ];
    for (const action of forgetters) {
      const yes = run(membershipForm(), [
        { type: "setDeposit", value: true },
        { type: "itemsLoaded", entityType: "package", ids: [1, 2] },
        action,
      ]);
      assert.equal(yes.memory?.entity, null, action.type);
      assert.equal(yes.memory?.calcType, "fixed", action.type);
      const no = run(yes, [{ type: "setDeposit", value: false }]);
      assert.notEqual(no.entityType, "membership", action.type);
      assert.equal(no.calcType, "fixed", action.type);
      assert.equal(no.chargeType, "tax", action.type);
    }
  });

  it("FF9: a membership fee applied to all comes back applied to all", () => {
    const s = run(INITIAL_FEE_FORM, [
      { type: "setEntityType", value: "membership" },
      { type: "setAppliesToAll", value: true },
      { type: "setDeposit", value: true },
      { type: "setDeposit", value: false },
    ]);
    assert.equal(s.entityType, "membership");
    assert.equal(s.appliesToAll, true);
    assert.deepEqual(s.pendingIds, []);
    const loaded = run(s, [{ type: "itemsLoaded", entityType: "membership", ids: [3] }]);
    assert.deepEqual(loaded.selectedIds, []);
  });

  it("FF10: an edit opened as a deposit fee flips only the flag on No", () => {
    const s = run(INITIAL_FEE_FORM, [
      { type: "loaded", detail: depositDetail() },
      { type: "setDeposit", value: false },
    ]);
    assert.equal(s.deposit, false);
    assert.equal(s.calcType, "percentage");
    assert.equal(s.applicationType, "additive");
    assert.equal(s.chargeType, "fee");
    assert.equal(s.amountText, "3.5");
  });

  it("FF11: a second Yes remembers the current values and No restores them", () => {
    const s = run(INITIAL_FEE_FORM, [
      { type: "loaded", detail: depositDetail() },
      { type: "setDeposit", value: false },
      { type: "setCalcType", value: "fixed" },
      { type: "setAmountText", value: "7" },
      { type: "setDeposit", value: true },
      { type: "setDeposit", value: false },
    ]);
    assert.equal(s.calcType, "fixed");
    assert.equal(s.amountText, "7");
  });

  it("FF12: while Yes, calc, application, charge type and Membership are locked", () => {
    const yes = run(base(), [{ type: "setDeposit", value: true }]);
    const s = run(yes, [
      { type: "setCalcType", value: "fixed" },
      { type: "setApplicationType", value: "inclusive" },
      { type: "setChargeType", value: "tax" },
      { type: "setEntityType", value: "membership" },
    ]);
    assert.deepEqual(s, yes);
  });

  it("FF13: choosing the value already shown changes nothing", () => {
    const yes = run(base(), [{ type: "setAmountText", value: "4" }, { type: "setDeposit", value: true }]);
    assert.deepEqual(run(yes, [{ type: "setDeposit", value: true }]), yes);
    const no = run(base(), [{ type: "setAmountText", value: "4" }]);
    assert.deepEqual(run(no, [{ type: "setDeposit", value: false }]), no);
  });

  it("FF14: No puts back the amount from before Yes (Web)", () => {
    const s = run(base(), [
      { type: "setAmountText", value: "2" },
      { type: "setDeposit", value: true },
      { type: "setAmountText", value: "4" },
      { type: "setDeposit", value: false },
    ]);
    assert.equal(s.amountText, "2");
  });

  it("FF15: an item list for a stale entity type is ignored", () => {
    const s = run(base({ entityType: "event", pendingIds: [1] }), [
      { type: "itemsLoaded", entityType: "package", ids: [1, 2] },
    ]);
    assert.equal(s.entityType, "event");
    assert.deepEqual(s.selectedIds, []);
    assert.deepEqual(s.pendingIds, [1]);
  });

  it("FF16: an edit prefill keeps only the ids still in the list", () => {
    const s = run(INITIAL_FEE_FORM, [
      { type: "loaded", detail: depositDetail({ depositFlag: "order", entityIds: [1, 2] }) },
      { type: "itemsLoaded", entityType: "package", ids: [2, 3] },
    ]);
    assert.deepEqual(s.selectedIds, [2]);
    assert.equal(s.deposit, false);
  });

  it("FF17: invariants hold after every step of a long mixed sequence", () => {
    run(INITIAL_FEE_FORM, [
      { type: "setEntityType", value: "membership" },
      { type: "itemsLoaded", entityType: "membership", ids: [3, 4] },
      { type: "toggleItem", id: 3 },
      { type: "setDeposit", value: true },
      { type: "itemsLoaded", entityType: "package", ids: [1] },
      { type: "setDeposit", value: false },
      { type: "itemsLoaded", entityType: "membership", ids: [3, 4] },
      { type: "setDeposit", value: true },
      { type: "setEntityType", value: "attraction" },
      { type: "itemsLoaded", entityType: "attraction", ids: [7, 8] },
      { type: "setAllItems", ids: [7, 8] },
      { type: "setDeposit", value: false },
      { type: "loaded", detail: depositDetail({ entityType: "event", entityIds: [5] }) },
      { type: "itemsLoaded", entityType: "event", ids: [5, 6] },
      { type: "setDeposit", value: false },
      { type: "setEntityType", value: "membership" },
    ]);
  });

  it("reset discards everything, including the memory (a session ended, D2)", () => {
    const yes = run(membershipForm(), [{ type: "setDeposit", value: true }]);
    assert.deepEqual(feeFormReducer(yes, { type: "reset" }), INITIAL_FEE_FORM);
  });

  it("loading a non-deposit record leaves the flag off and stages its items", () => {
    const s = feeFormReducer(
      INITIAL_FEE_FORM,
      {
        type: "loaded",
        detail: depositDetail({
          calculationType: "fixed",
          feeAmount: 12,
          applicationType: "inclusive",
          chargeType: "tax",
          entityType: "membership",
          entityIds: [9],
          appliesToAll: true,
          depositFlag: "not_reported",
        }),
      },
    );
    assert.equal(s.deposit, false);
    assert.equal(s.amountText, "12");
    assert.equal(s.entityType, "membership");
    assert.deepEqual(s.pendingIds, [9]);
    assert.deepEqual(s.selectedIds, []);
    assert.equal(s.appliesToAll, true);
    assert.equal(s.memory, null);
  });
});

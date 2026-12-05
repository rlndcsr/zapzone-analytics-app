// The Fee Supports form's fee settings and Apply To state, as a reducer, so Web Admin's
// "Add on deposit?" transitions (zappoint 1857a4d FeeSupports.tsx `setAddOnDeposit`,
// `keepChosenItems`, the locks) are exact and testable. Spec 007, data-model §4.
//
// One Mobile mechanism differs from Web: the item list loads asynchronously per entity type and
// location, so remembered items are restored through `pendingIds`, filtered by the next list that
// arrives for that entity type (the same path an edit prefill uses).

import type { FeeChargeType } from "./feeChargeType";
import type { DepositFlag } from "./depositFee";

export type FeeCalcType = "fixed" | "percentage";
export type FeeApplication = "additive" | "inclusive";
export type FeeEntityType = "package" | "attraction" | "event" | "membership";

export type FeeFormMemory = {
  calcType: FeeCalcType;
  amountText: string;
  applicationType: FeeApplication;
  chargeType: FeeChargeType;
  /** Only remembered for a membership fee — the one entity type Yes moves away from. */
  entity: null | { entityType: "membership"; selectedIds: number[]; appliesToAll: boolean };
};

export type FeeFormState = {
  calcType: FeeCalcType;
  amountText: string;
  applicationType: FeeApplication;
  chargeType: FeeChargeType;
  entityType: FeeEntityType;
  selectedIds: number[];
  appliesToAll: boolean;
  deposit: boolean;
  /** What Yes replaced, so No can put it back (Web `beforeDepositRef`). */
  memory: FeeFormMemory | null;
  /** Ids to re-select when the next item list for `entityType` arrives. */
  pendingIds: number[] | null;
};

/** What an edit loads into the form (a subset of `FeeSupportDetail`). */
export type LoadedFeeDetail = {
  calculationType: FeeCalcType;
  feeAmount: number;
  applicationType: FeeApplication;
  chargeType: FeeChargeType;
  entityType: FeeEntityType;
  entityIds: number[];
  appliesToAll: boolean;
  depositFlag: DepositFlag;
};

export type FeeFormAction =
  | { type: "reset" }
  | { type: "loaded"; detail: LoadedFeeDetail }
  | { type: "setDeposit"; value: boolean }
  | { type: "setCalcType"; value: FeeCalcType }
  | { type: "setApplicationType"; value: FeeApplication }
  | { type: "setChargeType"; value: FeeChargeType }
  | { type: "setEntityType"; value: FeeEntityType }
  | { type: "toggleItem"; id: number }
  | { type: "setAllItems"; ids: number[] }
  | { type: "setAppliesToAll"; value: boolean }
  | { type: "setAmountText"; value: string }
  | { type: "itemsLoaded"; entityType: FeeEntityType; ids: number[] };

/** A new fee (T13): Mobile's existing defaults, with "Add on deposit?" at No. */
export const INITIAL_FEE_FORM: FeeFormState = {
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
};

/** Touching the items while Yes keeps what was chosen now (Web `keepChosenItems`). */
const forgetEntity = (s: FeeFormState): FeeFormMemory | null =>
  s.memory ? { ...s.memory, entity: null } : null;

export function feeFormReducer(s: FeeFormState, a: FeeFormAction): FeeFormState {
  switch (a.type) {
    case "reset":
      // The session that owned the form ended: nothing it held survives (spec 007, D2).
      return INITIAL_FEE_FORM;

    case "loaded": {
      // T14 — Web `openEditModal`: the record's values, no memory.
      const d = a.detail;
      return {
        calcType: d.calculationType,
        amountText: String(d.feeAmount),
        applicationType: d.applicationType,
        chargeType: d.chargeType,
        entityType: d.entityType,
        selectedIds: [],
        appliesToAll: d.appliesToAll,
        deposit: d.depositFlag === "deposit",
        memory: null,
        pendingIds: [...d.entityIds],
      };
    }

    case "setDeposit": {
      if (a.value === s.deposit) return s; // T1
      if (a.value) {
        // T2 / T3
        const fromMembership = s.entityType === "membership";
        return {
          ...s,
          deposit: true,
          calcType: "percentage",
          applicationType: "additive",
          chargeType: "fee",
          ...(fromMembership
            ? { entityType: "package" as const, selectedIds: [], appliesToAll: false, pendingIds: null }
            : {}),
          memory: {
            calcType: s.calcType,
            amountText: s.amountText,
            applicationType: s.applicationType,
            chargeType: s.chargeType,
            entity: fromMembership
              ? { entityType: "membership", selectedIds: [...s.selectedIds], appliesToAll: s.appliesToAll }
              : null,
          },
        };
      }
      const m = s.memory;
      if (!m) return { ...s, deposit: false }; // T4
      const restored: FeeFormState = {
        ...s,
        deposit: false,
        calcType: m.calcType,
        amountText: m.amountText,
        applicationType: m.applicationType,
        chargeType: m.chargeType,
        memory: null,
      };
      if (!m.entity) return restored; // T5
      // T6 — the items come back through the next membership list (itemsLoaded).
      return {
        ...restored,
        entityType: "membership",
        appliesToAll: m.entity.appliesToAll,
        selectedIds: [],
        pendingIds: [...m.entity.selectedIds],
      };
    }

    // T9 — locked while Yes.
    case "setCalcType":
      return s.deposit || a.value === s.calcType ? s : { ...s, calcType: a.value };
    case "setApplicationType":
      return s.deposit || a.value === s.applicationType ? s : { ...s, applicationType: a.value };
    case "setChargeType":
      return s.deposit || a.value === s.chargeType ? s : { ...s, chargeType: a.value };

    case "setEntityType": {
      if (a.value === s.entityType) return s;
      if (s.deposit && a.value === "membership") return s; // T10
      // T7 / T8
      return { ...s, entityType: a.value, selectedIds: [], pendingIds: null, memory: forgetEntity(s) };
    }

    case "toggleItem": {
      const selectedIds = s.selectedIds.includes(a.id)
        ? s.selectedIds.filter((x) => x !== a.id)
        : [...s.selectedIds, a.id];
      return { ...s, selectedIds, memory: forgetEntity(s) };
    }

    case "setAllItems":
      return { ...s, selectedIds: [...a.ids], memory: forgetEntity(s) };

    case "setAppliesToAll":
      return { ...s, appliesToAll: a.value, memory: forgetEntity(s) };

    case "setAmountText":
      return a.value === s.amountText ? s : { ...s, amountText: a.value }; // T11

    case "itemsLoaded": {
      // T12 — a list for another entity type is stale.
      if (a.entityType !== s.entityType) return s;
      const available = new Set(a.ids);
      const selectedIds = s.pendingIds ? s.pendingIds.filter((id) => available.has(id)) : [];
      return { ...s, selectedIds, pendingIds: null };
    }
  }
}

/**
 * Enforceable plan benefits — the rules behind the web admin's
 * PlanBenefitsManager (bng-fe src/components/membership/PlanBenefitsManager.tsx),
 * kept free of React and native imports so they can be unit-tested. The
 * matrices mirror the backend MembershipPlanBenefitController SCOPE_MATRIX and
 * VALUE_MODE_MATRIX, so the form can only build combinations the API accepts.
 */

export type BenefitType =
  | "package_discount"
  | "attraction_discount"
  | "event_discount"
  | "addon_discount"
  | "free_entry_pass"
  | "guest_pass"
  | "priority_booking"
  | "member_only_access"
  | "birthday_reward";

export type BenefitScopeType =
  | "any"
  | "package"
  | "attraction"
  | "event"
  | "addon"
  | "category"
  | "location";

/** A scope that names specific items, picked from a checklist. */
export type ScopeTargetType = "package" | "attraction" | "event" | "addon" | "location";

export type BenefitValueMode = "percent" | "fixed" | "free" | "count" | "flag";

export type BenefitPeriod = "per_day" | "per_visit" | "per_term" | "once" | "lifetime";

/** A benefit as GET /api/membership-plans/{id}/benefits returns it. */
export type PlanBenefit = {
  id: number;
  benefit_type: BenefitType;
  label: string | null;
  scope_type: BenefitScopeType;
  scope_id: number | null;
  scope_ids: number[] | null;
  scope_category: string | null;
  value_mode: BenefitValueMode;
  value: number | string;
  period: string | null;
  max_redemptions: number | null;
  priority: number;
  is_stackable: boolean;
  is_active: boolean;
  requires_manual_redemption: boolean;
  /** Names the backend resolved for the targets (MembershipPlanBenefitController::resolveTargets). */
  scope_targets?: { id: number; name: string }[];
};

/** The add / edit form, in the shape the API takes. */
export type BenefitForm = {
  benefit_type: BenefitType;
  label: string;
  scope_type: BenefitScopeType;
  scope_id: number | null;
  scope_ids: number[] | null;
  scope_category: string | null;
  value_mode: BenefitValueMode;
  value: number;
  period: BenefitPeriod;
  max_redemptions: number | null;
  priority: number;
  is_stackable: boolean;
  is_active: boolean;
  requires_manual_redemption: boolean;
};

export type ScopeOption = { id: number; name: string; locationName?: string | null };

export const BENEFIT_TYPES: { value: BenefitType; label: string }[] = [
  { value: "package_discount", label: "Package discount" },
  { value: "attraction_discount", label: "Attraction discount" },
  { value: "event_discount", label: "Event discount" },
  { value: "addon_discount", label: "Add-on discount" },
  { value: "free_entry_pass", label: "Free entry pass" },
  { value: "guest_pass", label: "Guest pass" },
  { value: "priority_booking", label: "Priority booking" },
  { value: "member_only_access", label: "Member-only access" },
  { value: "birthday_reward", label: "Birthday reward" },
];

export const SCOPE_TYPES: { value: BenefitScopeType; label: string }[] = [
  { value: "any", label: "Any (all items)" },
  { value: "package", label: "Specific package" },
  { value: "attraction", label: "Specific attraction" },
  { value: "event", label: "Specific event" },
  { value: "addon", label: "Specific add-on" },
  { value: "category", label: "Category" },
  { value: "location", label: "Location" },
];

const SCOPE_MATRIX: Record<BenefitType, BenefitScopeType[]> = {
  package_discount: ["any", "package", "category"],
  attraction_discount: ["any", "attraction", "category"],
  event_discount: ["any", "event", "category"],
  addon_discount: ["any", "addon"],
  free_entry_pass: ["any", "attraction"],
  guest_pass: ["any", "attraction"],
  priority_booking: ["any"],
  member_only_access: ["any", "location"],
  birthday_reward: ["any"],
};

/** The "any" scope's label for each benefit type. */
export const ANY_LABEL: Partial<Record<BenefitType, string>> = {
  package_discount: "All packages",
  attraction_discount: "All attractions",
  event_discount: "All events",
  addon_discount: "All add-ons",
  free_entry_pass: "All attractions",
  guest_pass: "All attractions",
  member_only_access: "All locations",
};

export const allowedScopesFor = (bt: BenefitType): BenefitScopeType[] =>
  SCOPE_MATRIX[bt] ?? ["any"];

/** The "Applies to" options for a benefit type, labelled as the web labels them. */
export const scopeOptionsFor = (bt: BenefitType): { value: BenefitScopeType; label: string }[] =>
  SCOPE_TYPES.filter((s) => allowedScopesFor(bt).includes(s.value)).map((s) => ({
    value: s.value,
    label: s.value === "any" ? (ANY_LABEL[bt] ?? s.label) : s.label,
  }));

export const VALUE_MODES: { value: BenefitValueMode; label: string }[] = [
  { value: "percent", label: "Percent off (%)" },
  { value: "fixed", label: "Fixed amount off ($)" },
  { value: "free", label: "Free (100% off)" },
  { value: "count", label: "Number of passes" },
  { value: "flag", label: "Access only (no value)" },
];

const VALUE_MODE_MATRIX: Record<BenefitType, BenefitValueMode[]> = {
  package_discount: ["percent", "fixed", "free"],
  attraction_discount: ["percent", "fixed", "free"],
  event_discount: ["percent", "fixed", "free"],
  addon_discount: ["percent", "fixed", "free"],
  free_entry_pass: ["count"],
  guest_pass: ["count"],
  priority_booking: ["flag"],
  member_only_access: ["flag"],
  birthday_reward: ["free", "percent", "fixed", "count"],
};

export const allowedValueModesFor = (bt: BenefitType): BenefitValueMode[] =>
  VALUE_MODE_MATRIX[bt] ?? ["percent"];

/** The "Value mode" options for a benefit type, in the web's order. */
export const valueModeOptionsFor = (bt: BenefitType) =>
  VALUE_MODES.filter((m) => allowedValueModesFor(bt).includes(m.value));

export const PERIODS: { value: BenefitPeriod; label: string }[] = [
  { value: "per_day", label: "Per day (resets daily)" },
  { value: "per_visit", label: "Per visit" },
  { value: "per_term", label: "Per billing term (resets each renewal)" },
  { value: "once", label: "Once (never resets)" },
  { value: "lifetime", label: "Lifetime (never resets)" },
];

/** Older records may hold a legacy period; anything unknown reads as per term. */
export const normalizePeriod = (p?: string | null): BenefitPeriod =>
  p === "per_day" || p === "per_term" || p === "per_visit" || p === "lifetime" || p === "once"
    ? p
    : "per_term";

export const defaultValueFor = (mode: BenefitValueMode): number => {
  switch (mode) {
    case "percent":
      return 10;
    case "fixed":
      return 5;
    case "count":
      return 1;
    default:
      return 0; // free / flag carry no numeric value
  }
};

/** Passes are capped by their own count, and access flags have no value — neither takes a separate cap. */
const capsItself = (mode: BenefitValueMode) => mode === "count" || mode === "flag";

/** Modes that take a number in the form. */
export const valueModeHasValue = (mode: BenefitValueMode) =>
  mode === "percent" || mode === "fixed" || mode === "count";

/** The value field's label. */
export const valueLabelFor = (mode: BenefitValueMode) =>
  mode === "percent" ? "Percent off" : mode === "fixed" ? "Amount off ($)" : "Number of passes";

/** Discounts can carry a redemption cap; passes and flags can't. */
export const showsMaxRedemptions = (mode: BenefitValueMode) =>
  mode === "percent" || mode === "fixed" || mode === "free";

/** The reset window only matters for passes, or once a discount has a cap. */
export const showsPeriod = (form: Pick<BenefitForm, "value_mode" | "max_redemptions">) =>
  form.value_mode === "count" || (form.max_redemptions != null && form.max_redemptions > 0);

export const isTargetScope = (st: BenefitScopeType): st is ScopeTargetType =>
  st === "package" || st === "attraction" || st === "event" || st === "addon" || st === "location";

export const EMPTY_BENEFIT_FORM: BenefitForm = {
  benefit_type: "package_discount",
  label: "",
  scope_type: "any",
  scope_id: null,
  scope_ids: null,
  scope_category: null,
  value_mode: "percent",
  value: 10,
  period: "per_term",
  max_redemptions: null,
  priority: 0,
  is_stackable: false,
  is_active: true,
  requires_manual_redemption: false,
};

/** Pre-fill the form from a saved benefit. */
export function formFromBenefit(b: PlanBenefit): BenefitForm {
  return {
    benefit_type: b.benefit_type,
    label: b.label ?? "",
    scope_type: b.scope_type,
    scope_id: b.scope_id ?? null,
    scope_ids:
      b.scope_ids && b.scope_ids.length > 0
        ? b.scope_ids
        : b.scope_id != null
          ? [b.scope_id]
          : null,
    scope_category: b.scope_category ?? null,
    value_mode: b.value_mode,
    value: Number(b.value),
    period: normalizePeriod(b.period),
    max_redemptions: b.max_redemptions ?? null,
    priority: b.priority,
    is_stackable: b.is_stackable,
    is_active: b.is_active,
    requires_manual_redemption: b.requires_manual_redemption ?? false,
  };
}

/** A new benefit type: keep the value mode and scope when still valid, else reset them. */
export function withBenefitType(prev: BenefitForm, bt: BenefitType): BenefitForm {
  const allowedScopes = allowedScopesFor(bt);
  const allowedModes = allowedValueModesFor(bt);
  const keepScope = allowedScopes.includes(prev.scope_type) ? prev.scope_type : "any";
  const scopeChanged = keepScope !== prev.scope_type;
  const keepMode = allowedModes.includes(prev.value_mode) ? prev.value_mode : allowedModes[0];
  const modeChanged = keepMode !== prev.value_mode;
  return {
    ...prev,
    benefit_type: bt,
    value_mode: keepMode,
    value: modeChanged ? defaultValueFor(keepMode) : prev.value,
    max_redemptions: capsItself(keepMode) ? null : prev.max_redemptions,
    scope_type: keepScope,
    scope_id: scopeChanged ? null : prev.scope_id,
    scope_ids: scopeChanged ? null : prev.scope_ids,
    scope_category: scopeChanged ? null : prev.scope_category,
  };
}

/** A new value mode: its default value, and no separate cap for passes and flags. */
export function withValueMode(prev: BenefitForm, mode: BenefitValueMode): BenefitForm {
  return {
    ...prev,
    value_mode: mode,
    value: defaultValueFor(mode),
    max_redemptions: capsItself(mode) ? null : prev.max_redemptions,
  };
}

/** A new "Applies to" scope clears whatever the old one had picked. */
export function withScopeType(prev: BenefitForm, st: BenefitScopeType): BenefitForm {
  return { ...prev, scope_type: st, scope_id: null, scope_ids: null, scope_category: null };
}

/** Tick or untick one target; none ticked means every item of the scope. */
export function withTargetToggled(prev: BenefitForm, id: number): BenefitForm {
  const current = prev.scope_ids ?? [];
  const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
  return { ...prev, scope_ids: next.length > 0 ? next : null, scope_id: null };
}

/** The typed value, clamped as the web's number input clamps it. */
export function clampValue(mode: BenefitValueMode, raw: number): number {
  const n = Number.isFinite(raw) ? Math.max(0, raw) : 0;
  if (mode === "count") return Math.max(1, Math.floor(n));
  if (mode === "percent") return Math.min(100, n);
  return n;
}

/** A whole number at or above `min`, or null when the field is blank. */
export function intOrNull(raw: string, min: number): number | null {
  if (raw.trim() === "") return null;
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) ? Math.max(min, n) : null;
}

/** The web's checks before a save; null when the form can be sent. */
export function benefitFormError(form: BenefitForm): string | null {
  const v = Number(form.value ?? 0);
  if (valueModeHasValue(form.value_mode) && (!Number.isFinite(v) || v < 0)) {
    return "Value must be 0 or more";
  }
  if (form.value_mode === "percent" && v > 100) return "Percent off cannot exceed 100";
  if (form.value_mode === "count" && (v < 1 || !Number.isInteger(v))) {
    return "Number of passes must be a whole number of at least 1";
  }
  if (form.max_redemptions != null && form.max_redemptions < 1) {
    return "Max redemptions must be at least 1";
  }
  if ((form.priority ?? 0) < 0) return "Priority must be 0 or more";
  return null;
}

/** The request body for POST / PUT — the whole form, as the web sends it. */
export function benefitRequestBody(form: BenefitForm): Record<string, unknown> {
  return { ...form, label: form.label.trim() || null };
}

/** "Package discount" from "package_discount" (the web's capitalized type). */
export const benefitTypeTitle = (bt: string): string => {
  const words = bt.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The value pill: "10% off", "$5.00 off", "2 passes / per term", … */
export function describeBenefit(b: Pick<PlanBenefit, "value_mode" | "value" | "period">): string {
  const v = Number(b.value);
  switch (b.value_mode) {
    case "percent":
      return `${v}% off`;
    case "fixed":
      return `$${v.toFixed(2)} off`;
    case "free":
      return "Free (100% off)";
    case "count":
      return `${v} pass${v === 1 ? "" : "es"} / ${normalizePeriod(b.period).replace("_", " ")}`;
    case "flag":
      return "Access grant";
    default:
      return "";
  }
}

/** "scope: …" on a benefit row — the web's scopeTargetLabel. */
export function scopeTargetLabel(
  b: PlanBenefit,
  options: Partial<Record<ScopeTargetType, ScopeOption[]>>,
): string {
  if (b.scope_type === "category") return b.scope_category ? `category: ${b.scope_category}` : "category";
  if (b.scope_type === "any") return ANY_LABEL[b.benefit_type] ?? "all items";
  const ids =
    b.scope_ids && b.scope_ids.length > 0 ? b.scope_ids : b.scope_id != null ? [b.scope_id] : [];
  if (ids.length === 0) return `all ${b.scope_type}s`;
  const opts = isTargetScope(b.scope_type) ? options[b.scope_type] : undefined;
  const names = ids.map(
    (id) =>
      opts?.find((o) => o.id === id)?.name ??
      b.scope_targets?.find((t) => t.id === id)?.name ??
      `#${id}`,
  );
  const shown = names.slice(0, 2).join(", ");
  const extra = names.length > 2 ? ` +${names.length - 2}` : "";
  return `${b.scope_type}: ${shown}${extra}`;
}

/** Under the target checklist: "Applies to all packages" / "2 packages selected". */
export function targetSelectionSummary(form: Pick<BenefitForm, "scope_type" | "scope_ids">): string {
  const n = form.scope_ids?.length ?? 0;
  return n === 0
    ? `Applies to all ${form.scope_type}s`
    : `${n} ${form.scope_type}${n === 1 ? "" : "s"} selected`;
}

import { apiRequest } from "../lib/api";
import {
  benefitRequestBody,
  type BenefitForm,
  type BenefitScopeType,
  type BenefitType,
  type BenefitValueMode,
  type PlanBenefit,
} from "../lib/memberships/planBenefits";
import { fetchAllPages, uniqueById } from "../lib/fetchAllPages";

/** Billing cadence, mirrored from the backend `billing_cycle`. */
export type BillingCycle =
  | "monthly"
  | "quarterly"
  | "annual"
  | "one_time"
  | "custom";

/** Where a plan may be used, from the backend `location_access_mode`. */
export type LocationAccessMode = "single" | "multi" | "all";

/** How a plan's usage is metered, from the backend `usage_type`. */
export type UsageType = "limited" | "unlimited" | "limited_visits" | "punch_card";

/** Flattened plan row backing the Membership Plans list. */
export type MembershipPlanRow = {
  id: number;
  name: string;
  description: string;
  price: number;
  billingCycle: BillingCycle;
  /** "Monthly" / "One Time" — humanized billing cadence for the INTERVAL column. */
  intervalLabel: string;
  /** "Unlimited" / "10 visits" — humanized allowance for the USAGE column. */
  usageLabel: string;
  usageType: UsageType;
  /** "Single" / "Multi" / "All" for the ACCESS column. */
  accessLabel: string;
  locationAccessMode: LocationAccessMode;
  isActive: boolean;
  /** How many memberships reference this plan (backend withCount). */
  membersCount: number;
  /** Location ids approved for a multi-location plan (edit pre-fill). */
  approvedLocationIds: number[];
  /** Authorize.Net account bound to the plan; null = per home-location default. */
  billingAccountId: number | null;
  /** Fields the edit form needs to round-trip without losing data. */
  raw: RawPlan;
};

/** Raw plan as returned by GET /api/membership-plans (snake_case). */
type RawPlan = {
  id: number;
  name?: string | null;
  description?: string | null;
  price?: number | string | null;
  billing_cycle?: BillingCycle | null;
  billing_interval?: BillingCycle | null;
  custom_billing_days?: number | null;
  trial_days?: number | null;
  term_length_months?: number | null;
  season_start_date?: string | null;
  season_end_date?: string | null;
  usage_type?: UsageType | null;
  visits_per_term?: number | null;
  uses_per_term?: number | null;
  punch_card_total?: number | null;
  unlimited_visits_per_term?: boolean | null;
  unlimited_visits?: boolean | null;
  location_access_mode?: LocationAccessMode | null;
  location_id?: number | null;
  billing_account_id?: number | null;
  cancellation_mode?: "immediate" | "end_of_term" | "staff_only" | null;
  grace_period_days?: number | null;
  failed_payment_retry_days?: number | null;
  requires_photo?: boolean | null;
  is_family_or_group?: boolean | null;
  is_active?: boolean | null;
  memberships_count?: number | null;
  approved_locations?: { id: number; name?: string | null }[] | null;
  [key: string]: unknown;
};

const REQUEST_TIMEOUT_MS = 15000;

const INTERVAL_LABELS: Record<BillingCycle, string> = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  annual: "Annual",
  one_time: "One Time",
  custom: "Custom",
};

const ACCESS_LABELS: Record<LocationAccessMode, string> = {
  single: "Single",
  multi: "Multi",
  all: "All",
};

function intervalLabel(cycle: BillingCycle, customDays?: number | null): string {
  if (cycle === "custom" && customDays) return `${customDays} days`;
  return INTERVAL_LABELS[cycle] ?? "—";
}

/** Humanize the metered-usage into a single short label for the USAGE column. */
function usageLabel(raw: RawPlan): string {
  const type = raw.usage_type ?? "limited";
  const unlimited = !!(raw.unlimited_visits_per_term ?? raw.unlimited_visits);
  if (type === "unlimited" || unlimited) return "Unlimited";
  if (type === "punch_card") {
    return raw.punch_card_total ? `${raw.punch_card_total} punches` : "Punch card";
  }
  const visits = raw.visits_per_term ?? raw.uses_per_term ?? null;
  return visits != null ? `${visits} visits` : "Limited";
}

function mapPlan(raw: RawPlan): MembershipPlanRow {
  const cycle = (raw.billing_cycle ?? raw.billing_interval ?? "monthly") as BillingCycle;
  const accessMode = (raw.location_access_mode ?? "single") as LocationAccessMode;
  return {
    id: raw.id,
    name: raw.name?.trim() || "Untitled Plan",
    description: raw.description?.trim() || "",
    price: Number(raw.price ?? 0),
    billingCycle: cycle,
    intervalLabel: intervalLabel(cycle, raw.custom_billing_days),
    usageLabel: usageLabel(raw),
    usageType: (raw.usage_type ?? "limited") as UsageType,
    accessLabel: ACCESS_LABELS[accessMode] ?? "Single",
    locationAccessMode: accessMode,
    isActive: !!raw.is_active,
    membersCount: Number(raw.memberships_count ?? 0),
    approvedLocationIds: Array.isArray(raw.approved_locations)
      ? raw.approved_locations.map((l) => l.id)
      : [],
    billingAccountId: raw.billing_account_id ?? null,
    raw,
  };
}

function looksLikePlan(v: unknown): v is RawPlan {
  return !!v && typeof v === "object" && typeof (v as { id?: unknown }).id === "number";
}

/**
 * Pull the plan array out of the response. GET /api/membership-plans returns a
 * paginated resource (`{ success, data: { data: [...] } }`), but we tolerate a
 * bare array or `{ data: [...] }` so a serialization change can't blank the list.
 */
function extractPlans(res: unknown): RawPlan[] {
  const asArray = (v: unknown): RawPlan[] | null =>
    Array.isArray(v) && (v.length === 0 || looksLikePlan(v[0])) ? (v as RawPlan[]) : null;

  if (asArray(res)) return res as RawPlan[];

  const root = (res ?? {}) as Record<string, unknown>;
  const data = (root.data ?? {}) as Record<string, unknown>;
  const candidates: unknown[] = [data.data, root.data, root.plans];
  for (const c of candidates) {
    const arr = asArray(c);
    if (arr) return arr;
  }
  return [];
}

/** The paginator's last page, or 1 when the response is not paginated. */
function plansLastPage(res: unknown): number {
  const data = ((res ?? {}) as Record<string, unknown>).data as
    | Record<string, unknown>
    | undefined;
  return data && typeof data.last_page === "number" ? data.last_page : 1;
}

/** 100 a page in price order, every page walked (web: listAllPlans). */
const PLAN_PAGE_SIZE = 100;
const PLAN_MAX_PAGES = 20;

type FetchParams = {
  token: string;
  /** Only active plans (used by the Add Member plan picker). */
  activeOnly?: boolean;
  locationId?: number;
  search?: string;
  signal?: AbortSignal;
};

/**
 * GET /api/membership-plans — the plan list the user can access, auth-scoped by
 * the backend to their company (and location, for managers/attendants).
 */
export async function fetchMembershipPlans({
  token,
  activeOnly,
  locationId,
  search,
  signal,
}: FetchParams): Promise<MembershipPlanRow[]> {
  const params = new URLSearchParams({
    per_page: String(PLAN_PAGE_SIZE),
    sort_by: "price",
    sort_order: "asc",
  });
  if (activeOnly) params.append("active_only", "1");
  if (locationId != null) params.append("location_id", String(locationId));
  if (search) params.append("search", search);

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener("abort", onExternalAbort);

  try {
    const rows = await fetchAllPages<RawPlan>(
      async (page) => {
        const pageParams = new URLSearchParams(params);
        pageParams.set("page", String(page));
        const res = await apiRequest<unknown>(
          `/api/membership-plans?${pageParams.toString()}`,
          { token, signal: controller.signal },
        );
        return { items: extractPlans(res), lastPage: plansLastPage(res) };
      },
      { maxPages: PLAN_MAX_PAGES },
    );
    return uniqueById(rows).map(mapPlan);
  } catch (err) {
    if (timedOut) throw new Error("Request timed out. Pull to refresh to try again.");
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onExternalAbort);
  }
}

type ToggleResponse = { success?: boolean; data?: { is_active?: boolean | null } };

/**
 * PATCH /api/membership-plans/{id}/toggle-status — flips a plan's active state.
 * Returns the new active flag reported by the backend.
 */
export async function togglePlanStatus(token: string, id: number): Promise<boolean> {
  const res = await apiRequest<ToggleResponse>(
    `/api/membership-plans/${id}/toggle-status`,
    { method: "PATCH", token },
  );
  return !!res.data?.is_active;
}

/** DELETE /api/membership-plans/{id} — company admins only (backend enforced). */
export async function deletePlan(token: string, id: number): Promise<void> {
  await apiRequest(`/api/membership-plans/${id}`, { method: "DELETE", token });
}

/* Enforceable plan benefits — the form rules live in lib/memberships/planBenefits. */

const toInt = (v: unknown): number | null => {
  const n = Number(v);
  return v != null && v !== "" && Number.isFinite(n) ? Math.trunc(n) : null;
};

/** One benefit off the API, with numbers and flags normalized (Laravel may send strings). */
function normalizeBenefit(raw: Record<string, unknown>): PlanBenefit {
  const ids = Array.isArray(raw.scope_ids)
    ? (raw.scope_ids as unknown[]).map(toInt).filter((n): n is number => n != null)
    : [];
  const targets = Array.isArray(raw.scope_targets)
    ? (raw.scope_targets as Record<string, unknown>[])
        .filter((t) => t && toInt(t.id) != null)
        .map((t) => ({ id: toInt(t.id) as number, name: String(t.name ?? `#${t.id}`) }))
    : [];
  return {
    id: toInt(raw.id) as number,
    benefit_type: raw.benefit_type as BenefitType,
    label: typeof raw.label === "string" ? raw.label : null,
    scope_type: (raw.scope_type as BenefitScopeType) ?? "any",
    scope_id: toInt(raw.scope_id),
    scope_ids: ids.length > 0 ? ids : null,
    scope_category: typeof raw.scope_category === "string" ? raw.scope_category : null,
    value_mode: (raw.value_mode as BenefitValueMode) ?? "percent",
    value: (raw.value as number | string) ?? 0,
    period: typeof raw.period === "string" ? raw.period : null,
    max_redemptions: toInt(raw.max_redemptions),
    priority: toInt(raw.priority) ?? 0,
    is_stackable: !!raw.is_stackable,
    is_active: raw.is_active !== false && raw.is_active !== 0,
    requires_manual_redemption: !!raw.requires_manual_redemption,
    scope_targets: targets,
  };
}

/** GET /api/membership-plans/{id}/benefits — the plan's enforceable benefits. */
export async function fetchPlanBenefits(
  token: string,
  planId: number,
): Promise<PlanBenefit[]> {
  const res = await apiRequest<{ data?: Record<string, unknown>[] }>(
    `/api/membership-plans/${planId}/benefits`,
    { token },
  );
  const list = Array.isArray(res?.data) ? res.data : [];
  return list
    .filter((b) => !!b && toInt(b.id) != null)
    .map(normalizeBenefit);
}

/** POST /api/membership-plans/{id}/benefits — the whole form, as the web sends it. */
export async function createBenefit(
  token: string,
  planId: number,
  form: BenefitForm,
): Promise<void> {
  await apiRequest(`/api/membership-plans/${planId}/benefits`, {
    method: "POST",
    token,
    body: benefitRequestBody(form),
  });
}

/** PUT /api/membership-plans/{planId}/benefits/{benefitId}. */
export async function updateBenefit(
  token: string,
  planId: number,
  benefitId: number,
  form: BenefitForm,
): Promise<void> {
  await apiRequest(`/api/membership-plans/${planId}/benefits/${benefitId}`, {
    method: "PUT",
    token,
    body: benefitRequestBody(form),
  });
}

/** DELETE /api/membership-plans/{planId}/benefits/{benefitId}. */
export async function deleteBenefit(
  token: string,
  planId: number,
  benefitId: number,
): Promise<void> {
  await apiRequest(`/api/membership-plans/${planId}/benefits/${benefitId}`, {
    method: "DELETE",
    token,
  });
}

export type CancellationMode = "immediate" | "end_of_term" | "staff_only";

/**
 * The full set of fields the create/edit plan form collects — mirrors the web
 * plan modal. Keys are snake_case so the object is sent to the backend as-is.
 */
export type PlanFormValues = {
  name: string;
  description?: string | null;
  price: number;
  billing_cycle: BillingCycle;
  trial_days?: number | null;
  term_length_months?: number | null;
  season_start_date?: string | null;
  season_end_date?: string | null;
  usage_type: UsageType;
  visits_per_term?: number | null;
  uses_per_term?: number | null;
  punch_card_total?: number | null;
  unlimited_visits_per_term?: boolean;
  location_access_mode: LocationAccessMode;
  location_id?: number | null;
  approved_location_ids?: number[];
  billing_account_id?: number | null;
  cancellation_mode: CancellationMode;
  grace_period_days?: number | null;
  failed_payment_retry_days?: number | null;
  requires_photo?: boolean;
  is_family_or_group?: boolean;
  is_active?: boolean;
};

/** Create (POST) or update (PUT) a plan. Values are sent to the backend as-is. */
export async function savePlan(
  token: string,
  id: number | null,
  values: PlanFormValues,
): Promise<MembershipPlanRow> {
  const res = await apiRequest<{ data: RawPlan }>(
    id ? `/api/membership-plans/${id}` : "/api/membership-plans",
    { method: id ? "PUT" : "POST", token, body: values },
  );
  return mapPlan(res.data);
}

/** An Authorize.Net billing account, for the plan form's Billing Account picker. */
export type BillingAccount = {
  id: number;
  label: string;
  locationName: string | null;
};

type RawAccount = {
  id: number;
  label?: string | null;
  location?: { name?: string | null } | null;
};

/** GET /api/authorize-net/accounts/all — accounts a plan can bill through. */
export async function fetchBillingAccounts(
  token: string,
): Promise<BillingAccount[]> {
  const res = await apiRequest<{ data?: RawAccount[] }>(
    "/api/authorize-net/accounts/all",
    { token },
  );
  const list = Array.isArray(res.data) ? res.data : [];
  return list
    .filter((a): a is RawAccount => !!a && typeof a.id === "number")
    .map((a) => ({
      id: a.id,
      label: a.label?.trim() || `Account #${a.id}`,
      locationName: a.location?.name?.trim() || null,
    }));
}

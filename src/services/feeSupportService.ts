import { apiRequest } from "../lib/api";
import { parseDepositFlag, type DepositFlag } from "../lib/pricing/depositFee";
import {
  normalizeFeeChargeType,
  type FeeChargeType,
} from "../lib/pricing/feeChargeType";

/** Fee-support active-state, mirrored from the backend `is_active` flag. */
export type FeeSupportStatus = "active" | "inactive";

export type FeeCalculationType = "fixed" | "percentage";
export type FeeApplicationType = "additive" | "inclusive";
export type FeeSupportEntityType =
  | "package"
  | "attraction"
  | "event"
  | "membership";

/** Flattened fee-support row backing the Fee Supports list + KPI cards. */
export type FeeSupportRow = {
  id: number;
  feeName: string;
  feeAmount: number;
  calculationType: FeeCalculationType;
  applicationType: FeeApplicationType;
  /** Customer fee or Tax, as reports count it (only a stored "tax" is Tax). */
  chargeType: FeeChargeType;
  /** Display label — "4.87%" for percentage, "$4.87" for fixed. */
  amountLabel: string;
  entityType: FeeSupportEntityType;
  /** How many entities this fee is applied to (entity_ids length). */
  entityCount: number;
  /** Covers every item of its type — `entityCount` is meaningless when true. */
  appliesToAll: boolean;
  status: FeeSupportStatus;
  /** `add_on_deposit` in four states — a missing key is never "In order total" (spec 007). */
  depositFlag: DepositFlag;
  locationId: number | null;
  locationName: string;
  companyName: string;
  createdAt: string | null;
};

/** Raw fee support as returned by GET /api/fee-supports (snake_case). */
type RawFeeSupport = {
  id: number;
  fee_name?: string | null;
  fee_amount?: number | string | null;
  fee_calculation_type?: string | null;
  fee_application_type?: string | null;
  /** "fee" | "tax" (Backend 2bbd0fa); read through normalizeFeeChargeType. */
  charge_type?: unknown;
  /** `json` column cast to `array` by the model, so normally a real array — but
   *  see {@link parseEntityIds} for the string form we tolerate. */
  entity_ids?: number[] | string | null;
  applies_to_all?: boolean | number | null;
  entity_type?: string | null;
  is_active?: boolean | null;
  /** Backend 2cb5913 with its migration; absent on older servers. Read via parseDepositFlag. */
  add_on_deposit?: unknown;
  created_at?: string | null;
  location_id?: number | null;
  location?: { id?: number; name?: string | null } | null;
  company?: { id?: number; company_name?: string | null } | null;
};

type FeeSupportListResponse = {
  success: boolean;
  data: {
    fee_supports: RawFeeSupport[];
    pagination?: {
      current_page: number;
      last_page: number;
      per_page: number;
      total: number;
    };
  };
};

// The web page loads a single large page and filters/sorts client-side;
// fee-support counts are small, so we mirror that.
const PER_PAGE = 100;

function normalizeCalculationType(
  v: string | null | undefined,
): FeeCalculationType {
  return v === "percentage" ? "percentage" : "fixed";
}

function normalizeApplicationType(
  v: string | null | undefined,
): FeeApplicationType {
  return v === "inclusive" ? "inclusive" : "additive";
}

function normalizeEntityType(
  v: string | null | undefined,
): FeeSupportEntityType {
  if (v === "package" || v === "event" || v === "membership") return v;
  return "attraction";
}

/**
 * The ids a fee is applied to. The `entity_ids` column is `json` and the model
 * casts it to `array`, so this is normally already an array — but a row written
 * outside Eloquent can come back as the raw JSON string, and treating that as
 * "no entities" would silently show `0 items` for a fee that has plenty. Parse
 * the string form too rather than under-reporting.
 */
function parseEntityIds(raw: number[] | string | null | undefined): number[] {
  if (Array.isArray(raw)) return raw.map(Number).filter((n) => !Number.isNaN(n));
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map(Number).filter((n) => !Number.isNaN(n));
      }
    } catch {
      // Not JSON — fall through to "none".
    }
  }
  return [];
}

/**
 * Location shown for a fee. A fee with no `location_id` is company-wide, which
 * the web labels "All Locations" — so never substitute the company name for a
 * missing location, or a company-wide fee reads as location-scoped.
 */
export function feeSupportLocationLabel(row: FeeSupportRow): string {
  return row.locationName || "All Locations";
}

function amountLabel(amount: number, type: FeeCalculationType): string {
  if (type === "percentage") {
    // Drop trailing zeros where present: 4.87 -> "4.87%", 5.00 -> "5%".
    return `${Number(amount)}%`;
  }
  return `$${amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function mapFeeSupport(raw: RawFeeSupport): FeeSupportRow {
  const calculationType = normalizeCalculationType(raw.fee_calculation_type);
  const feeAmount = Number(raw.fee_amount ?? 0);
  return {
    id: raw.id,
    feeName: raw.fee_name?.trim() || "Untitled Fee",
    feeAmount,
    calculationType,
    applicationType: normalizeApplicationType(raw.fee_application_type),
    chargeType: normalizeFeeChargeType(raw.charge_type),
    amountLabel: amountLabel(feeAmount, calculationType),
    entityType: normalizeEntityType(raw.entity_type),
    entityCount: parseEntityIds(raw.entity_ids).length,
    appliesToAll: !!raw.applies_to_all,
    status: raw.is_active ? "active" : "inactive",
    depositFlag: parseDepositFlag(raw),
    locationId: raw.location?.id ?? raw.location_id ?? null,
    locationName: raw.location?.name?.trim() || "",
    companyName: raw.company?.company_name?.trim() || "",
    createdAt: raw.created_at ?? null,
  };
}

type FetchParams = {
  token: string;
  /** Restrict to one location; omit for all the user can access. */
  locationId?: number;
  signal?: AbortSignal;
};

/**
 * GET /api/fee-supports — the same endpoint (and the same params) the web Fee
 * Supports page uses. Rows come back newest-created first, the order the web
 * table shows.
 */
export async function fetchFeeSupports({
  token,
  locationId,
  signal,
}: FetchParams): Promise<FeeSupportRow[]> {
  const params = new URLSearchParams({ per_page: String(PER_PAGE) });
  if (locationId != null) params.append("location_id", String(locationId));

  const res = await apiRequest<FeeSupportListResponse>(
    `/api/fee-supports?${params.toString()}`,
    { token, signal },
  );
  const items = res?.data?.fee_supports ?? [];
  // Kept in the server's order (fee name A–Z), the order the web table loads.
  // The list screen applies the web's sort (`sortFeeSupports`): newest created
  // first by default, and ties keep this order, as they do on the web.
  return items.map(mapFeeSupport);
}

/**
 * GET /api/fee-supports?per_page=5 — a few raw records, read only for whether they carry
 * `add_on_deposit` (spec 007: create-form support and legacy-server evidence). The existing list
 * endpoint and parameter; no capability endpoint exists. Null when the request fails or the reply
 * isn't the expected shape — the caller treats that as "unknown", never as unsupported.
 */
export async function fetchDepositProbeRows(
  token: string,
  signal?: AbortSignal,
): Promise<unknown[] | null> {
  try {
    const res = await apiRequest<{ data?: { fee_supports?: unknown } }>(
      "/api/fee-supports?per_page=5",
      { token, signal },
    );
    const rows = res?.data?.fee_supports;
    return Array.isArray(rows) ? rows : null;
  } catch {
    return null;
  }
}

type ToggleResponse = {
  success?: boolean;
  data?: { is_active?: boolean | null };
};

/**
 * PATCH /api/fee-supports/{id}/toggle-status — flips a fee support's active
 * state. Returns the new active flag reported by the backend.
 */
export async function toggleFeeSupportStatus(
  token: string,
  id: number,
): Promise<boolean> {
  const res = await apiRequest<ToggleResponse>(
    `/api/fee-supports/${id}/toggle-status`,
    { method: "PATCH", token },
  );
  return !!res.data?.is_active;
}

/** DELETE /api/fee-supports/{id} — removes a fee support. */
export async function deleteFeeSupport(
  token: string,
  id: number,
): Promise<void> {
  await apiRequest<{ success?: boolean }>(`/api/fee-supports/${id}`, {
    method: "DELETE",
    token,
  });
}

/**
 * POST /api/fee-supports/bulk-delete — removes several fee supports at once (web
 * `bulkDelete`). The server refuses the whole request if any id is not the company's.
 */
export async function bulkDeleteFeeSupports(
  token: string,
  ids: number[],
): Promise<void> {
  await apiRequest<{ success?: boolean }>("/api/fee-supports/bulk-delete", {
    method: "POST",
    token,
    body: { ids },
  });
}

/** Fields for POST /api/fee-supports — mirrors the web create form. */
export type FeeSupportInput = {
  fee_name: string;
  location_id?: number | null;
  fee_calculation_type: FeeCalculationType;
  fee_amount: number;
  fee_application_type: FeeApplicationType;
  entity_type: FeeSupportEntityType;
  entity_ids: number[];
  /**
   * Cover every item of this type, present and future, instead of naming them.
   * A company-wide fee written as a list of ids silently stops covering
   * anything added afterwards — the new package simply isn't in the list — so
   * "all" has to be a rule the server can re-evaluate, not a snapshot.
   * `entity_ids` is ignored by the backend when this is set.
   */
  applies_to_all: boolean;
  is_active: boolean;
  /**
   * Customer fee or Tax. Always sent on create; on edit only when staff changed it, so the server
   * keeps its stored value otherwise — build it with `feeChargeTypePayload`.
   */
  charge_type?: FeeChargeType;
  /**
   * Added on the deposit (Backend 2cb5913). Always sent on create; on edit only when staff changed
   * a confirmed value — build it with `depositPayload`.
   */
  add_on_deposit?: boolean;
};

/** What a create/update reply reported back, for the save confirmation (spec 007, FR-011). */
export type FeeSupportSaveResult = { reported: DepositFlag };

const savedDepositFlag = (res: unknown): DepositFlag =>
  parseDepositFlag((res as { data?: unknown } | null)?.data);

/** POST /api/fee-supports — create a fee support rule. */
export async function createFeeSupport(
  token: string,
  input: FeeSupportInput,
): Promise<FeeSupportSaveResult> {
  const res = await apiRequest<{ success?: boolean; data?: unknown }>("/api/fee-supports", {
    method: "POST",
    token,
    body: input,
  });
  return { reported: savedDepositFlag(res) };
}

/** Editable detail for one fee support (prefills the edit form). */
export type FeeSupportDetail = {
  feeName: string;
  locationId: number | null;
  calculationType: FeeCalculationType;
  feeAmount: number;
  applicationType: FeeApplicationType;
  entityType: FeeSupportEntityType;
  entityIds: number[];
  /** See {@link FeeSupportInput.applies_to_all}. */
  appliesToAll: boolean;
  isActive: boolean;
  /** As shown — the edit form's starting point (see feeChargeTypePayload). */
  chargeType: FeeChargeType;
  /** `add_on_deposit` in four states; decides the edit kind (spec 007, FR-012). */
  depositFlag: DepositFlag;
};

/** GET /api/fee-supports/{id} — full record for the edit form. */
export async function fetchFeeSupport(
  token: string,
  id: number,
): Promise<FeeSupportDetail> {
  const res = await apiRequest<{ data?: unknown } | unknown>(
    `/api/fee-supports/${id}`,
    { token },
  );
  const r = ((res as { data?: unknown })?.data ?? res) as Record<string, unknown>;
  return {
    feeName: String(r.fee_name ?? "").trim(),
    locationId:
      r.location_id != null
        ? Number(r.location_id)
        : (r.location as { id?: number })?.id ?? null,
    calculationType:
      (r.fee_calculation_type as string) === "percentage"
        ? "percentage"
        : "fixed",
    feeAmount: Number(r.fee_amount ?? 0),
    applicationType:
      (r.fee_application_type as string) === "inclusive"
        ? "inclusive"
        : "additive",
    entityType: ((): FeeSupportEntityType => {
      const t = r.entity_type as string;
      if (t === "attraction" || t === "event" || t === "membership") return t;
      return "package";
    })(),
    entityIds: parseEntityIds(r.entity_ids as number[] | string | null),
    appliesToAll: !!r.applies_to_all,
    isActive: r.is_active == null ? true : !!r.is_active,
    chargeType: normalizeFeeChargeType(r.charge_type),
    depositFlag: parseDepositFlag(r),
  };
}

/** PUT /api/fee-supports/{id} — update a fee support rule. */
export async function updateFeeSupport(
  token: string,
  id: number,
  input: FeeSupportInput,
): Promise<FeeSupportSaveResult> {
  const res = await apiRequest<{ success?: boolean; data?: unknown }>(`/api/fee-supports/${id}`, {
    method: "PUT",
    token,
    body: input,
  });
  return { reported: savedDepositFlag(res) };
}

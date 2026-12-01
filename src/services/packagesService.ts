import { apiRequest } from "../lib/api";
import { duplicatePackageBody } from "../lib/packages/duplicatePackageBody";
import { importStayedOnline } from "../lib/packages/onlineAvailability";
import {
  confirmPartyInvites,
  partyInvitesCreateField,
  partyInvitesFrom,
  partyInvitesReplyCheck,
  type PartyInvitesCheck,
} from "../lib/packages/partyInvites";
import { scheduleDayEntries } from "../lib/packages/scheduleDays";

export type PackageStatus = "active" | "inactive";

/** How a package is priced: one flat base price, or a price per player. */
export type PackagePricingType = "base" | "per_person";

/** Flattened package row backing the Packages list cards. */
export type PackageRow = {
  id: number;
  name: string;
  description: string;
  category: string;
  price: number;
  capacity: number | null;
  bufferHours: number | null;
  status: PackageStatus;
  locationId: number | null;
  locationName: string;
  createdAt: string | null;
  packageType: string;
  displayOrder: number;
  /** Front-End Availability; false is backend only, null when the server does not say. */
  availableOnline: boolean | null;
};

/** `available_online` as the server sent it — null when it predates the setting. */
const onlineFlag = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);

/** Raw package as returned by GET /api/mobile/packages (MobilePackageResource). */
type RawPackage = {
  id: number;
  name?: string | null;
  description?: string | null;
  category?: string | null;
  price?: number | string | null;
  max_participants?: number | string | null;
  min_booking_notice_hours?: number | string | null;
  is_active?: boolean | null;
  created_at?: string | null;
  package_type?: string | null;
  display_order?: number | string | null;
  location?: { id?: number; name?: string | null } | null;
  location_id?: number | null;
  available_online?: boolean | null;
};

function mapPackage(raw: RawPackage): PackageRow {
  const cap =
    raw.max_participants == null ? null : Number(raw.max_participants);
  const buffer =
    raw.min_booking_notice_hours == null
      ? null
      : Number(raw.min_booking_notice_hours);
  return {
    id: raw.id,
    name: raw.name?.trim() || "Untitled Package",
    description: raw.description?.trim() || "",
    category: raw.category?.trim() || "Uncategorized",
    price: Number(raw.price ?? 0),
    capacity: cap != null && !Number.isNaN(cap) ? cap : null,
    bufferHours: buffer != null && !Number.isNaN(buffer) ? buffer : null,
    status: raw.is_active ? "active" : "inactive",
    locationId: raw.location?.id ?? raw.location_id ?? null,
    locationName: raw.location?.name?.trim() || "",
    createdAt: raw.created_at ?? null,
    packageType: raw.package_type?.trim() || "",
    displayOrder: Number(raw.display_order ?? 0) || 0,
    availableOnline: onlineFlag(raw.available_online),
  };
}

/** Regular (or unset) package_type — the web `/packages` filter; custom types
 *  live on the separate Custom Packages screen. */
export function isRegularPackage(p: PackageRow): boolean {
  return !p.packageType || p.packageType === "regular";
}

// Is this a package-shaped record (has a numeric id)? Used by the fallback
// deep-search so we can find the list wherever the response nests it.
function looksLikePackage(v: unknown): v is RawPackage {
  return (
    !!v &&
    typeof v === "object" &&
    typeof (v as { id?: unknown }).id === "number"
  );
}

/** Pull the package array out of any response shape (bare array, `{data:{packages}}`,
 *  `{data}`, `{packages}`), falling back to a tree search so a shape change can't blank it. */
function extractPackages(res: unknown): RawPackage[] {
  const asArray = (v: unknown): RawPackage[] | null =>
    Array.isArray(v) && (v.length === 0 || looksLikePackage(v[0]))
      ? (v as RawPackage[])
      : null;

  if (asArray(res)) return res as RawPackage[];

  const root = (res ?? {}) as Record<string, unknown>;
  const data = (root.data ?? {}) as Record<string, unknown>;

  const candidates: unknown[] = [
    (data.packages as { data?: unknown })?.data, // packages: { data: [...] }
    data.packages,
    data.data,
    root.packages,
    root.data,
  ];
  for (const c of candidates) {
    const arr = asArray(c);
    if (arr) return arr;
  }

  // Last resort: walk the object tree for the first package-shaped array.
  const seen = new Set<unknown>();
  const stack: unknown[] = [res];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object" || seen.has(node)) continue;
    seen.add(node);
    const arr = asArray(node);
    if (arr) return arr;
    for (const value of Object.values(node as Record<string, unknown>)) {
      if (value && typeof value === "object") stack.push(value);
    }
  }

  return [];
}

type FetchParams = {
  token: string;
  userId?: number;
  locationId?: number;
  search?: string;
  signal?: AbortSignal;
};

/** GET /api/mobile/packages — the lightweight, role-scoped package list (scalars + location,
 *  one response). Replaces the heavy /api/packages index that OOM-crashed Hermes on base64 images. */
export async function fetchPackages({
  token,
  userId,
  locationId,
  search,
  signal,
}: FetchParams): Promise<PackageRow[]> {
  const params = new URLSearchParams();
  if (userId != null) params.append("user_id", String(userId));
  if (locationId != null) params.append("location_id", String(locationId));
  const q = search?.trim();
  if (q) params.append("search", q);
  const qs = params.toString();

  const res = await apiRequest<unknown>(
    `/api/mobile/packages${qs ? `?${qs}` : ""}`,
    { token, signal },
  );
  return extractPackages(res).map(mapPackage);
}

type ToggleResponse = {
  success?: boolean;
  data?: { package_id?: number; is_active?: boolean | null };
};

/** PATCH /api/packages/{id}/toggle-status — flips active state, returns the new flag.
 *  A mutation, so it stays on the standard endpoint (the mobile endpoint is list-only). */
export async function togglePackageStatus(
  token: string,
  id: number,
): Promise<boolean> {
  const res = await apiRequest<ToggleResponse>(
    `/api/packages/${id}/toggle-status`,
    { method: "PATCH", token },
  );
  return !!res.data?.is_active;
}

/**
 * PATCH /api/packages/{id}/online-availability — managers and admins only.
 * `availableOnline` is what the server saved; null means it predates the
 * setting and nothing changed. A 503 means the migration has not run yet.
 */
export async function setPackageOnlineAvailability(
  token: string,
  id: number,
  availableOnline: boolean,
): Promise<{ availableOnline: boolean | null; message: string | null }> {
  const res = await apiRequest<{
    message?: string;
    data?: { package_id?: number; available_online?: boolean };
  }>(`/api/packages/${id}/online-availability`, {
    method: "PATCH",
    token,
    body: { available_online: availableOnline },
  });
  return { availableOnline: onlineFlag(res.data?.available_online), message: res.message ?? null };
}

/* ------------------------------------------------------------------ */
/* Detail / mutations (View, Edit, Duplicate, Delete)                  */
/* ------------------------------------------------------------------ */

const numOrNull = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** One availability window shown read-only on the detail view. */
export type PackageScheduleView = {
  id: number;
  availabilityType: string;
  dayConfiguration: string[];
  timeSlotStart: string | null;
  timeSlotEnd: string | null;
  timeSlotInterval: number | null;
  /**
   * Per-schedule override of the package minimum, applied on the days this
   * schedule covers. Null means "use the package default".
   */
  minParticipants: number | null;
  isActive: boolean;
};

/** An add-on attached to a package — the fields the web's add-on picker reads. */
export type PackageAddOn = {
  id: number;
  name: string;
  price: number | null;
  image: string | null;
  pricingType: string | null;
  minQuantity: number | null;
  maxQuantity: number | null;
  /** `is_force_add_on` — only binding for packages in {@link priceEachPackages}. */
  isForced: boolean;
  /** Per-package price / minimum-quantity overrides. */
  priceEachPackages:
    | { package_id: number; price?: number; minimum_quantity?: number }[]
    | null;
};

/** Full package hydrated from GET /api/packages/{id} for the detail view. Safe to
 *  load per-package (one record) even though it carries relations + image. */
export type PackageDetail = {
  id: number;
  name: string;
  description: string;
  category: string;
  packageType: string;
  isActive: boolean;
  /** Front-End Availability; false is backend only, null when the server does not say. */
  availableOnline: boolean | null;
  features: string[];
  price: number;
  pricePerAdditional: number | null;
  pricePerAdditional30min: number | null;
  pricePerAdditional1hr: number | null;
  minParticipants: number | null;
  maxParticipants: number | null;
  maxTicketsPerSlot: number | null;
  pricingType: PackagePricingType;
  participantLabel: string;
  displayLabel: string;
  duration: number | null;
  durationUnit: string;
  bookingWindowDays: number | null;
  minBookingNoticeHours: number | null;
  hasGuestOfHonor: boolean;
  partialPaymentPercentage: number | null;
  partialPaymentFixed: number | null;
  customerNotes: string;
  invitationDownloadLink: string;
  /** Stored invitation file path; "" when none. Never resent on save. */
  invitationFile: string;
  /** Party invitations setting (WS6); null when the server didn't state a boolean (unknown). */
  partyInvitesEnabled: boolean | null;
  displayOrder: number;
  locationId: number | null;
  locationName: string;
  createdAt: string | null;
  attractions: { id: number; name: string; price: number | null }[];
  addOns: PackageAddOn[];
  rooms: { id: number; name: string; capacity: number | null }[];
  promos: { id: number; name: string; code: string }[];
  giftCards: { id: number; code: string }[];
  schedules: PackageScheduleView[];
  /** Kept for the duplicate round-trip; NOT rendered (mirrors the web detail). */
  image: string[];
};

type RawRelation = Record<string, unknown>;
const rel = (v: unknown): RawRelation[] =>
  Array.isArray(v) ? (v as RawRelation[]) : [];
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

// The web's getImageUrl takes element 0 when the field is an array.
const firstImage = (v: unknown): string | null => {
  const raw = Array.isArray(v) ? v[0] : v;
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
};

/** GET /api/packages/{id} — the full package (relations + scalars) for the detail
 *  view and as the source for a duplicate. One record, so no OOM concern. */
export async function fetchPackageDetail(
  token: string,
  id: number,
  signal?: AbortSignal,
): Promise<PackageDetail> {
  const res = await apiRequest<{ data?: Record<string, unknown> }>(
    `/api/packages/${id}`,
    { token, signal },
  );
  const d = res.data ?? {};
  const loc = (d.location ?? {}) as RawRelation;
  const rawImage = d.image;
  return {
    id: Number(d.id),
    name: str(d.name) || "Untitled Package",
    description: str(d.description),
    category: str(d.category) || "Uncategorized",
    packageType: str(d.package_type),
    isActive: !!d.is_active,
    availableOnline: onlineFlag(d.available_online),
    features: Array.isArray(d.features)
      ? (d.features as unknown[]).filter(
          (f): f is string => typeof f === "string",
        )
      : [],
    price: Number(d.price ?? 0),
    pricePerAdditional: numOrNull(d.price_per_additional),
    pricePerAdditional30min: numOrNull(d.price_per_additional_30min),
    pricePerAdditional1hr: numOrNull(d.price_per_additional_1hr),
    minParticipants: numOrNull(d.min_participants),
    maxParticipants: numOrNull(d.max_participants),
    maxTicketsPerSlot: numOrNull(d.max_tickets_per_slot),
    pricingType: d.pricing_type === "per_person" ? "per_person" : "base",
    participantLabel: str(d.participant_label),
    displayLabel: str(d.display_label),
    duration: numOrNull(d.duration),
    durationUnit: str(d.duration_unit) || "hours",
    bookingWindowDays: numOrNull(d.booking_window_days),
    minBookingNoticeHours: numOrNull(d.min_booking_notice_hours),
    hasGuestOfHonor: !!d.has_guest_of_honor,
    partialPaymentPercentage: numOrNull(d.partial_payment_percentage),
    partialPaymentFixed: numOrNull(d.partial_payment_fixed),
    customerNotes: str(d.customer_notes),
    invitationDownloadLink: str(d.invitation_download_link),
    invitationFile: str(d.invitation_file),
    partyInvitesEnabled: partyInvitesFrom(d.party_invites_enabled),
    displayOrder: Number(d.display_order ?? 0) || 0,
    locationId: numOrNull(loc.id) ?? numOrNull(d.location_id),
    locationName: str(loc.name),
    createdAt: (d.created_at as string) ?? null,
    attractions: rel(d.attractions).map((a) => ({
      id: Number(a.id),
      name: str(a.name) || `Attraction #${a.id}`,
      price: numOrNull(a.price),
    })),
    addOns: rel(d.add_ons).map((a) => ({
      id: Number(a.id),
      name: str(a.name) || `Add-on #${a.id}`,
      price: numOrNull(a.price),
      image: firstImage(a.image),
      pricingType: str(a.pricing_type) || null,
      minQuantity: numOrNull(a.min_quantity),
      maxQuantity: numOrNull(a.max_quantity),
      isForced: a.is_force_add_on === true || a.is_force_add_on === 1,
      priceEachPackages: Array.isArray(a.price_each_packages)
        ? (a.price_each_packages as {
            package_id: number;
            price?: number;
            minimum_quantity?: number;
          }[])
        : null,
    })),
    rooms: rel(d.rooms).map((r) => ({
      id: Number(r.id),
      name: str(r.name) || `Room #${r.id}`,
      capacity: numOrNull(r.capacity),
    })),
    promos: rel(d.promos).map((p) => ({
      id: Number(p.id),
      name: str(p.name),
      code: str(p.code),
    })),
    giftCards: rel(d.gift_cards).map((g) => ({
      id: Number(g.id),
      code: str(g.code) || `#${g.id}`,
    })),
    schedules: rel(d.availability_schedules).map((s) => ({
      id: Number(s.id),
      availabilityType: str(s.availability_type) || "daily",
      dayConfiguration: scheduleDayEntries(s.day_configuration),
      timeSlotStart: (s.time_slot_start as string) ?? null,
      timeSlotEnd: (s.time_slot_end as string) ?? null,
      timeSlotInterval: numOrNull(s.time_slot_interval),
      minParticipants: numOrNull(s.min_participants),
      isActive: s.is_active !== false,
    })),
    image: Array.isArray(rawImage)
      ? (rawImage as unknown[]).filter(
          (x): x is string => typeof x === "string",
        )
      : typeof rawImage === "string" && rawImage
        ? [rawImage]
        : [],
  };
}

/** All fields the mobile Edit screen can change — full parity with the web
 *  admin's Edit Package PUT payload (scalars + relations + features + media).
 *  Availability schedules are saved separately via
 *  {@link savePackageAvailabilitySchedules}, exactly as the web does. */
export type UpdatePackageInput = {
  name: string;
  description: string;
  category: string;
  packageType: string;
  features: string[];
  price: number;
  pricePerAdditional: number | null;
  minParticipants: number | null;
  maxParticipants: number | null;
  /** Seats sellable per slot per day; null clears the limit. */
  maxTicketsPerSlot: number | null;
  pricingType: PackagePricingType;
  /** What one person is called; blank clears it. */
  participantLabel: string;
  /** Customer-facing package label; blank clears it. */
  displayLabel: string;
  duration: number | null;
  durationUnit: string;
  bookingWindowDays: number | null;
  minBookingNoticeHours: number | null;
  hasGuestOfHonor: boolean;
  partialPaymentPercentage: number | null;
  partialPaymentFixed: number | null;
  customerNotes: string;
  invitationDownloadLink: string;
  /** Tri-state: a base64 data URL uploads a new file, `null` clears the stored
   *  one, and `undefined` leaves it untouched (the stored path is never resent). */
  invitationFile?: string | null;
  displayOrder: number | null;
  isActive: boolean;
  /** Base64 data URL of a newly picked image; null keeps the current image. */
  image: string | null;
  attractionIds: number[];
  addonIds: number[];
  /** Add-on NAMES in display order (the key the backend expects). */
  addOnsOrder: string[];
  roomIds: number[];
  promoIds: number[];
  giftCardIds: number[];
  /** Sent only when a manager or admin changed it; omitted leaves it as it is. */
  availableOnline?: boolean;
  /** Party invitations: sent only when staff changed a known value (WS6 D1); omitted keeps it. */
  partyInvitesEnabled?: boolean;
};

/** PUT /api/packages/{id} — update every editable field (mirrors the web admin's
 *  Edit Package save). `image`/`invitation_file` are only sent when a new one was
 *  picked, so we never resend the existing base64 payload. Returns the
 *  Front-End Availability the server saved (null when it does not say), and what
 *  the reply says about a sent party invitations value (null when none was sent). */
export async function updatePackage(
  token: string,
  id: number,
  input: UpdatePackageInput,
): Promise<{ availableOnline: boolean | null; partyInvites: PartyInvitesCheck | null }> {
  const body: Record<string, unknown> = {
    name: input.name,
    description: input.description,
    category: input.category,
    package_type: input.packageType || "regular",
    features: input.features,
    price: input.price,
    price_per_additional: input.pricePerAdditional,
    min_participants: input.minParticipants,
    max_participants: input.maxParticipants,
    max_tickets_per_slot: input.maxTicketsPerSlot,
    pricing_type: input.pricingType,
    participant_label: input.participantLabel.trim() || null,
    display_label: input.displayLabel.trim() || null,
    duration: input.duration,
    duration_unit: input.durationUnit,
    booking_window_days: input.bookingWindowDays,
    min_booking_notice_hours: input.minBookingNoticeHours,
    has_guest_of_honor: input.hasGuestOfHonor,
    partial_payment_percentage: input.partialPaymentPercentage,
    partial_payment_fixed: input.partialPaymentFixed,
    customer_notes: input.customerNotes || null,
    invitation_download_link: input.invitationDownloadLink || null,
    display_order: input.displayOrder,
    is_active: input.isActive,
    attraction_ids: input.attractionIds,
    addon_ids: input.addonIds,
    add_ons_order: input.addOnsOrder,
    room_ids: input.roomIds,
    promo_ids: input.promoIds,
    gift_card_ids: input.giftCardIds,
  };
  // Only send an image when a new one was chosen (base64 data URL), matching the
  // web admin — omitting the key leaves the existing image untouched. The
  // invitation file is sent whenever it changed, including `null` to clear it.
  if (input.image) body.image = input.image;
  if (input.invitationFile !== undefined) {
    body.invitation_file = input.invitationFile;
  }
  if (input.availableOnline !== undefined) body.available_online = input.availableOnline;
  if (input.partyInvitesEnabled !== undefined) body.party_invites_enabled = input.partyInvitesEnabled;
  const res = await apiRequest<{ data?: { available_online?: boolean; party_invites_enabled?: unknown } }>(
    `/api/packages/${id}`,
    { method: "PUT", token, body },
  );
  return {
    availableOnline: onlineFlag(res?.data?.available_online),
    partyInvites: partyInvitesReplyCheck(input.partyInvitesEnabled, res?.data?.party_invites_enabled),
  };
}

/** No duplicate endpoint exists — mirror the web: fetch the source, then POST a
 *  copy (name + " (Copy)", inactive, relations as id arrays). Non-admins are
 *  forced to their own location by the backend regardless of `locationId`.
 *  Spaces, add-ons and attractions belong to a location, so they're only
 *  carried over when the copy lands in the SAME location as the source —
 *  a cross-location copy would otherwise reference another venue's records.
 *  A backend-only source stays backend only when `keepBackendOnly` (a manager
 *  or admin); `copyStayedOnline` says the server did not apply that.
 *  Party invitations (WS6 D2): a known source value is copied and its reply
 *  checked (`partyInvites`); an unknown one is omitted (`partyInvitesNotCopied`). */
export async function duplicatePackage(
  token: string,
  id: number,
  locationId?: number | null,
  keepBackendOnly = false,
): Promise<{
  copyStayedOnline: boolean;
  partyInvites: PartyInvitesCheck | null;
  partyInvitesNotCopied: boolean;
}> {
  const d = await fetchPackageDetail(token, id);
  const targetLocationId = locationId ?? d.locationId;
  const askBackendOnly = keepBackendOnly && d.availableOnline === false;
  const body = duplicatePackageBody(d, targetLocationId, askBackendOnly);
  const res = await apiRequest<{ data?: { available_online?: boolean; party_invites_enabled?: unknown } }>(
    "/api/packages",
    { method: "POST", token, body },
  );
  return {
    copyStayedOnline: askBackendOnly && res?.data?.available_online !== false,
    partyInvites: partyInvitesReplyCheck(d.partyInvitesEnabled ?? undefined, res?.data?.party_invites_enabled),
    partyInvitesNotCopied: d.partyInvitesEnabled === null,
  };
}

/** DELETE /api/packages/{id} — soft-delete (restorable from the web trashed view). */
export async function deletePackage(token: string, id: number): Promise<void> {
  await apiRequest(`/api/packages/${id}`, { method: "DELETE", token });
}

/**
 * POST /api/packages/reorder — persist a new display order in one bulk request,
 * mirroring the web admin's drag-and-drop reorder (`reorderPackages`). Each item
 * carries its 0-based `display_order`.
 */
export async function reorderPackages(
  token: string,
  items: { id: number; display_order: number }[],
): Promise<void> {
  await apiRequest("/api/packages/reorder", {
    method: "POST",
    token,
    body: { items },
  });
}

/** Result of a bulk import (mirrors the web `bulkImport` response). */
export type BulkImportResult = {
  imported: number;
  failed: number;
  /** One line per failed row: "- name: reason". */
  errors: string[];
  /** Rows the file marked backend only that the server saved as online. */
  stayedOnline: number;
};

/**
 * POST /api/packages/bulk-import — import packages from a parsed JSON array
 * (matches the web admin's Import Packages; the backend expects JSON, not CSV).
 * Each entry is forced to `locationId` when provided (the backend also pins
 * non-admins to their own location). `id`/timestamps/location fields from an
 * exported file are stripped so the payload is a clean create set.
 */
export async function bulkImportPackages(
  token: string,
  rawPackages: Record<string, unknown>[],
  locationId?: number | null,
): Promise<BulkImportResult> {
  const packages = rawPackages.map((p) => {
    const {
      id: _id,
      created_at: _c,
      updated_at: _u,
      location: _loc,
      location_id: _lid,
      ...rest
    } = p as Record<string, unknown>;
    // Front-End Availability is always sent, as the web does: absent means online.
    const row = { ...rest, available_online: rest.available_online !== false };
    return locationId != null ? { ...row, location_id: locationId } : row;
  });

  const res = await apiRequest<{
    success?: boolean;
    data?: {
      imported?: { available_online?: boolean }[];
      imported_count?: number;
      failed_count?: number;
    };
    errors?: unknown[];
    message?: string;
  }>("/api/packages/bulk-import", {
    method: "POST",
    token,
    body: { packages },
  });

  const rawErrors = Array.isArray(res?.errors) ? res.errors : [];
  const failedIndexes = new Set(
    rawErrors
      .map((e) => (e as { index?: unknown })?.index)
      .filter((i): i is number => typeof i === "number"),
  );
  return {
    imported: Number(res?.data?.imported_count ?? 0),
    failed: Number(res?.data?.failed_count ?? 0),
    errors: rawErrors.map((e) => {
      if (typeof e === "string") return e;
      const item = e as { name?: unknown; error?: unknown };
      return `- ${String(item?.name ?? "Package")}: ${String(item?.error ?? "could not be imported")}`;
    }),
    stayedOnline: importStayedOnline(
      packages.map((p) => p.available_online),
      failedIndexes,
      (res?.data?.imported ?? []).map((pkg) => onlineFlag(pkg?.available_online)),
    ),
  };
}

/** Fields the mobile Create form supplies. `locationId` is required by the store
 *  endpoint (the backend forces it to the user's own location for non-admins).
 *  Relations are id arrays; `addOnsOrder` is add-on NAMES in display order (the
 *  key the backend expects), and `image` is a base64 data URL (matches the web). */
export type CreatePackageInput = {
  locationId: number;
  name: string;
  description: string;
  category: string;
  packageType: string;
  price: number;
  pricePerAdditional: number | null;
  minParticipants: number | null;
  maxParticipants: number | null;
  /** Seats sellable per slot per day; null means no limit. */
  maxTicketsPerSlot: number | null;
  pricingType: PackagePricingType;
  /** What one person is called; blank clears it. */
  participantLabel: string;
  /** Customer-facing package label; blank clears it. */
  displayLabel: string;
  duration: number;
  durationUnit: string;
  bookingWindowDays: number | null;
  minBookingNoticeHours: number | null;
  hasGuestOfHonor: boolean;
  partialPaymentPercentage: number | null;
  partialPaymentFixed: number | null;
  customerNotes: string;
  displayOrder: number | null;
  isActive: boolean;
  features: string[];
  invitationDownloadLink: string;
  /** Base64 data URL of an uploaded invitation file (PDF/doc/image); null when unused. */
  invitationFile: string | null;
  image: string | null;
  attractionIds: number[];
  addonIds: number[];
  addOnsOrder: string[];
  roomIds: number[];
  promoIds: number[];
  giftCardIds: number[];
  /** Sent only for a manager or admin; others always create an online package. */
  availableOnline?: boolean;
  /** Party invitations (WS6); always sent as the toggle's explicit boolean, like the web. */
  partyInvitesEnabled: boolean;
};

/** POST /api/packages — create a package (same endpoint + validation as the web).
 *  Availability schedules are NOT accepted here; save them with a follow-up
 *  {@link savePackageAvailabilitySchedules} call, exactly as the web does.
 *  Returns the new package id, the Front-End Availability it was saved with, and
 *  what the reply says about the party invitations value that was sent. */
export async function createPackage(
  token: string,
  input: CreatePackageInput,
): Promise<{ id: number; availableOnline: boolean | null; partyInvites: PartyInvitesCheck }> {
  const body: Record<string, unknown> = {
    location_id: input.locationId,
    name: input.name,
    description: input.description,
    category: input.category,
    package_type: input.packageType || "regular",
    features: input.features,
    price: input.price,
    price_per_additional: input.pricePerAdditional,
    min_participants: input.minParticipants,
    max_participants: input.maxParticipants,
    max_tickets_per_slot: input.maxTicketsPerSlot,
    pricing_type: input.pricingType,
    participant_label: input.participantLabel.trim() || null,
    display_label: input.displayLabel.trim() || null,
    duration: input.duration,
    duration_unit: input.durationUnit,
    booking_window_days: input.bookingWindowDays,
    min_booking_notice_hours: input.minBookingNoticeHours,
    has_guest_of_honor: input.hasGuestOfHonor,
    partial_payment_percentage: input.partialPaymentPercentage,
    partial_payment_fixed: input.partialPaymentFixed,
    customer_notes: input.customerNotes || null,
    invitation_download_link: input.invitationDownloadLink || null,
    invitation_file: input.invitationFile || null,
    ...partyInvitesCreateField(input.partyInvitesEnabled),
    display_order: input.displayOrder,
    is_active: input.isActive,
    attraction_ids: input.attractionIds,
    addon_ids: input.addonIds,
    add_ons_order: input.addOnsOrder,
    room_ids: input.roomIds,
    promo_ids: input.promoIds,
    gift_card_ids: input.giftCardIds,
  };
  // Only send an image when one was chosen (base64 data URL, like the web).
  if (input.image) body.image = input.image;
  if (input.availableOnline !== undefined) body.available_online = input.availableOnline;

  const res = await apiRequest<{
    data?: { id?: number; available_online?: boolean; party_invites_enabled?: unknown };
  }>("/api/packages", { method: "POST", token, body });
  return {
    id: Number(res.data?.id ?? 0),
    availableOnline: onlineFlag(res.data?.available_online),
    partyInvites: confirmPartyInvites(input.partyInvitesEnabled, res.data?.party_invites_enabled),
  };
}

/** One availability window supplied by the Create/Edit form. */
export type PackageScheduleInput = {
  availabilityType: "daily" | "weekly" | "monthly";
  /** [] for daily; day names for weekly; "occurrence-day" for monthly. */
  dayConfiguration: string[];
  timeSlotStart: string; // "HH:MM"
  timeSlotEnd: string; // "HH:MM"
  timeSlotInterval: number; // minutes, min 15
  /** Override of the package minimum on these days; null uses the default. */
  minParticipants?: number | null;
  isActive: boolean;
  /** List order — decides which schedule wins on a day two of them cover. */
  priority?: number;
};

/** PUT /api/packages/{id}/availability-schedules — bulk-replace a package's
 *  schedules (same endpoint the web calls right after creating a package). */
export async function savePackageAvailabilitySchedules(
  token: string,
  packageId: number,
  schedules: PackageScheduleInput[],
): Promise<void> {
  const body = {
    schedules: schedules.map((s) => ({
      availability_type: s.availabilityType,
      day_configuration:
        s.availabilityType === "daily" ? null : s.dayConfiguration,
      time_slot_start: s.timeSlotStart,
      time_slot_end: s.timeSlotEnd,
      time_slot_interval: s.timeSlotInterval,
      // Must be sent even when null: this endpoint deletes every schedule and
      // recreates them, so omitting the override would silently drop one set
      // on the web admin.
      min_participants: s.minParticipants ?? null,
      is_active: s.isActive,
      priority: s.priority,
    })),
  };
  await apiRequest(`/api/packages/${packageId}/availability-schedules`, {
    method: "PUT",
    token,
    body,
  });
}

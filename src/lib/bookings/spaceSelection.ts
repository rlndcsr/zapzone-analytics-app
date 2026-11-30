// Choosing several spaces for one custom-package booking (spec 006, WS2 Phase 2; Web Admin
// 47b70b1, Backend 2bbd0fa). The selection is the ordered list of space ids staff tapped: the
// first is the main (primary) space — the Backend makes `room_ids[0]` the booking's `room_id` —
// and removing it promotes the next. Pure helpers only: the screens own the state.

import { resolveBookingSpaces, type RawSpaceFields } from "./bookingSpaces.ts";

/** Backend `room_ids` is `max:20`. */
export const MAX_SPACES = 20;

export const SPACE_MESSAGES = {
  max: `A booking can hold at most ${MAX_SPACES} spaces.`,
  switchedOff: "That space is switched off, so it can't be added to this booking.",
  required: "Select at least one space.",
  flagged: "Some selected spaces need attention. Remove or replace them before saving.",
  missing: "No longer available at this location",
  switchedOffFlag: "Switched off",
  reset: "The spaces were cleared because the location changed.",
} as const;

const positiveId = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;

/** Distinct positive ids in their first-seen order, capped at {@link MAX_SPACES}. */
export function normalizeSelection(ids: readonly unknown[]): number[] {
  const out: number[] = [];
  for (const id of ids) {
    if (positiveId(id) && !out.includes(id)) out.push(id);
    if (out.length === MAX_SPACES) break;
  }
  return out;
}

export type ToggleOptions = {
  /** Lower than {@link MAX_SPACES} where only one space is allowed (e.g. a moved booking). */
  max?: number;
  /** The tapped space is switched off (`is_available = false`). */
  switchedOff?: boolean;
  /** Spaces the booking already holds — the Backend keeps these even when switched off. */
  assigned?: readonly number[];
};

export type ToggleResult = { selection: number[]; refused: null | "max" | "switchedOff" };

/** Tap a chip: a selected space is removed (the next becomes main); an unselected one is appended. */
export function toggleSpace(
  selection: readonly number[],
  id: number,
  options: ToggleOptions = {},
): ToggleResult {
  const current = normalizeSelection(selection);
  if (current.includes(id)) return { selection: current.filter((s) => s !== id), refused: null };
  if (!positiveId(id)) return { selection: current, refused: null };
  if (options.switchedOff && !(options.assigned ?? []).includes(id)) {
    return { selection: current, refused: "switchedOff" };
  }
  if (current.length >= Math.min(options.max ?? MAX_SPACES, MAX_SPACES)) {
    return { selection: current, refused: "max" };
  }
  return { selection: [...current, id], refused: null };
}

/** The location's space list as a screen holds it; only `ready` is authoritative. */
export type SpaceListState =
  | { status: "ready"; rooms: readonly { id: number; isAvailable?: boolean }[] }
  | { status: "idle" | "loading" | "error" };

export type SpaceFlag = { id: number; reason: "missing" | "switchedOff" };

/**
 * Selected spaces an authoritative list says need attention (F1). A space the list no longer
 * names is `missing`; one it names as switched off is flagged only when the booking does not
 * already hold it (the Backend keeps held ones). A list that is loading, failed or never loaded
 * proves nothing, so it flags nothing — and nothing here ever removes a selection.
 */
export function flagSelection(
  selection: readonly number[],
  list: SpaceListState,
  assigned: readonly number[] = [],
): SpaceFlag[] {
  if (list.status !== "ready") return [];
  const byId = new Map(list.rooms.map((r) => [r.id, r]));
  const flags: SpaceFlag[] = [];
  for (const id of selection) {
    const room = byId.get(id);
    if (!room) {
      // a held space the list doesn't show is still held — the server decides on save
      if (!assigned.includes(id)) flags.push({ id, reason: "missing" });
    } else if (room.isAvailable === false && !assigned.includes(id)) {
      flags.push({ id, reason: "switchedOff" });
    }
  }
  return flags;
}

/** Why the selection can't be submitted yet, or null. */
export function selectionBlocker(
  selection: readonly number[],
  flags: readonly SpaceFlag[],
): string | null {
  if (selection.length === 0) return SPACE_MESSAGES.required;
  if (flags.length > 0) return SPACE_MESSAGES.flagged;
  return null;
}

/**
 * The create request's space fields. One space is exactly today's request (`room_id` only); more
 * add `room_ids` in order, with `room_id` its first. An empty selection is never serialised —
 * screens block it first, so reaching here with none is a bug.
 */
export function createSpaceFields(ids: readonly number[]): { room_id: number; room_ids?: number[] } {
  const selection = normalizeSelection(ids);
  if (selection.length === 0) throw new RangeError("A booking needs at least one space");
  return selection.length === 1
    ? { room_id: selection[0] }
    : { room_id: selection[0], room_ids: selection };
}

export const sameOrder = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * The update request's space fields for a custom booking whose space data is complete (F4).
 *  • one space before and after: exactly today's single-room request (`room_id` only);
 *  • unchanged (same spaces, same order): only the loaded primary, so the Backend keeps — and
 *    re-times — every space;
 *  • any other change — add, remove, replace, new main space, reduce to one: the full ordered
 *    replacement set (`room_id` alone would be refused, or keep the old set).
 * Never an empty set: an empty `room_ids` (or a null `room_id`) makes the Backend delete every slot.
 */
export function editSpaceFields(
  loaded: readonly number[],
  selection: readonly number[],
): { roomId: number; roomIds?: number[] } {
  const next = normalizeSelection(selection);
  const before = normalizeSelection(loaded);
  if (next.length === 0) throw new RangeError("A booking needs at least one space");
  if (before.length <= 1 && next.length === 1) return { roomId: next[0] };
  if (sameOrder(before, next)) return { roomId: before[0] };
  return { roomId: next[0], roomIds: next };
}

/**
 * Whether a saved booking holds exactly the spaces that were asked for (spec 006 V1). A booking id
 * proves the booking exists, not that every space was reserved: an older server ignores
 * `room_ids` and keeps only the first. The reply's own `room_id`/`room_ids`/`time_slots` decide,
 * through the Phase 1 resolver:
 *  • confirmed — the server's space set is complete, is the requested set, and the main space
 *    is the requested first;
 *  • contradicted — the complete set differs, or its main space does;
 *  • unconfirmed — the reply doesn't prove the full set (no or malformed slots).
 */
export type AssignmentCheck =
  | { kind: "confirmed" }
  | { kind: "contradicted"; held: number[]; heldNames: string[] }
  | { kind: "unconfirmed" };

export function verifyAssignedSpaces(
  raw: unknown,
  requested: readonly number[],
): AssignmentCheck {
  const asked = normalizeSelection(requested);
  if (typeof raw !== "object" || raw === null || asked.length === 0) return { kind: "unconfirmed" };
  const spaces = resolveBookingSpaces(raw as RawSpaceFields);
  if (!spaces.complete) return { kind: "unconfirmed" };
  const sameSet =
    spaces.ids.length === asked.length && asked.every((id) => spaces.ids.includes(id));
  return sameSet && spaces.ids[0] === asked[0]
    ? { kind: "confirmed" }
    : { kind: "contradicted", held: spaces.ids, heldNames: spaces.names };
}

/** The spaces' part of the checkout fingerprint: ordered, because the order sets the primary. */
export const spacesFingerprint = (ids: readonly number[]): string => normalizeSelection(ids).join(",");

/** A manager's override approval, bound to the exact request it was given for (F3, R4). */
export type ApprovalBinding = { token: string; fingerprint: string };

/** The approval token for this request, or null when there is none or it was for another request. */
export function approvalFor(binding: ApprovalBinding | null, fingerprint: string): string | null {
  return binding && binding.fingerprint === fingerprint ? binding.token : null;
}

import type {
  BlockScope,
  DayOff,
  DayOffChange,
  DayOffPayload,
} from "../../services/dayOffsService";
import { operatingWindowError } from "../dayOffClosure.ts";

export type WindowChoice = "full_day" | "operating_window";
export type ResourceKind = "packages" | "rooms" | "attractions" | "events";

export const SCOPE_FIELD: Record<
  ResourceKind,
  "package_ids" | "room_ids" | "attraction_ids" | "event_ids"
> = {
  packages: "package_ids",
  rooms: "room_ids",
  attractions: "attraction_ids",
  events: "event_ids",
};

export const SCOPE_LABELS: Record<BlockScope, string> = {
  location: "Entire location",
  packages: "Birthday packages",
  rooms: "Rooms",
  attractions: "Attractions",
  events: "Events",
};

export type BlockFormInput = {
  locationId: number | null;
  windowChoice: WindowChoice | null;
  /** HH:mm or "" (an operating window may leave one side open). */
  opensAt: string;
  closesAt: string;
  scope: BlockScope | null;
  selected: Record<ResourceKind, number[]>;
  groupName: string;
  reason: string;
  isRecurring: boolean;
};

/** The first thing stopping the block from saving, in the web form's order; null when it can save. */
export function blockFormError(
  input: BlockFormInput,
  dates: string[],
): string | null {
  if (input.locationId == null) return "Choose a location.";
  if (dates.length === 0) return "Choose a date.";
  if (!input.windowChoice)
    return "Choose a full-day closure or the hours it stays open.";
  if (input.windowChoice === "operating_window") {
    const problem = operatingWindowError(input.opensAt, input.closesAt);
    if (problem) return problem;
  }
  if (!input.scope) return "Choose what to block.";
  if (input.scope !== "location" && input.selected[input.scope].length === 0) {
    return `Choose at least one of the ${SCOPE_LABELS[input.scope].toLowerCase()}.`;
  }
  if (!input.groupName.trim())
    return "Enter the group or event this block is for.";
  if (!input.reason.trim()) return "Enter the reason for this block.";
  return null;
}

/** The request for one date; call only once {@link blockFormError} is null. */
export function blockPayload(
  input: BlockFormInput,
  date: string,
): DayOffPayload {
  const operating = input.windowChoice === "operating_window";
  const payload: DayOffPayload = {
    location_id: input.locationId as number,
    date,
    block_type: input.windowChoice as WindowChoice,
    opens_at: operating && input.opensAt ? input.opensAt : null,
    closes_at: operating && input.closesAt ? input.closesAt : null,
    scope: input.scope as BlockScope,
    reason: input.reason.trim(),
    group_name: input.groupName.trim(),
    is_recurring: input.isRecurring,
  };
  if (input.scope && input.scope !== "location") {
    payload[SCOPE_FIELD[input.scope]] = input.selected[input.scope];
  }
  return payload;
}

/* ------------------------------------------- web AvailabilityBlockForm rules -- */

/**
 * Every problem stopping the block from saving, keyed by the field it belongs
 * to (the server's field names), in the web form's exact words. Empty when it
 * can save. `keepsOwnLeapDay`: an existing yearly Feb 29 block kept on its date.
 */
export function blockFormErrors(
  input: BlockFormInput,
  dates: string[],
  { bulk = false, keepsOwnLeapDay = false }: { bulk?: boolean; keepsOwnLeapDay?: boolean } = {},
): Record<string, string> {
  const found: Record<string, string> = {};
  if (input.locationId == null) found.location_id = "Choose the location to block.";
  if (dates.length === 0) {
    found.date = bulk ? "Pick at least one date." : "Pick the date to block.";
  }
  const isLeapDay = (value: string) => value.slice(5, 10) === "02-29";
  if (input.isRecurring && !keepsOwnLeapDay && dates.some(isLeapDay)) {
    found.date =
      "A yearly block cannot fall on February 29, because most years do not have that day. Use February 28 or March 1, or make it a one-time block.";
  }
  if (!input.windowChoice) {
    found.block_type = "Choose a full-day closure or the hours it stays open.";
  }
  if (input.windowChoice === "operating_window") {
    const problem = operatingWindowError(input.opensAt, input.closesAt);
    if (problem) found.opens_at = problem;
  }
  if (!input.scope) found.scope = "Choose what to block.";
  if (input.scope && input.scope !== "location" && input.selected[input.scope].length === 0) {
    found[SCOPE_FIELD[input.scope]] =
      `Choose at least one of the ${SCOPE_LABELS[input.scope].toLowerCase()}.`;
  }
  if (!input.groupName.trim()) found.group_name = "Enter the group or event this block is for.";
  if (!input.reason.trim()) found.reason = "Enter the reason for this block.";
  return found;
}

/** An edit keeps the block's location — the web drops location_id from the update. */
export function blockUpdatePayload(
  input: BlockFormInput,
  date: string,
): Partial<DayOffPayload> {
  const { location_id: _location, ...changes } = blockPayload(input, date);
  return changes;
}

/** The web's toast after an edit, from the server's reply. */
export function blockUpdatedMessage(
  serverMessage: string | null | undefined,
  mergedCount: number,
): { message: string; type: "success" | "info" } {
  if (serverMessage === "Nothing changed") return { message: "Nothing changed.", type: "info" };
  if (mergedCount > 0) {
    return {
      message: `Block updated. ${mergedCount} older block${mergedCount === 1 ? "" : "s"} for the same day ${mergedCount === 1 ? "was" : "were"} merged into it.`,
      type: "success",
    };
  }
  return { message: "Block updated.", type: "success" };
}

/** The web's role wording beside "Recorded as". */
export function recordedRoleLabel(role: string | null | undefined): string {
  if (role === "company_admin") return "Company admin";
  if (role === "location_manager") return "Location manager";
  return role ? role.replace(/_/g, " ") : "";
}

type OlderBlock = Pick<
  DayOff,
  | "id"
  | "blockType"
  | "locationId"
  | "date"
  | "isRecurring"
  | "packageIds"
  | "roomIds"
  | "attractionIds"
  | "eventIds"
  | "timeStart"
  | "timeEnd"
  | "opensAt"
  | "closesAt"
>;

const targetKey = (block: OlderBlock): string =>
  [block.packageIds, block.roomIds, block.attractionIds, block.eventIds]
    .map((ids) => [...(ids ?? [])].map(Number).sort((a, b) => a - b).join(","))
    .join("|");

/**
 * The web's olderPartnersOf: other older-format blocks for the same day,
 * location, repeat setting and items — the server merges them into the one
 * being edited when it is saved.
 */
export function olderPartnersOf<T extends OlderBlock>(source: T | null | undefined, blocks: T[]): T[] {
  if (!source || source.blockType !== "legacy_closure") return [];
  const day = source.date.split("T")[0];
  const seen = new Set<number>();
  return blocks.filter((block) => {
    if (block.id === source.id || seen.has(block.id)) return false;
    const partner =
      block.blockType === "legacy_closure" &&
      block.locationId === source.locationId &&
      block.date.split("T")[0] === day &&
      block.isRecurring === source.isRecurring &&
      targetKey(block) === targetKey(source);
    if (partner) seen.add(block.id);
    return partner;
  });
}

const shortTime = (time?: string | null): string => (time ? time.slice(0, 5) : "");

/** True when the older halves can be read together as one open window. */
export function combinesWithPartners(source: OlderBlock | null | undefined, partners: OlderBlock[]): boolean {
  return (
    !!source &&
    partners.length > 0 &&
    ![source, ...partners].some((half) => half.timeStart && half.timeEnd)
  );
}

/**
 * The web's windowFromSource: what "When" starts on for a block being edited.
 * An older "Closed until 3:00 PM" reads as open from 3:00 PM; one that closed
 * a span in the middle of the day can't be one window, so it starts unchosen.
 */
export function windowFromSource(
  source: OlderBlock | null | undefined,
  partners: OlderBlock[] = [],
): { choice: WindowChoice | null; opensAt: string; closesAt: string } {
  if (!source || source.blockType === "full_day") return { choice: "full_day", opensAt: "", closesAt: "" };
  if (source.blockType === "operating_window") {
    return { choice: "operating_window", opensAt: shortTime(source.opensAt), closesAt: shortTime(source.closesAt) };
  }
  const halves = combinesWithPartners(source, partners) ? [source, ...partners] : [source];
  if (halves.some((half) => half.timeStart && half.timeEnd)) return { choice: null, opensAt: "", closesAt: "" };
  const opens =
    halves
      .filter((half) => !half.timeStart && half.timeEnd)
      .map((half) => shortTime(half.timeEnd))
      .sort()
      .pop() ?? "";
  const closes =
    halves
      .filter((half) => half.timeStart && !half.timeEnd)
      .map((half) => shortTime(half.timeStart))
      .sort()[0] ?? "";
  if (!opens && !closes) return { choice: null, opensAt: "", closesAt: "" };
  return { choice: "operating_window", opensAt: opens, closesAt: closes };
}

/* --------------------------------------------- change history (web AvailabilityChangeLog) -- */

export const CHANGE_ACTION_LABELS: Record<DayOffChange["action"], string> = {
  created: "Blocked",
  updated: "Changed",
  deleted: "Removed",
  booked_inside_block: "Booked inside block",
  booking_removed: "Booking removed",
};

const FIELD_LABELS: Record<string, string> = {
  location_id: "Location",
  date: "Date",
  is_recurring: "Repeats every year",
  block_type: "Kind",
  opens_at: "Opens at",
  closes_at: "Closes at",
  time_start: "Closed from (older format)",
  time_end: "Closed until (older format)",
  reason: "Reason",
  group_name: "Group or event",
  package_ids: "Packages",
  room_ids: "Rooms",
  attraction_ids: "Attractions",
  event_ids: "Events",
};

const KIND_LABELS: Record<string, string> = {
  full_day: "Closed all day",
  operating_window: "Open for set hours",
  legacy_closure: "Closed hours (older format)",
};

const formatClock = (value: string): string => {
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isFinite(hours)) return value;
  const period = hours >= 12 ? "PM" : "AM";
  return `${hours % 12 || 12}:${String(minutes || 0).padStart(2, "0")} ${period}`;
};

const formatDay = (value: string): string => {
  const [year, month, day] = value.split("T")[0].split("-").map(Number);
  if (!year || !month || !day) return value;
  return new Date(year, month - 1, day).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

/** One saved value in the web's words; empty shows as "—". */
export function formatChangeValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (field === "is_recurring") return value ? "Yes" : "No";
  if (field === "block_type")
    return KIND_LABELS[String(value)] ?? String(value);
  if (field === "date") return formatDay(String(value));
  if (["opens_at", "closes_at", "time_start", "time_end"].includes(field))
    return formatClock(String(value));
  if (Array.isArray(value))
    return `${value.length} chosen (#${value.join(", #")})`;
  return String(value);
}

/** The before → after lines of a "Changed" entry. */
export function changedFieldRows(
  change: DayOffChange,
): { label: string; before: string; after: string }[] {
  if (change.action !== "updated") return [];
  return change.changedFields
    .filter((field) => field in FIELD_LABELS)
    .map((field) => ({
      label: FIELD_LABELS[field],
      before:
        field === "location_id" && change.previousLocationName
          ? change.previousLocationName
          : formatChangeValue(field, change.before?.[field]),
      after:
        field === "location_id" && change.locationName
          ? change.locationName
          : formatChangeValue(field, change.after?.[field]),
    }));
}

// The spaces a booking occupies. A custom-package booking can hold several (Web Admin 47b70b1,
// Backend 2bbd0fa): each space is one time slot with the booking's own date, time and length, and
// the response carries them as `time_slots` (+ `room_ids`) beside the legacy single `room_id`.
// Every Mobile reader of a booking's space goes through here, so a space the server says is held
// is never shown as free. See specs/003-multi-room-booking-display.

/** The room fields of a booking response, unvalidated. */
export type RawSpaceFields = {
  room_id?: unknown;
  room?: { id?: unknown; name?: unknown } | null;
  room_ids?: unknown;
  time_slots?: unknown;
};

export type BookingSpaces = {
  /** Primary first, then `room_ids`, then slot-only ids; duplicates and invalid ids dropped. */
  ids: number[];
  /** One per id, same order. */
  names: string[];
  /**
   * The server's full set. `room_ids` is only `[room_id]` when the server did not load the slots,
   * so only a well-formed slot list that agrees with `room_ids` can say a space was given up.
   */
  complete: boolean;
};

/** The room fields every booking view type carries. `roomId` stays the primary. */
export type SpaceCarrier = {
  roomId: number | null;
  roomName: string | null;
  roomIds: number[];
  roomNames: string[];
  spacesComplete: boolean;
};

export const MULTI_ROOM_LOCATION_MESSAGE =
  "Changing the location of a multi-room booking is not currently supported.";
export const MULTI_ROOM_SPACES_NOTICE =
  "Changing the spaces of a multi-room booking is not currently supported.";

const positiveId = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;

const nameOf = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

export function resolveBookingSpaces(raw: RawSpaceFields): BookingSpaces {
  const primary = positiveId(raw.room_id) ?? positiveId(raw.room?.id);
  let malformed = false;

  const listed: number[] = [];
  if (raw.room_ids !== undefined) {
    if (!Array.isArray(raw.room_ids)) malformed = true;
    else {
      for (const value of raw.room_ids) {
        const id = positiveId(value);
        if (id == null) malformed = true;
        else listed.push(id);
      }
    }
  }

  const slotIds: number[] = [];
  const slotNames = new Map<number, string>();
  const slotsLoaded = Array.isArray(raw.time_slots);
  if (raw.time_slots !== undefined && !slotsLoaded) malformed = true;
  if (slotsLoaded) {
    for (const slot of raw.time_slots as unknown[]) {
      if (!slot || typeof slot !== "object") {
        malformed = true;
        continue;
      }
      const entry = slot as { room_id?: unknown; room?: { id?: unknown; name?: unknown } | null };
      const rawId = entry.room_id ?? entry.room?.id;
      if (rawId == null) continue; // a slot with no space holds no space
      const id = positiveId(rawId);
      if (id == null) {
        malformed = true;
        continue;
      }
      slotIds.push(id);
      const name = nameOf(entry.room?.name);
      if (name && !slotNames.has(id)) slotNames.set(id, name);
    }
  }

  const ids: number[] = [];
  for (const id of [primary, ...listed, ...slotIds]) {
    if (id != null && !ids.includes(id)) ids.push(id);
  }
  // the server builds room_ids from the loaded slots (primary first when it is one of them)
  const consistent = listed.every((id) => id === primary || slotIds.includes(id));
  const primaryName = nameOf(raw.room?.name);

  return {
    ids,
    names: ids.map(
      (id) => slotNames.get(id) || (id === primary && primaryName) || `Space #${id}`,
    ),
    complete: slotsLoaded && !malformed && consistent,
  };
}

export const spacesText = (spaces: Pick<BookingSpaces, "names">): string =>
  spaces.names.join(", ");

/** The room fields the booking mappers add: one resolution, shared by every mapper. */
export function bookingSpaceFields(raw: RawSpaceFields): {
  roomIds: number[];
  roomNames: string[];
  spacesComplete: boolean;
  /** Every space's name for display, "" when none. */
  spacesLabel: string;
} {
  const spaces = resolveBookingSpaces(raw);
  return {
    roomIds: spaces.ids,
    roomNames: spaces.names,
    spacesComplete: spaces.complete,
    spacesLabel: spacesText(spaces),
  };
}

type AssignedSource = { roomId: number | null; roomIds?: readonly number[] | null };

/** The spaces a booking holds, for any booking shape: its resolved set, else its single room. */
export function assignedRoomIds(booking: AssignedSource): number[] {
  if (booking.roomIds && booking.roomIds.length > 0) return [...booking.roomIds];
  return booking.roomId != null ? [booking.roomId] : [];
}

export const isMultiSpace = (booking: AssignedSource): boolean =>
  assignedRoomIds(booking).length > 1;

export const holdsRoom = (booking: AssignedSource, roomId: number | null | undefined): boolean =>
  roomId != null && assignedRoomIds(booking).includes(roomId);

/**
 * The guest limit a booking is read against (Web `capacityFor`): its column's for one space; for
 * several, every space's capacity added up, or none when any of them is unknown.
 */
export function combinedCapacity(
  booking: AssignedSource,
  columnCapacity: number | null | undefined,
  capacityById: ReadonlyMap<number, number | null | undefined>,
): number | null {
  const ids = assignedRoomIds(booking);
  if (ids.length <= 1) return columnCapacity ?? null;
  let total = 0;
  for (const id of ids) {
    const capacity = capacityById.get(id);
    if (capacity == null) return null;
    total += capacity;
  }
  return total;
}

/**
 * A changed booking arriving in the cache. A complete record replaces the space set — that is how
 * a space given up leaves. A partial one (slots not loaded, malformed or inconsistent) can't prove a
 * space was given up, so for the same primary it only adds to what is known, until the next
 * complete record. A different primary means the server moved the booking: the old set is gone.
 */
export function keepKnownSpaces<T extends SpaceCarrier>(incoming: T, cached: T | undefined): T {
  if (!cached || incoming.spacesComplete || incoming.roomId !== cached.roomId) return incoming;
  const cachedIds = cached.roomIds ?? [];
  const incomingIds = incoming.roomIds ?? [];
  // nothing known beyond what arrived: keep the record exactly as sent
  if (cachedIds.every((id) => incomingIds.includes(id))) return incoming;
  const names = new Map<number, string>();
  cachedIds.forEach((id, i) => names.set(id, cached.roomNames?.[i] ?? `Space #${id}`));
  incomingIds.forEach((id, i) => {
    if (!names.has(id)) names.set(id, incoming.roomNames?.[i] ?? `Space #${id}`);
  });
  const roomIds = [...names.keys()];
  const roomNames = [...names.values()];
  return {
    ...incoming,
    roomIds,
    roomNames,
    roomName: roomNames.length > 0 ? roomNames.join(", ") : incoming.roomName,
    spacesComplete: false,
  } as T;
}

/** Moving a multi-room booking needs its spaces chosen at the new venue — Phase 2, not here. */
export const locationChangeBlocked = (booking: AssignedSource): boolean => isMultiSpace(booking);

/**
 * What an Edit Booking save may say about space and location. For a multi-room booking it is
 * always the booking's own primary and location, whatever the form drifted to: the server keeps
 * the other spaces only while the primary is unchanged.
 */
export function lockedEditFields<
  F extends { roomId?: number | null; locationId?: number | null },
>(
  detail: (AssignedSource & { locationId: number | null }) | null | undefined,
  form: F,
): F {
  if (!detail || !isMultiSpace(detail)) return form;
  return { ...form, roomId: detail.roomId, locationId: detail.locationId };
}

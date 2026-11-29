import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  assignedRoomIds,
  bookingSpaceFields,
  combinedCapacity,
  holdsRoom,
  isMultiSpace,
  keepKnownSpaces,
  locationChangeBlocked,
  lockedEditFields,
  resolveBookingSpaces,
  spacesText,
  type SpaceCarrier,
} from "./bookingSpaces.ts";

const slot = (roomId: number | null, name?: string | null, id = roomId ?? 0) => ({
  id: 900 + id,
  booking_id: 77,
  room_id: roomId,
  status: "booked",
  room: roomId == null ? null : { id: roomId, name: name ?? null },
});

// What GET /api/bookings and /api/bookings/{id} send for a multi-room custom booking (2bbd0fa).
const MULTI_INDEX = {
  room_id: 12,
  room: { id: 12, name: "Party Room A" },
  room_ids: [12, 15],
  time_slots: [slot(12, "Party Room A"), slot(15, "Party Room B")],
};

describe("resolveBookingSpaces", () => {
  it("reads a multi-room booking from the index/show payload, primary first, as complete", () => {
    assert.deepEqual(resolveBookingSpaces(MULTI_INDEX), {
      ids: [12, 15],
      names: ["Party Room A", "Party Room B"],
      complete: true,
    });
  });

  it("reads a single-room booking with its one slot as complete", () => {
    assert.deepEqual(
      resolveBookingSpaces({
        room_id: 3,
        room: { id: 3, name: "Arena" },
        room_ids: [3],
        time_slots: [slot(3, "Arena")],
      }),
      { ids: [3], names: ["Arena"], complete: true },
    );
  });

  it("treats a legacy or trashed payload (no slots loaded) as partial, primary only", () => {
    // trashed: room_ids falls back to [room_id] because the relation is not loaded
    assert.deepEqual(resolveBookingSpaces({ room_id: 12, room: { id: 12, name: "Party Room A" }, room_ids: [12] }), {
      ids: [12],
      names: ["Party Room A"],
      complete: false,
    });
    assert.deepEqual(resolveBookingSpaces({ room_id: 3, room: { id: 3, name: "Arena" } }), {
      ids: [3],
      names: ["Arena"],
      complete: false,
    });
  });

  it("reads an explicitly empty slot list as complete, like the server accessor", () => {
    assert.deepEqual(resolveBookingSpaces({ room_id: null, room_ids: [], time_slots: [] }), {
      ids: [],
      names: [],
      complete: true,
    });
    assert.deepEqual(resolveBookingSpaces({ room_id: 5, room: { id: 5, name: "Lane 5" }, room_ids: [5], time_slots: [] }), {
      ids: [5],
      names: ["Lane 5"],
      complete: true,
    });
  });

  it("holds every space any source names when they disagree, and is not complete", () => {
    const spaces = resolveBookingSpaces({
      room_id: 12,
      room: { id: 12, name: "Party Room A" },
      room_ids: [12, 99],
      time_slots: [slot(12, "Party Room A"), slot(15, "Party Room B")],
    });
    assert.deepEqual(spaces.ids, [12, 99, 15]);
    assert.equal(spaces.complete, false);
  });

  it("falls back to the room object's id when room_id is missing", () => {
    assert.deepEqual(resolveBookingSpaces({ room: { id: 4, name: "Den" }, time_slots: [slot(4, "Den")] }).ids, [4]);
  });

  it("ignores invalid ids and duplicates, and never calls malformed data complete", () => {
    const bad = [
      { room_id: 12, room_ids: "12,15", time_slots: [slot(12, "A")] },
      { room_id: 12, room_ids: [12, "15"], time_slots: [slot(12, "A")] },
      { room_id: 12, room_ids: [12], time_slots: [slot(12, "A"), "x"] },
      { room_id: 12, room_ids: [12], time_slots: [slot(12, "A"), { room_id: -1 }] },
      { room_id: 12, room_ids: [12], time_slots: null },
    ];
    for (const raw of bad) {
      const spaces = resolveBookingSpaces(raw);
      assert.equal(spaces.complete, false, JSON.stringify(raw));
      assert.deepEqual(spaces.ids, [12], JSON.stringify(raw));
    }
    assert.deepEqual(
      resolveBookingSpaces({ room_id: 0, room_ids: [3, 3, 0], time_slots: [slot(3, "A"), slot(3, "A")] }).ids,
      [3],
    );
  });

  it("skips a slot with no space without calling the payload malformed", () => {
    const spaces = resolveBookingSpaces({ room_id: 3, room_ids: [3], time_slots: [slot(3, "A"), slot(null)] });
    assert.deepEqual(spaces.ids, [3]);
    assert.equal(spaces.complete, true);
  });

  it("names a space from its slot, then the primary room, then by id", () => {
    const spaces = resolveBookingSpaces({
      room_id: 12,
      room: { id: 12, name: " Party Room A " },
      room_ids: [12, 15, 16],
      time_slots: [slot(12, null), slot(15, "  "), slot(16, "Patio")],
    });
    assert.deepEqual(spaces.names, ["Party Room A", "Space #15", "Patio"]);
  });
});

describe("bookingSpaceFields", () => {
  it("gives the mappers ids, names, completeness and the display text from one resolution", () => {
    assert.deepEqual(bookingSpaceFields(MULTI_INDEX), {
      roomIds: [12, 15],
      roomNames: ["Party Room A", "Party Room B"],
      spacesComplete: true,
      spacesLabel: "Party Room A, Party Room B",
    });
    assert.equal(bookingSpaceFields({}).spacesLabel, "");
    assert.equal(spacesText({ names: ["Arena"] }), "Arena");
  });
});

describe("assigned spaces", () => {
  it("prefers the resolved set and falls back to the single room", () => {
    assert.deepEqual(assignedRoomIds({ roomId: 12, roomIds: [12, 15] }), [12, 15]);
    assert.deepEqual(assignedRoomIds({ roomId: 3 }), [3]);
    assert.deepEqual(assignedRoomIds({ roomId: 3, roomIds: [] }), [3]);
    assert.deepEqual(assignedRoomIds({ roomId: null }), []);
  });

  it("tells a multi-room booking and which spaces it holds", () => {
    assert.equal(isMultiSpace({ roomId: 12, roomIds: [12, 15] }), true);
    assert.equal(isMultiSpace({ roomId: 3, roomIds: [3] }), false);
    assert.equal(holdsRoom({ roomId: 12, roomIds: [12, 15] }, 15), true);
    assert.equal(holdsRoom({ roomId: 12, roomIds: [12, 15] }, 16), false);
    assert.equal(holdsRoom({ roomId: 12 }, null), false);
  });
});

describe("combinedCapacity", () => {
  const capacities = new Map<number, number | null>([[12, 20], [15, 30], [16, null]]);

  it("uses the column's capacity for one space", () => {
    assert.equal(combinedCapacity({ roomId: 12, roomIds: [12] }, 20, capacities), 20);
    assert.equal(combinedCapacity({ roomId: 12 }, null, capacities), null);
  });

  it("adds every space up for several, as Web does", () => {
    assert.equal(combinedCapacity({ roomId: 12, roomIds: [12, 15] }, 20, capacities), 50);
  });

  it("shows no capacity when any space's is unknown", () => {
    assert.equal(combinedCapacity({ roomId: 12, roomIds: [12, 16] }, 20, capacities), null);
    assert.equal(combinedCapacity({ roomId: 12, roomIds: [12, 99] }, 20, capacities), null);
  });
});

describe("keepKnownSpaces", () => {
  const row = (over: Partial<SpaceCarrier>): SpaceCarrier & { id: number } => ({
    id: 77,
    roomId: 12,
    roomName: "A, B",
    roomIds: [12, 15],
    roomNames: ["A", "B"],
    spacesComplete: true,
    ...over,
  });

  it("takes the incoming record when nothing is cached", () => {
    const incoming = row({});
    assert.equal(keepKnownSpaces(incoming, undefined), incoming);
  });

  it("lets a complete record replace the set, dropping a space given up", () => {
    const next = keepKnownSpaces(row({ roomIds: [12, 16], roomNames: ["A", "C"], roomName: "A, C" }), row({}));
    assert.deepEqual(next.roomIds, [12, 16]);
    assert.equal(next.roomName, "A, C");
  });

  it("never lets a partial record shrink the set for the same primary", () => {
    const partial = row({ roomIds: [12], roomNames: ["A"], roomName: "A", spacesComplete: false });
    const next = keepKnownSpaces(partial, row({}));
    assert.deepEqual(next.roomIds, [12, 15]);
    assert.deepEqual(next.roomNames, ["A", "B"]);
    assert.equal(next.roomName, "A, B");
    assert.equal(next.spacesComplete, false);
  });

  it("adds what a partial record names, until a complete record settles it", () => {
    const partial = row({ roomIds: [12, 99], roomNames: ["A", "Space #99"], spacesComplete: false });
    const merged = keepKnownSpaces(partial, row({}));
    assert.deepEqual(merged.roomIds, [12, 15, 99]);
    const settled = keepKnownSpaces(row({ roomIds: [12], roomNames: ["A"], roomName: "A" }), merged);
    assert.deepEqual(settled.roomIds, [12]);
  });

  it("takes a partial record whose primary changed: the old set is gone", () => {
    const moved = row({ roomId: 30, roomIds: [30], roomNames: ["Z"], roomName: "Z", spacesComplete: false });
    assert.deepEqual(keepKnownSpaces(moved, row({})).roomIds, [30]);
  });

  it("leaves every other incoming field as sent", () => {
    const partial = { ...row({ roomIds: [12], roomNames: ["A"], spacesComplete: false }), status: "confirmed" };
    assert.equal(keepKnownSpaces(partial, { ...row({}), status: "pending" }).status, "confirmed");
  });
});

describe("existing actions on a multi-room booking", () => {
  const multi = { roomId: 12, roomIds: [12, 15], locationId: 1 };
  const single = { roomId: 3, roomIds: [3], locationId: 1 };

  it("always saves a multi-room booking with its own primary space and location", () => {
    assert.deepEqual(lockedEditFields(multi, { roomId: 15, locationId: 2, notes: "x" }), {
      roomId: 12,
      locationId: 1,
      notes: "x",
    });
    assert.deepEqual(lockedEditFields(multi, { roomId: null, locationId: null }), { roomId: 12, locationId: 1 });
  });

  it("leaves a single-room save, or one with no booking loaded yet, as the form says", () => {
    const form = { roomId: 4, locationId: 2 };
    assert.equal(lockedEditFields(single, form), form);
    assert.equal(lockedEditFields(null, form), form);
  });

  it("blocks location changes for multi-room bookings only", () => {
    assert.equal(locationChangeBlocked(multi), true);
    assert.equal(locationChangeBlocked(single), false);
    assert.equal(locationChangeBlocked({ roomId: null }), false);
  });
});

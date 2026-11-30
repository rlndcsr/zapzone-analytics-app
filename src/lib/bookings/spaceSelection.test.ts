import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  approvalFor,
  createSpaceFields,
  editSpaceFields,
  flagSelection,
  MAX_SPACES,
  normalizeSelection,
  SPACE_MESSAGES,
  selectionBlocker,
  spacesFingerprint,
  toggleSpace,
  verifyAssignedSpaces,
} from "./spaceSelection.ts";

describe("ordered selection", () => {
  it("keeps tap order; the first is main; removing it promotes the next", () => {
    let s: number[] = [];
    for (const id of [12, 15, 9]) s = toggleSpace(s, id).selection;
    assert.deepEqual(s, [12, 15, 9]);
    s = toggleSpace(s, 12).selection; // tap the main space again → removed
    assert.deepEqual(s, [15, 9]);
    assert.equal(s[0], 15);
  });

  it("never holds duplicates or invalid ids", () => {
    assert.deepEqual(normalizeSelection([3, 3, 0, -1, 1.5, "4", 5, 3]), [3, 5]);
    assert.deepEqual(toggleSpace([3, 3], 0).selection, [3]);
  });

  it("caps at 20 and refuses the 21st", () => {
    const full = Array.from({ length: MAX_SPACES }, (_, i) => i + 1);
    const out = toggleSpace(full, 99);
    assert.equal(out.refused, "max");
    assert.equal(out.selection.length, MAX_SPACES);
    assert.equal(toggleSpace([7], 8, { max: 1 }).refused, "max"); // a single-space context
    assert.deepEqual(toggleSpace(full, 1).selection.length, MAX_SPACES - 1); // removing still works
  });

  it("refuses a newly selected switched-off space, but keeps one the booking holds", () => {
    assert.equal(toggleSpace([1], 2, { switchedOff: true }).refused, "switchedOff");
    // held: may stay, be removed and be added back
    assert.deepEqual(toggleSpace([1, 2], 2, { switchedOff: true, assigned: [2] }).selection, [1]);
    assert.deepEqual(toggleSpace([1], 2, { switchedOff: true, assigned: [2] }).selection, [1, 2]);
  });
});

describe("stale and switched-off flags (F1, F5)", () => {
  const ready = (rooms: { id: number; isAvailable?: boolean }[]) => ({ status: "ready" as const, rooms });

  it("flags only from an authoritative list, never removes anything", () => {
    const selection = [1, 2, 3];
    const flags = flagSelection(selection, ready([{ id: 1 }, { id: 3, isAvailable: false }]));
    assert.deepEqual(flags, [
      { id: 2, reason: "missing" },
      { id: 3, reason: "switchedOff" },
    ]);
    assert.deepEqual(selection, [1, 2, 3]);
  });

  it("a loading, failed or never-loaded list flags nothing", () => {
    for (const status of ["loading", "error", "idle"] as const) {
      assert.deepEqual(flagSelection([1, 2], { status }), []);
    }
  });

  it("spaces the booking already holds are not flagged, even unlisted or switched off", () => {
    const flags = flagSelection([1, 2], ready([{ id: 2, isAvailable: false }]), [1, 2]);
    assert.deepEqual(flags, []);
  });

  it("blocks an empty or flagged selection", () => {
    assert.equal(selectionBlocker([], []), SPACE_MESSAGES.required);
    assert.equal(selectionBlocker([1], [{ id: 1, reason: "missing" }]), SPACE_MESSAGES.flagged);
    assert.equal(selectionBlocker([1], []), null);
  });
});

describe("request space fields (F4)", () => {
  it("create: one space is today's room_id only; several add room_ids in order; none throws", () => {
    assert.deepEqual(createSpaceFields([12]), { room_id: 12 });
    assert.equal("room_ids" in createSpaceFields([12]), false);
    assert.deepEqual(createSpaceFields([12, 15, 9]), { room_id: 12, room_ids: [12, 15, 9] });
    assert.throws(() => createSpaceFields([]), RangeError);
  });

  it("edit: unchanged keeps the loaded primary only — the server keeps every space", () => {
    assert.deepEqual(editSpaceFields([12, 15], [12, 15]), { roomId: 12 });
  });

  it("edit: a single-room booking that stays single is exactly today's request", () => {
    assert.deepEqual(editSpaceFields([12], [12]), { roomId: 12 });
    assert.deepEqual(editSpaceFields([12], [15]), { roomId: 15 });
    assert.deepEqual(editSpaceFields([], [15]), { roomId: 15 }); // e.g. after a location change
  });

  it("edit: add, remove, change main, replace and reduce send the full ordered set", () => {
    assert.deepEqual(editSpaceFields([12, 15], [12, 15, 9]), { roomId: 12, roomIds: [12, 15, 9] });
    assert.deepEqual(editSpaceFields([12, 15], [12]), { roomId: 12, roomIds: [12] });
    assert.deepEqual(editSpaceFields([12, 15], [15, 12]), { roomId: 15, roomIds: [15, 12] });
    assert.deepEqual(editSpaceFields([12, 15], [20, 21]), { roomId: 20, roomIds: [20, 21] });
    assert.deepEqual(editSpaceFields([12], [12, 3]), { roomId: 12, roomIds: [12, 3] });
  });

  it("edit: never an empty set — the Backend would delete every slot", () => {
    assert.throws(() => editSpaceFields([12, 15], []), RangeError);
    assert.throws(() => editSpaceFields([12], [0, -1]), RangeError);
  });
});

describe("fingerprint and approval binding (R1, R4)", () => {
  it("the spaces fingerprint is ordered", () => {
    assert.equal(spacesFingerprint([12, 15]), "12,15");
    assert.notEqual(spacesFingerprint([12, 15]), spacesFingerprint([15, 12]));
    assert.equal(spacesFingerprint([12, 15, 12]), spacesFingerprint([12, 15]));
  });

  it("verifyAssignedSpaces: only the reply's complete space set can confirm a multi-space request (V1)", () => {
    const slots = (ids: number[]) => ids.map((id, i) => ({ id: 100 + i, room_id: id, room: { id, name: `Room ${id}` } }));
    // 2bbd0fa: room_ids (primary first) + loaded time_slots
    const saved = { room_id: 12, room_ids: [12, 15, 9], time_slots: slots([12, 15, 9]) };
    assert.deepEqual(verifyAssignedSpaces(saved, [12, 15, 9]), { kind: "confirmed" });
    assert.deepEqual(verifyAssignedSpaces(saved, [12, 9, 15]), { kind: "confirmed" }); // same set, same main
    // a different main space, or a different set, contradicts the request
    const otherMain = verifyAssignedSpaces({ room_id: 15, room_ids: [15, 12, 9], time_slots: slots([15, 12, 9]) }, [12, 15, 9]);
    assert.equal(otherMain.kind, "contradicted");
    // an older server: a valid booking that kept only the first space
    const firstOnly = verifyAssignedSpaces({ room_id: 12, room_ids: [12], time_slots: slots([12]) }, [12, 15, 9]);
    assert.deepEqual(firstOnly, { kind: "contradicted", held: [12], heldNames: ["Room 12"] });
    // no slots, or none of the fields at all: the booking exists, its spaces are unconfirmed
    assert.deepEqual(verifyAssignedSpaces({ room_id: 12 }, [12, 15]), { kind: "unconfirmed" });
    assert.deepEqual(verifyAssignedSpaces({ room_id: 12, room_ids: [12, 15] }, [12, 15]), { kind: "unconfirmed" });
    assert.deepEqual(verifyAssignedSpaces({ room_id: 12, time_slots: "x" }, [12, 15]), { kind: "unconfirmed" });
    assert.deepEqual(verifyAssignedSpaces(null, [12, 15]), { kind: "unconfirmed" });
    assert.deepEqual(verifyAssignedSpaces(saved, []), { kind: "unconfirmed" });
  });

  it("an approval is used only for the exact request it was given for", () => {
    const binding = { token: "tok", fingerprint: "A" };
    assert.equal(approvalFor(binding, "A"), "tok");
    assert.equal(approvalFor(binding, "B"), null);
    assert.equal(approvalFor(null, "A"), null);
  });
});

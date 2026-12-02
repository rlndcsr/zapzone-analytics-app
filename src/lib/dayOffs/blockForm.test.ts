import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  blockFormError,
  blockFormErrors,
  blockUpdatedMessage,
  blockUpdatePayload,
  olderPartnersOf,
  recordedRoleLabel,
  windowFromSource,
  blockPayload,
  changedFieldRows,
  formatChangeValue,
  type BlockFormInput,
} from "./blockForm.ts";

const valid: BlockFormInput = {
  locationId: 3,
  windowChoice: "full_day",
  opensAt: "",
  closesAt: "",
  scope: "location",
  selected: { packages: [], rooms: [], attractions: [], events: [] },
  groupName: " Acme party ",
  reason: " Private buyout ",
  isRecurring: false,
};

describe("blockFormError", () => {
  it("lets a complete full-day block save", () => {
    assert.equal(blockFormError(valid, ["2026-12-24"]), null);
  });

  it("asks for each missing piece in the web form's order", () => {
    assert.equal(blockFormError({ ...valid, locationId: null }, ["2026-12-24"]), "Choose a location.");
    assert.equal(blockFormError(valid, []), "Choose a date.");
    assert.equal(
      blockFormError({ ...valid, windowChoice: null }, ["2026-12-24"]),
      "Choose a full-day closure or the hours it stays open.",
    );
    assert.equal(blockFormError({ ...valid, scope: null }, ["2026-12-24"]), "Choose what to block.");
    assert.equal(
      blockFormError({ ...valid, scope: "rooms" }, ["2026-12-24"]),
      "Choose at least one of the rooms.",
    );
    assert.equal(
      blockFormError({ ...valid, groupName: "  " }, ["2026-12-24"]),
      "Enter the group or event this block is for.",
    );
    assert.equal(blockFormError({ ...valid, reason: "" }, ["2026-12-24"]), "Enter the reason for this block.");
  });

  it("checks the hours of an operating window", () => {
    const window = { ...valid, windowChoice: "operating_window" as const };
    assert.equal(blockFormError(window, ["2026-12-24"]), "Enter the time it opens, the time it closes, or both.");
    assert.equal(blockFormError({ ...window, opensAt: "12:00", closesAt: "16:00" }, ["2026-12-24"]), null);
  });
});

describe("blockPayload", () => {
  it("sends a full day with no hours and the trimmed group and reason", () => {
    assert.deepEqual(blockPayload(valid, "2026-12-24"), {
      location_id: 3,
      date: "2026-12-24",
      block_type: "full_day",
      opens_at: null,
      closes_at: null,
      scope: "location",
      reason: "Private buyout",
      group_name: "Acme party",
      is_recurring: false,
    });
  });

  it("sends the hours and only the chosen kind's ids, never the older closed-hours fields", () => {
    const payload = blockPayload(
      {
        ...valid,
        windowChoice: "operating_window",
        opensAt: "12:00",
        closesAt: "",
        scope: "rooms",
        selected: { packages: [9], rooms: [4, 5], attractions: [], events: [] },
      },
      "2026-12-24",
    );
    assert.equal(payload.opens_at, "12:00");
    assert.equal(payload.closes_at, null);
    assert.deepEqual(payload.room_ids, [4, 5]);
    assert.equal(payload.package_ids, undefined);
    assert.equal("time_start" in payload, false);
  });
});

describe("change history wording", () => {
  it("formats saved values as the web does", () => {
    assert.equal(formatChangeValue("block_type", "operating_window"), "Open for set hours");
    assert.equal(formatChangeValue("opens_at", "16:30"), "4:30 PM");
    assert.equal(formatChangeValue("is_recurring", false), "No");
    assert.equal(formatChangeValue("room_ids", [4, 5]), "2 chosen (#4, #5)");
    assert.equal(formatChangeValue("reason", null), "—");
  });

  it("lists before → after only for changed, known fields", () => {
    const rows = changedFieldRows({
      id: 1,
      dayOffId: 7,
      action: "updated",
      summary: "Changed the hours",
      changedByName: "Sam Lee",
      changedByRole: "location_manager",
      locationName: "Farmington",
      previousLocationName: null,
      before: { opens_at: "12:00", updated_by: 1 },
      after: { opens_at: "13:00", updated_by: 2 },
      changedFields: ["opens_at", "updated_by"],
      context: {},
      createdAt: null,
    });
    assert.deepEqual(rows, [{ label: "Opens at", before: "12:00 PM", after: "1:00 PM" }]);
  });
});

describe("blockFormErrors", () => {
  it("is empty for a block that can save", () => {
    assert.deepEqual(blockFormErrors(valid, ["2026-12-24"]), {});
  });
  it("keys each problem by field in the web's words", () => {
    const errors = blockFormErrors(
      { ...valid, locationId: null, windowChoice: null, scope: "rooms", groupName: "", reason: "" },
      [],
    );
    assert.equal(errors.location_id, "Choose the location to block.");
    assert.equal(errors.date, "Pick the date to block.");
    assert.equal(errors.block_type, "Choose a full-day closure or the hours it stays open.");
    assert.equal(errors.room_ids, "Choose at least one of the rooms.");
    assert.equal(errors.group_name, "Enter the group or event this block is for.");
    assert.equal(errors.reason, "Enter the reason for this block.");
  });
  it("refuses a yearly block on February 29 unless it already sits there", () => {
    const yearly = { ...valid, isRecurring: true };
    assert.match(blockFormErrors(yearly, ["2028-02-29"]).date ?? "", /February 29/);
    assert.deepEqual(blockFormErrors(yearly, ["2028-02-29"], { keepsOwnLeapDay: true }), {});
    assert.deepEqual(blockFormErrors(valid, ["2028-02-29"]), {});
  });
});

describe("blockUpdatePayload", () => {
  it("keeps the block's location by leaving location_id out", () => {
    const payload = blockUpdatePayload(valid, "2026-12-24");
    assert.equal("location_id" in payload, false);
    assert.equal(payload.date, "2026-12-24");
  });
});

describe("blockUpdatedMessage", () => {
  it("matches the web's toasts", () => {
    assert.deepEqual(blockUpdatedMessage("Nothing changed", 0), { message: "Nothing changed.", type: "info" });
    assert.equal(
      blockUpdatedMessage("Day off updated", 1).message,
      "Block updated. 1 older block for the same day was merged into it.",
    );
    assert.equal(blockUpdatedMessage("Day off updated", 0).message, "Block updated.");
  });
});

describe("recordedRoleLabel", () => {
  it("uses the web's wording", () => {
    assert.equal(recordedRoleLabel("company_admin"), "Company admin");
    assert.equal(recordedRoleLabel("location_manager"), "Location manager");
    assert.equal(recordedRoleLabel(null), "");
  });
});

const older = (over: Partial<Parameters<typeof windowFromSource>[0] & object>) => ({
  id: 1,
  blockType: "legacy_closure" as const,
  locationId: 3,
  date: "2026-01-01",
  isRecurring: false,
  packageIds: [],
  roomIds: [],
  attractionIds: [],
  eventIds: [],
  timeStart: null as string | null,
  timeEnd: null as string | null,
  opensAt: null as string | null,
  closesAt: null as string | null,
  ...over,
});

describe("windowFromSource", () => {
  it("reads 'Closed until 3:00 PM' as open from 3:00 PM", () => {
    assert.deepEqual(windowFromSource(older({ timeEnd: "15:00:00" })), {
      choice: "operating_window",
      opensAt: "15:00",
      closesAt: "",
    });
  });
  it("combines an older morning and evening closure into one window", () => {
    const morning = older({ id: 1, timeEnd: "10:00:00" });
    const evening = older({ id: 2, timeStart: "20:00:00" });
    assert.deepEqual(windowFromSource(morning, [evening]), {
      choice: "operating_window",
      opensAt: "10:00",
      closesAt: "20:00",
    });
  });
  it("leaves a closure in the middle of the day unchosen", () => {
    assert.equal(windowFromSource(older({ timeStart: "12:00", timeEnd: "14:00" })).choice, null);
  });
  it("keeps the current formats as they are", () => {
    assert.equal(windowFromSource(older({ blockType: "full_day" })).choice, "full_day");
    assert.deepEqual(
      windowFromSource(older({ blockType: "operating_window", opensAt: "09:00:00", closesAt: "17:00:00" })),
      { choice: "operating_window", opensAt: "09:00", closesAt: "17:00" },
    );
  });
});

describe("olderPartnersOf", () => {
  it("finds the other older block for the same day, place and items", () => {
    const source = older({ id: 1, timeEnd: "10:00" });
    const partner = older({ id: 2, timeStart: "20:00" });
    const otherDay = older({ id: 3, date: "2026-01-02" });
    const otherItems = older({ id: 4, roomIds: [7] });
    const current = older({ id: 5, blockType: "full_day" as never });
    assert.deepEqual(
      olderPartnersOf(source, [source, partner, otherDay, otherItems, current, partner]).map((b) => b.id),
      [2],
    );
  });
});

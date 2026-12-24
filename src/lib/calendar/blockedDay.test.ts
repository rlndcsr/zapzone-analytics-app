import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ScheduleBlockedPeriod } from "../../services/scheduleWindowService.ts";
import {
  blockBookingRoute,
  blockedPeriodLine,
  blockKindsFor,
  blocksSpanLocations,
  sharedBlockLocationId,
} from "./blockedDay.ts";

const period = (over: Partial<ScheduleBlockedPeriod> = {}): ScheduleBlockedPeriod => ({
  id: 1,
  location_id: 3,
  location_name: "Brighton",
  window_label: "Open only 12:00 PM – 5:00 PM",
  scope: "location",
  scope_label: "Entire location",
  reason: "Christmas",
  group_name: "Christmas Eve",
  set_by: { name: "Joshua Brian" },
  ...over,
});

describe("blockKindsFor", () => {
  it("offers a package booking for a whole-location block", () => {
    assert.deepEqual(blockKindsFor([period()]), ["package"]);
  });

  it("maps each scope like the web, in the web's order", () => {
    assert.deepEqual(
      blockKindsFor([
        period({ scope: "events" }),
        period({ scope: "attractions" }),
        period({ scope: "rooms" }),
      ]),
      ["space", "attraction", "event"],
    );
    assert.deepEqual(blockKindsFor([period({ scope: "mixed" })]), ["package", "space"]);
    assert.deepEqual(blockKindsFor([period({ scope: null })]), ["package"]);
  });
});

describe("locations", () => {
  it("shares a venue only when every block names the same one", () => {
    assert.equal(sharedBlockLocationId([period(), period({ id: 2 })]), 3);
    assert.equal(sharedBlockLocationId([period(), period({ id: 2, location_id: 4 })]), null);
    assert.equal(sharedBlockLocationId([period({ location_id: null })]), null);
  });

  it("names venues only when the blocks span several", () => {
    assert.equal(blocksSpanLocations([period()]), false);
    assert.equal(blocksSpanLocations([period(), period({ id: 2, location_id: 4 })]), true);
  });
});

describe("blockedPeriodLine", () => {
  it("reads like the web banner", () => {
    const line = blockedPeriodLine(period(), false);
    assert.equal(
      `${line.prefix}${line.name}${line.detail}`,
      "Christmas Eve — Entire location: Open only 12:00 PM – 5:00 PM · Christmas · set by Joshua Brian",
    );
  });

  it("drops what is missing and prefixes the venue when asked", () => {
    const line = blockedPeriodLine(
      period({ group_name: null, reason: null, set_by: null }),
      true,
    );
    assert.equal(
      `${line.prefix}${line.name}${line.detail}`,
      "Brighton · Blocked — Entire location: Open only 12:00 PM – 5:00 PM",
    );
  });
});

describe("blockBookingRoute", () => {
  it("opens the booking form for the day with no time picked", () => {
    assert.deepEqual(blockBookingRoute("package", 3, "2026-12-24"), {
      pathname: "/bookings/create-booking",
      params: { location_id: "3", date: "2026-12-24" },
    });
  });

  it("sends the other kinds to their own screens", () => {
    assert.equal(blockBookingRoute("space", 3, "2026-12-24").pathname, "/bookings/manual-booking");
    assert.equal(blockBookingRoute("attraction", 3, "2026-12-24").pathname, "/attractions/create-purchase");
    assert.equal(blockBookingRoute("event", 3, "2026-12-24").pathname, "/events/create-purchase");
  });
});

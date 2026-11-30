import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { bookingUpdateBody } from "./bookingUpdateBody.ts";

const wire = (v: unknown) => JSON.stringify(v);

describe("PUT /bookings body — unchanged for every existing caller", () => {
  it("Edit Duration: duration only", () => {
    assert.equal(wire(bookingUpdateBody({ duration: 90, durationUnit: "minutes" })), wire({ duration: 90, duration_unit: "minutes" }));
  });

  it("Process Payment (WS5): amount paid and status only", () => {
    assert.equal(
      wire(bookingUpdateBody({ amountPaid: 140, status: "confirmed" })),
      wire({ status: "confirmed", amount_paid: 140 }),
    );
  });

  it("Edit Booking without spaces: today's keys and order; a null room is omitted", () => {
    const body = bookingUpdateBody({
      locationId: 3,
      packageId: 7,
      roomId: 12,
      customerName: "Test Guest",
      date: "2026-12-05",
      time: "15:00",
      participants: 10,
      customerNotes: null,
      sendEmail: true,
      appliedFees: [],
      overlapOverrideToken: "tok",
    });
    assert.deepEqual(Object.keys(body), [
      "location_id",
      "package_id",
      "room_id",
      "guest_name",
      "booking_date",
      "booking_time",
      "participants",
      "notes",
      "send_notification",
      "applied_fees",
      "overlap_override_token",
    ]);
    assert.equal(body.applied_fees, null);
    assert.equal("room_id" in bookingUpdateBody({ roomId: null }), false);
  });
});

describe("space fields (V3, KL-BOOK-021)", () => {
  it("omitted list → no room_ids: the booking keeps its spaces", () => {
    assert.equal("room_ids" in bookingUpdateBody({ roomId: 12 }), false);
  });

  it("a valid replacement set is sent in order, right after room_id", () => {
    const body = bookingUpdateBody({ roomId: 15, roomIds: [15, 12, 9] });
    assert.deepEqual(body.room_ids, [15, 12, 9]);
    assert.deepEqual(Object.keys(body).slice(0, 2), ["room_id", "room_ids"]);
  });

  it("an empty or invalid replacement is refused before any request — never turned into another edit", () => {
    assert.throws(() => bookingUpdateBody({ roomId: 12, roomIds: [] }), RangeError);
    assert.throws(() => bookingUpdateBody({ roomIds: [] }), RangeError);
    assert.throws(() => bookingUpdateBody({ roomId: 12, roomIds: [12, 12] }), RangeError);
    assert.throws(() => bookingUpdateBody({ roomId: 12, roomIds: [12, 0] }), RangeError);
    assert.throws(() => bookingUpdateBody({ roomId: 15, roomIds: [12, 15] }), RangeError); // room_id must lead
    assert.throws(() => bookingUpdateBody({ roomIds: [12, 15] }), RangeError); // and must be present
  });

  it("a room_id that the server would read as 'no space' is refused", () => {
    assert.throws(() => bookingUpdateBody({ roomId: 0 }), RangeError);
    assert.throws(() => bookingUpdateBody({ roomId: -3 }), RangeError);
  });
});

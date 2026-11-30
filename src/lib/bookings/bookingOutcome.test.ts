import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  classifyCreateFailure,
  classifyCreateReply,
  classifyUpdateFailure,
  classifyUpdateReply,
  createdSpacesUnconfirmedNotice,
  existingBookingNotice,
  updatedSpacesUnconfirmedNotice,
  STALE_APPROVAL_NOTICE,
  UNKNOWN_CREATE_NOTICE,
  UNKNOWN_UPDATE_NOTICE,
  unresolvedCreatePrompt,
  UNRESOLVED_UPDATE_PROMPT,
} from "./bookingOutcome.ts";

const booking = (data: Record<string, unknown> = {}, message = "Booking created successfully") => ({
  success: true,
  message,
  data: { id: 501, reference_number: "BK-TEST", room_ids: [12, 15], ...data },
});

describe("create replies (R2)", () => {
  it("201 with a valid booking is a NEW booking", () => {
    assert.deepEqual(classifyCreateReply({ status: 201, body: booking() }), {
      kind: "created",
      id: 501,
      referenceNumber: "BK-TEST",
    });
  });

  it("200 is the server's EXISTING pending booking for this checkout — never a new one", () => {
    assert.deepEqual(classifyCreateReply({ status: 200, body: booking({}, "Booking already exists") }), {
      kind: "existing",
      id: 501,
      referenceNumber: "BK-TEST",
    });
    // decided by status, not wording
    assert.equal(classifyCreateReply({ status: 200, body: booking({}, "Something else") }).kind, "existing");
  });

  it("an id alone proves nothing: malformed or unexpected replies are unknown", () => {
    const bad: [number | null, unknown][] = [
      [201, null],
      [201, "ok"],
      [201, { success: true }],
      [201, { success: false, data: { id: 1 } }],
      [201, booking({ id: 0 })],
      [201, booking({ id: "501" })],
      [201, { data: { id: 501 } }],
      [202, booking()],
      [204, booking()],
      [null, booking()],
    ];
    for (const [status, body] of bad) {
      assert.equal(classifyCreateReply({ status, body }).kind, "unknown", JSON.stringify([status, body]));
    }
  });
});

describe("create failures (F2)", () => {
  it("409 ALREADY_BOOKED names the earlier booking", () => {
    const out = classifyCreateFailure({
      status: 409,
      body: {
        success: false,
        code: "ALREADY_BOOKED",
        message: "This booking was already saved (reference BK-1). Check it in Bookings before taking payment again.",
        reference_number: "BK-1",
        booking_id: 77,
      },
    });
    assert.equal(out.kind, "alreadyBooked");
    assert.equal(out.kind === "alreadyBooked" && out.id, 77);
    assert.equal(out.kind === "alreadyBooked" && out.referenceNumber, "BK-1");
  });

  it("409 requires_override is approvable; without it a refusal", () => {
    const conflict = { success: false, message: "These spaces are not free then: A. Nothing was saved.", conflicts: ["A"] };
    assert.equal(classifyCreateFailure({ status: 409, body: { ...conflict, requires_override: true } }).kind, "approvable");
    assert.equal(classifyCreateFailure({ status: 409, body: { ...conflict, requires_override: false } }).kind, "refused");
    assert.equal(classifyCreateFailure({ status: 409, body: conflict }).kind, "refused");
  });

  it("403 / 422 with the controller's shapes are refusals; others unknown", () => {
    assert.equal(classifyCreateFailure({ status: 403, body: { success: false, message: "x" } }).kind, "refused");
    assert.equal(classifyCreateFailure({ status: 422, body: { message: "x", errors: { room_ids: ["x"] } } }).kind, "refused");
    const priceMismatch = classifyCreateFailure({
      status: 422,
      body: { success: false, code: "CUSTOM_PRICE_MISMATCH", message: "x" },
    });
    assert.equal(priceMismatch.kind === "refused" && priceMismatch.code, "CUSTOM_PRICE_MISMATCH");
    for (const [status, body] of [
      [0, undefined],
      [404, { message: "x" }],
      [429, { success: false, message: "x" }],
      [500, { success: false, message: "x" }],
      [502, null],
      [504, null],
      [403, null],
      [422, { message: "x" }],
      [409, "<html>"],
    ] as const) {
      assert.equal(classifyCreateFailure({ status, body }).kind, "unknown", `${status}`);
    }
    assert.equal(classifyCreateFailure(null).kind, "unknown");
  });
});

describe("update replies and failures", () => {
  it("only a 200 carrying THIS booking confirms the update", () => {
    assert.equal(classifyUpdateReply({ status: 200, body: booking() }, 501).kind, "updated");
    assert.equal(classifyUpdateReply({ status: 200, body: booking({ id: 502 }) }, 501).kind, "unknown");
    assert.equal(classifyUpdateReply({ status: 200, body: null }, 501).kind, "unknown");
    assert.equal(classifyUpdateReply({ status: 201, body: booking() }, 501).kind, "unknown");
    assert.equal(classifyUpdateReply({ status: null, body: booking() }, 501).kind, "unknown");
  });

  it("classifies update failures like creates", () => {
    assert.equal(classifyUpdateFailure({ status: 409, body: { success: false, message: "x", requires_override: true } }).kind, "approvable");
    assert.equal(
      classifyUpdateFailure({ status: 422, body: { success: false, message: "This booking uses several spaces." } }).kind,
      "refused",
    );
    assert.equal(classifyUpdateFailure({ status: 500, body: { message: "x" } }).kind, "unknown");
    assert.equal(classifyUpdateFailure({ status: 0, body: undefined }).kind, "unknown");
  });
});

describe("copy", () => {
  const BANNED = /\bfailed\b|try again/i;
  it("unknown outcomes say the operation may have been saved, never that it failed", () => {
    const prompts = [
      unresolvedCreatePrompt([{ summary: "2026-12-05 15:00, 2 spaces", at: 0 }]),
      unresolvedCreatePrompt([
        { summary: "a", at: 0 },
        { summary: "2026-12-06 10:00", at: 0 },
      ]),
    ];
    for (const n of [UNKNOWN_CREATE_NOTICE, UNKNOWN_UPDATE_NOTICE, UNRESOLVED_UPDATE_PROMPT, ...prompts]) {
      assert.doesNotMatch(`${n.title} ${n.message}`, BANNED);
      assert.match(n.message, /may/);
    }
    assert.match(UNKNOWN_CREATE_NOTICE.message, /This attempt didn't start a payment/);
    assert.match(prompts[1].message, /^2 earlier booking attempts \(the latest: 2026-12-06 10:00/);
  });

  it("an existing booking (200 replay / ALREADY_BOOKED) names its reference; this attempt started no payment (V2)", () => {
    const n = existingBookingNotice("BK-1");
    assert.match(n.message, /^Booking BK-1 already exists\./);
    assert.match(n.message, /This attempt didn't start a payment\./);
    assert.match(n.message, /Check the booking's payments before collecting or recording any payment/);
    // says nothing about whether the earlier attempt took one, and never suggests checking out again
    assert.doesNotMatch(n.message, /no payment was taken|took no payment|again|re-?create|checkout/i);
    assert.match(existingBookingNotice(null).message, /^This booking already exists\./);
    assert.match(STALE_APPROVAL_NOTICE.message, /approval no longer applies/);
  });

  it("a multi-space booking whose spaces aren't confirmed: saved, check its spaces, no payment (V1)", () => {
    const unconfirmed = createdSpacesUnconfirmedNotice("BK-2", 3, null);
    assert.match(unconfirmed.message, /^Booking BK-2 was saved, but the app couldn't confirm that all 3 spaces were reserved/);
    assert.match(unconfirmed.message, /don't create it again/);
    assert.match(unconfirmed.message, /This attempt didn't start a payment/);
    const contradicted = createdSpacesUnconfirmedNotice("BK-2", 3, ["Room A"]);
    assert.match(contradicted.message, /it holds Room A instead of the 3 spaces chosen/);
    assert.match(updatedSpacesUnconfirmedNotice(null).message, /couldn't confirm its new spaces/);
    assert.match(updatedSpacesUnconfirmedNotice(["Room A", "Room B"]).message, /holds Room A, Room B instead/);
  });
});

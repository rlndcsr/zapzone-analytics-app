import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  apiFailureReport,
  clientErrorReportMessage,
  DUPLICATE_RECEIPT_REPORT,
} from "./reportRedaction.ts";

// lib/api.ts's report message at b738211, frozen.
const before = (status: number, data: unknown) => {
  const d = data as { message?: unknown } | null;
  return (typeof d?.message === "string" && d.message) || `Request failed with status ${status}`;
};

// Synthetic sentinel receipt numbers — shaped to slip past any pattern check.
const SENTINELS = ["SENTINEL-RCPT-7731", "R12345", "AMOUNT", "external_reference_x"];

/** Every way a hostile or careless reply could carry a sentinel back. */
const echoing = (s: string) => ({
  success: false,
  message: `Receipt ${s} is already recorded on this booking or purchase (payment #12).`,
  error: s,
  error_code: s,
  errors: { [s]: [`${s} is invalid`], amount: [`${s}`], external_reference: [`The ${s} is too long.`] },
  data: { external_reference: s, nested: { deeper: s } },
});

describe("client error report message", () => {
  it("never forwards the duplicate-receipt message, on any request", () => {
    const dup = {
      success: false,
      message: "Receipt SENTINEL-RCPT-7731 is already recorded on this booking or purchase (payment #12).",
      error_code: "DUPLICATE_RECEIPT",
    };
    for (const redact of [true, false]) {
      assert.equal(clientErrorReportMessage(409, dup, redact), DUPLICATE_RECEIPT_REPORT);
    }
    assert.equal(DUPLICATE_RECEIPT_REPORT, "Duplicate receipt refused");
  });

  it("a payment-recording request reports only its status and allowlisted field names", () => {
    assert.equal(
      clientErrorReportMessage(422, { message: "x", errors: { external_reference: ["x"], amount: ["y"] } }, true),
      "Payment recording refused (status 422; fields external_reference, amount)",
    );
    // server-chosen error codes and unknown keys are never repeated, whatever their shape
    assert.equal(
      clientErrorReportMessage(409, { message: "x", error_code: "SOMETHING_ELSE" }, true),
      "Payment recording refused (status 409)",
    );
    assert.equal(
      clientErrorReportMessage(422, { message: "x", errors: { R12345: ["y"], "a.b": ["z"] } }, true),
      "Payment recording refused (status 422)",
    );
    for (const [status, data] of [[500, null], [404, "<html>"], [401, { message: "Unauthenticated." }]] as const) {
      assert.equal(clientErrorReportMessage(status, data, true), `Payment recording refused (status ${status})`);
    }
  });

  it("every other request reports exactly what it did before", () => {
    const cases: [number, unknown][] = [
      [401, { message: "Unauthenticated." }],
      [422, { message: "The name field is required.", errors: { name: ["x"] } }],
      [409, { message: "Conflict", error_code: "BLOCKED_PERIOD" }],
      [500, { message: "" }],
      [500, null],
      [404, "<html>"],
      [400, { message: 42 }],
    ];
    for (const [status, data] of cases) {
      assert.equal(clientErrorReportMessage(status, data, false), before(status, data));
    }
  });
});

describe("the report payload apiRequest sends", () => {
  it("never carries a sentinel receipt for a payment-recording request, whatever the reply holds", () => {
    for (const s of SENTINELS) {
      for (const status of [400, 403, 409, 422, 429, 500, 502, 503]) {
        const report = apiFailureReport({
          status,
          data: echoing(s),
          method: "POST",
          path: "/api/payments",
          requestId: "req-1",
          redact: true,
        });
        assert.doesNotMatch(JSON.stringify(report), new RegExp(s), `${s} @ ${status}`);
        assert.equal(report.kind, "api");
        assert.equal(report.status, status);
        assert.equal(report.action, "POST /api/payments");
        assert.equal(report.requestId, "req-1");
        assert.equal(report.stack, undefined);
      }
    }
  });

  it("keeps every other request's diagnostics as they were", () => {
    const report = apiFailureReport({
      status: 422,
      data: { message: "The name field is required.", errors: { name: ["x"] } },
      method: "PUT",
      path: "/api/bookings/5?include=x",
      requestId: null,
      redact: false,
    });
    assert.deepEqual(report, {
      kind: "api",
      status: 422,
      message: "The name field is required.",
      action: "PUT /api/bookings/5",
      requestId: null,
    });
  });
});

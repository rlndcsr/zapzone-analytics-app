import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  addsNewPayment,
  blockedNotice,
  classifyRecordingFailure,
  classifyRecordingReply,
  createdRecordNotice,
  type ExpectedRecording,
  MATCHING_PAYMENT_COPY,
  RECEIPT_NOT_SAVED_COPY,
  recordedNote,
  recordingNotice,
  type RecordingOutcome,
  unconfirmedPromptCopy,
} from "./recordingOutcome.ts";

const expected: ExpectedRecording = {
  payableType: "booking",
  payableId: 501,
  amount: 40,
  method: "in-store",
  receipt: "TEST-0001",
};
const noReceipt: ExpectedRecording = { ...expected, receipt: null };

/** PaymentController L402–406: 201 with the created model (amount cast decimal:2). */
const created = (data: Record<string, unknown> = {}, message = "Payment created successfully") => ({
  success: true,
  message,
  data: {
    id: 9001,
    payable_type: "booking",
    payable_id: 501,
    amount: "40.00",
    method: "in-store",
    status: "completed",
    external_reference: "TEST-0001",
    channel: "in_store",
    ...data,
  },
});

/** A resolved request as the services return it (status via apiRequest's onSuccessStatus). */
const ok = (body: unknown, status: number | null = 201) => ({ status, body });

describe("F1 — confirmed success", () => {
  it("records the verified 201 body as a NEW payment (string amount, numeric or digit-string ids)", () => {
    const out = classifyRecordingReply(ok(created()), expected);
    assert.deepEqual(out, { kind: "recorded", paymentId: 9001, matchedExisting: false, receiptNotSaved: false });
    assert.equal(addsNewPayment(out), true);
    const digits = classifyRecordingReply(ok(created({ id: "9001", payable_id: "501", amount: 40 })), expected);
    assert.equal(digits.kind, "recorded");
  });

  it("tells a matching existing payment by its 200 status, not its wording", () => {
    const match = classifyRecordingReply(ok(created({}, "Payment already exists"), 200), expected);
    assert.deepEqual(match, { kind: "recorded", paymentId: 9001, matchedExisting: true, receiptNotSaved: false });
    // the Backend rewording its message can't make an existing payment look new
    for (const message of ["Payment was already recorded", "", undefined]) {
      const reworded = classifyRecordingReply(ok({ ...created(), message }, 200), expected);
      assert.equal(reworded.kind === "recorded" && reworded.matchedExisting, true, String(message));
      assert.equal(addsNewPayment(reworded), false);
    }
    // the matching status never rescues a contradictory body
    assert.equal(classifyRecordingReply(ok(created({ payable_id: 502 }, "Payment already exists"), 200), expected).kind, "unknown");
  });

  it("is unknown when the status is missing or unexpected, or the message contradicts it", () => {
    for (const status of [null, 202, 204, 206]) {
      assert.equal(classifyRecordingReply(ok(created(), status), expected).kind, "unknown", String(status));
    }
    assert.equal(classifyRecordingReply(ok(created({}, "Payment already exists"), 201), expected).kind, "unknown");
    assert.equal(classifyRecordingReply(ok(created({}, "Payment created successfully"), 200), expected).kind, "unknown");
  });

  it("only a confirmed NEW payment may add to a booking's amount paid", () => {
    const outcomes: RecordingOutcome[] = [
      { kind: "recorded", paymentId: 1, matchedExisting: true, receiptNotSaved: false },
      { kind: "rejected", reason: null },
      { kind: "duplicate", reason: null },
      { kind: "unknown" },
    ];
    for (const o of outcomes) assert.equal(addsNewPayment(o), false, JSON.stringify(o));
    assert.equal(addsNewPayment({ kind: "recorded", paymentId: 1, matchedExisting: false, receiptNotSaved: true }), true);
  });

  it("separates receipt saved / receipt not confirmed saved — the payment is recorded either way", () => {
    const saved = classifyRecordingReply(ok(created()), expected);
    assert.equal(saved.kind === "recorded" && !saved.receiptNotSaved, true);
    // an older server: the payment is recorded, its receipt isn't in the reply
    for (const ref of [undefined, null, "", "   "]) {
      const data = created();
      if (ref === undefined) delete (data.data as Record<string, unknown>).external_reference;
      else (data.data as Record<string, unknown>).external_reference = ref;
      const out = classifyRecordingReply(ok(data), expected);
      assert.equal(out.kind, "recorded", String(ref));
      assert.equal(out.kind === "recorded" && out.receiptNotSaved, true, String(ref));
      assert.equal(addsNewPayment(out), true);
    }
    // none sent, none saved
    const plain = classifyRecordingReply(ok(created({ external_reference: null })), noReceipt);
    assert.equal(plain.kind === "recorded" && plain.receiptNotSaved, false);
  });

  it("compares the saved receipt as the database does (trimmed, any case)", () => {
    assert.equal(classifyRecordingReply(ok(created({ external_reference: "test-0001" })), expected).kind, "recorded");
    assert.equal(classifyRecordingReply(ok(created({ external_reference: "TEST-9999" })), expected).kind, "unknown");
    assert.equal(classifyRecordingReply(ok(created({ external_reference: "TEST-0001" })), noReceipt).kind, "unknown");
    assert.equal(classifyRecordingReply(ok(created({ external_reference: 7 })), expected).kind, "unknown");
  });

  it("treats malformed, incomplete or contradictory replies as unknown — never recorded, never rejected", () => {
    const bad: unknown[] = [
      null,
      "ok",
      [],
      {},
      { success: false, data: created().data },
      { success: "true", data: created().data },
      { success: true },
      { success: true, data: [] },
      created({ id: 0 }),
      created({ id: -1 }),
      created({ id: 1.5 }),
      created({ id: "x" }),
      created({ id: undefined }),
      created({ payable_type: "ticket_order" }),
      created({ payable_id: 502 }),
      created({ amount: "41.00" }),
      created({ amount: "abc" }),
      created({ method: "cash" }),
      created({ status: "pending" }),
    ];
    for (const body of bad) {
      for (const status of [200, 201]) {
        assert.equal(classifyRecordingReply(ok(body, status), expected).kind, "unknown", JSON.stringify(body));
      }
    }
  });

  it("tolerates a half-cent of rounding on the amount", () => {
    assert.equal(classifyRecordingReply(ok(created({ amount: "40.004" })), expected).kind, "recorded");
    assert.equal(classifyRecordingReply(ok(created({ amount: "40.005" })), expected).kind, "unknown");
  });
});

describe("F2 — verified pre-write rejections", () => {
  const dup = {
    success: false,
    message: "Receipt TEST-0001 is already recorded on this booking or purchase (payment #12).",
    error_code: "DUPLICATE_RECEIPT",
  };

  it("409 with the top-level DUPLICATE_RECEIPT code is a duplicate", () => {
    assert.deepEqual(classifyRecordingFailure({ status: 409, body: dup }), {
      kind: "duplicate",
      reason: dup.message,
    });
  });

  it("any other 409 is unknown", () => {
    for (const body of [
      { success: false, message: "x" },
      { success: false, error_code: "CHARGE_IN_PROGRESS", message: "x" },
      { data: { error_code: "DUPLICATE_RECEIPT" } },
      null,
    ]) {
      assert.equal(classifyRecordingFailure({ status: 409, body }).kind, "unknown");
    }
    assert.equal(classifyRecordingFailure({ status: 422, body: dup }).kind, "unknown");
  });

  it("403 only with the controller/middleware body", () => {
    const denied = { success: false, message: "Forbidden: that booking or purchase belongs to another location" };
    assert.deepEqual(classifyRecordingFailure({ status: 403, body: denied }), {
      kind: "rejected",
      reason: denied.message,
    });
    assert.equal(classifyRecordingFailure({ status: 403, body: null }).kind, "unknown"); // proxy HTML
    assert.equal(classifyRecordingFailure({ status: 403, body: { message: "x" } }).kind, "unknown");
  });

  it("422 only with Laravel's validation body", () => {
    const invalid = {
      message: "The amount field must be at least 0.01.",
      errors: { amount: ["The amount field must be at least 0.01."] },
    };
    assert.deepEqual(classifyRecordingFailure({ status: 422, body: invalid }), {
      kind: "rejected",
      reason: invalid.message,
    });
    // the order-line guard's shape is for purchase payables these flows never send
    assert.equal(
      classifyRecordingFailure({ status: 422, body: { success: false, message: "This purchase is part of order X." } }).kind,
      "unknown",
    );
    assert.equal(classifyRecordingFailure({ status: 422, body: { message: "x", errors: {} } }).kind, "unknown");
  });

  it("timeouts, network failures, 5xx, 401 and anything unrecognised are unknown", () => {
    for (const status of [0, 400, 401, 404, 405, 413, 419, 429, 500, 502, 503, 504]) {
      assert.equal(
        classifyRecordingFailure({ status, body: { success: false, message: "x" } }).kind,
        "unknown",
        String(status),
      );
    }
    assert.equal(classifyRecordingFailure({ status: 0, body: undefined }).kind, "unknown");
    assert.equal(classifyRecordingFailure(null).kind, "unknown");
  });
});

describe("copy", () => {
  const BANNED = /failed|declined|not charged|try again|checkout/i;
  const outcomes: RecordingOutcome[] = [
    { kind: "rejected", reason: "The amount field must be at least 0.01." },
    { kind: "rejected", reason: null },
    { kind: "duplicate", reason: "Receipt X is already recorded on this booking or purchase (payment #12)." },
    { kind: "duplicate", reason: null },
    { kind: "unknown" },
  ];

  it("standalone notices never claim failure or success", () => {
    for (const subject of ["booking", "order"] as const) {
      for (const o of outcomes) {
        const n = recordingNotice(o, subject)!;
        assert.ok(n, o.kind);
        assert.doesNotMatch(`${n.title} ${n.message}`, BANNED);
        assert.notEqual(n.title, "Payment recorded");
        assert.notEqual(n.title, "Already recorded");
      }
    }
    assert.equal(recordingNotice({ kind: "unknown" }, "booking")!.title, "Payment status unknown");
    assert.equal(recordingNotice(outcomes[0], "booking")!.title, "Payment not recorded");
    assert.equal(recordingNotice(outcomes[2], "order")!.title, "Receipt already recorded");
  });

  it("a recorded payment keeps the screen's own copy, plus the matching or receipt note", () => {
    const plain: RecordingOutcome = { kind: "recorded", paymentId: 1, matchedExisting: false, receiptNotSaved: false };
    assert.equal(recordingNotice(plain, "booking"), null);
    assert.equal(recordedNote(plain), null);
    const match: RecordingOutcome = { ...plain, matchedExisting: true };
    assert.deepEqual(recordingNotice(match, "booking"), { title: "Already recorded", message: MATCHING_PAYMENT_COPY });
    assert.equal(MATCHING_PAYMENT_COPY, "A matching payment already exists. No new payment was added.");
    assert.equal(recordedNote(match), MATCHING_PAYMENT_COPY);
    assert.equal(recordedNote({ ...plain, receiptNotSaved: true }), RECEIPT_NOT_SAVED_COPY);
    assert.equal(recordedNote({ kind: "unknown" }), null);
  });

  it("created-but-not-recorded names the record and amount, and points to reconciliation", () => {
    const contexts = [
      { createdTitle: "Booking created" as const, subject: "booking" as const },
      { createdTitle: "Booking recorded" as const, subject: "booking" as const },
      { createdTitle: "Order created" as const, subject: "order" as const },
    ];
    for (const c of contexts) {
      const ctx = { ...c, reference: "REF-TEST", amountText: "$40.00" };
      for (const o of outcomes) {
        const n = createdRecordNotice(o, ctx)!;
        assert.ok(n.title.startsWith(`${c.createdTitle}, payment not`), n.title);
        assert.match(n.message, /REF-TEST/);
        assert.match(n.message, /\$40\.00/);
        assert.doesNotMatch(`${n.title} ${n.message}`, BANNED);
      }
      const rejected = createdRecordNotice(outcomes[0], ctx)!;
      assert.match(rejected.message, /administrator/);
      if (c.subject === "booking") assert.match(rejected.message, /may show this amount as paid/);
      else assert.match(rejected.message, /Record payment/);
      assert.match(createdRecordNotice({ kind: "unknown" }, ctx)!.title, /not confirmed$/);
      assert.match(createdRecordNotice(outcomes[2], ctx)!.title, /not added$/);
      assert.equal(
        createdRecordNotice({ kind: "recorded", paymentId: 1, matchedExisting: false, receiptNotSaved: false }, ctx),
        null,
      );
    }
  });

  it("the acknowledgement and in-progress notices", () => {
    const p = unconfirmedPromptCopy("booking", "$40.00");
    assert.match(p.message, /\$40\.00/);
    assert.match(p.message, /may already be recorded/);
    assert.match(p.message, /Verify its payments/);
    assert.doesNotMatch(p.message, BANNED);
    assert.match(blockedNotice("order").message, /already being recorded/);
  });
});

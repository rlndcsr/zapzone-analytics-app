import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import type { ExpectedRecording, RecordingFailure, RecordingReply } from "./recordingOutcome.ts";
import {
  createdRecordingOutcome,
  recordKey,
  recordWithGuard,
  type RecordWithGuardDeps,
  resetRecordingGuard,
  unconfirmedRecordingFor,
} from "./recordingGuard.ts";

const expected: ExpectedRecording = {
  payableType: "booking",
  payableId: 5,
  amount: 40,
  method: "in-store",
  receipt: "TEST-0001",
};
const okBody = {
  success: true,
  message: "Payment created successfully",
  data: { id: 1, payable_type: "booking", payable_id: 5, amount: "40.00", method: "in-store", status: "completed", external_reference: "TEST-0001" },
};
/** 201: a new payment. */
const ok: RecordingReply = { status: 201, body: okBody };
/** 200: the server already had a matching payment and added nothing. */
const matching: RecordingReply = { status: 200, body: { ...okBody, message: "Payment already exists" } };
const describeError = (err: unknown): RecordingFailure =>
  err && typeof err === "object" && "status" in err
    ? (err as { status: number; body: unknown })
    : null;

/** A send() the test settles by hand. */
function deferred() {
  let resolve!: (v: RecordingReply) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<RecordingReply>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let currentOwner = "token-A";
const base = (over: Partial<RecordWithGuardDeps> = {}): RecordWithGuardDeps => ({
  owner: "token-A",
  key: recordKey("booking", 5)!,
  expected,
  send: async () => ok,
  describeError,
  isOwnerCurrent: () => currentOwner === (over.owner ?? "token-A"),
  now: () => 1000,
  ...over,
});

beforeEach(() => {
  resetRecordingGuard();
  currentOwner = "token-A";
});

describe("record keys", () => {
  it("separate bookings from orders with the same id, and refuse bad ids", () => {
    assert.equal(recordKey("booking", 5), "booking:5");
    assert.equal(recordKey("ticket_order", 5), "ticket_order:5");
    assert.notEqual(recordKey("booking", 5), recordKey("ticket_order", 5));
    for (const bad of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
      assert.equal(recordKey("booking", bad), null);
    }
  });
});

describe("single flight", () => {
  it("two attempts on one record in the same tick send once; the second is blocked", async () => {
    const d = deferred();
    let sends = 0;
    const send = () => {
      sends += 1;
      return d.promise;
    };
    const first = recordWithGuard(base({ send }));
    const second = recordWithGuard(base({ send })); // e.g. Bookings "$" and check-in at once
    assert.deepEqual(await second, { kind: "blocked" });
    d.resolve(ok);
    assert.equal((await first).kind, "recorded");
    assert.equal(sends, 1);
  });

  it("a booking and an order with the same id record independently", async () => {
    const a = deferred();
    const b = deferred();
    const booking = recordWithGuard(base({ send: () => a.promise }));
    const order = recordWithGuard(
      base({
        key: recordKey("ticket_order", 5)!,
        expected: { ...expected, payableType: "ticket_order" },
        send: () => b.promise,
      }),
    );
    a.resolve(ok);
    b.resolve({ status: 201, body: { ...okBody, data: { ...okBody.data, payable_type: "ticket_order" } } });
    assert.equal((await booking).kind, "recorded");
    assert.equal((await order).kind, "recorded");
  });

  it("releases the lock after a throw, so the next attempt runs", async () => {
    const out = await recordWithGuard(base({ send: async () => { throw new Error("boom"); } }));
    assert.equal(out.kind, "unknown");
    const next = await recordWithGuard(base({ acknowledgedUnconfirmed: true }));
    assert.equal(next.kind, "recorded");
  });

  it("an older session's late reply is stale and can't free the newer session's lock", async () => {
    const old = deferred();
    const fresh = deferred();
    const oldAttempt = recordWithGuard(base({ send: () => old.promise }));

    currentOwner = "token-B"; // sign-out / account switch
    const newAttempt = recordWithGuard(base({ owner: "token-B", send: () => fresh.promise }));

    old.reject({ status: 0, body: undefined }); // the old request times out late
    assert.deepEqual(await oldAttempt, { kind: "stale" });
    // the old unknown left no mark for anyone
    assert.equal(unconfirmedRecordingFor("token-A", "booking:5"), null);
    assert.equal(unconfirmedRecordingFor("token-B", "booking:5"), null);

    // token-B still holds the lock
    const third = await recordWithGuard(base({ owner: "token-B" }));
    assert.deepEqual(third, { kind: "blocked" });
    fresh.resolve(ok);
    assert.equal((await newAttempt).kind, "recorded");
  });
});

describe("unconfirmed marks", () => {
  it("an unknown outcome marks the record; a later attempt needs acknowledgement and sends nothing", async () => {
    const out = await recordWithGuard(base({ send: async () => { throw { status: 504, body: null }; } }));
    assert.equal(out.kind, "unknown");
    assert.deepEqual(unconfirmedRecordingFor("token-A", "booking:5"), { amount: 40, at: 1000 });

    let sent = false;
    const again = await recordWithGuard(base({ send: async () => { sent = true; return ok; } }));
    assert.deepEqual(again, { kind: "needsAcknowledgement", amount: 40 });
    assert.equal(sent, false);
  });

  it("nothing about the earlier attempt clears the mark: refreshes, the acknowledgement, rejections, duplicates, matches", async () => {
    const unknown = async () => { throw { status: 0, body: undefined }; };
    const dup = async () => { throw { status: 409, body: { success: false, message: "Receipt …", error_code: "DUPLICATE_RECEIPT" } }; };
    const invalid = async () => { throw { status: 422, body: { message: "x", errors: { amount: ["x"] } } }; };
    const denied = async () => { throw { status: 403, body: { success: false, message: "Forbidden" } }; };

    for (const later of [dup, invalid, denied, async () => matching]) {
      resetRecordingGuard();
      await recordWithGuard(base({ send: unknown }));
      // reading — what a refresh that fails, shows nothing new, or shows a matching
      // payment amounts to: nothing calls into the guard — never clears it
      assert.ok(unconfirmedRecordingFor("token-A", "booking:5"));
      assert.ok(unconfirmedRecordingFor("token-A", "booking:5"));
      const out = await recordWithGuard(base({ acknowledgedUnconfirmed: true, send: later }));
      assert.notEqual(out.kind, "unknown");
      assert.deepEqual(unconfirmedRecordingFor("token-A", "booking:5"), { amount: 40, at: 1000 }, out.kind);
    }
  });

  it("an acknowledgement alone clears nothing; only an acknowledged NEW recorded payment drops the mark", async () => {
    await recordWithGuard(base({ send: async () => { throw { status: 0, body: undefined }; } }));
    // a new payment without acknowledgement can't even be sent
    assert.equal((await recordWithGuard(base({ send: async () => ok }))).kind, "needsAcknowledgement");
    assert.ok(unconfirmedRecordingFor("token-A", "booking:5"));
    // acknowledged + a confirmed NEW payment: the warning has done its job
    const out = await recordWithGuard(base({ acknowledgedUnconfirmed: true, send: async () => ok }));
    assert.equal(out.kind === "recorded" && !out.matchedExisting, true);
    assert.equal(unconfirmedRecordingFor("token-A", "booking:5"), null);
  });

  it("a later unknown keeps the original mark (the earliest unresolved attempt)", async () => {
    await recordWithGuard(base({ send: async () => { throw { status: 500, body: null }; } }));
    const out = await recordWithGuard(
      base({
        acknowledgedUnconfirmed: true,
        expected: { ...expected, amount: 25 },
        now: () => 2000,
        send: async () => { throw { status: 0, body: undefined }; },
      }),
    );
    assert.equal(out.kind, "unknown");
    assert.deepEqual(unconfirmedRecordingFor("token-A", "booking:5"), { amount: 40, at: 1000 });
  });

  it("a reply without a usable status is unknown and marks the record", async () => {
    const out = await recordWithGuard(base({ send: async () => ({ status: null, body: okBody }) }));
    assert.equal(out.kind, "unknown");
    assert.ok(unconfirmedRecordingFor("token-A", "booking:5"));
  });

  it("blocked and stale results leave the mark alone", async () => {
    await recordWithGuard(base({ send: async () => { throw { status: 0, body: undefined }; } }));
    const d = deferred();
    const inFlight = recordWithGuard(base({ acknowledgedUnconfirmed: true, send: () => d.promise }));
    assert.deepEqual(await recordWithGuard(base({ acknowledgedUnconfirmed: true })), { kind: "blocked" });
    assert.ok(unconfirmedRecordingFor("token-A", "booking:5"));
    currentOwner = "token-B";
    d.resolve(ok);
    assert.deepEqual(await inFlight, { kind: "stale" });
    assert.ok(unconfirmedRecordingFor("token-A", "booking:5"));
  });

  it("a mark belongs to its session: another session never sees it, and its first attempt prunes it", async () => {
    await recordWithGuard(base({ send: async () => { throw { status: 0, body: undefined }; } }));
    assert.equal(unconfirmedRecordingFor("token-B", "booking:5"), null);
    currentOwner = "token-B";
    const out = await recordWithGuard(base({ owner: "token-B" })); // no acknowledgement needed
    assert.equal(out.kind, "recorded");
    currentOwner = "token-A";
    assert.equal(unconfirmedRecordingFor("token-A", "booking:5"), null);
  });

  it("never holds a receipt number", async () => {
    await recordWithGuard(base({ send: async () => { throw { status: 0, body: undefined }; } }));
    const mark = unconfirmedRecordingFor("token-A", "booking:5")!;
    assert.deepEqual(Object.keys(mark).sort(), ["amount", "at"]);
    assert.doesNotMatch(JSON.stringify(mark), /TEST-0001/);
  });
});

describe("a booking or order created moments ago", () => {
  it("reads a guard refusal as nothing sent — never as recorded or unknown", () => {
    for (const refused of [{ kind: "blocked" as const }, { kind: "needsAcknowledgement" as const, amount: 40 }]) {
      const out = createdRecordingOutcome(refused);
      assert.equal(out.kind, "rejected");
      assert.match(out.kind === "rejected" ? out.reason ?? "" : "", /was not sent/);
    }
    const recorded = { kind: "recorded" as const, paymentId: 1, matchedExisting: false, receiptNotSaved: false };
    assert.equal(createdRecordingOutcome(recorded), recorded);
    assert.deepEqual(createdRecordingOutcome({ kind: "unknown" }), { kind: "unknown" });
    assert.deepEqual(createdRecordingOutcome({ kind: "duplicate", reason: "x" }), { kind: "duplicate", reason: "x" });
  });
});

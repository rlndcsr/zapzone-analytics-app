import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import {
  type AttemptResolution,
  CREATE_ATTEMPT_KEY,
  fingerprintHash,
  MAX_UNRESOLVED,
  resetBookingAttempts,
  runBookingAttempt,
  type RunAttemptDeps,
  unresolvedAttemptFor,
  unresolvedAttemptsFor,
  updateAttemptKey,
} from "./bookingAttemptGuard.ts";

let currentOwner = "token-A";
const fpA = fingerprintHash("request-A");
const fpB = fingerprintHash("request-B");

type Done = { kind: string };

/** An attempt whose `perform` resolves to the given resolution (or waits on a promise). */
const attempt = (
  resolution: AttemptResolution | Promise<AttemptResolution>,
  over: Partial<RunAttemptDeps<AttemptResolution>> = {},
) => {
  const owner = over.owner ?? "token-A";
  return runBookingAttempt<AttemptResolution>({
    owner,
    key: CREATE_ATTEMPT_KEY,
    fingerprint: fpA,
    checkoutKey: "key-A",
    acknowledged: false,
    summary: "2026-12-05 15:00, 2 spaces",
    perform: async () => resolution,
    resolutionOf: (r) => r,
    isOwnerCurrent: () => currentOwner === owner,
    now: () => 1000,
    ...over,
  });
};
/** Request B: a changed request with its own checkout key. */
const B = (over: Partial<RunAttemptDeps<AttemptResolution>> = {}) => ({
  fingerprint: fpB,
  checkoutKey: "key-B",
  acknowledged: true,
  now: () => 2000,
  ...over,
});

const open = (owner = "token-A", key = CREATE_ATTEMPT_KEY) =>
  unresolvedAttemptsFor(owner, key).map((a) => [a.fingerprint, a.checkoutKey]);

beforeEach(() => {
  resetBookingAttempts();
  currentOwner = "token-A";
});

describe("fingerprints", () => {
  it("are stable, short and hold no request text", () => {
    const req = JSON.stringify(["custom", 3, "2026-12-05", "15:00", "12,15", "Jane Doe"]);
    assert.equal(fingerprintHash(req), fingerprintHash(req));
    assert.notEqual(fingerprintHash(req), fingerprintHash(req + " "));
    assert.match(fingerprintHash(req), /^[0-9a-f]{8}$/);
    assert.doesNotMatch(fingerprintHash(req), /Jane/);
  });
});

describe("single flight", () => {
  it("a second attempt on the same operation in the same tick is blocked", async () => {
    let release!: (r: AttemptResolution) => void;
    const first = attempt(new Promise<AttemptResolution>((r) => (release = r)));
    assert.deepEqual(await attempt("confirmed"), { kind: "blocked" });
    release("confirmed");
    assert.equal(((await first) as Done).kind, "done");
  });

  it("edits of different bookings are independent; a create doesn't block an edit", async () => {
    let release!: (r: AttemptResolution) => void;
    const edit5 = attempt(new Promise<AttemptResolution>((r) => (release = r)), {
      key: updateAttemptKey(5),
      checkoutKey: null,
    });
    assert.equal(((await attempt("confirmed", { key: updateAttemptKey(6), checkoutKey: null })) as Done).kind, "done");
    assert.equal(((await attempt("confirmed")) as Done).kind, "done");
    release("confirmed");
    await edit5;
  });

  it("an older session's late reply is stale, records nothing, and can't free the newer lock", async () => {
    let release!: (r: AttemptResolution) => void;
    const old = attempt(new Promise<AttemptResolution>((r) => (release = r)));
    currentOwner = "token-B";
    void attempt(new Promise(() => {}), { owner: "token-B" });
    release("unknown");
    assert.deepEqual(await old, { kind: "stale" });
    assert.deepEqual(open("token-A"), []);
    assert.deepEqual(await attempt("confirmed", { owner: "token-B" }), { kind: "blocked" });
  });
});

describe("unresolved creates — identities are kept apart (V4)", () => {
  it("A unknown → B (acknowledged, changed) unknown: both are kept, each with its own key", async () => {
    await attempt("unknown");
    await attempt("unknown", B());
    assert.deepEqual(open(), [
      [fpA, "key-A"],
      [fpB, "key-B"],
    ]);
    // going back to A (even after leaving and reopening the screen) finds A's key, not B's
    assert.equal(unresolvedAttemptFor("token-A", CREATE_ATTEMPT_KEY, fpA)?.checkoutKey, "key-A");
    assert.equal(unresolvedAttemptFor("token-A", CREATE_ATTEMPT_KEY, fpB)?.checkoutKey, "key-B");
    assert.equal(unresolvedAttemptFor("token-A", CREATE_ATTEMPT_KEY, fingerprintHash("C")), null);
  });

  it("B succeeding never resolves A — and never reports it as reconciled", async () => {
    await attempt("unknown");
    await attempt("confirmed", B());
    assert.deepEqual(open(), [[fpA, "key-A"]]);
    await attempt("identified", B()); // the server naming B's booking says nothing about A
    assert.deepEqual(open(), [[fpA, "key-A"]]);
  });

  it("any open attempt needs acknowledgement, and nothing is sent without it", async () => {
    await attempt("unknown");
    let sent = false;
    const out = await attempt("confirmed", {
      ...B({ acknowledged: false }),
      perform: async () => {
        sent = true;
        return "confirmed";
      },
    });
    assert.equal(out.kind, "needsAcknowledgement");
    assert.equal(out.kind === "needsAcknowledgement" && out.attempts.length, 1);
    assert.equal(sent, false);
  });

  it("acknowledgement alone, refusals and repeated unknowns of the same request clear nothing", async () => {
    await attempt("unknown");
    await attempt("other", { acknowledged: true }); // A refused on a retry
    await attempt("unknown", { acknowledged: true, now: () => 9000 }); // A unknown again
    await attempt("confirmed", { acknowledged: true, checkoutKey: "key-Z" }); // same request, new key
    const [entry] = unresolvedAttemptsFor("token-A", CREATE_ATTEMPT_KEY);
    assert.deepEqual([entry.fingerprint, entry.checkoutKey, entry.at], [fpA, "key-A", 1000]);
  });

  it("A clears only on evidence about A: confirmed with A's key, or the server naming A's booking", async () => {
    await attempt("unknown");
    await attempt("unknown", B());
    await attempt("confirmed", { acknowledged: true }); // A itself, same key
    assert.deepEqual(open(), [[fpB, "key-B"]]);
    await attempt("identified", B()); // ALREADY_BOOKED / 200 replay for key-B
    assert.deepEqual(open(), []);
  });

  it("is bounded: past the cap a new unknown isn't added, but earlier ones — and the prompt — stay", async () => {
    for (let i = 0; i < MAX_UNRESOLVED + 3; i += 1) {
      await attempt("unknown", { fingerprint: fingerprintHash(`r${i}`), checkoutKey: `k${i}`, acknowledged: i > 0 });
    }
    const list = unresolvedAttemptsFor("token-A", CREATE_ATTEMPT_KEY);
    assert.equal(list.length, MAX_UNRESOLVED);
    assert.equal(list[0].checkoutKey, "k0");
    assert.equal((await attempt("confirmed", { fingerprint: fingerprintHash("new") })).kind, "needsAcknowledgement");
  });

  it("belongs to its session: another session sees nothing, and its first attempt prunes it", async () => {
    await attempt("unknown");
    assert.deepEqual(open("token-B"), []);
    currentOwner = "token-B";
    await attempt("confirmed", { owner: "token-B" });
    assert.deepEqual(open("token-A"), []);
  });
});

describe("unresolved updates", () => {
  it("are per booking, and clear only when the same changes are confirmed after acknowledgement", async () => {
    const key = updateAttemptKey(5);
    await attempt("unknown", { key, checkoutKey: null });
    assert.deepEqual(open("token-A", updateAttemptKey(6)), []);
    await attempt("confirmed", { key, checkoutKey: null, acknowledged: true, fingerprint: fpB });
    assert.equal(open("token-A", key).length, 1);
    await attempt("confirmed", { key, checkoutKey: null, acknowledged: true });
    assert.deepEqual(open("token-A", key), []);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  canConfirm,
  feeReplyOutcome,
  isOwnerCurrent,
  ownerFromView,
  type SessionOwner,
  type SessionView,
} from "./feeMutationOwner.ts";

const O: SessionOwner = { sessionEpoch: 3, lockEpoch: 1, token: "a", userId: 1, companyId: 9 };

const view = (over: Partial<SessionView> = {}): SessionView => ({
  sessionEpoch: 3,
  lockEpoch: 1,
  token: "a",
  userId: 1,
  companyId: 9,
  locked: false,
  ...over,
});

describe("isOwnerCurrent / canConfirm — session ownership (FR-024–FR-026, F2)", () => {
  const cases: [string, SessionView, boolean][] = [
    ["O1 nothing changed", view(), true],
    ["O3 locked now", view({ locked: true }), false],
    ["O4 locked and unlocked without a token change", view({ lockEpoch: 2 }), false],
    ["O5 same employee re-unlocked", view({ sessionEpoch: 4, lockEpoch: 2, token: "b" }), false],
    ["O6 different employee", view({ sessionEpoch: 4, token: "c", userId: 2 }), false],
    ["O7 signed out", view({ sessionEpoch: 4, token: null, userId: null, companyId: null }), false],
    ["O8 switched away and back to the same token", view({ sessionEpoch: 5 }), false],
    ["O9 another company", view({ companyId: 10 }), false],
  ];

  for (const [name, v, current] of cases) {
    it(name, () => {
      assert.equal(isOwnerCurrent(O, v), current);
      assert.equal(canConfirm(O, v, true), current);
    });
  }

  it("O2 a current owner without the capability can't confirm", () => {
    assert.equal(isOwnerCurrent(O, view()), true);
    assert.equal(canConfirm(O, view(), false), false);
  });

  it("a null owner is never current", () => {
    assert.equal(isOwnerCurrent(null, view()), false);
    assert.equal(canConfirm(null, view(), true), false);
  });

  it("a view without a token never matches, even against itself", () => {
    const signedOut = view({ token: null });
    assert.equal(isOwnerCurrent({ ...O }, signedOut), false);
  });
});

describe("feeReplyOutcome — how a mutation reply may be handled (R5, FR-011a, FR-026)", () => {
  it("is success for a 2xx, rejected for a 4xx, for a current owner", () => {
    assert.equal(feeReplyOutcome(O, view(), null), "success");
    for (const status of [400, 403, 404, 409, 422, 429]) {
      assert.equal(feeReplyOutcome(O, view(), status), "rejected", String(status));
    }
  });

  it("is unknown — never a definite failure — for no reply, a timeout or any 5xx", () => {
    for (const status of [0, 500, 502, 503, 504]) {
      assert.equal(feeReplyOutcome(O, view(), status), "unknown", String(status));
    }
  });

  it("is stale whatever the reply once the session has ended, so a newer session is untouched", () => {
    const ended: SessionView[] = [
      view({ locked: true }),
      view({ sessionEpoch: 4, lockEpoch: 2, token: "b" }),
      view({ sessionEpoch: 4, token: "c", userId: 2 }),
      view({ sessionEpoch: 4, token: null, userId: null, companyId: null }),
      view({ sessionEpoch: 5 }),
    ];
    for (const v of ended) {
      for (const status of [null, 0, 403, 422, 500]) {
        assert.equal(feeReplyOutcome(O, v, status), "stale", `${JSON.stringify(v)} ${status}`);
      }
    }
    assert.equal(feeReplyOutcome(null, view(), null), "stale");
  });
});

describe("ownerFromView — capturing an owner", () => {
  it("captures every field of an unlocked, signed-in view", () => {
    assert.deepEqual(ownerFromView(view()), O);
  });

  it("captures nothing when signed out or locked", () => {
    assert.equal(ownerFromView(view({ token: null })), null);
    assert.equal(ownerFromView(view({ userId: null })), null);
    assert.equal(ownerFromView(view({ locked: true })), null);
  });
});

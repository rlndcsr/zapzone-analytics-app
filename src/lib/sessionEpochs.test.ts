import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  advanceLockEpoch,
  advanceSessionEpoch,
  getLockEpoch,
  getSessionEpoch,
  noteTerminalLockChange,
} from "./sessionEpochs.ts";
import {
  isOwnerCurrent,
  ownerFromView,
  type SessionView,
} from "./pricing/feeMutationOwner.ts";

describe("session and lock counters (FR-024, F2, D3)", () => {
  it("each advance moves its own counter by exactly one", () => {
    const s0 = getSessionEpoch();
    const l0 = getLockEpoch();
    assert.equal(advanceSessionEpoch(), s0 + 1);
    assert.equal(getSessionEpoch(), s0 + 1);
    assert.equal(getLockEpoch(), l0);
    assert.equal(advanceLockEpoch(), l0 + 1);
    assert.equal(getLockEpoch(), l0 + 1);
    assert.equal(getSessionEpoch(), s0 + 1);
  });

  it("only a change to locked moves the lock counter", () => {
    const l0 = getLockEpoch();
    noteTerminalLockChange(true, true);
    noteTerminalLockChange(false, false);
    noteTerminalLockChange(true, false);
    assert.equal(getLockEpoch(), l0);
    noteTerminalLockChange(false, true);
    assert.equal(getLockEpoch(), l0 + 1);
  });
});

/**
 * Replays of the real lifecycles (research R8) through the counters and the owner rule. Each
 * models what the shared stores do: `setSession`/`clearSession` advance the session counter,
 * `setTerminalLocked(true)` advances the lock counter, and nothing else moves either.
 */
describe("lifecycle replays — stale ownership ends, existing behaviour stays (D3)", () => {
  type Live = { token: string | null; userId: number | null; companyId: number | null; locked: boolean };

  const view = (live: Live): SessionView => ({
    sessionEpoch: getSessionEpoch(),
    lockEpoch: getLockEpoch(),
    ...live,
  });

  // What the stores do, expressed with the counters.
  const setSession = (live: Live, token: string, userId: number, companyId: number) => {
    advanceSessionEpoch();
    live.token = token;
    live.userId = userId;
    live.companyId = companyId;
  };
  const clearSession = (live: Live) => {
    advanceSessionEpoch();
    live.token = null;
    live.userId = null;
    live.companyId = null;
  };
  const setLocked = (live: Live, next: boolean) => {
    noteTerminalLockChange(live.locked, next);
    live.locked = next;
  };

  const signedIn = (): Live => {
    const live: Live = { token: null, userId: null, companyId: null, locked: false };
    setSession(live, "a", 1, 9);
    return live;
  };

  it("L1: a lock ends ownership", () => {
    const live = signedIn();
    const owner = ownerFromView(view(live));
    setLocked(live, true);
    assert.equal(isOwnerCurrent(owner, view(live)), false);
  });

  it("L2: a same-employee unlock doesn't restore it", () => {
    const live = signedIn();
    const owner = ownerFromView(view(live));
    setLocked(live, true);
    setSession(live, "b", 1, 9);
    setLocked(live, false);
    assert.equal(isOwnerCurrent(owner, view(live)), false);
  });

  it("L3: a different employee's unlock ends it", () => {
    const live = signedIn();
    const owner = ownerFromView(view(live));
    setLocked(live, true);
    setSession(live, "c", 2, 9);
    setLocked(live, false);
    assert.equal(isOwnerCurrent(owner, view(live)), false);
  });

  it("L4: sign-out ends it", () => {
    const live = signedIn();
    const owner = ownerFromView(view(live));
    clearSession(live);
    assert.equal(isOwnerCurrent(owner, view(live)), false);
  });

  it("L5: switching away and back to the same saved token doesn't restore it", () => {
    const live = signedIn();
    const owner = ownerFromView(view(live));
    setSession(live, "z", 5, 9);
    setSession(live, "a", 1, 9);
    assert.equal(live.token, "a");
    assert.equal(isOwnerCurrent(owner, view(live)), false);
  });

  it("L6: a profile update, activity touch or location re-sync keeps it (no counter moves)", () => {
    const live = signedIn();
    const owner = ownerFromView(view(live));
    // updateSessionUser / touchSession / registerAppResume / location re-sync: same token, same
    // user, no setSession/clearSession, no lock.
    setLocked(live, false);
    assert.equal(isOwnerCurrent(owner, view(live)), true);
  });

  it("L7: an owner captured after the unlock is current — new authority only for new actions", () => {
    const live = signedIn();
    setLocked(live, true);
    setSession(live, "b", 1, 9);
    setLocked(live, false);
    const fresh = ownerFromView(view(live));
    assert.notEqual(fresh, null);
    assert.equal(isOwnerCurrent(fresh, view(live)), true);
  });
});

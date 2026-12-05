import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loadOwnedFeeDetail, type FeeDetailEntity } from "./feeDetailLoader.ts";
import { isOwnerCurrent, ownerFromView, type SessionOwner, type SessionView } from "./feeMutationOwner.ts";

// R1 — the detail sheet's read belongs to the session that opened it.

type Detail = { id: number; entityIds: number[] };

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A tiny session the tests can lock, unlock and switch, read through the real ownership rules. */
function makeSession() {
  let view: SessionView = { sessionEpoch: 1, lockEpoch: 0, token: "t-a", userId: 1, companyId: 9, locked: false };
  return {
    view: () => view,
    owner: () => ownerFromView(view) as SessionOwner,
    lock: () => (view = { ...view, locked: true, lockEpoch: view.lockEpoch + 1 }),
    unlockAs: (token: string, userId: number, companyId: number) =>
      (view = { ...view, sessionEpoch: view.sessionEpoch + 1, token, userId, companyId, locked: false }),
    signOut: () => (view = { ...view, sessionEpoch: view.sessionEpoch + 1, token: null, userId: null, companyId: null }),
  };
}

function start(session: ReturnType<typeof makeSession>, latest = { id: 1 }) {
  const owner = session.owner();
  const requestId = latest.id;
  const detail = deferred<Detail>();
  const names = deferred<FeeDetailEntity[]>();
  const tokens: string[] = [];
  const shown: Detail[] = [];
  const result = loadOwnedFeeDetail<Detail>({
    owner,
    isCurrent: () => requestId === latest.id && isOwnerCurrent(owner, session.view()),
    fetchDetail: (token) => {
      tokens.push(token);
      return detail.promise;
    },
    fetchEntities: (token) => {
      tokens.push(token);
      return names.promise;
    },
    onDetail: (d) => shown.push(d),
  });
  return { result, detail, names, tokens, shown };
}

const D: Detail = { id: 4, entityIds: [10, 11] };

/** Lets the loader run up to its next await. */
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe("loadOwnedFeeDetail — session-bound detail reads (R1, F2, D2)", () => {
  it("loads the record and its names for a session that stays current", async () => {
    const s = makeSession();
    const run = start(s);
    run.detail.resolve(D);
    await flush();
    run.names.resolve([{ id: 10, name: "Party" }]);
    assert.deepEqual(await run.result, { kind: "done", detail: D, names: ["Party", "#11"] });
    assert.deepEqual(run.shown, [D]);
    assert.deepEqual(run.tokens, ["t-a", "t-a"]);
  });

  const endings: [string, (s: ReturnType<typeof makeSession>) => void][] = [
    ["the terminal locks", (s) => s.lock()],
    ["the same employee locks and unlocks", (s) => {
      s.lock();
      s.unlockAs("t-a2", 1, 9);
    }],
    ["a different employee unlocks", (s) => {
      s.lock();
      s.unlockAs("t-b", 2, 9);
    }],
    ["another company's account is switched in", (s) => s.unlockAs("t-c", 3, 10)],
    ["the user signs out", (s) => s.signOut()],
    ["the session is switched away and back to the same saved token", (s) => {
      s.unlockAs("t-b", 2, 9);
      s.unlockAs("t-a", 1, 9);
    }],
  ];

  for (const [name, end] of endings) {
    it(`drops a record that arrives after ${name}`, async () => {
      const s = makeSession();
      const run = start(s);
      end(s);
      run.detail.resolve(D);
      assert.deepEqual(await run.result, { kind: "stale" });
      assert.deepEqual(run.shown, [], "nothing from the old session is shown");
      assert.deepEqual(run.tokens, ["t-a"], "the names lookup is never sent");
    });

    it(`drops a failure that arrives after ${name} (no error for the new session)`, async () => {
      const s = makeSession();
      const run = start(s);
      end(s);
      run.detail.reject(new Error("boom"));
      assert.deepEqual(await run.result, { kind: "stale" });
    });

    it(`drops names that arrive after ${name}`, async () => {
      const s = makeSession();
      const run = start(s);
      run.detail.resolve(D);
      await flush();
      assert.equal(run.tokens.length, 2, "the names request was sent before the session ended");
      end(s);
      run.names.resolve([{ id: 10, name: "Party" }]);
      assert.deepEqual(await run.result, { kind: "stale" });
    });
  }

  it("reports a failed record or names lookup only while still current", async () => {
    const s = makeSession();
    const a = start(s);
    a.detail.reject(new Error("404"));
    assert.deepEqual(await a.result, { kind: "done", detail: null, names: null });

    const b = start(s);
    b.detail.resolve(D);
    await flush();
    b.names.reject(new Error("500"));
    assert.deepEqual(await b.result, { kind: "done", detail: D, names: null });
  });

  it("skips the names lookup for a record with no items", async () => {
    const s = makeSession();
    const run = start(s);
    run.detail.resolve({ id: 4, entityIds: [] });
    assert.deepEqual(await run.result, { kind: "done", detail: { id: 4, entityIds: [] }, names: [] });
    assert.deepEqual(run.tokens, ["t-a"]);
  });

  it("lets a newer request in the same session supersede an older one", async () => {
    const s = makeSession();
    const latest = { id: 1 };
    const older = start(s, latest);
    latest.id = 2;
    older.detail.resolve(D);
    assert.deepEqual(await older.result, { kind: "stale" });
    assert.deepEqual(older.shown, []);
  });

  it("keeps sending the opening session's token, never a later one", async () => {
    const s = makeSession();
    const run = start(s);
    run.detail.resolve(D);
    await flush();
    run.names.resolve([]);
    await run.result;
    assert.ok(run.tokens.every((t) => t === "t-a"));
  });
});

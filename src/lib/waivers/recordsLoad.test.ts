import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { venueTodayKey } from "../dashboard/dashboardTimeframe.ts";
import { isOwnerCurrent, ownerFromView, type SessionView } from "../pricing/feeMutationOwner.ts";
import {
  cacheDayFor,
  clearWaiverPageCache,
  createWaiverListController,
  createWaiverPageCache,
  initialWaiverListState,
  isDayRelativePeriod,
  periodOf,
  sessionStamp,
  waiverPageCacheKey,
  waiverScopeKey,
  writeCachedPage,
  type WaiverPageCache,
  type WaiverPageRequest,
  type WaiverPageResult,
} from "./recordsLoad.ts";
import type { WaiverTimeframe } from "./visitPeriod.ts";

// Synthetic records only — no real customer data.
type W = { id: number; name: string };
type F = { all?: boolean; timeframe?: WaiverTimeframe; status?: string; search?: string };

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
};
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise<void>((r) => setImmediate(r));

const rows = (tag: string, ...ids: number[]): WaiverPageResult<W> => ({
  waivers: ids.map((id) => ({ id, name: `${tag}-${id}` })),
  total: ids.length,
  lastPage: 1,
});

const req = (filters: F, page = 1, perPage = 5): WaiverPageRequest<F> => ({ filters, page, perPage });

const TODAY: F = { timeframe: "today", status: "completed" };
const LAST24: F = { timeframe: "last_24h", status: "completed" };
const LAST7: F = { timeframe: "last_7d", status: "completed" };
const CUSTOM: F = { timeframe: "custom", status: "completed" };
const ALL: F = { all: true, status: "completed" };

/** 2026-12-06 12:00 in Michigan (EST, UTC-5). */
const NOON_DEC_6 = new Date("2026-12-06T17:00:00Z");

/**
 * The hook in miniature: one controller, a state object the patches land on, a session view
 * that can lock / unlock / sign out / switch, and a fetch whose replies the test settles.
 */
function harness(opts: { cache?: WaiverPageCache<W>; now?: Date } = {}) {
  const cache = opts.cache ?? createWaiverPageCache<W>();
  const state = initialWaiverListState<W>();
  const view: SessionView = {
    sessionEpoch: 1,
    lockEpoch: 0,
    token: "token-a",
    userId: 7,
    companyId: 3,
    locked: false,
  };
  const clock = { now: opts.now ?? NOON_DEC_6 };
  const calls: { req: WaiverPageRequest<F>; token: string; d: Deferred<WaiverPageResult<W>> }[] = [];
  const errors: unknown[] = [];
  let seq = 0;
  const ctl = createWaiverListController<F, W>({
    cache,
    fetchPage: (r, owner) => {
      const d = deferred<WaiverPageResult<W>>();
      calls.push({ req: r, token: owner.token, d });
      return d.promise;
    },
    hasToken: () => view.token != null,
    captureOwner: () => ownerFromView(view),
    isOwnerCurrent: (owner) => isOwnerCurrent(owner, view),
    apply: (patch) => Object.assign(state, patch),
    now: () => clock.now,
    nextSeq: () => ++seq,
    onError: (e) => errors.push(e),
  });
  const stamp = () => sessionStamp({ ...view, userId: view.userId ?? 0 });
  return { ctl, cache, state, view, clock, calls, errors, stamp };
}

const names = (s: { waivers: W[] }) => s.waivers.map((w) => w.name);

describe("period helpers", () => {
  it("reads the period from the request; no timeframe is the server's today", () => {
    assert.equal(periodOf({ all: true, timeframe: "today" }), "all_time");
    assert.equal(periodOf({ timeframe: "last_7d" }), "last_7d");
    assert.equal(periodOf({}), "today");
  });

  it("treats today and the rolling periods as day-relative; custom and all time are not", () => {
    for (const p of ["today", "last_24h", "last_7d", "last_30d"] as const) assert.equal(isDayRelativePeriod(p), true);
    for (const p of ["custom", "all_time"] as const) assert.equal(isDayRelativePeriod(p), false);
  });

  it("files only today and last_24h under the Michigan day (web signatureFor)", () => {
    assert.equal(cacheDayFor("today", "2026-12-06"), "2026-12-06");
    assert.equal(cacheDayFor("last_24h", "2026-12-06"), "2026-12-06");
    for (const p of ["last_7d", "last_30d", "custom", "all_time"] as const) assert.equal(cacheDayFor(p, "2026-12-06"), null);
  });

  it("keys every server dimension: filters, page and page size", () => {
    const base = waiverScopeKey(req(TODAY));
    assert.notEqual(base, waiverScopeKey(req(LAST24)));
    assert.notEqual(base, waiverScopeKey(req({ ...TODAY, status: "all" })));
    assert.notEqual(base, waiverScopeKey(req({ ...TODAY, search: "synthetic" })));
    assert.notEqual(base, waiverScopeKey(req(TODAY, 2)));
    assert.notEqual(base, waiverScopeKey(req(TODAY, 1, 10)));
    assert.equal(base, waiverScopeKey(req({ ...TODAY })));
  });

  it("stamps the session with both epochs, the user and the company", () => {
    const a = sessionStamp({ sessionEpoch: 1, lockEpoch: 0, userId: 7, companyId: 3 });
    assert.notEqual(a, sessionStamp({ sessionEpoch: 2, lockEpoch: 0, userId: 7, companyId: 3 }));
    assert.notEqual(a, sessionStamp({ sessionEpoch: 1, lockEpoch: 1, userId: 7, companyId: 3 }));
    assert.notEqual(a, sessionStamp({ sessionEpoch: 1, lockEpoch: 0, userId: 8, companyId: 3 }));
    assert.notEqual(a, sessionStamp({ sessionEpoch: 1, lockEpoch: 0, userId: 7, companyId: null }));
    assert.notEqual(waiverPageCacheKey(a, "s", "2026-12-06"), waiverPageCacheKey(a, "s", "2026-12-07"));
  });
});

describe("writeCachedPage", () => {
  const entry = (seq: number, tag: string) => ({ ...rows(tag, 1), fetchedAt: 0, fetchDay: "2026-12-06", seq });

  it("never lets an older reply replace a newer one for the same key", () => {
    const cache = createWaiverPageCache<W>();
    assert.equal(writeCachedPage(cache, "k", entry(2, "new"), 0), true);
    assert.equal(writeCachedPage(cache, "k", entry(1, "old"), 0), false);
    assert.equal(cache.entries.get("k")?.waivers[0].name, "new-1");
    assert.equal(writeCachedPage(cache, "k", entry(3, "newer"), 0), true);
  });

  it("refuses a reply that started before the cache was cleared", () => {
    const cache = createWaiverPageCache<W>();
    const gen = cache.generation;
    clearWaiverPageCache(cache);
    assert.equal(writeCachedPage(cache, "k", entry(1, "pre-clear"), gen), false);
    assert.equal(cache.entries.size, 0);
  });
});

describe("only the latest request owns the screen", () => {
  it("Today loading, switch to Last 24 Hours: the late Today reply is not shown", async () => {
    const h = harness();
    void h.ctl.load(req(TODAY));
    void h.ctl.load(req(LAST24));
    assert.equal(h.state.loading, true);
    h.calls[1].d.resolve(rows("l24", 2));
    await flush();
    h.calls[0].d.resolve(rows("today", 1));
    await flush();
    assert.deepEqual(names(h.state), ["l24-2"]);
    assert.equal(h.state.settledScope, waiverScopeKey(req(LAST24)));
    assert.equal(h.state.loading, false);
  });

  it("rapid switching across several periods settles on the last one", async () => {
    const h = harness();
    const periods = [TODAY, LAST24, LAST7, ALL, CUSTOM];
    for (const p of periods) void h.ctl.load(req(p));
    // Replies arrive in reverse.
    for (let i = h.calls.length - 1; i >= 0; i--) {
      h.calls[i].d.resolve(rows(`p${i}`, i + 1));
      await flush();
    }
    assert.deepEqual(names(h.state), ["p4-5"]);
    assert.equal(h.state.settledScope, waiverScopeKey(req(CUSTOM)));
  });

  for (const order of [
    [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0],
  ]) {
    it(`A → B → A, replies in order ${order.join(",")}: shows A2, caches A2`, async () => {
      const h = harness();
      void h.ctl.load(req(TODAY)); // A1
      void h.ctl.load(req(LAST24)); // B
      void h.ctl.load(req(TODAY), { force: true }); // A2 (back to A, cache bypassed)
      const replies = [rows("A1", 1), rows("B", 2), rows("A2", 3)];
      for (const i of order) {
        h.calls[i].d.resolve(replies[i]);
        await flush();
      }
      assert.deepEqual(names(h.state), ["A2-3"]);
      const key = waiverPageCacheKey(h.stamp(), waiverScopeKey(req(TODAY)), "2026-12-06");
      assert.deepEqual(names(h.cache.entries.get(key)!), ["A2-3"]);
    });
  }

  it("a stale failure after the current success changes nothing", async () => {
    const h = harness();
    void h.ctl.load(req(TODAY));
    void h.ctl.load(req(LAST24));
    h.calls[1].d.resolve(rows("l24", 2));
    await flush();
    h.calls[0].d.reject(new Error("boom"));
    await flush();
    assert.deepEqual(names(h.state), ["l24-2"]);
    assert.equal(h.state.failed, false);
    assert.equal(h.state.error, null);
    assert.equal(h.errors.length, 0, "a stale failure is not even reported");
  });

  it("a stale success after the current failure doesn't revive the old period", async () => {
    const h = harness();
    void h.ctl.load(req(TODAY));
    void h.ctl.load(req(LAST24));
    h.calls[1].d.reject(new Error("offline"));
    await flush();
    h.calls[0].d.resolve(rows("today", 1));
    await flush();
    assert.deepEqual(h.state.waivers, []);
    assert.equal(h.state.failed, true);
    assert.equal(h.state.settledScope, null);
  });

  it("two requests for the same key: the later one wins on screen and in the cache", async () => {
    const h = harness();
    void h.ctl.load(req(TODAY), { force: true });
    void h.ctl.load(req(TODAY), { force: true });
    h.calls[1].d.resolve(rows("second", 2));
    await flush();
    h.calls[0].d.resolve(rows("first", 1));
    await flush();
    assert.deepEqual(names(h.state), ["second-2"]);
    const key = waiverPageCacheKey(h.stamp(), waiverScopeKey(req(TODAY)), "2026-12-06");
    assert.deepEqual(names(h.cache.entries.get(key)!), ["second-2"]);
  });

  it("pull-to-refresh during a load: no spinner flash, the refresh's reply wins", async () => {
    const h = harness();
    void h.ctl.load(req(TODAY));
    assert.equal(h.state.loading, true);
    void h.ctl.load(req(TODAY), { force: true });
    h.calls[1].d.resolve(rows("refresh", 2));
    await flush();
    assert.equal(h.state.loading, false);
    h.calls[0].d.resolve(rows("first", 1));
    await flush();
    assert.deepEqual(names(h.state), ["refresh-2"]);
  });

  it("page and page-size changes are separate snapshots", async () => {
    const h = harness();
    void h.ctl.load(req(TODAY, 1, 5));
    h.calls[0].d.resolve(rows("p1", 1));
    await flush();
    void h.ctl.load(req(TODAY, 2, 5));
    assert.equal(h.state.loading, true);
    assert.equal(h.state.settledScope, waiverScopeKey(req(TODAY, 1, 5)), "page 1 is still the settled snapshot");
    h.calls[1].d.resolve(rows("p2", 6));
    await flush();
    assert.equal(h.state.settledScope, waiverScopeKey(req(TODAY, 2, 5)));
    void h.ctl.load(req(TODAY, 2, 10));
    assert.equal(h.calls.length, 3, "a new page size is a new request");
  });

  it("a status filter change is a new request; a cached scope paints with no spinner", async () => {
    const h = harness();
    void h.ctl.load(req(TODAY));
    h.calls[0].d.resolve(rows("completed", 1));
    await flush();
    void h.ctl.load(req({ ...TODAY, status: "all" }));
    h.calls[1].d.resolve(rows("all", 1, 2));
    await flush();
    void h.ctl.load(req(TODAY));
    assert.equal(h.state.loading, false);
    assert.deepEqual(names(h.state), ["completed-1"]);
    assert.equal(h.calls.length, 2, "fresh cache entry: no request");
  });

  it("invalidate (unmount) drops whatever is in flight", async () => {
    const h = harness();
    void h.ctl.load(req(TODAY));
    h.ctl.invalidate();
    h.calls[0].d.resolve(rows("late", 1));
    await flush();
    assert.deepEqual(h.state.waivers, []);
  });
});

describe("failed versus empty", () => {
  it("a current failure with nothing cached clears the rows and reports it", async () => {
    const h = harness();
    void h.ctl.load(req(TODAY));
    h.calls[0].d.reject(new Error("Network down"));
    await flush();
    assert.deepEqual(h.state.waivers, []);
    assert.equal(h.state.error, "Network down");
    assert.equal(h.state.failed, true);
    assert.equal(h.state.settledScope, null);
    assert.equal(h.errors.length, 1);
  });

  it("a successful empty page is settled, not failed", async () => {
    const h = harness();
    void h.ctl.load(req(TODAY));
    h.calls[0].d.resolve(rows("none"));
    await flush();
    assert.deepEqual(h.state.waivers, []);
    assert.equal(h.state.failed, false);
    assert.equal(h.state.error, null);
    assert.equal(h.state.settledScope, waiverScopeKey(req(TODAY)));
  });

  it("a failed refresh keeps today's same-scope rows up but marks the load failed", async () => {
    const h = harness();
    void h.ctl.load(req(TODAY));
    h.calls[0].d.resolve(rows("today", 1));
    await flush();
    void h.ctl.load(req(TODAY), { force: true });
    h.calls[1].d.reject(new Error("offline"));
    await flush();
    assert.deepEqual(names(h.state), ["today-1"]);
    assert.equal(h.state.failed, true);
    assert.equal(h.state.error, null);
  });

  it("signed out: 'Not authenticated', failed, nothing fetched", async () => {
    const h = harness();
    h.view.token = null;
    h.view.userId = null;
    await h.ctl.load(req(TODAY));
    assert.equal(h.state.error, "Not authenticated");
    assert.equal(h.state.failed, true);
    assert.equal(h.calls.length, 0);
  });
});

describe("Michigan day", () => {
  it("Today's rows from day D are never painted on day D+1 (even inside the TTL)", async () => {
    const h = harness({ now: new Date("2026-12-07T04:59:40Z") }); // 23:59:40 EST, Dec 6
    void h.ctl.load(req(TODAY));
    h.calls[0].d.resolve(rows("dec6", 1));
    await flush();
    assert.equal(h.state.settledDay, "2026-12-06");
    h.clock.now = new Date("2026-12-07T05:00:10Z"); // 00:00:10 EST, Dec 7 — 30 s later
    void h.ctl.load(req(TODAY));
    assert.equal(h.state.loading, true, "cache miss on the new day");
    assert.equal(h.calls.length, 2);
    h.calls[1].d.resolve(rows("dec7", 2));
    await flush();
    assert.deepEqual(names(h.state), ["dec7-2"]);
    assert.equal(h.state.settledDay, "2026-12-07");
  });

  it("Last 7 Days has no day in its key, so the old copy paints — with the old settledDay", async () => {
    const h = harness({ now: new Date("2026-12-07T04:59:40Z") });
    void h.ctl.load(req(LAST7));
    h.calls[0].d.resolve(rows("dec6", 1));
    await flush();
    h.clock.now = new Date("2026-12-07T05:00:10Z");
    void h.ctl.load(req(LAST7));
    assert.deepEqual(names(h.state), ["dec6-1"]);
    assert.equal(h.state.settledDay, "2026-12-06", "the export's day check sees it as stale");
    assert.equal(h.calls.length, 1, "inside the TTL: no request");
  });

  it("a failed reload of an earlier-day rolling list clears it (stays ineligible)", async () => {
    const h = harness({ now: new Date("2026-12-07T04:59:40Z") });
    void h.ctl.load(req(LAST7));
    h.calls[0].d.resolve(rows("dec6", 1));
    await flush();
    h.clock.now = new Date("2026-12-07T05:00:10Z");
    void h.ctl.load(req(LAST7), { force: true, showLoading: true });
    assert.equal(h.state.loading, true, "the reload shows the loading state");
    h.calls[1].d.reject(new Error("offline"));
    await flush();
    assert.deepEqual(h.state.waivers, []);
    assert.equal(h.state.failed, true);
    assert.equal(h.state.settledDay, null);
  });

  it("a custom range isn't day-relative: a failed refresh keeps its rows", async () => {
    const h = harness({ now: new Date("2026-12-07T04:59:40Z") });
    void h.ctl.load(req(CUSTOM));
    h.calls[0].d.resolve(rows("range", 1));
    await flush();
    h.clock.now = new Date("2026-12-07T05:02:00Z"); // next day, TTL passed
    void h.ctl.load(req(CUSTOM));
    h.calls[1].d.reject(new Error("offline"));
    await flush();
    assert.deepEqual(names(h.state), ["range-1"]);
    assert.equal(h.state.failed, true);
  });

  for (const [label, a, b, same] of [
    ["fall back: 00:30 EDT and 23:30 EST are the same 25-hour day", "2026-11-01T04:30:00Z", "2026-11-02T04:30:00Z", true],
    ["fall back: midnight EST starts Nov 2", "2026-11-02T04:59:00Z", "2026-11-02T05:00:00Z", false],
    ["spring forward: 00:00 EST and 23:59 EDT are the same 23-hour day", "2026-03-08T05:00:00Z", "2026-03-09T03:59:00Z", true],
    ["spring forward: midnight EDT starts Mar 9", "2026-03-09T03:59:00Z", "2026-03-09T04:00:00Z", false],
  ] as const) {
    it(`DST — ${label}`, async () => {
      const h = harness({ now: new Date(a) });
      void h.ctl.load(req(TODAY));
      h.calls[0].d.resolve(rows("first", 1));
      await flush();
      h.clock.now = new Date(b);
      void h.ctl.load(req(TODAY));
      // Same day: the cached copy paints at once (no spinner). New day: cache miss, spinner.
      assert.equal(h.state.loading, !same);
      h.calls[1].d.resolve(rows("second", 2));
      await flush();
      assert.equal(h.state.settledDay, venueTodayKey(new Date(b)));
    });
  }
});

describe("session ownership (spec 007 owner)", () => {
  it("a reply landing after the terminal locks touches neither the screen nor the cache", async () => {
    const h = harness();
    void h.ctl.load(req(TODAY));
    h.view.locked = true;
    h.view.lockEpoch += 1;
    h.calls[0].d.resolve(rows("late", 1));
    await flush();
    assert.deepEqual(h.state.waivers, []);
    assert.equal(h.cache.entries.size, 0);
  });

  it("same-employee unlock (new session epoch): the old reply is dropped", async () => {
    const h = harness();
    void h.ctl.load(req(TODAY));
    h.view.sessionEpoch += 1;
    h.calls[0].d.resolve(rows("before-lock", 1));
    await flush();
    assert.deepEqual(h.state.waivers, []);
    assert.equal(h.cache.entries.size, 0);
  });

  it("a failure from an ended session is not reported", async () => {
    const h = harness();
    void h.ctl.load(req(TODAY));
    h.view.sessionEpoch += 1;
    h.calls[0].d.reject(new Error("401"));
    await flush();
    assert.equal(h.errors.length, 0);
    assert.equal(h.state.failed, false);
  });

  it("a saved token coming back is a new session: the old cache is not painted", async () => {
    const cache = createWaiverPageCache<W>();
    const h = harness({ cache });
    void h.ctl.load(req(TODAY));
    h.calls[0].d.resolve(rows("session1", 1));
    await flush();
    // Switch away and back to the same account, same token.
    h.view.sessionEpoch += 2;
    void h.ctl.load(req(TODAY));
    assert.equal(h.state.loading, true);
    assert.equal(h.calls.length, 2);
    assert.equal(h.calls[1].token, "token-a");
  });

  it("another employee never sees the first one's cached page", async () => {
    const cache = createWaiverPageCache<W>();
    const a = harness({ cache });
    void a.ctl.load(req(TODAY));
    a.calls[0].d.resolve(rows("emp7", 1));
    await flush();
    const b = harness({ cache });
    b.view.userId = 8;
    b.view.token = "token-b";
    b.view.sessionEpoch = 2;
    void b.ctl.load(req(TODAY));
    assert.deepEqual(b.state.waivers, []);
    assert.equal(b.calls.length, 1, "cache miss: B asks the server with B's token");
    assert.equal(b.calls[0].token, "token-b");
  });

  it("locked at the start: no request, no state change", async () => {
    const h = harness();
    h.view.locked = true;
    await h.ctl.load(req(TODAY));
    assert.equal(h.calls.length, 0);
    assert.equal(h.state.failed, false);
  });

  it("the request carries the owner's token", async () => {
    const h = harness();
    void h.ctl.load(req(TODAY));
    assert.equal(h.calls[0].token, "token-a");
  });
});

describe("cache clears (mutations)", () => {
  it("a reply that started before a clear updates the screen but doesn't refill the cache", async () => {
    const h = harness();
    void h.ctl.load(req(TODAY));
    clearWaiverPageCache(h.cache);
    h.calls[0].d.resolve(rows("pre-mutation", 1));
    await flush();
    assert.deepEqual(names(h.state), ["pre-mutation-1"]);
    assert.equal(h.cache.entries.size, 0);
  });
});

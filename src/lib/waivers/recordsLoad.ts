// Waiver Records list loading: which request owns the screen, what may be cached, and which
// snapshot the rows on screen belong to (web parity: zappoint@67c6cfb WaiversSearch.load /
// WaiverCacheService; spec specs/lite/web-67c6cfb-waiver-records-export-period.md).
//
// Pure and injectable so `node --test` can drive it: the hook (`useWaivers`) supplies the fetch,
// the session reader and React state. Mobile shows ONE server page per request, so the identity
// of a load is the exact request (filters + page + page size), never the period alone.

import type { SessionOwner } from "../pricing/feeMutationOwner.ts";
import { venueTodayKey } from "../dashboard/dashboardTimeframe.ts";
import type { WaiverTimeframe } from "./visitPeriod.ts";

/** The server-side half of a Records request: everything `buildWaiverParams` sends. */
export type WaiverPageRequest<F> = {
  filters: F;
  page: number;
  perPage: number;
};

export type WaiverPageResult<W> = {
  waivers: W[];
  total: number;
  lastPage: number;
};

/** What the screen shows, and which snapshot it is (spec F1). */
export type WaiverListState<W> = WaiverPageResult<W> & {
  loading: boolean;
  error: string | null;
  /** The latest request for the current scope failed (even if earlier rows stay up). */
  failed: boolean;
  /** Scope key of the rows in `waivers`; null when they belong to no successful load. */
  settledScope: string | null;
  /** Session stamp the rows were loaded under. */
  settledSession: string | null;
  /** Michigan day ("YYYY-MM-DD") the rows were fetched from the server. */
  settledDay: string | null;
};

export function initialWaiverListState<W>(): WaiverListState<W> {
  return {
    waivers: [],
    total: 0,
    lastPage: 1,
    loading: true,
    error: null,
    failed: false,
    settledScope: null,
    settledSession: null,
    settledDay: null,
  };
}

type PeriodFilters = { all?: boolean; timeframe?: WaiverTimeframe };

/** The period a request asks for. No timeframe and no `all` is the server's default: today. */
export function periodOf(filters: PeriodFilters): WaiverTimeframe {
  if (filters.all) return "all_time";
  return filters.timeframe ?? "today";
}

/** Periods whose rows depend on today's Michigan date (web: the export's day check). */
export function isDayRelativePeriod(period: WaiverTimeframe): boolean {
  return (
    period === "today" ||
    period === "last_24h" ||
    period === "last_7d" ||
    period === "last_30d"
  );
}

/**
 * The Michigan day a cache entry is filed under. Web parity: WaiverCacheService's signature adds
 * the day for `today` and `last_24h` only.
 */
export function cacheDayFor(period: WaiverTimeframe, today: string): string | null {
  return period === "today" || period === "last_24h" ? today : null;
}

/** Identity of a request's server scope. Same serialisation the hook has always keyed on. */
export function waiverScopeKey<F>(req: WaiverPageRequest<F>): string {
  return JSON.stringify({ filters: req.filters, page: req.page, perPage: req.perPage });
}

/**
 * The session a load belongs to. The epochs move on every sign-in, PIN unlock, account switch,
 * sign-out and lock (spec 007), so a saved token coming back is still a new session.
 */
export function sessionStamp(owner: Pick<SessionOwner, "sessionEpoch" | "lockEpoch" | "userId" | "companyId">): string {
  return `${owner.sessionEpoch}:${owner.lockEpoch}:${owner.userId}:${owner.companyId ?? ""}`;
}

export function waiverPageCacheKey(session: string, scope: string, day: string | null): string {
  return `${session}|${day ?? ""}|${scope}`;
}

export type CachedWaiverPage<W> = WaiverPageResult<W> & {
  fetchedAt: number;
  /** Michigan day the server answered on. */
  fetchDay: string;
  /** Request sequence that wrote it — an older reply never replaces a newer one. */
  seq: number;
};

export type WaiverPageCache<W> = {
  entries: Map<string, CachedWaiverPage<W>>;
  /** Moves on every clear, so a reply that started before a clear can't refill the cache. */
  generation: number;
};

export function createWaiverPageCache<W>(): WaiverPageCache<W> {
  return { entries: new Map(), generation: 0 };
}

export function clearWaiverPageCache<W>(cache: WaiverPageCache<W>): void {
  cache.entries.clear();
  cache.generation += 1;
}

/** Write a reply unless the cache was cleared since it started or a newer reply already wrote. */
export function writeCachedPage<W>(
  cache: WaiverPageCache<W>,
  key: string,
  entry: CachedWaiverPage<W>,
  generation: number,
): boolean {
  if (generation !== cache.generation) return false;
  const existing = cache.entries.get(key);
  if (existing && existing.seq > entry.seq) return false;
  cache.entries.set(key, entry);
  return true;
}

/** Waivers are signed continuously at the desk, so this window is deliberately short. */
export const WAIVER_CACHE_TTL_MS = 60 * 1000;

export type WaiverListDeps<F, W> = {
  cache: WaiverPageCache<W>;
  /** One page from the server, sent with the owner's token. */
  fetchPage: (req: WaiverPageRequest<F>, owner: SessionOwner) => Promise<WaiverPageResult<W>>;
  hasToken: () => boolean;
  /** The owner of a request starting now; null when locked or signed out. */
  captureOwner: () => SessionOwner | null;
  isOwnerCurrent: (owner: SessionOwner) => boolean;
  apply: (patch: Partial<WaiverListState<W>>) => void;
  now?: () => Date;
  nextSeq: () => number;
  onError?: (err: unknown) => void;
  ttlMs?: number;
};

export type WaiverLoadOptions = {
  /** Ask the network even with a fresh cache entry (pull-to-refresh, after a mutation). */
  force?: boolean;
  /** Show the loading state while forcing (the export's earlier-day reload). */
  showLoading?: boolean;
};

/**
 * One controller per mounted list. Only the latest `load` may touch the screen: an older reply,
 * success or failure, is dropped. A reply whose session has ended touches neither the screen nor
 * the cache.
 */
export function createWaiverListController<F extends PeriodFilters, W>(deps: WaiverListDeps<F, W>) {
  let requestId = 0;
  const now = deps.now ?? (() => new Date());
  const ttl = deps.ttlMs ?? WAIVER_CACHE_TTL_MS;

  async function load(req: WaiverPageRequest<F>, opts: WaiverLoadOptions = {}): Promise<void> {
    const id = ++requestId;
    const isCurrent = () => id === requestId;

    if (!deps.hasToken()) {
      deps.apply({ error: "Not authenticated", loading: false, failed: true });
      return;
    }
    // Locked or mid-switch: nothing may start (signed-in requests are held while locked anyway).
    const owner = deps.captureOwner();
    if (!owner) return;

    const startedAt = now();
    const today = venueTodayKey(startedAt);
    const period = periodOf(req.filters);
    const scope = waiverScopeKey(req);
    const session = sessionStamp(owner);
    const cacheKey = waiverPageCacheKey(session, scope, cacheDayFor(period, today));
    const generation = deps.cache.generation;
    const cached = deps.cache.entries.get(cacheKey);
    const force = !!opts.force;

    const settled = (page: WaiverPageResult<W>, day: string): Partial<WaiverListState<W>> => ({
      waivers: page.waivers,
      total: page.total,
      lastPage: page.lastPage,
      error: null,
      failed: false,
      settledScope: scope,
      settledSession: session,
      settledDay: day,
    });

    if (!force && cached) {
      deps.apply({ ...settled(cached, cached.fetchDay), loading: false });
      // Fresh enough: nothing to replace it with.
      if (startedAt.getTime() - cached.fetchedAt < ttl) return;
    } else if (!force || opts.showLoading) {
      deps.apply({ loading: true });
    }

    const seq = deps.nextSeq();
    try {
      const res = await deps.fetchPage(req, owner);
      if (!deps.isOwnerCurrent(owner)) return;
      writeCachedPage(
        deps.cache,
        cacheKey,
        { ...res, fetchedAt: now().getTime(), fetchDay: today, seq },
        generation,
      );
      if (isCurrent()) deps.apply(settled(res, today));
    } catch (err) {
      if (!isCurrent() || !deps.isOwnerCurrent(owner)) return;
      deps.onError?.(err);
      // Rows already painted stay up only when they are this scope's, from today when the
      // period depends on the day. Anything else is cleared and the error is shown.
      const keepRows =
        !!cached && (!isDayRelativePeriod(period) || cached.fetchDay === today);
      if (keepRows) {
        deps.apply({ failed: true });
      } else {
        deps.apply({
          failed: true,
          error: err instanceof Error ? err.message : "Failed to load waivers",
          waivers: [],
          settledScope: null,
          settledSession: null,
          settledDay: null,
        });
      }
    } finally {
      if (isCurrent()) deps.apply({ loading: false });
    }
  }

  return {
    load,
    /** Drop whatever is in flight (unmount, scope change). */
    invalidate() {
      requestId += 1;
    },
  };
}

import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchWaiverCount,
  fetchWaiverPeriodSummary,
  fetchWaivers,
  type Waiver,
  type WaiverPeriodScope,
  type WaiverPeriodSummary,
  type WaiverSearchFilters,
  type WaiverStatus,
} from "../../services/waiversService";
import { isOwnerCurrent } from "../pricing/feeMutationOwner";
import { captureOwner, readSessionView } from "../pricing/feeSessionReader";
import { getToken } from "../session";
import {
  clearWaiverPageCache,
  createWaiverListController,
  createWaiverPageCache,
  initialWaiverListState,
  waiverScopeKey,
  type WaiverListState,
} from "../waivers/recordsLoad";

/*
 * Waiver Records data hook. Unlike useBookings (which loads everything and
 * filters client-side), the /waivers endpoint filters + paginates server-side
 * and offers no "all statuses" fetch — so this hook refetches whenever the
 * filters or page change, exactly like the web admin's WaiversSearch.load().
 */

/*
 * Paint from cache (the web's WaiverCacheService). Each request — filters, page
 * and page size — is its own entry, so the desk coming back to a page sees its
 * rows at once and the network only replaces them. Entries are filed under the
 * session that loaded them (spec 007 epochs, user, company) and, for Today and
 * Last 24 Hours, the Michigan day; an older reply never replaces a newer one.
 * The rules live in lib/waivers/recordsLoad.ts.
 */
const pageCache = createWaiverPageCache<Waiver>();
let requestSeq = 0;
const nextSeq = () => ++requestSeq;

/** Signing, checking in or deleting a waiver invalidates every cached page at once. */
export function clearWaiverCache(): void {
  clearWaiverPageCache(pageCache);
}

// Set after a mutation (assign / delete) so the list refetches on next focus.
let stale = false;

/** Mark the waiver list stale so it refetches on next focus. */
export function markWaiversStale(): void {
  clearWaiverCache();
  stale = true;
}

/** Consume the stale flag (true once after a mutation, then resets). */
export function consumeWaiversStale(): boolean {
  if (!stale) return false;
  stale = false;
  return true;
}

type UseWaiversParams = {
  filters: WaiverSearchFilters;
  page: number;
  perPage?: number;
};

export function useWaivers({ filters, page, perPage = 5 }: UseWaiversParams) {
  const [state, setState] = useState<WaiverListState<Waiver>>(initialWaiverListState);

  // One controller per mounted list: only its latest load may touch this state,
  // and a reply from an ended session touches neither the state nor the cache.
  const [controller] = useState(() =>
    createWaiverListController<WaiverSearchFilters, Waiver>({
      cache: pageCache,
      fetchPage: (req, owner) =>
        fetchWaivers(owner.token, req.filters, req.page, req.perPage),
      hasToken: () => !!getToken(),
      captureOwner,
      isOwnerCurrent: (owner) => isOwnerCurrent(owner, readSessionView()),
      apply: (patch) => setState((prev) => ({ ...prev, ...patch })),
      nextSeq,
      onError: (err) => console.error("Waivers error:", err),
    }),
  );

  // Serialize the inputs so the effect only refires on a real change. This is
  // also the scope key the rows on screen are matched against (spec F1).
  const key = waiverScopeKey({ filters, page, perPage });

  /**
   * `force` is a refresh of rows already on screen (pull-to-refresh, or a
   * mutation on this screen): it always asks the network, and never drops the
   * list into a spinner while it does. `showLoading` forces with the spinner —
   * the export's reload of a list fetched on an earlier day or session.
   */
  const sync = useCallback(
    (opts?: { force?: boolean; showLoading?: boolean }) =>
      controller.load({ filters, page, perPage }, opts),
    // key captures filters/page/perPage; eslint can't see through JSON.stringify.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, controller],
  );

  useEffect(() => {
    void sync();
    return () => controller.invalidate();
  }, [sync, controller]);

  const refetch = useCallback(() => sync({ force: true }), [sync]);
  const reload = useCallback(
    () => sync({ force: true, showLoading: true }),
    [sync],
  );

  return {
    waivers: state.waivers,
    total: state.total,
    lastPage: state.lastPage,
    loading: state.loading,
    error: state.error,
    refetch,
    reload,
    /** Which snapshot the rows are, for the export's readiness check. */
    snapshot: {
      scope: key,
      failed: state.failed,
      settledScope: state.settledScope,
      settledSession: state.settledSession,
      settledDay: state.settledDay,
    },
  };
}

const COUNT_STATUSES: WaiverStatus[] = ["completed", "pending", "expired"];

/**
 * Per-status record totals (across all dates) for the KPI cards. The web has no
 * waiver KPIs; these come from cheap `per_page=1` count requests so we add no
 * heavy endpoints. Refetches when `nonce` changes (bump it after a mutation).
 */
export function useWaiverStats(nonce = 0) {
  const [stats, setStats] = useState({
    completed: 0,
    pending: 0,
    expired: 0,
    total: 0,
  });
  const [loading, setLoading] = useState(true);
  const requestIdRef = useRef(0);

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    Promise.all(COUNT_STATUSES.map((s) => fetchWaiverCount(token, s)))
      .then(([completed, pending, expired]) => {
        if (requestId !== requestIdRef.current) return;
        setStats({
          completed,
          pending,
          expired,
          total: completed + pending + expired,
        });
      })
      .catch(() => {
        /* KPIs are best-effort; the list surfaces real errors. */
      })
      .finally(() => {
        if (requestId === requestIdRef.current) setLoading(false);
      });
    return () => {
      requestIdRef.current++;
    };
  }, [nonce]);

  return { stats, loading };
}

/**
 * The "This period, all statuses" counts for the summary line, from the same
 * `/waivers/period-summary` endpoint the web Records page reads. Sequence-
 * guarded: on a reconciliation line, a slow reply landing after a newer one
 * would show figures for a period nobody is looking at. Refetches when the
 * scope or `nonce` changes (bump it after a mutation).
 */
export function useWaiverPeriodSummary(scope: WaiverPeriodScope, nonce = 0) {
  const [summary, setSummary] = useState<WaiverPeriodSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const requestIdRef = useRef(0);

  // Every field of the scope travels: dropping the visit period made the
  // server fall back to today, whatever period the list was showing.
  const { all, timeframe, startDate, endDate, date, locationId } = scope;

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    fetchWaiverPeriodSummary(token, {
      all,
      timeframe,
      startDate,
      endDate,
      date,
      locationId,
    })
      .then((res) => {
        if (requestId !== requestIdRef.current) return;
        setSummary(res);
      })
      .catch(() => {
        // Best-effort: the line just hides itself; the list surfaces real errors.
        if (requestId === requestIdRef.current) setSummary(null);
      })
      .finally(() => {
        if (requestId === requestIdRef.current) setLoading(false);
      });
    return () => {
      requestIdRef.current++;
    };
  }, [all, timeframe, startDate, endDate, date, locationId, nonce]);

  return { summary, loading };
}

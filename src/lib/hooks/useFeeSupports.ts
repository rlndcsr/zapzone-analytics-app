import { useCallback, useEffect, useRef, useState } from "react";
import { isOwnerCurrent, type SessionOwner } from "../pricing/feeMutationOwner";
import { captureOwner, readSessionView } from "../pricing/feeSessionReader";
import {
  fetchFeeSupports,
  type FeeSupportRow,
} from "../../services/feeSupportService";
import { getCurrentUser } from "../session";

// Session cache of the fee-support list, keyed by location; views filter it
// client-side. Mirrors the caching approach used by useSpecialPricings.
// `owner` is the authenticated session the rows were loaded in (spec 007, F2): rows from an
// earlier session may still be shown, read-only, but never count as fresh and never enable
// a change until they are reloaded in the current one.
type Cache = { key: string; fetchedAt: number; data: FeeSupportRow[]; owner: SessionOwner };
let cache: Cache | null = null;
const CACHE_TTL_MS = 5 * 60 * 1000;
// The signed-in user is part of the key, so switching accounts never serves the
// previous account's rows as fresh.
const cacheKey = (locationId?: number) =>
  `${getCurrentUser()?.id ?? "anon"}|${locationId ?? "all"}`;

// Set after a mutation (e.g. creating a fee support) so the list screen knows
// to force a refetch the next time it regains focus. Carries no record data.
let stale = false;

/** Mark the cached fee-support list stale so it refetches on next focus. */
export function markFeeSupportsStale(): void {
  cache = null;
  stale = true;
}

/** Consume the stale flag (true once after a mutation, then resets). */
export function consumeFeeSupportsStale(): boolean {
  if (!stale) return false;
  stale = false;
  return true;
}

type UseFeeSupportsParams = { locationId?: number };

const cacheIsFresh = (k: string): boolean =>
  !!cache &&
  cache.key === k &&
  Date.now() - cache.fetchedAt < CACHE_TTL_MS &&
  isOwnerCurrent(cache.owner, readSessionView());

/** Loads + caches the fee-support list, with pull-to-refresh (`refetch`). */
export function useFeeSupports({ locationId }: UseFeeSupportsParams = {}) {
  const key = cacheKey(locationId);
  const cacheFresh = cacheIsFresh(key);
  const cached = cache && cache.key === key ? cache : null;

  const [feeSupports, setFeeSupports] = useState<FeeSupportRow[]>(cached ? cached.data : []);
  // The session the shown rows belong to (null = none loaded). A screen may offer changes only
  // while this owner is current.
  const [rowsOwner, setRowsOwner] = useState<SessionOwner | null>(cached ? cached.owner : null);
  // Which user/location the shown rows came from, so another user's rows are never kept on screen
  // while this user's load is in flight.
  const rowsKeyRef = useRef<string | null>(cached ? key : null);
  const [loading, setLoading] = useState(!cacheFresh);
  const [error, setError] = useState<string | null>(null);

  // Only the latest sync may write state (guards against stale responses).
  const requestIdRef = useRef(0);

  const sync = useCallback(
    async ({ force = false }: { force?: boolean } = {}) => {
      const k = cacheKey(locationId);

      if (cacheIsFresh(k) && !force) {
        setFeeSupports(cache!.data);
        setRowsOwner(cache!.owner);
        rowsKeyRef.current = k;
        setError(null);
        setLoading(false);
        return;
      }

      const requestId = ++requestIdRef.current;
      const isCurrent = () => requestId === requestIdRef.current;

      const view = readSessionView();
      if (!view.token) {
        if (isCurrent()) {
          setError("Not authenticated");
          setLoading(false);
        }
        return;
      }
      // Nothing is loaded behind the PIN screen; the screen reloads on unlock.
      const owner = captureOwner();
      if (!owner) return;

      // Show stale cache instantly and refresh quietly; else show the spinner.
      if (cache && cache.key === k && !force) {
        setFeeSupports(cache.data);
        setRowsOwner(cache.owner);
        rowsKeyRef.current = k;
        setLoading(false);
      } else {
        if (rowsKeyRef.current !== k) {
          setFeeSupports([]);
          setRowsOwner(null);
          rowsKeyRef.current = null;
        }
        setLoading(true);
      }

      try {
        const data = await fetchFeeSupports({ token: owner.token, locationId });
        // A reply for a session that has ended is dropped: it is neither cached nor shown.
        if (!isOwnerCurrent(owner, readSessionView())) return;
        cache = { key: k, fetchedAt: Date.now(), data, owner };
        if (isCurrent()) {
          setFeeSupports(data);
          setRowsOwner(owner);
          rowsKeyRef.current = k;
          setError(null);
        }
      } catch (err) {
        if (!isOwnerCurrent(owner, readSessionView())) return;
        console.error("Fee supports error:", err);
        if (isCurrent()) {
          setError(
            err instanceof Error ? err.message : "Failed to load fee supports",
          );
          if (!cache) {
            setFeeSupports([]);
            setRowsOwner(null);
            rowsKeyRef.current = null;
          }
        }
      } finally {
        if (isCurrent()) setLoading(false);
      }
    },
    [locationId],
  );

  useEffect(() => {
    sync();
    return () => {
      requestIdRef.current++;
    };
  }, [sync]);

  const refetch = useCallback(() => sync({ force: true }), [sync]);

  // Patch a single row's active state in the cache + local list without a full
  // refetch (used after an optimistic toggle-status call).
  const applyStatus = useCallback((id: number, active: boolean) => {
    const patch = (rows: FeeSupportRow[]) =>
      rows.map((p) =>
        p.id === id ? { ...p, status: active ? "active" : "inactive" } : p,
      ) as FeeSupportRow[];
    if (cache) cache = { ...cache, data: patch(cache.data) };
    setFeeSupports((prev) => patch(prev));
  }, []);

  // Drop a row from the cache + local list without a full refetch (used after
  // a delete).
  const remove = useCallback((id: number) => {
    const drop = (rows: FeeSupportRow[]) => rows.filter((p) => p.id !== id);
    if (cache) cache = { ...cache, data: drop(cache.data) };
    setFeeSupports((prev) => drop(prev));
  }, []);

  return { feeSupports, rowsOwner, loading, error, refetch, applyStatus, remove };
}

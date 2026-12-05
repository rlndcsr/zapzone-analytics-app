// The Fee Supports detail sheet's read, bound to the session that opened it (spec 007, F2/D2).
// The sheet loads GET /api/fee-supports/{id}, then resolves the entity ids to names. Both requests
// use the opening session's token, and every step — success, failure or the names lookup — first
// checks that this is still the latest request of a session that is still current. Otherwise the
// result is `stale` and the caller must not touch the screen: no detail, no names, no error and
// no loading change, so a previous employee's or company's data can never appear.
//
// Pure: the requests and the "still current" check are passed in, so it can be unit-tested.

import type { SessionOwner } from "./feeMutationOwner.ts";

export type FeeDetailEntity = { id: number; name: string };

export type OwnedFeeDetailResult<D> =
  | { kind: "stale" }
  /** `detail` null = the record didn't load; `names` null = the names lookup didn't. */
  | { kind: "done"; detail: D | null; names: string[] | null };

export async function loadOwnedFeeDetail<D extends { entityIds: number[] }>({
  owner,
  isCurrent,
  fetchDetail,
  fetchEntities,
  onDetail,
}: {
  owner: SessionOwner;
  /** True while this is the latest request and `owner` is still the current session. */
  isCurrent: () => boolean;
  fetchDetail: (token: string) => Promise<D>;
  fetchEntities: (token: string, detail: D) => Promise<FeeDetailEntity[]>;
  /** Shows the record as soon as it lands, before the names; called only while current. */
  onDetail?: (detail: D) => void;
}): Promise<OwnedFeeDetailResult<D>> {
  let detail: D;
  try {
    detail = await fetchDetail(owner.token);
  } catch {
    return isCurrent() ? { kind: "done", detail: null, names: null } : { kind: "stale" };
  }
  if (!isCurrent()) return { kind: "stale" };
  onDetail?.(detail);
  if (detail.entityIds.length === 0) return { kind: "done", detail, names: [] };

  let list: FeeDetailEntity[];
  try {
    list = await fetchEntities(owner.token, detail);
  } catch {
    return isCurrent() ? { kind: "done", detail, names: null } : { kind: "stale" };
  }
  if (!isCurrent()) return { kind: "stale" };
  const byId = new Map(list.map((e) => [e.id, e.name]));
  return { kind: "done", detail, names: detail.entityIds.map((id) => byId.get(id) ?? `#${id}`) };
}

// Which authenticated session owns a fee mutation, confirmation dialog, record load or probe,
// and whether it still does (spec 007, F2, data-model §8). A reply or callback whose owner is no
// longer current must not touch the screen: no alert, navigation, form or list change. Ownership
// ends on any lock, unlock, sign-out or session change — even when the same employee comes back.
//
// Pure: the live values are read by `feeSessionReader.ts`.

import { isUnknownSaveOutcome } from "./depositFee.ts";

export type SessionOwner = {
  sessionEpoch: number;
  lockEpoch: number;
  token: string;
  userId: number;
  companyId: number | null;
};

export type SessionView = {
  sessionEpoch: number;
  lockEpoch: number;
  token: string | null;
  userId: number | null;
  companyId: number | null;
  locked: boolean;
};

/** The owner for an action starting now; null when signed out or locked (nothing may start). */
export function ownerFromView(view: SessionView): SessionOwner | null {
  if (view.token == null || view.userId == null || view.locked) return null;
  return {
    sessionEpoch: view.sessionEpoch,
    lockEpoch: view.lockEpoch,
    token: view.token,
    userId: view.userId,
    companyId: view.companyId,
  };
}

export function isOwnerCurrent(owner: SessionOwner | null, view: SessionView): boolean {
  return (
    owner != null &&
    view.token != null &&
    !view.locked &&
    view.sessionEpoch === owner.sessionEpoch &&
    view.lockEpoch === owner.lockEpoch &&
    view.token === owner.token &&
    view.userId === owner.userId &&
    view.companyId === owner.companyId
  );
}

/** A confirmation (e.g. the delete dialog's button) may send only for a current, capable owner. */
export function canConfirm(owner: SessionOwner | null, view: SessionView, capable: boolean): boolean {
  return capable && isOwnerCurrent(owner, view);
}

/**
 * How a fee mutation's reply may be handled (create, update, status switch, delete):
 * - `stale`: the session that sent it has ended — only `markFeeSupportsStale()`, nothing else;
 * - `success`: a 2xx;
 * - `unknown`: no reply, a timeout or a 5xx — the change may have happened. Never shown as a failure,
 *   never retried: the user is sent to the authoritative list before trying again;
 * - `rejected`: a 4xx — a definite refusal, shown with the server's message.
 * `status` is null for a 2xx and 0 when nothing came back.
 */
export type FeeReplyOutcome = "stale" | "success" | "unknown" | "rejected";

export function feeReplyOutcome(
  owner: SessionOwner | null,
  view: SessionView,
  status: number | null,
): FeeReplyOutcome {
  if (!isOwnerCurrent(owner, view)) return "stale";
  if (status === null) return "success";
  return isUnknownSaveOutcome(status) ? "unknown" : "rejected";
}

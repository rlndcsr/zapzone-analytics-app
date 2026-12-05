// The live side of fee-mutation ownership (spec 007, F2): reads the session, the shared-terminal
// lock and the two counters. Kept apart from the pure rules in `feeMutationOwner.ts` because these
// stores load native modules that `node --test` can't import.

import { getCurrentUser, getToken } from "../session";
import { getLockEpoch, getSessionEpoch } from "../sessionEpochs";
import { isTerminalLocked } from "../staffTerminal/terminalStore";
import { ownerFromView, type SessionOwner, type SessionView } from "./feeMutationOwner";

export function readSessionView(): SessionView {
  const user = getCurrentUser();
  return {
    sessionEpoch: getSessionEpoch(),
    lockEpoch: getLockEpoch(),
    token: getToken(),
    userId: user?.id ?? null,
    companyId: user?.company_id ?? null,
    locked: isTerminalLocked(),
  };
}

/** The owner of an action starting now; null when signed out or locked. */
export function captureOwner(): SessionOwner | null {
  return ownerFromView(readSessionView());
}

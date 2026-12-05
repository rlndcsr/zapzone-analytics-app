// Two read-only counters that let a screen tell whether the session it started an action in is
// still the one in charge (spec 007, F2/D3). The session counter moves on every `setSession` and
// `clearSession` (sign-in, PIN unlock, account switch, sign-out); the lock counter moves each time
// the shared terminal locks. Comparing tokens alone isn't enough: a locked terminal keeps its
// token in memory until unlock, and switching away and back reuses the saved token.
//
// Pure and import-free so `node --test` can load it; `session.ts` and `terminalStore.ts` only call
// into it. Nothing here changes any authentication behaviour.

let sessionEpoch = 0;
let lockEpoch = 0;

export function advanceSessionEpoch(): number {
  sessionEpoch += 1;
  return sessionEpoch;
}

export function getSessionEpoch(): number {
  return sessionEpoch;
}

export function advanceLockEpoch(): number {
  lockEpoch += 1;
  return lockEpoch;
}

export function getLockEpoch(): number {
  return lockEpoch;
}

/** Called by the terminal store on every lock-state change; only a change to locked counts. */
export function noteTerminalLockChange(prev: boolean, next: boolean): void {
  if (!prev && next) advanceLockEpoch();
}

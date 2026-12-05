// Behavioural regression for spec 007 session ownership (R3): drives the REAL `session.ts`,
// `staffTerminal/terminalStore.ts`, `sessionEpochs.ts`, `pricing/feeSessionReader.ts` and
// `pricing/feeMutationOwner.ts` through sign-in, lock, unlock, switch and sign-out, in the order the
// app calls them (`TerminalLockHost`, `switchAccount`, `signOut`), and checks when ownership ends.
//
// Only the native/React packages are replaced, with in-memory stand-ins, through Node's in-process
// module hooks (`module.registerHooks`). The hooks are registered in this file only; `node --test`
// runs every test file in its own process, so no other suite sees them. No source file is changed
// for testing, and the stores are imported after the hooks, through dynamic `import()`.

import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { before, describe, it } from "node:test";

import type { AuthUser } from "../services/auth";

(globalThis as { __DEV__?: boolean }).__DEV__ = false;

const STUBS: Record<string, string> = {
  "expo-secure-store": `
    const store = new Map();
    export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 0;
    export async function getItemAsync(k) { return store.has(k) ? store.get(k) : null; }
    export async function setItemAsync(k, v) { store.set(k, String(v)); }
    export async function deleteItemAsync(k) { store.delete(k); }
    export function __peek(k) { return store.has(k) ? store.get(k) : null; }
  `,
  "expo-file-system": `
    export class File {}
    export class Directory { list() { return []; } }
    export const Paths = { cache: "" };
  `,
  react: `
    export function useSyncExternalStore() { throw new Error("React hooks aren't used in this test"); }
  `,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(STUBS, specifier)) {
      return { url: `stub:${specifier}`, shortCircuit: true };
    }
    // App sources import siblings without an extension (Metro resolves them); Node needs one.
    if (specifier.startsWith(".") && !/\.(?:[cm]?[jt]sx?|json)$/.test(specifier)) {
      try {
        return nextResolve(`${specifier}.ts`, context);
      } catch {
        return nextResolve(`${specifier}/index.ts`, context);
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith("stub:")) {
      return { format: "module", source: STUBS[url.slice("stub:".length)], shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

type SessionModule = typeof import("./session.ts");
type TerminalModule = typeof import("./staffTerminal/terminalStore.ts");
type ReaderModule = typeof import("./pricing/feeSessionReader.ts");
type OwnerModule = typeof import("./pricing/feeMutationOwner.ts");
type EpochsModule = typeof import("./sessionEpochs.ts");
type LoaderModule = typeof import("./pricing/feeDetailLoader.ts");

let session: SessionModule;
let terminal: TerminalModule;
let reader: ReaderModule;
let own: OwnerModule;
let epochs: EpochsModule;
let loader: LoaderModule;
let secureStore: { __peek: (k: string) => string | null };

const user = (id: number, companyId: number): AuthUser =>
  ({ id, company_id: companyId, role: "company_admin", first_name: `U${id}`, email: `u${id}@example.test` }) as unknown as AuthUser;

const A = user(1, 9);
const B = user(2, 9);
const C = user(3, 10);

/** The PIN unlock exactly as `TerminalLockHost.submit` does it: new session first, then unlock. */
async function pinUnlock(token: string, who: AuthUser) {
  await session.setSession(token, who);
  terminal.setTerminalLocked(false);
}

/** A clean, signed-in, unlocked terminal for user A. */
async function signedInAsA(token = "tok-a") {
  terminal.setTerminalLocked(false);
  await session.setSession(token, A);
  const owner = reader.captureOwner();
  assert.ok(owner, "a signed-in, unlocked session can own work");
  return owner;
}

const current = (owner: ReturnType<ReaderModule["captureOwner"]>) =>
  own.isOwnerCurrent(owner, reader.readSessionView());

before(async () => {
  session = await import("./session.ts");
  terminal = await import("./staffTerminal/terminalStore.ts");
  reader = await import("./pricing/feeSessionReader.ts");
  own = await import("./pricing/feeMutationOwner.ts");
  epochs = await import("./sessionEpochs.ts");
  loader = await import("./pricing/feeDetailLoader.ts");
  secureStore = (await import("expo-secure-store" as string)) as typeof secureStore;
  // This device is a shared terminal, so it can lock.
  await terminal.setStoredTerminal({ deviceId: "dev-1", token: "term-1", label: "Front desk", locationId: null });
});

describe("session lifecycle → fee ownership, with the real stores (R3, F2, D2, D3)", () => {
  it("keeps ownership while nothing changes, including activity and a same-account profile refresh", async () => {
    const owner = await signedInAsA();
    await session.touchSession();
    await session.updateSessionUser({ ...A, first_name: "Renamed" } as AuthUser);
    terminal.setTerminalLocked(false); // already unlocked: no change
    assert.equal(current(owner), true);
  });

  it("ends ownership on lock, although the token stays in memory", async () => {
    const owner = await signedInAsA();
    terminal.setTerminalLocked(true);
    assert.equal(session.getToken(), "tok-a", "the token alone can't tell a locked terminal apart");
    assert.equal(current(owner), false);
    assert.equal(reader.captureOwner(), null, "nothing new can start behind the PIN screen");
  });

  it("does not restore ownership when the same employee unlocks, with a new token or the same one", async () => {
    for (const unlockToken of ["tok-a-2", "tok-a"]) {
      const owner = await signedInAsA();
      terminal.setTerminalLocked(true);
      await pinUnlock(unlockToken, A);
      assert.equal(current(owner), false, `same employee, token ${unlockToken}`);
      const next = reader.captureOwner();
      assert.ok(next && current(next), "the new session owns new work");
    }
  });

  it("ends ownership when a different employee unlocks", async () => {
    const owner = await signedInAsA();
    terminal.setTerminalLocked(true);
    await pinUnlock("tok-b", B);
    assert.equal(current(owner), false);
    assert.equal(reader.captureOwner()?.userId, 2);
  });

  it("ends ownership on sign-out and on 'sign in instead' from the PIN screen", async () => {
    const a = await signedInAsA();
    await session.clearSession();
    assert.equal(current(a), false);
    assert.equal(reader.captureOwner(), null);

    const b = await signedInAsA();
    terminal.setTerminalLocked(true);
    terminal.setTerminalLocked(false); // TerminalLockHost.signInInstead
    await session.clearSession();
    assert.equal(current(b), false);
  });

  it("ends ownership on an account switch, including to another company", async () => {
    const owner = await signedInAsA();
    await session.setSession("tok-c", C); // switchAccount.commitPendingSwitch
    assert.equal(current(owner), false);
    assert.equal(reader.readSessionView().companyId, 10);
  });

  it("ends ownership after switching away and back to the same saved token", async () => {
    const owner = await signedInAsA("tok-saved");
    await session.setSession("tok-b", B);
    await session.setSession("tok-saved", A);
    const view = reader.readSessionView();
    assert.equal(view.token, owner.token);
    assert.equal(view.userId, owner.userId);
    assert.equal(view.companyId, owner.companyId);
    assert.equal(current(owner), false, "same token, user and company — still a different session");
  });

  it("ends ownership on an involuntary sign-out (401 or expiry)", async () => {
    const owner = await signedInAsA();
    session.handleUnauthorized();
    assert.equal(current(owner), false);
  });

  it("moves the counters only at those boundaries", async () => {
    await signedInAsA();
    const s0 = epochs.getSessionEpoch();
    const l0 = epochs.getLockEpoch();
    await session.touchSession();
    terminal.setTerminalLocked(false);
    assert.deepEqual([epochs.getSessionEpoch(), epochs.getLockEpoch()], [s0, l0]);
    terminal.setTerminalLocked(true);
    terminal.setTerminalLocked(true); // repeated lock: no second change
    assert.deepEqual([epochs.getSessionEpoch(), epochs.getLockEpoch()], [s0, l0 + 1]);
    await pinUnlock("tok-a-3", A);
    assert.deepEqual([epochs.getSessionEpoch(), epochs.getLockEpoch()], [s0 + 1, l0 + 1]);
  });
});

describe("late replies, dialogs and rollbacks across a session change (R3, R5)", () => {
  it("turns a late mutation reply into 'stale' — no alert, navigation, rollback or row change", async () => {
    const owner = await signedInAsA();
    assert.equal(own.feeReplyOutcome(owner, reader.readSessionView(), null), "success");
    terminal.setTerminalLocked(true);
    await pinUnlock("tok-a-4", A);
    for (const status of [null, 0, 403, 422, 500]) {
      assert.equal(own.feeReplyOutcome(owner, reader.readSessionView(), status), "stale", String(status));
    }
  });

  it("replays a list toggle: the optimistic change is neither confirmed nor rolled back by an old reply", async () => {
    const owner = await signedInAsA();
    const effects: string[] = [];
    const handleReply = (status: number | null) => {
      const outcome = own.feeReplyOutcome(owner, reader.readSessionView(), status);
      effects.push("markStale");
      if (outcome === "stale") return;
      effects.push(outcome === "success" ? "applyConfirmed" : outcome === "unknown" ? "reload" : "rollback+alert");
    };
    effects.push("optimistic");
    terminal.setTerminalLocked(true);
    await pinUnlock("tok-b-2", B);
    handleReply(403);
    assert.deepEqual(effects, ["optimistic", "markStale"]);
  });

  it("refuses a delete confirmation that outlived the session that opened it", async () => {
    const atOpen = await signedInAsA();
    assert.equal(own.canConfirm(atOpen, reader.readSessionView(), true), true);
    terminal.setTerminalLocked(true);
    assert.equal(own.canConfirm(atOpen, reader.readSessionView(), true), false, "while locked");
    await pinUnlock("tok-a-5", A);
    assert.equal(own.canConfirm(atOpen, reader.readSessionView(), true), false, "after the same employee unlocks");
  });

  it("drops a detail-sheet reply that lands after the terminal locks", async () => {
    const owner = await signedInAsA();
    let release!: (d: { entityIds: number[] }) => void;
    const pending = loader.loadOwnedFeeDetail({
      owner,
      isCurrent: () => own.isOwnerCurrent(owner, reader.readSessionView()),
      fetchDetail: () => new Promise<{ entityIds: number[] }>((res) => (release = res)),
      fetchEntities: async () => [],
    });
    terminal.setTerminalLocked(true);
    release({ entityIds: [] });
    assert.deepEqual(await pending, { kind: "stale" });
  });
});

describe("existing authentication and terminal behaviour is unchanged (D3)", () => {
  it("signs in, slides and signs out as before", async () => {
    await signedInAsA("tok-x");
    assert.equal(session.getToken(), "tok-x");
    assert.equal(session.getCurrentUser()?.id, 1);
    assert.equal(session.isAuthenticated(), true);
    await session.clearSession();
    assert.equal(session.getToken(), null);
    assert.equal(session.getCurrentUser(), null);
    assert.equal(session.isAuthenticated(), false);
  });

  it("persists and clears the lock flag, and never locks a device that isn't a terminal", async () => {
    await signedInAsA();
    terminal.setTerminalLocked(true);
    assert.equal(terminal.isTerminalLocked(), true);
    assert.notEqual(secureStore.__peek("zapzone_staff_terminal_locked"), null);
    terminal.setTerminalLocked(false);
    assert.equal(terminal.isTerminalLocked(), false);
    await Promise.resolve();
    assert.equal(secureStore.__peek("zapzone_staff_terminal_locked"), null);

    await terminal.clearStoredTerminal();
    const lockEpoch = epochs.getLockEpoch();
    terminal.setTerminalLocked(true);
    assert.equal(terminal.isTerminalLocked(), false);
    assert.equal(epochs.getLockEpoch(), lockEpoch, "an ignored lock doesn't move the counter");
    await terminal.setStoredTerminal({ deviceId: "dev-1", token: "term-1", label: "Front desk", locationId: null });
  });
});

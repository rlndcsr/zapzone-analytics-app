import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

/**
 * Source-level guard for D3 (spec 007). `session.ts` and `terminalStore.ts` load native
 * SecureStore, so `node --test` can't import them. This reads them as text and checks that the
 * session/lock counters are called exactly where the plan puts them — and nowhere that would
 * change existing authentication behaviour (profile updates, activity, restore, invalidation).
 */

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8").replace(/\r\n/g, "\n");

/** The body of a top-level function, from its signature to its closing brace at column 0. */
function body(src: string, signature: string): string {
  const start = src.indexOf(signature);
  assert.notEqual(start, -1, `missing ${signature}`);
  const end = src.indexOf("\n}\n", start);
  assert.notEqual(end, -1, `unterminated ${signature}`);
  return src.slice(start, end + 2);
}

const count = (src: string, needle: string) => src.split(needle).length - 1;

describe("session.ts advances the session counter only on setSession and clearSession", () => {
  const src = read("src/lib/session.ts");

  it("imports only the planned names from sessionEpochs", () => {
    assert.match(src, /import \{ advanceSessionEpoch, getSessionEpoch \} from "\.\/sessionEpochs";/);
  });

  it("calls advanceSessionEpoch() exactly twice: in setSession and clearSession", () => {
    assert.equal(count(src, "advanceSessionEpoch()"), 2);
    assert.ok(body(src, "export async function setSession(").includes("advanceSessionEpoch()"));
    assert.ok(body(src, "export async function clearSession(").includes("advanceSessionEpoch()"));
  });

  it("leaves profile updates, activity, resume, restore and invalidation untouched", () => {
    for (const sig of [
      "export async function updateSessionUser(",
      "export async function touchSession(",
      "export async function registerAppResume(",
      "export async function restoreSession(",
      "function invalidateSession(",
    ]) {
      assert.ok(!body(src, sig).includes("advanceSessionEpoch"), sig);
    }
  });

  it("exports a reactive useSessionEpoch through the existing subscribeAuth", () => {
    const hook = body(src, "export function useSessionEpoch(");
    assert.ok(hook.includes("useSyncExternalStore(subscribeAuth, getSessionEpoch, getSessionEpoch)"));
  });
});

describe("terminalStore.ts advances the lock counter only inside setTerminalLocked", () => {
  const src = read("src/lib/staffTerminal/terminalStore.ts");

  it("imports only noteTerminalLockChange from sessionEpochs", () => {
    assert.match(src, /import \{ noteTerminalLockChange \} from "\.\.\/sessionEpochs";/);
  });

  it("calls it once, after both guards and just before the state change", () => {
    assert.equal(count(src, "noteTerminalLockChange("), 1);
    const fn = body(src, "export function setTerminalLocked(");
    const guard = fn.indexOf("if (locked === next) return;");
    const call = fn.indexOf("noteTerminalLockChange(locked, next);");
    const assign = fn.indexOf("locked = next;");
    assert.ok(guard !== -1 && call !== -1 && assign !== -1);
    assert.ok(guard < call && call < assign);
  });

  it("doesn't touch enrolment, restore or clearing", () => {
    for (const sig of [
      "export async function restoreStaffTerminal(",
      "export async function setStoredTerminal(",
      "export async function clearStoredTerminal(",
    ]) {
      assert.ok(!body(src, sig).includes("noteTerminalLockChange"), sig);
    }
  });
});

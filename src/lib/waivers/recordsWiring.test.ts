import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";

/**
 * Source-level guard for the Waiver Records export work (spec
 * specs/lite/web-67c6cfb-waiver-records-export-period.md, F1–F4). `useWaivers.ts`, the Records
 * screen and the filter sheet load React Native, so `node --test` can't import them; this reads
 * them as text and checks the wiring the pure modules rely on.
 */

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8").replace(/\r\n/g, "\n");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(full);
  }
  return out;
}

/** The text between `start` and the next `end` after it. */
function slice(src: string, start: string, end: string): string {
  const i = src.indexOf(start);
  assert.notEqual(i, -1, `missing ${start}`);
  const j = src.indexOf(end, i + start.length);
  assert.notEqual(j, -1, `unterminated ${start}`);
  return src.slice(i, j);
}

describe("useWaivers.ts keeps its shared surface (F4)", () => {
  const src = read("src/lib/hooks/useWaivers.ts");

  it("still exports every name other modules use", () => {
    for (const name of [
      "export function clearWaiverCache(",
      "export function markWaiversStale(",
      "export function consumeWaiversStale(",
      "export function useWaivers(",
      "export function useWaiverStats(",
      "export function useWaiverPeriodSummary(",
    ]) {
      assert.ok(src.includes(name), name);
    }
  });

  it("markWaiversStale still clears the cache and raises the one-shot flag", () => {
    const body = slice(src, "export function markWaiversStale(", "\n}\n");
    assert.ok(body.includes("clearWaiverCache();"));
    assert.ok(body.includes("stale = true;"));
  });

  it("binds each request to the spec 007 owner and sends the owner's token", () => {
    assert.match(src, /import \{ isOwnerCurrent \} from "\.\.\/pricing\/feeMutationOwner";/);
    assert.match(src, /import \{ captureOwner, readSessionView \} from "\.\.\/pricing\/feeSessionReader";/);
    assert.ok(src.includes("isOwnerCurrent(owner, readSessionView())"));
    assert.ok(src.includes("fetchWaivers(owner.token, req.filters, req.page, req.perPage)"));
    assert.equal(src.includes("getCurrentUser"), false, "the cache is keyed by the owner, not the stored user");
  });

  it("exposes the snapshot identity and a cache-bypassing reload", () => {
    const body = slice(src, "export function useWaivers(", "\nconst COUNT_STATUSES");
    assert.ok(body.includes("snapshot: {"));
    assert.ok(body.includes("sync({ force: true, showLoading: true })"));
    assert.ok(body.includes("controller.invalidate()"));
  });

  it("leaves the stats and period-summary hooks as they were", () => {
    const stats = slice(src, "export function useWaiverStats(", "\n}\n");
    assert.ok(stats.includes("fetchWaiverCount(token, s)"));
    const summary = slice(src, "export function useWaiverPeriodSummary(", "\n}\n");
    assert.ok(summary.includes("fetchWaiverPeriodSummary(token, {"));
  });
});

describe("useWaivers consumers (F4)", () => {
  const importers = sourceFiles(join(root, "src"))
    .map((file) => ({ file: relative(root, file).replace(/\\/g, "/"), src: readFileSync(file, "utf8") }))
    .filter(({ src }) => /from "[./]+(lib\/)?hooks\/useWaivers"/.test(src));

  it("only the Records screen uses the list hook", () => {
    const users = importers
      .filter(({ src }) => /import \{[^}]*\buseWaivers\b[^}]*\} from "[./]+(lib\/)?hooks\/useWaivers"/s.test(src))
      .map(({ file }) => file);
    assert.deepEqual(users, ["src/app/waivers/waivers.tsx"]);
  });

  it("every other importer takes only markWaiversStale (behaviour unchanged)", () => {
    const others = importers.filter(({ file }) => file !== "src/app/waivers/waivers.tsx");
    assert.ok(others.length >= 4);
    for (const { file, src } of others) {
      const m = src.match(/import \{([^}]*)\} from "[./]+(lib\/)?hooks\/useWaivers"/s);
      assert.ok(m, file);
      assert.deepEqual(m![1].split(",").map((s) => s.trim()).filter(Boolean), ["markWaiversStale"], file);
    }
  });
});

describe("Records screen export wiring (F1, F3)", () => {
  const src = read("src/app/waivers/waivers.tsx");
  const exportBody = slice(src, "const exportCsv = useCallback(async () => {", "\n  // Inline table row actions");

  it("captures the owner at the tap and refuses when there is none", () => {
    assert.ok(exportBody.includes("const owner = captureOwner();"));
    assert.ok(exportBody.includes("if (!owner) return;"));
  });

  it("checks readiness against the settled snapshot before anything is built", () => {
    const readinessAt = exportBody.indexOf("exportReadiness({");
    const buildAt = exportBody.indexOf("buildWaiverCsv(cells)");
    assert.ok(readinessAt > -1 && buildAt > readinessAt);
    for (const field of [
      "settledScope: snapshot.settledScope",
      "settledSession: snapshot.settledSession",
      "settledDay: snapshot.settledDay",
      "currentScope: snapshot.scope",
      "currentSession: sessionStamp(owner)",
      "failed: snapshot.failed",
    ]) {
      assert.ok(exportBody.includes(field), field);
    }
  });

  it("reloads on an earlier day/session and does not continue the export", () => {
    const refusal = slice(exportBody, 'if (readiness !== "ready") {', "\n    }\n");
    assert.ok(refusal.includes("if (refusal.reload) void reload();"));
    assert.ok(refusal.includes("return;"));
  });

  it("freezes deduplicated rows and checks session + selection through the pipeline", () => {
    assert.ok(exportBody.includes("dedupeById(displayed)"));
    assert.ok(exportBody.includes("runWaiverExport({"));
    assert.ok(exportBody.includes("selectionRef.current !== selectionAtTap"));
    assert.ok(exportBody.includes("isOwnerCurrent(owner, readSessionView())"));
    assert.ok(exportBody.includes("if (!sessionStill()) return;"), "stale alerts suppressed");
  });

  it("allows one export at a time", () => {
    assert.ok(exportBody.includes("if (exportGate.isBusy()) return;"));
    assert.ok(exportBody.includes("if (!exportGate.tryEnter()) return;"));
    assert.ok(exportBody.includes("exportGate.leave();"));
  });

  it("names the file by period and Michigan date, in its own cache folder", () => {
    assert.ok(exportBody.includes("waiverExportFilename(dateFilter, today, customFrom, customTo)"));
    assert.ok(exportBody.includes("const today = venueTodayKey();"));
    assert.ok(exportBody.includes("waiver-exports/"));
    assert.equal(exportBody.includes("toISOString()"), false, "no UTC date in the file name");
  });

  it("the selection key covers the server scope, the client filters and the workspace location", () => {
    const sel = slice(src, "const selectionKey = JSON.stringify({", "});");
    for (const part of ["scope: snapshot.scope", "filters", "location: activeLocation.id"]) {
      assert.ok(sel.includes(part), part);
    }
  });

  it("logs no waiver rows or search terms", () => {
    assert.equal(/console\.(log|info|warn|error)/.test(exportBody), false);
  });
});

describe("Submitted Date note (D1)", () => {
  it("is rendered under the Submitted Date field", () => {
    const src = read("src/components/ui/WaiverFiltersSheet.tsx");
    const field = slice(src, "<FieldLabel>Submitted Date</FieldLabel>", "</View>");
    assert.ok(field.includes("{SUBMITTED_DATE_NOTE}"));
  });
});

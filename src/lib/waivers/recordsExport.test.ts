import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { venueTodayKey } from "../dashboard/dashboardTimeframe.ts";
import {
  buildWaiverCsv,
  createExportGate,
  dedupeById,
  EXPORT_REFUSALS,
  exportReadiness,
  runWaiverExport,
  SUBMITTED_DATE_NOTE,
  WAIVER_CSV_HEADER,
  waiverCsvCell,
  waiverExportFilename,
  waiverExportPeriodLabel,
  type ExportCheck,
  type ExportDeps,
  type ExportReadinessInput,
  type WaiverCsvCell,
} from "./recordsExport.ts";

// Synthetic values only — no real customer data.

describe("exportReadiness", () => {
  const ready: ExportReadinessInput = {
    loading: false,
    failed: false,
    settledScope: "scope-B",
    settledSession: "1:0:7:3",
    settledDay: "2026-12-06",
    currentScope: "scope-B",
    currentSession: "1:0:7:3",
    period: "today",
    today: "2026-12-06",
    displayedCount: 3,
  };
  const check = (patch: Partial<ExportReadinessInput>) => exportReadiness({ ...ready, ...patch });

  it("is ready for the settled, current, same-session, same-day snapshot", () => {
    assert.equal(check({}), "ready");
  });

  it("refuses while loading — even when the old snapshot still matches", () => {
    assert.equal(check({ loading: true }), "loading");
  });

  it("refuses the previous period's or page's rows while another scope is asked for", () => {
    assert.equal(check({ settledScope: "scope-A" }), "loading");
    assert.equal(check({ settledScope: null }), "loading");
  });

  it("refuses after a failed load, ahead of anything else", () => {
    assert.equal(check({ failed: true }), "failed");
    assert.equal(check({ failed: true, displayedCount: 0 }), "failed");
  });

  it("asks for a reload when the rows were loaded under an ended session", () => {
    assert.equal(check({ currentSession: "2:0:7:3" }), "stale_session");
  });

  for (const period of ["today", "last_24h", "last_7d", "last_30d"] as const) {
    it(`asks for a reload when ${period} was fetched on an earlier Michigan day`, () => {
      assert.equal(check({ period, today: "2026-12-07" }), "stale_day");
    });
  }

  for (const period of ["custom", "all_time"] as const) {
    it(`has no day check for ${period} (web parity)`, () => {
      assert.equal(check({ period, today: "2026-12-07" }), "ready");
    });
  }

  it("tells a successful empty result apart from a failure", () => {
    assert.equal(check({ displayedCount: 0 }), "empty");
  });

  it("reloads only for stale day / session; the rest just explain", () => {
    assert.equal(EXPORT_REFUSALS.stale_day.reload, true);
    assert.equal(EXPORT_REFUSALS.stale_session.reload, true);
    assert.equal(EXPORT_REFUSALS.loading.reload, false);
    assert.equal(EXPORT_REFUSALS.failed.reload, false);
    assert.equal(EXPORT_REFUSALS.empty.reload, false);
    assert.match(EXPORT_REFUSALS.stale_day.message, /tap Export again/);
  });

  it("reload, then a second explicit Export: the first tap never exports, the second does", () => {
    // Tap 1 — yesterday's Today list.
    const first = check({ today: "2026-12-07" });
    assert.equal(first, "stale_day");
    // While the reload runs.
    assert.equal(check({ today: "2026-12-07", loading: true }), "loading");
    // Reload settled with today's rows; tap 2.
    assert.equal(check({ today: "2026-12-07", settledDay: "2026-12-07" }), "ready");
    // Reload failed instead: still not exportable.
    assert.equal(check({ today: "2026-12-07", failed: true }), "failed");
  });
});

describe("dedupeById", () => {
  it("drops repeated ids, keeps the first occurrence and the order", () => {
    const out = dedupeById([
      { id: 3, v: "a" }, { id: 1, v: "b" }, { id: 3, v: "c" }, { id: 2, v: "d" }, { id: 1, v: "e" },
    ]);
    assert.deepEqual(out, [{ id: 3, v: "a" }, { id: 1, v: "b" }, { id: 2, v: "d" }]);
  });

  it("never merges distinct ids, even with identical content", () => {
    const out = dedupeById([{ id: 1, v: "same" }, { id: 2, v: "same" }]);
    assert.equal(out.length, 2);
  });

  it("returns an empty list for an empty input", () => {
    assert.deepEqual(dedupeById([]), []);
  });
});

describe("waiverCsvCell — formula protection with a Phone-only exception", () => {
  const phone = (v: string) => waiverCsvCell(v, "Phone");

  for (const ok of ["+15551234567", "+1234567", "+123456789012345", "+447700900123"]) {
    it(`writes the plain international number ${ok} without an apostrophe`, () => {
      assert.equal(phone(ok), `"${ok}"`);
    });
  }

  for (const [label, v] of [
    ["6 digits", "+123456"],
    ["16 digits", "+1234567890123456"],
    ["spaces", "+1 555 123 4567"],
    ["parentheses", "+1(555)1234567"],
    ["dashes", "+1-555-123-4567"],
    ["an extension", "+15551234567 ext 2"],
    ["a trailing line break", "+15551234567\n"],
    ["a formula after the plus", "+SUM(A1)"],
  ] as const) {
    it(`keeps the apostrophe on a Phone value with ${label}`, () => {
      assert.ok(phone(v).startsWith(`"'`), phone(v));
    });
  }

  it("leaves local numbers and leading zeros as they are (raw text; Excel may still drop zeros)", () => {
    assert.equal(phone("5551234567"), '"5551234567"');
    assert.equal(phone("05551234567"), '"05551234567"');
  });

  it("writes blank and missing values as empty quoted cells", () => {
    assert.equal(phone(""), '""');
    assert.equal(waiverCsvCell(null, "Phone"), '""');
    assert.equal(waiverCsvCell(undefined, "Email"), '""');
  });

  it("does not extend the phone exception to any other column", () => {
    for (const column of ["Name", "Email", "Template", "Location", "Status"]) {
      assert.equal(waiverCsvCell("+15551234567", column), `"'+15551234567"`);
    }
  });

  for (const [label, v] of [
    ["=", "=HYPERLINK(\"http://x\",\"y\")"],
    ["@", "@SUM(1,2)"],
    ["-", "-2+3"],
    ["+", "+1+1"],
    ["tab", "\tvalue"],
    ["carriage return", "\rvalue"],
    ["leading spaces before =", "  =1+1"],
  ] as const) {
    it(`neutralises a text cell starting with ${label}`, () => {
      const cell = waiverCsvCell(v, "Name");
      assert.ok(cell.startsWith(`"'`), cell);
    });
  }

  it("keeps quotes doubled and commas / line breaks inside the cell", () => {
    assert.equal(waiverCsvCell('Sam "Test" Doe', "Name"), '"Sam ""Test"" Doe"');
    assert.equal(waiverCsvCell("Doe, Sam", "Name"), '"Doe, Sam"');
    assert.equal(waiverCsvCell("line1\nline2", "Template"), '"line1\nline2"');
  });

  it("writes numbers as numbers, unprefixed", () => {
    assert.equal(waiverCsvCell(42, "ID"), '"42"');
    assert.equal(waiverCsvCell(-5, "Minors"), '"-5"');
    assert.equal(waiverCsvCell(0, "Minors"), '"0"');
  });

  it("leaves ordinary text unchanged", () => {
    assert.equal(waiverCsvCell("Synthetic Guest", "Name"), '"Synthetic Guest"');
    assert.equal(waiverCsvCell("—", "Date"), '"—"');
  });
});

describe("buildWaiverCsv", () => {
  const row = (over: Partial<Record<(typeof WAIVER_CSV_HEADER)[number], WaiverCsvCell>> = {}): WaiverCsvCell[] => {
    const base: Record<string, WaiverCsvCell> = {
      ID: 101, Name: "Test Guest", Email: "guest@example.test", Phone: "+15550001111",
      Template: "Standard", Location: "Test Venue", Source: "Kiosk", Minors: 2,
      Marketing: "opted_in", Date: "Dec 6, 2026", Submitted: "Dec 6, 2026, 9:00 AM", Status: "completed",
      ...over,
    };
    return WAIVER_CSV_HEADER.map((h) => base[h]);
  };

  it("keeps the 12 columns, their order and the header quoting", () => {
    const [header] = buildWaiverCsv([]).split("\n");
    assert.equal(
      header,
      '"ID","Name","Email","Phone","Template","Location","Source","Minors","Marketing","Date","Submitted","Status"',
    );
  });

  it("writes LF rows, no BOM, one line per row", () => {
    const csv = buildWaiverCsv([row(), row({ ID: 102 })]);
    assert.equal(csv.charCodeAt(0), '"'.charCodeAt(0));
    assert.equal(csv.includes("\r\n"), false);
    assert.equal(csv.split("\n").length, 3);
  });

  it("applies the phone exception only in the Phone column of a full row", () => {
    const line = buildWaiverCsv([row({ Name: "+15559998888" })]).split("\n")[1];
    const cells = line.split('","');
    assert.equal(cells[1], "'+15559998888", "Name keeps the apostrophe");
    assert.equal(cells[3], "+15550001111", "Phone goes through");
  });

  it("protects every text column of a hostile synthetic row", () => {
    const hostile = "=cmd|' /C calc'!A0";
    const line = buildWaiverCsv([
      row({ Name: hostile, Email: hostile, Template: hostile, Location: hostile, Status: hostile }),
    ]).split("\n")[1];
    assert.equal((line.match(/"'=cmd/g) ?? []).length, 5);
  });

  it("writes missing trailing cells as empty", () => {
    const line = buildWaiverCsv([[7, "Only Name"]]).split("\n")[1];
    assert.equal(line, '"7","Only Name","","","","","","","","","",""');
  });
});

describe("export filename", () => {
  it("uses the web's period identifiers", () => {
    assert.equal(waiverExportPeriodLabel("today"), "today");
    assert.equal(waiverExportPeriodLabel("last_24h"), "last_24h");
    assert.equal(waiverExportPeriodLabel("last_7d"), "last_7d");
    assert.equal(waiverExportPeriodLabel("last_30d"), "last_30d");
    assert.equal(waiverExportPeriodLabel("all_time"), "all");
    assert.equal(waiverExportPeriodLabel("custom", "2026-12-01", "2026-12-05"), "2026-12-01_to_2026-12-05");
  });

  it("is waivers-<period>-<Michigan date>.csv", () => {
    assert.equal(waiverExportFilename("last_7d", "2026-12-06"), "waivers-last_7d-2026-12-06.csv");
    assert.equal(
      waiverExportFilename("custom", "2026-12-06", "2026-12-01", "2026-12-05"),
      "waivers-2026-12-01_to_2026-12-05-2026-12-06.csv",
    );
  });

  it("dates the file by Michigan, not UTC or the Philippines", () => {
    // 2026-12-07 09:00 in Manila = 01:00 UTC Dec 7 = 20:00 EST Dec 6.
    const instant = new Date("2026-12-07T01:00:00Z");
    assert.equal(instant.toISOString().slice(0, 10), "2026-12-07", "UTC (the old name) says Dec 7");
    assert.equal(waiverExportFilename("today", venueTodayKey(instant)), "waivers-today-2026-12-06.csv");
  });

  it("turns over at Michigan midnight, through both DST changes", () => {
    assert.equal(venueTodayKey(new Date("2026-12-07T04:59:59Z")), "2026-12-06");
    assert.equal(venueTodayKey(new Date("2026-12-07T05:00:00Z")), "2026-12-07");
    assert.equal(venueTodayKey(new Date("2026-03-09T03:59:59Z")), "2026-03-08");
    assert.equal(venueTodayKey(new Date("2026-03-09T04:00:00Z")), "2026-03-09");
    assert.equal(venueTodayKey(new Date("2026-11-02T04:59:59Z")), "2026-11-01");
    assert.equal(venueTodayKey(new Date("2026-11-02T05:00:00Z")), "2026-11-02");
  });
});

describe("Submitted date note (D1)", () => {
  it("uses the approved wording and doesn't call every period a visit period", () => {
    assert.equal(
      SUBMITTED_DATE_NOTE,
      "Submitted date only filters the records on the current page within the selected period. It does not search other pages.",
    );
    assert.equal(/visit period/i.test(SUBMITTED_DATE_NOTE), false);
  });
});

/* ------------------------------------------------------------ pipeline -- */

/** Fake file system + share sheet that records every step; `checks` scripts check() answers. */
function fakeDeps(opts: {
  checks?: ExportCheck[];
  sharingAvailable?: boolean;
  shareThrows?: Error;
  writeThrows?: Error;
  clearThrows?: boolean;
  removeThrows?: boolean;
} = {}) {
  const steps: string[] = [];
  const files = new Set<string>();
  const answers = [...(opts.checks ?? [])];
  const deps: ExportDeps = {
    check: () => {
      const a = answers.length ? answers.shift()! : "ok";
      steps.push(`check:${a}`);
      return a;
    },
    buildCsv: () => {
      steps.push("build");
      return "csv";
    },
    clearPrevious: async () => {
      steps.push("clear");
      files.clear();
      if (opts.clearThrows) throw new Error("clear failed");
    },
    write: async () => {
      steps.push("write");
      if (opts.writeThrows) throw opts.writeThrows;
      files.add("file://cache/waiver-exports/w.csv");
      return "file://cache/waiver-exports/w.csv";
    },
    remove: async (uri) => {
      steps.push("remove");
      files.delete(uri);
      if (opts.removeThrows) throw new Error("remove failed");
    },
    isSharingAvailable: async () => {
      steps.push("available?");
      return opts.sharingAvailable ?? true;
    },
    share: async () => {
      steps.push("share");
      if (opts.shareThrows) throw opts.shareThrows;
    },
  };
  return { deps, steps, files };
}

describe("runWaiverExport", () => {
  it("checks the session before building, after writing and right before sharing", async () => {
    const f = fakeDeps();
    const out = await runWaiverExport(f.deps);
    assert.deepEqual(out, { kind: "shared" });
    assert.deepEqual(f.steps, [
      "check:ok", "build", "clear", "check:ok", "write", "check:ok", "available?", "check:ok", "share",
    ]);
    assert.equal(f.files.size, 1, "the shared file stays until the next export's clean-up");
  });

  it("session ended before building: nothing is built, written or shared", async () => {
    const f = fakeDeps({ checks: ["session"] });
    assert.deepEqual(await runWaiverExport(f.deps), { kind: "cancelled", reason: "session" });
    assert.deepEqual(f.steps, ["check:session"]);
  });

  it("session ended while the file was written: the file is deleted, nothing shared", async () => {
    const f = fakeDeps({ checks: ["ok", "ok", "session"] });
    assert.deepEqual(await runWaiverExport(f.deps), { kind: "cancelled", reason: "session" });
    assert.ok(f.steps.includes("remove"));
    assert.equal(f.steps.includes("share"), false);
    assert.equal(f.files.size, 0);
  });

  it("session ended just before the share sheet: deleted, no share sheet", async () => {
    const f = fakeDeps({ checks: ["ok", "ok", "ok", "session"] });
    assert.deepEqual(await runWaiverExport(f.deps), { kind: "cancelled", reason: "session" });
    assert.equal(f.steps.includes("share"), false);
    assert.equal(f.files.size, 0);
  });

  it("selection changed before sharing: cancelled as a selection change, file removed", async () => {
    const f = fakeDeps({ checks: ["ok", "ok", "selection"] });
    assert.deepEqual(await runWaiverExport(f.deps), { kind: "cancelled", reason: "selection" });
    assert.equal(f.files.size, 0);
  });

  it("sharing unavailable: the file is removed", async () => {
    const f = fakeDeps({ sharingAvailable: false });
    assert.deepEqual(await runWaiverExport(f.deps), { kind: "unavailable" });
    assert.equal(f.files.size, 0);
    assert.equal(f.steps.includes("share"), false);
  });

  it("the share sheet failing: removed and reported", async () => {
    const err = new Error("share failed");
    const f = fakeDeps({ shareThrows: err });
    assert.deepEqual(await runWaiverExport(f.deps), { kind: "failed", error: err });
    assert.equal(f.files.size, 0);
  });

  it("a failure after the session ended is suppressed as a cancellation", async () => {
    const f = fakeDeps({ shareThrows: new Error("x"), checks: ["ok", "ok", "ok", "ok", "session"] });
    assert.deepEqual(await runWaiverExport(f.deps), { kind: "cancelled", reason: "session" });
  });

  it("a write failure leaves no file and reports it", async () => {
    const err = new Error("disk full");
    const f = fakeDeps({ writeThrows: err });
    assert.deepEqual(await runWaiverExport(f.deps), { kind: "failed", error: err });
    assert.equal(f.steps.includes("remove"), false, "nothing was written to remove");
  });

  it("clean-up errors never break the export", async () => {
    assert.deepEqual(await runWaiverExport(fakeDeps({ clearThrows: true }).deps), { kind: "shared" });
    const f = fakeDeps({ removeThrows: true, sharingAvailable: false });
    assert.deepEqual(await runWaiverExport(f.deps), { kind: "unavailable" });
  });

  it("empties earlier export files before writing the new one", async () => {
    const f = fakeDeps();
    f.files.add("file://cache/waiver-exports/old.csv");
    await runWaiverExport(f.deps);
    assert.deepEqual([...f.files], ["file://cache/waiver-exports/w.csv"]);
  });
});

describe("one export at a time", () => {
  it("a second tap while an export runs is refused until it finishes", () => {
    const gate = createExportGate();
    assert.equal(gate.tryEnter(), true);
    assert.equal(gate.isBusy(), true);
    assert.equal(gate.tryEnter(), false);
    gate.leave();
    assert.equal(gate.tryEnter(), true);
  });

  it("two concurrent taps produce one file and one share sheet", async () => {
    const gate = createExportGate();
    const f = fakeDeps();
    const tap = async () => {
      if (!gate.tryEnter()) return "refused";
      try {
        return (await runWaiverExport(f.deps)).kind;
      } finally {
        gate.leave();
      }
    };
    const results = await Promise.all([tap(), tap()]);
    assert.deepEqual(results.sort(), ["refused", "shared"]);
    assert.equal(f.steps.filter((s) => s === "share").length, 1);
    assert.equal(f.steps.filter((s) => s === "write").length, 1);
  });
});

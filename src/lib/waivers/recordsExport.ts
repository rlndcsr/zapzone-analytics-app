// Waiver Records CSV export: when an export may start, what it contains and how it stops safely
// (web parity: zappoint@67c6cfb WaiversSearch.handleExport + components/admin/table/csv.ts;
// spec specs/lite/web-67c6cfb-waiver-records-export-period.md, D1–D5 / F1–F4).
//
// Mobile exports the CURRENT PAGE after the client-side filters (D5), not the whole period.
// Pure: the screen injects the file system, sharing and session checks.

import { csvSafeCell, quoteCsvCell } from "../payments/receiptNumber.ts";
import type { WaiverTimeframe } from "./visitPeriod.ts";
import { isDayRelativePeriod } from "./recordsLoad.ts";

/* ------------------------------------------------------------ readiness -- */

export type ExportReadiness =
  /** A load for the current scope is running, or the rows on screen belong to another scope. */
  | "loading"
  /** The latest request for the current scope failed. */
  | "failed"
  /** Loaded under a session that has since ended (lock / unlock / switch): reload first. */
  | "stale_session"
  /** A day-relative period fetched on an earlier Michigan day: reload first (D4). */
  | "stale_day"
  /** A successful load with nothing to export after the filters. */
  | "empty"
  | "ready";

export type ExportReadinessInput = {
  loading: boolean;
  failed: boolean;
  settledScope: string | null;
  settledSession: string | null;
  settledDay: string | null;
  /** Scope key of the request the screen is asking for now. */
  currentScope: string;
  /** Session stamp of the owner pressing Export. */
  currentSession: string;
  period: WaiverTimeframe;
  /** Today's Michigan date. */
  today: string;
  /** Rows left after the client-side filters. */
  displayedCount: number;
};

export function exportReadiness(input: ExportReadinessInput): ExportReadiness {
  if (input.loading) return "loading";
  if (input.failed) return "failed";
  if (input.settledScope === null || input.settledScope !== input.currentScope) return "loading";
  if (input.settledSession !== input.currentSession) return "stale_session";
  if (isDayRelativePeriod(input.period) && input.settledDay !== input.today) return "stale_day";
  if (input.displayedCount === 0) return "empty";
  return "ready";
}

/** What Export tells the user for each refusal; `reload` means the list is reloaded first. */
export const EXPORT_REFUSALS: Record<
  Exclude<ExportReadiness, "ready">,
  { title: string; message: string; reload: boolean }
> = {
  loading: {
    title: "Still loading",
    message:
      "The list for this period has not finished loading. Wait a moment or pull to refresh, then export again.",
    reload: false,
  },
  failed: {
    title: "List not loaded",
    message:
      "The latest load of this list did not finish, so it can't be exported. Pull to refresh, then export again.",
    reload: false,
  },
  stale_session: {
    title: "Reloading the list",
    message:
      "This list was loaded before the app was last locked or signed in. Loading it again now — tap Export again when it finishes.",
    reload: true,
  },
  stale_day: {
    title: "Reloading the list",
    message:
      "This list was loaded on an earlier day. Loading today’s list now — tap Export again when it finishes.",
    reload: true,
  },
  empty: {
    title: "Nothing to export",
    message: "There are no waivers to export for this filter.",
    reload: false,
  },
};

/**
 * Shown under the Submitted Date filter (D1). It says "selected period", not "visit period":
 * the rolling periods are signing-time windows on the server.
 */
export const SUBMITTED_DATE_NOTE =
  "Submitted date only filters the records on the current page within the selected period. It does not search other pages.";

/* ---------------------------------------------------------------- rows -- */

/** One row per waiver id, first occurrence kept, order preserved (web: dedupe by `waiver.id`). */
export function dedupeById<T extends { id: number }>(rows: readonly T[]): T[] {
  const seen = new Set<number>();
  const out: T[] = [];
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    out.push(row);
  }
  return out;
}

/* ----------------------------------------------------------------- CSV -- */

/** The Records CSV columns, unchanged in name and order. */
export const WAIVER_CSV_HEADER = [
  "ID", "Name", "Email", "Phone", "Template", "Location",
  "Source", "Minors", "Marketing", "Date", "Submitted", "Status",
] as const;

export type WaiverCsvCell = string | number | null | undefined;

/** A plain international number: `+` then 7–15 digits, nothing else (web csv.ts). */
const PLAIN_INTERNATIONAL_PHONE = /^\+\d{7,15}$/;

/**
 * One cell, quoted as before (every cell in double quotes, inner quotes doubled — commas and
 * line breaks stay inside). Text that a spreadsheet could read as a formula gets a leading
 * apostrophe (`csvSafeCell`); only the Phone column lets a plain international number through
 * unchanged (D2). Raw text is no promise of display: Excel may still drop a leading `+` or zero.
 */
export function waiverCsvCell(value: WaiverCsvCell, column: string): string {
  if (value === null || value === undefined) return quoteCsvCell("");
  if (typeof value === "number") return quoteCsvCell(String(value));
  const safe =
    column === "Phone" && PLAIN_INTERNATIONAL_PHONE.test(value) ? value : csvSafeCell(value);
  return quoteCsvCell(safe);
}

/** Header + rows → CSV text (LF rows, no BOM — the file's existing format). */
export function buildWaiverCsv(rows: readonly (readonly WaiverCsvCell[])[]): string {
  const header = WAIVER_CSV_HEADER.map((h) => waiverCsvCell(h, h)).join(",");
  const lines = rows.map((row) =>
    WAIVER_CSV_HEADER.map((column, i) => waiverCsvCell(row[i], column)).join(","),
  );
  return [header, ...lines].join("\n");
}

/* ------------------------------------------------------------ filename -- */

/** The period part of the file name — the web's `scopeLabel` (WaiversSearch.tsx L661–665). */
export function waiverExportPeriodLabel(
  period: WaiverTimeframe,
  customFrom?: string,
  customTo?: string,
): string {
  if (period === "all_time") return "all";
  if (period === "custom") return `${customFrom ?? ""}_to_${customTo ?? ""}`;
  return period;
}

/** `waivers-<period>-<Michigan date>.csv` (D3). */
export function waiverExportFilename(
  period: WaiverTimeframe,
  michiganToday: string,
  customFrom?: string,
  customTo?: string,
): string {
  return `waivers-${waiverExportPeriodLabel(period, customFrom, customTo)}-${michiganToday}.csv`;
}

/* ------------------------------------------------------------ pipeline -- */

/** One export at a time: a second tap while one runs starts no file and no share sheet. */
export function createExportGate() {
  let busy = false;
  return {
    tryEnter(): boolean {
      if (busy) return false;
      busy = true;
      return true;
    },
    leave(): void {
      busy = false;
    },
    isBusy(): boolean {
      return busy;
    },
  };
}

/** Whether the export may carry on: same session and same selection as at the tap. */
export type ExportCheck = "ok" | "session" | "selection";

export type ExportOutcome =
  | { kind: "shared" }
  | { kind: "unavailable" }
  | { kind: "cancelled"; reason: "session" | "selection" }
  | { kind: "failed"; error: unknown };

export type ExportDeps = {
  check: () => ExportCheck;
  buildCsv: () => string;
  /** Empty the export folder of earlier files (best-effort). */
  clearPrevious: () => Promise<void>;
  /** Write the file; resolves to its URI. */
  write: (csv: string) => Promise<string>;
  /** Delete a file (best-effort, idempotent). */
  remove: (uri: string) => Promise<void>;
  isSharingAvailable: () => Promise<boolean>;
  share: (uri: string) => Promise<void>;
};

/**
 * Build, write and share the file, re-checking the session and the selection before building,
 * after writing and immediately before the share sheet (F3). An abandoned file is deleted. A file
 * already handed to the share sheet can't be taken back, so it is left for the next export's
 * clean-up — the receiving app may still be reading it.
 */
export async function runWaiverExport(deps: ExportDeps): Promise<ExportOutcome> {
  let uri: string | null = null;
  const discard = async () => {
    if (uri) await deps.remove(uri).catch(() => {});
  };
  const stop = (reason: ExportCheck): ExportOutcome =>
    ({ kind: "cancelled", reason: reason === "session" ? "session" : "selection" });

  try {
    let state = deps.check();
    if (state !== "ok") return stop(state);
    const csv = deps.buildCsv();

    await deps.clearPrevious().catch(() => {});
    state = deps.check();
    if (state !== "ok") return stop(state);

    uri = await deps.write(csv);
    state = deps.check();
    if (state !== "ok") {
      await discard();
      return stop(state);
    }

    const available = await deps.isSharingAvailable();
    state = deps.check();
    if (state !== "ok") {
      await discard();
      return stop(state);
    }
    if (!available) {
      await discard();
      return { kind: "unavailable" };
    }

    await deps.share(uri);
    return { kind: "shared" };
  } catch (error) {
    // The share sheet itself failing means nothing was handed over; the file goes either way.
    await discard();
    const state = deps.check();
    if (state !== "ok") return stop(state);
    return { kind: "failed", error };
  }
}

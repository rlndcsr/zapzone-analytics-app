// Fees added on the deposit (Web Admin 1857a4d, Backend 2cb5913 `fee_supports.add_on_deposit`).
// Every decision about the flag lives here so it can be unit-tested: how a reply is read, how the
// amount is checked, whether this server supports the flag at all, which edits are safe, what a
// save sends and whether the reply confirmed it. See specs/007-deposit-fees-fee-authorization.
//
// The rule that matters most: only `true`/`1` and `false`/`0` are confirmed. A missing key or any
// other value is never read as "In order total" — "order" is a positive claim about what the
// Backend charges, and an older server that ignores the flag would silently store an order fee.

/** The four states of `add_on_deposit` as Mobile reads it (data-model §2). */
export type DepositFlag = "deposit" | "order" | "not_reported" | "unrecognised";

export const DEPOSIT_FLAG_LABEL: Record<DepositFlag, string> = {
  deposit: "Added on deposit",
  order: "In order total",
  not_reported: "Not reported",
  unrecognised: "Unrecognised",
};

export const isConfirmedDepositFlag = (flag: DepositFlag): flag is "deposit" | "order" =>
  flag === "deposit" || flag === "order";

/**
 * Added to the delete confirmation for a booking fee (a fee added on the deposit), as the web's
 * `bookingFeeDeleteNote` does (Web Admin 693b5c0, f903085, 28ebb65): deleting it can hand the
 * category to the venue's booking fee, while Inactive stops it. Empty for any other fee.
 */
export const bookingFeeDeleteNote = (flag: DepositFlag): string =>
  flag === "deposit"
    ? "\n\nBooking fees: if no other booking fee setting for this category is left (active or Inactive), the category is then charged the venue’s booking fee, as long as all of the venue’s active booking fees (venue settings, and company-wide ones that apply to all items) share one name and percentage. A company-wide setting affects every venue. To stop the booking fee for these items, set the setting to Inactive instead."
    : "";

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Reads `add_on_deposit` from a record (list row, detail, or a create/update reply's `data`).
 * A record that isn't an object, or has no key, is "not reported"; anything other than
 * true/1/false/0 — including null and strings — is "unrecognised".
 */
export function parseDepositFlag(record: unknown): DepositFlag {
  if (!isPlainObject(record)) return "not_reported";
  if (!Object.prototype.hasOwnProperty.call(record, "add_on_deposit")) return "not_reported";
  const v = record.add_on_deposit;
  if (v === undefined) return "not_reported";
  if (v === true || v === 1) return "deposit";
  if (v === false || v === 0) return "order";
  return "unrecognised";
}

// ── Amount (FR-007, S8) ───────────────────────────────────────────────────────────────────────

/** `BookingFee::MAX_PERCENT` on the Backend. */
export const DEPOSIT_FEE_MAX_PERCENT = 10;

/** The Backend's `assertDepositFeeRules` wording, in its order. */
export const DEPOSIT_AMOUNT_MESSAGES = {
  aboveZero: "Enter a percentage above 0.",
  atMostTen: "A fee added on the deposit can be at most 10%.",
  twoDecimals: "Use at most two decimals, like 3.5 or 3.25.",
} as const;

export type DepositPercentResult = { ok: true; value: number } | { ok: false; message: string };

/**
 * Checks a deposit percentage the way the Backend does, on the value that will be sent: Mobile
 * sends `Number(text)` as JSON, so the server sees that number's string form ("3.250" arrives as
 * 3.25). Order: not a number or ≤ 0, then > 10, then more than two decimals.
 */
export function validateDepositPercent(text: string): DepositPercentResult {
  const trimmed = text.trim();
  const n = trimmed === "" ? NaN : Number(trimmed);
  if (!Number.isFinite(n) || n <= 0) return { ok: false, message: DEPOSIT_AMOUNT_MESSAGES.aboveZero };
  if (n > DEPOSIT_FEE_MAX_PERCENT) return { ok: false, message: DEPOSIT_AMOUNT_MESSAGES.atMostTen };
  if (!/^\d*(\.\d{0,2})?$/.test(String(n))) {
    return { ok: false, message: DEPOSIT_AMOUNT_MESSAGES.twoDecimals };
  }
  return { ok: true, value: n };
}

// ── Server-wide evidence (D1) ─────────────────────────────────────────────────────────────────

export type DepositEvidenceRecord = { id: number | null; flag: DepositFlag };

/**
 * - `present`: every record carries a confirmed flag (the server has the column).
 * - `absent`: at least two distinct records, none carrying the key (a legacy server).
 * - `inconclusive`: anything else.
 */
export type DepositColumnEvidence = "present" | "absent" | "inconclusive";

/**
 * What a set of records from one server says about the deposit column. A Backend with the column
 * serialises the key on every record, so consistent absence across distinct records suggests the
 * column is missing. One record alone is never enough (D1): it could be an incomplete reply.
 *
 * This is a compatibility heuristic, not Backend version detection: it reads only the replies of
 * existing endpoints and can only say what those replies are consistent with. Anything short of a
 * clean result is `inconclusive`, which keeps the fee read-only.
 *
 * - Only distinct ids count toward the minimum, so a duplicated record can't meet it.
 * - Every record's flag counts against a result, with or without an id: a record that carries the
 *   key (or a malformed value) rules out `absent`, and one without it rules out `present`.
 * - The same id reported two ways makes the evidence unusable.
 */
export function depositColumnEvidence(records: readonly DepositEvidenceRecord[]): DepositColumnEvidence {
  const byId = new Map<number, DepositFlag>();
  for (const r of records) {
    if (r.id == null) continue;
    const seen = byId.get(r.id);
    if (seen !== undefined && seen !== r.flag) return "inconclusive";
    byId.set(r.id, r.flag);
  }
  if (byId.size === 0) return "inconclusive";
  const flags = records.map((r) => r.flag);
  if (flags.every(isConfirmedDepositFlag)) return "present";
  if (byId.size >= 2 && flags.every((f) => f === "not_reported")) return "absent";
  return "inconclusive";
}

/** Evidence records from a raw `fee_supports` array; null when the reply isn't an array. */
export function evidenceRecordsFromRows(rows: unknown): DepositEvidenceRecord[] | null {
  if (!Array.isArray(rows)) return null;
  return rows.map((row) => {
    const id = isPlainObject(row) && typeof row.id === "number" && Number.isFinite(row.id) ? row.id : null;
    return { id, flag: parseDepositFlag(row) };
  });
}

// ── Create form support (FR-012a, S3) ─────────────────────────────────────────────────────────

/** `checking` while the probe is in flight; the other three come from its result. */
export type DepositSupport = "checking" | "supported" | "unsupported" | "unknown";

/** Support for "Add on deposit?" on create, from the probe's rows (null = the probe failed). */
export function depositSupportFromRows(rows: unknown): Exclude<DepositSupport, "checking"> {
  const records = evidenceRecordsFromRows(rows);
  if (!records) return "unknown";
  const evidence = depositColumnEvidence(records);
  if (evidence === "present") return "supported";
  if (evidence === "absent") return "unsupported";
  return "unknown";
}

export const DEPOSIT_SUPPORT_TEXT = {
  checking: "Checking…",
  unsupported: "Fees added on the deposit aren't available on this server yet.",
  unknown: "Couldn't confirm that this server supports fees added on the deposit.",
} as const;

// ── Edit classification (FR-012, F1, D1) ──────────────────────────────────────────────────────

/**
 * - `confirmed`: the record reports deposit or order — full form with the control.
 * - `legacy`: a server without the column — full form, no control, the flag never sent.
 * - `unknown`: anything else — read-only (D1).
 */
export type EditKind = "confirmed" | "legacy" | "unknown";

/** Only a record whose flag is missing needs the server-wide probe to be classified. */
export const needsDepositProbe = (recordFlag: DepositFlag): boolean => recordFlag === "not_reported";

export function classifyEditDeposit({
  recordId,
  recordFlag,
  probeRows,
}: {
  recordId: number;
  recordFlag: DepositFlag;
  /** Raw rows of the same-session probe; null when it failed or wasn't needed. */
  probeRows: unknown;
}): EditKind {
  if (isConfirmedDepositFlag(recordFlag)) return "confirmed";
  if (recordFlag === "unrecognised") return "unknown";
  const probe = evidenceRecordsFromRows(probeRows);
  if (!probe) return "unknown";
  const evidence = depositColumnEvidence([...probe, { id: recordId, flag: "not_reported" }]);
  return evidence === "absent" ? "legacy" : "unknown";
}

export const DEPOSIT_LEGACY_NOTICE = "This server doesn't support fees added on the deposit.";

export const DEPOSIT_READ_ONLY_NOTICE =
  "The server didn't confirm whether this fee is added on the deposit, so it can't be changed in the app until that's confirmed.";

/** Short list hint for a row whose toggle and delete are withheld (D1). */
export const DEPOSIT_UNRESOLVED_HINT = "Changes paused — deposit setting not confirmed";

// ── List rows (FR-012b, D1) ───────────────────────────────────────────────────────────────────

/**
 * Whether a list row may be toggled or deleted. Confirmed flags always; an unrecognised flag
 * never; a missing flag only when the list itself shows a legacy server.
 */
export function isDepositResolved(flag: DepositFlag, listEvidence: DepositColumnEvidence): boolean {
  if (isConfirmedDepositFlag(flag)) return true;
  if (flag === "unrecognised") return false;
  return listEvidence === "absent";
}

// ── Payload (FR-008, Q2-A) ────────────────────────────────────────────────────────────────────

/**
 * The `add_on_deposit` a save sends. Create: always the choice. Edit: only on a confirmed record,
 * and only when the choice differs from what it loaded with — otherwise nothing, so the Backend
 * keeps its stored value. Legacy and unknown edits never send it.
 */
export function depositPayload({
  mode,
  editKind,
  loaded,
  chosen,
}: {
  mode: "create" | "edit";
  editKind: EditKind | null;
  loaded: DepositFlag | null;
  chosen: boolean;
}): { add_on_deposit?: boolean } {
  if (mode === "create") return { add_on_deposit: chosen };
  if (editKind !== "confirmed" || loaded == null || !isConfirmedDepositFlag(loaded)) return {};
  const chosenFlag: DepositFlag = chosen ? "deposit" : "order";
  return chosenFlag === loaded ? {} : { add_on_deposit: chosen };
}

// ── Save confirmation (FR-011, F3) ────────────────────────────────────────────────────────────

export type DepositSaveOutcome = "confirmed" | "not_confirmed" | "mismatch";

/**
 * Whether a 2xx reply confirmed the deposit setting (data-model §6, C1–C13). Never a failure:
 * the fee was saved either way; an unconfirmed result only changes what the user is told.
 */
export function confirmDepositSave({
  mode,
  editKind,
  support,
  sent,
  loaded,
  reported,
}: {
  mode: "create" | "edit";
  editKind: EditKind | null;
  /** Create only: the form's support result when Save was pressed. */
  support: DepositSupport | null;
  /** The `add_on_deposit` sent, or undefined when the save omitted it. */
  sent: boolean | undefined;
  loaded: DepositFlag | null;
  reported: DepositFlag;
}): DepositSaveOutcome {
  const vsExpected = (expected: "deposit" | "order"): DepositSaveOutcome => {
    if (reported === expected) return "confirmed";
    return isConfirmedDepositFlag(reported) ? "mismatch" : "not_confirmed";
  };

  if (mode === "create") {
    const expected = sent ? "deposit" : "order";
    if (expected === "deposit" || support === "supported") return vsExpected(expected);
    // An order fee created where support wasn't shown: a server that omits the key has no deposit
    // column, so it can't have stored a deposit fee (legacy-compatible success).
    if (reported === "not_reported" || reported === "order") return "confirmed";
    return reported === "deposit" ? "mismatch" : "not_confirmed";
  }

  if (editKind === "legacy") return reported === "not_reported" ? "confirmed" : "not_confirmed";
  if (editKind !== "confirmed") return "not_confirmed";
  if (sent !== undefined) return vsExpected(sent ? "deposit" : "order");
  if (loaded != null && isConfirmedDepositFlag(loaded)) return vsExpected(loaded);
  return "not_confirmed";
}

/** The alert for a save the server didn't confirm (FR-011). Never phrased as a failure. */
export function depositSaveNotice(
  mode: "create" | "edit",
  reported: DepositFlag,
): { title: string; message: string } {
  const what =
    reported === "deposit"
      ? "The server reports this fee as added on the deposit."
      : reported === "order"
        ? "The server reports this fee as part of the order total."
        : "The server didn't confirm whether it's added on the deposit.";
  return mode === "create"
    ? {
        title: "Fee created — deposit setting not confirmed",
        message: `${what} The fee was created, so don't create it again — review it in Fee Supports.`,
      }
    : {
        title: "Changes saved — deposit setting not confirmed",
        message: `${what} Your changes were saved — review the fee in Fee Supports.`,
      };
}

// ── Unknown outcomes (FR-011a) ────────────────────────────────────────────────────────────────

/**
 * A save whose result can't be known: no reply (transport failure or timeout, `ApiError` status
 * 0) or a server error that may have happened after the write. A 4xx is a definite refusal.
 */
export const isUnknownSaveOutcome = (status: number): boolean => status === 0 || status >= 500;

export const UNKNOWN_CREATE_TEXT =
  "We couldn't confirm whether this fee was created. It may already exist — check Fee Supports before creating it again.";

export const UNKNOWN_EDIT_TEXT = "We couldn't confirm the save — check Fee Supports.";

/** List actions with an unknown outcome (R5): the list is reloaded, nothing is reverted or retried. */
export const UNKNOWN_STATUS_NOTICE = {
  title: "Status change not confirmed",
  message:
    "We couldn't confirm whether the status changed. The list has been reloaded — check this fee before changing it again.",
} as const;

export const UNKNOWN_DELETE_NOTICE = {
  title: "Delete not confirmed",
  message:
    "We couldn't confirm whether this fee was deleted. The list has been reloaded — check it before trying again.",
} as const;

export const SESSION_ENDED_TEXT = "Your session ended, so this form was closed.";

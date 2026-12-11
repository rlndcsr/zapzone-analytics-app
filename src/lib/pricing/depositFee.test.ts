import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DEPOSIT_AMOUNT_MESSAGES,
  DEPOSIT_FEE_MAX_PERCENT,
  DEPOSIT_FLAG_LABEL,
  UNKNOWN_CREATE_TEXT,
  UNKNOWN_DELETE_NOTICE,
  UNKNOWN_EDIT_TEXT,
  UNKNOWN_STATUS_NOTICE,
  bookingFeeDeleteNote,
  classifyEditDeposit,
  confirmDepositSave,
  depositColumnEvidence,
  depositPayload,
  depositSaveNotice,
  depositSupportFromRows,
  evidenceRecordsFromRows,
  isConfirmedDepositFlag,
  isDepositResolved,
  isUnknownSaveOutcome,
  needsDepositProbe,
  parseDepositFlag,
  validateDepositPercent,
  type DepositFlag,
} from "./depositFee.ts";

describe("parseDepositFlag — four states (FR-001, S1)", () => {
  it("reads true/1 as deposit and false/0 as order", () => {
    assert.equal(parseDepositFlag({ add_on_deposit: true }), "deposit");
    assert.equal(parseDepositFlag({ add_on_deposit: 1 }), "deposit");
    assert.equal(parseDepositFlag({ add_on_deposit: false }), "order");
    assert.equal(parseDepositFlag({ add_on_deposit: 0 }), "order");
  });

  it("reads an absent key, or no record at all, as not reported", () => {
    for (const record of [{}, { id: 3 }, null, undefined, "x", 5, [], { add_on_deposit: undefined }]) {
      assert.equal(parseDepositFlag(record), "not_reported", JSON.stringify(record));
    }
  });

  it("reads any other value as unrecognised, never as a confirmed state", () => {
    for (const v of [null, "1", "true", "false", "0", "", 2, -1, 0.5, [], {}, [true]]) {
      assert.equal(parseDepositFlag({ add_on_deposit: v }), "unrecognised", JSON.stringify(v));
    }
  });

  it("treats only deposit and order as confirmed", () => {
    assert.equal(isConfirmedDepositFlag("deposit"), true);
    assert.equal(isConfirmedDepositFlag("order"), true);
    assert.equal(isConfirmedDepositFlag("not_reported"), false);
    assert.equal(isConfirmedDepositFlag("unrecognised"), false);
  });
});

describe("bookingFeeDeleteNote — web FeeSupports delete warning (28ebb65)", () => {
  it("warns only for a confirmed booking fee", () => {
    const note = bookingFeeDeleteNote("deposit");
    assert.ok(note.startsWith("\n\nBooking fees: if no other booking fee setting for this category is left"));
    assert.ok(note.endsWith("To stop the booking fee for these items, set the setting to Inactive instead."));
    for (const flag of ["order", "not_reported", "unrecognised"] as const) {
      assert.equal(bookingFeeDeleteNote(flag), "", flag);
    }
  });
});

describe("labels (FR-002)", () => {
  it("uses the four labels; only order reads 'In order total'", () => {
    assert.deepEqual(DEPOSIT_FLAG_LABEL, {
      deposit: "Added on deposit",
      order: "In order total",
      not_reported: "Not reported",
      unrecognised: "Unrecognised",
    });
  });
});

describe("validateDepositPercent — the Backend's order and wording (FR-007, S8)", () => {
  const above0 = DEPOSIT_AMOUNT_MESSAGES.aboveZero;
  const max10 = DEPOSIT_AMOUNT_MESSAGES.atMostTen;
  const twoDp = DEPOSIT_AMOUNT_MESSAGES.twoDecimals;

  it("uses the Backend's exact messages and cap", () => {
    assert.equal(above0, "Enter a percentage above 0.");
    assert.equal(max10, "A fee added on the deposit can be at most 10%.");
    assert.equal(twoDp, "Use at most two decimals, like 3.5 or 3.25.");
    assert.equal(DEPOSIT_FEE_MAX_PERCENT, 10);
  });

  it("refuses zero, negative, empty and non-numbers with the above-0 message", () => {
    for (const t of ["0", "-1", "", "   ", "3,5", "abc", "-0", "Infinity"]) {
      assert.deepEqual(validateDepositPercent(t), { ok: false, message: above0 }, t);
    }
  });

  it("checks the 10% cap before the decimals", () => {
    assert.deepEqual(validateDepositPercent("10.001"), { ok: false, message: max10 });
    assert.deepEqual(validateDepositPercent("11"), { ok: false, message: max10 });
    assert.deepEqual(validateDepositPercent("0x10"), { ok: false, message: max10 });
  });

  it("refuses more than two decimals on the value that will be sent", () => {
    assert.deepEqual(validateDepositPercent("3.255"), { ok: false, message: twoDp });
    assert.deepEqual(validateDepositPercent("0.001"), { ok: false, message: twoDp });
  });

  it("accepts valid amounts and returns the number to send", () => {
    const cases: [string, number][] = [
      ["0.01", 0.01],
      ["3.5", 3.5],
      ["3.25", 3.25],
      ["3.250", 3.25],
      ["10", 10],
      ["10.00", 10],
      ["1e1", 10],
      [" 4 ", 4],
    ];
    for (const [t, value] of cases) {
      assert.deepEqual(validateDepositPercent(t), { ok: true, value }, t);
    }
  });
});

describe("depositColumnEvidence — server-wide evidence (D1)", () => {
  const nr = "not_reported" as const;

  it("never treats a single record, or none, as proof", () => {
    assert.equal(depositColumnEvidence([]), "inconclusive");
    assert.equal(depositColumnEvidence([{ id: 1, flag: nr }]), "inconclusive");
    assert.equal(depositColumnEvidence([{ id: 1, flag: nr }, { id: 1, flag: nr }]), "inconclusive");
    assert.equal(depositColumnEvidence([{ id: null, flag: nr }, { id: null, flag: nr }]), "inconclusive");
  });

  it("needs two distinct records without the key for 'absent'", () => {
    assert.equal(depositColumnEvidence([{ id: 1, flag: nr }, { id: 2, flag: nr }]), "absent");
  });

  it("reports 'present' only when every record carries a confirmed flag", () => {
    assert.equal(depositColumnEvidence([{ id: 1, flag: "order" }]), "present");
    assert.equal(depositColumnEvidence([{ id: 1, flag: "deposit" }, { id: 2, flag: "order" }]), "present");
  });

  it("is inconclusive for any mix or any unrecognised value", () => {
    assert.equal(depositColumnEvidence([{ id: 1, flag: "order" }, { id: 2, flag: nr }]), "inconclusive");
    assert.equal(depositColumnEvidence([{ id: 1, flag: nr }, { id: 2, flag: "unrecognised" }]), "inconclusive");
    assert.equal(depositColumnEvidence([{ id: 1, flag: "unrecognised" }]), "inconclusive");
  });

  it("is inconclusive when the same id is reported two different ways", () => {
    assert.equal(
      depositColumnEvidence([{ id: 1, flag: nr }, { id: 2, flag: nr }, { id: 1, flag: "order" }]),
      "inconclusive",
    );
  });

  // R2 — the minimum is met only by distinct ids, and no record's flag is ignored.
  it("never lets duplicates of one record meet the two-record minimum", () => {
    assert.equal(
      depositColumnEvidence([{ id: 5, flag: nr }, { id: 5, flag: nr }, { id: 5, flag: nr }]),
      "inconclusive",
    );
    assert.equal(depositColumnEvidence([{ id: 5, flag: nr }, { id: null, flag: nr }]), "inconclusive");
  });

  it("lets a record without an id rule out 'absent' when it carries the key or a malformed value", () => {
    for (const flag of ["deposit", "order", "unrecognised"] as const) {
      assert.equal(
        depositColumnEvidence([{ id: 1, flag: nr }, { id: 2, flag: nr }, { id: null, flag }]),
        "inconclusive",
        flag,
      );
    }
  });

  it("lets a record without an id rule out 'present' when it lacks a confirmed flag", () => {
    assert.equal(depositColumnEvidence([{ id: 1, flag: "order" }, { id: null, flag: nr }]), "inconclusive");
    assert.equal(
      depositColumnEvidence([{ id: 1, flag: "deposit" }, { id: null, flag: "unrecognised" }]),
      "inconclusive",
    );
  });

  it("is inconclusive for every mix of confirmed, missing and malformed flags", () => {
    const all: DepositFlag[] = ["deposit", "order", "not_reported", "unrecognised"];
    for (const a of all) {
      for (const b of all) {
        for (const c of all) {
          const flags = [a, b, c];
          const result = depositColumnEvidence(flags.map((flag, i) => ({ id: i + 1, flag })));
          const expected = flags.every(isConfirmedDepositFlag)
            ? "present"
            : flags.every((f) => f === nr)
              ? "absent"
              : "inconclusive";
          assert.equal(result, expected, flags.join(","));
        }
      }
    }
  });

  it("reads ids and flags from raw rows, refusing a malformed reply", () => {
    assert.deepEqual(evidenceRecordsFromRows([{ id: 4, add_on_deposit: true }, { id: "x" }, null]), [
      { id: 4, flag: "deposit" },
      { id: null, flag: "not_reported" },
      { id: null, flag: "not_reported" },
    ]);
    assert.equal(evidenceRecordsFromRows(null), null);
    assert.equal(evidenceRecordsFromRows({ fee_supports: [] }), null);
  });
});

describe("depositSupportFromRows — create form support (FR-012a, S3)", () => {
  it("is unknown when the probe failed or was malformed", () => {
    assert.equal(depositSupportFromRows(null), "unknown");
    assert.equal(depositSupportFromRows({}), "unknown");
  });

  it("is unknown for no record or one record without the key", () => {
    assert.equal(depositSupportFromRows([]), "unknown");
    assert.equal(depositSupportFromRows([{ id: 1 }]), "unknown");
  });

  it("is unsupported only for two distinct records without the key", () => {
    assert.equal(depositSupportFromRows([{ id: 1 }, { id: 2 }]), "unsupported");
  });

  it("is supported when every record carries a confirmed flag", () => {
    assert.equal(depositSupportFromRows([{ id: 1, add_on_deposit: false }]), "supported");
    assert.equal(
      depositSupportFromRows([{ id: 1, add_on_deposit: true }, { id: 2, add_on_deposit: 0 }]),
      "supported",
    );
  });

  it("is unknown for an unrecognised value or a mix", () => {
    assert.equal(depositSupportFromRows([{ id: 1, add_on_deposit: "1" }]), "unknown");
    assert.equal(depositSupportFromRows([{ id: 1, add_on_deposit: true }, { id: 2 }]), "unknown");
  });

  it("is unknown when a junk or id-less row breaks an otherwise clean reply (R2)", () => {
    assert.equal(depositSupportFromRows([{ id: 1, add_on_deposit: true }, null]), "unknown");
    assert.equal(depositSupportFromRows([{ id: 1 }, { id: 2 }, { add_on_deposit: true }]), "unknown");
    assert.equal(depositSupportFromRows([{ id: 1 }, { id: 1 }]), "unknown");
  });
});

describe("classifyEditDeposit — confirmed, legacy or unknown (FR-012, F1, D1)", () => {
  it("is confirmed for a confirmed record flag, whatever the probe says", () => {
    for (const flag of ["deposit", "order"] as const) {
      assert.equal(classifyEditDeposit({ recordId: 7, recordFlag: flag, probeRows: null }), "confirmed");
      assert.equal(classifyEditDeposit({ recordId: 7, recordFlag: flag, probeRows: [{ id: 3 }] }), "confirmed");
    }
  });

  it("is unknown for an unrecognised record flag, whatever the probe says", () => {
    assert.equal(
      classifyEditDeposit({ recordId: 7, recordFlag: "unrecognised", probeRows: [{ id: 3 }, { id: 4 }] }),
      "unknown",
    );
  });

  it("is legacy only when another record also lacks the key and none carries it", () => {
    assert.equal(classifyEditDeposit({ recordId: 7, recordFlag: "not_reported", probeRows: [{ id: 3 }] }), "legacy");
    assert.equal(
      classifyEditDeposit({ recordId: 7, recordFlag: "not_reported", probeRows: [{ id: 7 }, { id: 3 }] }),
      "legacy",
    );
  });

  it("is unknown when the record is its only evidence (D1)", () => {
    assert.equal(classifyEditDeposit({ recordId: 7, recordFlag: "not_reported", probeRows: [{ id: 7 }] }), "unknown");
    assert.equal(classifyEditDeposit({ recordId: 7, recordFlag: "not_reported", probeRows: [] }), "unknown");
  });

  it("is unknown when the probe failed, or another record carries the key", () => {
    assert.equal(classifyEditDeposit({ recordId: 7, recordFlag: "not_reported", probeRows: null }), "unknown");
    assert.equal(
      classifyEditDeposit({ recordId: 7, recordFlag: "not_reported", probeRows: [{ id: 3, add_on_deposit: false }] }),
      "unknown",
    );
    assert.equal(
      classifyEditDeposit({ recordId: 7, recordFlag: "not_reported", probeRows: [{ id: 3, add_on_deposit: null }] }),
      "unknown",
    );
    assert.equal(
      classifyEditDeposit({
        recordId: 7,
        recordFlag: "not_reported",
        probeRows: [{ id: 3 }, { id: 4, add_on_deposit: true }],
      }),
      "unknown",
    );
  });

  it("is unknown when the only other evidence is a duplicate or an id-less row that carries the key (R2)", () => {
    assert.equal(
      classifyEditDeposit({ recordId: 7, recordFlag: "not_reported", probeRows: [{ id: 7 }, { id: 7 }] }),
      "unknown",
    );
    assert.equal(
      classifyEditDeposit({
        recordId: 7,
        recordFlag: "not_reported",
        probeRows: [{ id: 3 }, { add_on_deposit: false }],
      }),
      "unknown",
    );
    assert.equal(
      classifyEditDeposit({ recordId: 7, recordFlag: "not_reported", probeRows: [{ id: 3 }, { add_on_deposit: "no" }] }),
      "unknown",
    );
  });

  it("is unknown when the list reports the same record with the key", () => {
    assert.equal(
      classifyEditDeposit({
        recordId: 7,
        recordFlag: "not_reported",
        probeRows: [{ id: 3 }, { id: 7, add_on_deposit: false }],
      }),
      "unknown",
    );
  });

  it("probes only for a record whose flag isn't reported", () => {
    assert.equal(needsDepositProbe("not_reported"), true);
    assert.equal(needsDepositProbe("unrecognised"), false);
    assert.equal(needsDepositProbe("deposit"), false);
    assert.equal(needsDepositProbe("order"), false);
  });
});

describe("isDepositResolved — list row mutability (FR-012b, D1)", () => {
  it("resolves confirmed flags under any evidence", () => {
    for (const ev of ["present", "absent", "inconclusive"] as const) {
      assert.equal(isDepositResolved("deposit", ev), true);
      assert.equal(isDepositResolved("order", ev), true);
      assert.equal(isDepositResolved("unrecognised", ev), false);
    }
  });

  it("resolves a not-reported flag only on a legacy server", () => {
    assert.equal(isDepositResolved("not_reported", "absent"), true);
    assert.equal(isDepositResolved("not_reported", "present"), false);
    assert.equal(isDepositResolved("not_reported", "inconclusive"), false);
  });
});

describe("depositPayload — when a save sends add_on_deposit (FR-008, Q2-A)", () => {
  it("always sends the choice on create", () => {
    assert.deepEqual(depositPayload({ mode: "create", editKind: null, loaded: null, chosen: false }), {
      add_on_deposit: false,
    });
    assert.deepEqual(depositPayload({ mode: "create", editKind: null, loaded: null, chosen: true }), {
      add_on_deposit: true,
    });
  });

  it("sends it on a confirmed edit only when the choice changed", () => {
    const edit = (loaded: DepositFlag, chosen: boolean) =>
      depositPayload({ mode: "edit", editKind: "confirmed", loaded, chosen });
    assert.deepEqual(edit("deposit", true), {});
    assert.deepEqual(edit("deposit", false), { add_on_deposit: false });
    assert.deepEqual(edit("order", false), {});
    assert.deepEqual(edit("order", true), { add_on_deposit: true });
  });

  it("never sends it on a legacy or unknown edit, or without a loaded value", () => {
    for (const chosen of [true, false]) {
      assert.deepEqual(depositPayload({ mode: "edit", editKind: "legacy", loaded: "not_reported", chosen }), {});
      assert.deepEqual(depositPayload({ mode: "edit", editKind: "unknown", loaded: "unrecognised", chosen }), {});
      assert.deepEqual(depositPayload({ mode: "edit", editKind: "confirmed", loaded: null, chosen }), {});
      assert.deepEqual(depositPayload({ mode: "edit", editKind: null, loaded: "order", chosen }), {});
    }
  });
});

describe("confirmDepositSave — rows C1–C13 (FR-011, F3)", () => {
  const all: DepositFlag[] = ["deposit", "order", "not_reported", "unrecognised"];

  it("C1–C3: a deposit expectation", () => {
    const create = (reported: DepositFlag) =>
      confirmDepositSave({ mode: "create", editKind: null, support: "supported", sent: true, loaded: null, reported });
    assert.equal(create("deposit"), "confirmed");
    assert.equal(create("order"), "mismatch");
    assert.equal(create("not_reported"), "not_confirmed");
    assert.equal(create("unrecognised"), "not_confirmed");
  });

  it("C4–C5: an order create on a supporting server", () => {
    const create = (reported: DepositFlag) =>
      confirmDepositSave({ mode: "create", editKind: null, support: "supported", sent: false, loaded: null, reported });
    assert.equal(create("order"), "confirmed");
    assert.equal(create("not_reported"), "not_confirmed");
    assert.equal(create("unrecognised"), "not_confirmed");
    assert.equal(create("deposit"), "mismatch");
  });

  it("C6–C8: an order create where support was unsupported, unknown or still checking", () => {
    for (const support of ["unsupported", "unknown", "checking"] as const) {
      const create = (reported: DepositFlag) =>
        confirmDepositSave({ mode: "create", editKind: null, support, sent: false, loaded: null, reported });
      assert.equal(create("not_reported"), "confirmed", support);
      assert.equal(create("order"), "confirmed", support);
      assert.equal(create("deposit"), "mismatch", support);
      assert.equal(create("unrecognised"), "not_confirmed", support);
    }
  });

  it("C9–C11: a confirmed edit, flag sent or not", () => {
    const edit = (loaded: DepositFlag, sent: boolean | undefined, reported: DepositFlag) =>
      confirmDepositSave({ mode: "edit", editKind: "confirmed", support: null, sent, loaded, reported });
    assert.equal(edit("order", undefined, "order"), "confirmed");
    assert.equal(edit("deposit", undefined, "deposit"), "confirmed");
    assert.equal(edit("order", undefined, "deposit"), "mismatch");
    assert.equal(edit("deposit", false, "order"), "confirmed");
    assert.equal(edit("deposit", false, "deposit"), "mismatch");
    assert.equal(edit("order", true, "deposit"), "confirmed");
    assert.equal(edit("order", undefined, "not_reported"), "not_confirmed");
    assert.equal(edit("deposit", undefined, "unrecognised"), "not_confirmed");
  });

  it("C12–C13: a legacy edit", () => {
    const edit = (reported: DepositFlag) =>
      confirmDepositSave({ mode: "edit", editKind: "legacy", support: null, sent: undefined, loaded: "not_reported", reported });
    assert.equal(edit("not_reported"), "confirmed");
    assert.equal(edit("deposit"), "not_confirmed");
    assert.equal(edit("order"), "not_confirmed");
    assert.equal(edit("unrecognised"), "not_confirmed");
  });

  it("never reports a 2xx as a failure", () => {
    for (const reported of all) {
      for (const mode of ["create", "edit"] as const) {
        const out = confirmDepositSave({
          mode,
          editKind: mode === "edit" ? "confirmed" : null,
          support: "unknown",
          sent: mode === "create" ? false : undefined,
          loaded: mode === "edit" ? "order" : null,
          reported,
        });
        assert.ok(["confirmed", "not_confirmed", "mismatch"].includes(out), `${mode} ${reported}`);
      }
    }
  });
});

describe("save notices and unknown outcomes (FR-011, FR-011a)", () => {
  it("names the save as done and warns against creating it again", () => {
    const create = depositSaveNotice("create", "not_reported");
    assert.equal(create.title, "Fee created — deposit setting not confirmed");
    assert.match(create.message, /don't create it again/i);
    const edit = depositSaveNotice("edit", "order");
    assert.equal(edit.title, "Changes saved — deposit setting not confirmed");
    assert.match(edit.message, /part of the order total/);
    assert.match(depositSaveNotice("edit", "deposit").message, /added on the deposit/);
  });

  it("treats transport failures and server errors as unknown outcomes, never 4xx", () => {
    assert.equal(isUnknownSaveOutcome(0), true);
    assert.equal(isUnknownSaveOutcome(500), true);
    assert.equal(isUnknownSaveOutcome(503), true);
    for (const s of [400, 401, 403, 404, 409, 422]) assert.equal(isUnknownSaveOutcome(s), false, String(s));
  });

  it("words every unknown outcome as unconfirmed, pointing to the list before another attempt (R5)", () => {
    const texts = [
      UNKNOWN_CREATE_TEXT,
      UNKNOWN_EDIT_TEXT,
      UNKNOWN_STATUS_NOTICE.title,
      UNKNOWN_STATUS_NOTICE.message,
      UNKNOWN_DELETE_NOTICE.title,
      UNKNOWN_DELETE_NOTICE.message,
    ];
    for (const t of texts) {
      assert.doesNotMatch(t, /\bfail|\berror\b|try again now|retry/i, t);
    }
    for (const t of [UNKNOWN_CREATE_TEXT, UNKNOWN_EDIT_TEXT, UNKNOWN_STATUS_NOTICE.message, UNKNOWN_DELETE_NOTICE.message]) {
      assert.match(t, /couldn't confirm/i, t);
      assert.match(t, /check/i, t);
    }
    assert.match(UNKNOWN_CREATE_TEXT, /may already exist/);
  });
});

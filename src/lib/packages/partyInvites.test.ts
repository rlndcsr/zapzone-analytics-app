import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  confirmPartyInvites,
  PARTY_INVITES_HELP,
  PARTY_INVITES_LABEL,
  PARTY_INVITES_NOT_CONFIRMED,
  PARTY_INVITES_NOT_COPIED,
  partyInvitesAfterSave,
  partyInvitesCreateField,
  partyInvitesDuplicateField,
  partyInvitesEditValue,
  partyInvitesFrom,
  partyInvitesNote,
  partyInvitesReplyCheck,
} from "./partyInvites.ts";

const MALFORMED: unknown[] = [undefined, null, 0, 1, "true", "false", "1", "", {}, [], Number.NaN];

describe("partyInvitesFrom — strict booleans only", () => {
  it("reads true and false as known values", () => {
    assert.equal(partyInvitesFrom(true), true);
    assert.equal(partyInvitesFrom(false), false);
  });

  it("reads anything else as unknown (null), never as false", () => {
    for (const raw of MALFORMED) assert.equal(partyInvitesFrom(raw), null, `raw ${String(raw)}`);
  });

  it("keeps a known false distinct from unknown", () => {
    assert.notEqual(partyInvitesFrom(false), partyInvitesFrom(undefined));
    assert.strictEqual(partyInvitesFrom(false), false);
  });
});

describe("partyInvitesCreateField — always the explicit boolean", () => {
  it("sends false for the default (untouched) toggle", () => {
    assert.deepEqual(partyInvitesCreateField(false), { party_invites_enabled: false });
  });

  it("sends true when switched on", () => {
    assert.deepEqual(partyInvitesCreateField(true), { party_invites_enabled: true });
  });
});

describe("partyInvitesEditValue — changed-only (D1)", () => {
  it("omits an unchanged known value", () => {
    assert.equal(partyInvitesEditValue(true, true), undefined);
    assert.equal(partyInvitesEditValue(false, false), undefined);
  });

  it("sends false → true", () => {
    assert.equal(partyInvitesEditValue(false, true), true);
  });

  it("sends true → false", () => {
    assert.equal(partyInvitesEditValue(true, false), false);
  });

  it("omits a change that was reverted (the current value equals the loaded one again)", () => {
    let current = false;
    current = true; // staff switch it on…
    current = false; // …and back off
    assert.equal(partyInvitesEditValue(false, current), undefined);
  });

  it("never sends when the loaded value is unknown, whatever the toggle shows", () => {
    assert.equal(partyInvitesEditValue(null, false), undefined);
    assert.equal(partyInvitesEditValue(null, true), undefined);
  });
});

describe("partyInvitesDuplicateField — copy known, omit unknown (D2)", () => {
  it("copies true", () => {
    assert.deepEqual(partyInvitesDuplicateField(true), { party_invites_enabled: true });
  });

  it("copies false", () => {
    assert.deepEqual(partyInvitesDuplicateField(false), { party_invites_enabled: false });
  });

  it("omits the key entirely when unknown", () => {
    const field = partyInvitesDuplicateField(null);
    assert.deepEqual(field, {});
    assert.equal("party_invites_enabled" in field, false);
  });
});

describe("confirmPartyInvites — both directions (F1)", () => {
  it("confirms a matching true and a matching false", () => {
    assert.equal(confirmPartyInvites(true, true), "confirmed");
    assert.equal(confirmPartyInvites(false, false), "confirmed");
  });

  it("reports a contradiction in either direction", () => {
    assert.equal(confirmPartyInvites(true, false), "contradicted");
    assert.equal(confirmPartyInvites(false, true), "contradicted");
  });

  it("reports a missing or malformed reply as unconfirmed, for true and for false", () => {
    for (const sent of [true, false]) {
      for (const raw of MALFORMED) {
        assert.equal(confirmPartyInvites(sent, raw), "unconfirmed", `sent ${sent}, raw ${String(raw)}`);
      }
    }
  });

  it("does not use truthiness: 1 is not true and 0 is not false", () => {
    assert.equal(confirmPartyInvites(true, 1), "unconfirmed");
    assert.equal(confirmPartyInvites(false, 0), "unconfirmed");
    assert.equal(confirmPartyInvites(false, null), "unconfirmed");
  });
});

describe("partyInvitesReplyCheck — nothing sent, nothing to confirm", () => {
  it("is null when the field was omitted, whatever the reply says", () => {
    assert.equal(partyInvitesReplyCheck(undefined, true), null);
    assert.equal(partyInvitesReplyCheck(undefined, false), null);
    assert.equal(partyInvitesReplyCheck(undefined, undefined), null);
  });

  it("checks a sent value like confirmPartyInvites", () => {
    assert.equal(partyInvitesReplyCheck(true, true), "confirmed");
    assert.equal(partyInvitesReplyCheck(false, true), "contradicted");
    assert.equal(partyInvitesReplyCheck(false, undefined), "unconfirmed");
  });
});

describe("partyInvitesAfterSave — the edit form's baseline after a save", () => {
  it("takes the sent value when confirmed", () => {
    assert.equal(partyInvitesAfterSave(true, "confirmed"), true);
    assert.equal(partyInvitesAfterSave(false, "confirmed"), false);
  });

  it("takes the value the reply stated when contradicted", () => {
    assert.equal(partyInvitesAfterSave(true, "contradicted"), false);
    assert.equal(partyInvitesAfterSave(false, "contradicted"), true);
  });

  it("becomes unknown when the reply didn't say", () => {
    assert.equal(partyInvitesAfterSave(true, "unconfirmed"), null);
    assert.equal(partyInvitesAfterSave(false, "unconfirmed"), null);
  });
});

describe("partyInvitesNote — partial-success feedback", () => {
  it("adds nothing when the setting was confirmed or not sent", () => {
    assert.equal(partyInvitesNote("confirmed"), null);
    assert.equal(partyInvitesNote(null), null);
  });

  it("adds the not-confirmed note for a contradicted or unconfirmed reply", () => {
    assert.equal(partyInvitesNote("contradicted"), PARTY_INVITES_NOT_CONFIRMED);
    assert.equal(partyInvitesNote("unconfirmed"), PARTY_INVITES_NOT_CONFIRMED);
  });

  it("says the package was saved and asks to check, without asking to repeat the operation", () => {
    assert.match(PARTY_INVITES_NOT_CONFIRMED, /^The package was saved/);
    assert.match(PARTY_INVITES_NOT_CONFIRMED, /check the package settings/);
    for (const note of [PARTY_INVITES_NOT_CONFIRMED, PARTY_INVITES_NOT_COPIED]) {
      assert.doesNotMatch(note, /try again|again|retry|recreate|failed/i);
    }
  });

  it("explains an unknown duplicate source without claiming on or off", () => {
    assert.equal(partyInvitesNote(null, { sourceUnknown: true }), PARTY_INVITES_NOT_COPIED);
    assert.match(PARTY_INVITES_NOT_COPIED, /couldn't be verified, so it wasn't copied/);
    assert.doesNotMatch(PARTY_INVITES_NOT_COPIED, /\b(enabled|disabled|on|off)\b/i);
  });
});

describe("Web Admin copy", () => {
  it("uses Web's label and helper text verbatim", () => {
    assert.equal(PARTY_INVITES_LABEL, "Send party invitations and waivers");
    assert.equal(
      PARTY_INVITES_HELP,
      "When on, the booking confirmation email includes a link where the customer signs in to invite their party guests, send waiver links and see who has signed.",
    );
  });
});

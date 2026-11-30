import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DEFAULT_FEE_CHARGE_TYPE,
  FEE_CHARGE_TYPE_HINT,
  FEE_CHARGE_TYPE_OPTIONS,
  feeChargeTypeLabel,
  feeChargeTypePayload,
  isFeeChargeType,
  normalizeFeeChargeType,
} from "./feeChargeType.ts";

describe("reading a stored charge type", () => {
  it("shows Tax only for the server's exact 'tax'", () => {
    assert.equal(normalizeFeeChargeType("tax"), "tax");
    assert.equal(normalizeFeeChargeType("fee"), "fee");
  });

  it("shows anything missing, malformed or unsupported as a Customer fee, as the server reports it", () => {
    for (const raw of [undefined, null, "", "TAX", " tax ", "vat", "Sales Tax", 1, true, {}]) {
      assert.equal(normalizeFeeChargeType(raw), "fee", JSON.stringify(raw));
    }
  });

  it("uses the Web Admin labels", () => {
    assert.equal(feeChargeTypeLabel("fee"), "Customer fee");
    assert.equal(feeChargeTypeLabel("tax"), "Tax");
  });
});

describe("the charge type choices", () => {
  it("offers exactly the server's values, Customer fee first, with the Web hint", () => {
    assert.deepEqual(FEE_CHARGE_TYPE_OPTIONS, [
      { label: "Customer fee", value: "fee" },
      { label: "Tax", value: "tax" },
    ]);
    assert.equal(DEFAULT_FEE_CHARGE_TYPE, "fee");
    assert.equal(
      FEE_CHARGE_TYPE_HINT,
      "Reports count taxes as Tax Charged and every other charge as Customer Fees.",
    );
    assert.equal(isFeeChargeType("fee"), true);
    assert.equal(isFeeChargeType("tax"), true);
    assert.equal(isFeeChargeType("vat"), false);
  });
});

describe("what a save sends", () => {
  it("always sends the choice on create, Customer fee by default", () => {
    assert.deepEqual(
      feeChargeTypePayload({ editing: false, loaded: null, chosen: DEFAULT_FEE_CHARGE_TYPE }),
      { charge_type: "fee" },
    );
    assert.deepEqual(feeChargeTypePayload({ editing: false, loaded: null, chosen: "tax" }), {
      charge_type: "tax",
    });
  });

  it("never sends anything but fee or tax on create", () => {
    assert.deepEqual(feeChargeTypePayload({ editing: false, loaded: null, chosen: "vat" }), {
      charge_type: "fee",
    });
  });

  it("sends nothing on an edit that left the charge type alone", () => {
    assert.deepEqual(feeChargeTypePayload({ editing: true, loaded: "tax", chosen: "tax" }), {});
    assert.deepEqual(feeChargeTypePayload({ editing: true, loaded: "fee", chosen: "fee" }), {});
  });

  it("sends the new value when staff changed it", () => {
    assert.deepEqual(feeChargeTypePayload({ editing: true, loaded: "fee", chosen: "tax" }), {
      charge_type: "tax",
    });
    assert.deepEqual(feeChargeTypePayload({ editing: true, loaded: "tax", chosen: "fee" }), {
      charge_type: "fee",
    });
  });

  it("sends nothing when a choice was changed and then put back", () => {
    // the decision reads only where the choice ended up: Tax was picked, then Customer fee again
    assert.deepEqual(feeChargeTypePayload({ editing: true, loaded: "fee", chosen: "fee" }), {});
  });

  it("never writes back a fallback for a stored value it could not read", () => {
    // stored "vat" (or missing) is SHOWN as Customer fee; an unrelated edit must not persist that
    const loaded = normalizeFeeChargeType("vat");
    assert.deepEqual(feeChargeTypePayload({ editing: true, loaded, chosen: loaded }), {});
    const missing = normalizeFeeChargeType(undefined);
    assert.deepEqual(feeChargeTypePayload({ editing: true, loaded: missing, chosen: missing }), {});
  });

  it("sends nothing on an edit whose record never loaded", () => {
    assert.deepEqual(feeChargeTypePayload({ editing: true, loaded: null, chosen: "tax" }), {});
  });

  it("never sends an unsupported value on edit", () => {
    assert.deepEqual(feeChargeTypePayload({ editing: true, loaded: "fee", chosen: "vat" }), {});
  });
});

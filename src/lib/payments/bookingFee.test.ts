import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  bookingFeeLine,
  parseBookingFee,
  withBookingFee,
} from "./bookingFee.ts";

describe("parseBookingFee", () => {
  it("reads numbers and the backend's decimal strings", () => {
    assert.equal(parseBookingFee(1.75), 1.75);
    assert.equal(parseBookingFee("1.75"), 1.75);
    assert.equal(parseBookingFee("0.00"), 0);
  });

  it("treats anything else as no fee", () => {
    for (const value of [undefined, null, "", "abc", -2, "-2", NaN, Infinity, {}]) {
      assert.equal(parseBookingFee(value), 0);
    }
  });
});

describe("withBookingFee", () => {
  it("adds in cents", () => {
    assert.equal(withBookingFee(0.1, 0.2), 0.3);
    assert.equal(withBookingFee(100, 3.5), 103.5);
  });
});

describe("bookingFeeLine", () => {
  it("shows a charged fee and a returned one, like the web list", () => {
    assert.equal(bookingFeeLine(3.5, "completed"), "+$3.50 booking fee");
    assert.equal(bookingFeeLine(3.5, "refunded"), "-$3.50 booking fee returned");
    assert.equal(bookingFeeLine(3.5, "voided"), "-$3.50 booking fee returned");
  });

  it("shows nothing without a fee", () => {
    assert.equal(bookingFeeLine(0, "completed"), null);
  });
});

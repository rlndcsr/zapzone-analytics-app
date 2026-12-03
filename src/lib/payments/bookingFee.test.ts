import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  BOOKING_FEE_PERCENT_ERROR,
  bookingFeeLine,
  bookingFeePayload,
  bookingFeePercentLabel,
  bookingFeeText,
  parseBookingFee,
  sanitizeBookingFeeInput,
  validateBookingFeePercent,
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

describe("bookingFeePercentLabel", () => {
  it("keeps up to two decimals without trailing zeros", () => {
    assert.equal(bookingFeePercentLabel(3.5), "3.5%");
    assert.equal(bookingFeePercentLabel(3), "3%");
    assert.equal(bookingFeePercentLabel(2.255), "2.25%");
  });
});

describe("location booking fee field", () => {
  it("formats the stored value", () => {
    assert.equal(bookingFeeText("3.50"), "3.5");
    assert.equal(bookingFeeText(null), "0");
    assert.equal(bookingFeeText("x"), "0");
  });

  it("keeps digits and the point only", () => {
    assert.equal(sanitizeBookingFeeInput("3,5 %"), "35");
    assert.equal(sanitizeBookingFeeInput("3.5%"), "3.5");
  });

  it("accepts 0 to 10 with up to two decimals; blank is 0", () => {
    assert.deepEqual(validateBookingFeePercent(""), { ok: true, percent: 0 });
    assert.deepEqual(validateBookingFeePercent("3.25"), { ok: true, percent: 3.25 });
    assert.deepEqual(validateBookingFeePercent("10"), { ok: true, percent: 10 });
  });

  it("refuses more than 10, three decimals and malformed values", () => {
    for (const input of ["10.01", "11", "3.255", "3.", ".5", "1.2.3", "100"]) {
      assert.deepEqual(validateBookingFeePercent(input), { ok: false, error: BOOKING_FEE_PERCENT_ERROR });
    }
  });

  it("sends the fee only when it changed and the current value is known", () => {
    assert.equal(bookingFeePayload("3.5", 3.5), null);
    assert.equal(bookingFeePayload("3.50", 3.5), null);
    assert.deepEqual(bookingFeePayload("4", 3.5), { booking_fee_percent: 4 });
    assert.deepEqual(bookingFeePayload("", 2), { booking_fee_percent: 0 });
    assert.equal(bookingFeePayload("4", null), null);
    assert.equal(bookingFeePayload("12", 3), null);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  bookingPaymentBody,
  checkReceiptNumber,
  csvSafeCell,
  orderCashPaymentInput,
  orderVenuePaymentInput,
  quoteCsvCell,
  RECEIPT_NUMBER_MAX_LENGTH,
  receiptNumberError,
  receiptNumberLength,
  receiptNumberOf,
  receiptNumberPayload,
  ticketOrderPaymentBody,
  type TicketOrderPaymentInput,
} from "./receiptNumber.ts";

/** What goes on the wire: JSON drops undefined keys and keeps key order. */
const wire = (v: unknown) => JSON.stringify(v);

describe("receipt number input", () => {
  it("trims, and treats blank as absent", () => {
    assert.deepEqual(checkReceiptNumber("  TEST-1 "), { ok: true, value: "TEST-1" });
    for (const blank of ["", "   ", "\t\n", null, undefined]) {
      assert.deepEqual(checkReceiptNumber(blank), { ok: true, value: null });
    }
  });

  it("allows exactly 100 code points — astral characters count once — and never truncates", () => {
    const ascii = "A".repeat(100);
    assert.deepEqual(checkReceiptNumber(ascii), { ok: true, value: ascii });
    const emoji = "😀".repeat(100); // 200 UTF-16 units, 100 characters to the Backend
    assert.equal(emoji.length, 200);
    assert.equal(receiptNumberLength(emoji), 100);
    assert.deepEqual(checkReceiptNumber(emoji), { ok: true, value: emoji });
    // padding beyond the limit is fine: the server measures the trimmed value Mobile sends
    assert.deepEqual(checkReceiptNumber(`   ${ascii}   `), { ok: true, value: ascii });
    assert.equal(receiptNumberError(`   ${ascii}   `), null);
  });

  it("refuses 101 code points with the length, instead of cutting it", () => {
    assert.deepEqual(checkReceiptNumber("A".repeat(101)), { ok: false, length: 101 });
    assert.deepEqual(checkReceiptNumber("😀".repeat(101)), { ok: false, length: 101 });
    assert.equal(
      receiptNumberError("A".repeat(101)),
      `Receipt Number must be ${RECEIPT_NUMBER_MAX_LENGTH} characters or fewer (it has 101).`,
    );
  });

  it("sends the key only when the field is shown and filled", () => {
    assert.deepEqual(receiptNumberPayload(" R-1 ", true), { external_reference: "R-1" });
    assert.deepEqual(receiptNumberPayload(" R-1 ", false), {}); // hidden — a stale value is never sent
    assert.deepEqual(receiptNumberPayload("   ", true), {});
    assert.deepEqual(receiptNumberPayload(null, true), {});
    assert.throws(() => receiptNumberPayload("A".repeat(101), true), RangeError);
    assert.deepEqual(receiptNumberPayload("A".repeat(101), false), {});
  });

  it("reads a stored receipt only when it is a non-empty string", () => {
    assert.equal(receiptNumberOf(42), null);
    assert.equal(receiptNumberOf(null), null);
    assert.equal(receiptNumberOf(""), null);
    assert.equal(receiptNumberOf("   "), null);
    assert.equal(receiptNumberOf(" x "), "x");
  });
});

describe("Receipt # CSV cell", () => {
  it("neutralises formula-like values, including after whitespace or control characters", () => {
    for (const v of ["=1+1", "+1", "-1", "@a", "\t1", "\r1", " =1", "\u0000=1", "﻿@x", "\n-2"]) {
      assert.equal(csvSafeCell(v), `'${v}`, JSON.stringify(v));
    }
  });

  it("leaves ordinary values alone", () => {
    for (const v of ["TEST-1", "", "a=b", "R 100", "1-2"]) {
      assert.equal(csvSafeCell(v), v);
    }
  });

  it("quotes cells exactly as the b738211 export did", () => {
    // payments.tsx before WS5: const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    for (const v of ["a,b", 'a"b', "a\nb", "a\r\nb", null, undefined, 5, "", "'=1"]) {
      assert.equal(quoteCsvCell(v), esc(v));
    }
    assert.equal(quoteCsvCell(csvSafeCell('=HYPERLINK("x")')), `"'=HYPERLINK(""x"")"`);
  });
});

describe("request bodies are the b738211 bodies when no receipt is given", () => {
  // Frozen copy of bookingsService.recordBookingPayment's body at b738211.
  const frozenBooking = (p: {
    bookingId: number;
    amount: number;
    locationId: number | null;
    customerId: number | null;
    method?: "in-store" | "authorize.net";
    notes?: string | null;
    referenceNumber?: string | null;
  }) => {
    const method = p.method ?? "in-store";
    const defaultNote = p.referenceNumber
      ? `${method === "in-store" ? "In-store" : "Authorize.net"} payment for booking ${p.referenceNumber}`
      : "Recorded from analytics app";
    return {
      payable_id: p.bookingId,
      payable_type: "booking",
      customer_id: p.customerId ?? undefined,
      location_id: p.locationId ?? undefined,
      amount: p.amount,
      currency: "USD",
      method,
      status: "completed",
      notes: p.notes?.trim() || defaultNote,
    };
  };

  const bookingFlows = {
    // M1 Process Payment: method, the sheet's notes and the booking reference
    M1: { bookingId: 501, amount: 40, locationId: 3, customerId: 77, method: "in-store" as const, notes: "", referenceNumber: "BK-TEST" },
    M1notes: { bookingId: 501, amount: 40, locationId: 3, customerId: 77, method: "in-store" as const, notes: "  paid cash  ", referenceNumber: "BK-TEST" },
    // M2 check-in Add Payment
    M2: { bookingId: 9, amount: 12.5, locationId: 3, customerId: null },
    // M3 Create Booking (amount already capped by the screen)
    M3: { bookingId: 10, amount: 99.99, locationId: 4, customerId: 12 },
    // M4 Manual Booking
    M4: { bookingId: 11, amount: 50, locationId: null, customerId: null },
  };

  for (const [flow, params] of Object.entries(bookingFlows)) {
    it(`${flow}: identical body and key order`, () => {
      const body = bookingPaymentBody(params);
      assert.deepEqual(body, frozenBooking(params));
      assert.equal(wire(body), wire(frozenBooking(params)));
    });
    it(`${flow}: a receipt is appended last and changes nothing else`, () => {
      const body = bookingPaymentBody({ ...params, externalReference: "TEST-0001" });
      const { external_reference, ...rest } = body as typeof body & { external_reference?: string };
      assert.equal(external_reference, "TEST-0001");
      assert.equal(wire(rest), wire(frozenBooking(params)));
      assert.equal(Object.keys(body).at(-1), "external_reference");
      assert.equal(wire(bookingPaymentBody({ ...params, externalReference: null })), wire(frozenBooking(params)));
    });
  }

  it("M5: the bulk order cash leg", () => {
    // Frozen: create-purchase.tsx recordPayment input + paymentsService body at b738211.
    const m5Input: TicketOrderPaymentInput = {
      payable_id: 88,
      payable_type: "ticket_order",
      amount: 25,
      method: "in-store",
      status: "completed",
      location_id: 3,
      customer_id: 77,
      notes: "Collected at creation for order ORD-TEST",
    };
    const frozen = { currency: "USD", status: "completed", ...m5Input };
    const params = { orderId: 88, amount: 25, locationId: 3, customerId: 77, referenceNumber: "ORD-TEST" };
    assert.equal(wire(ticketOrderPaymentBody(orderCashPaymentInput(params))), wire(frozen));
    const noCustomer = ticketOrderPaymentBody(orderCashPaymentInput({ ...params, customerId: null }));
    assert.equal("customer_id" in JSON.parse(wire(noCustomer)), false);
    const withReceipt = ticketOrderPaymentBody(orderCashPaymentInput({ ...params, externalReference: "TEST-0002" }));
    assert.equal(wire(withReceipt), wire({ ...frozen, external_reference: "TEST-0002" }));
  });

  it("M6: the venue payment on order details", () => {
    // Frozen: order-details.tsx recordPayment input + paymentsService body at b738211.
    const m6Input: TicketOrderPaymentInput = {
      payable_id: 88,
      payable_type: "ticket_order",
      amount: 12.75,
      method: "in-store",
      status: "completed",
      location_id: 3,
      notes: "Venue payment for order ORD-TEST",
    };
    const frozen = { currency: "USD", status: "completed", ...m6Input };
    const params = { orderId: 88, amount: 12.75, locationId: 3, referenceNumber: "ORD-TEST" };
    assert.equal(wire(ticketOrderPaymentBody(orderVenuePaymentInput(params))), wire(frozen));
    const withReceipt = ticketOrderPaymentBody(orderVenuePaymentInput({ ...params, externalReference: "TEST-0003" }));
    assert.equal(wire(withReceipt), wire({ ...frozen, external_reference: "TEST-0003" }));
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { derivePaymentStatus } from "../payments/paymentState.ts";
import { customBookingRequest, type CustomBookingRequestInput, isCustomSlotClosed } from "./customBooking.ts";

/** What goes on the wire: JSON drops undefined keys and keeps key order. */
const wire = (v: unknown) => JSON.stringify(v);

const customPackage = {
  name: "Corporate Night",
  category: "Custom: Group",
  duration_minutes: 120,
  pricing_type: "per_booking",
  price: 300,
} as unknown as CustomBookingRequestInput["customPackage"];

const raw = {
  customerName: "  Test Guest ",
  email: " guest@example.test ",
  phone: "",
  address: "",
  city: " Town ",
  stateField: "",
  zip: "",
  country: "",
  notes: "  bring cake ",
  gohName: "",
  gohAge: "",
  gohGender: null as null,
};

const input = (over: Partial<CustomBookingRequestInput> = {}): CustomBookingRequestInput => ({
  overrideToken: null,
  checkoutKey: "ck-1",
  guest: {
    name: raw.customerName,
    email: raw.email,
    phone: raw.phone,
    address: raw.address,
    city: raw.city,
    state: raw.stateField,
    zip: raw.zip,
    country: raw.country,
  },
  locationId: 3,
  customPackage,
  spaces: [12],
  date: "2026-12-05",
  time: "15:00",
  participants: 10,
  total: 330,
  amountPaid: 100,
  paymentMethod: "in-store",
  status: "confirmed",
  flexible: true,
  notes: raw.notes,
  additionalAddons: [{ addon_id: 4, quantity: 2, price_at_booking: 15 }],
  createdBy: 9,
  guestOfHonor: { name: raw.gohName, age: raw.gohAge, gender: raw.gohGender },
  sendEmailToStaff: false,
  appliedFees: [],
  sendEmail: true,
  ...over,
});

/**
 * Frozen copy of manual-booking.tsx's custom `bookingInput` literal at d4964e9, built from the
 * same raw values (selectedRoomId = 12).
 */
const frozenD4964e9 = (selectedRoomId: number | null, overrideToken: string | null = null) => {
  const paymentMethod = "in-store" as "in-store" | "paylater";
  const paidNow = 100;
  const customTotal = 330;
  const additionalAddons = [{ addon_id: 4, quantity: 2, price_at_booking: 15 }];
  const appliedFees: unknown[] = [];
  return {
    overlap_override_token: overrideToken ?? undefined,
    checkout_key: "ck-1",
    guest_name: raw.customerName.trim(),
    guest_email: raw.email.trim() || undefined,
    guest_phone: raw.phone.trim() || undefined,
    guest_address: raw.address.trim() || undefined,
    guest_city: raw.city.trim() || undefined,
    guest_state: raw.stateField.trim() || undefined,
    guest_zip: raw.zip.trim() || undefined,
    guest_country: raw.country.trim() || undefined,
    location_id: 3,
    package_id: null,
    custom_package: customPackage,
    room_id: selectedRoomId ?? undefined,
    type: "package",
    booking_date: "2026-12-05",
    booking_time: "15:00",
    participants: 10,
    duration: customPackage.duration_minutes,
    duration_unit: "minutes",
    total_amount: customTotal,
    amount_paid: paidNow,
    payment_method: paymentMethod,
    status: "confirmed",
    payment_status: paymentMethod === "paylater" ? "pending" : derivePaymentStatus(paidNow, customTotal),
    is_manual_entry: true,
    skip_date_validation: true,
    notes: raw.notes.trim() || undefined,
    additional_addons: additionalAddons.length ? additionalAddons : undefined,
    created_by: 9,
    guest_of_honor_name: raw.gohName.trim() || undefined,
    guest_of_honor_age: raw.gohAge.trim() ? Number(raw.gohAge) : undefined,
    guest_of_honor_gender: raw.gohGender || undefined,
    sent_email_to_staff: false,
    applied_fees: appliedFees.length ? appliedFees : null,
    send_email: true,
  };
};

describe("Manual Booking custom request (F6, FR-004)", () => {
  it("one space is byte-identical to the d4964e9 request", () => {
    assert.equal(wire(customBookingRequest(input())), wire(frozenD4964e9(12)));
    assert.equal(
      wire(customBookingRequest(input({ overrideToken: "tok" }))),
      wire(frozenD4964e9(12, "tok")),
    );
  });

  it("several spaces differ only by room_ids, right after room_id; room_id is the first", () => {
    const multi = customBookingRequest(input({ spaces: [15, 12, 9] })) as Record<string, unknown>;
    assert.equal(multi.room_id, 15);
    assert.deepEqual(multi.room_ids, [15, 12, 9]);
    const { room_ids: _ids, ...rest } = multi;
    assert.equal(wire(rest), wire({ ...frozenD4964e9(15) }));
    const keys = Object.keys(multi);
    assert.equal(keys[keys.indexOf("room_id") + 1], "room_ids");
  });

  it("fees keep their fee_support_id; amounts, terms and payment fields are untouched by spaces", () => {
    const fees = [{ fee_name: "Service", fee_amount: 30, fee_application_type: "additive", fee_support_id: null }];
    const one = customBookingRequest(input({ appliedFees: fees as never }));
    const many = customBookingRequest(input({ appliedFees: fees as never, spaces: [12, 15] }));
    for (const key of ["total_amount", "amount_paid", "payment_status", "applied_fees", "custom_package", "duration", "participants"] as const) {
      assert.deepEqual(many[key], one[key], key);
    }
    assert.deepEqual(one.applied_fees, fees);
  });

  it("never serialises an empty space set", () => {
    assert.throws(() => customBookingRequest(input({ spaces: [] })), RangeError);
  });
});

describe("blocked-period warning across several spaces (FR-009)", () => {
  const today = new Date("2026-12-01T00:00:00");
  const closure = (roomIds: number[]) => ({
    date: "2026-12-05",
    timeStart: null,
    timeEnd: null,
    isRecurring: false,
    packageIds: [],
    roomIds,
  });

  it("warns when ANY selected space is closed; single-space and null callers behave as before", () => {
    const offs = [closure([9])] as never[];
    assert.equal(isCustomSlotClosed(offs, "2026-12-05", 600, 660, [12, 9], today), true);
    assert.equal(isCustomSlotClosed(offs, "2026-12-05", 600, 660, [12, 15], today), false);
    assert.equal(isCustomSlotClosed(offs, "2026-12-05", 600, 660, 9, today), true);
    assert.equal(isCustomSlotClosed(offs, "2026-12-05", 600, 660, null, today), false);
    assert.equal(isCustomSlotClosed(offs, "2026-12-05", 600, 660, [], today), false);
  });
});

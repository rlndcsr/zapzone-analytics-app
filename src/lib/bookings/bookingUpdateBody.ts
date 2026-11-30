import type { BookingUpdateInput } from "../../services/bookingsService";
import { bookingFeePayload } from "../pricing/appliedFeeIdentity.ts";
import { normalizeSelection } from "./spaceSelection.ts";

/**
 * The PUT /api/bookings/{id} body for a {@link BookingUpdateInput}, moved verbatim out of
 * bookingsService.updateBooking so it can be tested (spec 006 V3). Every caller's body is
 * unchanged; only the space fields gained explicit rules, because the Backend reads an empty
 * `room_id` or `room_ids: []` as "delete every slot" (KL-BOOK-021):
 *  • `roomIds` omitted → no `room_ids`: the booking keeps its spaces (today's behaviour);
 *  • `roomIds` given → a complete, ordered replacement set, sent as is — it must be non-empty,
 *    distinct positive ids, with `roomId` its first;
 *  • anything else (an empty or invalid set, a `roomId` that isn't a positive id) is refused
 *    with a RangeError BEFORE any request is sent — never quietly turned into another edit.
 */
export function bookingUpdateBody(input: BookingUpdateInput): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (input.locationId != null) body.location_id = input.locationId;
  if (input.packageId != null) body.package_id = input.packageId;
  if (input.roomId != null) {
    if (!Number.isSafeInteger(input.roomId) || input.roomId <= 0) {
      throw new RangeError("A booking's space must be a valid space id");
    }
    body.room_id = input.roomId;
  }
  if (input.roomIds !== undefined) {
    const ids = normalizeSelection(input.roomIds);
    if (ids.length === 0 || ids.length !== input.roomIds.length) {
      throw new RangeError("A replacement space set must hold distinct, valid space ids");
    }
    if (body.room_id !== ids[0]) {
      throw new RangeError("The booking's space must be the first of its replacement set");
    }
    body.room_ids = ids;
  }
  if (input.customerName != null) body.guest_name = input.customerName;
  if (input.customerEmail != null) body.guest_email = input.customerEmail;
  if (input.customerPhone != null) body.guest_phone = input.customerPhone;
  if (input.date != null) body.booking_date = input.date;
  if (input.time != null) body.booking_time = input.time;
  if (input.duration != null) body.duration = input.duration;
  if (input.durationUnit != null) body.duration_unit = input.durationUnit;
  if (input.participants != null) body.participants = input.participants;
  if (input.status != null) body.status = input.status;
  if (input.guestOfHonorName !== undefined)
    body.guest_of_honor_name = input.guestOfHonorName;
  if (input.guestOfHonorAge !== undefined)
    body.guest_of_honor_age = input.guestOfHonorAge;
  if (input.guestOfHonorGender !== undefined)
    body.guest_of_honor_gender = input.guestOfHonorGender;
  if (input.customerNotes !== undefined) body.notes = input.customerNotes;
  if (input.sendEmail != null) body.send_notification = input.sendEmail;
  if (input.additionalAddons !== undefined)
    body.additional_addons = input.additionalAddons;
  if (input.additionalAttractions !== undefined)
    body.additional_attractions = input.additionalAttractions;
  if (input.totalAmount !== undefined) body.total_amount = input.totalAmount;
  if (input.discountAmount !== undefined)
    body.discount_amount = input.discountAmount;
  if (input.appliedFees !== undefined) {
    // the same keys as always, plus each row's server-given fee_support_id (WS4 Phase 2)
    body.applied_fees =
      input.appliedFees && input.appliedFees.length > 0
        ? input.appliedFees.map(bookingFeePayload)
        : null;
  }
  // The discount list the reprice quote priced (its special swapped for the
  // new visit's), sent as-is so the saved specials match the saved total.
  if (input.appliedDiscounts !== undefined) {
    body.applied_discounts =
      input.appliedDiscounts && input.appliedDiscounts.length > 0
        ? input.appliedDiscounts
        : null;
  }
  if (input.amountPaid !== undefined) body.amount_paid = input.amountPaid;
  if (input.paymentStatus !== undefined)
    body.payment_status = input.paymentStatus;
  if (input.changeReason) body.change_reason = input.changeReason;
  if (input.overlapOverrideToken)
    body.overlap_override_token = input.overlapOverrideToken;
  return body;
}

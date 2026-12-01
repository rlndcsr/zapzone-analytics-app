import type { PackageDetail } from "../../services/packagesService";
import { partyInvitesDuplicateField } from "./partyInvites.ts";

/**
 * POST /api/packages body for a copy of `d`, moved verbatim out of packagesService.duplicatePackage
 * so it can be frozen in a test (WS6). The only addition is `party_invites_enabled`: the source's
 * known value, or nothing when unknown (approved D2; the Backend default false then applies).
 */
export function duplicatePackageBody(
  d: PackageDetail,
  targetLocationId: number | null,
  askBackendOnly: boolean,
): Record<string, unknown> {
  const sameLocation = Number(targetLocationId) === Number(d.locationId);
  return {
    name: `${d.name} (Copy)`,
    location_id: targetLocationId,
    description: d.description,
    category: d.category,
    package_type: d.packageType || "regular",
    features: d.features,
    price: d.price,
    price_per_additional: d.pricePerAdditional,
    min_participants: d.minParticipants,
    max_participants: d.maxParticipants,
    max_tickets_per_slot: d.maxTicketsPerSlot,
    pricing_type: d.pricingType,
    participant_label: d.participantLabel || null,
    display_label: d.displayLabel || null,
    display_order: d.displayOrder,
    duration: d.duration,
    duration_unit: d.durationUnit,
    price_per_additional_30min: d.pricePerAdditional30min,
    price_per_additional_1hr: d.pricePerAdditional1hr,
    image: d.image,
    is_active: false,
    partial_payment_percentage: d.partialPaymentPercentage,
    partial_payment_fixed: d.partialPaymentFixed,
    has_guest_of_honor: d.hasGuestOfHonor,
    customer_notes: d.customerNotes || null,
    invitation_download_link: d.invitationDownloadLink || null,
    ...partyInvitesDuplicateField(d.partyInvitesEnabled),
    booking_window_days: d.bookingWindowDays,
    min_booking_notice_hours: d.minBookingNoticeHours,
    attraction_ids: sameLocation ? d.attractions.map((a) => a.id) : [],
    addon_ids: sameLocation ? d.addOns.map((a) => a.id) : [],
    room_ids: sameLocation ? d.rooms.map((r) => r.id) : [],
    ...(askBackendOnly ? { available_online: false } : {}),
  };
}

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { PackageDetail } from "../../services/packagesService";
import { duplicatePackageBody } from "./duplicatePackageBody.ts";

// A source with every field the copy reads set to a recognisable value (synthetic data only).
const SOURCE: PackageDetail = {
  id: 41,
  name: "Party Deluxe",
  description: "Two hours of fun",
  category: "Birthday",
  packageType: "holiday",
  isActive: true,
  availableOnline: true,
  features: ["Pizza", "Drinks"],
  price: 299,
  pricePerAdditional: 15,
  pricePerAdditional30min: 40,
  pricePerAdditional1hr: 75,
  minParticipants: 8,
  maxParticipants: 20,
  maxTicketsPerSlot: 3,
  pricingType: "per_person",
  participantLabel: "Kid",
  displayLabel: "Most popular",
  duration: 2,
  durationUnit: "hours",
  bookingWindowDays: 60,
  minBookingNoticeHours: 24,
  hasGuestOfHonor: true,
  partialPaymentPercentage: 25,
  partialPaymentFixed: null,
  customerNotes: "Bring socks",
  invitationDownloadLink: "https://example.test/invite.pdf",
  invitationFile: "invitations/stored.pdf",
  partyInvitesEnabled: true,
  displayOrder: 4,
  locationId: 7,
  locationName: "Test Venue",
  createdAt: "2026-11-01T10:00:00Z",
  attractions: [{ id: 1, name: "Laser Tag", price: 10 }],
  addOns: [
    {
      id: 2,
      name: "Cake",
      price: 30,
      image: null,
      pricingType: null,
      minQuantity: null,
      maxQuantity: null,
      isForced: false,
      priceEachPackages: null,
    },
  ],
  rooms: [{ id: 3, name: "Room A", capacity: 20 }],
  promos: [{ id: 5, name: "Promo", code: "SAVE" }],
  giftCards: [{ id: 6, code: "GC" }],
  schedules: [],
  image: ["packages/deluxe.png"],
};

// The body duplicatePackage sent before WS6, for SOURCE copied into its own location.
const PRE_WS6_SAME_LOCATION = {
  name: "Party Deluxe (Copy)",
  location_id: 7,
  description: "Two hours of fun",
  category: "Birthday",
  package_type: "holiday",
  features: ["Pizza", "Drinks"],
  price: 299,
  price_per_additional: 15,
  min_participants: 8,
  max_participants: 20,
  max_tickets_per_slot: 3,
  pricing_type: "per_person",
  participant_label: "Kid",
  display_label: "Most popular",
  display_order: 4,
  duration: 2,
  duration_unit: "hours",
  price_per_additional_30min: 40,
  price_per_additional_1hr: 75,
  image: ["packages/deluxe.png"],
  is_active: false,
  partial_payment_percentage: 25,
  partial_payment_fixed: null,
  has_guest_of_honor: true,
  customer_notes: "Bring socks",
  invitation_download_link: "https://example.test/invite.pdf",
  booking_window_days: 60,
  min_booking_notice_hours: 24,
  attraction_ids: [1],
  addon_ids: [2],
  room_ids: [3],
};

describe("duplicatePackageBody — frozen payload", () => {
  it("copies a known true and leaves every other key as before", () => {
    assert.deepEqual(duplicatePackageBody(SOURCE, 7, false), {
      ...PRE_WS6_SAME_LOCATION,
      party_invites_enabled: true,
    });
  });

  it("copies a known false (not dropped as falsy)", () => {
    const body = duplicatePackageBody({ ...SOURCE, partyInvitesEnabled: false }, 7, false);
    assert.equal(body.party_invites_enabled, false);
    assert.deepEqual(body, { ...PRE_WS6_SAME_LOCATION, party_invites_enabled: false });
  });

  it("omits the key for an unknown source, leaving exactly the pre-WS6 body", () => {
    const body = duplicatePackageBody({ ...SOURCE, partyInvitesEnabled: null }, 7, false);
    assert.equal("party_invites_enabled" in body, false);
    assert.deepEqual(body, PRE_WS6_SAME_LOCATION);
  });

  it("takes the value from the source it was given", () => {
    const on = duplicatePackageBody({ ...SOURCE, id: 1, partyInvitesEnabled: true }, 7, false);
    const off = duplicatePackageBody({ ...SOURCE, id: 2, partyInvitesEnabled: false }, 7, false);
    assert.equal(on.party_invites_enabled, true);
    assert.equal(off.party_invites_enabled, false);
  });

  it("keeps the cross-location relation drop and the backend-only request unchanged", () => {
    const body = duplicatePackageBody(SOURCE, 9, true);
    assert.deepEqual(body, {
      ...PRE_WS6_SAME_LOCATION,
      location_id: 9,
      attraction_ids: [],
      addon_ids: [],
      room_ids: [],
      party_invites_enabled: true,
      available_online: false,
    });
  });

  it("never sends the stored invitation file or the source's active state", () => {
    const body = duplicatePackageBody(SOURCE, 7, false);
    assert.equal("invitation_file" in body, false);
    assert.equal(body.is_active, false);
  });
});

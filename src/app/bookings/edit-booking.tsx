import { router, useLocalSearchParams } from "expo-router";
import {
  AlertCircle,
  Bell,
  BellOff,
  Calendar as CalendarIcon,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Gift,
  Home,
  MapPin,
  Minus,
  Package as PackageIcon,
  Plus,
  Save,
  User,
} from "lucide-react-native";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BookingChangeHistory } from "../../components/ui/BookingChangeHistory";
import { BookingSummaryPanel } from "../../components/ui/BookingSummaryPanel";
import { EmailSuggestions } from "../../components/ui/EmailSuggestions";
import { InternalNotesLog } from "../../components/ui/InternalNotesLog";
import { useAppUpdateNoticeInset } from "../../lib/hooks/useAppUpdateNotice";
import { OverlapOverrideModal } from "../../components/ui/OverlapOverrideModal";
import { ApiError, mediaUrl } from "../../lib/api";
import { overlapGateConflicts } from "../../lib/overridePin";
import { markBookingsStale } from "../../lib/hooks/useBookings";
import {
  clampAddOnQuantity,
  DEFAULT_MAX_QUANTITY,
  getAddOnMinQuantity,
  isForceAddOn,
  seedForcedAddOns,
} from "../../lib/addOnQuantity";
import {
  bookingDurationMinutes,
  bookingWindowEndKey,
  isDateSelectable,
  isSlotClosed,
  packageClosures,
  withCurrentTimeSlot,
} from "../../lib/bookings/editBookingAvailability";
import {
  addOnSummaryLine,
  attractionSummaryLine,
  extraParticipantsSummaryLine,
  packageSummaryLine,
  type SummaryLine,
} from "../../lib/bookings/bookingSummaryLines";
import { guestOfHonorPayload } from "../../lib/bookings/guestOfHonorPayload";
import {
  isMultiSpace,
  locationChangeBlocked,
  lockedEditFields,
  MULTI_ROOM_LOCATION_MESSAGE,
  MULTI_ROOM_SPACES_NOTICE,
} from "../../lib/bookings/bookingSpaces";
import {
  editSpaceFields,
  flagSelection,
  MAX_SPACES,
  selectionBlocker,
  SPACE_MESSAGES,
  toggleSpace,
  verifyAssignedSpaces,
} from "../../lib/bookings/spaceSelection";
import {
  classifyUpdateFailure,
  classifyUpdateReply,
  STALE_APPROVAL_NOTICE,
  UNKNOWN_UPDATE_NOTICE,
  UNRESOLVED_UPDATE_PROMPT,
  updatedSpacesUnconfirmedNotice,
  type UpdateOutcome,
} from "../../lib/bookings/bookingOutcome";
import {
  fingerprintHash,
  runBookingAttempt,
  unresolvedAttemptsFor,
  updateAttemptKey,
} from "../../lib/bookings/bookingAttemptGuard";
import { confirmUnresolvedAttempt } from "../../lib/bookings/attemptPrompt";
import { SpaceChips } from "../../components/bookings/SpaceChips";
import { bookingUpdateBody } from "../../lib/bookings/bookingUpdateBody";
import { toKey } from "../../lib/date/calendar";
import { venueToday } from "../../lib/date/venueTime";
import {
  clampParticipants,
  participantLimitsLabel,
} from "../../lib/participants";
import { useBookingQuote } from "../../lib/hooks/useBookingQuote";
import { useSpecialDeals } from "../../lib/hooks/useSpecialDeals";
import { hhmm } from "../../lib/pricing/specialPricing";
import { getCurrentUser, getToken } from "../../lib/session";
import {
  bookingUpdateEmailWanted,
  changedStatusField,
  COMPLETING_BOOKING_EMAIL_LABEL,
  COMPLETING_BOOKING_HINT,
  completesVisit,
} from "../../lib/visitFollowUp/statusEdit";
import { describeFollowUp } from "../../lib/visitFollowUp/visitFollowUp";
import {
  fetchDayOffsByLocation,
  type DayOff,
} from "../../services/dayOffsService";
import { createLocationChangeRequest } from "../../services/locationChangeRequestsService";
import {
  fetchLocations,
  type LocationOption,
} from "../../services/locationsService";
import {
  fetchAvailableTimeSlots,
  fetchBookingDetail,
  fetchBookingsByLocationAndDate,
  fetchPackageAvailabilitySchedules,
  fetchPackages,
  fetchRooms,
  isDateBookable,
  updateBooking,
  type AvailableSlot,
  type BookingDetail,
  type BookingUpdateInput,
  type PackageAvailabilitySchedule,
  type PackageOption,
  type RoomOption,
  type ScheduleBooking,
} from "../../services/bookingsService";
import {
  fetchPackageDetail,
  type PackageAddOn,
  type PackageDetail,
} from "../../services/packagesService";

const PRIMARY = "#0644C7";

/** What the approval dialog says when the server refused the move but named no reason. */
const NO_FREE_SPACE_CONFLICT = "That space is not free at the new time.";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS_FULL = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
/**
 * "Friday, December 18, 2026" and "6:00 PM" — the Booking Summary card's date and
 * time, spelled out the way the web summary spells them.
 *
 * Built from the name tables above rather than toLocaleDateString: a YYYY-MM-DD is
 * a calendar date, and parsing it through a Date to format it is what puts a
 * booking on the wrong day for anyone west of UTC.
 */
const summaryDateLabel = (value: string): string => {
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return "";

  const weekday = WEEKDAYS_FULL[new Date(y, m - 1, d).getDay()];
  return `${weekday}, ${MONTH_NAMES[m - 1]} ${d}, ${y}`;
};

const summaryTimeLabel = (value: string): string => {
  const [hStr, mStr] = value.split(":");
  const hour = Number(hStr);
  if (!Number.isFinite(hour) || mStr == null) return "";

  const meridiem = hour >= 12 ? "PM" : "AM";
  return `${hour % 12 || 12}:${mStr.padStart(2, "0")} ${meridiem}`;
};

const STATUS_OPTIONS = [
  { label: "Pending", value: "pending" },
  { label: "Confirmed", value: "confirmed" },
  { label: "Checked In", value: "checked-in" },
  { label: "Completed", value: "completed" },
  { label: "Cancelled", value: "cancelled" },
];
const GENDER_OPTIONS = [
  // the web's empty "Select" option: picking it clears the gender
  { label: "None", value: "" },
  { label: "Male", value: "male" },
  { label: "Female", value: "female" },
  { label: "Other", value: "other" },
];

// Header status badge tints (mirrors BookingFullView / BookingDetailSheet).
const STATUS_BADGE: Record<string, string> = {
  confirmed: "bg-green-100 text-green-700",
  pending: "bg-amber-100 text-amber-700",
  cancelled: "bg-red-100 text-red-700",
  "checked-in": "bg-indigo-100 text-indigo-700",
  completed: "bg-blue-100 text-blue-700",
};

const pad2 = (n: number) => String(n).padStart(2, "0");
const capitalize = (s: string) =>
  s ? s.charAt(0).toUpperCase() + s.slice(1) : s;

function to12h(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const meridian = h >= 12 ? "PM" : "AM";
  const hour = h % 12 || 12;
  return `${hour}:${pad2(m)} ${meridian}`;
}

/** "2026-08-07" → "Aug 7, 2026" for the existing-bookings label. */
function longDate(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  if (!y || !m || !d) return key;
  return `${MONTH_SHORT[m - 1]} ${d}, ${y}`;
}

const inputClass =
  "border border-gray-200 dark:border-neutral-700 rounded-xl px-4 py-3 text-sm text-gray-900 dark:text-white bg-white dark:bg-neutral-900";

const FieldLabel = ({ children }: { children: React.ReactNode }) => (
  <Text className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-1.5">
    {children}
  </Text>
);

const SectionHeader = ({
  icon: Icon,
  title,
  iconColor = PRIMARY,
  badge,
}: {
  /** Omitted for the headings the web prints without one. */
  icon?: React.ComponentType<{ size?: number; color?: string }>;
  title: string;
  iconColor?: string;
  badge?: React.ReactNode;
}) => (
  <View className="flex-row items-center gap-2 mt-7 mb-3">
    {!!Icon && <Icon size={18} color={iconColor} />}
    <Text className="text-base font-bold text-gray-900 dark:text-white">
      {title}
    </Text>
    {badge}
  </View>
);

/** One add-on card: image, name, unit price, [-] qty [+] — mirrors the web card. */
const AddOnCard = ({
  addOn,
  quantity,
  unitPrice,
  packageId,
  onChange,
}: {
  addOn: PackageAddOn;
  quantity: number;
  unitPrice: number;
  /** The package being booked; decides whether this add-on is required. */
  packageId: number | null;
  onChange: (addOnId: number, change: number) => void;
}) => {
  const isSelected = quantity > 0;
  const maxQty = addOn.maxQuantity ?? DEFAULT_MAX_QUANTITY;
  const forced = isForceAddOn(addOn, packageId);
  const minQty = forced
    ? Math.max(1, getAddOnMinQuantity(addOn, packageId))
    : getAddOnMinQuantity(addOn, packageId);
  // A required add-on can be raised but never taken below its minimum.
  const canDecrease = forced ? quantity > minQty : isSelected;
  const image = mediaUrl(addOn.image);

  return (
    <View
      className={`rounded-xl overflow-hidden border ${
        isSelected
          ? "border-[#0644C7] bg-blue-50 dark:bg-blue-900/20"
          : "border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
      }`}
    >
      {!!image && (
        <Image
          source={{ uri: image }}
          className="w-full h-20"
          resizeMode="cover"
        />
      )}
      <View className="p-3">
        <Text
          className="text-sm font-medium text-gray-900 dark:text-white"
          numberOfLines={1}
        >
          {addOn.name}
        </Text>
        <View className="flex-row items-baseline gap-1 mb-2">
          <Text className="text-sm font-bold text-[#0644C7]">
            ${unitPrice.toFixed(2)}
          </Text>
          <Text className="text-[10px] text-gray-500 dark:text-gray-400">
            {addOn.pricingType === "per_person" ? "/person" : "/unit"}
          </Text>
        </View>
        {(forced || minQty > 1) && (
          <Text
            className={`text-[10px] mb-1 ${
              forced
                ? "text-amber-700 dark:text-amber-500"
                : "text-gray-400 dark:text-gray-500"
            }`}
          >
            {forced ? `Required · min ${minQty}` : `Min ${minQty}`}
          </Text>
        )}
        <View className="flex-row items-center gap-1">
          <Pressable
            onPress={() => onChange(addOn.id, -1)}
            disabled={!canDecrease}
            className={`w-9 h-9 rounded-lg items-center justify-center border ${
              canDecrease
                ? "border-gray-300 dark:border-neutral-600"
                : "border-gray-200 dark:border-neutral-800 opacity-40"
            }`}
          >
            <Minus size={16} color={canDecrease ? "#374151" : "#9ca3af"} />
          </Pressable>
          <View className="w-14 h-9 rounded-lg border border-gray-300 dark:border-neutral-600 items-center justify-center">
            <Text className="text-sm font-bold text-gray-900 dark:text-white">
              {quantity}
            </Text>
          </View>
          <Pressable
            onPress={() => onChange(addOn.id, 1)}
            disabled={quantity >= maxQty}
            className={`w-9 h-9 rounded-lg items-center justify-center ${
              quantity >= maxQty ? "bg-blue-200 opacity-50" : "bg-[#0644C7]"
            }`}
          >
            <Plus size={16} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>
    </View>
  );
};

type Option = { label: string; value: string | number };

type SelectConfig = {
  label: string;
  value: string | number | null;
  options: Option[];
  onSelect: (v: string | number) => void;
};

const SelectField = ({
  label,
  value,
  placeholder,
  options,
  onSelect,
  onOpen,
}: {
  label: string;
  value: string | number | null;
  placeholder: string;
  options: Option[];
  onSelect: (v: string | number) => void;
  onOpen: (config: SelectConfig) => void;
}) => {
  const current = options.find((o) => String(o.value) === String(value));
  return (
    <View>
      <FieldLabel>{label}</FieldLabel>
      <Pressable
        onPress={() => onOpen({ label, value, options, onSelect })}
        className="flex-row items-center justify-between border border-gray-200 dark:border-neutral-700 rounded-xl px-4 py-3 bg-white dark:bg-neutral-900 active:opacity-80"
      >
        <Text
          className={`text-sm flex-1 mr-2 ${
            current ? "text-gray-900 dark:text-white" : "text-gray-400"
          }`}
          numberOfLines={1}
        >
          {current?.label ?? placeholder}
        </Text>
        <ChevronDown size={18} color="#9ca3af" />
      </Pressable>
    </View>
  );
};

/** Dedicated full-screen "Edit Booking" screen (mirrors the web /bookings/edit/{id}
 *  and the Package / Attraction edit screens). Reached from the Booking Details
 *  screen's Edit button. */
const EditBookingScreen = () => {
  const insets = useSafeAreaInsets();
  // The update reminder floats above every screen until the app is
  // updated; without this it would sit on top of the buttons below.
  const updateNoticeInset = useAppUpdateNoticeInset();
  const params = useLocalSearchParams<{ id?: string }>();
  const bookingId = Number(params.id);

  const [detail, setDetail] = useState<BookingDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [packages, setPackages] = useState<PackageOption[]>([]);
  const [rooms, setRooms] = useState<RoomOption[]>([]);
  const [schedules, setSchedules] = useState<PackageAvailabilitySchedule[]>([]);
  const [availableSlots, setAvailableSlots] = useState<AvailableSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [activeSelect, setActiveSelect] = useState<SelectConfig | null>(null);

  // Existing bookings for the selected date (conflict awareness, web parity).
  const [existing, setExisting] = useState<ScheduleBooking[]>([]);
  const [loadingExisting, setLoadingExisting] = useState(false);

  // Form state.
  const [locationId, setLocationId] = useState<number | null>(null);
  const [packageId, setPackageId] = useState<number | null>(null);
  const [roomId, setRoomId] = useState<number | null>(null);
  // A custom booking's spaces in order (spec 006). `loadedRoomIds` is the set the fresh detail
  // proved complete; while it is null the spaces are not editable (Phase 1 read-only path).
  const [roomIds, setRoomIds] = useState<number[]>([]);
  const [loadedRoomIds, setLoadedRoomIds] = useState<number[] | null>(null);
  const [roomsStatus, setRoomsStatus] = useState<"loading" | "ready" | "error">("loading");
  const [spaceResetNotice, setSpaceResetNotice] = useState<string | null>(null);
  // Synchronous: one save at a time, whatever the button's state (F2).
  const saveLockRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  // "Reload booking" after an unconfirmed save re-reads the server's copy (staff's choice).
  const [reloadNonce, setReloadNonce] = useState(0);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [participants, setParticipants] = useState("");
  const [status, setStatus] = useState("pending");
  // Add-ons: quantity per catalog add-on id, seeded from the booking's pivots.
  const [selectedAddOns, setSelectedAddOns] = useState<{
    [id: number]: number;
  }>({});
  const [packageDetail, setPackageDetail] = useState<PackageDetail | null>(null);
  /** Set when the user picks a different package; see handlePackageChange. */
  const clampOnPackageLoadRef = useRef(false);
  const [gohName, setGohName] = useState("");
  const [gohAge, setGohAge] = useState("");
  const [gohGender, setGohGender] = useState<string | null>(null);
  const [customerNotes, setCustomerNotes] = useState("");
  // The web defaults the update email ON — an edit a guest would notice is
  // told to them unless staff deliberately silence it.
  const [sendEmail, setSendEmail] = useState(true);
  const [anchor, setAnchor] = useState<Date>(new Date());

  // Closures at the booking's location, which take dates off the calendar and
  // start times off the list.
  const [dayOffs, setDayOffs] = useState<DayOff[]>([]);

  // Only a company admin may move a booking outright. Everyone else asks, and
  // the booking stays where it is until the destination approves.
  const isCompanyAdmin = getCurrentUser()?.role === "company_admin";
  const [locations, setLocations] = useState<LocationOption[]>([]);
  const [requestToLocation, setRequestToLocation] = useState<number | null>(
    null,
  );
  const [requestReason, setRequestReason] = useState("");
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [requestSubmitted, setRequestSubmitted] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);

  // Every venue the admin can send this booking to — the same list the web
  // loads, off the light mobile endpoint rather than the heavy /api/locations.
  // It serves both jobs: the admin's location picker and, for everyone else,
  // the destination of a location-change request.
  useEffect(() => {
    const token = getToken();
    if (!token) return;
    const controller = new AbortController();
    fetchLocations(token, controller.signal)
      .then(setLocations)
      .catch(() => {});
    return () => controller.abort();
  }, []);

  // Load + seed the booking.
  useEffect(() => {
    if (!Number.isFinite(bookingId) || bookingId <= 0) {
      setLoadError("Missing booking id.");
      setLoadingDetail(false);
      return;
    }
    const token = getToken();
    if (!token) {
      setLoadError("Not signed in.");
      setLoadingDetail(false);
      return;
    }
    let active = true;
    (async () => {
      try {
        const d = await fetchBookingDetail(token, bookingId);
        if (!active) return;
        setDetail(d);
        setLocationId(d.locationId);
        setPackageId(d.packageId);
        setRoomId(d.roomId);
        // Spaces become editable only from this fresh detail, and only when it proves the full
        // set (custom booking + complete time slots) — never from a cache (spec 006 F4).
        const editable = d.isCustomPackage && d.spacesComplete && d.roomIds.length > 0;
        setLoadedRoomIds(editable ? d.roomIds : null);
        setRoomIds(editable ? d.roomIds : []);
        setSpaceResetNotice(null);
        setFullName(d.customerName ?? "");
        setEmail(d.customerEmail ?? "");
        setPhone(d.customerPhone ?? "");
        setDate(d.date ?? "");
        setTime(d.time ?? "");
        setParticipants(String(d.participants ?? ""));
        setStatus(d.status ?? "pending");
        const initialAddOns: { [id: number]: number } = {};
        d.addOns.forEach((a) => {
          if (a.addOnId && a.quantity > 0) initialAddOns[a.addOnId] = a.quantity;
        });
        setSelectedAddOns(initialAddOns);
        setGohName(d.guestOfHonorName ?? "");
        setGohAge(d.guestOfHonorAge != null ? String(d.guestOfHonorAge) : "");
        setGohGender(d.guestOfHonorGender ?? null);
        setCustomerNotes(d.customerNotes ?? "");
        setAnchor(d.date ? new Date(`${d.date}T00:00:00`) : new Date());
      } catch (err) {
        if (active)
          setLoadError(
            err instanceof Error ? err.message : "Failed to load booking.",
          );
      } finally {
        if (active) setLoadingDetail(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [bookingId, reloadNonce]);

  // Selectable packages/spaces for the CURRENT location (re-fetches when the
  // location is changed).
  useEffect(() => {
    if (loadingDetail) return;
    const token = getToken();
    if (!token) return;
    let alive = true;
    const locId = locationId ?? undefined;
    fetchPackages(token, locId)
      .then((p) => alive && setPackages(p))
      .catch(() => {});
    setRoomsStatus("loading");
    fetchRooms(token, locId)
      .then((r) => {
        if (!alive) return;
        setRooms(r);
        setRoomsStatus("ready");
      })
      .catch(() => alive && setRoomsStatus("error"));
    return () => {
      alive = false;
    };
  }, [loadingDetail, locationId]);

  // The selected package's booking-day rules restrict the calendar.
  useEffect(() => {
    if (packageId == null) {
      setSchedules([]);
      return;
    }
    const token = getToken();
    if (!token) return;
    let alive = true;
    fetchPackageAvailabilitySchedules(token, packageId)
      .then((s) => alive && setSchedules(s))
      .catch(() => alive && setSchedules([]));
    return () => {
      alive = false;
    };
  }, [packageId]);

  // The selected package's add-on catalog (the web's packageService.getPackage).
  useEffect(() => {
    if (packageId == null) {
      setPackageDetail(null);
      return;
    }
    const token = getToken();
    if (!token) return;
    const controller = new AbortController();
    fetchPackageDetail(token, packageId, controller.signal)
      .then((detail) => {
        setPackageDetail(detail);
        if (clampOnPackageLoadRef.current) {
          clampOnPackageLoadRef.current = false;
          setParticipants((prev) => String(clampParticipants(prev, detail)));
          // The new package's required add-ons come in at their minimum, as
          // they do on the web's handlePackageChange.
          setSelectedAddOns(seedForcedAddOns(detail));
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [packageId]);

  const originalDate = detail?.date ?? "";
  const originalTime = detail?.time ?? "";

  // Load the open slots for the currently-selected date — on initial load (so an
  // existing booking's date immediately shows its available times, with the
  // current time highlighted) and whenever the date or package changes. Same
  // service used everywhere; no duplicated availability logic.
  useEffect(() => {
    if (!date || packageId == null) {
      setAvailableSlots([]);
      setLoadingSlots(false);
      return;
    }
    let alive = true;
    setLoadingSlots(true);
    fetchAvailableTimeSlots(getToken() ?? undefined, packageId, date)
      .then((slots) => alive && setAvailableSlots(slots))
      .catch(() => alive && setAvailableSlots([]))
      .finally(() => alive && setLoadingSlots(false));
    return () => {
      alive = false;
    };
  }, [date, packageId]);

  // Load closures for the location.
  useEffect(() => {
    if (locationId == null) {
      setDayOffs([]);
      return;
    }
    const token = getToken();
    if (!token) return;
    let alive = true;
    fetchDayOffsByLocation(token, locationId)
      .then((data) => alive && setDayOffs(data))
      .catch(() => alive && setDayOffs([]));
    return () => {
      alive = false;
    };
  }, [locationId]);

  // Existing bookings at this location on the chosen date — reuses the web
  // admin's dedicated /bookings/location-date endpoint (location-scoped).
  useEffect(() => {
    if (!date || locationId == null) {
      setExisting([]);
      setLoadingExisting(false);
      return;
    }
    const token = getToken();
    if (!token) return;
    let alive = true;
    setLoadingExisting(true);
    fetchBookingsByLocationAndDate(token, locationId, date)
      .then((b) => alive && setExisting(b))
      .catch(() => alive && setExisting([]))
      .finally(() => alive && setLoadingExisting(false));
    return () => {
      alive = false;
    };
  }, [date, locationId]);

  // Every booking sharing this location and date EXCEPT the one being edited.
  // It is always in that list — it is what the date and location were read from
  // — so leaving it in would mean the panel could never report a clear day, and
  // would show the user their own booking as something to avoid.
  const otherBookingsOnDate = useMemo(
    () => existing.filter((b) => b.id !== bookingId),
    [existing, bookingId],
  );

  const packageOptions: Option[] = useMemo(() => {
    const opts = packages.map((p) => ({
      label:
        (p.price != null ? `${p.name} – $${p.price.toFixed(2)}` : p.name) +
        // A backend-only package is still the staff's to book (web EditBooking, 4d165ce).
        (p.availableOnline === false ? " · Hidden from booking site" : ""),
      value: p.id,
    }));
    if (
      detail?.packageId != null &&
      !opts.some((o) => o.value === detail.packageId)
    ) {
      opts.unshift({ label: detail.packageName, value: detail.packageId });
    }
    return opts;
  }, [packages, detail]);

  // A booking holding several spaces (made on Web Admin) keeps them all: its spaces and location
  // are read-only here, and every save sends its own primary space (Phase 1, spec 003 FR-018/019).
  const multiSpace = detail != null && isMultiSpace(detail);
  // Spec 006: a custom booking with a complete, freshly loaded space set edits its spaces as chips.
  const spaceEditable = detail != null && loadedRoomIds !== null;
  const locationMoved = detail != null && locationId !== detail.locationId;
  // spaces the booking holds at its own location (the Backend keeps these even if switched off)
  const heldRoomIds = spaceEditable && !locationMoved ? (loadedRoomIds ?? []) : [];
  const spaceFlags = flagSelection(
    roomIds,
    roomsStatus === "ready" ? { status: "ready", rooms } : { status: roomsStatus },
    heldRoomIds,
  );
  const spaceNames: Record<number, string> = {};
  detail?.roomIds.forEach((id, i) => {
    const name = detail.roomNames[i];
    if (name) spaceNames[id] = name;
  });
  const toggleRoom = (id: number, switchedOff: boolean) => {
    setSpaceResetNotice(null);
    const { selection, refused } = toggleSpace(roomIds, id, {
      switchedOff,
      assigned: heldRoomIds,
      // a booking moved to another location keeps one space (multi-room moves: Q1)
      max: locationMoved ? 1 : MAX_SPACES,
    });
    if (refused === "max") {
      Alert.alert("Space Assignment", locationMoved ? MULTI_ROOM_LOCATION_MESSAGE : SPACE_MESSAGES.max);
    } else if (refused === "switchedOff") {
      Alert.alert("Space Assignment", SPACE_MESSAGES.switchedOff);
    }
    setRoomIds(selection);
  };

  const roomOptions: Option[] = useMemo(() => {
    const opts = rooms.map((r) => ({ label: r.name, value: r.id }));
    if (
      detail?.roomId != null &&
      !opts.some((o) => o.value === detail.roomId)
    ) {
      opts.unshift({
        // the primary's own name — roomName lists every space
        label: detail.roomNames[0] ?? detail.roomName ?? "Current space",
        value: detail.roomId,
      });
    }
    return opts;
  }, [rooms, detail]);

  const locationSelectOptions: Option[] = useMemo(() => {
    const opts = locations.map((l) => ({ label: l.name, value: l.id }));
    if (locationId != null && !opts.some((o) => o.value === locationId)) {
      opts.unshift({
        label: detail?.locationName || "Current location",
        value: locationId,
      });
    }
    return opts;
  }, [locations, locationId, detail]);

  // Changing the location resets the package, space, date, and time — exactly
  // like the web admin, since those are all location-scoped.
  const handleLocationChange = (v: string | number) => {
    if (detail && locationChangeBlocked(detail)) return;
    const next = Number(v);
    if (next === locationId) return;
    // moving a booking that holds several spaces stays unsupported (spec 006 Q1)
    if (spaceEditable && roomIds.length > 1) {
      Alert.alert("Location", MULTI_ROOM_LOCATION_MESSAGE);
      return;
    }
    setLocationId(next);
    setPackageId(null);
    setRoomId(null);
    if (spaceEditable) {
      // spaces belong to a location: a deliberate reset, and staff are told (F1)
      if (roomIds.length > 0) setSpaceResetNotice(SPACE_MESSAGES.reset);
      setRoomIds([]);
    }
    setDate("");
    setTime("");
  };

  // Only the package's booking-day rules close a date off. A package's advance
  // booking notice is a rule for CUSTOMERS booking online — staff at the desk
  // are not held to it, so it never removes a date or a time here.
  const { fullDayKeys, closuresByDate } = useMemo(() => {
    return packageClosures(dayOffs, packageId, toKey(venueToday()));
  }, [dayOffs, packageId]);

  const cells = useMemo(() => {
    const y = anchor.getFullYear();
    const m = anchor.getMonth();
    const firstWeekday = new Date(y, m, 1).getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const out: { key: string | null; day: number; bookable: boolean }[] = [];
    for (let i = 0; i < firstWeekday; i++)
      out.push({ key: null, day: 0, bookable: false });
      
    const todayKey = toKey(venueToday());
    const windowEndKey = bookingWindowEndKey(todayKey, packageDetail?.bookingWindowDays ?? null);

    for (let d = 1; d <= daysInMonth; d++) {
      const dateKey = `${y}-${pad2(m + 1)}-${pad2(d)}`;
      const runsOnDate = isDateBookable(schedules, new Date(y, m, d));
      const bookable = isDateSelectable({
        dateKey,
        todayKey,
        windowEndKey,
        runsOnDate,
        fullDayKeys,
        currentDateKey: originalDate || null,
      });
      out.push({ key: dateKey, day: d, bookable });
    }
    while (out.length % 7 !== 0)
      out.push({ key: null, day: 0, bookable: false });
    return out;
  }, [anchor, schedules, fullDayKeys, packageDetail?.bookingWindowDays, originalDate]);

  const stepMonth = (dir: number) => {
    const next = new Date(anchor);
    next.setMonth(anchor.getMonth() + dir);
    setAnchor(next);
  };

  // Changing package clears the add-on selection, like the web's handlePackageChange.
  const handlePackageChange = (value: string | number) => {
    setPackageId(Number(value));
    setSelectedAddOns({});
    // The new package's limits only arrive with its detail fetch, so defer the
    // player-count adjustment until then. Not armed on the initial load, which
    // would otherwise rewrite the count already saved on the booking.
    clampOnPackageLoadRef.current = true;
  };

  // Deal-day marks only — the price itself comes from the reprice quote.
  const { dealDates } = useSpecialDeals("package", packageId ?? null, locationId ?? null);

  const handleSelectDate = (key: string) => {
    setDate(key);
    setTime(key === originalDate ? (originalTime ?? "") : "");
  };

  const displayedSlots = useMemo(() => {
    if (!date) return [];
    const closures = closuresByDate[date] ?? [];
    const filtered = availableSlots.filter(
      (s) => !isSlotClosed(closures, s.startTime, s.endTime)
    );
    const current = detail ? {
      time: originalTime,
      durationMinutes: bookingDurationMinutes(detail.duration, detail.durationUnit),
      roomId: detail.roomId,
      date: originalDate,
    } : null;
    return withCurrentTimeSlot(filtered, time, current, {
      selectedDate: date,
      closures,
    });
  }, [availableSlots, closuresByDate, date, time, originalTime, originalDate, detail]);

  // Package catalog plus any add-on the booking already carries that the package
  // no longer offers (kept selectable, flat-priced) — the web's availableAddOns.
  const availableAddOns = useMemo<PackageAddOn[]>(() => {
    const list: PackageAddOn[] = [...(packageDetail?.addOns ?? [])];
    const ids = new Set(list.map((a) => a.id));
    (detail?.addOns ?? []).forEach((a) => {
      if (!ids.has(a.addOnId)) {
        list.push({
          id: a.addOnId,
          name: a.name,
          price: a.price ?? a.priceAtBooking ?? 0,
          image: null,
          pricingType: "flat",
          minQuantity: null,
          maxQuantity: null,
          // A legacy line the package dropped: no rules left to enforce, and
          // never forced, so it stays freely removable.
          isForced: false,
          priceEachPackages: null,
        });
        ids.add(a.addOnId);
      }
    });
    return list;
  }, [packageDetail, detail]);

  // Prices frozen at booking time win over the current catalog price.
  const frozenAddOnPrices = useMemo(() => {
    const map: { [id: number]: number } = {};
    (detail?.addOns ?? []).forEach((a) => {
      if (a.addOnId != null) map[a.addOnId] = a.priceAtBooking;
    });
    return map;
  }, [detail]);

  const getAddOnUnitPrice = useCallback(
    (addonId: number, addOn: PackageAddOn | undefined) => {
      if (Object.prototype.hasOwnProperty.call(frozenAddOnPrices, addonId)) {
        return frozenAddOnPrices[addonId];
      }
      return Number(addOn?.price) || 0;
    },
    [frozenAddOnPrices],
  );

  const handleAddOnChange = useCallback(
    (addOnId: number, change: number) => {
      const addOn = availableAddOns.find((a) => a.id === addOnId);

      setSelectedAddOns((prev) => {
        const currentValue = prev[addOnId] || 0;
        const newValue = clampAddOnQuantity(
          addOn,
          packageId,
          currentValue,
          currentValue + change,
        );
        if (newValue <= 0) {
          const { [addOnId]: _removed, ...rest } = prev;
          return rest;
        }
        return { ...prev, [addOnId]: newValue };
      });
    },
    [availableAddOns, packageId],
  );

  const buildAdditionalAddons = useCallback(
    () =>
      Object.entries(selectedAddOns)
        .filter(([, quantity]) => quantity > 0)
        .map(([id, quantity]) => {
          const addonId = parseInt(id);
          const addOn = availableAddOns.find((a) => a.id === addonId);
          if (isNaN(addonId) || !addOn) return null;
          return {
            addon_id: addonId,
            quantity,
            price_at_booking: getAddOnUnitPrice(addonId, addOn),
          };
        })
        .filter(
          (
            item,
          ): item is {
            addon_id: number;
            quantity: number;
            price_at_booking: number;
          } => item !== null,
        ),
    [selectedAddOns, availableAddOns, getAddOnUnitPrice],
  );

  /**
   * What the user is proposing, in the server's terms. Note what is NOT here:
   * a total. The client no longer prices anything — it describes the edit and
   * the server answers with what it costs.
   */
  const repriceIntent = useMemo(
    () => ({
      participants: clampParticipants(participants, packageDetail),
      packageId: packageId ?? undefined,
      date: date || undefined,
      // The special follows the visit's time as well as its day (web ae48a92).
      time: hhmm(time) || undefined,
      locationId: locationId ?? undefined,
      additionalAddons: buildAdditionalAddons().map(
        ({ addon_id, quantity }) => ({ addon_id, quantity }),
      ),
      // Swapping the package drops the attractions that belonged to the old
      // one, so the quote must be asked for a booking with none rather than
      // for one still carrying the previous package's extras.
      ...(packageId !== detail?.packageId
        ? { additionalAttractions: [] }
        : {}),
    }),
    [participants, packageDetail, packageId, date, time, locationId, buildAdditionalAddons, detail?.packageId],
  );

  /**
   * One string that changes exactly when a priced field does. The intent object
   * is rebuilt every render, so this — not the object — is what drives the
   * re-quote; without it every keystroke in the guest's name would fire one.
   */
  const repriceKey = useMemo(
    () =>
      [
        repriceIntent.participants,
        repriceIntent.packageId ?? "",
        repriceIntent.date ?? "",
        repriceIntent.time ?? "",
        repriceIntent.locationId ?? "",
        repriceIntent.additionalAddons
          .map((a) => `${a.addon_id}:${a.quantity}`)
          .sort()
          .join(","),
      ].join("|"),
    [repriceIntent],
  );

  const priceQuote = useBookingQuote({
    bookingId: detail?.id ?? null,
    intent: repriceIntent,
    intentKey: repriceKey,
    // Nothing to price without a package — the endpoint 422s on such a booking.
    enabled: !!detail?.id && !!packageId,
  });

  const addOnsChanged = useMemo(() => {
    const originalMap: { [id: number]: number } = {};
    (detail?.addOns ?? []).forEach((a) => {
      if (a.addOnId && a.quantity > 0) originalMap[a.addOnId] = a.quantity;
    });
    const norm = (m: { [id: number]: number }) =>
      Object.entries(m)
        .filter(([, q]) => q > 0)
        .map(([id, q]) => `${id}:${q}`)
        .sort()
        .join(",");
    return norm(originalMap) !== norm(selectedAddOns);
  }, [detail, selectedAddOns]);

  /* ---- Booking Summary card ------------------------------------------------
   *
   * The priced lines the web Edit Booking summary itemises. These say what each
   * line is *made of*; they never decide what the booking costs. The money —
   * subtotal, fees, discount, total — comes off the server's quote, which is why
   * the package line here is the package alone and the extra participants are a
   * line of their own, exactly as the web splits them.
   */
  const summaryParticipants = Math.max(0, Number(participants) || 0);

  const packageLine = useMemo(
    () => packageSummaryLine(packageDetail, summaryParticipants),
    [packageDetail, summaryParticipants],
  );

  // A package swap drops the booking's attractions, so they are listed only
  // while the original package is still selected — the web's same condition.
  const attractionLines = useMemo<SummaryLine[]>(() => {
    if (!detail || packageId !== detail.packageId) return [];

    return detail.attractions.map(attractionSummaryLine);
  }, [detail, packageId]);

  const addOnLines = useMemo<SummaryLine[]>(
    () =>
      Object.entries(selectedAddOns)
        .filter(([, quantity]) => quantity > 0)
        .map(([id, quantity]) => {
          const addOnId = Number(id);
          const addOn = availableAddOns.find((a) => a.id === addOnId);
          if (!addOn) return null;

          // The frozen price wins over the catalog's, the way the form prices it.
          return addOnSummaryLine(
            addOn,
            quantity,
            getAddOnUnitPrice(addOnId, addOn),
            summaryParticipants,
          );
        })
        .filter((line): line is SummaryLine => line !== null),
    [selectedAddOns, availableAddOns, getAddOnUnitPrice, summaryParticipants],
  );

  const extraParticipantsLine = useMemo(
    () => extraParticipantsSummaryLine(packageDetail, summaryParticipants),
    [packageDetail, summaryParticipants],
  );

  // The refused save, kept so an approved retry sends it — but only while the form still says
  // exactly that, for the same booking and session (spec 006 F3 / R4).
  const [overlapGate, setOverlapGate] = useState<{
    conflicts: string[];
    input: BookingUpdateInput;
    fingerprint: string;
    bookingId: number;
    owner: string;
  } | null>(null);

  /** What a save would change, as a short hash: its fields plus the spaces chosen, in order. */
  const saveFingerprint = (formInput: BookingUpdateInput): string => {
    const { overlapOverrideToken: _token, changeReason: _reason, ...fields } = formInput;
    return fingerprintHash(JSON.stringify([fields, spaceEditable ? roomIds : null]));
  };

  /**
   * The save's space and location fields. A custom booking with complete spaces sends its chosen
   * set (spec 006 F4); everything else keeps Phase 1's rule — a multi-room booking always goes out
   * with its own primary and location.
   */
  const withSpaceFields = (formInput: BookingUpdateInput): BookingUpdateInput => {
    if (!detail) return formInput;
    if (!spaceEditable || loadedRoomIds === null) return lockedEditFields(detail, formInput);
    const fields = editSpaceFields(locationMoved ? [] : loadedRoomIds, roomIds);
    const multiple = loadedRoomIds.length > 1 || roomIds.length > 1;
    return {
      ...formInput,
      roomId: fields.roomId,
      ...(fields.roomIds ? { roomIds: fields.roomIds } : {}),
      // a booking holding several spaces never moves location here (Q1)
      ...(multiple ? { locationId: detail.locationId } : {}),
    };
  };

  const submitUpdate = async (formInput: BookingUpdateInput) => {
    if (!detail || saveLockRef.current) return;
    const token = getToken();
    if (!token) {
      Alert.alert("Not authenticated", "Please sign in again.");
      return;
    }
    let input: BookingUpdateInput;
    try {
      input = withSpaceFields(formInput);
      // the same check the service makes, made here so an invalid space set is refused before
      // anything is sent — never reported as an unconfirmed save (spec 006 V3)
      bookingUpdateBody(input);
    } catch {
      // never an empty space set: the server would delete every slot
      Alert.alert("Space Assignment", SPACE_MESSAGES.required);
      return;
    }
    const bookingId = detail.id;
    const attemptKey = updateAttemptKey(bookingId);
    const fingerprint = saveFingerprint(formInput);

    saveLockRef.current = true;
    try {
      // An earlier save of this booking that couldn't be confirmed must be acknowledged first.
      const unresolved = unresolvedAttemptsFor(token, attemptKey);
      if (unresolved.length > 0 && !(await confirmUnresolvedAttempt(UNRESOLVED_UPDATE_PROMPT))) return;

      setSaving(true);
      const run = await runBookingAttempt({
        owner: token,
        key: attemptKey,
        fingerprint,
        checkoutKey: null,
        acknowledged: unresolved.length > 0,
        summary: detail.referenceNumber ?? `#${bookingId}`,
        perform: async (): Promise<{
          outcome: UpdateOutcome;
          followUp?: Awaited<ReturnType<typeof updateBooking>>;
          body?: unknown;
          error?: unknown;
        }> => {
          const seen: { reply: { status: number | null; body: unknown } | null } = { reply: null };
          try {
            const followUp = await updateBooking(token, bookingId, input, (r) => {
              seen.reply = r;
            });
            const outcome: UpdateOutcome = seen.reply
              ? classifyUpdateReply(seen.reply, bookingId)
              : { kind: "unknown" };
            return { outcome, followUp, body: seen.reply?.body };
          } catch (error) {
            const failure =
              error instanceof ApiError
                ? { status: error.status, body: error.status === 0 ? undefined : error.body }
                : null;
            return { outcome: classifyUpdateFailure(failure), error };
          }
        },
        resolutionOf: ({ outcome }) =>
          outcome.kind === "updated" ? "confirmed" : outcome.kind === "unknown" ? "unknown" : "other",
        isOwnerCurrent: () => getToken() === token,
      });

      if (run.kind === "stale") return; // signed out or switched account meanwhile
      if (run.kind === "blocked") {
        Alert.alert("Save in progress", "This booking is already being saved. Wait for it to finish.");
        return;
      }
      if (run.kind === "needsAcknowledgement") {
        Alert.alert(UNRESOLVED_UPDATE_PROMPT.title, UNRESOLVED_UPDATE_PROMPT.message);
        return;
      }

      const { outcome, followUp, error, body } = run.result;
      if (outcome.kind === "updated") {
        markBookingsStale();
        // A replacement space set is confirmed only by the reply's own space set (spec 006 V1):
        // the booking saved, but staff check its spaces before anything else.
        if (input.roomIds) {
          const check = verifyAssignedSpaces((body as { data?: unknown } | null)?.data, input.roomIds);
          if (check.kind !== "confirmed") {
            const notice = updatedSpacesUnconfirmedNotice(
              check.kind === "contradicted" ? check.heldNames : null,
            );
            Alert.alert(notice.title, notice.message, [
              { text: "Done", style: "cancel", onPress: () => router.back() },
              { text: "Reload booking", onPress: () => setReloadNonce((n) => n + 1) },
            ]);
            return;
          }
        }
        const followUpNotice =
          status === "completed" && followUp ? describeFollowUp(followUp) : null;
        if (followUpNotice) {
          Alert.alert(`Booking updated successfully! ${followUpNotice}`);
        }
        router.back();
        return;
      }
      if (outcome.kind === "unknown") {
        // It may have been saved. Keep every change on screen; reloading is staff's choice.
        markBookingsStale();
        Alert.alert(UNKNOWN_UPDATE_NOTICE.title, UNKNOWN_UPDATE_NOTICE.message, [
          { text: "Keep editing", style: "cancel" },
          { text: "Reload booking", onPress: () => setReloadNonce((n) => n + 1) },
        ]);
        return;
      }
      // the move runs into something the page could not see — ask for the manager's PIN rather
      // than leave staff with an error they cannot act on
      const conflicts =
        outcome.kind === "approvable" && error instanceof ApiError
          ? overlapGateConflicts(error.status, error.body)
          : null;
      if (conflicts) {
        setOverlapGate({
          // never an empty list: the dialog would offer a Continue that saves nothing
          conflicts: conflicts.length > 0 ? conflicts : [NO_FREE_SPACE_CONFLICT],
          input: {
            ...formInput,
            // one approval, one save — the server spends the token, so never resend it
            overlapOverrideToken: undefined,
            changeReason:
              formInput.changeReason ??
              (error instanceof ApiError ? error.changeReason : undefined),
          },
          fingerprint,
          bookingId,
          owner: token,
        });
        return;
      }
      Alert.alert(
        "Save failed",
        error instanceof Error ? error.message : "Could not update the booking.",
      );
    } finally {
      saveLockRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  };

  const handleSave = async () => {
    if (!detail || saving) return;
    // The price on screen is stale or unknown — saving now would write a total
    // nobody computed. The button is already disabled; this is the backstop.
    if (priceQuote.blocked) {
      Alert.alert(
        "Pricing not ready",
        priceQuote.error ??
          "Still working out the new price. Try again in a moment.",
      );
      return;
    }
    // A custom booking's spaces: never an empty set, never one an authoritative list says is
    // gone or switched off (spec 006 F1).
    if (spaceEditable) {
      const spaceProblem = selectionBlocker(roomIds, spaceFlags);
      if (spaceProblem) {
        Alert.alert("Space Assignment", spaceProblem);
        return;
      }
    }
    // Clamp once more at save: the field may never have blurred, and this is
    // the value that gets priced and persisted.
    const participantCount = clampParticipants(participants, packageDetail);
    if (String(participantCount) !== participants) {
      setParticipants(String(participantCount));
    }
    const input = buildSaveInput(participantCount);
    if (input) await submitUpdate(input);
  };

  /** The save this form would send now (also what a manager's approval is checked against). */
  const buildSaveInput = (participantCount: number): BookingUpdateInput | null => {
    if (!detail) return null;
    const isPackageChanged = packageId !== detail.packageId;

    return {
      locationId,
      packageId,
      roomId,
      customerName: fullName.trim(),
      customerEmail: email.trim(),
      customerPhone: phone.trim(),
      date,
      time,
      participants: participantCount,
      ...changedStatusField(status, detail.status),
      ...guestOfHonorPayload(!!packageDetail?.hasGuestOfHonor, {
        name: gohName,
        age: gohAge,
        gender: gohGender,
      }),
      customerNotes: customerNotes.trim() || null,
      // internalNotes is deliberately absent: notes are an append-only log, saved
      // as you write them through the log below, never as part of this save.
      sendEmail: bookingUpdateEmailWanted(sendEmail, status, detail.status),
      ...(addOnsChanged && { additionalAddons: buildAdditionalAddons() }),
      // A new package does not inherit the old one's attractions.
      ...(isPackageChanged && { additionalAttractions: [] }),
      // The money comes from the server's quote or not at all. `amount_paid`
      // is deliberately absent: it is what the guest has handed over, which
      // an edit to the booking's contents never changes, and sending the
      // page-load snapshot back would overwrite anything collected since.
      ...(priceQuote.quote && {
        totalAmount: priceQuote.quote.totalAmount,
        discountAmount: priceQuote.quote.discountAmount,
        appliedFees:
          priceQuote.quote.persistFees.length > 0
            ? priceQuote.quote.persistFees
            : null,
      }),
      // When the move changed the special, the quote's discount list carries
      // the new one; saving it keeps the specials in step with the total
      // (web EditBooking). Absent when the special didn't change.
      ...(priceQuote.quote?.appliedDiscounts && {
        appliedDiscounts: priceQuote.quote.appliedDiscounts,
      }),
    };
  };

  return (
    <View className="flex-1 bg-gray-50 dark:bg-black">
      {/* Header */}
      <View
        className="bg-white dark:bg-neutral-900 px-5 pb-4 border-b border-gray-100 dark:border-neutral-800"
        style={{ paddingTop: insets.top + 12 }}
      >
        <View className="flex-row items-center gap-3">
          <Pressable
            onPress={() => router.back()}
            className="w-9 h-9 rounded-full bg-gray-100 dark:bg-neutral-800 items-center justify-center active:opacity-80"
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <ChevronLeft size={20} color="#111827" />
          </Pressable>
          <View className="flex-1">
            <Text className="text-xl font-bold text-gray-900 dark:text-white">
              Edit Booking
            </Text>
            {!!detail?.referenceNumber && (
              <Text className="text-xs text-gray-400 dark:text-gray-500">
                Reference: {detail.referenceNumber}
              </Text>
            )}
          </View>
          {!!detail && (
            <View
              className={`px-3 py-1 rounded-full ${
                (STATUS_BADGE[status] ?? STATUS_BADGE.pending).split(" ")[0]
              }`}
            >
              <Text
                className={`text-xs font-semibold ${
                  (STATUS_BADGE[status] ?? STATUS_BADGE.pending).split(" ")[1]
                }`}
              >
                {capitalize(status)}
              </Text>
            </View>
          )}
        </View>
      </View>

      {loadingDetail ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={PRIMARY} />
        </View>
      ) : loadError ? (
        <View className="flex-1 items-center justify-center px-8">
          <Text className="text-sm text-gray-600 dark:text-gray-300 text-center">
            {loadError}
          </Text>
          <Pressable
            onPress={() => router.back()}
            className="mt-4 px-5 py-2.5 rounded-xl bg-[#0644C7]"
          >
            <Text className="text-sm font-semibold text-white">Go back</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <ScrollView
            className="flex-1 px-5"
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 24 }}
          >
            {/* Location */}
            {multiSpace ? (
              <>
                <SectionHeader icon={MapPin} title="Location" />
                <Text className="text-sm text-gray-900 dark:text-white">
                  {detail?.locationName || "Current location"}
                </Text>
                <View className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-900/30 rounded-xl p-3 mt-2">
                  <Text className="text-sm text-amber-800 dark:text-amber-300">
                    {MULTI_ROOM_LOCATION_MESSAGE}
                  </Text>
                </View>
              </>
            ) : isCompanyAdmin ? (
              <>
                <SectionHeader icon={MapPin} title="Location" />
                <SelectField
                  label="Location"
                  value={locationId}
                  placeholder="Select a location"
                  options={locationSelectOptions}
                  onSelect={handleLocationChange}
                  onOpen={setActiveSelect}
                />
                <Text className="text-[11px] text-gray-400 dark:text-gray-500 mt-1.5">
                  Changing the location resets the package, space, date, and time.
                </Text>
              </>
            ) : detail && (
              <>
                <SectionHeader icon={MapPin} title="Request Location Change" />
                {requestSubmitted ? (
                  <View className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-900/30 rounded-xl p-4">
                    <Text className="text-sm text-green-700 dark:text-green-300">
                      Your location change request has been submitted. The booking stays at its current location until a manager at the destination or an admin approves it.
                    </Text>
                  </View>
                ) : (
                  <View className="gap-3">
                    <Text className="text-sm text-gray-500 dark:text-gray-400 mb-1">
                      Request moving this booking to another location. It stays here until the destination location or an admin approves it.
                    </Text>
                    <SelectField
                      label="Destination"
                      value={requestToLocation}
                      placeholder="Select destination location"
                      options={locations
                        .filter((l) => l.id !== detail.locationId)
                        .map((l) => ({ label: l.name, value: l.id }))}
                      onSelect={(v) => { setRequestToLocation(Number(v)); setRequestError(null); }}
                      onOpen={setActiveSelect}
                    />
                    <TextInput
                      value={requestReason}
                      onChangeText={setRequestReason}
                      placeholder="Reason for the change (optional)"
                      placeholderTextColor="#9ca3af"
                      multiline
                      textAlignVertical="top"
                      className={`${inputClass} min-h-[80px]`}
                    />
                    {!!requestError && (
                      <Text className="text-sm text-red-600 dark:text-red-400">{requestError}</Text>
                    )}
                    <Pressable
                      onPress={async () => {
                        // never sent for a multi-room booking, whatever is on screen
                        if (!requestToLocation || locationChangeBlocked(detail)) return;
                        setSubmittingRequest(true);
                        setRequestError(null);
                        try {
                          await createLocationChangeRequest(getToken()!, detail.id, {
                            toLocationId: requestToLocation,
                            reason: requestReason.trim() || undefined,
                          });
                          setRequestSubmitted(true);
                        } catch (err: any) {
                          setRequestError(err?.message || "Failed to submit request.");
                        } finally {
                          setSubmittingRequest(false);
                        }
                      }}
                      disabled={submittingRequest || !requestToLocation}
                      className={`py-3 rounded-xl items-center justify-center ${
                        submittingRequest || !requestToLocation ? 'bg-gray-200 dark:bg-neutral-800' : 'bg-[#0644C7]'
                      }`}
                    >
                      {submittingRequest ? (
                        <ActivityIndicator color="#fff" size="small" />
                      ) : (
                        <Text className={`text-sm font-semibold ${submittingRequest || !requestToLocation ? 'text-gray-400 dark:text-gray-500' : 'text-white'}`}>
                          Submit Request
                        </Text>
                      )}
                    </Pressable>
                  </View>
                )}
              </>
            )}

            {/* Existing bookings at this location on the chosen date — the
                web Edit Booking's conflict-awareness panel.

                The booking being edited is filtered out: it is always at its
                own location on its own date, so counting it would mean the
                panel could never say the day is clear. Every other booking is
                listed, not a first few — the panel exists so nobody schedules
                on top of one, and a hidden row is the one that bites. */}
            {locationId != null && !!date && (
              <View className="mt-3 rounded-2xl border border-gray-200 dark:border-neutral-800 bg-gray-50 dark:bg-neutral-900 p-3">
                <View className="flex-row items-start gap-2 mb-2">
                  <View className="pt-0.5">
                    <AlertCircle size={16} color="#d97706" />
                  </View>
                  <Text className="flex-1 text-sm font-semibold text-gray-800 dark:text-gray-100">
                    Existing bookings at{" "}
                    {locations.find((l) => l.id === locationId)?.name ??
                      "this location"}{" "}
                    on {longDate(date)}
                  </Text>
                </View>

                {loadingExisting ? (
                  <View className="flex-row items-center gap-2">
                    <ActivityIndicator size="small" color={PRIMARY} />
                    <Text className="text-sm text-gray-500 dark:text-gray-400">
                      Checking existing bookings…
                    </Text>
                  </View>
                ) : otherBookingsOnDate.length === 0 ? (
                  <Text className="text-sm text-green-700 dark:text-green-400">
                    No other bookings at this location on this date.
                  </Text>
                ) : (
                  <View className="gap-1.5">
                    {otherBookingsOnDate.map((b) => (
                      <View
                        key={b.id}
                        className="flex-row flex-wrap items-center gap-x-2"
                      >
                        <Text className="text-sm font-medium text-gray-800 dark:text-gray-100">
                          {b.time ? to12h(b.time) : "—"}
                        </Text>
                        <Text className="text-sm text-gray-300 dark:text-neutral-600">
                          •
                        </Text>
                        <Text className="text-sm text-gray-700 dark:text-gray-300">
                          {b.roomName ??
                            (b.roomId ? `Space #${b.roomId}` : "No space")}
                        </Text>
                        <Text className="text-sm text-gray-300 dark:text-neutral-600">
                          •
                        </Text>
                        <Text className="flex-1 text-sm text-gray-500 dark:text-gray-400">
                          {b.customerName?.trim() || b.referenceNumber || "—"}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}

            {/* Package / Party */}
            <SectionHeader icon={PackageIcon} title="Package / Party" />
            <SelectField
              label="Package"
              value={packageId}
              placeholder="Select a package"
              options={packageOptions}
              onSelect={handlePackageChange}
              onOpen={setActiveSelect}
            />

            {/* Space Assignment */}
            <SectionHeader icon={CalendarIcon} title="Space Assignment" />
            {spaceEditable ? (
              // A custom booking with its complete space set: chips, in order (spec 006).
              <View>
                <Text className="mb-2 text-[11px] text-gray-500 dark:text-gray-400">
                  Pick one or more spaces. Each one is held for the same start time and length.
                </Text>
                {!!spaceResetNotice && (
                  <Text className="mb-2 text-[11px] text-amber-700 dark:text-amber-400">
                    {spaceResetNotice}
                  </Text>
                )}
                {roomsStatus === "error" && (
                  <Text className="mb-2 text-[11px] text-amber-700 dark:text-amber-400">
                    {"This location's spaces couldn't be loaded. The booking's own spaces are shown."}
                  </Text>
                )}
                <SpaceChips
                  rooms={rooms}
                  selected={roomIds}
                  assigned={heldRoomIds}
                  knownNames={spaceNames}
                  flags={spaceFlags}
                  onToggle={toggleRoom}
                  disabled={saving}
                />
              </View>
            ) : multiSpace ? (
              <View>
                <Text className="text-sm text-gray-900 dark:text-white">
                  {detail?.roomName}
                </Text>
                <Text className="text-[11px] text-gray-400 dark:text-gray-500 mt-1.5">
                  {MULTI_ROOM_SPACES_NOTICE}
                </Text>
              </View>
            ) : roomOptions.length === 0 ? (
              <Text className="text-sm text-gray-400 dark:text-gray-500">
                No spaces available for this location.
              </Text>
            ) : (
              <SelectField
                label="Assigned Table / Space"
                value={roomId}
                placeholder="Select a space"
                options={roomOptions}
                onSelect={(v) => setRoomId(Number(v))}
                onOpen={setActiveSelect}
              />
            )}

            {/* Customer Information */}
            <SectionHeader icon={User} title="Customer Information" />
            <FieldLabel>Full Name</FieldLabel>
            <TextInput
              value={fullName}
              onChangeText={setFullName}
              placeholder="Full name"
              placeholderTextColor="#9ca3af"
              className={inputClass}
            />
            {/* Email + Phone stacked full-width (matches the web admin). */}
            <View className="mt-3">
              <FieldLabel>Email</FieldLabel>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="Email"
                placeholderTextColor="#9ca3af"
                keyboardType="email-address"
                autoCapitalize="none"
                className={inputClass}
              />
              <EmailSuggestions value={email} onSelect={setEmail} />
            </View>
            <View className="mt-3">
              <FieldLabel>Phone</FieldLabel>
              <TextInput
                value={phone}
                onChangeText={setPhone}
                placeholder="Phone"
                placeholderTextColor="#9ca3af"
                keyboardType="phone-pad"
                className={inputClass}
              />
            </View>

            {/* Internal notes — under the customer, as on the web and every
                other screen. The log prints its own heading and staff-only
                line, so it takes no section header of its own. */}
            <View className="mt-7 bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-900/30 rounded-2xl p-3">
              {/* A note saves as you write it, not with the booking — so it
                  survives this screen being left without saving, and a save
                  that fails never takes a note down with it. */}
              <InternalNotesLog bookingId={bookingId} />
            </View>

            {/* Booking Details: date */}
            <SectionHeader icon={CalendarIcon} title="Booking Details" />
            <FieldLabel>Date</FieldLabel>
            <View className="bg-white dark:bg-neutral-900 rounded-2xl border border-gray-100 dark:border-neutral-800 p-3">
              <View className="flex-row items-center justify-between mb-2">
                <Pressable
                  onPress={() => stepMonth(-1)}
                  className="w-8 h-8 rounded-full items-center justify-center active:opacity-70"
                >
                  <ChevronLeft size={18} color="#6b7280" />
                </Pressable>
                <Text className="text-sm font-bold text-gray-900 dark:text-white">
                  {MONTH_NAMES[anchor.getMonth()]} {anchor.getFullYear()}
                </Text>
                <Pressable
                  onPress={() => stepMonth(1)}
                  className="w-8 h-8 rounded-full items-center justify-center active:opacity-70"
                >
                  <ChevronRight size={18} color="#6b7280" />
                </Pressable>
              </View>
              <View className="flex-row">
                {WEEKDAYS.map((d) => (
                  <View key={d} className="flex-1 items-center py-1">
                    <Text className="text-[10px] font-semibold text-gray-400 uppercase">
                      {d}
                    </Text>
                  </View>
                ))}
              </View>
              {Array.from({ length: cells.length / 7 }).map((_, row) => (
                <View key={row} className="flex-row">
                  {cells.slice(row * 7, row * 7 + 7).map((cell, col) => {
                    const selected = cell.key && cell.key === date;
                    const disabled = cell.key === null || !cell.bookable;
                    return (
                      <Pressable
                        key={cell.key ?? `pad-${row}-${col}`}
                        disabled={disabled}
                        onPress={() => cell.key && handleSelectDate(cell.key)}
                        className="flex-1 items-center py-1.5"
                      >
                        <View
                          className={`w-9 h-9 rounded-xl items-center justify-center ${
                            selected ? "bg-[#0644C7]" : ""
                          }`}
                        >
                          {cell.key !== null && (
                            <Text
                              className={`text-sm ${
                                selected
                                  ? "text-white font-bold"
                                  : cell.bookable
                                    ? "text-gray-700 dark:text-gray-200"
                                    : "text-gray-300 dark:text-neutral-700"
                              }`}
                            >
                              {cell.day}
                            </Text>
                          )}
                          {/* Deal day (web EditBooking dealDates "%"); inline colour so the classes never change. */}
                          {!!cell.key && cell.bookable && !!dealDates?.[cell.key] && (
                            <Text
                              style={{
                                position: "absolute",
                                top: 0,
                                right: 1,
                                fontSize: 9,
                                fontWeight: "700",
                                color: selected ? "#FFFFFF" : "#059669",
                              }}
                            >
                              %
                            </Text>
                          )}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
              {!!dealDates && (
                <View className="flex-row items-center justify-center gap-1.5 mt-1">
                  <Text style={{ fontSize: 10, fontWeight: "700", color: "#059669" }}>%</Text>
                  <Text className="text-[10px] text-gray-500 dark:text-gray-400">
                    Special price
                  </Text>
                </View>
              )}
            </View>

            {/* Booking Details: time */}
            <View className="mt-4">
              <FieldLabel>Time</FieldLabel>
            </View>
            {loadingSlots ? (
              <View className="flex-row items-center gap-2 py-4">
                <ActivityIndicator size="small" color="#0644C7" />
                <Text className="text-sm text-gray-500 dark:text-gray-400">
                  Loading available times…
                </Text>
              </View>
            ) : displayedSlots.length > 0 ? (
              <>
                <View className="flex-row flex-wrap -mx-1">
                  {displayedSlots.map((slot) => {
                    const active = slot.startTime === time;
                    return (
                      <View
                        key={`${slot.startTime}-${slot.roomId ?? ""}`}
                        className="w-1/3 px-1 mb-2"
                      >
                        <Pressable
                          onPress={() => {
                            setTime(slot.startTime);
                            // a multi-room booking keeps its spaces whichever time is picked
                            if (slot.roomId != null && !multiSpace) setRoomId(slot.roomId);
                          }}
                          className={`rounded-xl border px-2 py-2 ${
                            active
                              ? "border-[#0644C7] bg-[#0644C7]/10"
                              : "border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                          }`}
                        >
                          <Text
                            className={`text-xs font-semibold ${
                              active
                                ? "text-[#0644C7]"
                                : "text-gray-800 dark:text-gray-200"
                            }`}
                          >
                            {to12h(slot.startTime)}
                          </Text>
                          <Text className="text-[10px] text-gray-400">
                            {to12h(slot.endTime)}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
                {!!time && (
                  <Text className="text-xs text-gray-400 mt-1">
                    Selected: {to12h(time)}
                  </Text>
                )}
              </>
            ) : (
              <Text className="text-sm text-gray-400 py-4">
                No available times for the selected date.
              </Text>
            )}

            {/* Participants + Status */}
            <View className="flex-row gap-3 mt-4">
              <View className="flex-1">
                <FieldLabel>Participants</FieldLabel>
                <TextInput
                  value={participants}
                  // Whole numbers only: number-pad still admits a decimal point
                  // and separators on some keyboards, so strip as we go.
                  onChangeText={(t) => setParticipants(t.replace(/\D/g, ""))}
                  // Clamping on blur rather than per-keystroke lets a count be
                  // retyped from empty without the field fighting the typing.
                  onBlur={() =>
                    setParticipants((prev) =>
                      String(clampParticipants(prev, packageDetail)),
                    )
                  }
                  placeholder={String(clampParticipants("", packageDetail))}
                  placeholderTextColor="#9ca3af"
                  keyboardType="number-pad"
                  className={inputClass}
                />
                {!!packageDetail && (
                  <Text className="text-[10px] text-gray-500 mt-1">
                    {participantLimitsLabel(packageDetail)}
                  </Text>
                )}
              </View>
              <View className="flex-1">
                <SelectField
                  label="Status"
                  value={status}
                  placeholder="Select status"
                  options={STATUS_OPTIONS}
                  onSelect={(v) => setStatus(String(v))}
                  onOpen={setActiveSelect}
                />
              </View>
            </View>
            {completesVisit(status, detail?.status) && (
              <Text className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                {COMPLETING_BOOKING_HINT}
              </Text>
            )}

            {/* Add-ons */}
            {availableAddOns.length > 0 && (
              <>
                <SectionHeader icon={Gift} title="Add-ons" />
                <Text className="text-sm text-gray-500 dark:text-gray-400 -mt-1 mb-3">
                  Add or adjust extras for this booking. Changing add-ons updates
                  the total.
                </Text>
                <View className="flex-row flex-wrap -mx-1.5">
                  {availableAddOns.map((addOn) => (
                    <View key={addOn.id} className="w-1/2 px-1.5 mb-3">
                      <AddOnCard
                        addOn={addOn}
                        quantity={selectedAddOns[addOn.id] || 0}
                        unitPrice={getAddOnUnitPrice(addOn.id, addOn)}
                        packageId={packageId}
                        onChange={handleAddOnChange}
                      />
                    </View>
                  ))}
                </View>
              </>
            )}

            {/* Guest of Honor — only for a package that has one; the save leaves these
                fields alone otherwise, so editing them here would do nothing */}
            {packageDetail?.hasGuestOfHonor && (
              <>
                <SectionHeader icon={User} title="Guest of Honor" />
                <FieldLabel>Name</FieldLabel>
                <TextInput
                  value={gohName}
                  onChangeText={setGohName}
                  placeholder="Guest of honor name"
                  placeholderTextColor="#9ca3af"
                  className={inputClass}
                />
                <View className="flex-row gap-3 mt-3">
                  <View className="flex-1">
                    <FieldLabel>Age</FieldLabel>
                    <TextInput
                      value={gohAge}
                      onChangeText={setGohAge}
                      placeholder="Age"
                      placeholderTextColor="#9ca3af"
                      keyboardType="number-pad"
                      className={inputClass}
                    />
                  </View>
                  <View className="flex-1">
                    <SelectField
                      label="Gender"
                      value={gohGender}
                      placeholder="Select"
                      options={GENDER_OPTIONS}
                      onSelect={(v) => setGohGender(String(v) || null)}
                      onOpen={setActiveSelect}
                    />
                  </View>
                </View>
              </>
            )}

            {/* Customer Notes */}
            <SectionHeader icon={User} title="Customer Notes" />
            <TextInput
              value={customerNotes}
              onChangeText={setCustomerNotes}
              placeholder="Special requests or notes from the customer…"
              placeholderTextColor="#9ca3af"
              multiline
              textAlignVertical="top"
              className={`${inputClass} min-h-[80px]`}
            />

            {/* Email Notification */}
            <SectionHeader icon={Bell} title="Email Notification" />
            <View className="flex-row items-center justify-between bg-white dark:bg-neutral-900 border border-gray-100 dark:border-neutral-800 rounded-2xl px-4 py-3">
              <View className="flex-row items-center gap-2 flex-1 mr-2">
                <Bell size={16} color="#16a34a" />
                <Text className="text-sm text-gray-700 dark:text-gray-200">
                  {completesVisit(status, detail?.status)
                    ? COMPLETING_BOOKING_EMAIL_LABEL
                    : "Customer will receive update"}
                </Text>
              </View>
              <View className="flex-row rounded-full border border-gray-200 dark:border-neutral-700 overflow-hidden">
                <Pressable
                  onPress={() => setSendEmail(false)}
                  className={`px-3 py-1.5 ${!sendEmail ? "bg-gray-100 dark:bg-neutral-800" : ""}`}
                >
                  <Text
                    className={`text-xs font-semibold ${
                      !sendEmail
                        ? "text-gray-900 dark:text-white"
                        : "text-gray-400"
                    }`}
                  >
                    Don&apos;t Send
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setSendEmail(true)}
                  className={`px-3 py-1.5 ${sendEmail ? "bg-green-600" : ""}`}
                >
                  <Text
                    className={`text-xs font-semibold ${
                      sendEmail ? "text-white" : "text-gray-400"
                    }`}
                  >
                    Send Email
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* The web Edit Booking's right-hand "Booking Summary" card, as a
                panel under the form: what the booking now says, then what the
                edit costs.

                Every figure that is money comes off the reprice quote — the
                screen shows what the change costs, it does not work it out.
                While a quote is in flight the last good total stays put under
                an "updating" note rather than blanking, so the card doesn't
                flicker on every keystroke. The booking's own stored fees and
                total stand in until the first quote lands, so it is never
                blank. */}
            <BookingSummaryPanel
              packageName={packageDetail?.name ?? null}
              packagePrice={packageDetail?.price ?? null}
              spaceName={
                spaceEditable
                  ? roomIds
                      .map((id) => rooms.find((r) => r.id === id)?.name ?? spaceNames[id] ?? `Space #${id}`)
                      .join(", ") || null
                  : multiSpace
                    ? (detail?.roomName ?? null)
                    : (rooms.find((r) => r.id === roomId)?.name ?? null)
              }
              customerName={fullName}
              customerEmail={email}
              customerPhone={phone}
              dateLabel={date ? summaryDateLabel(date) : ""}
              timeLabel={time ? summaryTimeLabel(time) : ""}
              participants={summaryParticipants}
              status={status}
              customerNotes={customerNotes}
              packageLine={packageLine}
              attractionLines={attractionLines}
              addOnLines={addOnLines}
              extraParticipantsLine={extraParticipantsLine}
              storedFees={detail?.appliedFees ?? []}
              quote={priceQuote}
              storedTotal={detail?.totalAmount ?? 0}
              storedAmountPaid={detail?.amountPaid ?? 0}
              storedPaymentStatus={detail?.paymentStatus ?? null}
            />

            {/* Change history — the permanent change log, same panel the web
                Edit Booking shows under its form. */}
            <View className="border-t border-gray-200 dark:border-neutral-800 mt-6 pt-2">
              <BookingChangeHistory bookingId={bookingId} />
            </View>
          </ScrollView>

          {/* Footer */}
          <View
            className="flex-row gap-3 px-5 pt-3 bg-white dark:bg-neutral-900 border-t border-gray-100 dark:border-neutral-800"
            style={{ paddingBottom: insets.bottom + 12 + updateNoticeInset }}
          >
            <Pressable
              onPress={() => router.back()}
              disabled={saving}
              className="flex-1 py-3 rounded-xl border border-gray-300 dark:border-neutral-600 items-center active:opacity-80"
            >
              <Text className="text-sm font-semibold text-gray-700 dark:text-gray-200">
                Cancel
              </Text>
            </Pressable>
            {/* Disabled while the price is in flight or failed: the client no
                longer knows the total, so there is nothing safe to save. */}
            <Pressable
              onPress={handleSave}
              disabled={saving || priceQuote.blocked}
              className={`flex-1 py-3 rounded-xl bg-[#0644C7] items-center flex-row justify-center gap-2 active:opacity-80 ${
                priceQuote.blocked && !saving ? "opacity-50" : ""
              }`}
            >
              {saving || priceQuote.status === "loading" ? (
                <>
                  <ActivityIndicator color="#fff" size="small" />
                  <Text className="text-sm font-semibold text-white">
                    {saving ? "Saving…" : "Pricing…"}
                  </Text>
                </>
              ) : (
                <>
                  <Save size={16} color="#fff" />
                  <Text className="text-sm font-semibold text-white">
                    Save Changes
                  </Text>
                </>
              )}
            </Pressable>

          </View>
        </>
      )}

      {/* Option picker overlay — one in-page layer shared by every SelectField. */}
      {activeSelect && (
        <View style={StyleSheet.absoluteFill} className="justify-end">
          <Pressable
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: "rgba(20,20,20,0.5)" },
            ]}
            onPress={() => setActiveSelect(null)}
          />
          <View
            className="bg-white dark:bg-neutral-900 rounded-t-3xl max-h-[70%]"
            style={{ paddingBottom: insets.bottom + 8 }}
          >
            <View className="w-10 h-1 rounded-full bg-gray-300 self-center mt-3 mb-1" />
            <Text className="text-base font-bold text-gray-900 dark:text-white px-5 pt-3 pb-2">
              {activeSelect.label}
            </Text>
            <ScrollView keyboardShouldPersistTaps="handled">
              {activeSelect.options.length === 0 ? (
                <Text className="text-sm text-gray-400 px-5 py-4">
                  No options available.
                </Text>
              ) : (
                activeSelect.options.map((o) => {
                  const active = String(o.value) === String(activeSelect.value);
                  return (
                    <Pressable
                      key={String(o.value)}
                      onPress={() => {
                        activeSelect.onSelect(o.value);
                        setActiveSelect(null);
                      }}
                      className="px-5 py-3.5 flex-row items-center justify-between active:bg-gray-50 dark:active:bg-neutral-800"
                    >
                      <Text
                        className={`text-sm flex-1 mr-2 ${
                          active
                            ? "text-[#0644C7] font-semibold"
                            : "text-gray-700 dark:text-gray-200"
                        }`}
                      >
                        {o.label}
                      </Text>
                      {active && <Check size={18} color="#0644C7" />}
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      )}

      <OverlapOverrideModal
        visible={!!overlapGate}
        conflicts={overlapGate?.conflicts ?? []}
        onlineSlotsLost={[]}
        locationId={overlapGate?.input.locationId ?? detail?.locationId ?? null}
        onCancel={() => setOverlapGate(null)}
        onConfirm={() => setOverlapGate(null)}
        onApproved={(token) => {
          const gate = overlapGate;
          setOverlapGate(null);
          if (!gate) return;
          // The approval is for the save the conflict was found for: same booking, same session,
          // and the form still saying exactly that. Otherwise it is never sent (F3, R4).
          const current = buildSaveInput(clampParticipants(participants, packageDetail));
          if (
            getToken() !== gate.owner ||
            detail?.id !== gate.bookingId ||
            !current ||
            saveFingerprint(current) !== gate.fingerprint
          ) {
            Alert.alert(STALE_APPROVAL_NOTICE.title, STALE_APPROVAL_NOTICE.message);
            return;
          }
          // send the same save again, reason and all, with the approval
          void submitUpdate({ ...gate.input, overlapOverrideToken: token });
        }}
      />
    </View>
  );
};

export default EditBookingScreen;

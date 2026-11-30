import { Feather } from "@expo/vector-icons";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useColorScheme } from "nativewind";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BackendOnlyBadge } from "../../components/ui/BackendOnly";
import {
  CustomPackageSummaryCard,
  CustomPackageTermsFields,
  CustomPricingFields,
  CustomSpacePicker,
  OneTimeAddOnRows,
  SMALL_BUTTON,
  type CustomFeeRow,
  type CustomLoadStatus,
  type CustomTermsDraft,
  type OneTimeAddOnRow,
} from "../../components/bookings/CustomPackageFields";
import {
  CUSTOM_PACKAGE_LABEL,
  CUSTOM_PACKAGE_LIMITS,
  CUSTOM_PACKAGE_MESSAGES,
  CUSTOM_PACKAGE_STAFF_ONLY_CODE,
  CUSTOM_PRICE_MISMATCH_CODE,
  capacityText,
  catalogErrorKey,
  centsToDollars,
  customGuestRange,
  customBookingRequest,
  customPackagePayload,
  customQuoteFromInput,
  durationText,
  emptyCustomFeeInput,
  emptyCustomTermsInput,
  emptyOneTimeAddOnInput,
  endTimeText,
  isCustomSlotClosed,
  keepListedCategory,
  participantsHint,
  toAppliedFees,
  validateCustomTerms,
  type CustomFeeInput,
  type OneTimeAddOnInput,
} from "../../lib/bookings/customBooking";
import {
  approvalFor,
  flagSelection,
  selectionBlocker,
  spacesFingerprint,
  SPACE_MESSAGES,
  toggleSpace,
  verifyAssignedSpaces,
  type ApprovalBinding,
} from "../../lib/bookings/spaceSelection";
import {
  classifyCreateFailure,
  classifyCreateReply,
  createdSpacesUnconfirmedNotice,
  existingBookingNotice,
  STALE_APPROVAL_NOTICE,
  UNKNOWN_CREATE_NOTICE,
  unresolvedCreatePrompt,
  type CreateOutcome,
} from "../../lib/bookings/bookingOutcome";
import {
  CREATE_ATTEMPT_KEY,
  fingerprintHash,
  runBookingAttempt,
  unresolvedAttemptFor,
  unresolvedAttemptsFor,
} from "../../lib/bookings/bookingAttemptGuard";
import { confirmUnresolvedAttempt } from "../../lib/bookings/attemptPrompt";
import {
  fetchCustomPackageAddOns,
  type CustomCatalogAddOn,
} from "../../services/addOnsService";
import { CallToBookCard } from "../../components/ui/CallToBookCard";
import { CallToBookSheet } from "../../components/ui/CallToBookSheet";
import { EmailSuggestions } from "../../components/ui/EmailSuggestions";
import { OverlapOverrideModal } from "../../components/ui/OverlapOverrideModal";
import { ReceiptNumberField } from "../../components/ui/ReceiptNumberField";
import {
  clampAddOnQuantity,
  DEFAULT_MAX_QUANTITY,
  getAddOnMinQuantity,
  isForceAddOn,
  seedForcedAddOns,
} from "../../lib/addOnQuantity";
import { useAppUpdateNoticeInset } from "../../lib/hooks/useAppUpdateNotice";
import { packageIsCallToBook } from "../../lib/callToBook";
import { bookingDurationMinutes } from "../../lib/bookings/editBookingAvailability";
import { isPackageTimeSlotRestricted } from "../../lib/bookings/packageCandidates";
import {
  clampParticipants,
  participantLimitsLabel,
  participantMax,
  participantMin,
} from "../../lib/participants";
import {
  packagePriceForParticipants,
  participantLabelFor,
} from "../../lib/packages/packagePricing";
import { sortRoomsNumerically } from "../../lib/rooms";
import { markBookingsStale } from "../../lib/hooks/useBookings";
import { useLocationOptions } from "../../lib/hooks/useLocationOptions";
import { useVenuePhone } from "../../lib/hooks/useVenuePhone";
import {
  CARD_MONTHS,
  cardYears,
  formatCardNumber,
  getCardType,
  getPaymentErrorMessage,
  isTestCardNumber,
  validateCardNumber,
} from "../../lib/payments/cardUtils";
import { newCheckoutKey } from "../../lib/payments/checkoutKey";
import { rollbackBooking } from "../../lib/payments/rollback";
import { useQrDataUri } from "../../lib/payments/useQrDataUri";
import { derivePaymentStatus } from "../../lib/payments/paymentState";
import { checkReceiptNumber, receiptNumberError } from "../../lib/payments/receiptNumber";
import { createdRecordingOutcome } from "../../lib/payments/recordingGuard";
import {
  createdRecordNotice,
  recordedNote,
  type RecordingOutcome,
} from "../../lib/payments/recordingOutcome";
import {
  isStaffLoginRefusal,
  STAFF_LOGIN_REFUSED,
} from "../../lib/packages/onlineAvailability";
import { requestErrorMessage } from "../../lib/requestError";
import { getActiveLocationId } from "../../lib/location/activeLocationStore";
import { getCurrentUser, getToken } from "../../lib/session";
import { normalizeCategory } from "../../lib/venueCategories";
import { ApiError } from "../../lib/api";
import {
  chargeFailureMessage,
  chargeOutcomeUnknown,
  chargeUnknownMessage,
  declineMessage,
  fetchAuthorizeNetPublicKey,
  PAYMENT_TYPE,
  processCardPayment,
  recordPaymentGuarded,
  type AuthorizeNetPublicKey,
} from "../../services/paymentsService";
import { isLowRemaining, isSoldOut } from "../../lib/ticketLimits";
import {
  fetchDayOffsByLocation,
  type DayOff,
} from "../../services/dayOffsService";
import {
  buildAppliedDiscounts,
  buildAppliedFees,
  fetchFeeBreakdown,
  fetchSpecialPricing,
  resolveFreshPricing,
  type FeeBreakdown,
  type SpecialPricingBreakdown,
} from "../../services/pricingService";
import { feeRowKey } from "../../lib/pricing/appliedFeeIdentity";
import { useSpecialDeals } from "../../lib/hooks/useSpecialDeals";
import {
  hhmm,
  packageSpecialQuantity,
  specialCheckState,
  specialPaymentBlocker,
} from "../../lib/pricing/specialPricing";
import {
  SpecialCheckAlert,
  SpecialDealNote,
} from "../../components/pricing/SpecialPricingNotes";
import {
  createBookingWithOutcome,
  createdBookingFrom,
  createLocationSpace,
  createPackageSpace,
  fetchAvailableTimeSlots,
  fetchCustomPackageCategories,
  fetchRoomOptions,
  fetchBookablePackageDetail,
  fetchPackageAvailabilitySchedules,
  fetchPackageList,
  isDateBookable,
  recordBookingPayment,
  SpaceNotLinkedError,
  type AvailableSlot,
  type BookablePackage,
  type BookingStatus,
  type CreateBookingInput,
  type PackageAddOn,
  type PackageAttraction,
  type PackageAvailabilitySchedule,
  type PackageListItem,
} from "../../services/bookingsService";

const PRIMARY = "#0644C7";
type IconName = ComponentProps<typeof Feather>["name"];

const CARD_SHADOW = {
  shadowColor: "#000",
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.05,
  shadowRadius: 8,
  elevation: 2,
} as const;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const STATUS_OPTIONS: { label: string; value: BookingStatus }[] = [
  { label: "Confirmed", value: "confirmed" },
  { label: "Pending", value: "pending" },
  { label: "Checked In", value: "checked-in" },
  { label: "Completed", value: "completed" },
  { label: "Cancelled", value: "cancelled" },
];

/** Every 30 minutes across the day, "HH:MM" (24h). Used by Flexible mode's time
 *  picker so a valid time is always produced without a (crash-prone) keyboard. */
const TIME_OPTIONS: string[] = Array.from({ length: 48 }, (_, i) => {
  const h = Math.floor(i / 2);
  const m = i % 2 === 0 ? "00" : "30";
  return `${String(h).padStart(2, "0")}:${m}`;
});

const pad2 = (n: number) => String(n).padStart(2, "0");
const money = (n: number) => `$${n.toFixed(2)}`;
const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Local calendar date as YYYY-MM-DD (lexically comparable). */
function todayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function to12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(":");
  let hour = Number(hStr);
  const meridian = hour >= 12 ? "PM" : "AM";
  hour = hour % 12 || 12;
  return `${hour}:${mStr ?? "00"} ${meridian}`;
}

const durationLabel = (pkg: BookablePackage): string => {
  const u =
    pkg.durationUnit === "minutes"
      ? "min"
      : pkg.durationUnit === "hours and minutes"
        ? "hr"
        : pkg.duration === 1
          ? "hour"
          : "hours";
  return `${pkg.duration} ${u}`;
};

type PaymentMethod = "authorize.net" | "in-store" | "paylater";
type BookingMode = "standard" | "flexible";

const Section = ({
  title,
  subtitle,
  right,
  children,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) => (
  <View
    className="bg-white dark:bg-neutral-900 rounded-2xl p-5 mb-4 shadow-sm"
    style={CARD_SHADOW}
  >
    <View className="flex-row items-start justify-between mb-4">
      <View className="flex-1 mr-2">
        <Text className="text-base font-bold text-gray-900 dark:text-white">
          {title}
        </Text>
        {!!subtitle && (
          <Text className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            {subtitle}
          </Text>
        )}
      </View>
      {right}
    </View>
    {children}
  </View>
);

const FieldLabel = ({ children }: { children: React.ReactNode }) => (
  <Text className="mb-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">
    {children}
  </Text>
);

/** Single-line fields, pickers and option buttons share one height (h-11, like the card fields). */
const inputClass =
  "h-11 border border-gray-200 dark:border-neutral-700 rounded-xl px-3 py-0 text-sm text-gray-900 dark:text-white bg-white dark:bg-neutral-900";

const textAreaClass =
  "min-h-[64px] border border-gray-200 dark:border-neutral-700 rounded-xl px-3 py-2.5 text-sm text-gray-900 dark:text-white bg-white dark:bg-neutral-900";

const Stepper = ({
  value,
  onChange,
  min = 0,
  max = 99,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
}) => (
  <View className="flex-row items-center gap-3">
    <Pressable
      onPress={() => onChange(Math.max(min, value - 1))}
      disabled={value <= min}
      className={`w-9 h-9 rounded-full items-center justify-center border ${
        value <= min
          ? "border-gray-200 dark:border-neutral-800"
          : "border-gray-300 dark:border-neutral-600"
      }`}
    >
      <Feather name="minus" size={16} color={value <= min ? "#D1D5DB" : "#374151"} />
    </Pressable>
    <Text className="w-8 text-center text-base font-semibold text-gray-900 dark:text-white">
      {value}
    </Text>
    <Pressable
      onPress={() => onChange(Math.min(max, value + 1))}
      disabled={value >= max}
      className={`w-9 h-9 rounded-full items-center justify-center border ${
        value >= max
          ? "border-gray-200 dark:border-neutral-800"
          : "border-gray-300 dark:border-neutral-600"
      }`}
    >
      <Feather name="plus" size={16} color={value >= max ? "#D1D5DB" : "#374151"} />
    </Pressable>
  </View>
);

/**
 * One add-on / attraction tile in the "Add-ons & Attractions" grid, mirroring
 * the web on-site booking's card: cover image, name, price with its pricing
 * unit, the quantity rules that apply, then a stepper.
 */
const ExtraCard = ({
  name,
  image,
  price,
  unitLabel,
  note,
  noteTone = "muted",
  qty,
  min,
  max,
  onChange,
}: {
  name: string;
  /** Cover image URL; falls back to a placeholder tile when absent. */
  image: string | null;
  price: number;
  unitLabel: string;
  /** Quantity-rule hint ("Required · min 2", "Max: 4"), or null when unbounded. */
  note: string | null;
  noteTone?: "muted" | "required";
  qty: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
}) => {
  const selected = qty > 0;
  return (
    <View
      className={`w-[48%] mb-3 rounded-2xl overflow-hidden border ${
        selected
          ? "border-[#0644C7] bg-blue-50 dark:bg-neutral-800"
          : "border-gray-200 dark:border-neutral-700"
      }`}
    >
      <View className="h-24 w-full items-center justify-center bg-gray-100 dark:bg-neutral-800">
        {image ? (
          <Image
            source={{ uri: image }}
            style={{ width: "100%", height: "100%" }}
            contentFit="cover"
            transition={150}
          />
        ) : (
          <Feather name="image" size={20} color="#9ca3af" />
        )}
      </View>
      <View className="p-2.5">
        <Text
          numberOfLines={1}
          className="text-xs font-semibold text-gray-900 dark:text-white"
        >
          {name}
        </Text>
        <View className="flex-row items-baseline gap-1 mt-0.5">
          <Text className="text-sm font-bold text-[#0644C7] dark:text-blue-400">
            {money(price)}
          </Text>
          <Text className="text-[10px] text-gray-500 dark:text-gray-400">
            {unitLabel}
          </Text>
        </View>
        {!!note && (
          <Text
            className={`text-[10px] mt-0.5 ${
              noteTone === "required"
                ? "text-amber-700 dark:text-amber-500"
                : "text-gray-400 dark:text-gray-500"
            }`}
          >
            {note}
          </Text>
        )}
        <View className="mt-2 items-center">
          <Stepper value={qty} onChange={onChange} min={min} max={max} />
        </View>
      </View>
    </View>
  );
};

const ManualBookingScreen = () => {
  const insets = useSafeAreaInsets();
  // The update reminder floats above every screen until the app is
  // updated; without this it would sit on top of the buttons below.
  const updateNoticeInset = useAppUpdateNoticeInset();
  const { colorScheme } = useColorScheme();
  const headerIcon = colorScheme === "dark" ? "#FFFFFF" : "#111827";
  const user = getCurrentUser();
  const isCompanyAdmin = user?.role === "company_admin";

  const [bookingMode, setBookingMode] = useState<BookingMode>("standard");

  // Location filter (company admin), starting on the global workspace
  // location as the web does. Managers are auth-scoped server-side.
  const [selectedLocationId, setSelectedLocationId] = useState<number | null>(() =>
    isCompanyAdmin ? (getActiveLocationId() ?? null) : null,
  );
  // The light locations endpoint (as edit-booking uses), not the all-time
  // dashboard metrics — the heaviest call in the app — just for names.
  const { locations } = useLocationOptions();
  const locationOptions = useMemo(
    () =>
      locations
        .map((l) => ({ id: l.id, name: l.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [locations],
  );

  // Package catalog (lightweight list) + the hydrated selection.
  const [packageItems, setPackageItems] = useState<PackageListItem[]>([]);
  const [loadingPackages, setLoadingPackages] = useState(true);
  const [packageSearch, setPackageSearch] = useState("");
  const [pkg, setPkg] = useState<BookablePackage | null>(null);
  const [pickingId, setPickingId] = useState<number | null>(null);

  // Availability (standard mode).
  const [schedules, setSchedules] = useState<PackageAvailabilitySchedule[]>([]);
  /** False until the fetch above settles, so an unloaded package never reads as
   *  "no schedule" and flashes the Call to Book card. */
  const [schedulesLoaded, setSchedulesLoaded] = useState(false);
  const [slots, setSlots] = useState<AvailableSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [anchor, setAnchor] = useState<Date>(new Date());

  // Customer + schedule form.
  const [customerName, setCustomerName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [stateField, setStateField] = useState("");
  const [zip, setZip] = useState("");
  const [country, setCountry] = useState("");
  const [scheduledDate, setScheduledDate] = useState("");
  const [scheduledTime, setScheduledTime] = useState(""); // HH:MM (24h)
  const [selectedRoomId, setSelectedRoomId] = useState<number | null>(null);
  // Flexible-mode Space Selection: a name being typed, and the in-flight create.
  const [newSpaceName, setNewSpaceName] = useState("");
  const [creatingSpace, setCreatingSpace] = useState(false);
  const [participants, setParticipants] = useState(1);
  const [status, setStatus] = useState<BookingStatus>("confirmed");
  const [statusPickerOpen, setStatusPickerOpen] = useState(false);
  const [timePickerOpen, setTimePickerOpen] = useState(false);

  // Extras.
  const [addonQty, setAddonQty] = useState<Record<number, number>>({});
  const [attractionQty, setAttractionQty] = useState<Record<number, number>>({});
  const [gohName, setGohName] = useState("");
  const [gohAge, setGohAge] = useState("");
  const [gohGender, setGohGender] = useState<"male" | "female" | "other" | "">("");

  // Payment.
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("in-store");
  const [totalAmountOverride, setTotalAmountOverride] = useState("");
  const [amountPaidOverride, setAmountPaidOverride] = useState("");
  /** Receipt Number for the in-store payment recorded after the booking (spec 005). */
  const [receiptInput, setReceiptInput] = useState("");
  const [notes, setNotes] = useState("");
  const [sendEmail, setSendEmail] = useState(true);
  const [sendEmailToStaff, setSendEmailToStaff] = useState(true);

  const [feeBreakdown, setFeeBreakdown] = useState<FeeBreakdown | null>(null);
  const [special, setSpecial] = useState<SpecialPricingBreakdown | null>(null);
  // Which inputs the special on screen was checked for, and whether that check
  // failed — payment waits until it matches the current inputs (web ae48a92).
  const [specialAnswer, setSpecialAnswer] = useState<{ key: string; failed: boolean } | null>(null);
  const [specialAttempt, setSpecialAttempt] = useState(0);

  // Card (Authorize.Net) fields — same anatomy as the web Card Details panel.
  const [cardNumber, setCardNumber] = useState("");
  const [cardMonth, setCardMonth] = useState("");
  const [cardYear, setCardYear] = useState("");
  const [cardCVV, setCardCVV] = useState("");
  const [cardExpiryPicker, setCardExpiryPicker] = useState<null | "month" | "year">(
    null,
  );
  const [paymentError, setPaymentError] = useState("");
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [authorizeCredentials, setAuthorizeCredentials] =
    useState<AuthorizeNetPublicKey | null>(null);
  /** This location has no active merchant account (web's "Authorize.Net Not
   *  Configured" modal). */
  const [authorizeUnavailable, setAuthorizeUnavailable] = useState(false);
  const qr = useQrDataUri();

  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  /** Web parity (`lastSubmitTimeRef`): 3s cooldown, so a double-tap can never
   *  produce a second card charge. */
  const lastSubmitAtRef = useRef(0);

  // A manager's approval belongs to the exact request it was given for (spec 006 F3): it is
  // bound to that request's fingerprint and sent only while the request is unchanged.
  const approvalRef = useRef<ApprovalBinding | null>(null);
  // One key per checkout attempt (lib/payments/checkoutKey). It survives an "already booked"
  // answer, so a second tap shows that answer again instead of booking a duplicate.
  const checkoutKeyRef = useRef(newCheckoutKey());
  // what the key was last sent for; a changed retry gets a new key
  const checkoutAttemptRef = useRef<string | null>(null);
  const [overrideGate, setOverrideGate] = useState<{
    conflicts: string[];
    onlineSlotsLost: string[];
    /** The request the conflict was found for, and the session that sent it. */
    fingerprint: string;
    owner: string;
  } | null>(null);
  // A custom package's spaces, in the order chosen — the first is the main space (spec 006).
  const [customRoomIds, setCustomRoomIds] = useState<number[]>([]);
  const [spaceResetNotice, setSpaceResetNotice] = useState<string | null>(null);
  useEffect(() => {
    approvalRef.current = null;
  }, [pkg?.id, scheduledDate, scheduledTime, selectedRoomId, customRoomIds]);

  // ---- Custom Package (web ManualBooking, zappoint 5de9d9e) ----------------
  // One built-in package staff fill in for this booking only. The server works
  // the total out again and refuses any other, so the app prices it the same
  // way (lib/bookings/customBooking).
  const [isCustom, setIsCustom] = useState(false);
  /** Company admins choose the location; everyone else books at their own. */
  const canPickCustomLocation = isCompanyAdmin;
  const [customLocationId, setCustomLocationId] = useState<number | null>(null);
  const [customTerms, setCustomTerms] = useState<CustomTermsDraft>(() => ({
    ...emptyCustomTermsInput(),
    fees: [],
    oneTimeAddOns: [],
  }));
  const [customParticipants, setCustomParticipants] = useState("");
  const [customAddOnQty, setCustomAddOnQty] = useState<Record<number, number>>({});
  /** Errors show as fields are filled, and all of them after a refused save. */
  const [customShowErrors, setCustomShowErrors] = useState(false);
  const [customRooms, setCustomRooms] = useState<{ id: number; name: string }[]>([]);
  const [customRoomsStatus, setCustomRoomsStatus] = useState<CustomLoadStatus>("idle");
  const [customRoomsAttempt, setCustomRoomsAttempt] = useState(0);
  const [customAddOns, setCustomAddOns] = useState<CustomCatalogAddOn[]>([]);
  const [customAddOnsStatus, setCustomAddOnsStatus] = useState<CustomLoadStatus>("idle");
  const [customAddOnsAttempt, setCustomAddOnsAttempt] = useState(0);
  const [categories, setCategories] = useState<string[]>([]);
  const [categoriesStatus, setCategoriesStatus] = useState<CustomLoadStatus>("idle");
  const [categoriesAttempt, setCategoriesAttempt] = useState(0);
  const customRowKeyRef = useRef(0);
  /** The location the custom form is on now, so a late answer for another is dropped. */
  const customLocationRef = useRef<number | null>(null);

  const customBookingLocationId: number | null = canPickCustomLocation
    ? customLocationId
    : (user?.location_id ?? null);
  const customLocationName = (id: number | null): string => {
    if (id == null) return "";
    const listed = locationOptions.find((l) => l.id === id);
    if (listed) return listed.name;
    if (user?.location?.name && user.location_id === id) return String(user.location.name);
    return `Location #${id}`;
  };

  const emptyCustomDraft = (): CustomTermsDraft => ({
    ...emptyCustomTermsInput(),
    fees: [],
    oneTimeAddOns: [],
  });

  const nextCustomRowKey = () => {
    customRowKeyRef.current += 1;
    return customRowKeyRef.current;
  };

  const updateCustomTerms = (patch: Partial<CustomTermsDraft>) =>
    setCustomTerms((prev) => ({ ...prev, ...patch }));

  const addCustomFee = () => {
    const rowKey = nextCustomRowKey();
    setCustomTerms((prev) =>
      prev.fees.length >= CUSTOM_PACKAGE_LIMITS.feesMax
        ? prev
        : { ...prev, fees: [...prev.fees, { ...emptyCustomFeeInput(), rowKey } as CustomFeeRow] },
    );
  };
  const updateCustomFee = (rowKey: number, patch: Partial<CustomFeeInput>) =>
    setCustomTerms((prev) => ({
      ...prev,
      fees: prev.fees.map((fee) => (fee.rowKey === rowKey ? { ...fee, ...patch } : fee)),
    }));
  const removeCustomFee = (rowKey: number) =>
    setCustomTerms((prev) => ({ ...prev, fees: prev.fees.filter((fee) => fee.rowKey !== rowKey) }));

  const addOneTimeAddOn = () => {
    const rowKey = nextCustomRowKey();
    setCustomTerms((prev) =>
      prev.oneTimeAddOns.length >= CUSTOM_PACKAGE_LIMITS.oneTimeAddOnsMax
        ? prev
        : {
            ...prev,
            oneTimeAddOns: [
              ...prev.oneTimeAddOns,
              { ...emptyOneTimeAddOnInput(), rowKey } as OneTimeAddOnRow,
            ],
          },
    );
  };
  const updateOneTimeAddOn = (rowKey: number, patch: Partial<OneTimeAddOnInput>) =>
    setCustomTerms((prev) => ({
      ...prev,
      oneTimeAddOns: prev.oneTimeAddOns.map((line) =>
        line.rowKey === rowKey ? { ...line, ...patch } : line,
      ),
    }));
  const removeOneTimeAddOn = (rowKey: number) =>
    setCustomTerms((prev) => ({
      ...prev,
      oneTimeAddOns: prev.oneTimeAddOns.filter((line) => line.rowKey !== rowKey),
    }));

  /** A catalog add-on's quantity on a custom package, within its own min/max. */
  const setCustomAddOnQtyFor = (addOn: CustomCatalogAddOn, next: number) => {
    setCustomAddOnQty((prev) => {
      const current = prev[addOn.id] ?? 0;
      const qty = clampAddOnQuantity(addOn, null, current, next);
      if (qty <= 0) {
        if (!(addOn.id in prev)) return prev;
        const { [addOn.id]: _removed, ...rest } = prev;
        return rest;
      }
      return qty === current ? prev : { ...prev, [addOn.id]: qty };
    });
  };

  /** Moving a custom booking to another location drops its space and add-ons there. */
  const pickCustomLocation = (id: number) => {
    setCustomLocationId(id);
    setSelectedRoomId(null);
    // spaces belong to a location: a deliberate reset, and staff are told (spec 006 F1)
    if (customRoomIds.length > 0) setSpaceResetNotice(SPACE_MESSAGES.reset);
    setCustomRoomIds([]);
    setCustomAddOnQty({});
  };

  const startCustomPackage = () => {
    setPkg(null);
    setAddonQty({});
    setAttractionQty({});
    setGohName("");
    setGohAge("");
    setGohGender("");
    resetSchedule();
    setAnchor(new Date());
    setTotalAmountOverride("");
    setCustomTerms(emptyCustomDraft());
    setCustomParticipants("");
    setCustomAddOnQty({});
    setCustomShowErrors(false);
    // a new custom form starts with no spaces
    setCustomRoomIds([]);
    setSpaceResetNotice(null);
    setCustomLocationId(
      canPickCustomLocation
        ? (selectedLocationId ??
            getActiveLocationId() ??
            (locationOptions.length === 1 ? locationOptions[0].id : null))
        : null,
    );
    setIsCustom(true);
  };

  const leaveCustomPackage = () => {
    setIsCustom(false);
    setCustomLocationId(null);
    setCustomTerms(emptyCustomDraft());
    setCustomParticipants("");
    setCustomAddOnQty({});
    setCustomShowErrors(false);
    resetSchedule();
  };

  // The custom form's spaces: every available space at its location.
  useEffect(() => {
    customLocationRef.current = isCustom ? customBookingLocationId : null;
    if (!isCustom || customBookingLocationId == null) {
      setCustomRooms([]);
      setCustomRoomsStatus("idle");
      return;
    }
    const token = getToken();
    if (!token) return;
    let alive = true;
    const locationId = customBookingLocationId;
    setCustomRooms([]);
    setCustomRoomsStatus("loading");
    fetchRoomOptions(token, locationId, true)
      .then(({ rooms }) => {
        if (!alive) return;
        setCustomRooms(rooms.map((r) => ({ id: r.id, name: r.name })));
        setCustomRoomsStatus("ready");
      })
      .catch(() => alive && setCustomRoomsStatus("error"));
    return () => {
      alive = false;
    };
  }, [isCustom, customBookingLocationId, customRoomsAttempt]);

  // Leaving the custom builder is a deliberate reset of its spaces.
  useEffect(() => {
    if (!isCustom) setCustomRoomIds((prev) => (prev.length > 0 ? [] : prev));
  }, [isCustom]);

  /** Selected spaces an authoritative list says need attention; a failed load flags nothing (F1). */
  const customSpaceFlags = flagSelection(
    customRoomIds,
    customRoomsStatus === "ready"
      ? { status: "ready", rooms: customRooms }
      : { status: customRoomsStatus },
  );

  const toggleCustomSpace = (id: number) => {
    setSpaceResetNotice(null);
    const { selection, refused } = toggleSpace(customRoomIds, id);
    if (refused === "max") Alert.alert("Space Selection", SPACE_MESSAGES.max);
    setCustomRoomIds(selection);
  };

  /** A space that was just found or added joins the selection (never removes it). */
  const appendCustomSpace = (id: number) => {
    setSpaceResetNotice(null);
    if (customRoomIds.includes(id)) return;
    const { selection, refused } = toggleSpace(customRoomIds, id);
    if (refused === "max") Alert.alert("Space Selection", SPACE_MESSAGES.max);
    setCustomRoomIds(selection);
  };

  /**
   * The request this screen would send, as the checkout key and a manager's approval see it
   * (R1, R4): the same fields decide whether a retry is "the same checkout". The custom one
   * carries the spaces in order, since the order picks the main space.
   */
  const attemptFingerprint = (): string => {
    if (isCustom) {
      const additionalAddons = customCatalogLines.map((l) => ({
        addon_id: l.addOn.id,
        quantity: l.quantity,
        price_at_booking: l.addOn.price,
      }));
      return JSON.stringify([
        "custom",
        effectiveLocationId,
        scheduledDate,
        scheduledTime,
        spacesFingerprint(customRoomIds),
        customParticipants,
        customPackagePayload(customTerms),
        additionalAddons,
      ]);
    }
    return JSON.stringify([pkg?.id ?? null, scheduledDate, scheduledTime, selectedRoomId ?? null, participants]);
  };

  /**
   * Picks the checkout key for this request (R1). The unresolved create's own request — even
   * after leaving and reopening this screen — reuses that attempt's key, so the server can
   * recognise it; any other changed request gets a new key; an unchanged one keeps its key.
   */
  const keyForAttempt = (token: string, attempt: string) => {
    // the unresolved entry for exactly this request, if any — never another request's key (V4)
    const unresolved = unresolvedAttemptFor(token, CREATE_ATTEMPT_KEY, fingerprintHash(attempt));
    if (unresolved?.checkoutKey) {
      checkoutKeyRef.current = unresolved.checkoutKey;
    } else if (checkoutAttemptRef.current !== null && checkoutAttemptRef.current !== attempt) {
      checkoutKeyRef.current = newCheckoutKey();
    }
    checkoutAttemptRef.current = attempt;
  };

  // The custom form's catalog add-ons: active, priced, at its location.
  useEffect(() => {
    if (!isCustom || customBookingLocationId == null || !user?.id) {
      setCustomAddOns([]);
      setCustomAddOnsStatus("idle");
      return;
    }
    const token = getToken();
    if (!token) return;
    const controller = new AbortController();
    setCustomAddOns([]);
    setCustomAddOnsStatus("loading");
    fetchCustomPackageAddOns({
      token,
      userId: user.id,
      locationId: customBookingLocationId,
      signal: controller.signal,
    })
      .then((list) => {
        if (controller.signal.aborted) return;
        setCustomAddOns(list);
        setCustomAddOnsStatus("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setCustomAddOnsStatus("error");
      });
    return () => controller.abort();
  }, [isCustom, customBookingLocationId, customAddOnsAttempt, user?.id]);

  /** Reload add-on prices after the server said the total changed. */
  const refreshCustomAddOns = async (): Promise<boolean> => {
    const locationId = customBookingLocationId;
    const token = getToken();
    if (!isCustom || locationId == null || !token || !user?.id) return false;
    try {
      const fresh = await fetchCustomPackageAddOns({ token, userId: user.id, locationId });
      if (customLocationRef.current !== locationId) return false;
      setCustomAddOns(fresh);
      setCustomAddOnsStatus("ready");
      return true;
    } catch {
      return false;
    }
  };

  // Categories for the custom package: the server's fixed list, the only values
  // it accepts. A choice the new list no longer offers is cleared.
  useEffect(() => {
    if (!isCustom) return;
    const token = getToken();
    if (!token) return;
    let alive = true;
    setCategoriesStatus("loading");
    fetchCustomPackageCategories(token)
      .then((list) => {
        if (!alive) return;
        setCategories(list);
        setCustomTerms((prev) => {
          const category = keepListedCategory(prev.category, list);
          return category === prev.category ? prev : { ...prev, category };
        });
        setCategoriesStatus("ready");
      })
      .catch(() => alive && setCategoriesStatus("error"));
    return () => {
      alive = false;
    };
  }, [isCustom, categoriesAttempt]);

  const customCatalogLines = customAddOns
    .filter((a) => (customAddOnQty[a.id] ?? 0) > 0)
    .map((addOn) => ({ addOn, quantity: customAddOnQty[addOn.id] }));
  const customQuote = customQuoteFromInput(
    customTerms,
    customParticipants,
    customCatalogLines.map((l) => ({ unitPrice: l.addOn.price, quantity: l.quantity })),
  );
  const customTotal = centsToDollars(customQuote.totalCents);
  const customErrors: Record<string, string> = isCustom
    ? validateCustomTerms(customTerms, {
        participants: customParticipants,
        locationId: customBookingLocationId,
        roomId: customRoomIds[0] ?? null,
        catalog: customCatalogLines.map((l) => ({
          id: l.addOn.id,
          name: l.addOn.name,
          quantity: l.quantity,
          minQuantity: l.addOn.minQuantity,
          maxQuantity: l.addOn.maxQuantity,
        })),
        amountPaid: paymentMethod === "paylater" ? null : amountPaidOverride,
        totalCents: customQuote.totalCents,
        categories: categoriesStatus === "ready" ? categories : null,
      })
    : {};
  const customDateError =
    isCustom && bookingMode === "standard" && !!scheduledDate && scheduledDate < todayKey()
      ? CUSTOM_PACKAGE_MESSAGES.pastDate
      : null;
  const customErrorFor = (key: string, value?: string): string | undefined => {
    const message = customErrors[key];
    if (!message) return undefined;
    return customShowErrors || (value !== undefined && value.trim() !== "") ? message : undefined;
  };
  const customRange = customGuestRange(customTerms.minGuests, customTerms.maxGuests);
  const customParticipantCount = Number(customParticipants);
  const customHasPackagePrice =
    customTerms.price.trim() !== "" &&
    Number.isFinite(Number(customTerms.price)) &&
    (customTerms.pricingType !== "per_guest" ||
      (customParticipants.trim() !== "" &&
        Number.isInteger(customParticipantCount) &&
        customParticipantCount > 0));
  const customHasAddOnLines =
    customCatalogLines.length > 0 || customTerms.oneTimeAddOns.length > 0;
  const customHasEstimate =
    customHasPackagePrice || customHasAddOnLines || customTerms.fees.length > 0;

  // ---- Package list -------------------------------------------------------
  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let active = true;
    setLoadingPackages(true);
    const delay = packageSearch.trim() ? 350 : 0;
    const timer = setTimeout(() => {
      fetchPackageList(token, {
        locationId: selectedLocationId ?? undefined,
        userId: user?.id,
        search: packageSearch,
      })
        // Newest first, as the web Manual Booking lists them (getAllPackages:
        // sort_by=id, sort_order=desc) — the mobile endpoint sorts by
        // display order and name instead.
        .then(
          (res) =>
            active && setPackageItems([...res.items].sort((a, b) => b.id - a.id)),
        )
        .catch(() => active && setPackageItems([]))
        .finally(() => active && setLoadingPackages(false));
    }, delay);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [selectedLocationId, packageSearch, user?.id]);

  /**
   * Create the space whose name is in the input, attach it to the current
   * package, then select it — mirroring the web's Space Selection "+" action.
   */
  const addSpace = async () => {
    const name = newSpaceName.trim();
    const token = getToken();
    if (isCustom) {
      // A custom package's space belongs to the location, not to a package.
      if (!name || !token || creatingSpace) return;
      const listed = customRooms.find((r) => r.name.trim().toLowerCase() === name.toLowerCase());
      if (listed) {
        appendCustomSpace(listed.id);
        setNewSpaceName("");
        return;
      }
      const locationAtStart = customBookingLocationId;
      if (locationAtStart == null) {
        Alert.alert("Can't add space", CUSTOM_PACKAGE_MESSAGES.locationRequired);
        return;
      }
      setCreatingSpace(true);
      try {
        const room = await createLocationSpace(token, { name, locationId: locationAtStart });
        if (customLocationRef.current !== locationAtStart) return;
        setCustomRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [...prev, room]));
        appendCustomSpace(room.id);
        setNewSpaceName("");
      } catch (err) {
        Alert.alert("Couldn't add space", requestErrorMessage(err, "Please try again."));
      } finally {
        setCreatingSpace(false);
      }
      return;
    }
    if (!name || !pkg || !token || creatingSpace) return;

    const locationId = pkg.locationId ?? selectedLocationId ?? user?.location_id;
    if (locationId == null) {
      Alert.alert("Can't add space", "No location is set for this package.");
      return;
    }

    setCreatingSpace(true);
    try {
      const room = await createPackageSpace(token, {
        name,
        locationId,
        packageId: pkg.id,
      });
      setPkg((prev) =>
        prev ? { ...prev, rooms: [...prev.rooms, room] } : prev,
      );
      setSelectedRoomId(room.id);
      setNewSpaceName("");
    } catch (err) {
      if (err instanceof SpaceNotLinkedError) {
        const reason = requestErrorMessage(err.linkError, "");
        Alert.alert(
          "Space not added to package",
          `${err.message}${reason ? ` ${reason}` : ""}`,
        );
      } else {
        Alert.alert("Couldn't add space", requestErrorMessage(err, "Please try again."));
      }
    } finally {
      setCreatingSpace(false);
    }
  };

  /** Apply an add-on quantity, clamped to its min/max and forced-add-on rules. */
  const setAddonQtyFor = (addOn: PackageAddOn, next: number) => {
    setAddonQty((prev) => {
      const current = prev[addOn.id] ?? 0;
      const qty = clampAddOnQuantity(addOn, pkg?.id ?? null, current, next);
      if (qty === current) return prev;
      return { ...prev, [addOn.id]: qty };
    });
  };

  /** Same, for attractions — which are never forced and have no package rules. */
  const setAttractionQtyFor = (attraction: PackageAttraction, next: number) => {
    setAttractionQty((prev) => {
      const current = prev[attraction.id] ?? 0;
      const qty = clampAddOnQuantity(attraction, null, current, next);
      if (qty === current) return prev;
      return { ...prev, [attraction.id]: qty };
    });
  };

  const resetSchedule = () => {
    setScheduledDate("");
    setScheduledTime("");
    setSelectedRoomId(null);
    // A custom package's spaces belong to its location, not its schedule: they are reset only by
    // a location change or leaving the custom builder (spec 006 F1), never silently here.
    setNewSpaceName("");
    setSlots([]);
  };

  const pickPackage = async (item: PackageListItem) => {
    const token = getToken();
    if (!token) return;
    setPickingId(item.id);
    try {
      const full = await fetchBookablePackageDetail(token, item.id);
      setPkg(full);
      setParticipants(full.minParticipants || 1);
      // Forced add-ons start at their minimum, as they do on the web.
      setAddonQty(seedForcedAddOns(full));
      setAttractionQty({});
      setGohName("");
      setGohAge("");
      setGohGender("");
      resetSchedule();
      setAnchor(new Date());
    } catch {
      Alert.alert("Couldn't load package", "Please try selecting it again.");
    } finally {
      setPickingId(null);
    }
  };

  const changePackage = () => {
    setPkg(null);
    setAddonQty({});
    setAttractionQty({});
    resetSchedule();
  };

  // Availability schedules for the calendar (standard mode).
  useEffect(() => {
    setSchedulesLoaded(false);
    if (!pkg || bookingMode !== "standard") {
      setSchedules([]);
      return;
    }
    const token = getToken();
    if (!token) return;
    let alive = true;
    fetchPackageAvailabilitySchedules(token, pkg.id)
      .then((s) => {
        if (!alive) return;
        setSchedules(s);
        setSchedulesLoaded(true);
      })
      // A failed read must not look like "no schedule": leave it unloaded so
      // the normal booking UI stays put.
      .catch(() => alive && setSchedules([]));
    return () => {
      alive = false;
    };
  }, [pkg, bookingMode]);

  // Real open slots for the chosen date (standard mode).
  useEffect(() => {
    if (bookingMode !== "standard" || !pkg || !scheduledDate) {
      setSlots([]);
      return;
    }
    let alive = true;
    setLoadingSlots(true);
    setScheduledTime("");
    setSelectedRoomId(null);
    fetchAvailableTimeSlots(getToken() ?? undefined, pkg.id, scheduledDate)
      .then((s) => alive && setSlots(s))
      .catch(() => alive && setSlots([]))
      .finally(() => alive && setLoadingSlots(false));
    return () => {
      alive = false;
    };
  }, [pkg, scheduledDate, bookingMode]);

  // ---- Pricing math (mirrors the web / mobile create-booking) -------------
  const isPerPlayerPackage = pkg?.pricingType === "per_person";
  const subtotal = useMemo(() => {
    if (!pkg) return 0;
    let total = packagePriceForParticipants({
      pricingType: pkg.pricingType,
      price: pkg.price,
      minParticipants: pkg.minParticipants,
      pricePerAdditional: pkg.pricePerAdditional,
      participants,
    });
    for (const a of pkg.attractions) {
      const qty = attractionQty[a.id] ?? 0;
      if (qty > 0)
        total +=
          a.pricingType === "per_person"
            ? a.price * qty * participants
            : a.price * qty;
    }
    for (const a of pkg.addOns) {
      const qty = addonQty[a.id] ?? 0;
      if (qty > 0)
        total +=
          a.pricingType === "per_person"
            ? a.price * qty * participants
            : a.price * qty;
    }
    return Math.max(0, total);
  }, [pkg, participants, attractionQty, addonQty]);

  const effectiveLocationId = isCustom
    ? customBookingLocationId
    : (pkg?.locationId ?? selectedLocationId ?? user?.location_id ?? null);

  // a manager's approval was for one location and one kind of booking
  useEffect(() => {
    approvalRef.current = null;
  }, [effectiveLocationId, isCustom]);

  // Flexible mode takes any typed time, so the venue's timed closures are
  // loaded to warn when that time would be refused (web ManualBooking). A
  // custom package always picks its time by hand, so it loads them too.
  const [flexibleDayOffs, setFlexibleDayOffs] = useState<DayOff[]>([]);
  useEffect(() => {
    if ((bookingMode !== "flexible" && !isCustom) || effectiveLocationId == null) {
      setFlexibleDayOffs([]);
      return;
    }
    const token = getToken();
    if (!token) return;
    const controller = new AbortController();
    fetchDayOffsByLocation(token, effectiveLocationId, controller.signal)
      .then(setFlexibleDayOffs)
      .catch(() => {
        if (!controller.signal.aborted) setFlexibleDayOffs([]);
      });
    return () => controller.abort();
  }, [bookingMode, effectiveLocationId, isCustom]);

  // A custom booking has no package: only location-wide closures and ones on
  // its space reach it (web customClosureWarning). Staff confirm on save.
  const customClosureWarning = useMemo(() => {
    if (!isCustom || !scheduledDate || !scheduledTime) return null;
    const [h, m] = scheduledTime.split(":").map(Number);
    if (!Number.isFinite(h)) return null;
    const start = h * 60 + (Number.isFinite(m) ? m : 0);
    const minutes = Number(customTerms.durationMinutes);
    const end =
      customTerms.durationMinutes.trim() !== "" && Number.isInteger(minutes) && minutes > 0
        ? start + minutes
        : start + 1;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (!isCustomSlotClosed(flexibleDayOffs, scheduledDate, start, end, customRoomIds, today))
      return null;
    return "This time is inside a blocked period. Guests cannot book it online; you will be asked to confirm when you save.";
  }, [isCustom, scheduledDate, scheduledTime, customTerms.durationMinutes, customRoomIds, flexibleDayOffs]);

  const flexibleClosureWarning = useMemo(() => {
    if (bookingMode !== "flexible" || !pkg || !scheduledDate || !scheduledTime)
      return null;
    const [h, m] = scheduledTime.split(":").map(Number);
    if (!Number.isFinite(h)) return null;
    const start = h * 60 + (Number.isFinite(m) ? m : 0);
    const end = start + bookingDurationMinutes(pkg.duration, pkg.durationUnit);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (
      !isPackageTimeSlotRestricted(
        flexibleDayOffs,
        pkg.id,
        scheduledDate,
        start,
        end,
        today,
      )
    )
      return null;
    return "The venue is closed at this time, so this booking will be refused on save.";
  }, [bookingMode, pkg, scheduledDate, scheduledTime, flexibleDayOffs]);

  /**
   * Call to Book: no usable schedule on the selected package. `schedules` is
   * only loaded in standard mode (see the effect above), which is also the only
   * mode this affects — flexible mode deliberately skips date validation.
   */
  const callToBook = !!pkg && schedulesLoaded && packageIsCallToBook(schedules);
  const { name: venueName, phone: venuePhone } =
    useVenuePhone(effectiveLocationId);
  const [callToBookOpen, setCallToBookOpen] = useState(false);

  // Fees (debounced).
  useEffect(() => {
    if (!pkg || subtotal <= 0) {
      setFeeBreakdown(null);
      return;
    }
    const token = getToken();
    if (!token) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        setFeeBreakdown(
          await fetchFeeBreakdown({
            token,
            entityType: "package",
            entityId: pkg.id,
            basePrice: subtotal,
            locationId: effectiveLocationId ?? undefined,
            signal: controller.signal,
          }),
        );
      } catch {
        setFeeBreakdown(null);
      }
    }, 300);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [pkg, subtotal, effectiveLocationId]);

  // Special pricing (debounced; needs the visit date). Priced from the
  // package's own price × the units it covers: every participant on a
  // per-person package, the booking once otherwise (web ManualBooking).
  const specialQuantity = packageSpecialQuantity(pkg?.pricingType, participants);
  const specialKey =
    pkg && scheduledDate
      ? [pkg.id, pkg.price, specialQuantity, scheduledDate, hhmm(scheduledTime), effectiveLocationId ?? "", specialAttempt].join("|")
      : "";
  useEffect(() => {
    if (!pkg || !scheduledDate) {
      setSpecial(null);
      setSpecialAnswer(null);
      return;
    }
    const token = getToken();
    if (!token) {
      setSpecialAnswer({ key: specialKey, failed: true });
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const sp = await fetchSpecialPricing({
          token,
          entityType: "package",
          entityId: pkg.id,
          // the package's own price, as the on-site and online pages price specials (web ManualBooking)
          basePrice: pkg.price,
          quantity: specialQuantity,
          date: scheduledDate,
          time: hhmm(scheduledTime) || undefined,
          locationId: effectiveLocationId ?? undefined,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setSpecial(sp);
        setSpecialAnswer({ key: specialKey, failed: false });
      } catch {
        if (controller.signal.aborted) return;
        // Not "no special": the check failed, so payment is held (Try again).
        setSpecial(null);
        setSpecialAnswer({ key: specialKey, failed: true });
      }
    }, 300);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
    // specialKey captures the package, units, visit, location and retries.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [specialKey]);
  const specialState = specialCheckState(!!specialKey, specialKey, specialAnswer);
  const specialBlocker = specialPaymentBlocker(specialState);
  const retrySpecial = () => setSpecialAttempt((n) => n + 1);
  const { deals: specialDeals, dealDates } = useSpecialDeals(
    "package",
    pkg?.id ?? null,
    effectiveLocationId ?? null,
  );

  // total_amount is base+fees less the special-pricing discount — the total
  // shown is the one saved and charged (web ManualBooking); the discount is
  // also sent on its own as discount_amount.
  const feeTotal = feeBreakdown ? feeBreakdown.total : subtotal;
  const discount = special?.has_special_pricing ? special.total_discount : 0;
  // A custom package's total is the one the server will check — never typed
  // over, and never discounted (CustomPackagePricer refuses discounts).
  const displayTotal = isCustom ? customTotal : Math.max(0, feeTotal - discount);

  const finalTotal =
    !isCustom && totalAmountOverride
      ? Math.max(0, Number(totalAmountOverride) || 0)
      : displayTotal;
  const finalAmountPaid =
    paymentMethod === "paylater"
      ? 0
      : amountPaidOverride
        ? Math.max(0, Number(amountPaidOverride) || 0)
        : finalTotal;
  const balance = Math.max(0, finalTotal - finalAmountPaid);
  const paymentStatus = derivePaymentStatus(finalAmountPaid, finalTotal);

  const cardValid = validateCardNumber(cardNumber);
  const cardIncomplete =
    !cardNumber || !cardMonth || !cardYear || !cardCVV || !cardValid;
  /** Only charge when the card method is picked AND money is due (web parity). */
  const chargesCard = paymentMethod === "authorize.net" && finalAmountPaid > 0;
  const submitDisabled =
    submitting ||
    isProcessingPayment ||
    // Payment waits for this visit's special; a failed check holds it.
    !!specialBlocker ||
    (chargesCard && (cardIncomplete || authorizeUnavailable));

  /**
   * Card pre-flight — the web's validation order, run before anything is
   * written. Returns the reason to show, or null when the card leg may proceed.
   */
  const cardPreflightError = (): string | null => {
    if (!cardNumber || !cardMonth || !cardYear || !cardCVV)
      return "Please fill in all card details";
    if (!validateCardNumber(cardNumber)) return "Invalid card number";
    if (isTestCardNumber(cardNumber))
      return "Test card numbers are not allowed. Please use a real card.";
    if (!authorizeCredentials?.apiLoginId)
      return "Payment system not initialized. Please reopen this screen and try again.";
    return null;
  };

  // Accept.js credentials for the booking's location — fetched as soon as the
  // card method is active, exactly like the web `initializeAuthorizeNet`.
  useEffect(() => {
    if (paymentMethod !== "authorize.net" || effectiveLocationId == null) return;
    const token = getToken();
    if (!token) return;
    const controller = new AbortController();
    fetchAuthorizeNetPublicKey(token, effectiveLocationId, controller.signal)
      .then((creds) => {
        setAuthorizeCredentials(creds.apiLoginId ? creds : null);
        setAuthorizeUnavailable(!creds.apiLoginId);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setAuthorizeCredentials(null);
        setAuthorizeUnavailable(true);
      });
    return () => controller.abort();
  }, [paymentMethod, effectiveLocationId]);

  // ---- Calendar cells -----------------------------------------------------
  const today = todayKey();
  const cells = useMemo(() => {
    const y = anchor.getFullYear();
    const m = anchor.getMonth();
    const firstWeekday = new Date(y, m, 1).getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const out: { key: string | null; day: number; bookable: boolean }[] = [];
    for (let i = 0; i < firstWeekday; i++)
      out.push({ key: null, day: 0, bookable: false });
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${y}-${pad2(m + 1)}-${pad2(d)}`;
      // Flexible: every date is selectable (past dates allowed). Standard:
      // must satisfy the package's availability rules and not be in the past.
      // A custom package has no schedule: any day from today (web: "Today or a
      // future date"), or any day at all in Flexible mode.
      const bookable =
        bookingMode === "flexible"
          ? true
          : isCustom
            ? key >= today
            : isDateBookable(schedules, new Date(y, m, d)) && key >= today;
      out.push({ key, day: d, bookable });
    }
    while (out.length % 7 !== 0)
      out.push({ key: null, day: 0, bookable: false });
    return out;
  }, [anchor, schedules, bookingMode, today, isCustom]);

  const stepMonth = (dir: number) => {
    const next = new Date(anchor);
    next.setMonth(anchor.getMonth() + dir);
    setAnchor(next);
  };

  const genderOptions: { label: string; value: "male" | "female" | "other" }[] = [
    { label: "Male", value: "male" },
    { label: "Female", value: "female" },
    { label: "Other", value: "other" },
  ];

  const hasExtras =
    !!pkg && (pkg.addOns.length > 0 || pkg.attractions.length > 0);

  // Time is set differently per mode: standard picks a slot (auto-assigns a
  // room), flexible accepts a free HH:MM entry.
  const canSubmit =
    customerName.trim().length > 0 &&
    email.trim().length > 0 &&
    !!scheduledDate &&
    /^\d{2}:\d{2}$/.test(scheduledTime) &&
    (isCustom
      ? effectiveLocationId != null
      : !!pkg && participants >= 1);

  const handleSubmit = async () => {
    if (submitLockRef.current || (!pkg && !isCustom)) return;
    const selectedPackage = pkg;
    if (!canSubmit) {
      Alert.alert(
        "Incomplete booking",
        isCustom && effectiveLocationId == null
          ? CUSTOM_PACKAGE_MESSAGES.locationRequired
          : "Enter the customer name, email, and a valid date and time.",
      );
      return;
    }
    if (isCustom) {
      // Every field the server checks, checked here first (web parity).
      const problem = Object.values(customErrors)[0] ?? customDateError;
      if (problem) {
        setCustomShowErrors(true);
        Alert.alert("Check the custom package", problem);
        return;
      }
      // never an empty set, never a space an authoritative list no longer offers (spec 006 F1)
      const spaceProblem = selectionBlocker(customRoomIds, customSpaceFlags);
      if (spaceProblem) {
        setCustomShowErrors(true);
        Alert.alert("Space Selection", spaceProblem);
        return;
      }
    } else {
      // Backstop for the disabled button: never charge on an unchecked special.
      if (specialBlocker) {
        Alert.alert("Special price", specialBlocker);
        return;
      }
      // Only Flexible mode offers a space picker — Standard takes its room from
      // the chosen slot, so requiring one there would block slots that carry none.
      if (bookingMode === "flexible" && pkg && pkg.rooms.length > 0 && selectedRoomId == null) {
        Alert.alert("Select a space", "Please select a space for this booking.");
        return;
      }
    }
    if (effectiveLocationId == null) {
      Alert.alert("Missing location", "Could not determine the booking location.");
      return;
    }
    // A Receipt Number the server would refuse is caught before the booking is
    // created; a hidden one (another method, nothing paid) is never sent.
    const receiptShown = paymentMethod === "in-store" && finalAmountPaid > 0;
    const receiptCheck = checkReceiptNumber(receiptShown ? receiptInput : "");
    if (!receiptCheck.ok) {
      Alert.alert("Receipt Number too long", receiptNumberError(receiptInput) ?? "");
      return;
    }
    const token = getToken();
    if (!token) {
      Alert.alert("Not authenticated", "Please sign in again.");
      return;
    }
    const now = Date.now();
    if (now - lastSubmitAtRef.current < 3000) return;
    lastSubmitAtRef.current = now;

    if (chargesCard) {
      const reason = cardPreflightError();
      if (reason) {
        setPaymentError(reason);
        Alert.alert("Check card details", reason);
        return;
      }
      setPaymentError("");
    }

    submitLockRef.current = true;
    setSubmitting(true);
    setIsProcessingPayment(chargesCard);
    /** The request fingerprint this submission sends (checkout key and approval binding). */
    let attempt = "";
    try {
      let bookingInput: CreateBookingInput;
      /** What is collected now: recorded in-store, or charged to the card. */
      let paidNow: number;
      let chargeOrderId: string;
      let chargeDescription: string;

      if (isCustom) {
        const additionalAddons = customCatalogLines.map((l) => ({
          addon_id: l.addOn.id,
          quantity: l.quantity,
          price_at_booking: l.addOn.price,
        }));
        paidNow =
          paymentMethod === "paylater"
            ? 0
            : amountPaidOverride
              ? Math.max(0, Number(amountPaidOverride) || 0)
              : customTotal;
        const customPackage = customPackagePayload(customTerms);
        const appliedFees = toAppliedFees(customQuote);
        const participantsCount = Number(customParticipants);

        // a retry with different terms or spaces is a new checkout, as for packages (R1)
        attempt = attemptFingerprint();
        keyForAttempt(token, attempt);

        // the request is built by a tested helper (lib/bookings/customBooking): one space is
        // exactly the earlier request, several add `room_ids` in the order chosen
        bookingInput = customBookingRequest({
          overrideToken: approvalFor(approvalRef.current, attempt),
          checkoutKey: checkoutKeyRef.current,
          guest: {
            name: customerName,
            email,
            phone,
            address,
            city,
            state: stateField,
            zip,
            country,
          },
          locationId: effectiveLocationId,
          customPackage,
          spaces: customRoomIds,
          date: scheduledDate,
          time: scheduledTime,
          participants: participantsCount,
          total: customTotal,
          amountPaid: paidNow,
          paymentMethod,
          status,
          flexible: bookingMode === "flexible",
          notes,
          additionalAddons,
          createdBy: user?.id,
          guestOfHonor: { name: gohName, age: gohAge, gender: gohGender },
          sendEmailToStaff,
          appliedFees,
          sendEmail,
        });
        chargeOrderId = `C${effectiveLocationId}-${String(Date.now()).slice(-8)}`;
        chargeDescription = `Manual Booking: ${customTerms.name.trim()}`;
      } else {
      const pkg = selectedPackage!;
      const additionalAddons = pkg.addOns
        .filter((a) => (addonQty[a.id] ?? 0) > 0)
        .map((a) => ({
          addon_id: a.id,
          quantity: addonQty[a.id],
          price_at_booking: a.price,
        }));
      const additionalAttractions = pkg.attractions
        .filter((a) => (attractionQty[a.id] ?? 0) > 0)
        .map((a) => ({
          attraction_id: a.id,
          quantity: attractionQty[a.id],
          price_at_booking: a.price,
        }));

      // Resolve pricing fresh, right now — `finalTotal`/`discount` can still
      // reflect the 300ms-debounced fee/special-pricing effect from before the
      // latest participants/add-on/attraction change. `subtotal` itself is
      // synchronous, so it already reflects current inputs. An explicit staff
      // override still wins outright, exactly as before.
      const freshPricing = await resolveFreshPricing({
        token,
        entityType: "package",
        entityId: pkg.id,
        basePrice: subtotal,
        specialPricingBasePrice: pkg.price,
        specialQuantity,
        locationId: effectiveLocationId,
        date: scheduledDate,
        time: hhmm(scheduledTime) || undefined,
      });
      const freshFeeBreakdown = freshPricing?.feeBreakdown ?? feeBreakdown;
      const freshFeeTotal = freshFeeBreakdown ? freshFeeBreakdown.total : subtotal;
      const freshSpecial = freshPricing?.specialPricing ?? special;
      const freshDiscount = freshSpecial?.has_special_pricing
        ? freshSpecial.total_discount
        : 0;
      const freshFinalTotal = totalAmountOverride
        ? Math.max(0, Number(totalAmountOverride) || 0)
        : Math.max(0, freshFeeTotal - freshDiscount);
      const freshFinalAmountPaid =
        paymentMethod === "paylater"
          ? 0
          : amountPaidOverride
            ? Math.max(0, Number(amountPaidOverride) || 0)
            : freshFinalTotal;
      const freshPaymentStatus = derivePaymentStatus(
        freshFinalAmountPaid,
        freshFinalTotal,
      );

      // a retry for a different package, time, space or party size is a new
      // checkout: keeping the old key would be told the earlier booking went through
      attempt = attemptFingerprint();
      keyForAttempt(token, attempt);

      bookingInput = {
        overlap_override_token: approvalFor(approvalRef.current, attempt) ?? undefined,
        checkout_key: checkoutKeyRef.current,
        guest_name: customerName.trim(),
        guest_email: email.trim() || undefined,
        guest_phone: phone.trim() || undefined,
        guest_address: address.trim() || undefined,
        guest_city: city.trim() || undefined,
        guest_state: stateField.trim() || undefined,
        guest_zip: zip.trim() || undefined,
        guest_country: country.trim() || undefined,
        location_id: effectiveLocationId,
        package_id: pkg.id,
        room_id: selectedRoomId ?? undefined,
        type: "package",
        booking_date: scheduledDate,
        booking_time: scheduledTime,
        participants,
        duration: pkg.duration,
        duration_unit: pkg.durationUnit,
        total_amount: freshFinalTotal,
        amount_paid: freshFinalAmountPaid,
        payment_method: paymentMethod,
        status,
        payment_status: paymentMethod === "paylater" ? "pending" : freshPaymentStatus,
        is_manual_entry: true,
        skip_date_validation: bookingMode === "flexible",
        notes: notes.trim() || undefined,
        additional_addons: additionalAddons.length ? additionalAddons : undefined,
        additional_attractions: additionalAttractions.length
          ? additionalAttractions
          : undefined,
        created_by: user?.id,
        guest_of_honor_name:
          pkg.hasGuestOfHonor && gohName.trim() ? gohName.trim() : undefined,
        guest_of_honor_age:
          pkg.hasGuestOfHonor && gohAge.trim() ? Number(gohAge) : undefined,
        guest_of_honor_gender:
          pkg.hasGuestOfHonor && gohGender ? gohGender : undefined,
        sent_email_to_staff: sendEmailToStaff,
        applied_fees: buildAppliedFees(freshFeeBreakdown).length
          ? buildAppliedFees(freshFeeBreakdown)
          : null,
        discount_amount: freshDiscount > 0 ? freshDiscount : undefined,
        applied_discounts: buildAppliedDiscounts(freshSpecial).length
          ? buildAppliedDiscounts(freshSpecial)
          : null,
        send_email: sendEmail,
      };
      paidNow = freshFinalAmountPaid;
      chargeOrderId = `P${pkg.id}-${String(Date.now()).slice(-8)}`;
      chargeDescription = `Manual Booking: ${pkg.name}`;
      }

      // Every create goes through the session's attempt guard (spec 006 F2): one at a time, and
      // an earlier create whose outcome is unknown must be acknowledged before another goes.
      const unresolved = unresolvedAttemptsFor(token, CREATE_ATTEMPT_KEY);
      if (unresolved.length > 0 && !(await confirmUnresolvedAttempt(unresolvedCreatePrompt(unresolved)))) {
        return;
      }
      // the spaces this request asks for, as sent (V1)
      const sentSpaces = isCustom ? [...customRoomIds] : [];
      const sentApproval = bookingInput.overlap_override_token != null;
      const sentInput = bookingInput;
      const run = await runBookingAttempt({
        owner: token,
        key: CREATE_ATTEMPT_KEY,
        fingerprint: fingerprintHash(attempt),
        checkoutKey: sentInput.checkout_key ?? null,
        acknowledged: unresolved.length > 0,
        summary: `${scheduledDate} ${scheduledTime}${
          isCustom ? `, ${customRoomIds.length} space${customRoomIds.length === 1 ? "" : "s"}` : ""
        }`,
        perform: async (): Promise<{ outcome: CreateOutcome; body?: unknown; error?: unknown }> => {
          try {
            const reply = await createBookingWithOutcome(token, sentInput);
            return { outcome: classifyCreateReply(reply), body: reply.body };
          } catch (error) {
            const failure =
              error instanceof ApiError ? { status: error.status, body: error.status === 0 ? undefined : error.body } : null;
            return { outcome: classifyCreateFailure(failure), error };
          }
        },
        resolutionOf: ({ outcome }) =>
          outcome.kind === "created"
            ? "confirmed"
            : outcome.kind === "existing" || outcome.kind === "alreadyBooked"
              ? "identified"
              : outcome.kind === "unknown"
                ? "unknown"
                : "other",
        isOwnerCurrent: () => getToken() === token,
      });
      // one approval, one request: the server spends the token whatever the answer
      if (sentApproval) approvalRef.current = null;

      if (run.kind === "stale") return; // signed out or switched account meanwhile
      if (run.kind === "blocked") {
        Alert.alert("Booking in progress", "This booking is already being saved. Wait for it to finish.");
        return;
      }
      if (run.kind === "needsAcknowledgement") {
        const notice = unresolvedCreatePrompt(run.attempts);
        Alert.alert(notice.title, notice.message);
        return;
      }
      const { outcome } = run.result;
      if (outcome.kind === "unknown") {
        // It may have been saved: keep the form and its checkout key, take no payment, and say so.
        markBookingsStale();
        Alert.alert(UNKNOWN_CREATE_NOTICE.title, UNKNOWN_CREATE_NOTICE.message);
        return;
      }
      if (outcome.kind === "alreadyBooked") {
        // The server names the booking this checkout already made — never pay for it again here.
        markBookingsStale();
        const notice = existingBookingNotice(outcome.referenceNumber);
        Alert.alert(notice.title, notice.message);
        return;
      }
      if (outcome.kind === "approvable" || outcome.kind === "refused") {
        // the server refused before saving anything: the existing handlers below explain it
        throw run.result.error;
      }
      if (outcome.kind === "existing") {
        // The server's existing pending booking for this checkout. A booking id alone doesn't
        // prove another card charge or payment record is safe (R2), so none is started here.
        createdBookingFrom(run.result.body);
        approvalRef.current = null;
        setOverrideGate(null);
        checkoutKeyRef.current = newCheckoutKey();
        markBookingsStale();
        const notice = existingBookingNotice(outcome.referenceNumber);
        Alert.alert(notice.title, notice.message, [{ text: "Done", onPress: () => router.back() }]);
        return;
      }

      // A confirmed NEW booking (201).
      const { id, referenceNumber, customerId } = createdBookingFrom(run.result.body);

      // Several spaces: the booking id proves the booking exists, not that every space was
      // reserved (an older server keeps only the first). Unless the reply's own space set is the
      // one asked for, no payment starts and staff check the booking (spec 006 V1).
      if (sentSpaces.length > 1) {
        const check = verifyAssignedSpaces((run.result.body as { data?: unknown } | null)?.data, sentSpaces);
        if (check.kind !== "confirmed") {
          approvalRef.current = null;
          setOverrideGate(null);
          checkoutKeyRef.current = newCheckoutKey();
          markBookingsStale();
          const notice = createdSpacesUnconfirmedNotice(
            referenceNumber ?? `#${id}`,
            sentSpaces.length,
            check.kind === "contradicted" ? check.heldNames : null,
          );
          Alert.alert(notice.title, notice.message, [{ text: "Done", onPress: () => router.back() }]);
          return;
        }
      }

      // Confirmed: the existing payment sequence follows.

      // Record the collected amount as an in-store payment (matches the web). The
      // booking stands whatever happens here — but unlike the web, a payment that
      // was not recorded (or not confirmed) is told to staff, never swallowed.
      let recording: RecordingOutcome | null = null;
      const recordedAmount = paidNow;
      if (recordedAmount > 0 && paymentMethod === "in-store") {
        const externalReference = receiptCheck.value;
        const guarded = await recordPaymentGuarded({
          token,
          payableType: "booking",
          payableId: id,
          amount: recordedAmount,
          receipt: externalReference,
          send: () =>
            recordBookingPayment(token, {
              bookingId: id,
              amount: recordedAmount,
              locationId: effectiveLocationId,
              customerId: customerId ?? null,
              externalReference,
            }),
        });
        // Signed out or switched account while this ran: nothing to tell this session.
        if (guarded.kind === "stale") return;
        recording = createdRecordingOutcome(guarded);
      }

      if (chargesCard) {
        // The web encodes the booking's reference number (not its id) — that is
        // what the check-in scanner reads off a booking QR.
        const qrCode = referenceNumber ? await qr.generate(referenceNumber) : null;

        let response;
        try {
          response = await processCardPayment(
            token,
            {
              cardNumber: cardNumber.replace(/\s/g, ""),
              month: cardMonth,
              year: cardYear,
              cardCode: cardCVV,
            },
            authorizeCredentials!,
            {
              location_id: effectiveLocationId,
              amount: paidNow,
              order_id: chargeOrderId,
              description: chargeDescription,
              customer_id: customerId ?? undefined,
              payable_id: id,
              payable_type: PAYMENT_TYPE.BOOKING,
              send_email: sendEmail,
              qr_code: qrCode ?? undefined,
              customer: {
                first_name: customerName.trim().split(/\s+/)[0] || "",
                last_name:
                  customerName.trim().split(/\s+/).slice(1).join(" ") || "",
                email: email.trim(),
                phone: phone.trim(),
                address: address.trim(),
                city: city.trim(),
                state: stateField.trim(),
                zip: zip.trim(),
                country: country.trim(),
              },
            },
          );
        } catch (payErr) {
          // A lost response can't prove the card wasn't charged, so keep the
          // booking and let staff reconcile rather than risk a double charge.
          if (chargeOutcomeUnknown(payErr)) {
            const message = chargeUnknownMessage("booking", "Bookings");
            markBookingsStale();
            setPaymentError(message);
            Alert.alert("Payment status unknown", message);
            return;
          }
          await rollbackBooking(token, id);
          markBookingsStale();
          setPaymentError(getPaymentErrorMessage(payErr));
          Alert.alert("Payment failed", chargeFailureMessage(payErr, "booking"));
          return;
        }

        if (!response.success) {
          await rollbackBooking(token, id);
          markBookingsStale();
          const message = declineMessage(response.message, "booking");
          setPaymentError(message);
          Alert.alert("Payment declined", message);
          return;
        }
        setPaymentError("");
      }

      // the approval was for this booking, now saved — it must not reach another one
      approvalRef.current = null;
      setOverrideGate(null);
      // this attempt is finished: the next booking from this screen is a new checkout
      checkoutKeyRef.current = newCheckoutKey();

      markBookingsStale();
      // The booking exists; its in-store payment may not be recorded. That is
      // the last thing staff see here, and only "Done" leaves the screen.
      const createdTitle = bookingMode === "standard" ? "Booking created" : "Booking recorded";
      const unrecorded = recording
        ? createdRecordNotice(recording, {
            createdTitle,
            subject: "booking",
            reference: referenceNumber ?? `#${id}`,
            amountText: money(recordedAmount),
          })
        : null;
      const note = recording ? recordedNote(recording) : null;
      Alert.alert(
        unrecorded?.title ?? createdTitle,
        unrecorded?.message ??
          `Reference: ${referenceNumber ?? id}${note ? `\n\n${note}` : ""}`,
        [{ text: "Done", onPress: () => router.back() }],
      );
    } catch (err) {
      // the space is taken: the server saw a conflict this page couldn't, so ask a manager to
      // approve it rather than showing an error staff cannot act on
      const body =
        err instanceof ApiError
          ? (err.body as
              | { requires_override?: boolean; conflicts?: unknown }
              | undefined)
          : undefined;
      if (err instanceof ApiError && err.status === 409 && body?.requires_override) {
        const conflicts = (Array.isArray(body.conflicts) ? body.conflicts : [])
          .filter((c): c is string => typeof c === "string" && c.trim().length > 0)
          .map((reason) => `${reason.charAt(0).toUpperCase()}${reason.slice(1)}.`);
        if (conflicts.length > 0) {
          // bound to the request it was found for, and to this session (F3, R4)
          setOverrideGate({ conflicts, onlineSlotsLost: [], fingerprint: attempt, owner: token });
          return;
        }
      }
      const code =
        err instanceof ApiError
          ? (err.body as { code?: unknown; message?: unknown } | undefined)?.code
          : undefined;
      if (code === CUSTOM_PACKAGE_STAFF_ONLY_CODE) {
        Alert.alert("Booking refused", CUSTOM_PACKAGE_MESSAGES.staffOnly);
        return;
      }
      // The server priced it differently — usually an add-on price changed
      // while the form was open: load the new prices so the total is redone.
      if (code === CUSTOM_PRICE_MISMATCH_CODE) {
        const refreshed = await refreshCustomAddOns();
        Alert.alert(
          "Price changed",
          refreshed
            ? CUSTOM_PACKAGE_MESSAGES.priceChangedRefreshed
            : CUSTOM_PACKAGE_MESSAGES.priceChanged,
        );
        return;
      }
      // The login was not accepted, so the backend-only gate treated this as a guest (web 4d165ce).
      if (isStaffLoginRefusal(err)) {
        Alert.alert("Booking refused", STAFF_LOGIN_REFUSED);
        return;
      }
      Alert.alert(
        "Failed to create booking",
        err instanceof Error ? err.message : "Please try again.",
      );
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
      setIsProcessingPayment(false);
    }
  };

  const statusColor: Record<string, string> = {
    paid: "bg-green-100 text-green-700",
    partial: "bg-amber-100 text-amber-700",
    pending: "bg-red-100 text-red-700",
  };

  return (
    <View className="flex-1 bg-gray-50 dark:bg-black">
      {/* Off-screen QR, mounted only while a receipt QR is being generated. */}
      {qr.node}

      {/* Header */}
      <View
        className="w-full border-b border-gray-100 bg-white px-5 pb-4 dark:border-neutral-800 dark:bg-neutral-900"
        style={{ paddingTop: insets.top + 12 }}
      >
        <View className="flex-row items-center gap-3">
          <Pressable
            onPress={() => router.back()}
            className="rounded-full bg-gray-100 p-2 dark:bg-neutral-800"
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Feather name="chevron-left" size={20} color={headerIcon} />
          </Pressable>
          <View className="flex-1">
            <Text className="text-lg font-bold text-gray-900 dark:text-white">
              Manual Booking
            </Text>
            <Text className="text-xs text-gray-500 dark:text-gray-400">
              {bookingMode === "standard"
                ? "With availability validation"
                : "Flexible mode (past dates allowed)"}
            </Text>
          </View>
        </View>

        {/* Standard / Flexible mode toggle */}
        <View className="flex-row bg-gray-100 dark:bg-neutral-800 rounded-xl p-0.5 mt-3">
          {(
            [
              { v: "standard", label: "Standard", icon: "calendar" as IconName },
              { v: "flexible", label: "Flexible", icon: "clock" as IconName },
            ] as const
          ).map((m) => {
            const active = bookingMode === m.v;
            return (
              <Pressable
                // Key by active so the segment remounts on toggle: css-interop
                // then resolves the shadow/dark CSS variables on a fresh initial
                // render instead of a crash-prone post-mount upgrade warning.
                key={`${m.v}-${active}`}
                onPress={() => {
                  setBookingMode(m.v);
                  resetSchedule();
                }}
                className={`flex-1 flex-row items-center justify-center gap-1.5 py-2 rounded-lg ${
                  active ? "bg-white dark:bg-neutral-900 shadow-sm" : ""
                }`}
              >
                <Feather
                  name={m.icon}
                  size={14}
                  color={active ? PRIMARY : "#6B7280"}
                />
                <Text
                  className={`text-xs font-semibold ${
                    active ? "text-[#0644C7]" : "text-gray-500 dark:text-gray-400"
                  }`}
                >
                  {m.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={Platform.OS === "ios" ? 8 : 0}
      >
        <ScrollView
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            padding: 20,
            paddingBottom: insets.bottom + 24,
          }}
        >
          {/* Location filter (company admin) */}
          {isCompanyAdmin && locationOptions.length > 0 && !pkg && !isCustom && (
            <Section title="Location" subtitle="Narrow the packages to one location">
              <View className="flex-row flex-wrap gap-2">
                {[{ id: "all" as const, name: "All Locations" }, ...locationOptions].map(
                  (o) => {
                    const active =
                      (o.id === "all" && selectedLocationId == null) ||
                      o.id === selectedLocationId;
                    return (
                      <Pressable
                        key={String(o.id)}
                        onPress={() =>
                          setSelectedLocationId(o.id === "all" ? null : o.id)
                        }
                        className={`px-3 py-2 rounded-full border ${
                          active
                            ? "bg-[#0644C7] border-[#0644C7]"
                            : "bg-white dark:bg-neutral-900 border-gray-200 dark:border-neutral-700"
                        }`}
                      >
                        <Text
                          className={`text-xs font-medium ${
                            active ? "text-white" : "text-gray-700 dark:text-gray-200"
                          }`}
                          numberOfLines={1}
                        >
                          {o.name}
                        </Text>
                      </Pressable>
                    );
                  },
                )}
              </View>
            </Section>
          )}

          {/* ============================ SELECT PACKAGE ==================== */}
          {isCustom ? (
            <Section
              title={CUSTOM_PACKAGE_LABEL}
              subtitle="Set up a one-time package for this booking"
              right={
                <Pressable
                  onPress={leaveCustomPackage}
                  className="flex-row items-center gap-1 active:opacity-70"
                  accessibilityRole="button"
                  accessibilityLabel="Change package"
                >
                  <Feather name="arrow-left" size={13} color="#6B7280" />
                  <Text className="text-xs font-medium text-gray-500 dark:text-gray-400">
                    Change
                  </Text>
                </Pressable>
              }
            >
              <CustomPackageTermsFields
                terms={customTerms}
                onChange={updateCustomTerms}
                errorFor={customErrorFor}
                canPickLocation={canPickCustomLocation}
                locationOptions={locationOptions}
                locationId={customBookingLocationId}
                locationName={customLocationName(customBookingLocationId)}
                onPickLocation={pickCustomLocation}
                categories={categories}
                categoriesStatus={categoriesStatus}
                onRetryCategories={() => setCategoriesAttempt((n) => n + 1)}
              />
            </Section>
          ) : (
          <Section
            title={pkg ? "Selected Package" : "Select Package"}
            subtitle={
              pkg ? "Your chosen package" : "Choose a package for this booking"
            }
            right={
              pkg ? (
                <Pressable
                  onPress={changePackage}
                  className="flex-row items-center gap-1 active:opacity-70"
                >
                  <Feather name="arrow-left" size={13} color="#6B7280" />
                  <Text className="text-xs font-medium text-gray-500 dark:text-gray-400">
                    Change
                  </Text>
                </Pressable>
              ) : undefined
            }
          >
            {pkg ? (
              <View className="rounded-xl border border-[#0644C7] bg-[#0644C7]/5 p-3">
                <View className="flex-row items-start justify-between">
                  <View className="flex-1 mr-2">
                    <Text className="text-sm font-semibold text-gray-900 dark:text-white">
                      {pkg.name}
                    </Text>
                    <View className="flex-row flex-wrap gap-1.5 mt-1.5">
                      {!!pkg.category && (
                        <View className="px-1.5 py-0.5 rounded bg-[#0644C7]/10">
                          <Text className="text-[10px] font-medium text-[#0644C7]">
                            {normalizeCategory(pkg.category)}
                          </Text>
                        </View>
                      )}
                      <View className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-neutral-800">
                        <Text className="text-[10px] font-medium text-gray-600 dark:text-gray-300">
                          {durationLabel(pkg)}
                        </Text>
                      </View>
                      {pkg.maxParticipants > 0 && (
                        <View className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-neutral-800">
                          <Text className="text-[10px] font-medium text-gray-600 dark:text-gray-300">
                            Max {pkg.maxParticipants}
                          </Text>
                        </View>
                      )}
                      {pkg.availableOnline === false && (
                        <BackendOnlyBadge size="xs" isActive={pkg.isActive} />
                      )}
                    </View>
                  </View>
                  <View className="items-end">
                    <Text className="text-base font-bold text-[#0644C7]">
                      {money(pkg.price)}
                    </Text>
                    <Text className="text-[10px] text-gray-500">/booking</Text>
                  </View>
                </View>
              </View>
            ) : (
              <>
                <View className="flex-row items-center gap-2 bg-gray-50 dark:bg-neutral-800 px-4 py-3 rounded-xl border border-gray-100 dark:border-neutral-700 mb-3">
                  <Feather name="search" size={16} color="#9CA3AF" />
                  <TextInput
                    value={packageSearch}
                    onChangeText={setPackageSearch}
                    placeholder="Search packages..."
                    placeholderTextColor="#9CA3AF"
                    className="flex-1 text-sm text-gray-900 dark:text-white"
                  />
                </View>

                {/* A one-time package staff fill in themselves (web 5de9d9e). */}
                <Pressable
                  onPress={startCustomPackage}
                  disabled={pickingId != null}
                  className="rounded-xl border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 p-3 mb-2 active:opacity-80"
                  accessibilityRole="button"
                  accessibilityLabel="Custom package. Create a custom booking package"
                >
                  <Text className="text-sm font-semibold uppercase text-gray-900 dark:text-white">
                    {CUSTOM_PACKAGE_LABEL}
                  </Text>
                  <Text className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Create a custom booking package
                  </Text>
                </Pressable>

                {loadingPackages ? (
                  <View className="py-8 items-center">
                    <ActivityIndicator color={PRIMARY} />
                  </View>
                ) : packageItems.length === 0 ? (
                  <Text className="text-sm text-gray-400 dark:text-gray-500 text-center py-6">
                    {packageSearch.trim()
                      ? "No packages match your search."
                      : "No packages found."}
                  </Text>
                ) : (
                  packageItems.map((p) => {
                    const picking = pickingId === p.id;
                    return (
                      <Pressable
                        key={p.id}
                        onPress={() => pickPackage(p)}
                        disabled={pickingId != null}
                        className="rounded-xl border border-gray-100 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3 mb-2 active:opacity-80"
                      >
                        <View className="flex-row items-start justify-between">
                          <View className="flex-1 mr-2">
                            <Text
                              className="text-sm font-semibold text-gray-900 dark:text-white"
                              numberOfLines={1}
                            >
                              {p.name}
                            </Text>
                            {!!p.description && (
                              <Text
                                className="text-xs text-gray-500 dark:text-gray-400 mt-0.5"
                                numberOfLines={2}
                              >
                                {p.description}
                              </Text>
                            )}
                            <View className="flex-row flex-wrap gap-1.5 mt-2">
                              {!!p.category && (
                                <View className="px-1.5 py-0.5 rounded bg-[#0644C7]/10">
                                  <Text className="text-[10px] font-medium text-[#0644C7]">
                                    {normalizeCategory(p.category)}
                                  </Text>
                                </View>
                              )}
                              <View className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-neutral-800">
                                <Text className="text-[10px] font-medium text-gray-600 dark:text-gray-300">
                                  {p.duration}{" "}
                                  {p.durationUnit === "minutes" ? "min" : "hr"}
                                </Text>
                              </View>
                              {p.maxParticipants > 0 && (
                                <View className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-neutral-800">
                                  <Text className="text-[10px] font-medium text-gray-600 dark:text-gray-300">
                                    Max {p.maxParticipants}
                                  </Text>
                                </View>
                              )}
                              {p.availableOnline === false && (
                                <BackendOnlyBadge size="xs" isActive={p.isActive} />
                              )}
                            </View>
                          </View>
                          <View className="items-end">
                            {picking ? (
                              <ActivityIndicator size="small" color={PRIMARY} />
                            ) : (
                              <>
                                <Text className="text-base font-bold text-[#0644C7]">
                                  {money(p.price)}
                                </Text>
                                <Text className="text-[10px] text-gray-500">
                                  {p.pricingType === "per_person" ? "/person" : "/booking"}
                                </Text>
                              </>
                            )}
                          </View>
                        </View>
                      </Pressable>
                    );
                  })
                )}
              </>
            )}
          </Section>
          )}

          {(pkg || isCustom) && (
            <>
              {/* ==================== CUSTOMER & BOOKING DETAILS =========== */}
              <Section
                title="Customer & Booking Details"
                subtitle="Enter customer information and schedule"
              >
                <Text className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">
                  Customer Information
                </Text>
                <FieldLabel>Full Name *</FieldLabel>
                <TextInput
                  value={customerName}
                  onChangeText={setCustomerName}
                  placeholder="John Doe"
                  placeholderTextColor="#9CA3AF"
                  className={inputClass}
                />
                <View className="flex-row gap-3 mt-3">
                  <View className="flex-1">
                    <FieldLabel>Email *</FieldLabel>
                    <TextInput
                      value={email}
                      onChangeText={setEmail}
                      placeholder="john@example.com"
                      placeholderTextColor="#9CA3AF"
                      keyboardType="email-address"
                      autoCapitalize="none"
                      className={inputClass}
                    />
                  </View>
                  <View className="flex-1">
                    <FieldLabel>Phone</FieldLabel>
                    <TextInput
                      value={phone}
                      onChangeText={setPhone}
                      placeholder="+1 (555) 123-4567"
                      placeholderTextColor="#9CA3AF"
                      keyboardType="phone-pad"
                      className={inputClass}
                    />
                  </View>
                </View>
                {/* Below the row rather than inside the half-width Email column,
                    so the chips have the full width to sit on. */}
                <EmailSuggestions value={email} onSelect={setEmail} />
                <View className="mt-3">
                  <FieldLabel>Address (Optional)</FieldLabel>
                  <TextInput
                    value={address}
                    onChangeText={setAddress}
                    placeholder="123 Main St"
                    placeholderTextColor="#9CA3AF"
                    className={inputClass}
                  />
                </View>
                <View className="flex-row gap-3 mt-3">
                  <View className="flex-1">
                    <FieldLabel>City</FieldLabel>
                    <TextInput
                      value={city}
                      onChangeText={setCity}
                      placeholder="New York"
                      placeholderTextColor="#9CA3AF"
                      className={inputClass}
                    />
                  </View>
                  <View className="flex-1">
                    <FieldLabel>State</FieldLabel>
                    <TextInput
                      value={stateField}
                      onChangeText={setStateField}
                      placeholder="NY"
                      placeholderTextColor="#9CA3AF"
                      className={inputClass}
                    />
                  </View>
                </View>
                <View className="flex-row gap-3 mt-3">
                  <View className="flex-1">
                    <FieldLabel>ZIP Code</FieldLabel>
                    <TextInput
                      value={zip}
                      onChangeText={setZip}
                      placeholder="10001"
                      placeholderTextColor="#9CA3AF"
                      keyboardType="number-pad"
                      className={inputClass}
                    />
                  </View>
                  <View className="flex-1">
                    <FieldLabel>Country</FieldLabel>
                    <TextInput
                      value={country}
                      onChangeText={setCountry}
                      placeholder="United States"
                      placeholderTextColor="#9CA3AF"
                      className={inputClass}
                    />
                  </View>
                </View>

                <View className="h-px bg-gray-100 dark:bg-neutral-800 my-4" />

                <Text className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">
                  Select Date & Time
                </Text>

                {/* Calendar */}
                <FieldLabel>Date *</FieldLabel>
                <View className="rounded-2xl border border-gray-100 dark:border-neutral-800 p-3">
                  <View className="flex-row items-center justify-between mb-2">
                    <Pressable
                      onPress={() => stepMonth(-1)}
                      className="w-8 h-8 rounded-full items-center justify-center active:opacity-70"
                    >
                      <Feather name="chevron-left" size={18} color="#6b7280" />
                    </Pressable>
                    <Text className="text-sm font-bold text-gray-900 dark:text-white">
                      {MONTH_NAMES[anchor.getMonth()]} {anchor.getFullYear()}
                    </Text>
                    <Pressable
                      onPress={() => stepMonth(1)}
                      className="w-8 h-8 rounded-full items-center justify-center active:opacity-70"
                    >
                      <Feather name="chevron-right" size={18} color="#6b7280" />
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
                        const selected = cell.key && cell.key === scheduledDate;
                        const disabled = cell.key === null || !cell.bookable;
                        return (
                          <Pressable
                            key={cell.key ?? `pad-${row}-${col}`}
                            disabled={disabled}
                            onPress={() => cell.key && setScheduledDate(cell.key)}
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
                              {/* Deal day (web dealDates "%"); inline colour so the classes never change. */}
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
                  {bookingMode === "flexible" ? (
                    <Text className="text-[10px] text-gray-400 dark:text-gray-500 mt-1 text-center">
                      Past dates allowed
                    </Text>
                  ) : isCustom ? (
                    <Text
                      className={`text-[10px] mt-1 text-center ${
                        customDateError ? "text-red-700" : "text-gray-400 dark:text-gray-500"
                      }`}
                    >
                      {customDateError ?? "Today or a future date"}
                    </Text>
                  ) : null}
                  {!isCustom && !!dealDates && (
                    <View className="flex-row items-center justify-center gap-1.5 mt-1">
                      <Text style={{ fontSize: 10, fontWeight: "700", color: "#059669" }}>%</Text>
                      <Text className="text-[10px] text-gray-500 dark:text-gray-400">
                        Special price
                      </Text>
                    </View>
                  )}
                  {!isCustom && (
                    <SpecialDealNote
                      deals={specialDeals}
                      selectedDate={scheduledDate}
                      applied={!!special?.has_special_pricing}
                      unit={pkg?.pricingType === "per_person" ? "person" : "booking"}
                      checkFailed={specialState === "failed"}
                      onRetry={retrySpecial}
                      className="mt-3"
                    />
                  )}
                </View>

                {/* Time — standard: slot grid; flexible: tap-to-pick time.
                    The `key` remounts this subtree when the mode changes so
                    react-native-css-interop never has to upgrade a View to a
                    Pressable in place (that post-mount upgrade throws while it
                    serializes props for a dev warning). */}
                {/* No usable schedule at this venue → the venue books this
                    package by phone. Flexible mode still records a booking
                    manually, which is what that mode exists for, so the card
                    only replaces the standard-mode picker. */}
                {callToBook && bookingMode === "standard" && (
                  <View className="mt-4">
                    <CallToBookCard
                      venueName={venueName}
                      venuePhone={venuePhone}
                      itemLabel="package"
                      onRequestCall={() => setCallToBookOpen(true)}
                    />
                  </View>
                )}

                {/* A custom package has no slots: its time is always picked by hand. */}
                <View className="mt-4" key={`time-content-${bookingMode}-${isCustom}`}>
                  <FieldLabel>Time *</FieldLabel>
                  {bookingMode === "standard" && !isCustom ? (
                    !scheduledDate ? (
                    <Text className="text-sm text-gray-400 py-2">
                      Pick a date to see available times.
                    </Text>
                  ) : loadingSlots ? (
                    <View className="flex-row items-center gap-2 py-3">
                      <ActivityIndicator size="small" color={PRIMARY} />
                      <Text className="text-sm text-gray-500 dark:text-gray-400">
                        Loading available times…
                      </Text>
                    </View>
                  ) : slots.length > 0 ? (
                    <>
                      <View className="flex-row flex-wrap -mx-1">
                        {slots.map((slot) => {
                          const active =
                            slot.startTime === scheduledTime &&
                            (slot.roomId ?? null) === selectedRoomId;
                          const soldOut = isSoldOut(slot.remainingTickets);
                          return (
                            <View
                              key={`${slot.startTime}-${slot.roomId ?? ""}`}
                              className="w-1/3 px-1 mb-2"
                            >
                              <Pressable
                                onPress={() => {
                                  setScheduledTime(slot.startTime);
                                  setSelectedRoomId(slot.roomId ?? null);
                                }}
                                disabled={soldOut}
                                accessibilityState={{ disabled: soldOut }}
                                className={`rounded-xl border px-2 py-2 ${
                                  soldOut
                                    ? "border-gray-200 dark:border-neutral-800 bg-gray-50 dark:bg-neutral-900 opacity-50"
                                    : active
                                      ? "border-[#0644C7] bg-[#0644C7]/10"
                                      : "border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                                }`}
                              >
                                <Text
                                  className={`text-xs font-semibold ${
                                    soldOut
                                      ? "text-gray-400 dark:text-gray-500"
                                      : active
                                        ? "text-[#0644C7]"
                                        : "text-gray-800 dark:text-gray-200"
                                  }`}
                                >
                                  {to12h(slot.startTime)}
                                </Text>
                                {/* Live seats left in this slot — red when sold
                                    out, amber at 3 or fewer, else emerald
                                    (web ManualBooking). */}
                                {slot.remainingTickets != null && (
                                  <Text
                                    className={`text-[10px] font-semibold ${
                                      soldOut
                                        ? "text-red-600 dark:text-red-400"
                                        : isLowRemaining(slot.remainingTickets)
                                          ? "text-amber-600 dark:text-amber-400"
                                          : "text-emerald-600 dark:text-emerald-400"
                                    }`}
                                  >
                                    {soldOut
                                      ? "Sold out"
                                      : `${slot.remainingTickets} left`}
                                  </Text>
                                )}
                                {!!slot.roomName && (
                                  <Text className="text-[10px] text-gray-400" numberOfLines={1}>
                                    {slot.roomName}
                                  </Text>
                                )}
                              </Pressable>
                            </View>
                          );
                        })}
                      </View>
                      {!!scheduledTime && selectedRoomId != null && (
                        <Text className="text-xs text-[#0644C7] mt-1">
                          ✓ Room auto-assigned
                        </Text>
                      )}
                    </>
                  ) : (
                    <Text className="text-sm text-amber-600 py-2">
                      No available time slots for this date. Try another date.
                    </Text>
                  )
                ) : (
                  <Pressable
                    onPress={() => setTimePickerOpen(true)}
                    className="h-11 flex-row items-center justify-between border border-gray-200 dark:border-neutral-700 rounded-xl px-3 active:opacity-80"
                  >
                    <View className="flex-row items-center gap-2">
                      <Feather name="clock" size={16} color="#9CA3AF" />
                      <Text
                        className={`text-sm ${
                          scheduledTime
                            ? "text-gray-900 dark:text-white"
                            : "text-gray-400"
                        }`}
                      >
                        {scheduledTime ? to12h(scheduledTime) : "Select a time"}
                      </Text>
                    </View>
                    <Feather name="chevron-down" size={16} color="#9ca3af" />
                  </Pressable>
                  )}
                  {!!flexibleClosureWarning && (
                    <Text className="text-[11px] text-amber-700 dark:text-amber-400 mt-1">
                      {flexibleClosureWarning}
                    </Text>
                  )}
                  {!!customClosureWarning && (
                    <Text className="text-[11px] text-amber-700 dark:text-amber-400 mt-1">
                      {customClosureWarning}
                    </Text>
                  )}
                  {isCustom &&
                    !!endTimeText(scheduledDate, scheduledTime, customTerms.durationMinutes) && (
                      <Text className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">
                        {endTimeText(scheduledDate, scheduledTime, customTerms.durationMinutes)}
                      </Text>
                    )}
                </View>

                {/* Participants + Status */}
                <View className="flex-row gap-3 mt-4 items-start">
                  <View className="flex-1">
                    <FieldLabel>Participants *</FieldLabel>
                    {isCustom ? (
                      <>
                        <TextInput
                          value={customParticipants}
                          onChangeText={setCustomParticipants}
                          placeholder={customRange ? String(customRange.min) : ""}
                          placeholderTextColor="#9CA3AF"
                          keyboardType="number-pad"
                          accessibilityLabel="Participants"
                          className={`${inputClass} ${
                            customErrorFor("participants", customParticipants) ? "border-red-500" : ""
                          }`}
                        />
                        <Text className="text-[10px] text-gray-500 mt-1">
                          {participantsHint(customTerms.minGuests, customTerms.maxGuests)}
                        </Text>
                      </>
                    ) : pkg ? (
                      <>
                        <View className="h-11 flex-row items-center justify-between border border-gray-200 dark:border-neutral-700 rounded-xl px-3">
                          <Stepper
                            value={participants}
                            onChange={(n) => setParticipants(clampParticipants(n, pkg))}
                            min={participantMin(pkg)}
                            max={participantMax(pkg) ?? 99}
                          />
                        </View>
                        <Text className="text-[10px] text-gray-500 mt-1">
                          {participantLimitsLabel(pkg)}
                        </Text>
                      </>
                    ) : null}
                  </View>
                  <View className="flex-1">
                    <FieldLabel>Status *</FieldLabel>
                    <Pressable
                      onPress={() => setStatusPickerOpen(true)}
                      className="h-11 flex-row items-center justify-between border border-gray-200 dark:border-neutral-700 rounded-xl px-3 active:opacity-80"
                    >
                      <Text className="text-sm text-gray-900 dark:text-white">
                        {STATUS_OPTIONS.find((o) => o.value === status)?.label}
                      </Text>
                      <Feather name="chevron-down" size={16} color="#9ca3af" />
                    </Pressable>
                  </View>
                </View>
                {isCustom && !!customErrorFor("participants", customParticipants) && (
                  <Text className="text-xs text-red-700 dark:text-red-400 mt-1">
                    {customErrorFor("participants", customParticipants)}
                  </Text>
                )}

                {/* Space Selection for a custom package: any space at its
                    location, in both modes (the server requires one). */}
                {isCustom && (
                  <CustomSpacePicker
                    locationId={customBookingLocationId}
                    rooms={customRooms}
                    status={customRoomsStatus}
                    selectedRoomIds={customRoomIds}
                    flags={customSpaceFlags}
                    onToggle={toggleCustomSpace}
                    resetNotice={spaceResetNotice}
                    onRetry={() => setCustomRoomsAttempt((n) => n + 1)}
                    newSpaceName={newSpaceName}
                    onNewSpaceName={setNewSpaceName}
                    onAddSpace={addSpace}
                    creating={creatingSpace}
                    error={customErrorFor("room")}
                  />
                )}

                {/* Space Selection — Flexible only. Standard mode gets its room
                    from the chosen time slot, so picking one by hand would
                    fight the auto-assignment. */}
                {!isCustom && pkg && bookingMode === "flexible" && pkg.rooms.length > 0 && (
                  <View className="mt-4 pt-4 border-t border-gray-100 dark:border-neutral-800">
                    <Text className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-700 dark:text-gray-300">
                      Space Selection *
                    </Text>
                    <View className="flex-row flex-wrap gap-1.5">
                      {sortRoomsNumerically(pkg.rooms).map((room) => {
                        const active = selectedRoomId === room.id;
                        return (
                          <Pressable
                            key={room.id}
                            onPress={() => setSelectedRoomId(room.id)}
                            className={`rounded-lg border px-3 py-2 active:opacity-80 ${
                              active
                                ? "border-[#0644C7] bg-[#0644C7]"
                                : "border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                            }`}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                          >
                            <Text
                              className={`text-sm ${
                                active
                                  ? "font-semibold text-white"
                                  : "text-gray-800 dark:text-gray-200"
                              }`}
                            >
                              {room.name}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <View className="mt-2 flex-row items-center gap-2">
                      <TextInput
                        value={newSpaceName}
                        onChangeText={setNewSpaceName}
                        placeholder="Type new Space name"
                        placeholderTextColor="#9CA3AF"
                        className={`flex-1 ${inputClass}`}
                        editable={!creatingSpace}
                        returnKeyType="done"
                        onSubmitEditing={addSpace}
                      />
                      <Pressable
                        onPress={addSpace}
                        disabled={!newSpaceName.trim() || creatingSpace}
                        className="w-11 h-11 items-center justify-center rounded-xl active:opacity-80"
                        accessibilityRole="button"
                        accessibilityLabel="Add space"
                      >
                        {creatingSpace ? (
                          <ActivityIndicator size="small" color={PRIMARY} />
                        ) : (
                          <Feather
                            name="plus"
                            size={20}
                            color={newSpaceName.trim() ? PRIMARY : "#D1D5DB"}
                          />
                        )}
                      </Pressable>
                    </View>
                  </View>
                )}
              </Section>

              {/* ==================== ADD-ONS & ATTRACTIONS =============== */}
              {isCustom && (
                <Section
                  title="Add-ons & Attractions"
                  subtitle="Optional extras"
                  right={
                    <Pressable
                      onPress={addOneTimeAddOn}
                      disabled={
                        customTerms.oneTimeAddOns.length >= CUSTOM_PACKAGE_LIMITS.oneTimeAddOnsMax
                      }
                      className={SMALL_BUTTON}
                      accessibilityRole="button"
                    >
                      <Text className="text-xs font-medium text-gray-700 dark:text-gray-200">
                        + Add One-Time Add-on
                      </Text>
                    </Pressable>
                  }
                >
                  <OneTimeAddOnRows
                    rows={customTerms.oneTimeAddOns}
                    errorFor={customErrorFor}
                    onUpdate={updateOneTimeAddOn}
                    onRemove={removeOneTimeAddOn}
                  />
                  {customAddOnsStatus === "loading" && (
                    <View className="flex-row items-center gap-2">
                      <ActivityIndicator size="small" color={PRIMARY} />
                      <Text className="text-xs text-gray-500 dark:text-gray-400">
                        Loading add-ons...
                      </Text>
                    </View>
                  )}
                  {customAddOnsStatus === "error" && (
                    <View className="flex-row flex-wrap items-center gap-2">
                      <Text className="text-xs text-red-700 dark:text-red-400">
                        Add-ons could not be loaded.
                      </Text>
                      <Pressable
                        onPress={() => setCustomAddOnsAttempt((n) => n + 1)}
                        className={SMALL_BUTTON}
                        accessibilityRole="button"
                      >
                        <Text className="text-xs font-medium text-gray-700 dark:text-gray-200">
                          Retry
                        </Text>
                      </Pressable>
                    </View>
                  )}
                  {customAddOnsStatus === "ready" && customAddOns.length > 0 && (
                    <View className="flex-row flex-wrap justify-between">
                      {customAddOns.map((a) => {
                        const minQty = getAddOnMinQuantity(a, null);
                        const quantityError = customErrors[catalogErrorKey(a.id)];
                        return (
                          <ExtraCard
                            key={`custom-addon-${a.id}`}
                            name={a.name}
                            image={a.image}
                            price={a.price}
                            unitLabel="/unit"
                            note={quantityError ?? (minQty > 1 ? `Min ${minQty}` : null)}
                            noteTone={quantityError ? "required" : "muted"}
                            qty={customAddOnQty[a.id] ?? 0}
                            min={0}
                            max={a.maxQuantity ?? CUSTOM_PACKAGE_LIMITS.catalogQuantityMax}
                            onChange={(n) => setCustomAddOnQtyFor(a, n)}
                          />
                        );
                      })}
                      {customAddOns.length % 2 === 1 && <View className="w-[48%]" />}
                    </View>
                  )}
                </Section>
              )}

              {!isCustom && pkg && hasExtras && (
                <Section title="Add-ons & Attractions" subtitle="Optional extras">
                  <View className="flex-row flex-wrap justify-between">
                    {pkg.addOns.map((a) => {
                      const forced = isForceAddOn(a, pkg.id);
                      const minQty = forced
                        ? Math.max(1, getAddOnMinQuantity(a, pkg.id))
                        : getAddOnMinQuantity(a, pkg.id);
                      const maxQty = a.maxQuantity ?? DEFAULT_MAX_QUANTITY;
                      const qty = addonQty[a.id] ?? 0;
                      return (
                        <ExtraCard
                          key={`addon-${a.id}`}
                          name={a.name}
                          image={a.image}
                          price={a.price}
                          unitLabel={
                            a.pricingType === "per_person" ? "/person" : "/unit"
                          }
                          note={
                            forced
                              ? `Required · min ${minQty}`
                              : minQty > 1
                                ? `Min ${minQty}`
                                : null
                          }
                          noteTone={forced ? "required" : "muted"}
                          qty={qty}
                          // A forced add-on can never be stepped down to zero.
                          min={forced ? minQty : 0}
                          max={maxQty}
                          onChange={(n) => setAddonQtyFor(a, n)}
                        />
                      );
                    })}

                    {pkg.attractions.map((a) => {
                      const minQty = a.minQuantity ?? 0;
                      const maxQty = a.maxQuantity ?? DEFAULT_MAX_QUANTITY;
                      const parts: string[] = [];
                      if (minQty > 1) parts.push(`Min: ${minQty}`);
                      if (maxQty < DEFAULT_MAX_QUANTITY)
                        parts.push(`Max: ${maxQty}`);
                      return (
                        <ExtraCard
                          key={`attraction-${a.id}`}
                          name={a.name}
                          image={a.image}
                          price={a.price}
                          unitLabel={
                            a.pricingType === "per_person" ? "/person" : "/unit"
                          }
                          note={parts.length ? parts.join(" • ") : null}
                          qty={attractionQty[a.id] ?? 0}
                          min={0}
                          max={maxQty}
                          onChange={(n) => setAttractionQtyFor(a, n)}
                        />
                      );
                    })}

                    {/* Keeps a lone trailing card in the left column. */}
                    {(pkg.addOns.length + pkg.attractions.length) % 2 === 1 && (
                      <View className="w-[48%]" />
                    )}
                  </View>
                </Section>
              )}

              {/* ==================== PAYMENT DETAILS ===================== */}
              {isCustom && (
                <CustomPackageSummaryCard
                  name={customTerms.name.trim() || CUSTOM_PACKAGE_LABEL}
                  category={customTerms.category}
                  duration={durationText(customTerms.durationMinutes)}
                  capacity={capacityText(customTerms.minGuests, customTerms.maxGuests)}
                  endsAt={endTimeText(scheduledDate, scheduledTime, customTerms.durationMinutes)}
                />
              )}
              <Section title="Payment Details">
                {isCustom ? (
                  <CustomPricingFields
                    terms={customTerms}
                    onChange={updateCustomTerms}
                    errorFor={customErrorFor}
                    onAddFee={addCustomFee}
                    onUpdateFee={updateCustomFee}
                    onRemoveFee={removeCustomFee}
                    quote={customQuote}
                    participants={customParticipants}
                    hasPackagePrice={customHasPackagePrice}
                    hasAddOnLines={customHasAddOnLines}
                    hasEstimate={customHasEstimate}
                    totalError={customErrorFor("total")}
                  />
                ) : pkg ? (
                <>
                {/* Price breakdown */}
                <View className="gap-1.5">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs text-gray-600 dark:text-gray-300">
                      {isPerPlayerPackage
                        ? `Package (${participants} × ${money(pkg.price)} per ${participantLabelFor(pkg.participantLabel)})`
                        : `Package (base price, up to ${pkg.minParticipants || 1})`}
                    </Text>
                    <Text className="text-xs font-medium text-gray-900 dark:text-white">
                      {money(isPerPlayerPackage ? pkg.price * participants : pkg.price)}
                    </Text>
                  </View>
                  {!isPerPlayerPackage &&
                    participants > (pkg.minParticipants || 1) &&
                    pkg.pricePerAdditional > 0 && (
                      <View className="flex-row items-center justify-between">
                        <Text className="text-xs text-amber-700">
                          Additional ({participants - (pkg.minParticipants || 1)} ×{" "}
                          {money(pkg.pricePerAdditional)})
                        </Text>
                        <Text className="text-xs font-medium text-amber-700">
                          {money(
                            (participants - (pkg.minParticipants || 1)) *
                              pkg.pricePerAdditional,
                          )}
                        </Text>
                      </View>
                    )}
                  {pkg.attractions.map((a) => {
                    const qty = attractionQty[a.id] ?? 0;
                    if (qty <= 0) return null;
                    const price =
                      a.pricingType === "per_person"
                        ? a.price * qty * participants
                        : a.price * qty;
                    return (
                      <View
                        key={`sum-attr-${a.id}`}
                        className="flex-row items-center justify-between"
                      >
                        <Text className="text-xs text-gray-600 dark:text-gray-300" numberOfLines={1}>
                          {a.name} ({qty})
                        </Text>
                        <Text className="text-xs font-medium text-gray-900 dark:text-white">
                          {money(price)}
                        </Text>
                      </View>
                    );
                  })}
                  {pkg.addOns.map((a) => {
                    const qty = addonQty[a.id] ?? 0;
                    if (qty <= 0) return null;
                    const price =
                      a.pricingType === "per_person"
                        ? a.price * qty * participants
                        : a.price * qty;
                    return (
                      <View
                        key={`sum-addon-${a.id}`}
                        className="flex-row items-center justify-between"
                      >
                        <Text className="text-xs text-gray-600 dark:text-gray-300" numberOfLines={1}>
                          {a.name} ({qty})
                        </Text>
                        <Text className="text-xs font-medium text-gray-900 dark:text-white">
                          {money(price)}
                        </Text>
                      </View>
                    );
                  })}
                  {!!feeBreakdown?.fees.length &&
                    feeBreakdown.fees.map((f, i) => (
                      <View
                        key={feeRowKey(f, i)}
                        className="flex-row items-center justify-between"
                      >
                        <Text className="text-xs text-gray-500 dark:text-gray-400">
                          {f.fee_label} ({f.fee_application_type})
                        </Text>
                        <Text className="text-xs text-gray-700 dark:text-gray-300">
                          {money(f.fee_amount)}
                        </Text>
                      </View>
                    ))}
                  {discount > 0 && (
                    <View className="flex-row items-center justify-between">
                      <Text className="text-xs text-green-600">Discount</Text>
                      <Text className="text-xs text-green-600">
                        −{money(discount)}
                      </Text>
                    </View>
                  )}
                </View>

                {/* Total */}
                <View className="flex-row items-center justify-between bg-[#0644C7]/5 border border-[#0644C7]/20 rounded-xl px-3 py-3 mt-3">
                  <Text className="text-sm font-medium text-gray-700 dark:text-gray-200">
                    Total
                  </Text>
                  <Text className="text-xl font-bold text-[#0644C7]">
                    {money(displayTotal)}
                  </Text>
                </View>
                </>
                ) : null}

                {/* Method + Status */}
                <View className="flex-row gap-3 mt-4">
                  <View className="flex-1">
                    <FieldLabel>Payment Method</FieldLabel>
                    <View className="flex-row gap-2">
                      {(
                        [
                          { v: "authorize.net", label: "Authorize.Net" },
                          { v: "in-store", label: "In-Store" },
                          { v: "paylater", label: "Pay Later" },
                        ] as const
                      ).map((m) => {
                        const active = paymentMethod === m.v;
                        return (
                          <Pressable
                            key={m.v}
                            onPress={() => {
                              setPaymentMethod(m.v);
                              setPaymentError("");
                            }}
                            className={`h-11 flex-1 items-center justify-center rounded-xl border ${
                              active
                                ? "bg-[#0644C7] border-[#0644C7]"
                                : "bg-white dark:bg-neutral-900 border-gray-200 dark:border-neutral-700"
                            }`}
                          >
                            <Text
                              className={`text-xs font-semibold ${
                                active ? "text-white" : "text-gray-700 dark:text-gray-200"
                              }`}
                            >
                              {m.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </View>

                {paymentMethod === "authorize.net" && (
                  <View className="mt-3 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800/50 p-3">
                    <FieldLabel>Card Details</FieldLabel>

                    {/* Web parity: the "Authorize.Net Not Configured" modal. */}
                    {authorizeUnavailable && (
                      <View className="mb-3 flex-row items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 dark:border-amber-900/40 dark:bg-amber-900/20">
                        <Feather name="alert-triangle" size={13} color="#B45309" />
                        <Text className="flex-1 text-xs text-amber-800 dark:text-amber-300">
                          This location has no active Authorize.Net account, so
                          cards can&apos;t be charged. Use In-Store or Pay Later,
                          or ask an administrator to connect the merchant account.
                        </Text>
                      </View>
                    )}

                    <View
                      className={`h-11 flex-row items-center rounded-xl border px-3 bg-white dark:bg-neutral-900 ${
                        cardNumber && cardValid
                          ? "border-green-400"
                          : cardNumber
                            ? "border-red-400"
                            : "border-gray-200 dark:border-neutral-700"
                      }`}
                    >
                      <TextInput
                        value={cardNumber}
                        onChangeText={(v) => {
                          const formatted = formatCardNumber(v);
                          if (formatted.replace(/\s/g, "").length <= 16) {
                            setCardNumber(formatted);
                            setPaymentError("");
                          }
                        }}
                        placeholder="1234 5678 9012 3456"
                        placeholderTextColor="#9CA3AF"
                        keyboardType="number-pad"
                        maxLength={19}
                        editable={!isProcessingPayment}
                        className="flex-1 py-0 text-sm text-gray-900 dark:text-white"
                      />
                      {!!cardNumber && cardValid && (
                        <Feather name="check-circle" size={15} color="#16A34A" />
                      )}
                    </View>
                    {!!cardNumber && (
                      <Text className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                        {getCardType(cardNumber)}
                      </Text>
                    )}

                    <View className="mt-3 flex-row gap-2">
                      <Pressable
                        onPress={() => setCardExpiryPicker("month")}
                        className="h-11 flex-1 flex-row items-center justify-between rounded-xl border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3"
                      >
                        <Text
                          className={`text-sm ${
                            cardMonth
                              ? "text-gray-900 dark:text-white"
                              : "text-gray-400"
                          }`}
                        >
                          {cardMonth || "MM"}
                        </Text>
                        <Feather name="chevron-down" size={14} color="#9CA3AF" />
                      </Pressable>
                      <Pressable
                        onPress={() => setCardExpiryPicker("year")}
                        className="h-11 flex-1 flex-row items-center justify-between rounded-xl border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3"
                      >
                        <Text
                          className={`text-sm ${
                            cardYear
                              ? "text-gray-900 dark:text-white"
                              : "text-gray-400"
                          }`}
                        >
                          {cardYear || "YYYY"}
                        </Text>
                        <Feather name="chevron-down" size={14} color="#9CA3AF" />
                      </Pressable>
                      <View className="h-11 flex-1 justify-center rounded-xl border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3">
                        <TextInput
                          value={cardCVV}
                          onChangeText={(v) => {
                            const digits = v.replace(/\D/g, "");
                            if (digits.length <= 4) setCardCVV(digits);
                          }}
                          placeholder="CVV"
                          placeholderTextColor="#9CA3AF"
                          keyboardType="number-pad"
                          maxLength={4}
                          editable={!isProcessingPayment}
                          className="py-0 text-sm text-gray-900 dark:text-white"
                        />
                      </View>
                    </View>

                    {!!paymentError && (
                      <View className="mt-3 rounded-lg border border-red-200 bg-red-50 p-2 dark:border-red-900/40 dark:bg-red-900/20">
                        <Text className="text-xs text-red-800 dark:text-red-300">
                          {paymentError}
                        </Text>
                      </View>
                    )}

                    <View className="mt-3 flex-row items-center gap-1.5">
                      <Feather name="lock" size={12} color="#9CA3AF" />
                      <Text className="text-xs text-gray-500 dark:text-gray-400">
                        Secure payment powered by Authorize.Net
                      </Text>
                    </View>
                  </View>
                )}

                {/* Amounts */}
                <View className="flex-row gap-3 mt-3">
                  <View className="flex-1">
                    <FieldLabel>Total Amount</FieldLabel>
                    {isCustom ? (
                      // Worked out from the package above; the server refuses any other.
                      <TextInput
                        value={customHasEstimate ? customTotal.toFixed(2) : ""}
                        editable={false}
                        placeholder="0.00"
                        placeholderTextColor="#9CA3AF"
                        accessibilityLabel="Total amount"
                        className={`${inputClass} bg-gray-50 dark:bg-neutral-800`}
                      />
                    ) : (
                      <TextInput
                        value={totalAmountOverride}
                        onChangeText={setTotalAmountOverride}
                        placeholder={displayTotal.toFixed(2)}
                        placeholderTextColor="#9CA3AF"
                        keyboardType="decimal-pad"
                        className={inputClass}
                      />
                    )}
                  </View>
                  <View className="flex-1">
                    <FieldLabel>Amount Paid</FieldLabel>
                    <TextInput
                      value={amountPaidOverride}
                      onChangeText={setAmountPaidOverride}
                      placeholder={paymentMethod === "paylater" ? "0.00" : "Auto"}
                      placeholderTextColor="#9CA3AF"
                      editable={paymentMethod !== "paylater"}
                      keyboardType="decimal-pad"
                      className={`${inputClass} ${
                        paymentMethod === "paylater" ? "opacity-50" : ""
                      }`}
                    />
                    {isCustom && !!customErrorFor("amountPaid", amountPaidOverride) && (
                      <Text className="text-xs text-red-700 dark:text-red-400 mt-1">
                        {customErrorFor("amountPaid", amountPaidOverride)}
                      </Text>
                    )}
                  </View>
                </View>

                {/* Receipt Number — only for an in-store payment that is recorded. */}
                {paymentMethod === "in-store" && finalAmountPaid > 0 && (
                  <ReceiptNumberField
                    value={receiptInput}
                    onChangeText={setReceiptInput}
                    editable={!submitting}
                    className="mt-3"
                  />
                )}

                {/* Payment status */}
                <View className="mt-3">
                  <FieldLabel>Payment Status</FieldLabel>
                  <View
                    className={`items-center py-2 rounded-xl ${
                      statusColor[paymentStatus].split(" ")[0]
                    }`}
                  >
                    <Text
                      className={`text-sm font-semibold ${
                        statusColor[paymentStatus].split(" ")[1]
                      }`}
                    >
                      {capitalize(paymentStatus)}
                    </Text>
                  </View>
                  {balance > 0 && (
                    <Text className="text-xs text-amber-600 mt-1">
                      Balance due: {money(balance)}
                    </Text>
                  )}
                </View>

                {/* Notes */}
                <View className="mt-3">
                  <FieldLabel>Notes</FieldLabel>
                  <TextInput
                    value={notes}
                    onChangeText={setNotes}
                    placeholder="Additional notes..."
                    placeholderTextColor="#9CA3AF"
                    multiline
                    textAlignVertical="top"
                    className={textAreaClass}
                  />
                </View>

                {/* Guest of honor — always offered on a custom package (web parity). */}
                {(isCustom || pkg?.hasGuestOfHonor) && (
                  <View className="mt-4 pt-4 border-t border-gray-100 dark:border-neutral-800">
                    <Text className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">
                      Guest of Honor
                    </Text>
                    <FieldLabel>Name</FieldLabel>
                    <TextInput
                      value={gohName}
                      onChangeText={setGohName}
                      placeholder="Name"
                      placeholderTextColor="#9CA3AF"
                      className={inputClass}
                    />
                    <View className="flex-row gap-3 mt-3">
                      <View className="flex-1">
                        <FieldLabel>Age</FieldLabel>
                        <TextInput
                          value={gohAge}
                          onChangeText={setGohAge}
                          placeholder="Age"
                          placeholderTextColor="#9CA3AF"
                          keyboardType="number-pad"
                          className={inputClass}
                        />
                      </View>
                      <View className="flex-1">
                        <FieldLabel>Gender</FieldLabel>
                        <View className="flex-row gap-1.5">
                          {genderOptions.map((g) => {
                            const active = gohGender === g.value;
                            return (
                              <Pressable
                                key={g.value}
                                onPress={() =>
                                  setGohGender(active ? "" : g.value)
                                }
                                className={`h-11 flex-1 items-center justify-center rounded-xl border ${
                                  active
                                    ? "bg-[#0644C7] border-[#0644C7]"
                                    : "bg-white dark:bg-neutral-900 border-gray-200 dark:border-neutral-700"
                                }`}
                              >
                                <Text
                                  className={`text-[11px] font-medium ${
                                    active
                                      ? "text-white"
                                      : "text-gray-700 dark:text-gray-200"
                                  }`}
                                >
                                  {g.label}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                    </View>
                  </View>
                )}
              </Section>

              {/* ==================== NOTIFICATIONS ======================= */}
              <Section title="Notifications">
                <View className="flex-row items-center justify-between py-1">
                  <Text className="text-sm text-gray-700 dark:text-gray-200 flex-1 mr-3">
                    Send confirmation email to customer
                  </Text>
                  <Switch
                    value={sendEmail}
                    onValueChange={setSendEmail}
                    trackColor={{ true: PRIMARY }}
                  />
                </View>
                <View className="flex-row items-center justify-between py-1 mt-1">
                  <Text className="text-sm text-gray-700 dark:text-gray-200 flex-1 mr-3">
                    Send notification to staff
                  </Text>
                  <Switch
                    value={sendEmailToStaff}
                    onValueChange={setSendEmailToStaff}
                    trackColor={{ true: PRIMARY }}
                  />
                </View>
              </Section>
            </>
          )}
        </ScrollView>

        {/* Sticky footer */}
        {pkg && specialState === "failed" && (
          <View className="bg-white dark:bg-neutral-900 px-5 pt-3">
            <SpecialCheckAlert failed onRetry={retrySpecial} />
          </View>
        )}
        {(pkg || isCustom) && (
          <View
            className="flex-row gap-3 border-t border-gray-100 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-5 pt-3"
            style={{ paddingBottom: insets.bottom + 12 + updateNoticeInset }}
          >
            <Pressable
              onPress={() => router.back()}
              disabled={submitting}
              className="flex-1 py-3.5 rounded-xl border border-gray-300 dark:border-neutral-600 items-center active:opacity-80"
            >
              <Text className="text-sm font-semibold text-gray-700 dark:text-gray-200">
                Cancel
              </Text>
            </Pressable>
            {callToBook && bookingMode === "standard" ? (
              <View className="flex-[1.4] py-3.5 rounded-xl border border-teal-200 dark:border-teal-900/40 bg-teal-50 dark:bg-teal-900/20 items-center justify-center px-2">
                <Text className="text-[11px] font-semibold text-teal-800 dark:text-teal-300 text-center">
                  Booked by phone — or switch to Flexible to record it
                </Text>
              </View>
            ) : (
            <Pressable
              onPress={handleSubmit}
              disabled={submitDisabled || !canSubmit}
              className={`flex-[1.4] py-3.5 rounded-xl bg-[#0644C7] items-center flex-row justify-center gap-2 active:opacity-90 ${
                submitDisabled || !canSubmit ? "opacity-50" : ""
              }`}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Feather name="save" size={16} color="#FFFFFF" />
                  <Text className="text-sm font-semibold text-white">
                    {bookingMode === "standard"
                      ? "Create Booking"
                      : "Record Booking"}
                  </Text>
                </>
              )}
            </Pressable>
            )}
          </View>
        )}
      </KeyboardAvoidingView>

      {/* Status picker overlay */}
      {statusPickerOpen && (
        <View style={StyleSheet.absoluteFill} className="justify-end">
          <Pressable
            style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(20,20,20,0.5)" }]}
            onPress={() => setStatusPickerOpen(false)}
          />
          <View
            className="bg-white dark:bg-neutral-900 rounded-t-3xl"
            style={{ paddingBottom: insets.bottom + 8 }}
          >
            <View className="w-10 h-1 rounded-full bg-gray-300 self-center mt-3 mb-1" />
            <Text className="text-base font-bold text-gray-900 dark:text-white px-5 pt-3 pb-2">
              Status
            </Text>
            {STATUS_OPTIONS.map((o) => {
              const active = o.value === status;
              return (
                <Pressable
                  key={o.value}
                  onPress={() => {
                    setStatus(o.value);
                    setStatusPickerOpen(false);
                  }}
                  className="px-5 py-3.5 flex-row items-center justify-between active:bg-gray-50 dark:active:bg-neutral-800"
                >
                  <Text
                    className={`text-sm ${
                      active
                        ? "text-[#0644C7] font-semibold"
                        : "text-gray-700 dark:text-gray-200"
                    }`}
                  >
                    {o.label}
                  </Text>
                  {active && <Feather name="check" size={18} color={PRIMARY} />}
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {/* Time picker overlay (Flexible mode) */}
      {timePickerOpen && (
        <View style={StyleSheet.absoluteFill} className="justify-end">
          <Pressable
            style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(20,20,20,0.5)" }]}
            onPress={() => setTimePickerOpen(false)}
          />
          <View
            className="bg-white dark:bg-neutral-900 rounded-t-3xl max-h-[70%]"
            style={{ paddingBottom: insets.bottom + 8 }}
          >
            <View className="w-10 h-1 rounded-full bg-gray-300 self-center mt-3 mb-1" />
            <Text className="text-base font-bold text-gray-900 dark:text-white px-5 pt-3 pb-2">
              Select Time
            </Text>
            <ScrollView showsVerticalScrollIndicator={false}>
              {TIME_OPTIONS.map((t) => {
                const active = t === scheduledTime;
                return (
                  <Pressable
                    key={t}
                    onPress={() => {
                      setScheduledTime(t);
                      setTimePickerOpen(false);
                    }}
                    className="px-5 py-3.5 flex-row items-center justify-between active:bg-gray-50 dark:active:bg-neutral-800"
                  >
                    <Text
                      className={`text-sm ${
                        active
                          ? "text-[#0644C7] font-semibold"
                          : "text-gray-700 dark:text-gray-200"
                      }`}
                    >
                      {to12h(t)}
                    </Text>
                    {active && <Feather name="check" size={18} color={PRIMARY} />}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      )}

      {/* Card expiry picker — the mobile stand-in for the web's MM / YYYY
          selects, so the same values reach Accept tokenization. */}
      {cardExpiryPicker && (
        <View style={StyleSheet.absoluteFill} className="justify-end">
          <Pressable
            style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(20,20,20,0.5)" }]}
            onPress={() => setCardExpiryPicker(null)}
          />
          <View
            className="bg-white dark:bg-neutral-900 rounded-t-3xl max-h-[70%]"
            style={{ paddingBottom: insets.bottom + 8 }}
          >
            <View className="w-10 h-1 rounded-full bg-gray-300 self-center mt-3 mb-1" />
            <Text className="text-base font-bold text-gray-900 dark:text-white px-5 pt-3 pb-2">
              {cardExpiryPicker === "month" ? "Expiration Month" : "Expiration Year"}
            </Text>
            <ScrollView showsVerticalScrollIndicator={false}>
              {(cardExpiryPicker === "month" ? CARD_MONTHS : cardYears()).map(
                (v) => {
                  const active =
                    v === (cardExpiryPicker === "month" ? cardMonth : cardYear);
                  return (
                    <Pressable
                      key={v}
                      onPress={() => {
                        if (cardExpiryPicker === "month") setCardMonth(v);
                        else setCardYear(v);
                        setPaymentError("");
                        setCardExpiryPicker(null);
                      }}
                      className="px-5 py-3.5 flex-row items-center justify-between active:bg-gray-50 dark:active:bg-neutral-800"
                    >
                      <Text
                        className={`text-sm ${
                          active
                            ? "text-[#0644C7] font-semibold"
                            : "text-gray-700 dark:text-gray-200"
                        }`}
                      >
                        {v}
                      </Text>
                      {active && <Feather name="check" size={18} color={PRIMARY} />}
                    </Pressable>
                  );
                },
              )}
            </ScrollView>
          </View>
        </View>
      )}

      <CallToBookSheet
        visible={callToBookOpen}
        onClose={() => setCallToBookOpen(false)}
        locationId={effectiveLocationId}
        venueName={venueName}
        venuePhone={venuePhone}
        entityType="package"
        entityId={pkg?.id ?? null}
        entityName={pkg?.name ?? null}
        initialName={customerName}
        initialPhone={phone}
        initialEmail={email}
      />

      <OverlapOverrideModal
        visible={!!overrideGate}
        conflicts={overrideGate?.conflicts ?? []}
        onlineSlotsLost={overrideGate?.onlineSlotsLost ?? []}
        locationId={effectiveLocationId}
        onCancel={() => setOverrideGate(null)}
        onConfirm={() => {
          setOverrideGate(null);
          lastSubmitAtRef.current = 0;
          void handleSubmit();
        }}
        onApproved={(token) => {
          const gate = overrideGate;
          setOverrideGate(null);
          // The approval is for the request the conflict was found for, in this session. If either
          // changed since, it is never sent (F3, R4) — staff review and save again.
          if (!gate || getToken() !== gate.owner || attemptFingerprint() !== gate.fingerprint) {
            approvalRef.current = null;
            Alert.alert(STALE_APPROVAL_NOTICE.title, STALE_APPROVAL_NOTICE.message);
            return;
          }
          approvalRef.current = { token, fingerprint: gate.fingerprint };
          // the first attempt already armed the double-tap guard; this approved retry is not one
          lastSubmitAtRef.current = 0;
          void handleSubmit();
        }}
      />
    </View>
  );
};

export default ManualBookingScreen;

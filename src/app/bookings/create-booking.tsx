import { Feather } from "@expo/vector-icons";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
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
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BackendOnlyBadge } from "../../components/ui/BackendOnly";
import { CallToBookCard } from "../../components/ui/CallToBookCard";
import { CallToBookSheet } from "../../components/ui/CallToBookSheet";
import { EmailSuggestions } from "../../components/ui/EmailSuggestions";
import { InputField } from "../../components/ui/InputField";
import { OverlapOverrideModal } from "../../components/ui/OverlapOverrideModal";
import { ReceiptNumberField } from "../../components/ui/ReceiptNumberField";
import { Toast, type ToastType } from "../../components/ui/Toast";
import { onlineStartsLost } from "../../lib/bookings/onlineSlotsLost";
import {
  TOTAL_CHANGED_MESSAGE,
  afterCodes,
  depositFor,
  giftCardTakes,
  promoTotalChanged,
  toCents,
  unappliedCodeError,
} from "../../lib/bookings/onsiteCodes";
import {
  clampAddOnQuantity,
  DEFAULT_MAX_QUANTITY,
  getAddOnMinQuantity,
  isForceAddOn,
  seedForcedAddOns,
} from "../../lib/addOnQuantity";
import { ApiError } from "../../lib/api";
import {
  clockToMinutes,
  isRoomTakenAtTime,
  minutesToClock,
  readBookingPrefill,
  resolveClickedSlot,
  slotsOfferRoom,
} from "../../lib/bookings/bookingPrefill";
import {
  isPackageTimeSlotRestricted,
  packageServesRoom,
} from "../../lib/bookings/packageCandidates";
import {
  isBlankOrValidEmail,
  isWalkInCustomerValid,
} from "../../lib/bookings/walkInCustomer";
import { packageIsCallToBook } from "../../lib/callToBook";
import {
  addMonths,
  buildMonthCells,
  MONTHS as CALENDAR_MONTHS,
  parseKey,
  toKey,
} from "../../lib/date/calendar";
import { venueNow } from "../../lib/date/venueTime";
import { useAppUpdateNoticeInset } from "../../lib/hooks/useAppUpdateNotice";
import { markBookingsStale } from "../../lib/hooks/useBookings";
import { useLocationOptions } from "../../lib/hooks/useLocationOptions";
import { useVenuePhone } from "../../lib/hooks/useVenuePhone";
import {
  packagePriceForParticipants,
  participantLabelFor,
} from "../../lib/packages/packagePricing";
import {
  clampParticipants,
  participantMax,
  participantMin,
} from "../../lib/participants";
import {
  credentialsMatchChargeLocation,
  STALE_GATEWAY_LOCATION_MESSAGE,
} from "../../lib/payments/acceptJsLocation";
import {
  formatCardNumber,
  getCardType,
  getPaymentErrorMessage,
  isTestCardNumber,
  validateCardNumber,
} from "../../lib/payments/cardUtils";
import { newCheckoutKey } from "../../lib/payments/checkoutKey";
import { derivePaymentStatus } from "../../lib/payments/paymentState";
import { checkReceiptNumber, receiptNumberError } from "../../lib/payments/receiptNumber";
import { createdRecordingOutcome } from "../../lib/payments/recordingGuard";
import {
  createdRecordNotice,
  recordedNote,
  type RecordingOutcome,
} from "../../lib/payments/recordingOutcome";
import { rollbackBooking } from "../../lib/payments/rollback";
import { useQrDataUri } from "../../lib/payments/useQrDataUri";
import {
  isStaffLoginRefusal,
  STAFF_LOGIN_REFUSED,
} from "../../lib/packages/onlineAvailability";
import { getActiveLocationId } from "../../lib/location/activeLocationStore";
import { getCurrentUser, getToken } from "../../lib/session";
import { isLowRemaining, isSoldOut } from "../../lib/ticketLimits";
import { formatDuration } from "../../lib/time";
import { normalizeCategory } from "../../lib/venueCategories";
import {
  createBooking,
  fetchAvailableTimeSlots,
  fetchBookablePackageDetail,
  fetchPackageAvailabilitySchedules,
  fetchPackageList,
  recordBookingPayment,
  storeBookingQrCode,
  type AvailableSlot,
  type BookablePackage,
  type PackageAvailabilitySchedule,
  type PackageListItem,
} from "../../services/bookingsService";
import {
  searchCustomers,
  type CustomerHit,
} from "../../services/customersService";
import { fetchDayOffsByLocation, type DayOff } from "../../services/dayOffsService";
import {
  validateGiftCardCode,
  validatePromoCode,
  type DiscountCodeResult,
} from "../../services/discountCodesService";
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

const PRIMARY = "#0644C7";
type IconName = ComponentProps<typeof Feather>["name"];

const CARD_SHADOW = {
  shadowColor: "#000",
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.05,
  shadowRadius: 8,
  elevation: 2,
} as const;

const pad = (n: number) => String(n).padStart(2, "0");
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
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
/** Unabbreviated month names for the inline calendar header ("July 2026"). */
const FULL_MONTHS = CALENDAR_MONTHS;

const money = (n: number) => `$${n.toFixed(2)}`;

function formatTime(value: string): string {
  const m = /(\d{1,2}):(\d{2})/.exec(value);
  if (!m) return value;
  let hour = Number(m[1]);
  const meridian = hour >= 12 ? "PM" : "AM";
  hour = hour % 12 || 12;
  return `${hour}:${m[2]} ${meridian}`;
}

type PaymentMethod = "authorize.net" | "in-store" | "paylater";

type PaymentType = "full" | "partial" | "custom";

const STEP_LABELS = [
  "Package",
  "Date & Time",
  "Add-ons",
  "Customer",
  "Payment",
] as const;

const STEP_HEADINGS = [
  "Select a Package",
  "Select Space, Date & Time",
  "Add Attractions & Add-ons",
  "Customer Information",
  "Review & Payment",
] as const;
const TOTAL_STEPS = STEP_LABELS.length;

const Section = ({
  icon,
  title,
  children,
}: {
  icon: IconName;
  title: string;
  children: React.ReactNode;
}) => (
  <View
    className="bg-white dark:bg-neutral-900 rounded-2xl p-5 mb-4 shadow-sm"
    style={CARD_SHADOW}
  >
    <View className="flex-row items-center gap-2 mb-4">
      <View className="w-8 h-8 rounded-lg bg-[#0644C7]/10 items-center justify-center">
        <Feather name={icon} size={16} color={PRIMARY} />
      </View>
      <Text className="text-base font-bold text-gray-900 dark:text-white">
        {title}
      </Text>
    </View>
    {children}
  </View>
);

const FieldLabel = ({ children }: { children: React.ReactNode }) => (
  <Text className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-200">
    {children}
  </Text>
);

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
      <Feather
        name="minus"
        size={16}
        color={value <= min ? "#D1D5DB" : "#374151"}
      />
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
      <Feather
        name="plus"
        size={16}
        color={value >= max ? "#D1D5DB" : "#374151"}
      />
    </Pressable>
  </View>
);

const ReviewRow = ({ label, value }: { label: string; value: string }) => (
  <View className="flex-row items-start justify-between py-1.5">
    <Text className="text-sm text-gray-500 dark:text-gray-400 mr-3">
      {label}
    </Text>
    <Text
      numberOfLines={2}
      className="flex-1 text-right text-sm font-medium text-gray-900 dark:text-white"
    >
      {value}
    </Text>
  </View>
);

const LEGEND_SWATCH = "w-3 h-3 rounded-sm";

const AddOnRow = ({
  name,
  price,
  qty,
  image,
  note,
  noteTone = "muted",
  min = 0,
  max = DEFAULT_MAX_QUANTITY,
  onAdd,
  onChange,
}: {
  name: string;
  price: string;
  qty: number;
  image?: string | null;
  /** Quantity-rule hint ("Required · min 2", "Min 3") or null when unbounded. */
  note?: string | null;
  noteTone?: "muted" | "required";
  min?: number;
  max?: number;
  onAdd: () => void;
  onChange: (n: number) => void;
}) => (
  <View className="mb-2 flex-row items-center gap-3 rounded-lg border border-gray-200 p-3 dark:border-neutral-700">
    <View className="h-12 w-12 items-center justify-center overflow-hidden rounded-md bg-gray-100 dark:bg-neutral-800">
      {image ? (
        <Image
          source={{ uri: image }}
          style={{ width: "100%", height: "100%" }}
          contentFit="cover"
        />
      ) : (
        <Text className="text-[9px] text-gray-400">No Image</Text>
      )}
    </View>
    <View className="flex-1">
      <Text
        numberOfLines={2}
        className="text-sm font-medium text-gray-900 dark:text-white"
      >
        {name}
      </Text>
      <Text className="text-sm font-semibold text-[#0644C7] dark:text-blue-400">
        {price}
      </Text>
      {!!note && (
        <Text
          className={`text-[10px] ${
            noteTone === "required"
              ? "text-amber-700 dark:text-amber-500"
              : "text-gray-400 dark:text-gray-500"
          }`}
        >
          {note}
        </Text>
      )}
    </View>
    {qty > 0 ? (
      <Stepper value={qty} onChange={onChange} min={min} max={max} />
    ) : (
      <Pressable
        onPress={onAdd}
        className="rounded-md bg-[#0644C7] px-4 py-2 active:opacity-90"
        accessibilityRole="button"
        accessibilityLabel={`Add ${name}`}
      >
        <Text className="text-xs font-semibold text-white">Add</Text>
      </Pressable>
    )}
  </View>
);

/** Thumbnail + name + qty line used by the Booking Summary item lists. */
const SummaryItemRow = ({
  image,
  name,
  meta,
  amount,
}: {
  image?: string | null;
  name: string;
  meta: string;
  amount: string;
}) => (
  <View className="mb-2 flex-row items-start gap-2">
    {!!image && (
      <Image
        source={{ uri: image }}
        style={{ width: 48, height: 48, borderRadius: 6 }}
        contentFit="cover"
      />
    )}
    <View className="flex-1">
      <Text
        numberOfLines={1}
        className="text-sm font-medium text-gray-900 dark:text-white"
      >
        {name}
      </Text>
      <Text className="text-xs text-gray-500 dark:text-gray-400">{meta}</Text>
    </View>
    <Text className="ml-2 text-sm font-medium text-gray-900 dark:text-white">
      {amount}
    </Text>
  </View>
);

const MonthCalendar = ({
  value,
  onSelect,
  dealDates,
}: {
  value: string;
  onSelect: (dateKey: string) => void;
  /** Visit days that get a special → its label; marked "%" (web dealDates). */
  dealDates?: Record<string, string>;
}) => {
  const todayKey = useMemo(() => toKey(new Date()), []);
  const [viewMonth, setViewMonth] = useState<Date>(() => {
    const base = parseKey(value) ?? new Date();
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });

  const weeks = useMemo(() => {
    const cells = buildMonthCells(viewMonth);
    while (cells.length % 7 !== 0) cells.push(null);
    const rows: (string | null)[][] = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    return rows;
  }, [viewMonth]);

  const minMonth = useMemo(() => {
    const d = parseKey(todayKey) ?? new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  }, [todayKey]);
  const canGoPrev =
    viewMonth.getFullYear() > minMonth.getFullYear() ||
    (viewMonth.getFullYear() === minMonth.getFullYear() &&
      viewMonth.getMonth() > minMonth.getMonth());

  return (
    <View className="rounded-lg border border-gray-200 dark:border-neutral-700 p-3">
      {/* Month navigation */}
      <View className="mb-2.5 flex-row items-center justify-between">
        <Pressable
          onPress={() => canGoPrev && setViewMonth((m) => addMonths(m, -1))}
          disabled={!canGoPrev}
          hitSlop={8}
          accessibilityLabel="Previous month"
          className="w-8 h-8 items-center justify-center rounded-lg active:bg-gray-100 dark:active:bg-neutral-800"
        >
          <Feather
            name="chevron-left"
            size={18}
            color={canGoPrev ? "#4B5563" : "#D1D5DB"}
          />
        </Pressable>
        <Text className="text-sm font-bold text-gray-900 dark:text-white">
          {`${FULL_MONTHS[viewMonth.getMonth()]} ${viewMonth.getFullYear()}`}
        </Text>
        <Pressable
          onPress={() => setViewMonth((m) => addMonths(m, 1))}
          hitSlop={8}
          accessibilityLabel="Next month"
          className="w-8 h-8 items-center justify-center rounded-lg active:bg-gray-100 dark:active:bg-neutral-800"
        >
          <Feather name="chevron-right" size={18} color="#4B5563" />
        </Pressable>
      </View>

      {/* Weekday header */}
      <View className="flex-row mb-1">
        {WEEKDAYS.map((w) => (
          <View key={w} className="flex-1 items-center py-1">
            <Text className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
              {w}
            </Text>
          </View>
        ))}
      </View>

      {/* Day grid */}
      {weeks.map((week, wi) => (
        <View key={`w${wi}`} className="flex-row">
          {week.map((key, di) => {
            if (!key) {
              return <View key={`b${wi}-${di}`} className="flex-1 h-12" />;
            }
            const selected = key === value;
            const unavailable = key < todayKey;
            const deal = !unavailable ? dealDates?.[key] : undefined;
            return (
              <View key={key} className="flex-1 h-12 p-0.5">
                <Pressable
                  onPress={() => !unavailable && onSelect(key)}
                  disabled={unavailable}
                  accessibilityRole="button"
                  accessibilityState={{ selected, disabled: unavailable }}
                  accessibilityLabel={deal ? `${key}, special price: ${deal}` : key}
                  className={`flex-1 items-center justify-center rounded-lg ${
                    selected
                      ? "bg-[#0644C7]"
                      : unavailable
                        ? ""
                        : "bg-blue-50 dark:bg-blue-900/20"
                  }`}
                >
                  <Text
                    className={`text-xs ${
                      selected
                        ? "font-bold text-white"
                        : unavailable
                          ? "text-gray-300 dark:text-neutral-700"
                          : "font-medium text-[#0644C7] dark:text-blue-300"
                    }`}
                  >
                    {Number(key.substring(8, 10))}
                  </Text>
                  {/* Inline colour so the cell's classes never change. */}
                  {!!deal && (
                    <Text
                      style={{
                        position: "absolute",
                        top: 1,
                        right: 3,
                        fontSize: 9,
                        fontWeight: "700",
                        color: selected ? "#FFFFFF" : "#059669",
                      }}
                    >
                      %
                    </Text>
                  )}
                </Pressable>
              </View>
            );
          })}
        </View>
      ))}

      {/* Legend */}
      <View className="mt-2.5 flex-row items-center justify-center gap-4 border-t border-gray-100 pt-2 dark:border-neutral-800">
        <View className="flex-row items-center gap-1.5">
          <View className={`${LEGEND_SWATCH} bg-blue-50 dark:bg-blue-900/20`} />
          <Text className="text-[10px] text-gray-500 dark:text-gray-400">
            Available
          </Text>
        </View>
        <View className="flex-row items-center gap-1.5">
          <View className={`${LEGEND_SWATCH} bg-[#0644C7]`} />
          <Text className="text-[10px] text-gray-500 dark:text-gray-400">
            Selected
          </Text>
        </View>
        <View className="flex-row items-center gap-1.5">
          <View
            className={`${LEGEND_SWATCH} bg-gray-100 dark:bg-neutral-800`}
          />
          <Text className="text-[10px] text-gray-500 dark:text-gray-400">
            Unavailable
          </Text>
        </View>
        {!!dealDates && (
          <View className="flex-row items-center gap-1.5">
            <Text style={{ fontSize: 10, fontWeight: "700", color: "#059669" }}>%</Text>
            <Text className="text-[10px] text-gray-500 dark:text-gray-400">
              Special price
            </Text>
          </View>
        )}
      </View>
    </View>
  );
};

const StepIndicator = ({ step }: { step: number }) => (
  <View className="px-3 pt-3 pb-2 bg-white dark:bg-neutral-900 border-b border-gray-100 dark:border-neutral-800">
    <View className="flex-row gap-1.5">
      {STEP_LABELS.map((label, i) => (
        <View
          key={label}
          className={`flex-1 h-1.5 rounded-full ${
            i + 1 <= step ? "bg-[#0644C7]" : "bg-gray-200 dark:bg-neutral-700"
          }`}
        />
      ))}
    </View>
    <View className="mt-1.5 flex-row gap-1.5">
      {STEP_LABELS.map((label, i) => (
        <View key={label} className="flex-1 items-center">
          <Text
            numberOfLines={1}
            className={`text-[10px] ${
              i + 1 === step
                ? "font-bold text-[#0644C7] dark:text-blue-300"
                : "text-gray-400 dark:text-gray-500"
            }`}
          >
            {label}
          </Text>
        </View>
      ))}
    </View>
  </View>
);

const CreateBookingScreen = () => {
  const insets = useSafeAreaInsets();
  const updateNoticeInset = useAppUpdateNoticeInset();
  const { colorScheme } = useColorScheme();
  const headerIcon = colorScheme === "dark" ? "#FFFFFF" : "#111827";
  const user = getCurrentUser();
  const isCompanyAdmin = user?.role === "company_admin";

  const searchParams = useLocalSearchParams();
  const slotPrefill = useMemo(
    () => readBookingPrefill(searchParams),
    [searchParams],
  );
  const prefillAppliedRef = useRef(false);
  const prefillLandedRef = useRef(false);
  const prefillTimeCheckedRef = useRef(false);
  const slotsAnsweredForRef = useRef("");
  const [showAllPackages, setShowAllPackages] = useState(false);

  const [step, setStep] = useState(1);

  // A slot tapped on the calendar wins; otherwise the global workspace
  // location, as the web's OnsiteBooking does.
  const [selectedLocationId, setSelectedLocationId] = useState<number | null>(() =>
    isCompanyAdmin ? (slotPrefill.locationId ?? getActiveLocationId() ?? null) : null,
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

  const [packageItems, setPackageItems] = useState<PackageListItem[]>([]);
  const [pkgPage, setPkgPage] = useState(1);
  const [pkgLastPage, setPkgLastPage] = useState(1);
  const [loadingPackages, setLoadingPackages] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [packageSearch, setPackageSearch] = useState("");
  const [pkg, setPkg] = useState<BookablePackage | null>(null);
  const [pickingId, setPickingId] = useState<number | null>(null);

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
        page: 1,
      })
        .then((res) => {
          if (!active) return;
          setPackageItems(res.items);
          setPkgPage(res.page);
          setPkgLastPage(res.lastPage);
        })
        .catch(() => {
          if (active) setPackageItems([]);
        })
        .finally(() => {
          if (active) setLoadingPackages(false);
        });
    }, delay);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [selectedLocationId, packageSearch, user?.id]);

  const loadMorePackages = () => {
    const token = getToken();
    if (!token || loadingMore || pkgPage >= pkgLastPage) return;
    setLoadingMore(true);
    fetchPackageList(token, {
      locationId: selectedLocationId ?? undefined,
      userId: user?.id,
      search: packageSearch,
      page: pkgPage + 1,
    })
      .then((res) => {
        setPackageItems((prev) => [...prev, ...res.items]);
        setPkgPage(res.page);
        setPkgLastPage(res.lastPage);
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false));
  };

  // Booking details.
  const [participants, setParticipants] = useState(1);
  const [scheduledDate, setScheduledDate] = useState("");
  const [slot, setSlot] = useState<AvailableSlot | null>(null);
  const [slots, setSlots] = useState<AvailableSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  /** "packageId|date" whose times last finished loading — Continue waits for the chosen one (web 0e3182e). */
  const [slotsAnsweredFor, setSlotsAnsweredFor] = useState("");
  const [addonQty, setAddonQty] = useState<Record<number, number>>({});
  const [attractionQty, setAttractionQty] = useState<Record<number, number>>(
    {},
  );
  const [gohName, setGohName] = useState("");
  const [gohAge, setGohAge] = useState("");
  const [gohGender, setGohGender] = useState<"male" | "female" | "other" | "">(
    "",
  );
  const [notes, setNotes] = useState("");

  // Payment.
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("in-store");
  const [paymentType, setPaymentType] = useState<PaymentType>("partial");
  const [customAmount, setCustomAmount] = useState("");
  const [inStoreAmount, setInStoreAmount] = useState("");
  /** Receipt Number for the in-store payment recorded after the booking (spec 005). */
  const [receiptInput, setReceiptInput] = useState("");
  const [sendEmail, setSendEmail] = useState(true);
  const [sendStaffEmail, setSendStaffEmail] = useState(true);
  const [cardNumber, setCardNumber] = useState("");
  const [cardMonth, setCardMonth] = useState("");
  const [cardYear, setCardYear] = useState("");
  const [cardCvv, setCardCvv] = useState("");
  const [paymentError, setPaymentError] = useState("");
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [authorizeCredentials, setAuthorizeCredentials] =
    useState<AuthorizeNetPublicKey | null>(null);
  const [authorizeCredentialsLocationId, setAuthorizeCredentialsLocationId] =
    useState<number | null>(null);
  const [authorizeUnavailable, setAuthorizeUnavailable] = useState(false);
  const qr = useQrDataUri();

  // Customer (email search-as-you-type).
  const [customerEmail, setCustomerEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const customerName = `${firstName.trim()} ${lastName.trim()}`.trim();
  const [customerPhone, setCustomerPhone] = useState("");

  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [stateField, setStateField] = useState("");
  const [zip, setZip] = useState("");
  const [country, setCountry] = useState("");

  const [giftCode, setGiftCode] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [giftResult, setGiftResult] = useState<DiscountCodeResult | null>(null);
  const [promoResult, setPromoResult] = useState<DiscountCodeResult | null>(
    null,
  );
  // The total the promo was checked against; a different total needs Apply again (web OnsiteBooking).
  const [promoAppliedOn, setPromoAppliedOn] = useState<number | null>(null);
  const [codeBusy, setCodeBusy] = useState<"gift" | "promo" | null>(null);
  const [foundCustomers, setFoundCustomers] = useState<CustomerHit[]>([]);
  const [showCustomerList, setShowCustomerList] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const lastSubmitAtRef = useRef(0);
  const scrollRef = useRef<ScrollView>(null);
  // held in a ref so the re-submit right after approval sees it without waiting for a render
  const overrideTokenRef = useRef<string | null>(null);
  // One key per checkout attempt (lib/payments/checkoutKey). It survives an "already booked"
  // answer, so a second tap shows that answer again instead of booking a duplicate.
  const checkoutKeyRef = useRef(newCheckoutKey());
  // what the key was last sent for; a changed retry gets a new key
  const checkoutAttemptRef = useRef<string | null>(null);
  // Taking the last online start is worth telling staff about, but it is not an overlap, so it is
  // confirmed rather than approved by a manager. Held in a ref for the same reason as the token.
  const sideEffectsAcceptedRef = useRef(false);
  const [overrideGate, setOverrideGate] = useState<{
    conflicts: string[];
    onlineSlotsLost: string[];
  } | null>(null);
  // Saving after an approval takes a moment, and the screen went back to the form with nothing on
  // it to say the PIN had landed. Say who approved it, and that the booking is on its way.
  const [toast, setToast] = useState<{
    message: string;
    type: ToastType;
  } | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [step]);

  // It says the save is under way, so it must not outlive the save — least of all over the alert
  // that says the save failed.
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  // Pricing (fees + special pricing), fetched only on the Payment step.
  const [feeBreakdown, setFeeBreakdown] = useState<FeeBreakdown | null>(null);
  const [special, setSpecial] = useState<SpecialPricingBreakdown | null>(null);
  // Which inputs the special on screen was checked for, and whether that check
  // failed — payment waits until it matches the current inputs (web ae48a92).
  const [specialAnswer, setSpecialAnswer] = useState<{ key: string; failed: boolean } | null>(null);
  const [specialAttempt, setSpecialAttempt] = useState(0);

  // ---- Customer lookup (Step 4) --------------------------------------------
  useEffect(() => {
    const email = customerEmail.trim();
    if (email.length < 3) {
      setFoundCustomers([]);
      setShowCustomerList(false);
      return;
    }
    const token = getToken();
    if (!token) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const hits = await searchCustomers(token, email);
        if (!active) return;
        setFoundCustomers(hits);
        setShowCustomerList(hits.length > 0);
        const exact = hits.find(
          (c) => c.email.toLowerCase() === email.toLowerCase(),
        );
        if (exact) {
          setFirstName(exact.firstName);
          setLastName(exact.lastName);
          if (exact.phone) setCustomerPhone(exact.phone);
        }
      } catch {
        if (active) setFoundCustomers([]);
      }
    }, 500);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [customerEmail]);

  const selectCustomer = (c: CustomerHit) => {
    setCustomerEmail(c.email);
    setFirstName(c.firstName);
    setLastName(c.lastName);
    setCustomerPhone(c.phone ?? "");
    setShowCustomerList(false);
  };

  const applyCode = async (kind: "gift" | "promo") => {
    const code = (kind === "gift" ? giftCode : promoCode).trim();
    if (!code) return;
    const token = getToken();
    if (!token) return;
    setCodeBusy(kind);
    try {
      // Checked against the total the booking saves; a gift card against what the promo leaves.
      const base = toCents(submitTotal);
      if (kind === "gift") {
        setGiftResult(
          await validateGiftCardCode({
            token,
            code,
            subtotal: Math.max(0, base - promoDiscount),
            locationId: effectiveLocationId,
          }),
        );
      } else {
        const result = await validatePromoCode({
          token,
          code,
          subtotal: base,
          locationId: effectiveLocationId,
        });
        setPromoResult(result);
        setPromoAppliedOn(result.valid ? base : null);
      }
    } catch (err) {
      const failed: DiscountCodeResult = {
        valid: false,
        discountAmount: 0,
        message:
          err instanceof Error ? err.message : "Could not check that code.",
        balance: null,
      };
      if (kind === "gift") setGiftResult(failed);
      else setPromoResult(failed);
    } finally {
      setCodeBusy(null);
    }
  };

  // Hydrate the full package on selection (relations needed for Steps 3 & 5).
  // Returns the fetched package so a caller (the prefill effect below) can
  // chain its own date/time/room application onto the same fetch.
  const pickPackageById = async (
    id: number,
  ): Promise<BookablePackage | null> => {
    const token = getToken();
    if (!token) return null;
    setPickingId(id);
    try {
      const full = await fetchBookablePackageDetail(token, id);
      setPkg(full);
      setParticipants(full.minParticipants || 1);
      // Required add-ons start at their minimum, as they do on the web.
      setAddonQty(seedForcedAddOns(full));
      setAttractionQty({});
      setSlot(null);
      setSlots([]);
      setScheduledDate("");
      setGohName("");
      setGohAge("");
      setGohGender("");
      return full;
    } catch {
      Alert.alert("Couldn't load package", "Please try selecting it again.");
      return null;
    } finally {
      setPickingId(null);
    }
  };

  /** The Step 1 list's own tap handler — a deliberate package choice, so it
   *  always jumps to Step 2. A schedule prefill must survive switching
   *  packages, however many times staff go back and forth, so its date is
   *  reapplied and the room/time resolution re-armed to run again once this
   *  package's own slots have loaded. */
  const pickPackage = async (item: PackageListItem) => {
    // A failed load has already alerted; staying on Step 1 keeps a previously
    // picked package from showing up under the one that just failed.
    if (!(await pickPackageById(item.id))) return;
    if (slotPrefill.hasAny) {
      setScheduledDate((prev) => slotPrefill.date ?? prev);
      prefillLandedRef.current = true;
      prefillTimeCheckedRef.current = false;
    }
    setStep(2);
  };

  // Prefilled candidate packages (multiple valid for the clicked room/time) —
  // fetched directly by id rather than trusting the paginated/searched Step 1
  // list to contain them all.
  const [slotPackages, setSlotPackages] = useState<PackageListItem[]>([]);
  const [loadingSlotPackages, setLoadingSlotPackages] = useState(false);
  const showNarrowedPackages =
    slotPrefill.packageIds.length > 1 && !showAllPackages;

  useEffect(() => {
    if (slotPrefill.packageIds.length < 2) return;
    const token = getToken();
    if (!token) return;
    let active = true;
    setLoadingSlotPackages(true);
    Promise.all(
      slotPrefill.packageIds.map((id) =>
        fetchBookablePackageDetail(token, id).catch(() => null),
      ),
    )
      .then((results) => {
        if (!active) return;
        setSlotPackages(
          results
            .filter((p): p is BookablePackage => p != null)
            .map((p) => ({
              id: p.id,
              name: p.name,
              description: p.description,
              category: p.category,
              price: p.price,
              duration: p.duration,
              durationUnit: p.durationUnit,
              minParticipants: p.minParticipants,
              maxParticipants: p.maxParticipants,
              isActive: p.isActive,
              locationId: p.locationId,
              locationName: "",
              availableOnline: p.availableOnline,
            })),
        );
      })
      .finally(() => {
        if (active) setLoadingSlotPackages(false);
      });
    return () => {
      active = false;
    };
    // Only the initial prefill's candidate set matters — it never changes
    // after landing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Lands the clicked slot exactly once. A single valid package auto-selects
   * and jumps to Step 2 (mirrors a manual pick); multiple or zero valid
   * packages leave Step 1 showing the narrowed list (or the full list, when
   * there's nothing to narrow to) with the date/time/room already applied and
   * a note that a package is still needed.
   */
  useEffect(() => {
    if (prefillAppliedRef.current || !slotPrefill.hasAny) return;
    prefillAppliedRef.current = true;

    const applyDate = () => {
      setScheduledDate((prev) => slotPrefill.date ?? prev);
      prefillLandedRef.current = true;
    };

    if (slotPrefill.packageId) {
      // Exactly one package was valid for the clicked room/time — auto-select
      // it and go straight to Step 2, the same place a manual pick lands.
      void pickPackageById(slotPrefill.packageId).then((full) => {
        applyDate();
        if (full) setStep(2);
      });
    } else {
      // Zero or multiple valid packages — apply date/room now and leave the
      // user on Step 1 (narrowed, when there's a candidate list) to choose.
      applyDate();
    }
    // Runs once, off the prefill read at mount — never re-applied afterward.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- Availability (Step 2: package + date → time slots with room) --------
  useEffect(() => {
    if (!pkg || !scheduledDate) {
      setSlots([]);
      setSlot(null);
      return;
    }
    const token = getToken();
    if (!token) return;
    let active = true;
    const answeredFor = `${pkg.id}|${scheduledDate}`;
    setLoadingSlots(true);
    setSlot(null);
    fetchAvailableTimeSlots(token, pkg.id, scheduledDate)
      .then((s) => {
        if (active) setSlots(s);
      })
      .catch(() => {
        if (active) setSlots([]);
      })
      .finally(() => {
        if (active) {
          setLoadingSlots(false);
          slotsAnsweredForRef.current = answeredFor;
          setSlotsAnsweredFor(answeredFor);
        }
      });
    return () => {
      active = false;
    };
  }, [pkg, scheduledDate]);

  // A new date's times count as loading until they arrive, so the last date's list (or its
  // "no times" message) is never shown or accepted for this one (web 6aa0ccb).
  const timesLoading =
    loadingSlots || slotsAnsweredFor !== `${pkg?.id}|${scheduledDate}`;

  const packageDurationMinutes = useMemo(() => {
    if (!pkg) return 0;
    const value = Number(pkg.duration);
    if (!Number.isFinite(value) || value <= 0) return 60;
    if (pkg.durationUnit === "minutes") return Math.round(value);
    if (pkg.durationUnit === "hours and minutes") {
      return Math.floor(value) * 60 + Math.round((value % 1) * 60);
    }
    return Math.round(value * 60);
  }, [pkg]);

  const effectiveLocationId =
    pkg?.locationId ?? selectedLocationId ?? user?.location_id ?? null;

  const [locationDayOffs, setLocationDayOffs] = useState<DayOff[]>([]);

  // Package/venue-wide time-restricted day-offs — the server's own slot list
  // already avoids offering these, but a walk-in click bypasses that list, so
  // the same data has to be carried here to explain why one is refused.
  useEffect(() => {
    if (effectiveLocationId == null) {
      setLocationDayOffs([]);
      return;
    }
    const token = getToken();
    if (!token) return;
    let active = true;
    fetchDayOffsByLocation(token, effectiveLocationId)
      .then((offs) => {
        if (active) setLocationDayOffs(offs);
      })
      .catch(() => {
        if (active) setLocationDayOffs([]);
      });
    return () => {
      active = false;
    };
  }, [effectiveLocationId]);

  /**
   * A synthetic slot for a schedule tap that isn't one of the package's own
   * offered starts — a walk-in, or any start staff picked off the customer's
   * grid, on today's date or a later one. Only constructed when the package's
   * own duration actually fits before the space books up again (the carried
   * `freeUntilMinutes`), so a package that wouldn't fit is never offered.
   */
  const walkInSlot = useMemo<AvailableSlot | null>(() => {
    if (!slotPrefill.walkIn || !slotPrefill.time || !pkg) return null;
    if (!scheduledDate || scheduledDate !== slotPrefill.date) return null;
    if (slotsOfferRoom(slots, slotPrefill.time, slotPrefill.roomId)) return null;
    // a package picked after the click may not even run in the clicked space
    if (
      slotPrefill.roomId != null &&
      !packageServesRoom(pkg, slotPrefill.roomId)
    ) {
      return null;
    }

    // unwrapped so a start after midnight compares correctly against freeUntilMinutes
    const startMinutes =
      slotPrefill.startMinutes ?? clockToMinutes(slotPrefill.time);
    if (startMinutes == null) return null;
    const endMinutes = startMinutes + packageDurationMinutes;
    // staff were shown the overlap and chose to go ahead, so the fit test must not veto them
    if (
      !slotPrefill.walkInOverride &&
      (!slotPrefill.freeUntilKnown ||
        endMinutes > (slotPrefill.freeUntilMinutes ?? -1))
    ) {
      return null;
    }

    // package-wide/venue-wide only — a room-scoped closure is a different
    // concern and is deliberately ignored here, same as walkInBlockedReason
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (
      isPackageTimeSlotRestricted(
        locationDayOffs,
        pkg.id,
        scheduledDate,
        startMinutes,
        endMinutes,
        today,
      )
    ) {
      return null;
    }

    return {
      startTime: slotPrefill.time,
      endTime: minutesToClock(endMinutes),
      roomId: slotPrefill.roomId ?? null,
      roomName: null,
      // Synthesised here, so the server never said which spaces are free for it.
      availableRoomIds: [],
      remainingTickets: null,
      // Synthesised here, not offered by the server, so it carries no per-date
      // minimum of its own — the package's own limits still apply.
      minParticipants: null,
    };
  }, [
    slotPrefill,
    pkg,
    scheduledDate,
    slots,
    packageDurationMinutes,
    locationDayOffs,
  ]);

  /**
   * Why the start carried over from the schedule could not be kept. walkInSlot bails for several
   * different reasons above and staff were told the same generic thing for all of them.
   */
  const walkInBlockedReason = useMemo<string | null>(() => {
    if (!slotPrefill.walkIn || !slotPrefill.time || !pkg) return null;
    if (walkInSlot) return null;
    if (!scheduledDate || scheduledDate !== slotPrefill.date) return null;
    if (slotsOfferRoom(slots, slotPrefill.time, slotPrefill.roomId)) return null;

    if (slotPrefill.roomId != null && !packageServesRoom(pkg, slotPrefill.roomId)) {
      return `${pkg.name} does not run in the space you picked, so its start time could not be kept.`;
    }

    const startMinutes =
      slotPrefill.startMinutes ?? clockToMinutes(slotPrefill.time);
    if (startMinutes == null) {
      return "The start time carried over from the schedule was not readable, so it could not be kept.";
    }
    const endMinutes = startMinutes + packageDurationMinutes;

    // same order as walkInSlot, or staff are told the wrong cause when two guards both hold
    if (!slotPrefill.walkInOverride) {
      if (!slotPrefill.freeUntilKnown) {
        return `How long the space is free was not carried over, so ${formatTime(slotPrefill.time)} could not be kept.`;
      }
      if (endMinutes > (slotPrefill.freeUntilMinutes ?? -1)) {
        const over = endMinutes - (slotPrefill.freeUntilMinutes ?? endMinutes);
        return `${formatTime(slotPrefill.time)} would run ${over} min past what this space has free, so it was not kept. Start it from the schedule to approve the overlap.`;
      }
    }

    // this only ever fires for a package-wide or venue-wide closure; a closure
    // on the room itself is deliberately ignored here, so do not blame the space
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (
      isPackageTimeSlotRestricted(
        locationDayOffs,
        pkg.id,
        scheduledDate,
        startMinutes,
        endMinutes,
        today,
      )
    ) {
      return `${pkg.name} is closed for part of ${formatTime(slotPrefill.time)} to ${formatTime(minutesToClock(endMinutes))}, so that start could not be kept.`;
    }

    return null;
  }, [
    slotPrefill,
    pkg,
    walkInSlot,
    scheduledDate,
    slots,
    packageDurationMinutes,
    locationDayOffs,
  ]);

  // Measured against the next booking's own start, never the free-until cap —
  // that cap is already pulled back by the space's reset time, so subtracting
  // from it reported an overlap on walk-ins that had none.
  const walkInOverlapMinutes = useMemo(() => {
    if (!walkInSlot || slotPrefill.nextBookingMinutes == null) return 0;
    const startMinutes = slotPrefill.startMinutes ?? 0;
    return Math.max(
      0,
      startMinutes + packageDurationMinutes - slotPrefill.nextBookingMinutes,
    );
  }, [
    walkInSlot,
    slotPrefill.nextBookingMinutes,
    slotPrefill.startMinutes,
    packageDurationMinutes,
  ]);

  /**
   * What this booking would run into, in plain words. Staff must see the
   * reason and confirm before an overlapping booking is saved — a manager's
   * PIN is what lets it through.
   */
  const bookingConflicts = useMemo<string[]>(() => {
    if (!slot || !pkg) return [];
    const reasons: string[] = [];

    if (walkInOverlapMinutes > 0) {
      // Name the booking it runs into. "The next booking" makes staff go hunting
      // through the schedule for the one they are about to clash with.
      const nextStart = slotPrefill.nextBookingMinutes;
      const when =
        nextStart == null
          ? "the next booking in this space"
          : `the booking that starts at ${formatTime(minutesToClock(nextStart))} in this space`;

      reasons.push(`It runs ${walkInOverlapMinutes} min into ${when}.`);
    }

    // the server lists a start only while a space is still free for it
    if (isRoomTakenAtTime(slots, slot.startTime, slot.roomId)) {
      reasons.push("The space you picked is already taken at this time.");
    }

    return reasons;
  }, [
    slot,
    pkg,
    walkInOverlapMinutes,
    slotPrefill.nextBookingMinutes,
    slots,
  ]);

  /**
   * Start times customers can still book online that this booking would take away — it holds the
   * space through them, and for some it is the last space left.
   *
   * Requirement 05: a walk-in that fits perfectly well can still cost the website later starts,
   * and staff have no way to see that from the schedule. Kept apart from bookingConflicts on
   * purpose — nothing here is double-booked, so no manager is needed.
   */
  const onlineSlotsLost = useMemo<string[]>(
    () =>
      onlineStartsLost({
        slots,
        startTime: slot?.startTime ?? null,
        roomId: slot?.roomId ?? null,
        durationMinutes: packageDurationMinutes,
      }).map((startTime) => formatTime(startTime)),
    [slots, slot, packageDurationMinutes],
  );

  // An approval, and staff's own go-ahead, belong to the booking they were given for. Move the
  // start, the space or the package and both are void: the clash and the lost start times are no
  // longer the ones anybody agreed to. Keyed strictly on those three, so the re-submit that
  // follows an approval cannot clear the very flag that lets it through.
  const gatedStart = slot?.startTime ?? null;
  const gatedRoomId = slot?.roomId ?? null;
  const gatedPackageId = pkg?.id ?? null;

  useEffect(() => {
    overrideTokenRef.current = null;
    sideEffectsAcceptedRef.current = false;
  }, [gatedStart, gatedRoomId, gatedPackageId]);

  // Distinct from an overlap: this walk-in slot isn't offered because its
  // start has already gone by today, not because it clashes with a booking.
  const walkInAlreadyStarted = useMemo(() => {
    if (!walkInSlot || !slotPrefill.date) return false;
    const now = venueNow();
    const todayKeyAtVenue = `${now.year}-${String(now.month).padStart(2, "0")}-${String(now.day).padStart(2, "0")}`;
    if (todayKeyAtVenue !== slotPrefill.date) return false;
    const startMinutes =
      slotPrefill.startMinutes ?? clockToMinutes(walkInSlot.startTime);
    return startMinutes != null && startMinutes < now.hour * 60 + now.minute;
  }, [walkInSlot, slotPrefill.date, slotPrefill.startMinutes]);

  /**
   * Only the start staff actually picked on the schedule. The 5-minute freedom
   * belongs to the schedule tap, not to this list — offering every 5-minute
   * option here buried the package's real start times.
   */
  const walkInSlots = useMemo<AvailableSlot[]>(() => {
    if (!walkInSlot) return [];
    // the server may already list this minute for a different room; one tile per start time
    if (slots.some((s) => s.startTime === walkInSlot.startTime)) return [];
    return [walkInSlot];
  }, [walkInSlot, slots]);

  const isWalkInStart = (startTime: string) =>
    walkInSlots.some((s) => s.startTime === startTime);

  const displayedSlots = useMemo(
    () =>
      (walkInSlots.length > 0 ? [...slots, ...walkInSlots] : slots)
        .slice()
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [slots, walkInSlots],
  );

  useEffect(() => {
    if (!prefillLandedRef.current || prefillTimeCheckedRef.current) return;
    if (!pkg || loadingSlots) return;
    if (scheduledDate !== slotPrefill.date) return;
    if (slotsAnsweredForRef.current !== `${pkg.id}|${scheduledDate}`) return;

    prefillTimeCheckedRef.current = true;
    if (!slotPrefill.time && slotPrefill.roomId == null) return;

    // Keeps the space actually clicked when it is still free at this time;
    // only trades it for another offered slot when it is not, and says so.
    const { slot: rawMatched, roomChanged } = resolveClickedSlot(
      slots,
      slotPrefill.time,
      slotPrefill.roomId,
    );
    // Staff already chose "Start anyway" for THIS space — a different room
    // being free at the same minute must never override that choice.
    const matched =
      slotPrefill.walkInOverride &&
      rawMatched &&
      slotPrefill.roomId != null &&
      rawMatched.roomId !== slotPrefill.roomId
        ? null
        : rawMatched;

    if (matched) {
      setSlot(matched);
      if (roomChanged) {
        Alert.alert(
          "Space changed",
          "That space is taken at this time — the booking moved to the next free one.",
        );
      }
      return;
    }

    if (walkInSlot) {
      setSlot(walkInSlot);
      Alert.alert(
        walkInOverlapMinutes > 0
          ? "Walk-in overlaps the next booking"
          : walkInAlreadyStarted
            ? "Start time already passed"
            : "Walk-in start kept",
        walkInOverlapMinutes > 0
          ? `Starting at ${formatTime(slotPrefill.time ?? "")} — it runs ${walkInOverlapMinutes} min into the next booking in this space, which starts at ${formatTime(minutesToClock(slotPrefill.nextBookingMinutes ?? 0))}.`
          : walkInAlreadyStarted
            ? `Starting at ${formatTime(slotPrefill.time ?? "")} — that start time has already gone by, so it is no longer offered to customers.`
            : `Starting at ${formatTime(slotPrefill.time ?? "")} — outside this package's usual start times.`,
      );
      return;
    }

    if (slotPrefill.time) {
      Alert.alert(
        walkInBlockedReason ? "Walk-in start not kept" : "Time no longer available",
        walkInBlockedReason ??
          "That start time is no longer offered for this package — pick another below.",
      );
    }
  }, [
    slots,
    loadingSlots,
    pkg,
    scheduledDate,
    slotPrefill,
    walkInSlot,
    walkInOverlapMinutes,
    walkInAlreadyStarted,
    walkInBlockedReason,
  ]);

  const [pkgSchedules, setPkgSchedules] = useState<
    PackageAvailabilitySchedule[] | null
  >(null);
  useEffect(() => {
    setPkgSchedules(null);
    if (!pkg) return;
    const token = getToken();
    if (!token) return;
    let active = true;
    fetchPackageAvailabilitySchedules(token, pkg.id)
      .then((s) => active && setPkgSchedules(s))
      .catch(() => active && setPkgSchedules(null));
    return () => {
      active = false;
    };
  }, [pkg]);

  const callToBook =
    !!pkg && pkgSchedules !== null && packageIsCallToBook(pkgSchedules);
  const [callToBookOpen, setCallToBookOpen] = useState(false);

  // ---- Pricing math (mirrors the web calculateTotal) -----------------------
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
      if (qty > 0) {
        total +=
          a.pricingType === "per_person"
            ? a.price * qty * participants
            : a.price * qty;
      }
    }
    for (const a of pkg.addOns) {
      const qty = addonQty[a.id] ?? 0;
      if (qty > 0) total += a.price * qty;
    }
    return Math.max(0, total);
  }, [pkg, participants, attractionQty, addonQty]);

  const extraParticipants = Math.max(
    0,
    participants - (pkg?.minParticipants || 1),
  );

  /** Selected add-ons / attractions with line totals, for the summary lists. */
  const chosenAddOns = useMemo(
    () =>
      (pkg?.addOns ?? [])
        .map((item) => ({ item, qty: addonQty[item.id] ?? 0 }))
        .filter(({ qty }) => qty > 0)
        .map(({ item, qty }) => ({ item, qty, lineTotal: item.price * qty })),
    [pkg, addonQty],
  );

  const chosenAttractions = useMemo(
    () =>
      (pkg?.attractions ?? [])
        .map((item) => ({ item, qty: attractionQty[item.id] ?? 0 }))
        .filter(({ qty }) => qty > 0)
        .map(({ item, qty }) => ({
          item,
          qty,
          lineTotal:
            item.pricingType === "per_person"
              ? item.price * qty * participants
              : item.price * qty,
        })),
    [pkg, attractionQty, participants],
  );

  /** Venue name + number for the Call to Book card — the booking's own venue. */
  const { name: venueName, phone: venuePhone } =
    useVenuePhone(effectiveLocationId);

  // Accept.js credentials for the booking's location — fetched as soon as the
  // card method is active, exactly like the web `initializeAuthorizeNet`.
  useEffect(() => {
    if (paymentMethod !== "authorize.net" || effectiveLocationId == null)
      return;
    // Clear immediately on location change — a token minted for the OLD
    // location must never sit around usable while the new location's fetch
    // is still in flight (web parity: credentials are bound to the location
    // being charged).
    setAuthorizeCredentials(null);
    setAuthorizeCredentialsLocationId(null);
    const token = getToken();
    if (!token) return;
    const controller = new AbortController();
    fetchAuthorizeNetPublicKey(token, effectiveLocationId, controller.signal)
      .then((creds) => {
        setAuthorizeCredentials(creds.apiLoginId ? creds : null);
        setAuthorizeCredentialsLocationId(
          creds.apiLoginId ? effectiveLocationId : null,
        );
        setAuthorizeUnavailable(!creds.apiLoginId);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setAuthorizeCredentials(null);
        setAuthorizeCredentialsLocationId(null);
        setAuthorizeUnavailable(true);
      });
    return () => controller.abort();
  }, [paymentMethod, effectiveLocationId]);

  // Fees load as soon as a package is picked so the Booking Summary shows the
  // venue fee on every step, as the web's live summary does.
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
        const fb = await fetchFeeBreakdown({
          token,
          entityType: "package",
          entityId: pkg.id,
          basePrice: subtotal,
          locationId: effectiveLocationId ?? undefined,
          signal: controller.signal,
        });
        setFeeBreakdown(fb);
      } catch {
        setFeeBreakdown(null);
      }
    }, 300);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [pkg, subtotal, effectiveLocationId]);

  // Special pricing needs a date, matching the web's gate. Priced from the
  // package's own price × the units it covers: every participant on a
  // per-person package, the booking once otherwise (web OnsiteBooking).
  const specialQuantity = packageSpecialQuantity(pkg?.pricingType, participants);
  const specialSlotTime = hhmm(slot?.startTime);
  const specialKey =
    pkg && scheduledDate
      ? [pkg.id, pkg.price, specialQuantity, scheduledDate, specialSlotTime, effectiveLocationId ?? "", specialAttempt].join("|")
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
          basePrice: pkg.price,
          quantity: specialQuantity,
          date: scheduledDate,
          time: specialSlotTime || undefined,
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

  const specialDiscount = special?.has_special_pricing ? special.total_discount : 0;
  // Submitted total = base+fees less special pricing, so the amount saved and
  // charged matches the total shown (web OnsiteBooking); the discount is also
  // sent on its own as discount_amount.
  const submitTotal = Math.max(
    0,
    (feeBreakdown ? feeBreakdown.total : subtotal) - specialDiscount,
  );
  // Special pricing plus whatever a validated gift card / promo code takes off.
  const promoDiscount = promoResult?.valid ? promoResult.discountAmount : 0;
  const giftDiscount = giftResult?.valid
    ? giftCardTakes(giftResult.balance ?? giftResult.discountAmount, submitTotal, promoDiscount)
    : 0;
  const codeDiscount = promoDiscount + giftDiscount;
  const discount = specialDiscount + codeDiscount;
  // The server takes the codes off total_amount itself, so they come off here exactly once (web OnsiteBooking).
  const displayTotal = afterCodes(submitTotal, promoDiscount, giftDiscount);

  // A promo checked against a different total no longer holds.
  useEffect(() => {
    if (promoAppliedOn === null || promoAppliedOn === toCents(submitTotal)) return;
    setPromoAppliedOn(null);
    setPromoResult({ valid: false, discountAmount: 0, message: TOTAL_CHANGED_MESSAGE, balance: null });
  }, [submitTotal, promoAppliedOn]);

  // Quoted off what is actually payable, as the web's calculatePartialAmount now is.
  const partialDeposit = useMemo(
    () => (pkg ? depositFor(pkg, displayTotal) : 0),
    [pkg, displayTotal],
  );

  // The partial option is unselectable without a configured deposit.
  useEffect(() => {
    if (pkg && paymentType === "partial" && partialDeposit <= 0) {
      setPaymentType("full");
    }
  }, [pkg, paymentType, partialDeposit]);

  const cardValid = validateCardNumber(cardNumber);
  const inStoreTyped = Math.max(0, Number(inStoreAmount) || 0);

  /** What is owed right now — web order: pay-later 0 → in-store field → custom → partial → full. */
  const dueNow = useMemo(() => {
    if (paymentMethod === "paylater") return 0;
    if (paymentMethod === "in-store" && inStoreTyped > 0) {
      return Math.min(inStoreTyped, displayTotal);
    }
    if (paymentType === "custom") {
      return Math.min(Math.max(0, Number(customAmount) || 0), displayTotal);
    }
    // Packages with no deposit configured fall back to the full amount.
    if (paymentType === "partial" && partialDeposit > 0) {
      return Math.min(partialDeposit, displayTotal);
    }
    return displayTotal;
  }, [
    paymentMethod,
    paymentType,
    displayTotal,
    partialDeposit,
    customAmount,
    inStoreTyped,
  ]);

  // Web parity: the card leg charges exactly what is due now, so the booking
  // records the same figure the gateway is asked for.
  const amountPaid = dueNow;

  /**
   * Card pre-flight — the web's validation order, run before anything is
   * written. Returns the reason to show, or null when the card leg may proceed.
   */
  const cardPreflightError = (): string | null => {
    if (!cardNumber || !cardMonth || !cardYear || !cardCvv)
      return "Please fill in all card details";
    if (!validateCardNumber(cardNumber)) return "Invalid card number";
    if (isTestCardNumber(cardNumber))
      return "Test card numbers are not allowed. Please use a real card.";
    if (!authorizeCredentials?.apiLoginId)
      return "Payment system not initialized. Please reopen this screen and try again.";
    if (
      !credentialsMatchChargeLocation(
        authorizeCredentialsLocationId,
        effectiveLocationId,
      )
    )
      return STALE_GATEWAY_LOCATION_MESSAGE;
    return null;
  };

  const balance = Math.max(0, displayTotal - dueNow);

  const dateOptions = useMemo(() => {
    const out: { value: string; label: string }[] = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (let i = 0; i < 60; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      out.push({
        value: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
        label:
          i === 0
            ? "Today"
            : `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`,
      });
    }
    return out;
  }, []);
  const dateLabel =
    dateOptions.find((d) => d.value === scheduledDate)?.label ?? null;

  const genderOptions: { label: string; value: "male" | "female" | "other" }[] =
    [
      { label: "Male", value: "male" },
      { label: "Female", value: "female" },
      { label: "Other", value: "other" },
    ];

  // ---- Per-step validation -------------------------------------------------
  const stepValid = useMemo(() => {
    switch (step) {
      case 1:
        return !!pkg;
      case 2:
        // Date + participants are required; a slot only when the package has
        // any (otherwise the backend auto-assigns the space, as on the web).
        // Waits until this date's times have loaded, so a list still on its
        // way — or the last date's — never lets staff through (web 0e3182e).
        return (
          !!scheduledDate &&
          participants >= 1 &&
          !timesLoading &&
          (slots.length === 0 || !!slot)
        );
      case 3:
        return true;
      case 4:
        // Name and phone are required; email is optional for a walk-in but
        // must be a real address when one is given (web parity).
        return isWalkInCustomerValid({
          name: customerName,
          phone: customerPhone,
          email: customerEmail,
        });
      default:
        return true;
    }
  }, [
    step,
    pkg,
    scheduledDate,
    slot,
    slots.length,
    timesLoading,
    participants,
    customerName,
    customerPhone,
    customerEmail,
  ]);

  // A card booking can't be confirmed until the card details are complete and
  // the location actually has a merchant account (web parity).
  const cardIncomplete =
    !cardNumber || !cardMonth || !cardYear || !cardCvv || !cardValid;
  const confirmDisabled =
    submitting ||
    isProcessingPayment ||
    // Payment waits for this visit's special; a failed check holds it.
    !!specialBlocker ||
    (paymentMethod === "authorize.net" &&
      amountPaid > 0 &&
      (cardIncomplete || authorizeUnavailable));

  const goNext = () => {
    if (!stepValid) return;
    setStep((s) => Math.min(TOTAL_STEPS, s + 1));
  };
  const goBack = () => setStep((s) => Math.max(1, s - 1));

  const durationForPayload = (): { duration: number; unit: string } => {
    if (!pkg) return { duration: 0, unit: "hours" };
    return { duration: pkg.duration, unit: pkg.durationUnit };
  };

  const handleSubmit = async () => {
    if (submitLockRef.current) return;
    if (!pkg) return;
    // Backstop for the disabled button: never charge on an unchecked special.
    if (specialBlocker) {
      Alert.alert("Special price", specialBlocker);
      return;
    }

    // A booking that overlaps, or that takes a start off the website, is never saved on a single
    // tap. An overlap needs a manager's PIN; losing an online start only needs staff to say yes.
    if (
      (bookingConflicts.length > 0 || onlineSlotsLost.length > 0) &&
      !overrideTokenRef.current &&
      !sideEffectsAcceptedRef.current
    ) {
      setOverrideGate({
        conflicts: bookingConflicts,
        onlineSlotsLost,
      });
      return;
    }

    if (
      !customerName.trim() ||
      !customerPhone.trim() ||
      !scheduledDate ||
      !slot ||
      effectiveLocationId == null
    ) {
      Alert.alert(
        "Incomplete booking",
        "Please complete every step before submitting.",
      );
      return;
    }
    if (!isBlankOrValidEmail(customerEmail)) {
      Alert.alert(
        "Invalid email",
        "Enter a valid email address, or leave it blank.",
      );
      return;
    }
    const codeProblem = unappliedCodeError(
      promoCode,
      !!promoResult?.valid,
      giftCode,
      !!giftResult?.valid,
    );
    if (codeProblem) {
      Alert.alert("Apply or clear the code", codeProblem);
      return;
    }
    if (
      paymentMethod !== "paylater" &&
      paymentType === "custom" &&
      !(Number(customAmount) > 0)
    ) {
      Alert.alert("Invalid amount", "Enter a valid custom payment amount.");
      return;
    }
    // A Receipt Number the server would refuse is caught before the booking is
    // created; a hidden one (another method, nothing due) is never sent.
    const receiptShown = paymentMethod === "in-store" && dueNow > 0;
    const receiptCheck = checkReceiptNumber(receiptShown ? receiptInput : "");
    if (!receiptCheck.ok) {
      Alert.alert("Receipt Number too long", receiptNumberError(receiptInput) ?? "");
      return;
    }
    const now = Date.now();
    if (now - lastSubmitAtRef.current < 3000) return;
    lastSubmitAtRef.current = now;

    const token = getToken();
    if (!token) {
      Alert.alert("Not authenticated", "Please sign in again.");
      return;
    }

    // The web only runs the card leg when there is something to collect; a
    // zero-due card booking is created like any other unpaid booking.
    const isCardPayment = paymentMethod === "authorize.net" && amountPaid > 0;
    if (isCardPayment) {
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
    setIsProcessingPayment(isCardPayment);
    try {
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

      const { duration, unit } = durationForPayload();

      // Resolve pricing fresh, right now — `submitTotal`/`discount` can still
      // reflect the 300ms-debounced fee/special-pricing effect from before the
      // latest participants/add-on/attraction change. `subtotal` itself is
      // synchronous, so it already reflects current inputs. This fresh total
      // also feeds the actual Authorize.Net charge below, not just the record.
      const freshPricing = await resolveFreshPricing({
        token,
        entityType: "package",
        entityId: pkg.id,
        basePrice: subtotal,
        // The existing (debounced) special-pricing effect for this screen is
        // keyed off the package's own price, not the full subtotal — matched
        // here so this stays a faithful fresh re-fetch, not a behavior change.
        specialPricingBasePrice: pkg.price,
        specialQuantity,
        locationId: effectiveLocationId,
        date: scheduledDate,
        time: hhmm(slot.startTime) || undefined,
      });
      const freshFeeBreakdown = freshPricing?.feeBreakdown ?? feeBreakdown;
      const freshSpecial = freshPricing?.specialPricing ?? special;
      const freshSpecialDiscount = freshSpecial?.has_special_pricing
        ? freshSpecial.total_discount
        : 0;
      const freshSubmitTotal = Math.max(
        0,
        (freshFeeBreakdown ? freshFeeBreakdown.total : subtotal) -
          freshSpecialDiscount,
      );
      // The server takes the promo off total_amount, so it must be the total the promo was
      // checked on; if that moved, show the new total and ask for Apply again (web OnsiteBooking).
      if (promoTotalChanged(!!promoResult?.valid, promoAppliedOn, freshSubmitTotal)) {
        setFeeBreakdown(freshFeeBreakdown);
        setSpecial(freshSpecial);
        setPromoAppliedOn(null);
        setPromoResult({ valid: false, discountAmount: 0, message: TOTAL_CHANGED_MESSAGE, balance: null });
        setToast({ message: TOTAL_CHANGED_MESSAGE, type: "error" });
        return;
      }
      const freshGiftDiscount = giftResult?.valid
        ? giftCardTakes(giftResult.balance ?? giftResult.discountAmount, freshSubmitTotal, promoDiscount)
        : 0;
      const freshNetTotal = afterCodes(freshSubmitTotal, promoDiscount, freshGiftDiscount);
      const freshDeposit = depositFor(pkg, freshNetTotal);
      // Same branching as the `dueNow` memo, just fed the fresh total.
      const freshDueNow =
        paymentMethod === "paylater"
          ? 0
          : paymentMethod === "in-store" && inStoreTyped > 0
            ? Math.min(inStoreTyped, freshNetTotal)
            : paymentType === "custom"
              ? Math.min(
                  Math.max(0, Number(customAmount) || 0),
                  freshNetTotal,
                )
              : paymentType === "partial" && freshDeposit > 0
                ? freshDeposit
                : freshNetTotal;
      const freshAmountPaid = freshDueNow;

      // The shared rule, not a bare `>=`: a fully paid booking whose total
      // arrives a hundredth of a cent off would otherwise be created as
      // "partial" and need chasing for a balance of nothing.
      const paymentStatus = derivePaymentStatus(
        freshAmountPaid,
        freshNetTotal,
      );

      // a retry for a different package, time, space or party size is a new
      // checkout: keeping the old key would be told the earlier booking went through
      const attempt = JSON.stringify([pkg.id, scheduledDate, slot.startTime, slot.roomId ?? null, participants]);
      if (checkoutAttemptRef.current !== null && checkoutAttemptRef.current !== attempt) {
        checkoutKeyRef.current = newCheckoutKey();
      }
      checkoutAttemptRef.current = attempt;

      const created = await createBooking(token, {
        guest_name: customerName.trim(),
        guest_email: customerEmail.trim() || undefined,
        guest_phone: customerPhone.trim() || undefined,
        guest_address: address.trim() || undefined,
        guest_city: city.trim() || undefined,
        guest_state: stateField.trim() || undefined,
        guest_zip: zip.trim() || undefined,
        guest_country: country.trim() || undefined,
        location_id: effectiveLocationId,
        package_id: pkg.id,
        room_id: slot.roomId ?? undefined,
        overlap_override_token: overrideTokenRef.current ?? undefined,
        checkout_key: checkoutKeyRef.current,
        type: "package",
        booking_date: scheduledDate,
        booking_time: slot.startTime,
        participants,
        duration,
        duration_unit: unit,
        total_amount: freshSubmitTotal,
        amount_paid: freshAmountPaid,
        payment_method: paymentMethod,
        // Web parity: in-store confirms immediately, pay-later is pending, and
        // the card leg sends neither — the charge endpoint sets both once the
        // gateway approves.
        ...(paymentMethod === "in-store"
          ? { status: "confirmed" as const, payment_status: paymentStatus }
          : paymentMethod === "paylater"
            ? { payment_status: "pending" as const }
            : {}),
        notes: notes.trim() || undefined,
        additional_addons: additionalAddons.length
          ? additionalAddons
          : undefined,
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
        sent_email_to_staff: sendStaffEmail,
        applied_fees: buildAppliedFees(freshFeeBreakdown).length
          ? buildAppliedFees(freshFeeBreakdown)
          : null,
        // the server redeems the codes and adds their value to discount_amount itself
        promo_code: promoResult?.valid ? promoCode.trim() : undefined,
        gift_card_code: giftResult?.valid ? giftCode.trim() : undefined,
        discount_amount:
          freshSpecialDiscount > 0 ? freshSpecialDiscount : undefined,
        applied_discounts: buildAppliedDiscounts(freshSpecial).length
          ? buildAppliedDiscounts(freshSpecial)
          : null,
        send_email: sendEmail,
      });
      const { id, referenceNumber, customerId } = created;

      // Mirror the web: record the collected amount as a payment (in-store). The
      // booking stands whatever happens here — but unlike the web, a payment that
      // was not recorded (or not confirmed) is told to staff, never swallowed.
      let recording: RecordingOutcome | null = null;
      // never more than the total the server saved (web OnsiteBooking)
      const recordedAmount = Math.min(freshAmountPaid, created.totalAmount);
      if (freshAmountPaid > 0 && paymentMethod === "in-store") {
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

      // Go by what the server saved, not what this screen computed (web OnsiteBooking): it may
      // have confirmed the booking already, and the card is never charged more than it still owes.
      const serverDue =
        Math.round((created.totalAmount - created.amountPaid) * 100) / 100;
      // Paying in full charges what the server says is due, whatever this screen worked out.
      const chargeAmount =
        paymentType === "full" ? serverDue : Math.min(freshAmountPaid, serverDue);

      if (isCardPayment && created.status === "confirmed") {
        // Nothing left to charge (a gift card covered it), so no charge sends the confirmation
        // email with its QR — store it here instead.
        const qrCode = referenceNumber
          ? await qr.generate(referenceNumber)
          : null;
        if (qrCode) {
          try {
            await storeBookingQrCode(token, id, qrCode, sendEmail);
          } catch {
            // The booking is confirmed either way; staff can resend the confirmation.
          }
        }
      } else if (isCardPayment && !(chargeAmount > 0)) {
        await rollbackBooking(token, id);
        markBookingsStale();
        const message =
          "The server found nothing to charge for this booking, so the card was not charged. Check the total and try again.";
        setPaymentError(message);
        Alert.alert("Payment failed", message);
        return;
      } else if (isCardPayment) {
        // The web encodes the booking's reference number (not its id) — that is
        // what the check-in scanner reads off a booking QR.
        const qrCode = referenceNumber
          ? await qr.generate(referenceNumber)
          : null;

        let response;
        try {
          response = await processCardPayment(
            token,
            {
              cardNumber: cardNumber.replace(/\s/g, ""),
              month: cardMonth,
              year: cardYear,
              cardCode: cardCvv,
            },
            authorizeCredentials!,
            {
              location_id: effectiveLocationId,
              amount: chargeAmount,
              order_id: `P${pkg.id}-${String(Date.now()).slice(-8)}`,
              description: `On-Site Booking: ${pkg.name}`,
              customer_id: customerId ?? undefined,
              payable_id: id,
              payable_type: PAYMENT_TYPE.BOOKING,
              send_email: sendEmail,
              qr_code: qrCode ?? undefined,
              customer: {
                first_name: firstName.trim(),
                last_name: lastName.trim(),
                email: customerEmail.trim(),
                phone: customerPhone.trim(),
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

      // An approval belongs to the booking it was given for, and that booking is now saved. The
      // screen is normally popped from here, but the approval must not be able to reach a second
      // booking even if it were not — one PIN would otherwise wave through the rest of the shift.
      overrideTokenRef.current = null;
      sideEffectsAcceptedRef.current = false;
      setOverrideGate(null);
      // this attempt is finished: the next booking from this screen is a new checkout
      checkoutKeyRef.current = newCheckoutKey();

      markBookingsStale();
      // The booking exists; its in-store payment may not be recorded. That is
      // the last thing staff see here, and only "Done" leaves the screen.
      const unrecorded = recording
        ? createdRecordNotice(recording, {
            createdTitle: "Booking created",
            subject: "booking",
            reference: referenceNumber ?? `#${id}`,
            amountText: money(recordedAmount),
          })
        : null;
      const note = recording ? recordedNote(recording) : null;
      Alert.alert(
        unrecorded?.title ?? "Booking created",
        unrecorded?.message ??
          `Reference: ${referenceNumber ?? id}${note ? `\n\n${note}` : ""}`,
        [{ text: "Done", onPress: () => router.back() }],
      );
    } catch (err) {
      // The server saw a conflict the page could not — a space taken, or a break added, since it
      // loaded. Open the same PIN gate rather than leave staff with an error they cannot act on.
      // A card booking gets here too: the refusal is the booking's, not the card's, so it must
      // never be dressed up as a payment problem the card had no part in.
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
        // an empty list would offer staff a confirm button that only re-runs the same refusal
        if (conflicts.length > 0) {
          setPaymentError("");
          setOverrideGate({ conflicts, onlineSlotsLost: [] });
          return;
        }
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

  return (
    <View className="flex-1 bg-gray-50 dark:bg-black">
      {/* Off-screen QR, mounted only while a receipt QR is being generated. */}
      {qr.node}

      {/* Header */}
      <View className="w-full border-b border-gray-100 bg-white px-5 pb-5 pt-12 dark:border-neutral-800 dark:bg-neutral-900">
        <View className="flex-row items-center justify-between">
          <Pressable
            onPress={() => router.back()}
            className="rounded-full bg-gray-100 p-2 dark:bg-neutral-800"
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Feather name="chevron-left" size={20} color={headerIcon} />
          </Pressable>
          <Text className="text-lg font-bold text-gray-900 dark:text-white">
            New Booking
          </Text>
          <View style={{ width: 36 }} />
        </View>
      </View>

      <StepIndicator step={step} />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={Platform.OS === "ios" ? 8 : 0}
      >
        <ScrollView
          ref={scrollRef}
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            padding: 20,
            paddingBottom: insets.bottom + 24,
          }}
        >
          {/* Step heading, matching the web wizard's per-step <h2>. */}
          <Text className="mb-4 text-xl font-bold text-gray-900 dark:text-white">
            {STEP_HEADINGS[step - 1]}
          </Text>

          {/* ============================ STEP 1 — PACKAGE ==================== */}
          {step === 1 && (
            <>
              {slotPrefill.hasAny && !slotPrefill.packageId && (
                <View className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 dark:border-blue-900/40 dark:bg-blue-900/10">
                  <Text className="text-xs font-medium text-blue-700 dark:text-blue-300">
                    Date and time carried over from the schedule — choose a
                    package to continue.
                  </Text>
                </View>
              )}

              {showNarrowedPackages ? (
                <Section icon="package" title="Suggested Packages">
                  <Text className="mb-3 text-xs text-gray-400 dark:text-gray-500">
                    Showing the{" "}
                    {slotPackages.length || slotPrefill.packageIds.length}{" "}
                    package
                    {(slotPackages.length || slotPrefill.packageIds.length) ===
                    1
                      ? ""
                      : "s"}{" "}
                    that run in this space at the time you picked.
                  </Text>
                  {loadingSlotPackages ? (
                    <View className="py-8 items-center">
                      <ActivityIndicator color={PRIMARY} />
                    </View>
                  ) : (
                    slotPackages.map((p) => {
                      const active = pkg?.id === p.id;
                      const picking = pickingId === p.id;
                      return (
                        <Pressable
                          key={p.id}
                          onPress={() => pickPackage(p)}
                          disabled={pickingId != null}
                          className={`rounded-lg border p-4 mb-3 ${
                            active
                              ? "border-[#0644C7] bg-[#0644C7]/5"
                              : "border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                          }`}
                        >
                          <View className="flex-row items-start justify-between gap-3">
                            <Text
                              className="flex-1 text-base font-bold text-gray-900 dark:text-white"
                              numberOfLines={2}
                            >
                              {p.name}
                            </Text>
                            <Text className="text-lg font-bold text-[#0644C7] dark:text-blue-400">
                              {money(p.price)}
                            </Text>
                          </View>
                          <View className="mt-2 flex-row flex-wrap items-center gap-2">
                            {p.availableOnline === false && (
                              <BackendOnlyBadge size="xs" isActive={p.isActive} />
                            )}
                            {p.duration > 0 && (
                              <View className="flex-row items-center gap-1 rounded border border-purple-200 px-2 py-1 dark:border-purple-900/50">
                                <Feather
                                  name="clock"
                                  size={10}
                                  color="#9333EA"
                                />
                                <Text className="text-[11px] text-purple-700 dark:text-purple-300">
                                  {formatDuration(p.duration, p.durationUnit)}
                                </Text>
                              </View>
                            )}
                            {picking && (
                              <ActivityIndicator size="small" color={PRIMARY} />
                            )}
                            {active && !picking && (
                              <Feather
                                name="check-circle"
                                size={16}
                                color={PRIMARY}
                              />
                            )}
                          </View>
                        </Pressable>
                      );
                    })
                  )}
                  <Pressable
                    onPress={() => setShowAllPackages(true)}
                    className="mt-1 py-3 items-center rounded-xl border border-gray-200 dark:border-neutral-700"
                  >
                    <Text className="text-sm font-semibold text-[#0644C7]">
                      Show all packages
                    </Text>
                  </Pressable>
                </Section>
              ) : (
                <>
                  {/* Location filter (company admin) — inline chips, optional. */}
                  {isCompanyAdmin && locationOptions.length > 0 && (
                    <Section icon="map-pin" title="Location">
                      <Text className="mb-3 text-xs text-gray-400 dark:text-gray-500">
                        Optional — narrow the package list to one location.
                      </Text>
                      <View className="flex-row flex-wrap gap-2">
                        {[
                          { id: "all" as const, name: "All Locations" },
                          ...locationOptions,
                        ].map((o) => {
                          const active =
                            (o.id === "all" && selectedLocationId == null) ||
                            o.id === selectedLocationId;
                          return (
                            <Pressable
                              key={String(o.id)}
                              onPress={() => {
                                setSelectedLocationId(
                                  o.id === "all" ? null : o.id,
                                );
                                setPkg(null);
                              }}
                              className={`px-3 py-2 rounded-full border ${
                                active
                                  ? "bg-[#0644C7] border-[#0644C7]"
                                  : "bg-white dark:bg-neutral-900 border-gray-200 dark:border-neutral-700"
                              }`}
                            >
                              <Text
                                className={`text-xs font-medium ${
                                  active
                                    ? "text-white"
                                    : "text-gray-700 dark:text-gray-200"
                                }`}
                                numberOfLines={1}
                              >
                                {o.name}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </Section>
                  )}

                  {/* Package list — rendered IN-PAGE (like the web renderStep1), not
                  in a Modal/BottomSheet, with an inline search box. */}
                  <Section icon="package" title="Packages">
                    <View className="h-12 flex-row items-center gap-2 bg-white dark:bg-neutral-900 px-4 rounded-lg border border-gray-300 dark:border-neutral-700 mb-4">
                      <Feather name="search" size={16} color="#9CA3AF" />
                      <TextInput
                        value={packageSearch}
                        onChangeText={setPackageSearch}
                        placeholder="Search packages by name, category, or description..."
                        placeholderTextColor="#9CA3AF"
                        className="flex-1 text-sm text-gray-900 dark:text-white"
                      />
                    </View>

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
                      <>
                        {packageItems.map((p) => {
                          const active = pkg?.id === p.id;
                          const picking = pickingId === p.id;
                          return (
                            <Pressable
                              key={p.id}
                              onPress={() => pickPackage(p)}
                              disabled={pickingId != null}
                              className={`rounded-lg border p-4 mb-3 ${
                                active
                                  ? "border-[#0644C7] bg-[#0644C7]/5"
                                  : "border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                              }`}
                            >
                              {/* Name + price, price right-aligned with its unit */}
                              <View className="flex-row items-start justify-between gap-3">
                                <Text
                                  className="flex-1 text-base font-bold text-gray-900 dark:text-white"
                                  numberOfLines={2}
                                >
                                  {p.name}
                                </Text>
                                <View className="items-end">
                                  <View className="flex-row items-start">
                                    <Text className="text-[10px] text-gray-400 mt-1">
                                      $
                                    </Text>
                                    <Text className="text-2xl font-bold text-[#0644C7] dark:text-blue-400">
                                      {p.price % 1 === 0
                                        ? p.price
                                        : p.price.toFixed(2)}
                                    </Text>
                                  </View>
                                  <Text className="text-[10px] text-gray-500 dark:text-gray-400">
                                    per booking
                                  </Text>
                                </View>
                              </View>

                              {!!p.description && (
                                <Text
                                  numberOfLines={3}
                                  className="mt-1 text-xs leading-5 text-gray-600 dark:text-gray-300"
                                >
                                  {p.description}
                                </Text>
                              )}

                              {/* Chips: location · category · duration · capacity */}
                              <View className="mt-3 flex-row flex-wrap items-center gap-2">
                                {p.availableOnline === false && (
                                  <BackendOnlyBadge size="xs" isActive={p.isActive} />
                                )}
                                {!!p.locationName && (
                                  <View className="flex-row items-center gap-1 rounded border border-blue-200 px-2 py-1 dark:border-blue-900/50">
                                    <Feather
                                      name="map-pin"
                                      size={10}
                                      color={PRIMARY}
                                    />
                                    <Text className="text-[11px] text-[#0644C7] dark:text-blue-300">
                                      {p.locationName}
                                    </Text>
                                  </View>
                                )}
                                {!!p.category && (
                                  <View className="flex-row items-center gap-1 rounded border border-gray-200 px-2 py-1 dark:border-neutral-700">
                                    <Feather
                                      name="tag"
                                      size={10}
                                      color="#6B7280"
                                    />
                                    <Text className="text-[11px] text-gray-700 dark:text-gray-200">
                                      {normalizeCategory(p.category)}
                                    </Text>
                                  </View>
                                )}
                                {p.duration > 0 && (
                                  <View className="flex-row items-center gap-1 rounded border border-purple-200 px-2 py-1 dark:border-purple-900/50">
                                    <Feather
                                      name="clock"
                                      size={10}
                                      color="#9333EA"
                                    />
                                    <Text className="text-[11px] text-purple-700 dark:text-purple-300">
                                      {formatDuration(
                                        p.duration,
                                        p.durationUnit,
                                      )}
                                    </Text>
                                  </View>
                                )}
                                {p.maxParticipants > 0 && (
                                  <View className="flex-row items-center gap-1 rounded border border-green-200 px-2 py-1 dark:border-green-900/50">
                                    <Feather
                                      name="users"
                                      size={10}
                                      color="#16A34A"
                                    />
                                    <Text className="text-[11px] text-green-700 dark:text-green-300">
                                      Up to {p.maxParticipants}
                                    </Text>
                                  </View>
                                )}
                                {picking && (
                                  <ActivityIndicator
                                    size="small"
                                    color={PRIMARY}
                                  />
                                )}
                                {active && !picking && (
                                  <Feather
                                    name="check-circle"
                                    size={16}
                                    color={PRIMARY}
                                  />
                                )}
                              </View>
                            </Pressable>
                          );
                        })}

                        {pkgPage < pkgLastPage && (
                          <Pressable
                            onPress={loadMorePackages}
                            disabled={loadingMore}
                            className="mt-1 py-3 items-center rounded-xl border border-gray-200 dark:border-neutral-700"
                          >
                            {loadingMore ? (
                              <ActivityIndicator size="small" color={PRIMARY} />
                            ) : (
                              <Text className="text-sm font-semibold text-[#0644C7]">
                                Load more
                              </Text>
                            )}
                          </Pressable>
                        )}
                      </>
                    )}
                  </Section>
                </>
              )}
            </>
          )}

          {/* ============================ STEP 2 — DATE & TIME =============== */}
          {step === 2 && pkg && (
            <Section icon="calendar" title="Select Date">
              {/* Inline month grid — past days are unavailable, today onward
                  selectable, matching the web's Select Date card. */}
              <MonthCalendar
                value={scheduledDate}
                dealDates={dealDates}
                onSelect={(key) => {
                  setScheduledDate(key);
                  setSlot(null);
                }}
              />
              <SpecialDealNote
                deals={specialDeals}
                selectedDate={scheduledDate}
                applied={!!special?.has_special_pricing}
                unit={pkg.pricingType === "per_person" ? "person" : "booking"}
                checkFailed={specialState === "failed"}
                onRetry={retrySpecial}
                className="mt-3"
              />

              {/* Participants — moved here from the add-ons step so the web's
                  "Number of Participants" sits with date + time. */}
              <View className="mt-5 border-t border-gray-100 pt-4 dark:border-neutral-800">
                <View className="mb-2 flex-row items-center gap-1.5">
                  <Feather name="users" size={14} color="#6B7280" />
                  <Text className="text-sm font-semibold text-gray-800 dark:text-gray-100">
                    Number of Participants
                  </Text>
                </View>
                <View className="flex-row items-center gap-3">
                  <Stepper
                    value={participants}
                    onChange={(n) => setParticipants(clampParticipants(n, pkg))}
                    min={participantMin(pkg)}
                    max={participantMax(pkg) ?? 99}
                  />
                  <Text className="text-xs text-gray-500 dark:text-gray-400">
                    {pkg.minParticipants > 0
                      ? `${pkg.minParticipants} included`
                      : ""}
                    {pkg.minParticipants > 0 && pkg.maxParticipants > 0
                      ? " • "
                      : ""}
                    {pkg.maxParticipants > 0
                      ? `Max: ${pkg.maxParticipants}`
                      : ""}
                  </Text>
                </View>
              </View>

              {/* Time slots — radio cards showing start and end, as on the web.
                  With no usable schedule at this venue there is nothing to pick,
                  so the Call to Book card takes their place. */}
              <View className="mt-5 border-t border-gray-100 pt-4 dark:border-neutral-800">
                {callToBook ? (
                  <CallToBookCard
                    venueName={venueName}
                    venuePhone={venuePhone}
                    itemLabel="package"
                    onRequestCall={() => setCallToBookOpen(true)}
                  />
                ) : (
                  <>
                    <View className="mb-2 flex-row items-center gap-1.5">
                      <Feather name="clock" size={14} color="#6B7280" />
                      <Text className="text-sm font-semibold text-gray-800 dark:text-gray-100">
                        Select Time Slot
                      </Text>
                    </View>

                    {walkInSlot &&
                      slot &&
                      isWalkInStart(slot.startTime) &&
                      slot.roomId === walkInSlot.roomId && (
                        <View
                          className={`mb-3 flex-row flex-wrap items-center gap-2 rounded-lg border px-3 py-2 ${
                            walkInOverlapMinutes > 0
                              ? "border-rose-300 bg-rose-50 dark:border-rose-900/40 dark:bg-rose-900/10"
                              : walkInAlreadyStarted
                                ? "border-blue-200 bg-blue-50 dark:border-blue-900/40 dark:bg-blue-900/10"
                                : "border-amber-200 bg-amber-50 dark:border-amber-900/40 dark:bg-amber-900/10"
                          }`}
                        >
                          <Text
                            className={`rounded-full px-1.5 py-0.5 text-xs font-semibold ${
                              walkInOverlapMinutes > 0
                                ? "bg-rose-200 text-rose-900 dark:bg-rose-900/40 dark:text-rose-300"
                                : walkInAlreadyStarted
                                  ? "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300"
                                  : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                            }`}
                          >
                            {walkInOverlapMinutes > 0
                              ? "Overlap"
                              : walkInAlreadyStarted
                                ? "Already started"
                                : "Off the customer grid"}
                          </Text>
                          <Text
                            className={`flex-1 text-xs ${
                              walkInOverlapMinutes > 0
                                ? "text-rose-800 dark:text-rose-300"
                                : walkInAlreadyStarted
                                  ? "text-blue-800 dark:text-blue-300"
                                  : "text-amber-800 dark:text-amber-300"
                            }`}
                          >
                            Starting at {formatTime(slot.startTime)} — this is
                            the time that will be recorded. Customers only see
                            this package&apos;s scheduled start times; staff are
                            not limited to them.
                            {walkInOverlapMinutes > 0
                              ? ` It runs ${walkInOverlapMinutes} min into the next booking in this space, which starts at ${formatTime(minutesToClock(slotPrefill.nextBookingMinutes ?? 0))} — the schedule will flag both bookings as overlapping.`
                              : walkInAlreadyStarted
                                ? " That start time has already gone by, so it is no longer offered to customers."
                                : ""}
                          </Text>
                        </View>
                      )}

                    {!scheduledDate ? (
                      <View className="rounded-lg bg-gray-50 p-4 dark:bg-neutral-800/50">
                        <Text className="text-center text-sm text-gray-500 dark:text-gray-400">
                          Pick a date to see available times.
                        </Text>
                      </View>
                    ) : timesLoading ? (
                      <View className="py-6 items-center">
                        <ActivityIndicator color={PRIMARY} />
                      </View>
                    ) : displayedSlots.length === 0 ? (
                      <View className="rounded-lg bg-gray-50 p-4 dark:bg-neutral-800/50">
                        {/* Read out when it appears, and dark enough to read (web ae7c0bc). */}
                        <Text
                          accessibilityLiveRegion="polite"
                          className="text-center text-sm text-gray-600 dark:text-gray-300"
                        >
                          No start times available on this date. Please try
                          another day.
                        </Text>
                      </View>
                    ) : (
                      <View className="flex-row flex-wrap -m-1">
                        {displayedSlots.map((s) => {
                          const active =
                            slot?.startTime === s.startTime &&
                            slot?.roomId === s.roomId;
                          const isWalkIn = isWalkInStart(s.startTime);
                          const soldOut =
                            !isWalkIn && isSoldOut(s.remainingTickets);
                          return (
                            <View
                              key={`${s.startTime}-${s.roomId ?? "auto"}`}
                              style={{ width: "50%" }}
                              className="p-1"
                            >
                              <Pressable
                                onPress={() => setSlot(s)}
                                disabled={soldOut}
                                accessibilityRole="radio"
                                accessibilityState={{
                                  selected: active,
                                  disabled: soldOut,
                                }}
                                className={`rounded-lg border-2 p-3 ${
                                  soldOut
                                    ? "border-gray-200 bg-gray-50 opacity-50 dark:border-neutral-800 dark:bg-neutral-900"
                                    : active
                                      ? "border-[#0644C7] bg-[#0644C7]/5"
                                      : "border-gray-200 dark:border-neutral-700"
                                }`}
                              >
                                {/* Radio, time and the seats-left pill share the top
                                row, the pill pushed to the far edge — the web's
                                `flex items-center` + `ml-auto`. */}
                                <View className="flex-row items-center gap-2">
                                  <Feather
                                    name={active ? "check-circle" : "circle"}
                                    size={14}
                                    color={
                                      soldOut
                                        ? "#D1D5DB"
                                        : active
                                          ? PRIMARY
                                          : "#9CA3AF"
                                    }
                                  />
                                  <Text
                                    className={`text-sm font-semibold ${
                                      soldOut
                                        ? "text-gray-400 dark:text-gray-500"
                                        : "text-gray-900 dark:text-white"
                                    }`}
                                  >
                                    {formatTime(s.startTime)}
                                  </Text>
                                  {isWalkIn ? (
                                    <View
                                      className={`ml-auto rounded-full px-1.5 py-0.5 ${
                                        walkInOverlapMinutes > 0
                                          ? "bg-rose-200 dark:bg-rose-900/40"
                                          : walkInAlreadyStarted
                                            ? "bg-blue-100 dark:bg-blue-900/40"
                                            : "bg-amber-100 dark:bg-amber-900/40"
                                      }`}
                                    >
                                      <Text
                                        className={`text-[11px] font-semibold ${
                                          walkInOverlapMinutes > 0
                                            ? "text-rose-900 dark:text-rose-300"
                                            : walkInAlreadyStarted
                                              ? "text-blue-800 dark:text-blue-300"
                                              : "text-amber-800 dark:text-amber-300"
                                        }`}
                                      >
                                        {walkInOverlapMinutes > 0
                                          ? "Overlap"
                                          : walkInAlreadyStarted
                                            ? "Already started"
                                            : "Walk-in"}
                                      </Text>
                                    </View>
                                  ) : (
                                    /* Live seats left in this slot — red when sold
                                 out, amber at 3 or fewer, else emerald
                                 (web OnsiteBooking). */
                                    s.remainingTickets != null && (
                                      <View
                                        className={`ml-auto rounded-full px-1.5 py-0.5 ${
                                          soldOut
                                            ? "bg-red-100 dark:bg-red-900/30"
                                            : isLowRemaining(s.remainingTickets)
                                              ? "bg-amber-100 dark:bg-amber-900/30"
                                              : "bg-emerald-100 dark:bg-emerald-900/30"
                                        }`}
                                      >
                                        <Text
                                          className={`text-[11px] font-semibold ${
                                            soldOut
                                              ? "text-red-800 dark:text-red-300"
                                              : isLowRemaining(
                                                    s.remainingTickets,
                                                  )
                                                ? "text-amber-800 dark:text-amber-300"
                                                : "text-emerald-800 dark:text-emerald-300"
                                          }`}
                                        >
                                          {soldOut
                                            ? "Sold out"
                                            : `${s.remainingTickets} left`}
                                        </Text>
                                      </View>
                                    )
                                  )}
                                </View>
                                {/* Indented past the radio so it lines up under the
                                start time, like the web's `ml-6`. */}
                                <Text className="ml-[22px] text-xs text-gray-500 dark:text-gray-400">
                                  to {formatTime(s.endTime)}
                                </Text>
                              </Pressable>
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </>
                )}
              </View>

              {/* Session duration — the web's footer row on this card. */}
              <View className="mt-4 flex-row items-center justify-between rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 dark:border-neutral-700 dark:bg-neutral-800/50">
                <View className="flex-row items-center gap-1.5">
                  <Feather name="clock" size={14} color="#6B7280" />
                  <Text className="text-sm font-medium text-gray-600 dark:text-gray-300">
                    Session Duration
                  </Text>
                </View>
                <Text className="text-sm font-semibold text-gray-900 dark:text-white">
                  {formatDuration(pkg.duration, pkg.durationUnit)}
                </Text>
              </View>
            </Section>
          )}

          {/* ============================ STEP 3 — ADD-ONS & DETAILS ======== */}
          {step === 3 && pkg && (
            <>
              {pkg.addOns.length > 0 && (
                <Section icon="plus-circle" title="Package Add-ons">
                  {pkg.addOns.map((a) => {
                    const forced = isForceAddOn(a, pkg.id);
                    const minQty = forced
                      ? Math.max(1, getAddOnMinQuantity(a, pkg.id))
                      : getAddOnMinQuantity(a, pkg.id);
                    const setQty = (n: number) =>
                      setAddonQty((p) => ({
                        ...p,
                        [a.id]: clampAddOnQuantity(a, pkg.id, p[a.id] ?? 0, n),
                      }));
                    return (
                      <AddOnRow
                        key={a.id}
                        name={a.name}
                        price={money(a.price)}
                        qty={addonQty[a.id] ?? 0}
                        image={a.image}
                        note={
                          forced
                            ? `Required · min ${minQty}`
                            : minQty > 1
                              ? `Min ${minQty}`
                              : null
                        }
                        noteTone={forced ? "required" : "muted"}
                        min={forced ? minQty : 0}
                        max={a.maxQuantity ?? DEFAULT_MAX_QUANTITY}
                        onAdd={() => setQty((addonQty[a.id] ?? 0) + 1)}
                        onChange={setQty}
                      />
                    );
                  })}
                </Section>
              )}

              {pkg.attractions.length > 0 && (
                <Section icon="zap" title="Attractions">
                  {pkg.attractions.map((a) => {
                    const minQty = a.minQuantity ?? 0;
                    const setQty = (n: number) =>
                      setAttractionQty((p) => ({
                        ...p,
                        [a.id]: clampAddOnQuantity(a, null, p[a.id] ?? 0, n),
                      }));
                    return (
                      <AddOnRow
                        key={a.id}
                        name={a.name}
                        price={`${money(a.price)}${a.pricingType === "per_person" ? " /person" : ""}`}
                        qty={attractionQty[a.id] ?? 0}
                        image={a.image}
                        note={minQty > 1 ? `Min ${minQty}` : null}
                        max={a.maxQuantity ?? DEFAULT_MAX_QUANTITY}
                        onAdd={() => setQty((attractionQty[a.id] ?? 0) + 1)}
                        onChange={setQty}
                      />
                    );
                  })}
                </Section>
              )}

              {pkg.addOns.length === 0 && pkg.attractions.length === 0 && (
                <Section icon="plus-circle" title="Package Add-ons">
                  <Text className="py-4 text-center text-sm text-gray-400 dark:text-gray-500">
                    No add-ons or attractions available for this package.
                  </Text>
                </Section>
              )}
            </>
          )}

          {/* ============================ STEP 4 — CUSTOMER ================= */}
          {step === 4 && (
            <>
              <Section icon="user" title="Contact Details">
                <InputField
                  label="Email Address (optional)"
                  value={customerEmail}
                  onChangeText={setCustomerEmail}
                  placeholder="john.doe@example.com"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  error={
                    customerEmail.trim() && !isBlankOrValidEmail(customerEmail)
                      ? "Enter a valid email address, or leave it blank."
                      : undefined
                  }
                />
                <EmailSuggestions
                  value={customerEmail}
                  onSelect={setCustomerEmail}
                  suppressed={showCustomerList}
                />
                <Text className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  {customerEmail.trim()
                    ? "We'll auto-fill info if this customer exists"
                    : "Leave blank for a walk-in — no confirmation email will be sent"}
                </Text>
                {showCustomerList && (
                  <View className="mt-2 rounded-lg border border-gray-200 dark:border-neutral-700 overflow-hidden">
                    {foundCustomers.slice(0, 5).map((c) => (
                      <Pressable
                        key={c.id}
                        onPress={() => selectCustomer(c)}
                        className="px-4 py-3 border-b border-gray-100 dark:border-neutral-800 active:bg-gray-50 dark:active:bg-neutral-800"
                      >
                        <Text className="text-sm font-medium text-gray-900 dark:text-white">
                          {`${c.firstName} ${c.lastName}`.trim()}
                        </Text>
                        <Text className="text-xs text-gray-500 dark:text-gray-400">
                          {c.email}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}

                <View className="mt-4 flex-row gap-3">
                  <View className="flex-1">
                    <InputField
                      label="First Name *"
                      value={firstName}
                      onChangeText={setFirstName}
                      placeholder="John"
                    />
                  </View>
                  <View className="flex-1">
                    <InputField
                      label="Last Name *"
                      value={lastName}
                      onChangeText={setLastName}
                      placeholder="Doe"
                    />
                  </View>
                </View>

                <View className="mt-4">
                  <InputField
                    label="Phone Number *"
                    value={customerPhone}
                    onChangeText={setCustomerPhone}
                    placeholder="+1 (555) 123-4567"
                    keyboardType="phone-pad"
                  />
                </View>
              </Section>

              {/* Discounts & Promotions — validated against the current subtotal;
                  the codes are redeemed server-side when the booking is created. */}
              <Section icon="gift" title="Discounts &amp; Promotions">
                <FieldLabel>Gift Card Code</FieldLabel>
                <View className="flex-row items-center gap-2">
                  <View className="flex-1">
                    <InputField
                      label=""
                      value={giftCode}
                      // an edited code is no longer the one that was validated and will be sent
                      onChangeText={(t) => {
                        setGiftCode(t);
                        setGiftResult(null);
                      }}
                      placeholder="GIFT-XXXX"
                      autoCapitalize="characters"
                    />
                  </View>
                  <Pressable
                    onPress={() => applyCode("gift")}
                    disabled={codeBusy !== null || !giftCode.trim()}
                    className={`h-14 items-center justify-center rounded-lg bg-[#0644C7] px-5 ${
                      codeBusy !== null || !giftCode.trim()
                        ? "opacity-50"
                        : "active:opacity-90"
                    }`}
                  >
                    {codeBusy === "gift" ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text className="text-sm font-semibold text-white">
                        Apply
                      </Text>
                    )}
                  </Pressable>
                </View>
                {!!giftResult && (
                  <Text
                    className={`mt-1 text-xs ${
                      giftResult.valid
                        ? "text-green-600 dark:text-green-400"
                        : "text-red-500"
                    }`}
                  >
                    {giftResult.valid
                      ? `Applied — ${money(giftDiscount)} off${
                          giftResult.balance != null
                            ? ` (balance ${money(giftResult.balance)})`
                            : ""
                        }`
                      : giftResult.message}
                  </Text>
                )}

                <View className="mt-4">
                  <FieldLabel>Promo Code</FieldLabel>
                  <View className="flex-row items-center gap-2">
                    <View className="flex-1">
                      <InputField
                        label=""
                        value={promoCode}
                        onChangeText={(t) => {
                          setPromoCode(t);
                          setPromoResult(null);
                          setPromoAppliedOn(null);
                        }}
                        placeholder="PROMO-XXXX"
                        autoCapitalize="characters"
                      />
                    </View>
                    <Pressable
                      onPress={() => applyCode("promo")}
                      disabled={codeBusy !== null || !promoCode.trim()}
                      className={`h-14 items-center justify-center rounded-lg bg-[#0644C7] px-5 ${
                        codeBusy !== null || !promoCode.trim()
                          ? "opacity-50"
                          : "active:opacity-90"
                      }`}
                    >
                      {codeBusy === "promo" ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text className="text-sm font-semibold text-white">
                          Apply
                        </Text>
                      )}
                    </Pressable>
                  </View>
                  {!!promoResult && (
                    <Text
                      className={`mt-1 text-xs ${
                        promoResult.valid
                          ? "text-green-600 dark:text-green-400"
                          : "text-red-500"
                      }`}
                    >
                      {promoResult.valid
                        ? `Applied — ${money(promoResult.discountAmount)} off`
                        : promoResult.message}
                    </Text>
                  )}
                </View>

                {/* Raw TextInput so the multi-line placeholder wraps instead of
                    being clipped by InputField's fixed-height row. */}
                <View className="mt-4 border-t border-gray-100 pt-4 dark:border-neutral-800">
                  <FieldLabel>Additional Notes (Optional)</FieldLabel>
                  <View className="rounded-lg border border-gray-200 bg-white px-4 py-3 dark:border-neutral-700 dark:bg-neutral-900">
                    <TextInput
                      value={notes}
                      onChangeText={setNotes}
                      placeholder="Any special requests, dietary restrictions, or important information..."
                      placeholderTextColor="#9CA3AF"
                      multiline
                      textAlignVertical="top"
                      className="min-h-[88px] text-base text-gray-900 dark:text-white"
                    />
                  </View>
                </View>
              </Section>

              {/* Guest of Honor — only for packages that track one. */}
              {pkg?.hasGuestOfHonor && (
                <Section icon="star" title="Guest of Honor Information">
                  <InputField
                    label="Guest of Honor Name"
                    value={gohName}
                    onChangeText={setGohName}
                    placeholder="Enter guest of honor name"
                  />
                  <View className="mt-4">
                    <InputField
                      label="Age"
                      value={gohAge}
                      onChangeText={setGohAge}
                      placeholder="Age"
                      keyboardType="number-pad"
                    />
                  </View>
                  <View className="mt-4">
                    <FieldLabel>Gender</FieldLabel>
                    <View className="flex-row gap-2">
                      {genderOptions.map((g) => {
                        const active = gohGender === g.value;
                        return (
                          <Pressable
                            key={g.value}
                            onPress={() => setGohGender(active ? "" : g.value)}
                            className={`flex-1 items-center py-2.5 rounded-lg border ${
                              active
                                ? "bg-[#0644C7] border-[#0644C7]"
                                : "bg-white dark:bg-neutral-900 border-gray-200 dark:border-neutral-700"
                            }`}
                          >
                            <Text
                              className={`text-sm font-medium ${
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
                    {!gohGender && (
                      <Text className="mt-1.5 text-xs text-gray-400 dark:text-gray-500">
                        Select Gender
                      </Text>
                    )}
                  </View>
                </Section>
              )}

              {/* Guest Address — all optional, posted as guest_* on create. */}
              <Section icon="map-pin" title="Guest Address (Optional)">
                {/* Stacked full-width — the web's grid is single-column at this size,
                    and the long labels wrap when squeezed into half a row. */}
                <InputField
                  label="Street Address (Optional)"
                  value={address}
                  onChangeText={setAddress}
                  placeholder="Enter street address"
                  autoCapitalize="words"
                />
                <View className="mt-4">
                  <InputField
                    label="City (Optional)"
                    value={city}
                    onChangeText={setCity}
                    placeholder="City"
                    autoCapitalize="words"
                  />
                </View>
                <View className="mt-4">
                  <InputField
                    label="State/Province (Optional)"
                    value={stateField}
                    onChangeText={setStateField}
                    placeholder="State/Province"
                    autoCapitalize="words"
                  />
                </View>
                <View className="mt-4">
                  <InputField
                    label="ZIP/Postal Code (Optional)"
                    value={zip}
                    onChangeText={setZip}
                    placeholder="ZIP/Postal Code"
                    autoCapitalize="characters"
                  />
                </View>
                <View className="mt-4">
                  <InputField
                    label="Country (Optional)"
                    value={country}
                    onChangeText={setCountry}
                    placeholder="Country"
                    autoCapitalize="words"
                  />
                </View>
              </Section>
            </>
          )}

          {/* ============================ STEP 5 — REVIEW & PAYMENT ========== */}
          {step === 5 && pkg && (
            <>
              {/* Review — package, booking details, customer (web's left column) */}
              <Section icon="package" title={pkg.name}>
                {!!pkg.image && (
                  <Image
                    source={{ uri: pkg.image }}
                    style={{
                      width: "100%",
                      height: 140,
                      borderRadius: 8,
                      marginBottom: 12,
                    }}
                    contentFit="cover"
                  />
                )}
                {!!pkg.description && (
                  <Text className="text-xs leading-5 text-gray-600 dark:text-gray-300">
                    {pkg.description}
                  </Text>
                )}
                <View className="mt-3 flex-row flex-wrap items-center gap-2">
                  {pkg.availableOnline === false && (
                    <BackendOnlyBadge isActive={pkg.isActive} />
                  )}
                  {!!pkg.category && (
                    <View className="rounded border border-gray-200 px-2 py-1 dark:border-neutral-700">
                      <Text className="text-[11px] text-gray-700 dark:text-gray-200">
                        {normalizeCategory(pkg.category)}
                      </Text>
                    </View>
                  )}
                  <View className="flex-row items-center gap-1 rounded border border-purple-200 px-2 py-1 dark:border-purple-900/50">
                    <Feather name="clock" size={10} color="#9333EA" />
                    <Text className="text-[11px] text-purple-700 dark:text-purple-300">
                      {pkg.duration} {pkg.durationUnit}
                    </Text>
                  </View>
                  <View className="flex-row items-center gap-1 rounded border border-green-200 px-2 py-1 dark:border-green-900/50">
                    <Feather name="users" size={10} color="#16A34A" />
                    <Text className="text-[11px] text-green-700 dark:text-green-300">
                      {participants} Participant{participants === 1 ? "" : "s"}
                    </Text>
                  </View>
                </View>
              </Section>

              <Section icon="calendar" title="Booking Details">
                <ReviewRow label="Date:" value={dateLabel ?? "—"} />
                <ReviewRow
                  label="Time:"
                  value={slot ? formatTime(slot.startTime) : "—"}
                />
                <ReviewRow
                  label="Space:"
                  value={slot?.roomName || "We’ll assign one for you"}
                />
                <ReviewRow
                  label="Duration:"
                  value={`${pkg.duration} ${pkg.durationUnit}`}
                />
              </Section>

              {chosenAttractions.length > 0 && (
                <Section icon="zap" title="Additional Attractions">
                  {chosenAttractions.map(({ item, qty, lineTotal }) => (
                    <SummaryItemRow
                      key={item.id}
                      name={item.name}
                      meta={`Quantity: ${qty} × ${money(item.price)}${
                        item.pricingType === "per_person"
                          ? ` × ${participants} participants`
                          : ""
                      }`}
                      amount={money(lineTotal)}
                    />
                  ))}
                </Section>
              )}

              {chosenAddOns.length > 0 && (
                <Section icon="plus-circle" title="Add-ons">
                  {chosenAddOns.map(({ item, qty, lineTotal }) => (
                    <SummaryItemRow
                      key={item.id}
                      image={item.image}
                      name={item.name}
                      meta={`Quantity: ${qty} × ${money(item.price)}`}
                      amount={money(lineTotal)}
                    />
                  ))}
                </Section>
              )}

              <Section icon="user" title="Customer Information">
                <ReviewRow label="Name:" value={customerName || "—"} />
                <ReviewRow label="Email:" value={customerEmail.trim() || "—"} />
                <ReviewRow label="Phone:" value={customerPhone.trim() || "—"} />
              </Section>

              {/* Payment Details — the web's right column */}
              <Section icon="credit-card" title="Payment Details">
                <FieldLabel>Payment Method</FieldLabel>
                <View className="flex-row gap-2 mb-4">
                  {(
                    [
                      {
                        v: "authorize.net",
                        label: "Online",
                        icon: "credit-card" as IconName,
                      },
                      {
                        v: "in-store",
                        label: "In-Store",
                        icon: "dollar-sign" as IconName,
                      },
                      {
                        v: "paylater",
                        label: "Pay Later",
                        icon: "clock" as IconName,
                      },
                    ] as const
                  ).map((m) => {
                    const active = paymentMethod === m.v;
                    return (
                      <Pressable
                        key={m.v}
                        onPress={() => setPaymentMethod(m.v)}
                        className={`flex-1 items-center gap-1 py-3 rounded-lg border ${
                          active
                            ? "border-[#0644C7] bg-[#0644C7]/5"
                            : "border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                        }`}
                      >
                        <Feather
                          name={m.icon}
                          size={18}
                          color={active ? PRIMARY : "#6b7280"}
                        />
                        <Text
                          className={`text-xs font-semibold ${
                            active
                              ? "text-[#0644C7] dark:text-blue-300"
                              : "text-gray-700 dark:text-gray-200"
                          }`}
                        >
                          {m.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {paymentMethod === "paylater" && (
                  <View className="mb-4 flex-row items-start gap-2 rounded-lg border border-orange-200 bg-orange-50 p-3 dark:border-orange-900/40 dark:bg-orange-900/20">
                    <Feather name="info" size={16} color="#EA580C" />
                    <View className="flex-1">
                      <Text className="text-sm font-medium text-orange-800 dark:text-orange-300">
                        Payment will be collected later
                      </Text>
                      <Text className="mt-1 text-xs text-orange-700 dark:text-orange-400">
                        No payment is being processed now. Customer will pay at
                        a later time.
                      </Text>
                    </View>
                  </View>
                )}

                {paymentMethod === "in-store" && (
                  <View className="mb-4 rounded-lg border border-green-200 bg-green-50 p-3 dark:border-green-900/40 dark:bg-green-900/20">
                    <View className="mb-3 flex-row items-start gap-2">
                      <Feather name="dollar-sign" size={16} color="#16A34A" />
                      <View className="flex-1">
                        <Text className="text-sm font-medium text-green-800 dark:text-green-300">
                          In-Store Payment
                        </Text>
                        <Text className="mt-1 text-xs text-green-700 dark:text-green-400">
                          Enter the amount paid in-store to track this payment.
                        </Text>
                      </View>
                    </View>
                    <FieldLabel>How much was paid in-store?</FieldLabel>
                    <View className="h-12 flex-row items-center rounded-lg border border-gray-300 bg-white px-3 dark:border-neutral-700 dark:bg-neutral-900">
                      <Text className="mr-1 font-medium text-gray-500">$</Text>
                      <TextInput
                        value={inStoreAmount}
                        onChangeText={setInStoreAmount}
                        placeholder="0.00"
                        placeholderTextColor="#9CA3AF"
                        keyboardType="decimal-pad"
                        className="flex-1 py-0 text-base text-gray-900 dark:text-white"
                      />
                    </View>
                    <Text className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                      Total: {money(displayTotal)} | Remaining: {money(balance)}
                    </Text>
                    {dueNow > 0 && (
                      <ReceiptNumberField
                        value={receiptInput}
                        onChangeText={setReceiptInput}
                        editable={!submitting}
                        className="mt-3"
                      />
                    )}
                  </View>
                )}

                {paymentMethod === "authorize.net" && (
                  <View className="mb-4 rounded-lg border border-gray-200 bg-gray-50 p-3 dark:border-neutral-700 dark:bg-neutral-800/50">
                    <FieldLabel>Card Details</FieldLabel>

                    {/* Web parity: the "Authorize.Net Not Configured" modal. */}
                    {authorizeUnavailable && (
                      <View className="mb-3 flex-row items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 dark:border-amber-900/40 dark:bg-amber-900/20">
                        <Feather
                          name="alert-triangle"
                          size={13}
                          color="#B45309"
                        />
                        <Text className="flex-1 text-xs text-amber-800 dark:text-amber-300">
                          This location has no active Authorize.Net account, so
                          cards can&apos;t be charged. Use In-Store or Pay
                          Later, or ask an administrator to connect the merchant
                          account.
                        </Text>
                      </View>
                    )}

                    <Text className="mb-1 text-xs font-medium text-gray-700 dark:text-gray-200">
                      Card Number
                    </Text>
                    <View
                      className={`h-11 flex-row items-center rounded-lg border px-3 ${
                        cardNumber && cardValid
                          ? "border-green-400 bg-green-50 dark:bg-green-900/20"
                          : cardNumber
                            ? "border-red-400"
                            : "border-gray-300 dark:border-neutral-700"
                      }`}
                    >
                      <TextInput
                        value={cardNumber}
                        onChangeText={(v) => setCardNumber(formatCardNumber(v))}
                        placeholder="1234 5678 9012 3456"
                        placeholderTextColor="#9CA3AF"
                        keyboardType="number-pad"
                        maxLength={19}
                        className="flex-1 py-0 text-sm text-gray-900 dark:text-white"
                      />
                      {!!cardNumber && cardValid && (
                        <Feather
                          name="check-circle"
                          size={15}
                          color="#16A34A"
                        />
                      )}
                    </View>
                    {!!cardNumber && (
                      <Text className="mt-1 text-xs text-gray-600 dark:text-gray-400">
                        {getCardType(cardNumber)}
                      </Text>
                    )}

                    <View className="mt-3 flex-row gap-2">
                      {(
                        [
                          {
                            label: "Month",
                            value: cardMonth,
                            set: setCardMonth,
                            ph: "MM",
                            max: 2,
                          },
                          {
                            label: "Year",
                            value: cardYear,
                            set: setCardYear,
                            ph: "YYYY",
                            max: 4,
                          },
                          {
                            label: "CVV",
                            value: cardCvv,
                            set: setCardCvv,
                            ph: "123",
                            max: 4,
                          },
                        ] as const
                      ).map((f) => (
                        <View key={f.label} className="flex-1">
                          <Text className="mb-1 text-xs font-medium text-gray-700 dark:text-gray-200">
                            {f.label}
                          </Text>
                          <View className="h-11 justify-center rounded-lg border border-gray-300 px-3 dark:border-neutral-700">
                            <TextInput
                              value={f.value}
                              onChangeText={(v) =>
                                f.set(v.replace(/\D/g, "").substring(0, f.max))
                              }
                              placeholder={f.ph}
                              placeholderTextColor="#9CA3AF"
                              keyboardType="number-pad"
                              className="py-0 text-sm text-gray-900 dark:text-white"
                            />
                          </View>
                        </View>
                      ))}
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
                      <Text className="text-xs text-gray-600 dark:text-gray-400">
                        Secure payment powered by Authorize.Net
                      </Text>
                    </View>
                  </View>
                )}

                {paymentMethod !== "paylater" && (
                  <>
                    <FieldLabel>Payment Type</FieldLabel>
                    {(
                      [
                        {
                          v: "full",
                          label: "Full Payment",
                          hint: "Pay the complete amount now",
                        },
                        {
                          v: "partial",
                          label: "Partial Payment",
                          hint: `Pay ${money(partialDeposit)} now, remaining ${money(
                            Math.max(0, displayTotal - partialDeposit),
                          )} later`,
                        },
                        {
                          v: "custom",
                          label: "Custom Amount",
                          hint: "Enter a specific deposit amount",
                        },
                      ] as const
                    ).map((t) => {
                      const active = paymentType === t.v;
                      const disabled = t.v === "partial" && partialDeposit <= 0;
                      return (
                        <Pressable
                          key={t.v}
                          onPress={() => !disabled && setPaymentType(t.v)}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active, disabled }}
                          className={`mb-2 flex-row items-start gap-2.5 rounded-lg border p-3 ${
                            active
                              ? "border-[#0644C7] bg-[#0644C7]/5"
                              : "border-gray-200 dark:border-neutral-700"
                          } ${disabled ? "opacity-40" : ""}`}
                        >
                          <Feather
                            name={active ? "check-circle" : "circle"}
                            size={15}
                            color={active ? PRIMARY : "#9CA3AF"}
                          />
                          <View className="flex-1">
                            <Text className="text-sm font-medium text-gray-900 dark:text-white">
                              {t.label}
                            </Text>
                            <Text className="text-xs text-gray-500 dark:text-gray-400">
                              {t.hint}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}

                    {paymentType === "custom" && (
                      <View className="mt-1 rounded-lg border border-green-200 bg-green-50 p-3 dark:border-green-900/40 dark:bg-green-900/20">
                        <FieldLabel>Enter Custom Amount</FieldLabel>
                        <View className="h-12 flex-row items-center rounded-lg border border-green-300 bg-white px-3 dark:border-green-900/50 dark:bg-neutral-900">
                          <Text className="mr-1 font-medium text-gray-500">
                            $
                          </Text>
                          <TextInput
                            value={customAmount}
                            onChangeText={setCustomAmount}
                            placeholder="0.00"
                            placeholderTextColor="#9CA3AF"
                            keyboardType="decimal-pad"
                            className="flex-1 py-0 text-base text-gray-900 dark:text-white"
                          />
                        </View>
                        <View className="mt-2 flex-row justify-between">
                          <Text className="text-xs text-gray-600 dark:text-gray-400">
                            Remaining: {money(balance)}
                          </Text>
                          <Text className="text-xs text-gray-600 dark:text-gray-400">
                            Total: {money(displayTotal)}
                          </Text>
                        </View>
                        {dueNow > 0 && dueNow >= displayTotal && (
                          <Text className="mt-2 text-xs font-medium text-green-600 dark:text-green-400">
                            ✓ This covers the full amount
                          </Text>
                        )}
                      </View>
                    )}
                  </>
                )}

                {/* Price Breakdown — the web's summary block on this card. */}
                <View className="mt-4 border-t border-gray-100 pt-3 dark:border-neutral-800">
                  <FieldLabel>Price Breakdown</FieldLabel>
                  <View className="rounded-lg bg-gray-50 p-3 dark:bg-neutral-800/50">
                    <View className="flex-row items-start justify-between">
                      <View className="flex-1 mr-2">
                        <Text className="text-sm font-medium text-gray-800 dark:text-gray-100">
                          Package: {pkg.name}
                        </Text>
                        <Text className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                          {isPerPlayerPackage
                            ? `${participants} × ${money(pkg.price)} per ${participantLabelFor(pkg.participantLabel)}`
                            : `Includes ${pkg.minParticipants || 1} ${
                                (pkg.minParticipants || 1) > 1
                                  ? "participants"
                                  : "participant"
                              }`}
                        </Text>
                      </View>
                      <Text className="text-sm font-semibold text-gray-900 dark:text-white">
                        {money(
                          isPerPlayerPackage
                            ? pkg.price * participants
                            : pkg.price,
                        )}
                      </Text>
                    </View>
                  </View>

                  {!isPerPlayerPackage &&
                    extraParticipants > 0 &&
                    pkg.pricePerAdditional > 0 && (
                      <View className="mt-2 flex-row items-start justify-between">
                        <View className="flex-1 mr-2">
                          <Text className="text-sm text-gray-700 dark:text-gray-200">
                            Additional Participants
                          </Text>
                          <Text className="text-xs text-gray-500 dark:text-gray-400">
                            {extraParticipants} extra ×{" "}
                            {money(pkg.pricePerAdditional)} each
                          </Text>
                        </View>
                        <Text className="text-sm font-medium text-gray-900 dark:text-white">
                          {money(extraParticipants * pkg.pricePerAdditional)}
                        </Text>
                      </View>
                    )}

                  <View className="mt-2 flex-row items-center justify-between border-t border-gray-200 py-2 dark:border-neutral-700">
                    <Text className="text-sm text-gray-600 dark:text-gray-400">
                      Total Participants
                    </Text>
                    <Text className="text-sm font-medium text-gray-800 dark:text-gray-100">
                      {participants}
                    </Text>
                  </View>

                  {chosenAttractions.length > 0 && (
                    <View className="border-t border-gray-200 pt-2 dark:border-neutral-700">
                      <Text className="mb-1 text-[10px] font-semibold uppercase text-gray-500 dark:text-gray-400">
                        Attractions
                      </Text>
                      {chosenAttractions.map(({ item, qty, lineTotal }) => (
                        <View
                          key={item.id}
                          className="mb-1 flex-row items-start justify-between"
                        >
                          <Text className="flex-1 mr-2 text-sm text-gray-700 dark:text-gray-200">
                            {item.name}{" "}
                            <Text className="text-xs text-gray-500 dark:text-gray-400">
                              ({qty} × {money(item.price)}
                              {item.pricingType === "per_person"
                                ? ` × ${participants} people`
                                : ""}
                              )
                            </Text>
                          </Text>
                          <Text className="text-sm font-medium text-gray-900 dark:text-white">
                            {money(lineTotal)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {chosenAddOns.length > 0 && (
                    <View className="border-t border-gray-200 pt-2 dark:border-neutral-700">
                      <Text className="mb-1 text-[10px] font-semibold uppercase text-gray-500 dark:text-gray-400">
                        Add-ons
                      </Text>
                      {chosenAddOns.map(({ item, qty, lineTotal }) => (
                        <View
                          key={item.id}
                          className="mb-1 flex-row items-start justify-between"
                        >
                          <Text className="flex-1 mr-2 text-sm text-gray-700 dark:text-gray-200">
                            {item.name}{" "}
                            <Text className="text-xs text-gray-500 dark:text-gray-400">
                              ({qty} × {money(item.price)})
                            </Text>
                          </Text>
                          <Text className="text-sm font-medium text-gray-900 dark:text-white">
                            {money(lineTotal)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {!!feeBreakdown?.fees.length && (
                    <View className="mt-2 border-t border-gray-200 pt-2 dark:border-neutral-700">
                      {feeBreakdown.fees.map((f, i) => (
                        <View
                          key={feeRowKey(f, i)}
                          className="mb-1 flex-row items-center justify-between"
                        >
                          <Text
                            numberOfLines={1}
                            className="flex-1 mr-2 text-sm text-gray-700 dark:text-gray-200"
                          >
                            {f.fee_name}
                            {f.fee_label ? ` (${f.fee_label})` : ""}
                          </Text>
                          <Text className="text-sm font-medium text-gray-900 dark:text-white">
                            {f.fee_application_type === "additive" ? "+" : ""}
                            {money(f.fee_amount)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {discount > 0 && (
                    <View className="mt-1 flex-row items-center justify-between">
                      <Text className="text-sm text-green-600 dark:text-green-400">
                        Discounts
                      </Text>
                      <Text className="text-sm font-medium text-green-600 dark:text-green-400">
                        −{money(discount)}
                      </Text>
                    </View>
                  )}

                  <View className="mt-3 flex-row items-center justify-between border-t border-gray-200 pt-3 dark:border-neutral-700">
                    <Text className="text-base font-bold text-gray-900 dark:text-white">
                      Total
                    </Text>
                    <Text className="text-base font-bold text-gray-900 dark:text-white">
                      {money(displayTotal)}
                    </Text>
                  </View>
                  <View className="mt-1 flex-row items-center justify-between border-t border-dashed border-gray-200 pt-2 dark:border-neutral-700">
                    <Text
                      className={`text-sm font-semibold ${
                        paymentMethod === "paylater"
                          ? "text-orange-700 dark:text-orange-400"
                          : paymentMethod === "in-store" && inStoreTyped > 0
                            ? "text-green-700 dark:text-green-400"
                            : "text-[#0644C7] dark:text-blue-300"
                      }`}
                    >
                      {paymentMethod === "in-store" && inStoreTyped > 0
                        ? "In-Store Amount Paid"
                        : "Amount Due Now"}
                    </Text>
                    <Text
                      className={`text-sm font-semibold ${
                        paymentMethod === "paylater"
                          ? "text-orange-700 dark:text-orange-400"
                          : paymentMethod === "in-store" && inStoreTyped > 0
                            ? "text-green-700 dark:text-green-400"
                            : "text-[#0644C7] dark:text-blue-300"
                      }`}
                    >
                      {money(dueNow)}
                    </Text>
                  </View>
                  {balance > 0 && (
                    <View className="mt-1 flex-row items-center justify-between">
                      <Text className="text-xs text-amber-600 dark:text-amber-400">
                        Balance due later
                      </Text>
                      <Text className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                        {money(balance)}
                      </Text>
                    </View>
                  )}
                </View>

                {/* Email toggles — the web's two checkboxes */}
                <View className="mt-4 gap-3">
                  <View className="flex-row items-center justify-between">
                    <Text className="flex-1 mr-3 text-sm text-gray-700 dark:text-gray-200">
                      Send confirmation email to customer
                    </Text>
                    <Switch
                      value={sendEmail}
                      onValueChange={setSendEmail}
                      trackColor={{ false: "#D1D5DB", true: PRIMARY }}
                      thumbColor="#FFFFFF"
                    />
                  </View>
                  <View className="flex-row items-center justify-between">
                    <Text className="flex-1 mr-3 text-sm text-gray-700 dark:text-gray-200">
                      Send notification email to staff
                    </Text>
                    <Switch
                      value={sendStaffEmail}
                      onValueChange={setSendStaffEmail}
                      trackColor={{ false: "#D1D5DB", true: PRIMARY }}
                      thumbColor="#FFFFFF"
                    />
                  </View>
                </View>
              </Section>
            </>
          )}

          {/* Booking Summary — the web's sticky side rail, stacked at the
              bottom on mobile so it stays visible on every step. */}
          <View
            className="rounded-2xl bg-white dark:bg-neutral-900 p-5 mb-1 shadow-sm border border-gray-100 dark:border-neutral-800"
            style={CARD_SHADOW}
          >
            <View className="flex-row items-center gap-2 mb-3">
              <Feather name="clipboard" size={16} color={PRIMARY} />
              <Text className="text-base font-bold text-gray-900 dark:text-white">
                Booking Summary
              </Text>
            </View>

            {!pkg ? (
              <Text className="py-4 text-center text-sm text-gray-400 dark:text-gray-500">
                No package selected yet
              </Text>
            ) : (
              <>
                {/* Package */}
                <View className="flex-row items-start gap-3">
                  {!!pkg.image && (
                    <Image
                      source={{ uri: pkg.image }}
                      style={{ width: 64, height: 64, borderRadius: 8 }}
                      contentFit="cover"
                    />
                  )}
                  <View className="flex-1">
                    <Text
                      numberOfLines={2}
                      className="text-sm font-bold text-[#0644C7] dark:text-blue-400"
                    >
                      {pkg.name}
                    </Text>
                    {!!pkg.category && (
                      <Text className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                        {normalizeCategory(pkg.category)}
                      </Text>
                    )}
                    {pkg.availableOnline === false && (
                      <View className="mt-1">
                        <BackendOnlyBadge size="xs" isActive={pkg.isActive} />
                      </View>
                    )}
                    <Text className="mt-1 text-lg font-bold text-gray-900 dark:text-white">
                      {money(pkg.price)}
                    </Text>
                  </View>
                </View>

                {/* Details */}
                <View className="mt-3 border-t border-gray-100 pt-3 dark:border-neutral-800">
                  <Text className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
                    Details
                  </Text>
                  {!!scheduledDate && (
                    <View className="flex-row items-center gap-1.5 py-0.5">
                      <Feather name="calendar" size={12} color="#9CA3AF" />
                      <Text className="text-sm text-gray-700 dark:text-gray-200">
                        {dateLabel}
                      </Text>
                    </View>
                  )}
                  {!!slot && (
                    <View className="flex-row items-center gap-1.5 py-0.5">
                      <Feather name="clock" size={12} color="#9CA3AF" />
                      <Text className="text-sm text-gray-700 dark:text-gray-200">
                        {formatTime(slot.startTime)}
                      </Text>
                    </View>
                  )}
                  <View className="flex-row items-center gap-1.5 py-0.5">
                    <Feather name="users" size={12} color="#9CA3AF" />
                    <Text className="text-sm text-gray-700 dark:text-gray-200">
                      {participants} Participant{participants === 1 ? "" : "s"}
                    </Text>
                  </View>
                </View>

                {/* Chosen attractions / add-ons, with their thumbnails. */}
                {chosenAttractions.length > 0 && (
                  <View className="mt-3 border-t border-gray-100 pt-3 dark:border-neutral-800">
                    <Text className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
                      Attractions
                    </Text>
                    {chosenAttractions.map(({ item, qty, lineTotal }) => (
                      <SummaryItemRow
                        key={item.id}
                        name={item.name}
                        meta={`Qty: ${qty} × ${money(item.price)}${
                          item.pricingType === "per_person"
                            ? ` × ${participants}`
                            : ""
                        }`}
                        amount={money(lineTotal)}
                      />
                    ))}
                  </View>
                )}

                {chosenAddOns.length > 0 && (
                  <View className="mt-3 border-t border-gray-100 pt-3 dark:border-neutral-800">
                    <Text className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
                      Add-ons
                    </Text>
                    {chosenAddOns.map(({ item, qty, lineTotal }) => (
                      <SummaryItemRow
                        key={item.id}
                        image={item.image}
                        name={item.name}
                        meta={`Qty: ${qty} × ${money(item.price)}`}
                        amount={money(lineTotal)}
                      />
                    ))}
                  </View>
                )}

                {(!!firstName || !!customerEmail) && (
                  <View className="mt-3 border-t border-gray-100 pt-3 dark:border-neutral-800">
                    <Text className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
                      Customer
                    </Text>
                    {!!`${firstName} ${lastName}`.trim() && (
                      <Text className="text-sm text-gray-900 dark:text-white">
                        {`${firstName} ${lastName}`.trim()}
                      </Text>
                    )}
                    {!!customerEmail && (
                      <Text
                        numberOfLines={1}
                        className="text-xs text-gray-500 dark:text-gray-400"
                      >
                        {customerEmail}
                      </Text>
                    )}
                    {!!customerPhone && (
                      <Text className="text-xs text-gray-500 dark:text-gray-400">
                        {customerPhone}
                      </Text>
                    )}
                  </View>
                )}

                {/* Price breakdown */}
                <View className="mt-3 border-t border-gray-100 pt-3 dark:border-neutral-800">
                  <Text className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
                    Price Breakdown
                  </Text>
                  <View className="rounded-lg bg-gray-50 p-3 dark:bg-neutral-800/50">
                    <View className="flex-row items-start justify-between">
                      <View className="flex-1 mr-2">
                        <Text className="text-sm font-medium text-gray-900 dark:text-white">
                          Base Package
                        </Text>
                        <Text className="text-xs text-gray-500 dark:text-gray-400">
                          {pkg.name}
                        </Text>
                        {isPerPlayerPackage ? (
                          <Text className="text-xs text-gray-500 dark:text-gray-400">
                            {participants} × {money(pkg.price)} per{" "}
                            {participantLabelFor(pkg.participantLabel)}
                          </Text>
                        ) : (
                          pkg.minParticipants > 0 && (
                            <Text className="text-xs text-gray-500 dark:text-gray-400">
                              Covers up to {pkg.minParticipants} participants
                            </Text>
                          )
                        )}
                      </View>
                      <Text className="text-sm font-medium text-gray-900 dark:text-white">
                        {money(
                          isPerPlayerPackage
                            ? pkg.price * participants
                            : pkg.price,
                        )}
                      </Text>
                    </View>
                  </View>

                  {!isPerPlayerPackage &&
                    extraParticipants > 0 &&
                    pkg.pricePerAdditional > 0 && (
                      <View className="mt-2 flex-row items-start justify-between">
                        <View className="flex-1 mr-2">
                          <Text className="text-sm text-gray-700 dark:text-gray-200">
                            Additional Participants
                          </Text>
                          <Text className="text-xs text-gray-500 dark:text-gray-400">
                            {extraParticipants} extra ×{" "}
                            {money(pkg.pricePerAdditional)}
                            /person
                          </Text>
                        </View>
                        <Text className="text-sm font-medium text-gray-900 dark:text-white">
                          +{money(extraParticipants * pkg.pricePerAdditional)}
                        </Text>
                      </View>
                    )}

                  <View className="mt-2 flex-row items-center justify-between border-t border-gray-100 pt-2 dark:border-neutral-800">
                    <Text className="text-xs text-gray-500 dark:text-gray-400">
                      Total Participants
                    </Text>
                    <Text className="text-xs font-medium text-gray-700 dark:text-gray-300">
                      {participants} people
                    </Text>
                  </View>

                  {chosenAttractions.length > 0 && (
                    <View className="mt-2 border-t border-gray-100 pt-2 dark:border-neutral-800">
                      <Text className="mb-1 text-[10px] font-semibold uppercase text-gray-400 dark:text-gray-500">
                        Attractions
                      </Text>
                      {chosenAttractions.map(({ item, qty, lineTotal }) => (
                        <View
                          key={item.id}
                          className="mb-1 flex-row items-start justify-between"
                        >
                          <View className="flex-1 mr-2">
                            <Text className="text-xs text-gray-700 dark:text-gray-200">
                              {item.name}
                            </Text>
                            <Text className="text-xs text-gray-400 dark:text-gray-500">
                              {qty}× {money(item.price)}
                              {item.pricingType === "per_person"
                                ? ` × ${participants} people`
                                : "/unit"}
                            </Text>
                          </View>
                          <Text className="text-xs font-medium text-gray-800 dark:text-gray-100">
                            +{money(lineTotal)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {chosenAddOns.length > 0 && (
                    <View className="mt-2 border-t border-gray-100 pt-2 dark:border-neutral-800">
                      <Text className="mb-1 text-[10px] font-semibold uppercase text-gray-400 dark:text-gray-500">
                        Add-ons
                      </Text>
                      {chosenAddOns.map(({ item, qty, lineTotal }) => (
                        <View
                          key={item.id}
                          className="mb-1 flex-row items-start justify-between"
                        >
                          <View className="flex-1 mr-2">
                            <Text className="text-xs text-gray-700 dark:text-gray-200">
                              {item.name}
                            </Text>
                            <Text className="text-xs text-gray-400 dark:text-gray-500">
                              {qty}× {money(item.price)}
                            </Text>
                          </View>
                          <Text className="text-xs font-medium text-gray-800 dark:text-gray-100">
                            +{money(lineTotal)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {!!feeBreakdown?.fees.length &&
                    feeBreakdown.fees.map((f, i) => (
                      <View
                        key={feeRowKey(f, i)}
                        className="mt-1 flex-row items-center justify-between"
                      >
                        <Text
                          numberOfLines={1}
                          className="flex-1 mr-2 text-xs text-gray-500 dark:text-gray-400"
                        >
                          {f.fee_name}
                          {f.fee_label ? ` (${f.fee_label})` : ""}
                        </Text>
                        <Text className="text-xs text-gray-700 dark:text-gray-300">
                          {f.fee_application_type === "additive" ? "+" : ""}
                          {money(f.fee_amount)}
                        </Text>
                      </View>
                    ))}
                  {discount > 0 && (
                    <View className="mt-1 flex-row items-center justify-between">
                      <Text className="text-xs text-green-600 dark:text-green-400">
                        Discount
                      </Text>
                      <Text className="text-xs text-green-600 dark:text-green-400">
                        −{money(discount)}
                      </Text>
                    </View>
                  )}

                  <View className="mt-2 flex-row items-center justify-between border-t border-gray-100 pt-2 dark:border-neutral-800">
                    <Text className="text-base font-bold text-gray-900 dark:text-white">
                      Total
                    </Text>
                    <Text className="text-base font-bold text-[#0644C7] dark:text-blue-400">
                      {money(displayTotal)}
                    </Text>
                  </View>
                  <View className="mt-1 flex-row items-center justify-between rounded-lg bg-blue-50 px-3 py-2 dark:bg-blue-900/20">
                    <Text className="text-sm font-semibold text-[#0644C7] dark:text-blue-300">
                      Due Now
                    </Text>
                    <Text className="text-sm font-semibold text-[#0644C7] dark:text-blue-300">
                      {money(amountPaid)}
                    </Text>
                  </View>
                  {balance > 0 && (
                    <View className="mt-1 flex-row items-center justify-between px-3">
                      <Text className="text-xs text-amber-600 dark:text-amber-400">
                        Balance due later
                      </Text>
                      <Text className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                        {money(balance)}
                      </Text>
                    </View>
                  )}
                </View>
              </>
            )}
          </View>
        </ScrollView>

        {step === TOTAL_STEPS && specialState === "failed" && (
          <View className="bg-white dark:bg-neutral-900 px-5 pt-3">
            <SpecialCheckAlert failed onRetry={retrySpecial} />
          </View>
        )}
        {/* Sticky footer: Back / Next / Create */}
        <View
          className="flex-row gap-3 border-t border-gray-100 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-5 pt-3"
          style={{ paddingBottom: insets.bottom + 12 + updateNoticeInset }}
        >
          {step > 1 && (
            <Pressable
              onPress={goBack}
              disabled={submitting}
              className="flex-1 h-14 flex-row items-center justify-center gap-2 rounded-lg border border-gray-200 dark:border-neutral-700 active:opacity-80"
            >
              <Feather name="chevron-left" size={18} color="#6B7280" />
              <Text className="text-sm font-semibold text-gray-700 dark:text-gray-200">
                Back
              </Text>
            </Pressable>
          )}

          {step < TOTAL_STEPS ? (
            <Pressable
              onPress={goNext}
              disabled={!stepValid}
              className={`flex-1 h-14 flex-row items-center justify-center gap-2 rounded-lg bg-[#0644C7] active:opacity-90 ${
                stepValid ? "" : "opacity-40"
              }`}
            >
              <Text className="text-sm font-semibold text-white">Continue</Text>
              <Feather name="chevron-right" size={18} color="#FFFFFF" />
            </Pressable>
          ) : callToBook ? (
            // Nothing to confirm online — the venue takes this on the phone.
            <View className="flex-1 h-14 items-center justify-center rounded-lg border border-teal-200 dark:border-teal-900/40 bg-teal-50 dark:bg-teal-900/20 px-3">
              <Text className="text-xs font-semibold text-teal-800 dark:text-teal-300 text-center">
                Booked by phone — use Call to Book above
              </Text>
            </View>
          ) : (
            <Pressable
              onPress={handleSubmit}
              disabled={confirmDisabled}
              className={`flex-1 h-14 flex-row items-center justify-center gap-2 rounded-lg bg-[#0644C7] active:opacity-90 ${
                confirmDisabled ? "opacity-60" : ""
              }`}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Feather name="check" size={18} color="#FFFFFF" />
                  <Text className="text-sm font-semibold text-white">
                    Confirm Booking
                  </Text>
                </>
              )}
            </Pressable>
          )}
        </View>
      </KeyboardAvoidingView>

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
        initialPhone={customerPhone}
        initialEmail={customerEmail}
      />

      <OverlapOverrideModal
        visible={!!overrideGate}
        conflicts={overrideGate?.conflicts ?? []}
        onlineSlotsLost={overrideGate?.onlineSlotsLost ?? []}
        locationId={effectiveLocationId}
        onCancel={() => setOverrideGate(null)}
        onConfirm={() => {
          // No overlap to approve — staff accepted the lost start times themselves.
          sideEffectsAcceptedRef.current = true;
          setOverrideGate(null);
          // this IS the deliberate second attempt, so it must not be taken for a double tap
          lastSubmitAtRef.current = 0;
          void handleSubmit();
        }}
        onApproved={(token, approvedBy) => {
          overrideTokenRef.current = token;
          sideEffectsAcceptedRef.current = true;
          setOverrideGate(null);
          // the first attempt already armed the double-tap guard; this approved retry is not one
          lastSubmitAtRef.current = 0;
          setToast({
            message: `${approvedBy} approved the overlap — saving the booking.`,
            type: "info",
          });
          // the gate is satisfied; run the same submit path again
          void handleSubmit();
        }}
      />

      {!!toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
    </View>
  );
};

export default CreateBookingScreen;

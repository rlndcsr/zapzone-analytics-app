import { Feather } from "@expo/vector-icons";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useColorScheme } from "nativewind";
import {
  useCallback,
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
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  GiftCardCheckoutField,
  type AppliedGiftCard,
} from "../../components/gift-cards/GiftCardCheckoutField";
import { BottomSheet } from "../../components/ui/BottomSheet";
import { CallToBookCard } from "../../components/ui/CallToBookCard";
import { CallToBookSheet } from "../../components/ui/CallToBookSheet";
import { EmailSuggestions } from "../../components/ui/EmailSuggestions";
import { CheckboxRow } from "../../components/ui/FormControls";
import { InputField } from "../../components/ui/InputField";
import { ScheduleCalendar } from "../../components/ui/ScheduleCalendar";
import { Toast, type ToastType } from "../../components/ui/Toast";
import {
  clampAddOnQuantity,
  DEFAULT_MAX_QUANTITY,
} from "../../lib/addOnQuantity";
import { firstMediaUrl, mediaUrl } from "../../lib/api";
import {
  formatDurationDisplay,
  PRICING_SUFFIX,
} from "../../lib/attractions/attractionDisplay";
import {
  availableTimeSlotsForDate,
  computeDayOffAvailability,
} from "../../lib/attractions/dayOffAvailability";
import {
  attractionIsCallToBook,
  eventIsCallToBook,
} from "../../lib/callToBook";
import {
  dateKeyOf,
  formatDayMonth,
  formatShortDate,
  toKey,
} from "../../lib/date/calendar";
import { eventSaleDates } from "../../lib/events/eventSaleDates";
import {
  amountDueAfterGiftCard,
  giftCardCodeField,
  giftCardDiscountFor,
  reconcileGiftCardPurchase,
} from "../../lib/giftCards/checkoutGiftCard";
import { markAttractionPurchasesStale } from "../../lib/hooks/useAttractionPurchases";
import { markEventPurchasesStale } from "../../lib/hooks/useEventPurchases";
import { useOnsitePricing } from "../../lib/hooks/useOnsitePricing";
import { useSpecialDeals } from "../../lib/hooks/useSpecialDeals";
import { useVenuePhone } from "../../lib/hooks/useVenuePhone";
import { clampAmount, clampAmountText } from "../../lib/orderAmounts";
import {
  specialPaymentBlocker,
  venueTodayKey,
} from "../../lib/pricing/specialPricing";
import {
  SpecialCheckAlert,
  SpecialDealNote,
} from "../../components/pricing/SpecialPricingNotes";
import {
  credentialsMatchChargeLocation,
  STALE_GATEWAY_LOCATION_MESSAGE,
} from "../../lib/payments/acceptJsLocation";
import {
  CARD_MONTHS,
  cardYears,
  formatCardNumber,
  getCardType,
  getPaymentErrorMessage,
  isTestCardNumber,
  validateCardNumber,
} from "../../lib/payments/cardUtils";
import {
  checkoutKeyFor,
  newCheckoutKey,
  type CheckoutKeyState,
} from "../../lib/payments/checkoutKey";
import { rollbackAttractionPurchase } from "../../lib/payments/rollback";
import {
  buildAppliedDiscounts,
  buildAppliedFees,
  resolveFreshPricing,
} from "../../services/pricingService";
import { feeRowKey } from "../../lib/pricing/appliedFeeIdentity";
import {
  attractionPurchaseQrValue,
  ticketOrderQrValue,
  useQrDataUri,
} from "../../lib/payments/useQrDataUri";
import { getActiveLocationId } from "../../lib/location/activeLocationStore";
import { getCurrentUser, getToken } from "../../lib/session";
import {
  buildSlotRemainingMap,
  clampToRemaining,
  isLowRemaining,
  isSoldOut,
  quantityCeiling,
  remainingForSlot,
  type SlotRemainingMap,
} from "../../lib/ticketLimits";
import { convertTo12Hour } from "../../lib/time";
import { normalizeCategory } from "../../lib/venueCategories";
import {
  createAttractionPurchase,
  fetchAttractionPurchase,
  type CreateAttractionPurchaseInput,
} from "../../services/attractionPurchasesService";
import {
  fetchAttractions,
  fetchAttractionSlotAvailability,
  type AttractionRow,
} from "../../services/attractionsService";
import {
  searchCustomers,
  type CustomerHit,
} from "../../services/customersService";
import {
  fetchDayOffsByLocation,
  type DayOff,
} from "../../services/dayOffsService";
import {
  fetchEventAvailableTimeSlots,
  fetchEvents,
  type EventRow,
} from "../../services/eventsService";
import {
  chargeFailureMessage,
  chargeOutcomeUnknown,
  chargeUnknownMessage,
  declineMessage,
  fetchAuthorizeNetPublicKey,
  PAYMENT_TYPE,
  processCardPayment,
  recordPayment,
  recordPaymentGuarded,
  type AuthorizeNetPublicKey,
} from "../../services/paymentsService";
import {
  checkReceiptNumber,
  orderCashPaymentInput,
  receiptNumberError,
} from "../../lib/payments/receiptNumber";
import { createdRecordingOutcome } from "../../lib/payments/recordingGuard";
import {
  createdRecordNotice,
  recordedNote,
  type RecordingOutcome,
} from "../../lib/payments/recordingOutcome";
import { ReceiptNumberField } from "../../components/ui/ReceiptNumberField";
import {
  checkoutTicketOrder,
  quoteTicketOrder,
  rollbackTicketOrder,
  storeTicketOrderQrCode,
  type CartItem,
  type CartQuote,
} from "../../services/ticketOrdersService";

const PRIMARY = "#0644C7";
type IconName = ComponentProps<typeof Feather>["name"];

const CARD_SHADOW = {
  shadowColor: "#000",
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.05,
  shadowRadius: 8,
  elevation: 2,
} as const;

/** Height cap on the attraction picker, mirroring the web's `max-h-96` list. */
const ATTRACTION_LIST_MAX_HEIGHT = 340;

const money = (n: number) => `$${n.toFixed(2)}`;

const pricingSuffix = (t: string) => PRICING_SUFFIX[t] ?? "";

type PaymentMethod = "authorize.net" | "in-store" | "paylater";

const Section = ({
  icon,
  title,
  /** Trailing control in the card header — the item-type tabs use this. */
  right,
  children,
}: {
  icon?: IconName;
  title: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) => (
  <View
    className="bg-white dark:bg-neutral-900 rounded-2xl p-5 mb-4 shadow-sm"
    style={CARD_SHADOW}
  >
    <View className="flex-row items-center gap-2 mb-4">
      {!!icon && (
        <View className="w-8 h-8 rounded-lg bg-[#0644C7]/10 items-center justify-center">
          <Feather name={icon} size={16} color={PRIMARY} />
        </View>
      )}
      <Text className="flex-1 text-base font-bold text-gray-900 dark:text-white">
        {title}
      </Text>
      {right}
    </View>
    {children}
  </View>
);

/**
 * The pill switch used for both "Single purchase / Bulk order" and
 * "Attractions / Events" — the web's two segmented controls, same anatomy.
 */
const Segmented = <T extends string>({
  options,
  value,
  onChange,
  small,
}: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
  small?: boolean;
}) => (
  <View className="flex-row rounded-lg border border-gray-200 dark:border-neutral-700 bg-gray-100 dark:bg-neutral-800/60 p-1">
    {options.map((opt) => {
      const active = value === opt.key;
      return (
        <Pressable
          key={opt.key}
          onPress={() => onChange(opt.key)}
          accessibilityRole="button"
          accessibilityState={active ? { selected: true } : {}}
          className={`rounded-md ${small ? "px-3 py-1" : "px-4 py-1.5"} ${
            active ? "bg-white dark:bg-neutral-900" : ""
          }`}
          style={active ? CARD_SHADOW : undefined}
        >
          <Text
            className={`${small ? "text-xs" : "text-sm"} font-semibold ${
              active
                ? "text-[#0644C7] dark:text-blue-400"
                : "text-gray-500 dark:text-gray-400"
            }`}
          >
            {opt.label}
          </Text>
        </Pressable>
      );
    })}
  </View>
);

const FieldLabel = ({ children }: { children: React.ReactNode }) => (
  <Text className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-200">
    {children}
  </Text>
);

const SelectRow = ({
  icon,
  value,
  placeholder,
  onPress,
}: {
  icon: IconName;
  value: string | null;
  placeholder: string;
  onPress: () => void;
}) => (
  <Pressable
    onPress={onPress}
    className="h-14 flex-row items-center gap-3 rounded-lg border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-5"
  >
    <Feather name={icon} size={18} color="#9CA3AF" />
    <Text
      className={`flex-1 text-base ${value ? "text-gray-900 dark:text-white" : "text-gray-400"}`}
      numberOfLines={1}
    >
      {value ?? placeholder}
    </Text>
    <Feather name="chevron-down" size={18} color="#9CA3AF" />
  </Pressable>
);

/** +/- stepper used for quantity and add-on counts. */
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

/** Square thumbnail with the web's "No Image" placeholder. */
const Thumb = ({
  uri,
  size,
  placeholder = "No Image",
}: {
  uri: string | null;
  size: number;
  placeholder?: string;
}) => (
  <View
    style={{ width: size, height: size }}
    className="rounded-lg overflow-hidden border border-gray-200 dark:border-neutral-700 bg-gray-100 dark:bg-neutral-800 items-center justify-center"
  >
    {uri ? (
      <Image
        source={{ uri }}
        style={{ width: "100%", height: "100%" }}
        contentFit="cover"
      />
    ) : (
      <Text className="text-[10px] text-gray-400">{placeholder}</Text>
    )}
  </View>
);

/**
 * One attraction in the picker (and, with `selected`, the chosen-attraction
 * card). Same anatomy as the web: thumbnail, name, category, then price with
 * its pricing-type suffix on the left and the duration on the right.
 */
const AttractionCard = ({
  attraction,
  selected,
  onPress,
  onClear,
}: {
  attraction: AttractionRow;
  selected?: boolean;
  onPress?: () => void;
  onClear?: () => void;
}) => {
  const body = (
    <View className="flex-row items-start gap-3">
      <Thumb uri={mediaUrl(attraction.images[0])} size={72} />
      <View className="flex-1">
        <Text
          className="font-semibold text-gray-900 dark:text-white"
          numberOfLines={2}
        >
          {attraction.name}
        </Text>
        <Text className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 mb-2">
          {normalizeCategory(attraction.category)}
        </Text>
        <View className="flex-row items-center justify-between">
          <Text className="text-lg font-bold text-[#0644C7] dark:text-blue-400">
            {money(attraction.price)}
            <Text className="text-xs font-normal text-gray-500 dark:text-gray-400">
              {" "}
              {pricingSuffix(attraction.pricingType)}
            </Text>
          </Text>
          <Text className="text-xs text-gray-500 dark:text-gray-400">
            {formatDurationDisplay(
              attraction.duration,
              attraction.durationUnit,
            )}
          </Text>
        </View>
      </View>
      {!!onClear && (
        <Pressable
          onPress={onClear}
          hitSlop={8}
          accessibilityLabel="Clear selection"
        >
          <Feather name="x" size={18} color="#9CA3AF" />
        </Pressable>
      )}
    </View>
  );

  if (selected) {
    return (
      <View className="rounded-xl border border-[#0644C7] bg-[#0644C7]/5 dark:bg-blue-900/20 p-4">
        {body}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      className="rounded-xl border border-gray-200 dark:border-neutral-700 p-4 mb-3 active:border-[#0644C7]/50"
    >
      {body}
    </Pressable>
  );
};

/** The event equivalent of {@link AttractionCard}: name, run of dates, price. */
const EventCard = ({
  event,
  onPress,
}: {
  event: EventRow;
  onPress: () => void;
}) => (
  <Pressable
    onPress={onPress}
    className="rounded-xl border border-gray-200 dark:border-neutral-700 p-4 mb-3 active:border-[#0644C7]/50"
  >
    <View className="flex-row items-start gap-3">
      <Thumb uri={mediaUrl(event.images[0])} size={56} />
      <View className="flex-1">
        <Text
          className="font-semibold text-gray-900 dark:text-white"
          numberOfLines={2}
        >
          {event.name}
        </Text>
        <Text className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 mb-2">
          {/* the API sends these as timestamps; show the calendar days they name */}
          {formatShortDate(event.startDate) || event.startDate}
          {event.dateType === "date_range" &&
          dateKeyOf(event.endDate) &&
          dateKeyOf(event.endDate) !== dateKeyOf(event.startDate)
            ? ` – ${formatShortDate(event.endDate)}`
            : ""}
        </Text>
        <Text className="text-lg font-bold text-[#0644C7] dark:text-blue-400">
          {money(event.price)}
          <Text className="text-xs font-normal text-gray-500 dark:text-gray-400">
            {" "}
            /ticket
          </Text>
        </Text>
      </View>
    </View>
  </Pressable>
);

const CreatePurchaseScreen = () => {
  const insets = useSafeAreaInsets();
  const { colorScheme } = useColorScheme();
  const headerIcon = colorScheme === "dark" ? "#FFFFFF" : "#111827";
  const user = getCurrentUser();

  // Attraction catalog — active only, already scoped to the caller's locations
  // by the API (the web takes its scope from the global location context, so
  // there is no per-screen location picker on either platform).
  const [attractions, setAttractions] = useState<AttractionRow[]>([]);
  const [loadingAttractions, setLoadingAttractions] = useState(true);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<AttractionRow | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token || !user?.id) return;
    let active = true;
    setLoadingAttractions(true);
    // Only the global workspace location's attractions, as the web does
    // ("All Locations" lists every one).
    const scopeId = getActiveLocationId();
    fetchAttractions({ token, userId: user.id })
      .then((rows) => {
        if (active) {
          setAttractions(
            rows.filter(
              (a) =>
                a.status === "active" &&
                (scopeId == null || a.locationId === scopeId),
            ),
          );
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingAttractions(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id]);

  // Purchase details.
  const [quantity, setQuantity] = useState(1);
  const [discount, setDiscount] = useState("0");
  const [amountPaid, setAmountPaid] = useState("0");
  /** Receipt Number for a bulk order's in-store payment (spec 005; single sales: D3). */
  const [receiptInput, setReceiptInput] = useState("");
  const [notes, setNotes] = useState("");
  const [addonQty, setAddonQty] = useState<Record<number, number>>({});
  const [scheduledDate, setScheduledDate] = useState("");
  const [scheduledTime, setScheduledTime] = useState("");
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>("authorize.net");
  const [sendEmail, setSendEmail] = useState(true);
  /** Applied at most one at a time; validated against the running subtotal,
   *  redeemed server-side when the purchase/order is created (web parity:
   *  commit "gift cards: apply a card at checkout, claim codes, and buy by
   *  amount"). Shared by the single-purchase and bulk-order paths below. */
  const [giftCard, setGiftCard] = useState<AppliedGiftCard | null>(null);

  // Card (Authorize.Net) fields — same anatomy as the web Card Details panel.
  const [cardNumber, setCardNumber] = useState("");
  const [cardMonth, setCardMonth] = useState("");
  const [cardYear, setCardYear] = useState("");
  const [cardCVV, setCardCVV] = useState("");
  const [paymentError, setPaymentError] = useState("");
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [authorizeCredentials, setAuthorizeCredentials] =
    useState<AuthorizeNetPublicKey | null>(null);
  /** The location `authorizeCredentials` was actually fetched for — Accept.js
   *  binds a token to the api_login_id that minted it, so this must match the
   *  location about to be charged before we ever tokenize (web parity: "Bind
   *  Accept.js credentials to the location being charged"). */
  const [authorizeCredentialsLocationId, setAuthorizeCredentialsLocationId] =
    useState<number | null>(null);
  /** True once the public-key lookup has confirmed this location has no active
   *  merchant account — the web's "Authorize.Net Not Configured" modal. */
  const [authorizeUnavailable, setAuthorizeUnavailable] = useState(false);
  const qr = useQrDataUri();

  // Customer (email search-as-you-type).
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(
    null,
  );
  const [foundCustomers, setFoundCustomers] = useState<CustomerHit[]>([]);
  const [searchingCustomer, setSearchingCustomer] = useState(false);
  const [showCustomerList, setShowCustomerList] = useState(false);

  const [dayOffs, setDayOffs] = useState<DayOff[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [sheet, setSheet] = useState<null | "month" | "year">(null);
  const [toast, setToast] = useState<{
    message: string;
    type: ToastType;
  } | null>(null);

  const [bulkMode, setBulkMode] = useState(false);
  const [itemTab, setItemTab] = useState<"attractions" | "events">(
    "attractions",
  );
  const [orderLines, setOrderLines] = useState<CartItem[]>([]);
  const [orderQuote, setOrderQuote] = useState<CartQuote | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<EventRow | null>(null);
  const [eventQty, setEventQty] = useState(1);
  const [eventDate, setEventDate] = useState("");
  const [eventTime, setEventTime] = useState("");
  const [eventsCatalog, setEventsCatalog] = useState<EventRow[]>([]);
  const [eventsCatalogKey, setEventsCatalogKey] = useState<number | null>(null);
  const [loadingEvents, setLoadingEvents] = useState(false);
  /** Bookable slots for the chosen event date (full ones are dropped by the API). */
  const [eventSlots, setEventSlots] = useState<string[]>([]);
  /** Tickets left per event slot, or null when the event has no ticket cap. */
  const [eventSlotsLeft, setEventSlotsLeft] = useState<Record<
    string,
    number
  > | null>(null);
  const [loadingEventSlots, setLoadingEventSlots] = useState(false);
  /**
   * Live tickets-left per attraction slot for `scheduledDate` — null when the
   * attraction has no `max_tickets_per_slot`, in which case no counter is shown
   * and nothing caps the quantity (web parity).
   */
  const [slotRemaining, setSlotRemaining] = useState<SlotRemainingMap | null>(
    null,
  );

  /** Web parity: lines already on the order keep order mode on after a switch. */
  const orderMode = bulkMode || orderLines.length > 0;

  /**
   * The location everything in this transaction belongs to (web
   * `gatewayLocationId` / `orderLocationId`): the order's own location once it
   * has a line, otherwise whichever item is being configured. It picks the
   * merchant account for the card leg and scopes the event catalog.
   */
  const orderLocationId =
    orderLines[0]?.locationId ??
    selected?.locationId ??
    selectedEvent?.locationId ??
    null;
  /**
   * Call to Book, evaluated per selected item at its OWN location — never a
   * global flag. The attraction reads `availabilityRaw` so a legacy
   * `{ monday: true }` attraction stays bookable (see lib/callToBook).
   */
  const attractionCallToBook = useMemo(
    () => !!selected && attractionIsCallToBook(selected.availabilityRaw),
    [selected],
  );
  const eventCallToBook = useMemo(
    () => !!selectedEvent && eventIsCallToBook(selectedEvent),
    [selectedEvent],
  );
  const attractionVenue = useVenuePhone(selected?.locationId ?? null);
  const eventVenue = useVenuePhone(selectedEvent?.locationId ?? null);
  /** Which item's callback sheet is open, if any. */
  const [callToBookOpen, setCallToBookOpen] = useState<
    "attraction" | "event" | null
  >(null);

  const submitLockRef = useRef(false);
  /** Web parity (`lastSubmitTimeRef`): a 3s cooldown after any submit, so a
   *  double-tap can never produce a second card charge. */
  const lastSubmitAtRef = useRef(0);
  /** Sent as `checkout_key` with the order or purchase, so a retry after "no
   *  answer" cannot charge twice; renewed once a purchase goes through (web
   *  `CreatePurchase`). */
  const checkoutKeyRef = useRef<CheckoutKeyState>({ key: newCheckoutKey(), attempt: null });
  /** Monotonic suffix that keeps two identical order lines distinguishable. */
  const lineSeqRef = useRef(0);

  // Debounced customer lookup by email (mirrors the web).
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
    setSearchingCustomer(true);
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
          setSelectedCustomerId(exact.id);
          setCustomerName(`${exact.firstName} ${exact.lastName}`.trim());
          if (exact.phone) setCustomerPhone(exact.phone);
        }
      } catch {
        if (active) setFoundCustomers([]);
      } finally {
        if (active) setSearchingCustomer(false);
      }
    }, 500);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [customerEmail]);

  // Day-offs for the chosen attraction's location — feeds the calendar's
  // blocked / limited-hours dates.
  useEffect(() => {
    const locationId = selected?.locationId;
    if (locationId == null) {
      setDayOffs([]);
      return;
    }
    const token = getToken();
    if (!token) return;
    const controller = new AbortController();
    fetchDayOffsByLocation(token, locationId, controller.signal)
      .then((rows) => setDayOffs(rows))
      .catch(() => {
        if (!controller.signal.aborted) setDayOffs([]);
      });
    return () => controller.abort();
  }, [selected]);

  // Accept.js credentials for the attraction's location (web parity: fetched
  // as soon as the card method is active so the form can tokenize).
  useEffect(() => {
    if (paymentMethod !== "authorize.net") return;
    const locationId = orderLocationId;
    if (locationId == null) return;
    // Clear immediately on location change — a token minted for the OLD
    // location must never sit around usable while the new location's fetch
    // is still in flight (web parity: credentials are bound to the location
    // being charged).
    setAuthorizeCredentials(null);
    setAuthorizeCredentialsLocationId(null);
    const token = getToken();
    if (!token) return;
    const controller = new AbortController();
    fetchAuthorizeNetPublicKey(token, locationId, controller.signal)
      .then((creds) => {
        setAuthorizeCredentials(creds.apiLoginId ? creds : null);
        setAuthorizeCredentialsLocationId(creds.apiLoginId ? locationId : null);
        setAuthorizeUnavailable(!creds.apiLoginId);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setAuthorizeCredentials(null);
        setAuthorizeCredentialsLocationId(null);
        setAuthorizeUnavailable(true);
      });
    return () => controller.abort();
  }, [paymentMethod, orderLocationId]);

  const selectCustomer = (c: CustomerHit) => {
    setSelectedCustomerId(c.id);
    setCustomerEmail(c.email);
    setCustomerName(`${c.firstName} ${c.lastName}`.trim());
    setCustomerPhone(c.phone ?? "");
    setShowCustomerList(false);
  };

  const pickAttraction = (a: AttractionRow) => {
    setSelected(a);
    setQuantity(1);
    setDiscount("0");
    setAmountPaid("0");
    setAddonQty({});
    setScheduledDate("");
    setScheduledTime("");
    setSearch("");
  };

  // Ordered add-ons for the selected attraction (respecting addOnsOrder).
  const orderedAddOns = useMemo(() => {
    if (!selected) return [];
    const order = selected.addOnsOrder ?? [];
    return [...selected.addOns].sort((a, b) => {
      const ia = order.indexOf(a.name);
      const ib = order.indexOf(b.name);
      if (ia === -1 && ib === -1) return 0;
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
  }, [selected]);

  const filteredAttractions = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return attractions;
    return attractions.filter(
      (a) =>
        a.name.toLowerCase().includes(term) ||
        normalizeCategory(a.category).toLowerCase().includes(term),
    );
  }, [attractions, search]);

  // Local midnight "now" for the day-off past-date checks.
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  // Calendar availability (full day-offs / limited hours / open weekdays),
  // computed from the same Laravel day-off data the web uses.
  const dayOffAvailability = useMemo(
    () =>
      computeDayOffAvailability({
        dayOffs,
        attractionId: selected?.id ?? -1,
        availability: selected?.availability ?? [],
        today,
      }),
    [dayOffs, selected?.id, selected?.availability, today],
  );

  const availableTimeSlots = useMemo(() => {
    if (!scheduledDate || !selected) return [];
    return availableTimeSlotsForDate(
      scheduledDate,
      selected.availability,
      dayOffAvailability.partialClosuresByDate,
    );
  }, [scheduledDate, selected, dayOffAvailability]);

  // Drop a chosen time that is no longer valid for the newly picked date.
  useEffect(() => {
    if (scheduledTime && !availableTimeSlots.includes(scheduledTime)) {
      setScheduledTime("");
    }
  }, [availableTimeSlots, scheduledTime]);

  /*
   * Live ticket availability for the attraction on the chosen day. Refetched
   * whenever the attraction or the date changes, exactly like the web: an
   * uncapped attraction (or a failed lookup) leaves the map null, which hides
   * every counter and lifts the quantity ceiling.
   */
  useEffect(() => {
    const attractionId = selected?.id;
    if (!scheduledDate || attractionId == null) {
      setSlotRemaining(null);
      return;
    }
    const token = getToken();
    if (!token) return;
    const controller = new AbortController();
    fetchAttractionSlotAvailability(
      token,
      attractionId,
      scheduledDate,
      controller.signal,
    )
      .then((res) => setSlotRemaining(buildSlotRemainingMap(res)))
      .catch(() => {
        if (!controller.signal.aborted) setSlotRemaining(null);
      });
    return () => controller.abort();
  }, [scheduledDate, selected?.id]);

  /** Tickets left for the picked attraction slot, or null when uncapped. */
  const attractionSlotLeft = remainingForSlot(slotRemaining, scheduledTime);
  const quantityMax = quantityCeiling(attractionSlotLeft, 99);

  /*
   * Bookable slots (and their live ticket counts) for the chosen event date. The
   * API drops any slot that is already full, so a sold-out time simply is not
   * offered. A kept selection survives a refetch; anything else is cleared.
   */
  useEffect(() => {
    const eventId = selectedEvent?.id;
    // the endpoint counts sold tickets by `purchase_date = {date}`, so it needs
    // the bare day — a timestamp matches nothing and reads every slot as empty
    const date = dateKeyOf(eventDate || selectedEvent?.startDate);
    if (eventId == null || !date) {
      setEventSlots([]);
      setEventSlotsLeft(null);
      setEventTime("");
      return;
    }
    const token = getToken();
    if (!token) return;
    const controller = new AbortController();
    setLoadingEventSlots(true);
    fetchEventAvailableTimeSlots({
      token,
      eventId,
      date,
      signal: controller.signal,
    })
      .then(({ slots, remainingTickets }) => {
        setEventSlots(slots);
        setEventSlotsLeft(remainingTickets);
        setEventTime((prev) => {
          const kept = slots.includes(prev) ? prev : "";
          const left = kept && remainingTickets ? remainingTickets[kept] : null;
          if (left != null) setEventQty((q) => clampToRemaining(q, left));
          return kept;
        });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setEventSlots([]);
        setEventSlotsLeft(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingEventSlots(false);
      });
    return () => controller.abort();
  }, [selectedEvent?.id, selectedEvent?.startDate, eventDate]);

  /** Tickets left for the picked event slot, or null when the event is uncapped. */
  const eventSlotLeft = eventTime
    ? (eventSlotsLeft?.[eventTime] ?? null)
    : null;
  const eventQtyMax = quantityCeiling(eventSlotLeft, 99);
  /**
   * A capped event can only be sold against a specific slot — the same gate the
   * web applies before an event line may join an order.
   */
  const eventNeedsTime =
    selectedEvent != null &&
    (selectedEvent.maxTicketsPerSlot != null ||
      selectedEvent.maxBookingsPerSlot != null);

  // Same pricing pipeline as the web: base = subtotal + add-ons − manual
  // discount, then server-side fees applied and special pricing subtracted.
  // The hook bounds the typed discount, so `discountNum` below is the effective
  // one — never negative, never more than the order is worth.
  const {
    subtotal,
    baseTotal,
    discountCeiling,
    discountNum,
    feeBreakdown,
    specialPricing,
    specialPricingDiscount,
    total,
    specialChecking,
    specialCheckFailed,
    retrySpecial,
    specialDate,
    specialTime,
  } = useOnsitePricing({
    entity: selected,
    entityType: "attraction",
    quantity,
    addonQty,
    discountNum: Number(discount) || 0,
    // The special follows the visit picked here, not the day of the sale.
    purchaseDate: scheduledDate,
    purchaseTime: scheduledTime,
  });
  const specialBlocker = specialPaymentBlocker(
    specialCheckFailed ? "failed" : specialChecking ? "checking" : "ready",
  );
  const { deals: specialDeals, dealDates } = useSpecialDeals(
    "attraction",
    selected?.id ?? null,
    selected?.locationId ?? null,
  );

  // Today's key (YYYY-MM-DD) — the visit-date floor and the transaction's
  // `purchase_date`. Computed once, timezone-safe.
  const todayKey = useMemo(() => toKey(new Date()), []);

  /**
   * Apply an add-on quantity, clamped to its own min/max. Attraction add-ons are
   * never "forced" — that flag is scoped to packages — so no package is passed.
   */
  const setAddon = (id: number, n: number) => {
    const addOn = selected?.addOns.find((a) => a.id === id);
    setAddonQty((prev) => ({
      ...prev,
      [id]: clampAddOnQuantity(addOn, null, prev[id] ?? 0, n),
    }));
  };

  /* ------------------------------------------------------- bulk ordering -- */

  /**
   * The event catalog for the order's location. Loaded lazily — only order mode
   * and the Events tab can sell an event — and cached per location, so switching
   * tabs does not re-fetch. With no location fixed yet the API's own scoping
   * decides what the user may sell.
   */
  useEffect(() => {
    if (!orderMode && itemTab !== "events") return;
    const key = orderLocationId ?? 0;
    if (eventsCatalogKey === key) return;
    const token = getToken();
    if (!token || !user?.id) return;
    const controller = new AbortController();
    setLoadingEvents(true);
    fetchEvents({
      token,
      userId: user.id,
      locationId: orderLocationId ?? undefined,
      signal: controller.signal,
    })
      .then((rows) => {
        setEventsCatalog(rows.filter((e) => e.status === "active"));
        setEventsCatalogKey(key);
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setLoadingEvents(false);
      });
    return () => controller.abort();
  }, [orderMode, itemTab, orderLocationId, eventsCatalogKey, user?.id]);

  /** The dates an event ticket may be sold for — the web's date input range. */
  const eventDateOptions = useMemo(
    () => (selectedEvent ? eventSaleDates(selectedEvent) : []),
    [selectedEvent],
  );

  /**
   * The item currently being configured, as an order line — or null while it is
   * still incomplete (an attraction with no visit date and time cannot be sold).
   * It is quoted and checked out alongside the committed lines, so staff never
   * have to press "Add item to order" for the last item.
   */
  const currentLine = useMemo<CartItem | null>(() => {
    if (itemTab === "events") {
      if (!selectedEvent || selectedEvent.locationId == null) return null;
      const date = dateKeyOf(eventDate || selectedEvent.startDate);
      if (!date) return null;
      // A capped event needs its slot before it can be priced or sold.
      if (eventNeedsTime && !eventTime) return null;
      return {
        key: `event-${selectedEvent.id}-${date}-${eventTime || "any"}-${orderLines.length}`,
        type: "event",
        id: selectedEvent.id,
        name: selectedEvent.name,
        image: selectedEvent.images[0] ?? null,
        locationId: selectedEvent.locationId,
        unitPrice: selectedEvent.price,
        quantity: eventQty,
        scheduledDate: date,
        scheduledTime: eventTime || null,
        addOns: [],
      };
    }
    if (!selected || selected.locationId == null) return null;
    if (!scheduledDate || !scheduledTime) return null;
    return {
      key: `attraction-${selected.id}-${scheduledDate}-${scheduledTime}-${orderLines.length}`,
      type: "attraction",
      id: selected.id,
      name: selected.name,
      image: selected.images[0] ?? null,
      locationId: selected.locationId,
      unitPrice: selected.price,
      quantity,
      scheduledDate,
      scheduledTime,
      addOns: orderedAddOns
        .filter((a) => (addonQty[a.id] ?? 0) > 0)
        .map((a) => ({
          id: a.id,
          name: a.name,
          price: a.price,
          quantity: addonQty[a.id],
        })),
    };
  }, [
    itemTab,
    selectedEvent,
    eventDate,
    eventTime,
    eventNeedsTime,
    eventQty,
    selected,
    scheduledDate,
    scheduledTime,
    quantity,
    orderedAddOns,
    addonQty,
    orderLines.length,
  ]);

  /**
   * Server-side pricing for the order, debounced. Every line's special pricing,
   * fees and discounts come from here — the app deliberately does not recompute
   * an order total locally, so what staff read is what will be charged.
   */
  useEffect(() => {
    if (!orderMode) {
      setOrderQuote(null);
      return;
    }
    const items = currentLine ? [...orderLines, currentLine] : orderLines;
    if (items.length === 0) {
      setOrderQuote(null);
      return;
    }
    const token = getToken();
    if (!token) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      quoteTicketOrder(token, items, controller.signal)
        .then(setOrderQuote)
        .catch(() => {});
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [orderMode, orderLines, currentLine]);

  const resetItemForm = useCallback(() => {
    setSelected(null);
    setSelectedEvent(null);
    setQuantity(1);
    setEventQty(1);
    setEventDate("");
    setEventTime("");
    setScheduledDate("");
    setScheduledTime("");
    setAddonQty({});
    setSearch("");
  }, []);

  const addCurrentToOrder = () => {
    if (!currentLine) {
      setToast({
        message:
          itemTab === "events"
            ? selectedEvent
              ? `Pick a time for ${selectedEvent.name} first.`
              : "Pick an event first."
            : "Pick an attraction with a visit date and time first.",
        type: "error",
      });
      return;
    }
    // The line's own key describes its contents, which two lines can share
    // (the same attraction, date and time twice). A counter makes the committed
    // key unique, so removing one line can never take its twin with it.
    lineSeqRef.current += 1;
    const line = {
      ...currentLine,
      key: `${currentLine.key}#${lineSeqRef.current}`,
    };
    setOrderLines((prev) => [...prev, line]);
    resetItemForm();
    setToast({
      message: `${currentLine.quantity}× ${currentLine.name} added — configure the next item or create the order.`,
      type: "success",
    });
  };

  const removeOrderLine = (key: string) =>
    setOrderLines((prev) => prev.filter((l) => l.key !== key));

  /**
   * Pulls a line back off the order and into the form above. The line is removed
   * first, so pressing "Add item to order" afterwards puts it back rather than
   * duplicating it (web `editOrderLine`).
   */
  const editOrderLine = (key: string) => {
    const line = orderLines.find((l) => l.key === key);
    if (!line) return;

    if (line.type === "event") {
      const event = eventsCatalog.find((e) => e.id === line.id);
      if (!event) {
        setToast({
          message: `${line.name} is no longer in the catalog here — remove the line instead if it should not be sold.`,
          type: "error",
        });
        return;
      }
      setOrderLines((prev) => prev.filter((l) => l.key !== key));
      setItemTab("events");
      setSelected(null);
      setSelectedEvent(event);
      setEventQty(line.quantity);
      setEventDate(line.scheduledDate ?? "");
      setEventTime(line.scheduledTime ?? "");
    } else {
      const attraction = attractions.find((a) => a.id === line.id);
      if (!attraction) {
        setToast({
          message: `${line.name} is no longer in the catalog here — remove the line instead if it should not be sold.`,
          type: "error",
        });
        return;
      }
      setOrderLines((prev) => prev.filter((l) => l.key !== key));
      setItemTab("attractions");
      setSelectedEvent(null);
      setSelected(attraction);
      setQuantity(line.quantity);
      setScheduledDate(line.scheduledDate ?? "");
      setScheduledTime(line.scheduledTime ?? "");
      setAddonQty(
        line.addOns.reduce<Record<number, number>>((acc, a) => {
          acc[a.id] = a.quantity;
          return acc;
        }, {}),
      );
    }

    setToast({
      message: `Editing ${line.name} — adjust it above, then press "Add item to order" to put it back.`,
      type: "info",
    });
  };

  const setMode = (next: "single" | "bulk") => {
    if (next === "bulk") {
      setBulkMode(true);
      return;
    }
    const leave = () => {
      setBulkMode(false);
      setOrderLines([]);
      setSelectedEvent(null);
      setEventTime("");
      setItemTab("attractions");
    };
    if (orderLines.length > 0) {
      Alert.alert(
        "Switch to single purchase?",
        "The items on this order will be discarded.",
        [
          { text: "Keep order", style: "cancel" },
          { text: "Discard", style: "destructive", onPress: leave },
        ],
      );
      return;
    }
    leave();
  };

  /**
   * What the gift card field validates against — the same item set the order
   * quote itself prices (committed lines plus whatever is still being
   * configured), or the single attraction being purchased. Web parity:
   * `giftCardItems`/`giftCardSubtotal`.
   */
  const orderItemsForGiftCard = currentLine
    ? [...orderLines, currentLine]
    : orderLines;
  const giftCardItems = orderMode
    ? orderItemsForGiftCard.map((l) => ({ type: l.type, id: l.id }))
    : selected
      ? [{ type: "attraction" as const, id: selected.id }]
      : [];
  const giftCardSubtotal = orderMode ? (orderQuote?.totalAmount ?? 0) : total;

  /** Single-purchase amount due after the gift card — `total` is always known
   *  locally, unlike the order's server-priced total below. */
  const singleGiftCardDue = amountDueAfterGiftCard(total, giftCard);
  /**
   * Order amount due after the gift card, or `null` while the server quote
   * hasn't loaded yet. `null` must NOT be read as "nothing due" — see
   * `cardEntryRequired` below, which defaults to requiring the card until the
   * quote proves otherwise.
   */
  const orderGiftCardDue =
    orderQuote != null
      ? amountDueAfterGiftCard(orderQuote.totalAmount, giftCard)
      : null;
  /**
   * Whether the card leg still needs card details. Only an actually-applied
   * gift card may lift this — never a merely-zero total on its own (a free
   * item with no gift card must still behave exactly as it did before this
   * feature) — and only once we KNOW (from the server-priced total) that it
   * covers the whole order; an unloaded order quote keeps the requirement in
   * force, exactly as if no gift card were applied.
   */
  const cardEntryRequired = !giftCard
    ? true
    : orderMode
      ? orderGiftCardDue == null || orderGiftCardDue > 0
      : singleGiftCardDue > 0;

  const cardValid = validateCardNumber(cardNumber);
  const cardIncomplete =
    !cardNumber || !cardMonth || !cardYear || !cardCVV || !cardValid;
  const cardLegBlocked =
    paymentMethod === "authorize.net" &&
    cardEntryRequired &&
    (cardIncomplete || authorizeUnavailable);

  /** A named customer is required on both paths — an id from the lookup counts. */
  const customerReady = Boolean(selectedCustomerId || customerName.trim());
  /** The card leg's own blocker, told apart so the copy is actionable. */
  const cardBlocker = !cardLegBlocked
    ? null
    : authorizeUnavailable
      ? "Card payments are unavailable for this location — choose another payment method."
      : "Complete the card details.";

  /**
   * Why "Create order" is not available yet, in the web's order of precedence —
   * the first one is what the panel shows. An order needs a name (the receipt
   * email is optional there, unlike a single purchase, because the order's own
   * receipt only goes out when there is an address on file).
   */
  const orderBlockers: string[] = [];
  if (orderLines.length === 0 && !currentLine) {
    orderBlockers.push("Add at least one item to the order.");
  }
  if (!customerReady) orderBlockers.push("Enter the customer name.");
  if (cardBlocker) orderBlockers.push(cardBlocker);
  // The order's cash leg carries the Receipt Number; a value the server would
  // refuse is caught before the order is created (spec 005).
  const orderReceiptShown = orderMode && paymentMethod === "in-store";
  const orderReceiptError = orderReceiptShown ? receiptNumberError(receiptInput) : null;
  if (orderReceiptError) orderBlockers.push(orderReceiptError);

  /**
   * The same list for a single purchase, in the web's order (`submitBlockers`
   * there): the item and its schedule, the customer, the receipt address, then
   * the card. Every one of these is already enforced when the button is pressed
   * — stating them up front is what stops a purchase being attempted with
   * details missing, instead of failing on an alert afterwards.
   */
  const purchaseBlockers: string[] = [];
  if (!selected) {
    purchaseBlockers.push("Pick an attraction to purchase.");
  } else if (!scheduledDate || !scheduledTime) {
    // Split out of the web's single "pick an attraction and set its date & time"
    // line: by the time this panel is on screen an attraction IS picked, so the
    // only useful half is where to go next.
    purchaseBlockers.push("Set the visit date & time in Purchase Details.");
  }
  if (!customerReady) purchaseBlockers.push("Enter the customer name.");
  if (sendEmail && !customerEmail.trim()) {
    purchaseBlockers.push(
      'Add an email for the receipt, or untick "Send email receipt".',
    );
  }
  if (cardBlocker) purchaseBlockers.push(cardBlocker);
  // Payment waits for the special for this visit; a failed check holds it
  // rather than charge full price (web CreatePurchase). Bulk orders are priced
  // by the server's order quote instead, so this is single purchases only.
  if (selected && specialBlocker) purchaseBlockers.push(specialBlocker);

  const blockers = orderMode ? orderBlockers : purchaseBlockers;
  const submitDisabled =
    submitting || isProcessingPayment || blockers.length > 0;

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
    if (
      !credentialsMatchChargeLocation(
        authorizeCredentialsLocationId,
        orderLocationId,
      )
    )
      return STALE_GATEWAY_LOCATION_MESSAGE;
    return null;
  };

  /**
   * An order writes one attraction purchase and/or event purchase per line, so
   * both lists have to re-read after it lands.
   */
  const markOrderListsStale = () => {
    markAttractionPurchasesStale();
    markEventPurchasesStale();
  };

  /**
   * The bulk path: create the order, attach its QR, then settle it.
   *
   * Same two-step shape as a single purchase — the order is written unpaid so the
   * charge has a payable to point at — and the same safety rule: a proven
   * failure rolls the order back, an *unknown* outcome never does, because a
   * card that may have been charged must not lose its order.
   */
  const submitOrder = async (token: string) => {
    const items = currentLine ? [...orderLines, currentLine] : [...orderLines];
    if (items.length === 0) {
      setToast({
        message: "Add at least one configured item to the order first.",
        type: "error",
      });
      return;
    }

    /** The cash leg's recording outcome, when there is one (spec 005). */
    let cashRecording: RecordingOutcome | null = null;
    const isCardPayment = paymentMethod === "authorize.net";
    if (isCardPayment && cardEntryRequired) {
      const reason = cardPreflightError();
      if (reason) {
        setPaymentError(reason);
        return;
      }
      setPaymentError("");
    }

    const order = await checkoutTicketOrder(token, items, {
      ...giftCardCodeField(giftCard),
      customer_id: selectedCustomerId ?? undefined,
      guest_name: customerName.trim() || "Walk-in Customer",
      guest_email: customerEmail.trim() || undefined,
      guest_phone: customerPhone.trim() || undefined,
      payment_method: paymentMethod,
      notes:
        notes.trim() ||
        `Staff order — ${items.length} item${items.length > 1 ? "s" : ""}`,
      // a changed order is a new sale; a retry of the same one keeps its key (web CreatePurchase)
      checkout_key: checkoutKeyFor(checkoutKeyRef.current, [
        "order",
        items.map((i) => [i.type, i.id, i.quantity, i.scheduledDate ?? null, i.scheduledTime ?? null]),
        selectedCustomerId ?? null,
        customerEmail.trim(),
      ]),
    });

    // One code admits the whole order, so it is stored on the order itself
    // rather than per line.
    const qrCode = await qr.generate(ticketOrderQrValue(order.id));
    if (qrCode) {
      await storeTicketOrderQrCode(token, order.id, qrCode, order.qrToken);
    }

    // `order` is already the server's own fresh record from the create call
    // above, so — unlike the single-purchase path — no separate re-read is
    // needed to reconcile what a gift card actually redeemed. The server
    // remains authoritative either way: this never charges the client's own
    // pre-computed order total.
    let orderChargeAmount = order.totalAmount;
    if (giftCard && isCardPayment) {
      const outcome = reconcileGiftCardPurchase({
        totalAmount: order.totalAmount,
        amountPaid: order.amountPaid,
        status: order.status,
        cardDetailsComplete: !cardIncomplete,
      });

      if (outcome.action === "settled") {
        checkoutKeyRef.current = { key: newCheckoutKey(), attempt: null };
        markOrderListsStale();
        Alert.alert(
          "Order created",
          `${order.referenceNumber}\nYour gift card covered the full amount.`,
          [{ text: "OK", onPress: () => router.back() }],
        );
        return;
      }
      if (outcome.action === "retry") {
        await rollbackTicketOrder(token, order.id);
        const message =
          outcome.reasonCode === "price-changed"
            ? "The price of this order changed while you were checking out. Nothing was charged and your gift card was not used — please try again."
            : `This order still owes ${money(outcome.serverDue)}. Please enter your card details and try again.`;
        setPaymentError(message);
        Alert.alert("Couldn't create order", message);
        return;
      }
      // A gift card that didn't fully cover the order can reach this branch
      // without ever running cardPreflightError() (it only runs when
      // cardEntryRequired), so the credential/location check has to be
      // repeated here before charging.
      if (
        !credentialsMatchChargeLocation(
          authorizeCredentialsLocationId,
          order.locationId,
        )
      ) {
        await rollbackTicketOrder(token, order.id);
        setPaymentError(STALE_GATEWAY_LOCATION_MESSAGE);
        Alert.alert("Couldn't create order", STALE_GATEWAY_LOCATION_MESSAGE);
        return;
      }
      orderChargeAmount = outcome.amount;
    }

    if (isCardPayment) {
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
            location_id: order.locationId,
            amount: orderChargeAmount,
            order_id: order.referenceNumber.slice(0, 20),
            description: `Ticket order ${order.referenceNumber}`,
            customer_id: selectedCustomerId ?? undefined,
            payable_id: order.id,
            payable_type: PAYMENT_TYPE.TICKET_ORDER,
            // The order sends its own receipt, and its QR is already stored on
            // the order above; a second receipt from the charge would double up
            // (web parity).
            send_email: false,
            customer: {
              first_name: customerName.trim().split(/\s+/)[0] || "",
              last_name:
                customerName.trim().split(/\s+/).slice(1).join(" ") || "",
              email: customerEmail.trim(),
              phone: customerPhone.trim(),
            },
          },
        );
      } catch (payErr) {
        if (chargeOutcomeUnknown(payErr)) {
          const message = chargeUnknownMessage("order", "Orders");
          setPaymentError(message);
          Alert.alert("Payment status unknown", message);
          return;
        }
        await rollbackTicketOrder(token, order.id);
        setPaymentError(getPaymentErrorMessage(payErr));
        Alert.alert("Payment failed", chargeFailureMessage(payErr, "order"));
        return;
      }

      if (!response.success) {
        await rollbackTicketOrder(token, order.id);
        const message = declineMessage(response.message, "purchase");
        setPaymentError(message);
        Alert.alert("Payment declined", message);
        return;
      }
      setPaymentError("");
    } else if (paymentMethod === "in-store") {
      // Cash honours the typed amount, capped at the order total; blank means
      // the whole total was collected.
      const typed = Number(amountPaid);
      const collected =
        typed > 0 ? Math.min(typed, order.totalAmount) : order.totalAmount;
      // Checked before the order was created (orderBlockers); shown = sent.
      const receiptCheck = checkReceiptNumber(receiptInput);
      const externalReference = receiptCheck.ok ? receiptCheck.value : null;
      const guarded = await recordPaymentGuarded({
        token,
        payableType: "ticket_order",
        payableId: order.id,
        amount: collected,
        receipt: externalReference,
        send: () =>
          recordPayment(
            token,
            orderCashPaymentInput({
              orderId: order.id,
              amount: collected,
              locationId: order.locationId,
              customerId: selectedCustomerId,
              referenceNumber: order.referenceNumber,
              externalReference,
            }),
          ),
      });
      // Signed out or switched account while this ran: nothing to tell this session.
      if (guarded.kind === "stale") return;
      cashRecording = createdRecordingOutcome(guarded);
      const unrecorded = createdRecordNotice(cashRecording, {
        createdTitle: "Order created",
        subject: "order",
        reference: order.referenceNumber,
        amountText: money(collected),
      });
      if (unrecorded) {
        // The order exists and must not be rolled back over a bookkeeping
        // problem — staff check or finish it from the order (web parity).
        checkoutKeyRef.current = { key: newCheckoutKey(), attempt: null };
        markOrderListsStale();
        Alert.alert(unrecorded.title, unrecorded.message, [
          { text: "OK", onPress: () => router.back() },
        ]);
        return;
      }
    }

    checkoutKeyRef.current = { key: newCheckoutKey(), attempt: null };
    markOrderListsStale();
    const chargedNote =
      giftCard && isCardPayment && orderChargeAmount !== order.totalAmount
        ? ` (${money(orderChargeAmount)} charged · gift card covered ${money(order.totalAmount - orderChargeAmount)})`
        : "";
    const recordingNote = cashRecording ? recordedNote(cashRecording) : null;
    Alert.alert(
      "Order created",
      `${order.referenceNumber}\n${money(order.totalAmount)}${chargedNote} · ${items.length} item${items.length > 1 ? "s" : ""}${
        paymentMethod === "paylater"
          ? "\nNothing collected — payment is due later."
          : ""
      }${recordingNote ? `\n\n${recordingNote}` : ""}`,
      [{ text: "OK", onPress: () => router.back() }],
    );
  };

  const handleSubmit = async () => {
    if (orderMode) {
      if (orderBlockers.length > 0) {
        setToast({ message: orderBlockers[0], type: "error" });
        return;
      }
      if (submitLockRef.current) return;
      const startedAt = Date.now();
      if (startedAt - lastSubmitAtRef.current < 3000) return;
      lastSubmitAtRef.current = startedAt;

      const orderToken = getToken();
      if (!orderToken) {
        Alert.alert("Not authenticated", "Please sign in again.");
        return;
      }

      submitLockRef.current = true;
      setSubmitting(true);
      setIsProcessingPayment(paymentMethod === "authorize.net");
      try {
        await submitOrder(orderToken);
      } catch (err) {
        Alert.alert(
          "Couldn't create order",
          err instanceof Error ? err.message : "Please try again.",
        );
      } finally {
        setSubmitting(false);
        setIsProcessingPayment(false);
        submitLockRef.current = false;
      }
      return;
    }

    if (!selected) {
      Alert.alert("Select an attraction", "Choose an attraction to purchase.");
      return;
    }
    // The purchase belongs to the attraction's own location, exactly like the
    // web's `selectedAttraction.locationId`.
    const effectiveLocationId = selected.locationId;
    if (effectiveLocationId == null) {
      Alert.alert(
        "Location unavailable",
        "This attraction has no location set.",
      );
      return;
    }
    if (!scheduledDate || !scheduledTime) {
      Alert.alert(
        "Select a visit date & time",
        "A visit date and time are required before purchasing.",
      );
      return;
    }
    // Backstop for the disabled button: never charge on an unchecked special.
    if (specialBlocker) {
      Alert.alert("Special price", specialBlocker);
      return;
    }
    if (submitLockRef.current) return;
    const now = Date.now();
    if (now - lastSubmitAtRef.current < 3000) return;
    lastSubmitAtRef.current = now;

    const token = getToken();
    if (!token) {
      Alert.alert("Not authenticated", "Please sign in again.");
      return;
    }

    const isCardPayment = paymentMethod === "authorize.net";
    if (isCardPayment && cardEntryRequired) {
      const reason = cardPreflightError();
      if (reason) {
        setPaymentError(reason);
        return;
      }
      setPaymentError("");
    }

    const additionalAddons = Object.entries(addonQty)
      .filter(([, qty]) => qty > 0)
      .map(([idStr, qty]) => {
        const addOn = selected.addOns.find((a) => a.id === Number(idStr));
        return addOn
          ? {
              addon_id: addOn.id,
              quantity: qty,
              price_at_purchase: addOn.price,
            }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    // Resolve pricing fresh, right now, instead of trusting `total` — which
    // can still reflect the debounced fee/special-pricing effect from BEFORE
    // the user's latest quantity/add-on/discount change. `baseTotal` itself is
    // synchronous (not debounced), so it already reflects current inputs.
    // Lock BEFORE the pricing round-trip, not after: a second tap during a
    // slow lookup (past the 3s throttle) must not start a second sale. Nothing
    // between here and the try below can return or throw, and its finally
    // releases the lock.
    submitLockRef.current = true;
    setSubmitting(true);
    const freshPricing = await resolveFreshPricing({
      token,
      entityType: "attraction",
      entityId: selected.id,
      basePrice: baseTotal,
      // The special: one ticket's price × tickets, for the visit.
      specialPricingBasePrice: selected.price,
      specialQuantity: quantity,
      locationId: effectiveLocationId,
      date: specialDate ?? scheduledDate,
      time: specialTime,
    });
    const freshTotal = freshPricing?.total ?? total;
    const freshAppliedFees = buildAppliedFees(
      freshPricing?.feeBreakdown ?? feeBreakdown,
    );
    const freshSpecialPricingDiscount =
      freshPricing?.specialPricingDiscount ?? specialPricingDiscount;
    const freshAppliedDiscounts = buildAppliedDiscounts(
      freshPricing?.specialPricing ?? specialPricing,
    );

    const isPayLater = paymentMethod === "paylater";
    // Web parity: a card always pays the full total; cash honours the typed
    // amount and falls back to the total; pay-later collects nothing now.
    // A cash amount is bounded by the order total, so an over-typed figure can
    // never be recorded as paid.
    const typedPaid = clampAmount(amountPaid, freshTotal);
    // Web parity: a card payment with a gift card applied posts amount_paid
    // as 0 rather than the pre-discount total — the server redeems the
    // gift_card_code and is the one to say what actually got paid.
    const paid = isPayLater
      ? 0
      : isCardPayment
        ? giftCard
          ? 0
          : freshTotal
        : typedPaid > 0
          ? typedPaid
          : freshTotal;

    const input: CreateAttractionPurchaseInput = {
      ...giftCardCodeField(giftCard),
      attraction_id: selected.id,
      customer_id: selectedCustomerId ?? undefined,
      guest_name: customerName.trim() || "Walk-in Customer",
      guest_email: customerEmail.trim() || undefined,
      guest_phone: customerPhone.trim() || undefined,
      quantity,
      amount: freshTotal,
      total_amount: freshTotal,
      amount_paid: paid,
      currency: "USD",
      method: isPayLater
        ? "paylater"
        : isCardPayment
          ? "authorize.net"
          : "cash",
      payment_method: paymentMethod,
      ...(paymentMethod === "in-store" ? { status: "confirmed" as const } : {}),
      location_id: effectiveLocationId,
      // The day of the sale at the venue (web michiganTodayKey), not the device's.
      purchase_date: venueTodayKey(),
      scheduled_date: scheduledDate,
      scheduled_time: scheduledTime,
      notes:
        notes.trim() ||
        `Attraction Purchase: ${selected.name} (${quantity} ticket${quantity > 1 ? "s" : ""})`,
      send_email: paymentMethod === "in-store" ? sendEmail : false,
      additional_addons:
        additionalAddons.length > 0 ? additionalAddons : undefined,
      applied_fees: freshAppliedFees.length > 0 ? freshAppliedFees : undefined,
      discount_amount:
        freshSpecialPricingDiscount > 0 ? freshSpecialPricingDiscount : undefined,
      applied_discounts:
        freshAppliedDiscounts.length > 0 ? freshAppliedDiscounts : undefined,
      checkout_key: checkoutKeyFor(checkoutKeyRef.current, [
        "attraction",
        selected.id,
        quantity,
        scheduledDate || null,
        scheduledTime || null,
        selectedCustomerId ?? null,
        customerEmail.trim(),
      ]),
    };

    setIsProcessingPayment(isCardPayment);
    try {
      // Web order: the purchase row is created first (unpaid), then charged, so
      // the charge can be linked to a payable that already exists.
      const { id: purchaseId } = await createAttractionPurchase(token, input);
      markAttractionPurchasesStale();

      // The server is authoritative for what a gift card actually redeemed —
      // re-read the purchase it just created rather than trust our own
      // pre-computed total, then decide whether a card charge is even needed
      // (web parity: PurchaseAttraction.tsx runs the same re-read +
      // settle/retry/charge dance after creating the purchase).
      let chargeAmount = freshTotal;
      if (giftCard && isCardPayment) {
        const record = await fetchAttractionPurchase({
          token,
          purchaseId,
        }).catch(() => null);
        const outcome = record
          ? reconcileGiftCardPurchase({
              totalAmount: record.totalAmount,
              amountPaid: record.amountPaid,
              status: record.status,
              cardDetailsComplete: !cardIncomplete,
            })
          : // A failed re-read proves nothing was settled — treat it the same
            // as an unconfirmed record rather than guess at its state.
            ({
              action: "retry",
              reasonCode: "price-changed",
              serverDue: 0,
            } as const);

        if (outcome.action === "settled") {
          checkoutKeyRef.current = { key: newCheckoutKey(), attempt: null };
          setPaymentError("");
          Alert.alert(
            "Purchase confirmed",
            `${selected.name}\nYour gift card covered the full amount.`,
            [{ text: "OK", onPress: () => router.back() }],
          );
          return;
        }
        if (outcome.action === "retry") {
          await rollbackAttractionPurchase(token, purchaseId);
          const message =
            outcome.reasonCode === "price-changed"
              ? "The price of this purchase changed while you were checking out. Nothing was charged and your gift card was not used — please try again."
              : `This purchase still owes ${money(outcome.serverDue)}. Please enter your card details and try again.`;
          setPaymentError(message);
          Alert.alert("Couldn't complete purchase", message);
          return;
        }
        // A gift card that didn't fully cover the purchase can reach this
        // branch without ever running cardPreflightError() (it only runs
        // when cardEntryRequired), so the credential/location check has to
        // be repeated here before charging.
        if (
          !credentialsMatchChargeLocation(
            authorizeCredentialsLocationId,
            effectiveLocationId,
          )
        ) {
          await rollbackAttractionPurchase(token, purchaseId);
          setPaymentError(STALE_GATEWAY_LOCATION_MESSAGE);
          Alert.alert(
            "Couldn't complete purchase",
            STALE_GATEWAY_LOCATION_MESSAGE,
          );
          return;
        }
        chargeAmount = outcome.amount;
      }

      if (isCardPayment) {
        // The QR rides along on the charge so the receipt email carries a
        // scannable ticket, exactly as the web attaches `qr_code`.
        const qrCode = await qr.generate(attractionPurchaseQrValue(purchaseId));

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
              amount: chargeAmount,
              order_id: `A${selected.id}-${String(Date.now()).slice(-8)}`,
              description: `Attraction Purchase: ${selected.name}`,
              customer_id: selectedCustomerId ?? undefined,
              payable_id: purchaseId,
              payable_type: PAYMENT_TYPE.ATTRACTION_PURCHASE,
              send_email: sendEmail,
              qr_code: qrCode ?? undefined,
              customer: {
                first_name: customerName.trim().split(/\s+/)[0] || "",
                last_name:
                  customerName.trim().split(/\s+/).slice(1).join(" ") || "",
                email: customerEmail.trim(),
                phone: customerPhone.trim(),
              },
            },
          );
        } catch (payErr) {
          // A lost response can't prove the card wasn't charged, so keep the
          // purchase and let staff reconcile rather than risk a double charge.
          if (chargeOutcomeUnknown(payErr)) {
            const message = chargeUnknownMessage("purchase", "the purchase list");
            setPaymentError(message);
            Alert.alert("Payment status unknown", message);
            return;
          }
          // Anything else proves no money moved, so the unpaid purchase must
          // not survive (web `forceDeletePurchase`).
          await rollbackAttractionPurchase(token, purchaseId);
          setPaymentError(getPaymentErrorMessage(payErr));
          Alert.alert("Payment failed", chargeFailureMessage(payErr, "purchase"));
          return;
        }

        if (!response.success) {
          await rollbackAttractionPurchase(token, purchaseId);
          const message = declineMessage(response.message, "purchase");
          setPaymentError(message);
          Alert.alert("Payment declined", message);
          return;
        }

        checkoutKeyRef.current = { key: newCheckoutKey(), attempt: null };
        setPaymentError("");
        Alert.alert(
          "Purchase confirmed",
          `${money(chargeAmount)} charged${
            giftCard
              ? ` · gift card covered ${money(freshTotal - chargeAmount)}`
              : ""
          } · ${selected.name}\n${
            !sendEmail
              ? "Email not sent per request."
              : response.email_sent === false
                ? "The receipt email was not sent."
                : "Receipt sent to email."
          }`,
          [{ text: "OK", onPress: () => router.back() }],
        );
        return;
      }

      checkoutKeyRef.current = { key: newCheckoutKey(), attempt: null };
      Alert.alert("Purchase created", `${money(freshTotal)} · ${selected.name}`, [
        { text: "OK", onPress: () => router.back() },
      ]);
    } catch (err) {
      Alert.alert(
        "Couldn't create purchase",
        err instanceof Error ? err.message : "Please try again.",
      );
    } finally {
      setSubmitting(false);
      setIsProcessingPayment(false);
      submitLockRef.current = false;
    }
  };

  const paymentOptions: {
    key: PaymentMethod;
    label: string;
    icon: IconName;
  }[] = [
    { key: "authorize.net", label: "Authorize.Net", icon: "credit-card" },
    { key: "in-store", label: "In-Store", icon: "dollar-sign" },
    { key: "paylater", label: "Pay Later", icon: "clock" },
  ];

  return (
    <View className="flex-1 bg-gray-50 dark:bg-black">
      {/* Off-screen QR, mounted only while a receipt QR is being generated. */}
      {qr.node}

      {/* Header */}
      <View className="bg-white dark:bg-neutral-900 pt-12 pb-4 px-5 w-full relative overflow-hidden z-10 border-b border-gray-100 dark:border-neutral-800">
        <View className="flex-row items-center gap-3 relative z-10">
          <Pressable
            onPress={() => router.back()}
            className="bg-gray-100 dark:bg-neutral-800 p-2 rounded-full"
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Feather name="chevron-left" size={20} color={headerIcon} />
          </Pressable>
          <View className="flex-1">
            <Text className="text-gray-900 dark:text-white text-lg font-bold">
              Create New Purchase
            </Text>
            <Text className="text-xs text-gray-500 dark:text-gray-400">
              Process on-site ticket purchases for customers
            </Text>
          </View>
        </View>
      </View>

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          className="flex-1"
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: 20,
            paddingBottom: insets.bottom + 40,
          }}
        >
          {/* Single purchase / Bulk order */}
          <View className="mb-4 self-start">
            <Segmented
              options={[
                { key: "single", label: "Single purchase" },
                { key: "bulk", label: "Bulk order" },
              ]}
              value={orderMode ? "bulk" : "single"}
              onChange={setMode}
            />
          </View>

          {orderMode && (
            <View className="mb-4 flex-row gap-3 rounded-lg border border-blue-200 dark:border-blue-900/40 bg-blue-50 dark:bg-blue-900/20 p-4">
              <Feather name="shopping-cart" size={18} color={PRIMARY} />
              <View className="flex-1">
                <Text className="text-sm font-semibold text-blue-800 dark:text-blue-300">
                  Bulk order mode
                </Text>
                <Text className="mt-1 text-xs text-blue-700 dark:text-blue-400">
                  Configure an item below, press &quot;Add item to order&quot;
                  in the Order panel, repeat for every ticket, then press
                  &quot;Create order&quot; — one order, one payment, one QR
                  code.
                </Text>
              </View>
            </View>
          )}

          {/* Select attraction / event */}
          <Section
            title={itemTab === "events" ? "Select Event" : "Select Attraction"}
            right={
              orderMode ? (
                <Segmented
                  small
                  options={[
                    { key: "attractions", label: "Attractions" },
                    { key: "events", label: "Events" },
                  ]}
                  value={itemTab}
                  onChange={setItemTab}
                />
              ) : undefined
            }
          >
            {itemTab === "events" ? (
              selectedEvent ? (
                <View className="rounded-xl border border-[#0644C7] bg-[#0644C7]/5 dark:bg-blue-900/20 p-4">
                  <View className="flex-row items-start gap-3">
                    <Thumb uri={mediaUrl(selectedEvent.images[0])} size={56} />
                    <View className="flex-1">
                      <Text
                        className="font-semibold text-gray-900 dark:text-white"
                        numberOfLines={2}
                      >
                        {selectedEvent.name}
                      </Text>
                      <Text className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                        Event
                      </Text>
                      <Text className="mt-1 text-lg font-bold text-[#0644C7] dark:text-blue-400">
                        {money(selectedEvent.price)}
                        <Text className="text-xs font-normal text-gray-500 dark:text-gray-400">
                          {" "}
                          /ticket
                        </Text>
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => {
                        setSelectedEvent(null);
                        setEventDate("");
                        setEventTime("");
                      }}
                      hitSlop={8}
                      accessibilityLabel="Clear selected event"
                    >
                      <Feather name="x" size={18} color="#9CA3AF" />
                    </Pressable>
                  </View>

                  {/* An event with no start/end time has nothing to pick, so
                      the venue books it by phone instead. */}
                  {eventCallToBook ? (
                    <View className="mt-4">
                      <CallToBookCard
                        venueName={eventVenue.name}
                        venuePhone={eventVenue.phone}
                        itemLabel="event"
                        onRequestCall={() => setCallToBookOpen("event")}
                      />
                    </View>
                  ) : (
                    <>
                      <Text className="mt-4 mb-2 text-xs font-medium text-gray-600 dark:text-gray-300">
                        Event date
                      </Text>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        className="-mx-1"
                      >
                        {eventDateOptions.map((date) => {
                          const active =
                            (eventDate || dateKeyOf(selectedEvent.startDate)) ===
                            date;
                          return (
                            <Pressable
                              key={date}
                              onPress={() => {
                                setEventDate(date);
                                setEventTime("");
                              }}
                              className={`mx-1 rounded-lg border px-3 py-2 ${
                                active
                                  ? "border-[#0644C7] bg-[#0644C7]"
                                  : "border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                              }`}
                            >
                              <Text
                                className={`text-xs font-semibold ${
                                  active
                                    ? "text-white"
                                    : "text-gray-700 dark:text-gray-200"
                                }`}
                              >
                                {formatDayMonth(date) || date}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </ScrollView>

                      {/* Time — only shown once the date has bookable slots, as on
                      the web. A slot that is already sold out is not returned by
                      the API, so it never appears here. */}
                      {loadingEventSlots ? (
                        <View className="mt-4 flex-row items-center gap-2">
                          <ActivityIndicator size="small" color={PRIMARY} />
                          <Text className="text-xs text-gray-500 dark:text-gray-400">
                            Loading available times…
                          </Text>
                        </View>
                      ) : eventSlots.length > 0 ? (
                        <>
                          <Text className="mt-4 mb-2 text-xs font-medium text-gray-600 dark:text-gray-300">
                            Time
                          </Text>
                          <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            className="-mx-1"
                          >
                            {eventSlots.map((slot) => {
                              const active = eventTime === slot;
                              const left = eventSlotsLeft?.[slot] ?? null;
                              const soldOut = isSoldOut(left);
                              return (
                                <Pressable
                                  key={slot}
                                  onPress={() => {
                                    setEventTime(slot);
                                    setEventQty((prev) =>
                                      clampToRemaining(prev, left),
                                    );
                                  }}
                                  disabled={soldOut}
                                  accessibilityState={{ disabled: soldOut }}
                                  className={`mx-1 items-center rounded-lg border px-3 py-2 ${
                                    soldOut
                                      ? "border-gray-200 bg-gray-50 opacity-50 dark:border-neutral-800 dark:bg-neutral-900"
                                      : active
                                        ? "border-[#0644C7] bg-[#0644C7]"
                                        : "border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                                  }`}
                                >
                                  <Text
                                    className={`text-xs font-semibold ${
                                      soldOut
                                        ? "text-gray-400 dark:text-gray-500"
                                        : active
                                          ? "text-white"
                                          : "text-gray-700 dark:text-gray-200"
                                    }`}
                                  >
                                    {convertTo12Hour(slot)}
                                  </Text>
                                  {/* Every branch keeps a `dark:` class so the
                                  css-interop feature set stays stable when the
                                  chip is selected (a post-mount upgrade throws). */}
                                  {left != null && (
                                    <Text
                                      className={`text-[10px] font-semibold ${
                                        soldOut
                                          ? "text-red-600 dark:text-red-400"
                                          : active
                                            ? "text-white/80 dark:text-white/80"
                                            : isLowRemaining(left)
                                              ? "text-amber-600 dark:text-amber-400"
                                              : "text-emerald-600 dark:text-emerald-400"
                                      }`}
                                    >
                                      {soldOut ? "Sold out" : `${left} left`}
                                    </Text>
                                  )}
                                </Pressable>
                              );
                            })}
                          </ScrollView>
                          {eventNeedsTime && !eventTime && (
                            <Text className="mt-2 text-[11px] text-amber-600 dark:text-amber-400">
                              Pick a time — this event limits tickets per slot.
                            </Text>
                          )}
                        </>
                      ) : (
                        <Text className="mt-4 text-[11px] text-amber-600 dark:text-amber-400">
                          No available time slots for this date.
                        </Text>
                      )}
                    </>
                  )}

                  {eventCallToBook ? null : (
                    <>
                      <Text className="mt-4 mb-2 text-xs font-medium text-gray-600 dark:text-gray-300">
                        Tickets
                      </Text>
                      <Stepper
                        value={eventQty}
                        onChange={setEventQty}
                        min={1}
                        max={eventQtyMax}
                      />
                      {eventSlotLeft != null && (
                        <Text
                          className={`mt-1.5 text-[11px] font-semibold ${
                            isLowRemaining(eventSlotLeft)
                              ? "text-amber-700 dark:text-amber-400"
                              : "text-emerald-700 dark:text-emerald-400"
                          }`}
                        >
                          {eventSlotLeft} ticket{eventSlotLeft === 1 ? "" : "s"}{" "}
                          left for this time
                        </Text>
                      )}
                    </>
                  )}
                </View>
              ) : loadingEvents ? (
                <View className="py-8 items-center">
                  <ActivityIndicator color={PRIMARY} />
                </View>
              ) : eventsCatalog.length === 0 ? (
                <Text className="text-sm text-gray-400 dark:text-gray-500 py-4 text-center">
                  No active events at this location.
                </Text>
              ) : (
                <ScrollView
                  style={{ maxHeight: ATTRACTION_LIST_MAX_HEIGHT }}
                  nestedScrollEnabled
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator
                >
                  {eventsCatalog.map((e) => (
                    <EventCard
                      key={e.id}
                      event={e}
                      onPress={() => {
                        setSelectedEvent(e);
                        setEventQty(1);
                        // the bare day: `start_date` arrives as a timestamp
                        setEventDate(dateKeyOf(e.startDate));
                        setEventTime("");
                      }}
                    />
                  ))}
                </ScrollView>
              )
            ) : selected ? (
              <AttractionCard
                attraction={selected}
                selected
                onClear={() => setSelected(null)}
              />
            ) : (
              <>
                <View className="h-12 flex-row items-center rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-4 mb-4">
                  <Feather name="search" size={16} color="#9CA3AF" />
                  <TextInput
                    value={search}
                    onChangeText={setSearch}
                    placeholder="Search attractions..."
                    placeholderTextColor="#9CA3AF"
                    className="ml-2 flex-1 text-base text-gray-900 dark:text-white"
                  />
                </View>
                {loadingAttractions ? (
                  <View className="py-8 items-center">
                    <ActivityIndicator color={PRIMARY} />
                  </View>
                ) : filteredAttractions.length === 0 ? (
                  <Text className="text-sm text-gray-400 dark:text-gray-500 py-4 text-center">
                    No active attractions found.
                  </Text>
                ) : (
                  <ScrollView
                    style={{ maxHeight: ATTRACTION_LIST_MAX_HEIGHT }}
                    nestedScrollEnabled
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator
                  >
                    {filteredAttractions.map((a) => (
                      <AttractionCard
                        key={a.id}
                        attraction={a}
                        onPress={() => pickAttraction(a)}
                      />
                    ))}
                  </ScrollView>
                )}
              </>
            )}
          </Section>

          {/* Purchase details belong to an attraction line; an event line is
              configured entirely in the picker above (web parity). */}
          {selected && itemTab === "attractions" && (
            <>
              {/* Purchase details — quantity / discount / paid / notes, then
                  add-ons and the schedule, matching the web card. */}
              <Section icon="tag" title="Purchase Details">
                <FieldLabel>Quantity</FieldLabel>
                <View className="flex-row items-center gap-3 mb-1">
                  <Stepper
                    value={quantity}
                    onChange={setQuantity}
                    min={1}
                    max={quantityMax}
                  />
                  <Text className="text-xs text-gray-500 dark:text-gray-400">
                    {money(selected.price)} × {quantity} ={" "}
                    <Text className="font-semibold text-gray-800 dark:text-gray-200">
                      {money(subtotal)}
                    </Text>
                  </Text>
                </View>
                {/* Live cap for the picked slot — the "+" above stops here. */}
                {attractionSlotLeft != null ? (
                  <Text
                    className={`mb-4 text-[11px] font-semibold ${
                      isLowRemaining(attractionSlotLeft)
                        ? "text-amber-700 dark:text-amber-400"
                        : "text-emerald-700 dark:text-emerald-400"
                    }`}
                  >
                    {attractionSlotLeft} ticket
                    {attractionSlotLeft === 1 ? "" : "s"} left for this time
                  </Text>
                ) : (
                  <View className="mb-4" />
                )}

                {/* An order is priced by the server, so a manual per-line
                    discount has nowhere to go there (web hides it too). */}
                {!orderMode && (
                  <InputField
                    label="Discount ($)"
                    value={discount}
                    onChangeText={setDiscount}
                    onBlur={() =>
                      setDiscount(clampAmountText(discount, discountCeiling))
                    }
                    placeholder="0"
                    keyboardType="decimal-pad"
                    containerClassName="mb-4"
                  />
                )}

                <InputField
                  label={
                    paymentMethod === "paylater"
                      ? "Amount Paid  (Auto: $0.00)"
                      : "Amount Paid"
                  }
                  value={paymentMethod === "paylater" ? "0" : amountPaid}
                  onChangeText={setAmountPaid}
                  onBlur={() =>
                    setAmountPaid(clampAmountText(amountPaid, total))
                  }
                  editable={paymentMethod !== "paylater"}
                  placeholder="0.00"
                  keyboardType="decimal-pad"
                  containerClassName="mb-4"
                />

                {/* Receipt Number — a bulk order's in-store payment only; a single
                    sale's payment travels inside the sale and can't carry one (D3). */}
                {orderReceiptShown && (
                  <ReceiptNumberField
                    value={receiptInput}
                    onChangeText={setReceiptInput}
                    editable={!submitting}
                    className="mb-4"
                  />
                )}

                <FieldLabel>Notes</FieldLabel>
                <View className="rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-4 py-3">
                  <TextInput
                    value={notes}
                    onChangeText={setNotes}
                    placeholder="Additional notes..."
                    placeholderTextColor="#9CA3AF"
                    multiline
                    textAlignVertical="top"
                    className="min-h-[56px] text-base text-gray-900 dark:text-white"
                  />
                </View>

                {/* Add-ons */}
                {orderedAddOns.length > 0 && (
                  <View className="mt-6 pt-5 border-t border-gray-100 dark:border-neutral-800">
                    <View className="flex-row items-center gap-2 mb-3">
                      <Feather name="tag" size={14} color="#6B7280" />
                      <Text className="text-sm font-medium text-gray-700 dark:text-gray-200">
                        Add-ons
                      </Text>
                    </View>
                    {orderedAddOns.map((addOn) => (
                      <View
                        key={addOn.id}
                        className="flex-row items-center gap-2.5 p-2 mb-2 rounded-lg bg-gray-50 dark:bg-neutral-800"
                      >
                        <Thumb
                          uri={firstMediaUrl(addOn.image)}
                          size={40}
                          placeholder="No Img"
                        />
                        <View className="flex-1">
                          <Text
                            className="text-xs font-medium text-gray-800 dark:text-gray-100"
                            numberOfLines={1}
                          >
                            {addOn.name}
                          </Text>
                          <Text className="text-[10px] text-gray-500 dark:text-gray-400">
                            {money(addOn.price)} each
                            {addOn.minQuantity > 1
                              ? ` · min ${addOn.minQuantity}`
                              : ""}
                          </Text>
                        </View>
                        <Stepper
                          value={addonQty[addOn.id] ?? 0}
                          onChange={(n) => setAddon(addOn.id, n)}
                          min={0}
                          max={addOn.maxQuantity || DEFAULT_MAX_QUANTITY}
                        />
                      </View>
                    ))}
                  </View>
                )}

                {/* No usable availability at this venue → booked by phone, so
                    the schedule picker is replaced rather than left empty. */}
                {attractionCallToBook && (
                  <View className="mt-6 pt-5 border-t border-gray-100 dark:border-neutral-800">
                    <CallToBookCard
                      venueName={attractionVenue.name}
                      venuePhone={attractionVenue.phone}
                      itemLabel="attraction"
                      onRequestCall={() => setCallToBookOpen("attraction")}
                    />
                  </View>
                )}

                {/* Schedule */}
                {!attractionCallToBook && selected.availability.length > 0 && (
                  <View className="mt-6 pt-5 border-t border-gray-100 dark:border-neutral-800">
                    <View className="flex-row items-center gap-2 mb-1">
                      <Feather name="calendar" size={14} color="#6B7280" />
                      <Text className="text-sm font-medium text-gray-700 dark:text-gray-200">
                        Schedule <Text className="text-red-500">*</Text>
                      </Text>
                    </View>
                    <Text className="text-xs text-gray-500 dark:text-gray-400 mb-3">
                      A visit date and time are required.
                    </Text>
                    <ScheduleCalendar
                      availability={selected.availability}
                      dayOffDates={dayOffAvailability.fullDayOffDates}
                      limitedDates={dayOffAvailability.partialDates}
                      scheduledDate={scheduledDate}
                      scheduledTime={scheduledTime}
                      availableTimeSlots={availableTimeSlots}
                      slotRemaining={slotRemaining}
                      minDate={todayKey}
                      dealDates={dealDates}
                      onDateSelect={setScheduledDate}
                      onTimeSelect={(time) => {
                        setScheduledTime(time);
                        // Trim an over-large quantity down to what this slot can
                        // still take (web parity).
                        setQuantity((prev) =>
                          clampToRemaining(
                            prev,
                            remainingForSlot(slotRemaining, time),
                          ),
                        );
                      }}
                    />
                    <SpecialDealNote
                      deals={specialDeals}
                      selectedDate={scheduledDate}
                      applied={!!specialPricing?.has_special_pricing}
                      checkFailed={specialCheckFailed}
                      onRetry={retrySpecial}
                      className="mt-3"
                    />
                  </View>
                )}
              </Section>
            </>
          )}

          {/* Customer — sits directly after the item's own details, and stays
              outside the block above so it shows for an event line and before
              anything is picked (web parity). */}
          <Section title="Customer Information">
            <View className="mb-1">
              <InputField
                label={selectedCustomerId ? "Email  (Customer Found)" : "Email"}
                value={customerEmail}
                onChangeText={(t) => {
                  setCustomerEmail(t);
                  setSelectedCustomerId(null);
                }}
                onFocus={() =>
                  foundCustomers.length > 0 && setShowCustomerList(true)
                }
                placeholder="customer@example.com"
                keyboardType="email-address"
                autoCapitalize="none"
                rightAccessory={
                  searchingCustomer ? (
                    <ActivityIndicator size="small" color="#9CA3AF" />
                  ) : selectedCustomerId ? (
                    <Feather name="check-circle" size={18} color="#22C55E" />
                  ) : undefined
                }
              />
              <EmailSuggestions
                value={customerEmail}
                onSelect={(email) => {
                  setCustomerEmail(email);
                  setSelectedCustomerId(null);
                }}
                suppressed={showCustomerList && foundCustomers.length > 0}
              />
            </View>
            {showCustomerList && foundCustomers.length > 0 && (
              <View className="border border-gray-200 dark:border-neutral-700 rounded-2xl mb-3 overflow-hidden">
                {foundCustomers.slice(0, 5).map((c) => (
                  <Pressable
                    key={c.id}
                    onPress={() => selectCustomer(c)}
                    className="px-4 py-3 border-b border-gray-100 dark:border-neutral-800"
                  >
                    <Text className="text-sm font-medium text-gray-900 dark:text-white">
                      {c.firstName} {c.lastName}
                    </Text>
                    <Text className="text-xs text-gray-500 dark:text-gray-400">
                      {c.email}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}

            <InputField
              label="Customer Name"
              value={customerName}
              onChangeText={setCustomerName}
              placeholder="Walk-in Customer"
              containerClassName="mb-4 mt-3"
            />
            <InputField
              label="Phone"
              value={customerPhone}
              onChangeText={setCustomerPhone}
              placeholder="(555) 123-4567"
              keyboardType="phone-pad"
            />
          </Section>

          {/* Payment covers whatever is being sold — an attraction, an event, or
              a whole order. */}
          {(selected || selectedEvent || orderLines.length > 0) && (
            <>
              {/* Payment */}
              <Section icon="credit-card" title="Payment">
                <View className="flex-row gap-2 mb-4">
                  {paymentOptions.map((opt) => {
                    const active = paymentMethod === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        onPress={() => {
                          setPaymentMethod(opt.key);
                          setPaymentError("");
                          if (opt.key === "in-store")
                            setAmountPaid(String(total));
                        }}
                        className={`flex-1 items-center justify-center gap-1 py-3 rounded-lg border ${
                          active
                            ? "bg-[#0644C7] border-[#0644C7]"
                            : "bg-white dark:bg-neutral-900 border-gray-300 dark:border-neutral-700"
                        }`}
                      >
                        <Feather
                          name={opt.icon}
                          size={16}
                          color={active ? "#FFFFFF" : "#6B7280"}
                        />
                        <Text
                          className={`text-xs font-semibold ${
                            active
                              ? "text-white"
                              : "text-gray-600 dark:text-gray-300"
                          }`}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View className="mb-4">
                  <FieldLabel>Have a gift card?</FieldLabel>
                  <GiftCardCheckoutField
                    locationId={orderLocationId}
                    items={giftCardItems}
                    subtotal={giftCardSubtotal}
                    applied={giftCard}
                    onApplied={setGiftCard}
                    disabled={submitting || isProcessingPayment}
                  />
                  {!cardEntryRequired && giftCard && (
                    <Text className="mt-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                      Covers the full amount — no card needed.
                    </Text>
                  )}
                </View>

                {paymentMethod === "paylater" && (
                  <View className="flex-row gap-2 rounded-lg border border-orange-200 dark:border-orange-900/40 bg-orange-50 dark:bg-orange-900/20 p-4">
                    <Feather name="info" size={16} color="#EA580C" />
                    <View className="flex-1">
                      <Text className="text-sm font-medium text-orange-800 dark:text-orange-300">
                        Payment will be collected later
                      </Text>
                      <Text className="text-xs text-orange-700 dark:text-orange-400 mt-1">
                        No payment is being processed now. Customer will pay at
                        a later time.
                      </Text>
                    </View>
                  </View>
                )}

                {paymentMethod === "authorize.net" && (
                  <View className="rounded-lg border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800/50 p-4">
                    <Text className="text-sm font-medium text-gray-700 dark:text-gray-200 mb-3">
                      Card Details
                    </Text>

                    {/* Web parity: the "Authorize.Net Not Configured" modal,
                        inline here — cash and pay-later still work. */}
                    {authorizeUnavailable && (
                      <View className="mb-3 flex-row items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-900/40 bg-amber-50 dark:bg-amber-900/20 p-2.5">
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

                    <Text className="text-xs font-medium text-gray-700 dark:text-gray-200 mb-1">
                      Card Number
                    </Text>
                    <View
                      className={`h-12 flex-row items-center rounded-lg border px-3 bg-white dark:bg-neutral-900 ${
                        cardNumber && cardValid
                          ? "border-green-400"
                          : cardNumber
                            ? "border-red-400"
                            : "border-gray-300 dark:border-neutral-700"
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
                        className="flex-1 text-sm text-gray-900 dark:text-white"
                      />
                      {!!cardNumber && cardValid && (
                        <Feather
                          name="check-circle"
                          size={16}
                          color="#16A34A"
                        />
                      )}
                    </View>
                    {!!cardNumber && (
                      <Text className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                        {getCardType(cardNumber)}
                      </Text>
                    )}

                    <View className="flex-row gap-2 mt-3">
                      <View className="flex-1">
                        <Text className="text-xs font-medium text-gray-700 dark:text-gray-200 mb-1">
                          Month
                        </Text>
                        <SelectRow
                          icon="calendar"
                          value={cardMonth || null}
                          placeholder="MM"
                          onPress={() => setSheet("month")}
                        />
                      </View>
                      <View className="flex-1">
                        <Text className="text-xs font-medium text-gray-700 dark:text-gray-200 mb-1">
                          Year
                        </Text>
                        <SelectRow
                          icon="calendar"
                          value={cardYear || null}
                          placeholder="YYYY"
                          onPress={() => setSheet("year")}
                        />
                      </View>
                    </View>

                    <View className="mt-3">
                      <Text className="text-xs font-medium text-gray-700 dark:text-gray-200 mb-1">
                        CVV
                      </Text>
                      <View className="h-12 flex-row items-center rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3">
                        <TextInput
                          value={cardCVV}
                          onChangeText={(v) => {
                            const digits = v.replace(/\D/g, "");
                            if (digits.length <= 4) setCardCVV(digits);
                          }}
                          placeholder="123"
                          placeholderTextColor="#9CA3AF"
                          keyboardType="number-pad"
                          maxLength={4}
                          editable={!isProcessingPayment}
                          className="flex-1 text-sm text-gray-900 dark:text-white"
                        />
                      </View>
                    </View>

                    {!!paymentError && (
                      <View className="mt-3 rounded-lg border border-red-200 dark:border-red-900/40 bg-red-50 dark:bg-red-900/20 p-2">
                        <Text className="text-xs text-red-800 dark:text-red-300">
                          {paymentError}
                        </Text>
                      </View>
                    )}

                    <View className="flex-row items-center gap-2 mt-3">
                      <Feather name="lock" size={14} color="#9CA3AF" />
                      <Text className="text-xs text-gray-500 dark:text-gray-400">
                        Secure payment powered by Authorize.Net
                      </Text>
                    </View>
                  </View>
                )}
              </Section>
            </>
          )}

          {/* The order panel replaces the single-purchase summary: its lines and
              totals are the server's quote, not a local calculation. */}
          {orderMode ? (
            <Section title="Order">
              <View className="mb-4 overflow-hidden rounded-lg border border-gray-100 dark:border-neutral-800">
                {orderLines.length === 0 && !currentLine && (
                  <Text className="p-4 text-center text-sm text-gray-400 dark:text-gray-500">
                    No items yet — pick an attraction or event above to start
                    the order.
                  </Text>
                )}

                {orderLines.map((line, i) => {
                  const priced = orderQuote?.lines.find(
                    (l) => l.position === i + 1,
                  );
                  return (
                    <View
                      key={line.key}
                      className="flex-row items-center gap-2 border-b border-gray-100 dark:border-neutral-800 p-3"
                    >
                      <View className="flex-1">
                        <Text
                          className="text-sm font-medium text-gray-900 dark:text-white"
                          numberOfLines={1}
                        >
                          {line.quantity}× {line.name}
                        </Text>
                        <Text className="text-xs text-gray-500 dark:text-gray-400">
                          {/* the line's day as "Mon, Oct 26", as the web cart shows it */}
                          {line.scheduledDate
                            ? formatDayMonth(line.scheduledDate) || line.scheduledDate
                            : ""}
                          {line.scheduledTime
                            ? ` · ${convertTo12Hour(line.scheduledTime)}`
                            : ""}
                        </Text>
                      </View>
                      <Text className="text-sm font-semibold text-gray-900 dark:text-white">
                        {priced ? money(priced.totalAmount) : "—"}
                      </Text>
                      <Pressable
                        onPress={() => editOrderLine(line.key)}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={`Edit ${line.name}`}
                        className="p-1"
                      >
                        <Feather name="edit-2" size={14} color={PRIMARY} />
                      </Pressable>
                      <Pressable
                        onPress={() => removeOrderLine(line.key)}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${line.name}`}
                        className="p-1"
                      >
                        <Feather name="x" size={14} color="#EF4444" />
                      </Pressable>
                    </View>
                  );
                })}

                {/* The item still being configured is quoted and sold with the
                    rest, so it is shown as a pending line rather than omitted. */}
                {!!currentLine && (
                  <View className="flex-row items-center gap-2 bg-blue-50 dark:bg-blue-900/20 p-3">
                    <View className="flex-1">
                      <Text
                        className="text-sm font-medium text-gray-900 dark:text-white"
                        numberOfLines={1}
                      >
                        {currentLine.quantity}× {currentLine.name}
                      </Text>
                      <Text className="text-xs text-blue-700 dark:text-blue-400">
                        configuring above — included when you create the order
                      </Text>
                    </View>
                    <Text className="text-sm font-semibold text-gray-900 dark:text-white">
                      {(() => {
                        const priced = orderQuote?.lines.find(
                          (l) => l.position === orderLines.length + 1,
                        );
                        return priced ? money(priced.totalAmount) : "—";
                      })()}
                    </Text>
                  </View>
                )}
              </View>

              {orderQuote && (
                <View className="mb-4">
                  <View className="flex-row justify-between mb-1.5">
                    <Text className="text-sm text-gray-500 dark:text-gray-400">
                      Subtotal
                    </Text>
                    <Text className="text-sm text-gray-900 dark:text-white">
                      {money(orderQuote.subtotal)}
                    </Text>
                  </View>
                  {orderQuote.discountAmount > 0 && (
                    <View className="flex-row justify-between mb-1.5">
                      <Text className="text-sm text-green-700 dark:text-green-400">
                        Discounts
                      </Text>
                      <Text className="text-sm font-medium text-green-700 dark:text-green-400">
                        −{money(orderQuote.discountAmount)}
                      </Text>
                    </View>
                  )}
                  {orderQuote.feeTotal > 0 && (
                    <View className="flex-row justify-between mb-1.5">
                      <Text className="text-sm text-gray-500 dark:text-gray-400">
                        Fees
                      </Text>
                      <Text className="text-sm text-gray-900 dark:text-white">
                        {money(orderQuote.feeTotal)}
                      </Text>
                    </View>
                  )}
                  <View className="flex-row justify-between border-t border-gray-200 dark:border-neutral-700 pt-3 mt-1">
                    <Text className="text-base font-bold text-gray-900 dark:text-white">
                      Total ({orderQuote.ticketCount} ticket
                      {orderQuote.ticketCount === 1 ? "" : "s"})
                    </Text>
                    <Text className="text-base font-bold text-gray-900 dark:text-white">
                      {money(orderQuote.totalAmount)}
                    </Text>
                  </View>
                  {giftCard &&
                    giftCardDiscountFor(giftCard, orderQuote.totalAmount) >
                      0 && (
                      <>
                        <View className="flex-row justify-between mt-2">
                          <Text className="text-sm text-emerald-700 dark:text-emerald-400">
                            Gift card {giftCard.code}
                          </Text>
                          <Text className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
                            −
                            {money(
                              giftCardDiscountFor(
                                giftCard,
                                orderQuote.totalAmount,
                              ),
                            )}
                          </Text>
                        </View>
                        <View className="flex-row justify-between mt-1">
                          <Text className="text-sm font-semibold text-gray-900 dark:text-white">
                            Amount Due
                          </Text>
                          <Text className="text-sm font-semibold text-gray-900 dark:text-white">
                            {money(orderGiftCardDue ?? orderQuote.totalAmount)}
                          </Text>
                        </View>
                      </>
                    )}
                </View>
              )}

              <Pressable
                onPress={addCurrentToOrder}
                disabled={
                  submitting ||
                  (itemTab === "events" ? !selectedEvent : !selected)
                }
                className={`mb-2 h-12 flex-row items-center justify-center gap-2 rounded-lg border-2 border-dashed ${
                  currentLine
                    ? "border-[#0644C7] bg-[#0644C7]/5"
                    : "border-blue-300 dark:border-blue-900/60"
                } ${
                  submitting ||
                  (itemTab === "events" ? !selectedEvent : !selected)
                    ? "opacity-40"
                    : "active:opacity-70"
                }`}
              >
                <Feather name="plus" size={16} color={PRIMARY} />
                <Text className="text-sm font-semibold text-[#0644C7] dark:text-blue-400">
                  Add item to order
                </Text>
              </Pressable>

              {itemTab === "attractions" &&
                selected &&
                (!scheduledDate || !scheduledTime) && (
                  <Text className="mb-2 text-[11px] text-gray-500 dark:text-gray-400">
                    Needs a visit date &amp; time — set them in Purchase
                    Details.
                  </Text>
                )}

              <View className="mb-3 flex-row items-start gap-2">
                <Feather name="mail" size={13} color="#9CA3AF" />
                <Text className="flex-1 text-xs text-gray-500 dark:text-gray-400">
                  The receipt emails automatically when the customer has an
                  email on file.
                </Text>
              </View>

              <Pressable
                onPress={handleSubmit}
                disabled={submitDisabled}
                className={`h-14 flex-row items-center justify-center gap-2 rounded-lg bg-[#0644C7] ${
                  submitDisabled ? "opacity-50" : "active:opacity-90"
                }`}
              >
                {submitting || isProcessingPayment ? (
                  <>
                    <ActivityIndicator color="#FFFFFF" />
                    <Text className="text-base font-semibold text-white">
                      Processing...
                    </Text>
                  </>
                ) : (
                  <>
                    <Feather name="shopping-cart" size={18} color="#FFFFFF" />
                    <Text className="text-base font-semibold text-white">
                      Create order
                      {orderQuote
                        ? ` · ${money(orderGiftCardDue ?? orderQuote.totalAmount)}`
                        : ""}
                    </Text>
                  </>
                )}
              </Pressable>

              {orderBlockers.length > 0 && !submitting && (
                <Text className="mt-2 text-center text-[11px] text-amber-700 dark:text-amber-400">
                  {orderBlockers[0]}
                </Text>
              )}

              {orderLines.length > 0 && (
                <Pressable
                  onPress={() => setOrderLines([])}
                  className="mt-3 items-center py-2 active:opacity-70"
                  accessibilityRole="button"
                >
                  <Text className="text-xs text-gray-400 dark:text-gray-500">
                    Clear order
                  </Text>
                </Pressable>
              )}
            </Section>
          ) : (
            /* Order summary */
            <Section title="Order Summary">
              {selected ? (
                <>
                  <View className="flex-row items-start gap-3 mb-4 p-3 rounded-lg bg-gray-50 dark:bg-neutral-800">
                    <Thumb
                      uri={mediaUrl(selected.images[0])}
                      size={56}
                      placeholder="N/A"
                    />
                    <View className="flex-1">
                      <View className="flex-row items-start justify-between gap-1">
                        <Text
                          className="flex-1 text-sm font-semibold text-gray-800 dark:text-white"
                          numberOfLines={1}
                        >
                          {selected.name}
                        </Text>
                        <Pressable
                          onPress={() => setSelected(null)}
                          hitSlop={8}
                          accessibilityLabel="Remove attraction"
                        >
                          <Feather name="x" size={14} color="#9CA3AF" />
                        </Pressable>
                      </View>
                      <Text className="text-xs text-gray-500 dark:text-gray-400">
                        {normalizeCategory(selected.category)}
                      </Text>
                      <Text className="text-sm font-bold text-[#0644C7] dark:text-blue-400 mt-1">
                        {money(selected.price)}
                        <Text className="text-xs font-normal text-gray-500 dark:text-gray-400">
                          {" "}
                          {pricingSuffix(selected.pricingType)}
                        </Text>
                      </Text>
                    </View>
                  </View>

                  <View className="flex-row justify-between mb-2">
                    <Text className="text-sm text-gray-500 dark:text-gray-400">
                      Qty: {quantity} × {money(selected.price)}
                    </Text>
                    <Text className="text-sm font-medium text-gray-900 dark:text-white">
                      {money(subtotal)}
                    </Text>
                  </View>

                  {orderedAddOns
                    .filter((a) => (addonQty[a.id] ?? 0) > 0)
                    .map((a) => (
                      <View
                        key={a.id}
                        className="flex-row justify-between mb-2"
                      >
                        <Text
                          className="flex-1 mr-2 text-sm text-gray-500 dark:text-gray-400"
                          numberOfLines={1}
                        >
                          {a.name} × {addonQty[a.id]}
                        </Text>
                        <Text className="text-sm font-medium text-gray-900 dark:text-white">
                          {money(a.price * (addonQty[a.id] ?? 0))}
                        </Text>
                      </View>
                    ))}

                  {discountNum > 0 && (
                    <View className="flex-row justify-between mb-2">
                      <Text className="text-sm text-red-500">Discount</Text>
                      <Text className="text-sm font-medium text-red-500">
                        -{money(discountNum)}
                      </Text>
                    </View>
                  )}

                  {specialPricing?.has_special_pricing &&
                    specialPricing.discounts_applied.map((d, i) => (
                      <View key={i} className="flex-row justify-between mb-2">
                        <Text
                          className="flex-1 mr-2 text-sm text-green-700 dark:text-green-400"
                          numberOfLines={1}
                        >
                          {d.name}
                        </Text>
                        <Text className="text-sm font-medium text-green-700 dark:text-green-400">
                          -{money(d.discount_amount)}
                        </Text>
                      </View>
                    ))}

                  {feeBreakdown?.fees.map((f, i) => (
                    <View
                      key={feeRowKey(f, i)}
                      className="flex-row justify-between mb-2"
                    >
                      <Text
                        className="flex-1 mr-2 text-sm text-gray-500 dark:text-gray-400"
                        numberOfLines={1}
                      >
                        {f.fee_name} ({f.fee_label})
                        {f.fee_application_type === "inclusive"
                          ? " · Included"
                          : ""}
                      </Text>
                      <Text className="text-sm font-medium text-gray-900 dark:text-white">
                        {f.fee_application_type === "additive"
                          ? `+${money(f.fee_amount)}`
                          : money(f.fee_amount)}
                      </Text>
                    </View>
                  ))}

                  <View className="flex-row justify-between pt-3 mt-1 border-t border-gray-200 dark:border-neutral-700">
                    <Text className="text-lg font-bold text-gray-900 dark:text-white">
                      Total
                    </Text>
                    <Text className="text-lg font-bold text-gray-900 dark:text-white">
                      {money(total)}
                    </Text>
                  </View>
                  {giftCard && giftCardDiscountFor(giftCard, total) > 0 && (
                    <>
                      <View className="flex-row justify-between mt-2">
                        <Text className="text-sm text-emerald-700 dark:text-emerald-400">
                          Gift card {giftCard.code}
                        </Text>
                        <Text className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
                          −{money(giftCardDiscountFor(giftCard, total))}
                        </Text>
                      </View>
                      <View className="flex-row justify-between mt-1">
                        <Text className="text-sm font-semibold text-gray-900 dark:text-white">
                          Amount Due
                        </Text>
                        <Text className="text-sm font-semibold text-gray-900 dark:text-white">
                          {money(singleGiftCardDue)}
                        </Text>
                      </View>
                    </>
                  )}
                  {paymentMethod === "paylater" && (
                    <View className="flex-row justify-between mt-1">
                      <Text className="text-sm font-semibold text-orange-700 dark:text-orange-400">
                        Amount Due Now
                      </Text>
                      <Text className="text-sm font-semibold text-orange-700 dark:text-orange-400">
                        $0.00
                      </Text>
                    </View>
                  )}

                  <View className="mt-4 mb-4">
                    <CheckboxRow
                      checked={sendEmail}
                      onToggle={() => setSendEmail((v) => !v)}
                      label={
                        <View className="flex-row items-center gap-1.5">
                          <Feather name="mail" size={14} color="#9CA3AF" />
                          <Text className="text-sm text-gray-700 dark:text-gray-200">
                            Send email receipt
                          </Text>
                        </View>
                      }
                    />
                  </View>

                  <SpecialCheckAlert
                    failed={specialCheckFailed}
                    onRetry={retrySpecial}
                    className="mb-3"
                  />
                  <Pressable
                    onPress={handleSubmit}
                    disabled={submitDisabled}
                    className={`h-14 flex-row items-center justify-center gap-2 rounded-lg bg-[#0644C7] ${
                      submitDisabled ? "opacity-50" : "active:opacity-90"
                    }`}
                  >
                    {submitting || isProcessingPayment ? (
                      <>
                        <ActivityIndicator color="#FFFFFF" />
                        <Text className="text-base font-semibold text-white">
                          Processing...
                        </Text>
                      </>
                    ) : (
                      <>
                        <Feather
                          name="shopping-cart"
                          size={18}
                          color="#FFFFFF"
                        />
                        <Text className="text-base font-semibold text-white">
                          {giftCard && singleGiftCardDue === 0
                            ? "Complete with Gift Card"
                            : "Complete Purchase"}
                        </Text>
                      </>
                    )}
                  </Pressable>

                  {/* What is still missing, one step at a time — the web's
                    `submitBlockers[0]` under its own submit button. */}
                  {purchaseBlockers.length > 0 && !submitting && (
                    <Text className="mt-2 text-center text-[11px] text-amber-700 dark:text-amber-400">
                      {purchaseBlockers[0]}
                    </Text>
                  )}
                </>
              ) : (
                <View className="items-center py-8">
                  <Feather name="shopping-cart" size={44} color="#D1D5DB" />
                  <Text className="text-sm text-gray-500 dark:text-gray-400 mt-4">
                    Select an attraction to begin
                  </Text>
                </View>
              )}
            </Section>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {!!toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}

      {/* Card expiry pickers */}
      <BottomSheet
        visible={sheet === "month" || sheet === "year"}
        onClose={() => setSheet(null)}
        title={sheet === "year" ? "Expiry Year" : "Expiry Month"}
      >
        <ScrollView className="px-4 pb-6" showsVerticalScrollIndicator={false}>
          {(sheet === "year" ? cardYears() : CARD_MONTHS).map((option) => {
            const isSelected =
              sheet === "year" ? cardYear === option : cardMonth === option;
            return (
              <Pressable
                key={option}
                onPress={() => {
                  if (sheet === "year") setCardYear(option);
                  else setCardMonth(option);
                  setSheet(null);
                }}
                className={`flex-row items-center justify-between px-4 py-3 rounded-xl mb-1 ${
                  isSelected ? "bg-blue-50 dark:bg-blue-900/20" : ""
                }`}
              >
                <Text
                  className={`text-base font-medium ${
                    isSelected
                      ? "text-blue-600 dark:text-blue-400"
                      : "text-gray-700 dark:text-gray-200"
                  }`}
                >
                  {option}
                </Text>
                {isSelected && (
                  <Feather name="check" size={16} color="#3B82F6" />
                )}
              </Pressable>
            );
          })}
        </ScrollView>
      </BottomSheet>

      {/* Callback request for whichever item is booked by phone. The venue and
          entity always come from the item's own location. */}
      <CallToBookSheet
        visible={callToBookOpen !== null}
        onClose={() => setCallToBookOpen(null)}
        locationId={
          (callToBookOpen === "event"
            ? selectedEvent?.locationId
            : selected?.locationId) ?? null
        }
        venueName={
          callToBookOpen === "event" ? eventVenue.name : attractionVenue.name
        }
        venuePhone={
          callToBookOpen === "event" ? eventVenue.phone : attractionVenue.phone
        }
        entityType={callToBookOpen === "event" ? "event" : "attraction"}
        entityId={
          (callToBookOpen === "event" ? selectedEvent?.id : selected?.id) ??
          null
        }
        entityName={
          (callToBookOpen === "event" ? selectedEvent?.name : selected?.name) ??
          null
        }
        initialName={customerName}
        initialPhone={customerPhone}
        initialEmail={customerEmail}
      />
    </View>
  );
};

export default CreatePurchaseScreen;

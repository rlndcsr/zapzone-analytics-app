import { router, useFocusEffect } from "expo-router";
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CalendarDays,
  Check,
  CheckCircle,
  ChevronDown,
  ChevronRight,
  Clock,
  CreditCard,
  DollarSign,
  Eye,
  FileSignature,
  Info,
  LayoutGrid,
  LayoutList,
  MapPin,
  Package,
  PartyPopper,
  Scan,
  ShoppingCart,
  Sparkles,
  Ticket,
  TrendingUp,
  UserPlus,
  Users,
  X,
  Zap,
} from "lucide-react-native";
import { useColorScheme } from "nativewind";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Animated,
  AppState,
  Dimensions,
  Easing,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Reanimated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { TAB_SETTLE_MS } from "../../components/navigation/navMotion";
import { BottomSheet } from "../../components/ui/BottomSheet";
import { DashboardHeader } from "../../components/ui/DashboardHeader";
import {
  DateRangeSheet,
  formatShortDate,
} from "../../components/ui/DateRangeSheet";
import {
  FilterPill,
  PillDivider,
  PillSegment,
} from "../../components/ui/FilterPill";
import { CategoryActivityPanel } from "../../components/ui/CategoryActivityPanel";
import { LocationConcernsPanel } from "../../components/ui/LocationConcernsPanel";
import { LocationWorkspaceSelector } from "../../components/ui/LocationWorkspaceSelector";
import { MetricCardsSkeleton } from "../../components/ui/skeleton/MetricCardsSkeleton";
import { StatusBadge } from "../../components/ui/StatusBadge";
import {
  type BreakdownSectionDef,
  cardSubtitle,
  type DashboardConfig,
  metricUncounted,
  formatMetricValue,
  getCardInfo,
  getCardSections,
  getCardSubtitleFn,
  getDashboardConfig,
  METRIC_CARDS,
  type MetricCardDef,
  resolveMetricValue,
  sectionShowsTotal,
  sectionTotal,
  UNCOUNTED_SUBTITLE,
} from "../../lib/dashboard/dashboardConfig";
import {
  METRIC_CARD_PADDING,
  METRIC_CARD_SHADOW,
  METRIC_CARD_SURFACE,
} from "../../lib/dashboard/metricCardStyle";
import {
  setTimeframeSelection,
  useTimeframeSelection,
} from "../../lib/dashboard/timeframeStore";
import { useDashboardMetrics } from "../../lib/hooks/useDashboardMetrics";
import { useNotifications } from "../../lib/hooks/useNotifications";
import { useActiveLocation } from "../../lib/location/activeLocationStore";
import { getCurrentUser } from "../../lib/session";
import type {
  BreakdownItem,
  DashboardData,
  RecentEventPurchase,
} from "../../services/metricsService";

/** How often Recent Purchases re-asks the backend while it is on screen. */
const LIVE_REFRESH_MS = 30_000;

type DateFilterType =
  "today" | "last_24h" | "last_7d" | "last_30d" | "all_time" | "custom";

const ICON_MAP: { [key: string]: any } = {
  "group.png": Users,
  "ticket.png": Ticket,
  "shopping-cart.png": ShoppingCart,
  "membership.png": CreditCard,
  "add-user.png": UserPlus,
  "checked.png": CheckCircle,
  "party.png": PartyPopper,
  "box.png": Package,
  "calendar.png": Calendar,
  "info.png": Info,
  "zapzone.png": Zap,
  "pin.png": MapPin,
  "arrow-down.png": ChevronDown,
  "scanner.png": Scan,
  "calendar-days.png": CalendarDays,
  "dollar-sign.png": DollarSign,
  "sparkles.png": Sparkles,
  "alert-triangle.png": AlertTriangle,
  "trending-up.png": TrendingUp,
  "file-signature.png": FileSignature,
};

const getIcon = (iconName: string) => ICON_MAP[iconName] || null;

const MetricIconBadge = ({
  metric,
  layoutKey,
  index,
}: {
  metric: MetricCardDef;
  layoutKey: number;
  index: number;
}) => {
  const IconComponent = getIcon(metric.icon);
  const scale = useSharedValue(0.6);
  const rotate = useSharedValue(-8);

  useEffect(() => {
    const delay = Math.min(index * 45, 270);
    const spring = { damping: 10, stiffness: 170 };
    scale.value = 0.6;
    rotate.value = -8;
    scale.value = withDelay(delay, withSpring(1, spring));
    rotate.value = withDelay(delay, withSpring(0, spring));
  }, [layoutKey]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }, { rotate: `${rotate.value}deg` }],
  }));

  return (
    <Reanimated.View
      className="w-10 h-10 rounded-xl items-center justify-center"
      style={[{ backgroundColor: metric.gradient[0] + "20" }, animatedStyle]}
    >
      {IconComponent && (
        <IconComponent size={20} color={metric.color} strokeWidth={1.5} />
      )}
    </Reanimated.View>
  );
};

const LayoutToggleIcon = ({ gridColumns }: { gridColumns: 1 | 2 }) => {
  const spin = useSharedValue(0);
  const target = useRef(0);
  const firstRender = useRef(true);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    target.current += 180;
    spin.value = withSpring(target.current, {
      damping: 14,
      stiffness: 260,
      mass: 0.5,
    });
  }, [gridColumns]);

  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value}deg` }],
  }));

  return (
    <Reanimated.View style={style}>
      {gridColumns === 2 ? (
        <LayoutList size={20} color="#FFFFFF" />
      ) : (
        <LayoutGrid size={20} color="#FFFFFF" />
      )}
    </Reanimated.View>
  );
};

const MetricCard = ({
  metric,
  data,
  config,
  interactive,
  subtitleFn,
  timeframeLabel,
  onPress,
  onInfo,
  layoutKey,
  index,
}: {
  metric: MetricCardDef;
  data: DashboardData | null;
  config: DashboardConfig;
  interactive: boolean;
  subtitleFn?: (metrics: DashboardData["metrics"]) => string;
  timeframeLabel: string;
  onPress: (key: string) => void;
  onInfo: (key: string) => void;
  layoutKey: number;
  index: number;
}) => {
  // The server could not count it: say so, rather than show a 0 that reads as none.
  const uncounted = metricUncounted(data, metric);
  const raw = uncounted ? null : resolveMetricValue(data?.metrics, metric);
  const value = raw != null ? formatMetricValue(raw, metric.format) : "—";
  const subtitle = uncounted
    ? UNCOUNTED_SUBTITLE
    : raw != null
      ? cardSubtitle(
          config,
          subtitleFn ? subtitleFn(data!.metrics) : "",
          timeframeLabel,
        )
      : null;

  return (
    <Pressable
      onPress={interactive ? () => onPress(metric.key) : undefined}
      disabled={!interactive}
      className={`${METRIC_CARD_SURFACE} ${METRIC_CARD_PADDING}`}
      style={METRIC_CARD_SHADOW}
    >
      <View className="flex-row items-center justify-between mb-3">
        <MetricIconBadge metric={metric} layoutKey={layoutKey} index={index} />
        <Pressable
          onPress={() => onInfo(metric.key)}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={`About ${metric.title}`}
        >
          <Info size={14} color="#9CA3AF" strokeWidth={2} />
        </Pressable>
      </View>

      <Text
        numberOfLines={2}
        ellipsizeMode="tail"
        className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-2"
      >
        {metric.title}
      </Text>

      <Text className="text-3xl font-bold text-gray-900 dark:text-white tracking-tight">
        {value}
      </Text>
      {subtitle && (
        <Text className="text-xs text-gray-400 dark:text-gray-500 mt-1.5">
          {subtitle}
        </Text>
      )}
    </Pressable>
  );
};

const BreakdownSectionLabel = ({ label }: { label: string }) => (
  <Text className="text-[10px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500 mb-1 px-2">
    {label}
  </Text>
);

const BreakdownRow = ({
  item,
  nested = false,
  formatValue = String,
}: {
  item: BreakdownItem;
  nested?: boolean;
  formatValue?: (value: number) => string;
}) => (
  <View
    className={`flex-row items-center justify-between px-2 ${
      nested ? "py-1.5" : "py-2.5"
    }`}
  >
    <Text
      numberOfLines={1}
      className={
        nested
          ? "flex-1 mr-3 text-xs text-gray-500 dark:text-gray-400"
          : "flex-1 mr-3 text-sm text-gray-700 dark:text-gray-200"
      }
    >
      {item.label}
    </Text>
    <Text
      className={
        nested
          ? "text-xs text-gray-600 dark:text-gray-300"
          : "text-sm font-semibold text-gray-900 dark:text-white"
      }
    >
      {formatValue(item.count)}{" "}
      <Text
        className={`font-normal text-gray-400 dark:text-gray-500 ${
          nested ? "text-xs" : "text-sm"
        }`}
      >
        ({item.percentage}%)
      </Text>
    </Text>
  </View>
);

const BreakdownSection = ({
  label,
  items,
}: {
  label?: string;
  items: BreakdownItem[];
}) => (
  <View>
    {label ? <BreakdownSectionLabel label={label} /> : null}
    {items.map((item, index) => (
      <View key={`${item.label}-${index}`}>
        <BreakdownRow item={item} />
        {!!item.items?.length && (
          <View className="ml-4 pl-3 mb-1 border-l border-gray-100 dark:border-neutral-800">
            {item.items.map((sub, subIndex) => (
              <BreakdownRow
                key={`${sub.label}-${subIndex}`}
                item={sub}
                nested
              />
            ))}
          </View>
        )}
      </View>
    ))}
  </View>
);

const formatSectionValue = (value: number, section: BreakdownSectionDef) =>
  section.format === "currency" || section.format === "signedCurrency"
    ? formatMetricValue(value, section.format)
    : value.toLocaleString("en-US");

/**
 * One block of a manager / attendant breakdown (web parity: a section of
 * MetricCardGrid's popover) — its rows, and a total of those rows when they
 * are a real partition of more than one.
 */
const RoleBreakdownSection = ({
  section,
  isLast,
}: {
  section: BreakdownSectionDef;
  isLast: boolean;
}) => {
  const format = (value: number) => formatSectionValue(value, section);
  return (
    <View
      className={
        isLast
          ? ""
          : "pb-3 mb-3 border-b border-gray-100 dark:border-neutral-800"
      }
    >
      <BreakdownSectionLabel label={section.title} />
      {section.items.map((item, index) => (
        <View key={`${item.label}-${index}`}>
          <BreakdownRow item={item} formatValue={format} />
          {!!item.items?.length && (
            <View className="ml-4 pl-3 mb-1 border-l border-gray-100 dark:border-neutral-800">
              {item.items.map((sub, subIndex) => (
                <BreakdownRow
                  key={`${sub.label}-${subIndex}`}
                  item={sub}
                  nested
                  formatValue={format}
                />
              ))}
            </View>
          )}
        </View>
      ))}
      {sectionShowsTotal(section) && (
        <View className="flex-row items-center justify-between px-2 pt-2.5 mt-1 border-t border-gray-100 dark:border-neutral-800">
          <Text className="text-sm font-semibold text-gray-700 dark:text-gray-300">
            {section.totalLabel ?? "Total"}
          </Text>
          <Text className="text-sm font-bold text-gray-900 dark:text-white">
            {format(sectionTotal(section))}
          </Text>
        </View>
      )}
    </View>
  );
};

const formatMoney = (value: number | string | null | undefined) => {
  const n = Number(value ?? 0);
  return `$${(Number.isNaN(n) ? 0 : n).toFixed(2)}`;
};

const formatPurchaseDate = (value: string | null) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

const formatTime = (value: string | null) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
};

// Equal-width cell so figures line up in the same column down the whole list.
const PurchaseStat = ({
  label,
  value,
  valueClass = "text-gray-900 dark:text-white",
}: {
  label: string;
  value: string;
  valueClass?: string;
}) => (
  <View className="flex-1">
    <Text className="text-[10px] uppercase tracking-wider text-gray-400 dark:text-gray-500 mb-0.5">
      {label}
    </Text>
    <Text className={`text-sm font-bold ${valueClass}`} numberOfLines={1}>
      {value}
    </Text>
  </View>
);

const EventPurchaseRow = ({
  row,
  accent,
  isLast,
}: {
  row: RecentEventPurchase;
  accent: string;
  isLast: boolean;
}) => {
  const paidInFull =
    Number(row.amount_paid ?? 0) >= Number(row.total_amount ?? 0);
  const stamp = row.purchase_date ?? row.created_at;

  return (
    <View
      className={`px-4 py-3.5 ${
        isLast ? "" : "border-b border-gray-100 dark:border-neutral-800"
      }`}
    >
      {/* Who + what + status */}
      <View className="flex-row items-center">
        <View className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-900/30 items-center justify-center mr-3">
          <Ticket size={17} color={accent} strokeWidth={1.75} />
        </View>
        <View className="flex-1 mr-2">
          <Text
            className="text-sm font-semibold text-gray-900 dark:text-white"
            numberOfLines={1}
          >
            {row.customer_name?.trim() || "Guest"}
          </Text>
          <Text
            className="text-xs text-gray-500 dark:text-gray-400 mt-0.5"
            numberOfLines={1}
          >
            {row.event_name?.trim() || "—"}
          </Text>
        </View>
        <StatusBadge status={row.status} palette="event" />
      </View>

      <View className="flex-row items-center mt-3 pt-3 border-t border-gray-50 dark:border-neutral-800/60">
        <PurchaseStat label="Qty" value={String(row.quantity ?? 0)} />
        <PurchaseStat label="Amount" value={formatMoney(row.total_amount)} />
        <PurchaseStat
          label="Paid"
          value={formatMoney(row.amount_paid)}
          valueClass={
            paidInFull
              ? "text-green-600 dark:text-green-400"
              : "text-amber-600 dark:text-amber-400"
          }
        />
      </View>

      <View className="flex-row items-center justify-between mt-2.5">
        <View className="flex-row items-center gap-1.5 flex-1 mr-2">
          <Clock size={11} color="#9CA3AF" />
          <Text
            className="text-[11px] text-gray-400 dark:text-gray-500"
            numberOfLines={1}
          >
            {formatPurchaseDate(stamp)} · {formatTime(stamp)}
          </Text>
        </View>
        <Text className="text-[11px] text-gray-400 dark:text-gray-500">
          #{row.id ?? "—"}
        </Text>
      </View>
    </View>
  );
};

const RecentEventPurchases = ({ rows }: { rows: RecentEventPurchase[] }) => {
  const { colorScheme } = useColorScheme();
  const accent = colorScheme === "dark" ? "#60A5FA" : "#0644C7";

  return (
    <View className="mt-6">
      <View className="flex-row items-center justify-between mb-3 px-1">
        <View className="flex-row items-center gap-2.5 flex-1 mr-3">
          <View className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-900/30 items-center justify-center">
            <Ticket size={18} color={accent} strokeWidth={1.75} />
          </View>
          <Text
            className="text-base font-bold text-gray-900 dark:text-white"
            numberOfLines={1}
          >
            Recent Purchases
          </Text>
          <View className="bg-blue-50 dark:bg-blue-900/30 px-2 py-0.5 rounded-full">
            <Text className="text-[10px] font-semibold text-blue-600 dark:text-blue-400">
              {rows.length}
            </Text>
          </View>
        </View>
        <Pressable
          onPress={() => router.push("/events/purchases" as never)}
          className="flex-row items-center gap-1 active:opacity-80"
          accessibilityRole="button"
          accessibilityLabel="View all event purchases"
        >
          <Text className="text-xs font-semibold text-blue-600 dark:text-blue-400">
            View All
          </Text>
          <ChevronRight size={14} color={accent} />
        </Pressable>
      </View>

      <View className="bg-white dark:bg-neutral-900 rounded-2xl border border-gray-100 dark:border-neutral-800 overflow-hidden">
        {rows.map((row, index) => (
          <EventPurchaseRow
            key={row.id}
            row={row}
            accent={accent}
            isLast={index === rows.length - 1}
          />
        ))}
      </View>
    </View>
  );
};

const Home = () => {
  const insets = useSafeAreaInsets();
  const { colorScheme } = useColorScheme();
  const isDark = colorScheme === "dark";

  const dashboardConfig = useMemo(
    () => getDashboardConfig(getCurrentUser()?.role),
    [],
  );
  const visibleCards = useMemo<MetricCardDef[]>(
    () => dashboardConfig.cards.map((key) => METRIC_CARDS[key]),
    [dashboardConfig],
  );
  // Show/Hide Cards — keys the user has toggled off (cards still fetch data).
  const [hiddenCards, setHiddenCards] = useState<string[]>([]);
  const [showCardsMenu, setShowCardsMenu] = useState(false);
  // Card layout: 2-column grid (default) or single-column ("Column Cards").
  const [gridColumns, setGridColumns] = useState<1 | 2>(2);
  const displayCards = useMemo(
    () => visibleCards.filter((card) => !hiddenCards.includes(card.key)),
    [visibleCards, hiddenCards],
  );
  const toggleCard = useCallback((key: string) => {
    setHiddenCards((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }, []);

  const [selectedMetric, setSelectedMetric] = useState<string | null>(null);
  // Metric whose info sheet is open (tapping a card's ⓘ icon).
  const [infoMetric, setInfoMetric] = useState<string | null>(null);
  const {
    timeframe: dateFilter,
    dateFrom: customStartDate,
    dateTo: customEndDate,
  } = useTimeframeSelection();
  const [showDateDropdown, setShowDateDropdown] = useState(false);
  const [showCustomRange, setShowCustomRange] = useState(false);
  const { id: selectedLocation, name: selectedLocationName } =
    useActiveLocation();

  const slideAnim = useRef(
    new Animated.Value(Dimensions.get("window").height),
  ).current;
  const backdrop = useRef(new Animated.Value(0)).current;

  const openModal = (key: string) => {
    setSelectedMetric(key);
    slideAnim.setValue(Dimensions.get("window").height);
    backdrop.setValue(0);
    Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 260,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(backdrop, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start();
  };

  const closeModal = () => {
    Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: Dimensions.get("window").height,
        duration: 220,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(backdrop, {
        toValue: 0,
        duration: 200,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) setSelectedMetric(null);
    });
  };

  const [refreshing, setRefreshing] = useState(false);

  const { data, loading, error, refetch, refreshSilently } =
    useDashboardMetrics({
      timeframe: dateFilter,
      locationId: selectedLocation,
      dateFrom: customStartDate,
      dateTo: customEndDate,
      includeNewBookings: true,
    });
  const {
    totalCount: unreadNotificationsCount,
    refresh: refreshNotifications,
  } = useNotifications("unread");

  // Bumped on pull-to-refresh (and on coming back to the screen) so the panels
  // that load on their own reload with the page.
  const [panelsRefresh, setPanelsRefresh] = useState(0);
  const concernsLocationId = dashboardConfig.showConcerns
    ? (getCurrentUser()?.location_id ?? null)
    : null;

  // Activity by Category: the picked location for a company admin (none = all
  // of them), everyone else their own — the web's scope and wording, with
  // "above" for the location picker the web keeps in its sidebar.
  const isCompanyAdmin = dashboardConfig.role === "company_admin";
  const activityLocationId = isCompanyAdmin
    ? selectedLocation === "all"
      ? null
      : selectedLocation
    : (getCurrentUser()?.location_id ?? null);
  const activityScopeLabel = isCompanyAdmin
    ? selectedLocation === "all"
      ? "All locations combined — pick one above to see a single store"
      : `${selectedLocationName || "Selected location"} only`
    : dashboardConfig.role === "location_manager" && data?.locationDetails?.name
      ? `${data.locationDetails.name} only`
      : "Your location only";

  // Live Recent Purchases: while this screen is on show and the app is in the
  // foreground, re-ask the backend every LIVE_REFRESH_MS, and on coming back to
  // the screen or the app. A purchase clears the backend's dashboard cache, so
  // each ask returns the newest rows; an idle one is a cache hit.
  //
  // Focus lives in refs, not state: as state, every tab switch re-rendered this
  // whole dashboard at the moment of the tap, which is what held the switch up.
  const focusedRef = useRef(false);
  // The mount's own load counts as the first refresh.
  const lastLiveRefreshRef = useRef(Date.now());
  // Read through a ref so a new timeframe (a new refreshSilently) does not
  // count as coming back to the screen.
  const refreshSilentlyRef = useRef(refreshSilently);
  refreshSilentlyRef.current = refreshSilently;
  const liveRefresh = useCallback(() => {
    lastLiveRefreshRef.current = Date.now();
    refreshSilentlyRef.current();
    setPanelsRefresh((n) => n + 1);
  }, []);
  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      // Coming back to the tab: catch up only when the screen is older than one
      // live tick (a quick hop to another tab and back reloads nothing), and
      // only once the tab has settled, so tapping through it stays instant.
      const catchUp = setTimeout(() => {
        if (Date.now() - lastLiveRefreshRef.current >= LIVE_REFRESH_MS) {
          liveRefresh();
        }
      }, TAB_SETTLE_MS);
      const tick = setInterval(() => {
        if (AppState.currentState === "active") {
          lastLiveRefreshRef.current = Date.now();
          refreshSilentlyRef.current();
        }
      }, LIVE_REFRESH_MS);
      return () => {
        focusedRef.current = false;
        clearTimeout(catchUp);
        clearInterval(tick);
      };
    }, [liveRefresh]),
  );
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active" && focusedRef.current) liveRefresh();
    });
    return () => sub.remove();
  }, [liveRefresh]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    setPanelsRefresh((n) => n + 1);
    try {
      await Promise.all([refetch(), refreshNotifications()]);
    } finally {
      setRefreshing(false);
    }
  }, [refetch, refreshNotifications]);

  const handleSelectDate = (value: DateFilterType) => {
    setShowDateDropdown(false);
    if (value === "custom") {
      setTimeout(() => setShowCustomRange(true), 260);
      return;
    }
    setTimeframeSelection({ timeframe: value });
  };

  const handleApplyCustomRange = (start: string, end: string) => {
    setTimeframeSelection({
      timeframe: "custom",
      dateFrom: start,
      dateTo: end,
    });
    setShowCustomRange(false);
  };

  const dateFilterOptions = [
    { label: "All Time", value: "all_time" as DateFilterType, icon: BarChart3 },
    { label: "Today", value: "today" as DateFilterType, icon: Calendar },
    {
      label: "Last 24 Hours",
      value: "last_24h" as DateFilterType,
      icon: Clock,
    },
    {
      label: "Last 7 Days",
      value: "last_7d" as DateFilterType,
      icon: TrendingUp,
    },
    {
      label: "Last 30 Days",
      value: "last_30d" as DateFilterType,
      icon: Calendar,
    },
    {
      label: "Custom Range",
      value: "custom" as DateFilterType,
      icon: Calendar,
    },
  ];

  const currentDateLabel =
    dateFilterOptions.find((opt) => opt.value === dateFilter)?.label || "Today";

  const dateButtonLabel =
    dateFilter === "custom" && customStartDate && customEndDate
      ? `${formatShortDate(customStartDate)} – ${formatShortDate(customEndDate)}`
      : currentDateLabel;

  // The picker's own name for the window, as on the web — never the server's
  // description, which could name a different window from the one chosen.
  const timeframeLabel = currentDateLabel;

  const currentMetric: MetricCardDef | undefined = selectedMetric
    ? METRIC_CARDS[selectedMetric as keyof typeof METRIC_CARDS]
    : undefined;
  // A card opens only when it has something to show: for a role with sections,
  // at least one non-empty section (the web's `canExpand`).
  const isCardInteractive = (metric: MetricCardDef): boolean => {
    const sections = getCardSections(dashboardConfig, metric, data);
    if (sections) return sections.length > 0;
    return dashboardConfig.showBreakdowns && !!metric.breakdownKey;
  };

  // Manager / attendant: the card's own sections (null for the company sheet).
  const currentSections = currentMetric
    ? getCardSections(dashboardConfig, currentMetric, data)
    : null;
  // A breakdown whose sections all empty out (a refresh, a new timeframe) closes
  // rather than lingering as a blank sheet.
  const currentSectionsEmpty =
    currentSections !== null && currentSections.length === 0;
  useEffect(() => {
    if (currentSectionsEmpty) closeModal();
    // closeModal is recreated each render; the flag is the only trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSectionsEmpty]);
  // An uncountable card has no split to show either.
  const currentUncounted = currentMetric
    ? metricUncounted(data, currentMetric)
    : false;
  const currentBreakdown =
    !currentUncounted &&
    currentMetric?.breakdownKey &&
    dashboardConfig.showBreakdowns
      ? (data?.breakdowns?.[currentMetric.breakdownKey] ?? [])
      : [];
  // Extra sections above the main breakdown; empty ones are dropped.
  const currentSecondaryBreakdowns = useMemo(() => {
    if (
      currentUncounted ||
      !currentMetric?.secondaryBreakdowns ||
      !dashboardConfig.showBreakdowns
    ) {
      return [];
    }
    return currentMetric.secondaryBreakdowns
      .map((section) => ({
        label: section.label,
        items: data?.breakdowns?.[section.key] ?? [],
      }))
      .filter((section) => section.items.length > 0);
  }, [currentMetric, currentUncounted, dashboardConfig.showBreakdowns, data]);
  const isBreakdownEmpty = currentBreakdown.length === 0;
  const currentTotal = currentMetric
    ? resolveMetricValue(data?.metrics, currentMetric)
    : null;
  const breakdownMaxHeight = Dimensions.get("window").height * 0.5;

  return (
    <View className="flex-1 bg-white dark:bg-black">
      {!isDark && (
        <Svg
          width="100%"
          height="100%"
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          <Defs>
            <LinearGradient id="homeBg" x1="0" y1="0" x2="0.35" y2="1">
              <Stop offset="0" stopColor="#E8EDF4" />
              <Stop offset="0.28" stopColor="#F5F7FB" />
              <Stop offset="0.6" stopColor="#FFFFFF" />
              <Stop offset="1" stopColor="#FFFFFF" />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width="100%" height="100%" fill="url(#homeBg)" />
        </Svg>
      )}

      <DashboardHeader
        unreadCount={unreadNotificationsCount}
        transparent
        variant="brand"
      />

      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: insets.bottom + 96,
          paddingTop: 0,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#0644C7"
            colors={["#0644C7"]}
            progressBackgroundColor="#FFFFFF"
          />
        }
      >
        <View className="px-5 pt-0">
          <View className="mt-1 mb-5">
            <Text className="text-[35px] leading-[48px] font-medium text-gray-900 dark:text-white tracking-tight">
              Company
            </Text>
            <Text
              className="text-[38px] leading-[37px] font-bold tracking-tight"
              style={{ color: "#2563EB" }}
            >
              Dashboard
            </Text>
            <Text className="text-sm text-gray-500 dark:text-gray-400 mt-3">
              {dashboardConfig.subtitle}
            </Text>
          </View>

          <View className="mb-3">
            <LocationWorkspaceSelector />
          </View>

          <View className="flex-row items-start gap-2">
            <View className="flex-1">
              <FilterPill>
                <PillSegment
                  label={dateButtonLabel}
                  active={showDateDropdown}
                  onPress={() => setShowDateDropdown(true)}
                  renderIcon={(c) => <Calendar size={15} color={c} />}
                />
                <PillDivider />
                <PillSegment
                  label="Cards"
                  active={showCardsMenu}
                  onPress={() => setShowCardsMenu(true)}
                  renderIcon={(c) => <Eye size={15} color={c} />}
                />
              </FilterPill>
            </View>

            <Pressable
              onPress={() => setGridColumns((c) => (c === 2 ? 1 : 2))}
              className="h-[46px] w-[52px] rounded-2xl items-center justify-center active:opacity-90"
              style={{ backgroundColor: "#2563EB" }}
              accessibilityRole="button"
              accessibilityLabel="Toggle card layout"
            >
              <LayoutToggleIcon gridColumns={gridColumns} />
            </Pressable>
          </View>

          {/* Loading State */}
          {loading && (
            <MetricCardsSkeleton
              count={visibleCards.length}
              columns={gridColumns}
            />
          )}

          {/* Error State */}
          {!loading && error && (
            <View className="bg-red-50 border border-red-100 rounded-2xl p-5 mb-5">
              <Text className="text-red-600 font-semibold">
                Something went wrong
              </Text>
              <Text className="text-red-500 text-sm mt-1">{error}</Text>
            </View>
          )}

          {/* Metrics Grid */}
          {!loading && !error && displayCards.length > 0 && (
            <View className="flex-row flex-wrap -mx-1.5">
              {displayCards.map((metric, index) => (
                <View
                  key={metric.key}
                  className={gridColumns === 2 ? "w-1/2" : "w-full"}
                >
                  <MetricCard
                    metric={metric}
                    data={data}
                    config={dashboardConfig}
                    interactive={isCardInteractive(metric)}
                    subtitleFn={getCardSubtitleFn(dashboardConfig, metric)}
                    timeframeLabel={timeframeLabel}
                    onPress={openModal}
                    onInfo={setInfoMetric}
                    layoutKey={gridColumns}
                    index={index}
                  />
                </View>
              ))}
            </View>
          )}

          {/* All cards hidden */}
          {!loading && !error && displayCards.length === 0 && (
            <Pressable
              onPress={() => setShowCardsMenu(true)}
              className="bg-white dark:bg-neutral-900 rounded-2xl p-8 items-center border border-gray-100 dark:border-neutral-800"
            >
              <View className="w-14 h-14 rounded-full bg-gray-100 dark:bg-neutral-800 items-center justify-center mb-3">
                <Eye size={24} color="#9CA3AF" />
              </View>
              <Text className="text-gray-700 dark:text-gray-200 font-semibold">
                All cards hidden
              </Text>
              <Text className="text-gray-400 dark:text-gray-500 text-sm text-center mt-1">
                Tap to choose which metric cards to show.
              </Text>
            </Pressable>
          )}

          {/* Activity by Category — straight under the cards, as on every web
              dashboard. Loads on its own, by the day the activity happens. */}
          <CategoryActivityPanel
            locationId={activityLocationId}
            scopeLabel={activityScopeLabel}
            refreshSignal={panelsRefresh}
          />

          {/* Recent Event Purchases — kept live by the refresh above. */}
          {!loading &&
            !error &&
            (data?.recentEventPurchases?.length ?? 0) > 0 && (
              <RecentEventPurchases rows={data!.recentEventPurchases!} />
            )}

          {/* Customer Concerns for the manager's own location, at the foot —
              it loads on its own, so a slow metrics call never holds it up. */}
          {concernsLocationId != null && (
            <LocationConcernsPanel
              locationId={concernsLocationId}
              locationName={data?.locationDetails?.name}
              refreshSignal={panelsRefresh}
            />
          )}
        </View>
      </ScrollView>

      {/* Breakdown Modal */}
      <Modal
        visible={selectedMetric !== null}
        transparent={true}
        statusBarTranslucent
        navigationBarTranslucent
        animationType="none"
        onRequestClose={closeModal}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: "#000",
              opacity: backdrop.interpolate({
                inputRange: [0, 1],
                outputRange: [0, 0.35],
              }),
            },
          ]}
        />

        <View className="flex-1 justify-end">
          <Pressable className="flex-1" onPress={closeModal} />

          <Animated.View
            className="bg-white dark:bg-neutral-900 rounded-t-3xl px-6 pt-6 w-full"
            style={{
              transform: [{ translateY: slideAnim }],
              paddingBottom: insets.bottom + 32,
            }}
          >
            {currentMetric && (
              <>
                {/* Modal Header */}
                <View className="flex-row items-center justify-between mb-4">
                  <View className="flex-row items-center gap-3">
                    <View
                      className="w-12 h-12 rounded-2xl items-center justify-center"
                      style={{
                        backgroundColor: currentMetric.gradient[0] + "20",
                      }}
                    >
                      {getIcon(currentMetric.icon) && (
                        <View style={{ width: 24, height: 24 }}>
                          {React.createElement(getIcon(currentMetric.icon), {
                            size: 24,
                            color: currentMetric.color,
                            strokeWidth: 1.5,
                          })}
                        </View>
                      )}
                    </View>
                    <View>
                      <Text className="text-sm text-gray-500 dark:text-gray-400">
                        Breakdown
                      </Text>
                      <Text className="text-lg font-bold text-gray-900 dark:text-white">
                        {currentMetric.title}
                      </Text>
                    </View>
                  </View>
                  <Pressable
                    onPress={closeModal}
                    className="w-8 h-8 rounded-full bg-gray-100 dark:bg-neutral-800 items-center justify-center"
                  >
                    <X size={18} color="#6b7280" />
                  </Pressable>
                </View>

                {/* What the metric counts — the web shows this at the top of
                    the breakdown popover, above the rows. */}
                <View className="pb-4 mb-3 border-b border-gray-100 dark:border-neutral-800">
                  <Text className="text-xs leading-5 text-gray-500 dark:text-gray-400 px-2">
                    {getCardInfo(dashboardConfig, currentMetric)}
                  </Text>
                </View>

                {currentSections ? (
                  <ScrollView
                    style={{ maxHeight: breakdownMaxHeight }}
                    showsVerticalScrollIndicator={false}
                  >
                    {currentSections.map((section, index) => (
                      <RoleBreakdownSection
                        key={section.title}
                        section={section}
                        isLast={index === currentSections.length - 1}
                      />
                    ))}
                  </ScrollView>
                ) : (
                  <>
                    <ScrollView
                      style={{ maxHeight: breakdownMaxHeight }}
                      showsVerticalScrollIndicator={false}
                    >
                      {currentSecondaryBreakdowns.map((section) => (
                        <View
                          key={section.label}
                          className="pb-3 mb-3 border-b border-gray-100 dark:border-neutral-800"
                        >
                          <BreakdownSection
                            label={section.label}
                            items={section.items}
                          />
                        </View>
                      ))}

                      {isBreakdownEmpty ? (
                        <View className="justify-center items-center py-12">
                          <BarChart3 size={32} color="#9ca3af" />
                          <Text className="text-gray-400 dark:text-gray-500 text-base font-medium mt-3">
                            No breakdown available
                          </Text>
                        </View>
                      ) : (
                        <BreakdownSection
                          label={currentMetric.breakdownSectionLabel}
                          items={currentBreakdown}
                        />
                      )}
                    </ScrollView>

                    {!isBreakdownEmpty && (
                      <View className="flex-row items-center justify-between mt-3 pt-4 border-t border-gray-100 dark:border-neutral-800">
                        <Text className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                          Total
                        </Text>
                        <Text className="text-xl font-bold text-gray-900 dark:text-white">
                          {formatMetricValue(
                            currentTotal ?? 0,
                            currentMetric.format,
                          )}
                        </Text>
                      </View>
                    )}
                  </>
                )}
              </>
            )}
          </Animated.View>
        </View>
      </Modal>

      {/* Metric info sheet — opened by a card's ⓘ icon. */}
      <BottomSheet
        visible={infoMetric !== null}
        onClose={() => setInfoMetric(null)}
        title={
          infoMetric
            ? (METRIC_CARDS[infoMetric as keyof typeof METRIC_CARDS]?.title ??
              "About this metric")
            : "About this metric"
        }
      >
        <View className="px-5 pb-8">
          <Text className="text-sm leading-6 text-gray-600 dark:text-gray-300">
            {infoMetric && METRIC_CARDS[infoMetric as keyof typeof METRIC_CARDS]
              ? getCardInfo(
                  dashboardConfig,
                  METRIC_CARDS[infoMetric as keyof typeof METRIC_CARDS],
                )
              : ""}
          </Text>
        </View>
      </BottomSheet>

      {/* Timeframe Picker */}
      <BottomSheet
        visible={showDateDropdown}
        onClose={() => setShowDateDropdown(false)}
        title="Select Timeframe"
      >
        <ScrollView className="px-4 pb-6" showsVerticalScrollIndicator={false}>
          {dateFilterOptions.map((option) => {
            const isSelected = dateFilter === option.value;
            const IconComponent = option.icon;
            return (
              <Pressable
                key={option.value}
                onPress={() => handleSelectDate(option.value)}
                className={`flex-row items-center justify-between px-4 py-3.5 rounded-xl mb-1 ${
                  isSelected ? "bg-blue-50 dark:bg-blue-900/20" : ""
                }`}
              >
                <View className="flex-row items-center gap-3">
                  <IconComponent
                    size={18}
                    color={isSelected ? "#0644C7" : "#6b7280"}
                  />
                  <Text
                    className={`text-base font-medium ${
                      isSelected
                        ? "text-blue-600 dark:text-blue-400"
                        : "text-gray-700 dark:text-gray-200"
                    }`}
                  >
                    {option.label}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      </BottomSheet>

      {/* Custom Range calendar */}
      <DateRangeSheet
        visible={showCustomRange}
        initialStart={customStartDate}
        initialEnd={customEndDate}
        onClose={() => setShowCustomRange(false)}
        onApply={handleApplyCustomRange}
      />

      {/* Show / Hide Cards */}
      <BottomSheet
        visible={showCardsMenu}
        onClose={() => setShowCardsMenu(false)}
        title="Show / Hide Cards"
      >
        <ScrollView className="px-4 pb-6" showsVerticalScrollIndicator={false}>
          {visibleCards.map((card) => {
            const isVisible = !hiddenCards.includes(card.key);
            return (
              <Pressable
                key={card.key}
                onPress={() => toggleCard(card.key)}
                className="flex-row items-center gap-3 px-2 py-3.5"
              >
                <View
                  className={`w-6 h-6 rounded-md items-center justify-center border ${
                    isVisible
                      ? "bg-[#0644C7] border-[#0644C7]"
                      : "bg-transparent border-gray-300 dark:border-neutral-600"
                  }`}
                >
                  {isVisible && (
                    <Check size={14} color="#FFFFFF" strokeWidth={3} />
                  )}
                </View>
                <Text className="text-base font-medium text-gray-800 dark:text-gray-100 flex-1">
                  {card.title}
                </Text>
              </Pressable>
            );
          })}

          <Pressable
            onPress={() => setHiddenCards([])}
            disabled={hiddenCards.length === 0}
            className="mt-2 pt-4 border-t border-gray-100 dark:border-neutral-800"
          >
            <Text
              className={`text-sm font-semibold px-2 ${
                hiddenCards.length === 0
                  ? "text-gray-300 dark:text-neutral-600"
                  : "text-blue-600 dark:text-blue-400"
              }`}
            >
              Show All
            </Text>
          </Pressable>
        </ScrollView>
      </BottomSheet>
    </View>
  );
};

export default Home;

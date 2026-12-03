import { Feather } from "@expo/vector-icons";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  AnalyticsPanel,
  PanelEmpty,
  PeriodCaption,
} from "../../components/analytics/CustomerAnalyticsBlocks";
import { AccountingCardDetailSheet } from "../../components/analytics/AccountingCardDetailSheet";
import { BottomSheet } from "../../components/ui/BottomSheet";
import { DateRangeSheet, formatShortDate } from "../../components/ui/DateRangeSheet";
import { CheckboxRow } from "../../components/ui/FormControls";
import { ModuleHeader } from "../../components/ui/ModuleHeader";
import { SheetSelect } from "../../components/ui/SheetSelect";
import {
  FilterChip,
  ListErrorBanner,
  SummaryPanel,
  type SummaryFigure,
} from "../../components/ui/SummaryPanel";
import { AnalyticsSkeleton } from "../../components/ui/skeleton/AnalyticsSkeleton";
import {
  CATEGORY_CARDS_INFO,
  buildAccountingCards,
  type AccountingCardView,
  type CardScope,
} from "../../lib/analytics/accountingCards";
import { ALL_LOCATIONS_SCOPE } from "../../lib/analytics/accountingScope";
import { useAccountingCardPreferences } from "../../lib/hooks/useAccountingCardPreferences";
import {
  DAILY_RECEIPTS_EMPTY,
  DAILY_RECEIPTS_HINT,
  DEFAULT_RECEIPTS_GROUP_BY,
  RECEIPT_COLUMNS,
  RECEIPTS_GROUP_BY_OPTIONS,
  receiptsRowHeading,
  signedMoney,
  type DailyReceipts,
  type ReceiptAmounts,
  type ReceiptsGroupBy,
} from "../../lib/analytics/receipts";
import {
  presetDates,
  venueTodayKey,
  type DatePreset,
} from "../../lib/analytics/reportDates";
import {
  analyticsViewState,
  formatClockTime,
  formatMoney,
  formatNumber,
} from "../../lib/customers/customerAnalyticsDisplay";
import { useActiveLocation } from "../../lib/location/activeLocationStore";
import { getCurrentUser, getToken, useCurrentUserRole } from "../../lib/session";
import {
  fetchAccountingReport,
  type AccountingCategory,
  type AccountingCategoryItem,
  type AccountingReport,
} from "../../services/analyticsService";

const PRIMARY = "#0644C7";

/**
 * Report across every location the account can see. The service turns this into
 * the backend's `location_id=all`; the server decides what "every" means, so a
 * manager picking it still only ever sees their own venue.
 */
const ALL_LOCATIONS = ALL_LOCATIONS_SCOPE;

const DATE_PRESETS: { value: Exclude<DatePreset, "custom">; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "Last 7 days" },
  { value: "month", label: "This month" },
];

/** "Nov 16" or "Nov 1 – Nov 16". */
const rangeLabel = (start: string, end: string) =>
  start === end ? formatShortDate(start) : `${formatShortDate(start)} – ${formatShortDate(end)}`;

const UNCATEGORIZED = "Uncategorized";

type LabelGroup = {
  name: string;
  items: AccountingCategoryItem[];
  /** Only the figures this screen actually shows — not the web's full column set. */
  totals: { quantity: number; grossSales: number };
};

/**
 * Split a section by its item labels: Parties into Birthday / Escape Room,
 * Attractions into Activities / Wristband. Alphabetical, Uncategorized last.
 */
function groupItemsByLabel(items: AccountingCategoryItem[]): LabelGroup[] {
  const groups = new Map<string, AccountingCategoryItem[]>();
  items.forEach((item) => {
    const key = item.subCategory || UNCATEGORIZED;
    const bucket = groups.get(key);
    if (bucket) bucket.push(item);
    else groups.set(key, [item]);
  });

  return [...groups.entries()]
    .sort(([a], [b]) =>
      a === UNCATEGORIZED ? 1 : b === UNCATEGORIZED ? -1 : a.localeCompare(b),
    )
    .map(([name, groupItems]) => ({
      name,
      items: groupItems,
      totals: {
        quantity: groupItems.reduce((sum, it) => sum + it.quantity, 0),
        grossSales: groupItems.reduce((sum, it) => sum + it.grossSales, 0),
      },
    }));
}

/** One expandable category (Parties / Attractions / Events / Add-ons). */
function CategoryRow({
  category,
  first,
}: {
  category: AccountingCategory;
  first: boolean;
}) {
  const [open, setOpen] = useState(false);
  const labelGroups = useMemo(
    () => groupItemsByLabel(category.items),
    [category.items],
  );
  // A single label still gets its heading — otherwise the section reads as a
  // flat list and you cannot tell which label you are looking at. Its totals
  // row is dropped, since it would only restate the section subtotal.
  const showLabelTotals = labelGroups.length > 1;
  return (
    <View className={first ? "" : "border-t border-gray-100 dark:border-neutral-800"}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        className="flex-row items-center gap-2 py-3.5 active:opacity-70"
      >
        <Feather name={open ? "chevron-up" : "chevron-down"} size={16} color="#9CA3AF" />
        <View className="flex-1 flex-row flex-wrap items-center gap-2">
          <Text className="text-sm font-semibold text-gray-900 dark:text-white">
            {category.name}
          </Text>
          {category.informational && (
            <View className="bg-amber-50 dark:bg-amber-900/30 px-2 py-0.5 rounded-full">
              <Text className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                Informational
              </Text>
            </View>
          )}
        </View>
        <Text className="text-xs text-gray-500 dark:text-gray-400">
          {formatNumber(category.itemCount)} items
        </Text>
        <Text className="w-24 text-right text-sm font-semibold text-gray-900 dark:text-white">
          {formatMoney(category.total)}
        </Text>
      </Pressable>

      {open && (
        <View className="pb-3 pl-6">
          {category.items.length === 0 ? (
            <PanelEmpty message={`No ${category.name.toLowerCase()} for these dates.`} />
          ) : (
            labelGroups.map((group) => (
              <View key={group.name}>
                <Text className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 mt-2 mb-1">
                  {group.name}
                </Text>
                {group.items.map((it, i) => (
                  <View
                    key={`${it.name}-${i}`}
                    className="flex-row items-start justify-between gap-2 py-1.5"
                  >
                    <Text className="flex-1 text-sm text-gray-700 dark:text-gray-200">
                      {it.name}
                    </Text>
                    <Text className="text-xs text-gray-400 dark:text-gray-500">
                      ×{formatNumber(it.quantity)}
                    </Text>
                    <Text className="w-24 text-right text-sm font-medium text-gray-900 dark:text-white">
                      {formatMoney(it.grossSales)}
                    </Text>
                  </View>
                ))}
                {showLabelTotals && (
                  <View className="flex-row items-center justify-between gap-2 py-1.5 border-t border-gray-100 dark:border-neutral-800">
                    <Text className="flex-1 text-xs font-semibold text-gray-500 dark:text-gray-400">
                      {group.name} total
                    </Text>
                    <Text className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                      ×{formatNumber(group.totals.quantity)}
                    </Text>
                    <Text className="w-24 text-right text-sm font-semibold text-gray-900 dark:text-white">
                      {formatMoney(group.totals.grossSales)}
                    </Text>
                  </View>
                )}
              </View>
            ))
          )}
        </View>
      )}
    </View>
  );
}

/** A money figure as the server sent it: signed, red when negative, "—" when unavailable. */
function ReceiptValue({ value, strong }: { value: number | null; strong?: boolean }) {
  return (
    <Text
      numberOfLines={1}
      className={`text-sm ${strong ? "font-bold" : "font-medium"} ${
        value != null && value < 0 ? "text-red-600 dark:text-red-400" : "text-gray-900 dark:text-white"
      }`}
    >
      {signedMoney(value)}
    </Text>
  );
}

type ReceiptColumn = (typeof RECEIPT_COLUMNS)[number];

/** One receipts line: its label, then each channel shown and the server's own total. */
function ReceiptLine({
  label,
  type,
  amounts,
  columns,
  strong,
}: {
  label: string;
  type?: string | null;
  amounts: ReceiptAmounts;
  columns: ReceiptColumn[];
  strong?: boolean;
}) {
  return (
    <View className="py-2.5 border-t border-gray-100 dark:border-neutral-800">
      <View className="flex-row items-center gap-2 mb-1.5">
        <Text
          numberOfLines={1}
          className={`flex-1 text-sm ${strong ? "font-bold" : "font-medium"} text-gray-900 dark:text-white`}
        >
          {label}
        </Text>
        {!!type && <Text className="text-xs text-gray-500 dark:text-gray-400">{type}</Text>}
      </View>
      <View className="flex-row gap-2">
        {columns.map((column) => (
          <View key={column.key} className="flex-1">
            <Text numberOfLines={1} className="text-[11px] text-gray-500 dark:text-gray-400">
              {column.label}
            </Text>
            <ReceiptValue value={amounts[column.key]} strong={strong} />
          </View>
        ))}
        <View className="flex-1">
          <Text className="text-[11px] text-gray-500 dark:text-gray-400">Total</Text>
          <ReceiptValue value={amounts.total} strong />
        </View>
      </View>
    </View>
  );
}

/**
 * Daily Receipts (Web 47b70b1): payments and refunds by the business day they post. Every figure,
 * row, day total and grand total is the server's; the Unclassified column shows only when the server
 * says there is something in it (`has_unclassified`).
 */
function DailyReceiptsPanel({ receipts }: { receipts: DailyReceipts }) {
  const columns = RECEIPT_COLUMNS.filter(
    (column) => column.key !== "unclassified" || receipts.hasUnclassified,
  );
  const severalDays = receipts.days.length > 1;
  return (
    <AnalyticsPanel
      icon="credit-card"
      title="Daily Receipts"
      subtitle={`${DAILY_RECEIPTS_HINT} By ${receiptsRowHeading(receipts.groupBy).toLowerCase()}.`}
    >
      <View className="flex-row gap-2 mb-2">
        {columns.map((column) => (
          <View
            key={column.key}
            className="flex-1 rounded-xl border border-gray-100 bg-gray-50 p-2.5 dark:border-neutral-800 dark:bg-neutral-800/40"
          >
            <Text numberOfLines={2} className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
              {column.label}
            </Text>
            <ReceiptValue value={receipts.totals[column.key]} strong />
          </View>
        ))}
      </View>
      {receipts.days.length === 0 ? (
        <PanelEmpty message={DAILY_RECEIPTS_EMPTY} />
      ) : (
        <View>
          {receipts.days.map((day) => (
            <View key={day.date}>
              {severalDays && (
                <Text className="mt-3 mb-0.5 text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                  {formatShortDate(day.date)}
                </Text>
              )}
              {day.rows.map((row) => (
                <ReceiptLine
                  key={`${day.date}-${row.key}`}
                  label={row.label}
                  type={row.type}
                  amounts={row}
                  columns={columns}
                />
              ))}
              {severalDays && (
                <ReceiptLine label="Day total" amounts={day.totals} columns={columns} strong />
              )}
            </View>
          ))}
          <ReceiptLine label="TOTAL" amounts={receipts.totals} columns={columns} strong />
        </View>
      )}
    </AnalyticsPanel>
  );
}

/** Manage Cards (web ManageCardsMenu): show or hide each card; only changes this user's view. */
function ManageCardsSheet({
  visible,
  onClose,
  groups,
  hidden,
  onToggle,
  onShowAll,
}: {
  visible: boolean;
  onClose: () => void;
  groups: { name: string; cards: AccountingCardView[] }[];
  hidden: ReadonlySet<string>;
  onToggle: (key: string) => void;
  onShowAll: () => void;
}) {
  const shown = groups.filter((g) => g.cards.length > 0);
  const all = shown.flatMap((g) => g.cards);
  const hiddenCount = all.filter((c) => hidden.has(c.key)).length;
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Manage Cards"
      subtitle={`Showing ${all.length - hiddenCount} of ${all.length} · only changes your view`}
    >
      <ScrollView className="px-5" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
        {shown.map((group) => (
          <View key={group.name} className="mb-3">
            {shown.length > 1 && (
              <Text className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-1">
                {group.name}
              </Text>
            )}
            {group.cards.map((card) => (
              <CheckboxRow
                key={card.key}
                label={<Text className="text-sm text-gray-700 dark:text-gray-200">{card.title}</Text>}
                checked={!hidden.has(card.key)}
                onToggle={() => onToggle(card.key)}
              />
            ))}
          </View>
        ))}
        <Pressable
          onPress={onShowAll}
          disabled={hiddenCount === 0}
          accessibilityRole="button"
          className={`mt-2 h-11 items-center justify-center rounded-xl border border-gray-300 dark:border-neutral-700 ${
            hiddenCount === 0 ? "opacity-50" : "active:opacity-70"
          }`}
        >
          <Text className="text-sm font-semibold text-gray-700 dark:text-gray-200">Show all</Text>
        </Pressable>
      </ScrollView>
    </BottomSheet>
  );
}

/** What a successful load was for, so the figures are labelled truthfully. */
type Loaded = { key: string; dates: string; at: Date };

const AccountingAnalytics = () => {
  const insets = useSafeAreaInsets();

  // The report follows the global location, as on the web: a company admin's
  // workspace selection ("All Locations" -> every location), everyone else
  // their own location (the server holds them to it either way).
  const activeLocation = useActiveLocation();
  const isCompanyAdmin = useCurrentUserRole() === "company_admin";
  const ownLocationId = getCurrentUser()?.location_id ?? null;
  const locationId: number | typeof ALL_LOCATIONS = isCompanyAdmin
    ? activeLocation.id === "all"
      ? ALL_LOCATIONS
      : activeLocation.id
    : (ownLocationId ?? ALL_LOCATIONS);

  // The venue's today, as the web opens (michiganTodayKey) — receipts count by the venue's
  // business day, so the phone's own date must not decide it.
  const [preset, setPreset] = useState<DatePreset>("today");
  const [start, setStart] = useState(() => venueTodayKey());
  const [end, setEnd] = useState(() => venueTodayKey());
  const [showDateSheet, setShowDateSheet] = useState(false);
  const [viewMode, setViewMode] = useState<"booked_on" | "booked_for">(
    "booked_on",
  );
  const [categoryFilter, setCategoryFilter] = useState("");
  const [availableCategories, setAvailableCategories] = useState<string[]>([]);
  const [receiptsGroupBy, setReceiptsGroupBy] = useState<ReceiptsGroupBy>(
    DEFAULT_RECEIPTS_GROUP_BY,
  );

  const [report, setReport] = useState<AccountingReport | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // The grouping is part of what was asked for: a reply for another grouping (or dates, or
  // location) is stale, and the request guard below drops it.
  const currentKey = `${locationId}|${start}|${end}|${viewMode}|${categoryFilter}|${receiptsGroupBy}`;

  // Bumped per load, so changing the location/dates/view quickly shows the last
  // choice's report, not whichever reply happened to arrive last.
  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    const isCurrent = () => requestId === requestIdRef.current;
    const token = getToken();
    if (!token) {
      setError("Not authenticated");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const next = await fetchAccountingReport({
        token,
        locationId: locationId === ALL_LOCATIONS ? null : locationId,
        startDate: start,
        endDate: end || undefined,
        viewMode,
        categoryFilter: categoryFilter || undefined,
        receiptsGroupBy,
      });
      if (!isCurrent()) return;
      setReport(next);
      setLoaded({ key: currentKey, dates: rangeLabel(start, end), at: new Date() });

      if (!categoryFilter) {
        setAvailableCategories(
          [
            ...new Set(
              next.categories
                .flatMap((c) => c.items.map((it) => it.subCategory))
                .filter((name) => !!name && name !== UNCATEGORIZED),
            ),
          ].sort((a, b) => a.localeCompare(b)),
        );
      }
    } catch (err) {
      if (isCurrent()) {
        setError(err instanceof Error ? err.message : "Failed to load report");
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [locationId, start, end, viewMode, categoryFilter, receiptsGroupBy, currentKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const view = analyticsViewState({
    loading,
    error,
    hasData: !!report,
    loadedKey: loaded?.key ?? null,
    currentKey,
  });

  const pickPreset = (p: Exclude<DatePreset, "custom">) => {
    const d = presetDates(p);
    setPreset(p);
    setStart(d.start);
    setEnd(d.end);
  };

  // The scope the server actually ran on, which is not always the one asked
  // for — a manager picking All Locations still gets their own.
  const scope = report?.locationName
    ? `${report.locationName}${report.locationCount > 1 ? ` · ${report.locationCount} locations` : ""}`
    : undefined;

  // Requirements PDF 12-03 (web 78beb5d): Gross Sales and Customer Fees left the summary; Booking
  // Fee, Deposits and per-category cards joined it. Every card opens its drill-down, and the
  // hidden ones (Manage Cards) are kept per user on the server, shared with the web.
  const cards = useMemo(() => {
    if (!report) return { base: [], categories: [] };
    const s = report.summary;
    return buildAccountingCards(
      {
        qtySold: s.qtySold,
        discounts: s.discounts,
        tax: s.tax,
        totalBilled: s.totalBilled,
        collected: s.collectedWithFees,
        bookingFee: s.bookingFee,
        deposits: s.deposits,
        authorizePayment: s.authorizePayment,
        gatewayNet: s.gatewayNet,
      },
      report.categoryCards,
    );
  }, [report]);

  const [manageOpen, setManageOpen] = useState(false);
  const [manageLoading, setManageLoading] = useState(false);
  const showPrefsError = useCallback((message: string) => Alert.alert("Manage Cards", message), []);
  const cardPrefs = useAccountingCardPreferences(showPrefsError);
  const hiddenCards = useMemo(() => new Set(cardPrefs.hidden), [cardPrefs.hidden]);

  // The open drill-down, kept through the sheet's exit animation; `detailOpen` drives it.
  const [detailCard, setDetailCard] = useState<{ card: AccountingCardView; scope: CardScope } | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  // The scope the figures on screen were loaded for, not a newer selection still loading.
  const loadedScope = useMemo((): CardScope | null => {
    if (!loaded) return null;
    const [loc, s, e, vm, cat] = loaded.key.split("|");
    return {
      locationId: loc === ALL_LOCATIONS ? null : Number(loc),
      startDate: s,
      endDate: e,
      viewMode: vm === "booked_for" ? "booked_for" : "booked_on",
      categoryFilter: cat || undefined,
    };
  }, [loaded]);

  const openCard = useCallback(
    (card: AccountingCardView) => {
      if (!loadedScope) return;
      setDetailCard({ card, scope: loadedScope });
      setDetailOpen(true);
    },
    [loadedScope],
  );

  const toFigure = useCallback(
    (card: AccountingCardView): SummaryFigure => {
      const value = !card.isCurrency
        ? formatNumber(card.value)
        : card.isNegative
          ? `-${formatMoney(card.value)}`
          : formatMoney(card.value);
      return {
        key: card.key,
        icon: card.icon,
        title: card.title,
        value,
        hint: card.note ?? "",
        info: card.info,
        negative: card.isNegative,
        onPress: () => openCard(card),
      };
    },
    [openCard],
  );

  const visibleBase = cards.base.filter((c) => !hiddenCards.has(c.key));
  const visibleCategories = cards.categories.filter((c) => !hiddenCards.has(c.key));

  const openManageCards = useCallback(async () => {
    if (cardPrefs.loaded) {
      setManageOpen(true);
      return;
    }
    setManageLoading(true);
    const ok = await cardPrefs.reload();
    setManageLoading(false);
    if (ok) setManageOpen(true);
    else Alert.alert("Manage Cards", "Your card choices could not be loaded. Please try again.");
  }, [cardPrefs]);

  return (
    <View className="flex-1 bg-gray-50 dark:bg-black">
      <ModuleHeader
        title="Accounting & Analytics"
        action={{
          onPress: () => void load(),
          accessibilityLabel: "Refresh the report",
          label: "Refresh",
          icon: "refresh-cw",
        }}
      />

      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={PRIMARY}
            colors={[PRIMARY]}
            progressBackgroundColor="#FFFFFF"
          />
        }
      >
        <View className="px-4 mt-4 gap-4">
          <Text className="text-sm text-gray-500 dark:text-gray-400">
            Daily receipts count each payment and refund on the business day it posts. Sales cover{" "}
            {viewMode === "booked_for" ? "visits scheduled for" : "purchases made on"} the selected dates.
          </Text>

          {/* Dates, date basis and category. */}
          <View>
            {/* The web's date-range calendar: shows the range, tap to pick. */}
            <Pressable
              onPress={() => setShowDateSheet(true)}
              className="mb-3 h-11 flex-row items-center gap-2 rounded-xl border border-gray-200 bg-white px-3.5 active:opacity-70 dark:border-neutral-800 dark:bg-neutral-900"
              accessibilityRole="button"
              accessibilityLabel={`Dates, ${rangeLabel(start, end)}. Change dates`}
            >
              <Feather name="calendar" size={16} color="#9CA3AF" />
              <Text numberOfLines={1} className="flex-1 text-sm text-gray-900 dark:text-white">
                {rangeLabel(start, end)}
              </Text>
              <Feather name="chevron-down" size={16} color="#9CA3AF" />
            </Pressable>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingRight: 4, gap: 8 }}
              className="-mx-1 px-1"
            >
              {/* Quick picks; any other range comes from the calendar above. */}
              {DATE_PRESETS.map((p) => (
                <FilterChip
                  key={p.value}
                  label={p.label}
                  selected={preset === p.value}
                  onPress={() => pickPreset(p.value)}
                />
              ))}
            </ScrollView>

            {/* The web's "Created On" / "Booked For" switch. */}
            <View className="flex-row flex-wrap items-center gap-2 mt-3">
              <Text className="text-xs font-medium text-gray-500 dark:text-gray-400 mr-1">
                Date basis
              </Text>
              <FilterChip
                label="Created On"
                selected={viewMode === "booked_on"}
                onPress={() => setViewMode("booked_on")}
              />
              <FilterChip
                label="Booked For"
                selected={viewMode === "booked_for"}
                onPress={() => setViewMode("booked_for")}
              />
            </View>

            {/* The web's Daily Receipts "By location / By item" switch. It sits with the other
                filters, outside the figures, so it still works while a reply is loading or failed. */}
            <View className="flex-row flex-wrap items-center gap-2 mt-3">
              <Text className="text-xs font-medium text-gray-500 dark:text-gray-400 mr-1">
                Receipts
              </Text>
              {RECEIPTS_GROUP_BY_OPTIONS.map((option) => (
                <FilterChip
                  key={option.value}
                  label={option.label}
                  selected={receiptsGroupBy === option.value}
                  onPress={() => setReceiptsGroupBy(option.value)}
                />
              ))}
            </View>

            {/* Narrows Parties and Attractions server-side. Events and Add-ons
                are reported whole whatever is picked here — the backend does
                not filter those two sections. */}
            <View className="mt-3">
              <SheetSelect
                icon="tag"
                title="Category"
                value={categoryFilter}
                options={[
                  { label: "All categories", value: "" },
                  ...availableCategories.map((name) => ({ label: name, value: name })),
                ]}
                onSelect={(v) => setCategoryFilter(String(v))}
              />
            </View>

            {view.body === "content" && loaded && (
              <PeriodCaption
                stale={view.stale}
                updating={view.updating && !refreshing}
                shownPeriod={loaded.dates}
                requestedPeriod={rangeLabel(start, end)}
                location={scope}
                updatedAt={formatClockTime(loaded.at)}
              />
            )}
          </View>

          {view.body === "skeleton" && <AnalyticsSkeleton tiles={9} panels={2} />}

          {view.body === "error" && (
            <ListErrorBanner
              title="Couldn't load the accounting report"
              message={error ?? "Something went wrong."}
              onRetry={() => void load()}
            />
          )}

          {view.banner && (
            <ListErrorBanner
              title={view.stale ? "Couldn't load that selection" : "Couldn't refresh the report"}
              message={
                view.stale
                  ? `${error} The figures below are still for ${loaded?.dates ?? "the earlier selection"}.`
                  : `${error} Showing the figures from ${loaded ? formatClockTime(loaded.at) : "earlier"}.`
              }
              onRetry={() => void load()}
            />
          )}

          {view.body === "content" && report && (
            // Figures for another selection are dimmed and can't be tapped, so
            // they can't pass for the one above.
            <View
              style={{ opacity: view.stale ? 0.45 : 1 }}
              pointerEvents={view.stale ? "none" : "auto"}
              className="gap-4"
            >
              {/* Shown only when the server sent a readable block — an older server's missing
                  receipts are not presented as a report with nothing in it. */}
              {report.receipts && <DailyReceiptsPanel receipts={report.receipts} />}

              <View>
                <View className="flex-row items-center justify-between gap-3 mb-2">
                  <View className="flex-1">
                    <Text className="text-base font-semibold text-gray-900 dark:text-white">Summary</Text>
                    <Text className="text-xs text-gray-500 dark:text-gray-400">
                      Tap a card to see the payments and sales behind it.
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => void openManageCards()}
                    disabled={!cardPrefs.ready || manageLoading}
                    accessibilityRole="button"
                    accessibilityLabel="Manage Cards"
                    className={`flex-row items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 bg-white dark:border-neutral-800 dark:bg-neutral-900 ${
                      !cardPrefs.ready || manageLoading ? "opacity-50" : "active:opacity-70"
                    }`}
                  >
                    {manageLoading ? (
                      <ActivityIndicator size="small" color={PRIMARY} />
                    ) : (
                      <Feather name="sliders" size={14} color="#6B7280" />
                    )}
                    <Text className="text-xs font-semibold text-gray-700 dark:text-gray-200">Manage Cards</Text>
                  </Pressable>
                </View>
                {!cardPrefs.ready ? (
                  <AnalyticsSkeleton tiles={8} panels={0} />
                ) : visibleBase.length === 0 && visibleCategories.length === 0 ? (
                  <View className="items-center rounded-2xl border border-gray-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900">
                    <Text className="text-sm text-gray-600 dark:text-gray-300">All summary cards are hidden.</Text>
                    <Pressable
                      onPress={cardPrefs.showAll}
                      accessibilityRole="button"
                      className="mt-3 px-4 py-2 rounded-xl border border-gray-300 dark:border-neutral-700 active:opacity-70"
                    >
                      <Text className="text-sm font-semibold text-gray-700 dark:text-gray-200">Show all cards</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View className="gap-4">
                    {visibleBase.length > 0 && <SummaryPanel figures={visibleBase.map(toFigure)} />}
                    {visibleCategories.length > 0 && (
                      <View>
                        <Pressable
                          onPress={() => Alert.alert("Collected by category", CATEGORY_CARDS_INFO)}
                          hitSlop={8}
                          accessibilityRole="button"
                          accessibilityLabel="Collected by category, what this means"
                          className="flex-row items-center gap-1.5 mb-2"
                        >
                          <Text className="text-sm font-semibold text-gray-700 dark:text-gray-200">
                            Collected by category
                          </Text>
                          <Feather name="info" size={12} color="#9CA3AF" />
                        </Pressable>
                        <SummaryPanel figures={visibleCategories.map(toFigure)} />
                      </View>
                    )}
                  </View>
                )}
              </View>

              {/* Where the Discounts figure came from — the web's "Discounts by
                  source" strip, from the report's discount_by_source. */}
              {!!report.summary.discountBySource && (
                <AnalyticsPanel icon="tag" title="Discounts by source">
                  {(
                    [
                      ["Special Pricing", report.summary.discountBySource.specialPricing],
                      ["Membership", report.summary.discountBySource.membership],
                      ["Promo", report.summary.discountBySource.promo],
                      ["Gift Card", report.summary.discountBySource.giftCard],
                      ["Other", report.summary.discountBySource.other],
                    ] as [string, number][]
                  ).map(([label, value], i) => (
                    <View
                      key={label}
                      className={`flex-row items-center justify-between py-2.5 ${
                        i > 0 ? "border-t border-gray-100 dark:border-neutral-800" : ""
                      }`}
                    >
                      <Text className="text-sm text-gray-700 dark:text-gray-200">{label}</Text>
                      <Text className="text-sm font-semibold text-red-600 dark:text-red-400">
                        -{formatMoney(value)}
                      </Text>
                    </View>
                  ))}
                </AnalyticsPanel>
              )}

              <AnalyticsPanel
                icon="layers"
                title="Sales by Category"
                subtitle={`Bookings and purchases ${
                  viewMode === "booked_for" ? "scheduled for" : "made on"
                } the selected dates, by Parties, Attractions, Events, and Add-ons`}
              >
                {report.categories.length === 0 ? (
                  <PanelEmpty message="No sales for these dates." />
                ) : (
                  report.categories.map((c, i) => (
                    <CategoryRow key={c.name} category={c} first={i === 0} />
                  ))
                )}
              </AnalyticsPanel>
            </View>
          )}
        </View>
      </ScrollView>

      <ManageCardsSheet
        visible={manageOpen}
        onClose={() => setManageOpen(false)}
        groups={[
          { name: "Summary", cards: cards.base },
          { name: "Categories", cards: cards.categories },
        ]}
        hidden={hiddenCards}
        onToggle={cardPrefs.toggle}
        onShowAll={cardPrefs.showAll}
      />

      <AccountingCardDetailSheet
        card={detailOpen ? (detailCard?.card ?? null) : null}
        scope={detailOpen ? (detailCard?.scope ?? null) : null}
        scopeLabel={report?.locationName ?? ""}
        onClose={() => setDetailOpen(false)}
      />

      <DateRangeSheet
        visible={showDateSheet}
        initialStart={start}
        initialEnd={end}
        onClose={() => setShowDateSheet(false)}
        onApply={(s, e) => {
          setPreset("custom");
          setStart(s);
          setEnd(e);
          setShowDateSheet(false);
        }}
      />
    </View>
  );
};

export default AccountingAnalytics;

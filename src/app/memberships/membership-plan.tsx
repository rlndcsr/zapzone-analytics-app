import { Feather } from "@expo/vector-icons";
import { Sparkles } from "lucide-react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BottomSheet } from "../../components/ui/BottomSheet";
import { Pagination } from "../../components/ui/Pagination";
import {
  CheckboxRow,
  FieldLabel,
  SelectField,
  TextField,
  ToggleRow,
  type SelectOption,
} from "../../components/ui/FormControls";
import {
  MembershipPlansTable,
  PlanActions,
  PlanStatusToggle,
  planPrice,
  type PlanRowHandlers,
} from "../../components/ui/MembershipPlansTable";
import { ModuleHeader, SearchField } from "../../components/ui/ModuleHeader";
import { HubShortcuts, type HubQuickLink } from "../../components/ui/ModuleHub";
import {
  AppliedFiltersHint,
  FilterChip,
  FilterChipGroup,
  FilterSheetFooter,
  FiltersButton,
  ListEmptyState,
  ListErrorBanner,
  ListHeader,
  SpecCell,
} from "../../components/ui/SummaryPanel";
import { ViewToggle, type ViewMode } from "../../components/ui/ViewToggle";
import {
  AttractionsListSkeleton,
  AttractionsTableSkeleton,
} from "../../components/ui/skeleton/AttractionsSkeleton";
import { useMembershipPlans } from "../../lib/hooks/useMembershipPlans";
import { getCurrentUser, getToken } from "../../lib/session";
import { fetchAddOns } from "../../services/addOnsService";
import { fetchAttractions } from "../../services/attractionsService";
import { fetchEvents } from "../../services/eventsService";
import { fetchLocations, type LocationOption } from "../../services/locationsService";
import { fetchPackages } from "../../services/packagesService";
import { fetchCategories } from "../../services/categoriesService";
import {
  createBenefit,
  deleteBenefit,
  deletePlan,
  fetchBillingAccounts,
  fetchPlanBenefits,
  savePlan,
  togglePlanStatus,
  updateBenefit,
  type BillingAccount,
  type BillingCycle,
  type CancellationMode,
  type LocationAccessMode,
  type MembershipPlanRow,
  type UsageType,
} from "../../services/membershipPlansService";
import {
  BENEFIT_TYPES,
  benefitFormError,
  benefitTypeTitle,
  clampValue,
  describeBenefit,
  EMPTY_BENEFIT_FORM,
  formFromBenefit,
  intOrNull as benefitIntOrNull,
  isTargetScope,
  normalizePeriod,
  PERIODS,
  scopeOptionsFor,
  scopeTargetLabel,
  showsMaxRedemptions,
  showsPeriod,
  targetSelectionSummary,
  valueLabelFor,
  valueModeHasValue,
  valueModeOptionsFor,
  withBenefitType,
  withScopeType,
  withTargetToggled,
  withValueMode,
  type BenefitForm,
  type BenefitPeriod,
  type BenefitScopeType,
  type BenefitType,
  type BenefitValueMode,
  type PlanBenefit,
  type ScopeOption,
  type ScopeTargetType,
} from "../../lib/memberships/planBenefits";

const PRIMARY = "#0644C7";

/** Horizontal page padding (`px-4`) — the More shortcuts row bleeds past it. */
const SCREEN_GUTTER = 16;

const BILLING_CYCLES: { value: BillingCycle; label: string }[] = [
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "Quarterly" },
  { value: "annual", label: "Annual" },
  { value: "one_time", label: "One-time" },
  { value: "custom", label: "Custom" },
];

const USAGE_TYPES: { value: UsageType; label: string }[] = [
  { value: "unlimited", label: "Unlimited" },
  { value: "limited_visits", label: "Limited visits" },
  { value: "punch_card", label: "Punch card" },
  { value: "limited", label: "Limited uses" },
];

const ACCESS_MODES: { value: LocationAccessMode; label: string }[] = [
  { value: "single", label: "Single Home Location" },
  { value: "multi", label: "Multi-Location" },
  { value: "all", label: "All Locations" },
];

const CANCELLATION_MODES: { value: CancellationMode; label: string }[] = [
  { value: "end_of_term", label: "End of Term" },
  { value: "immediate", label: "Immediate" },
  { value: "staff_only", label: "Staff Only" },
];

const DEFAULT_BILLING = "default"; // sentinel = per member's home location

/** Parse an optional whole-number field, floored at `min` — the web's `intOrNull`. */
function intOrNull(v: string, min: number): number | null {
  const t = v.trim();
  if (t === "") return null;
  const n = Math.floor(Number(t));
  return Number.isFinite(n) ? Math.max(min, n) : null;
}

/**
 * Complaint about one whole-number field, or null when it is acceptable. A blank
 * field is "not set" and passes, so a value being retyped never blocks the form.
 */
function intFieldError(
  label: string,
  raw: string,
  min: number,
): string | null {
  const t = raw.trim();
  if (t === "") return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return `${label} must be a number`;
  if (Math.floor(n) < min) return `${label} must be at least ${min}`;
  return null;
}

/** Normalize a backend date value to a YYYY-MM-DD input string. */
function toDateInput(v: string | null | undefined): string {
  if (!v) return "";
  return v.length >= 10 ? v.slice(0, 10) : v;
}

/* ------------------------------------------------------------------ */
/* Plans list (web parity: MembershipPlans.tsx)                         */
/* ------------------------------------------------------------------ */

type YesNo = "all" | "yes" | "no";

type PlanFilters = {
  status: "all" | "active" | "inactive";
  interval: "all" | BillingCycle;
  usage: "all" | "unlimited" | "limited_visits" | "punch_card";
  access: "all" | LocationAccessMode;
  family: YesNo;
  trial: YesNo;
  schedule: "all" | "seasonal" | "rolling";
};

const NO_FILTERS: PlanFilters = {
  status: "all",
  interval: "all",
  usage: "all",
  access: "all",
  family: "all",
  trial: "all",
  schedule: "all",
};

/** The web's select filters, in its order, with its labels. */
const FILTER_GROUPS: {
  key: keyof PlanFilters;
  label: string;
  options: { value: string; label: string }[];
}[] = [
  {
    key: "status",
    label: "Status",
    options: [
      { value: "all", label: "All Statuses" },
      { value: "active", label: "Active" },
      { value: "inactive", label: "Inactive" },
    ],
  },
  {
    key: "interval",
    label: "Billing Interval",
    options: [{ value: "all", label: "All Intervals" }, ...BILLING_CYCLES],
  },
  {
    key: "usage",
    label: "Usage Type",
    options: [
      { value: "all", label: "All Usage Types" },
      { value: "unlimited", label: "Unlimited" },
      { value: "limited_visits", label: "Limited Visits" },
      { value: "punch_card", label: "Punch Card" },
    ],
  },
  {
    key: "access",
    label: "Access Mode",
    options: [{ value: "all", label: "All Access Modes" }, ...ACCESS_MODES],
  },
  {
    key: "family",
    label: "Plan Type",
    options: [
      { value: "all", label: "All Plan Types" },
      { value: "yes", label: "Family / Group" },
      { value: "no", label: "Individual" },
    ],
  },
  {
    key: "trial",
    label: "Trial",
    options: [
      { value: "all", label: "All Plans" },
      { value: "yes", label: "Has Trial" },
      { value: "no", label: "No Trial" },
    ],
  },
  {
    key: "schedule",
    label: "Schedule",
    options: [
      { value: "all", label: "All Schedules" },
      { value: "seasonal", label: "Seasonal" },
      { value: "rolling", label: "Rolling" },
    ],
  },
];

const STATUS_CHIPS = FILTER_GROUPS[0].options.map((o) => ({
  value: o.value as PlanFilters["status"],
  label: o.value === "all" ? "All" : o.label,
}));

const trialDays = (p: MembershipPlanRow) => Number(p.raw.trial_days ?? 0);
const isSeasonal = (p: MembershipPlanRow) =>
  !!(p.raw.season_start_date || p.raw.season_end_date);

function matchesFilters(p: MembershipPlanRow, f: PlanFilters): boolean {
  if (f.status !== "all" && p.isActive !== (f.status === "active")) return false;
  if (f.interval !== "all" && p.billingCycle !== f.interval) return false;
  if (f.usage !== "all" && p.usageType !== f.usage) return false;
  if (f.access !== "all" && p.locationAccessMode !== f.access) return false;
  if (f.family !== "all" && !!p.raw.is_family_or_group !== (f.family === "yes"))
    return false;
  if (f.trial !== "all" && trialDays(p) > 0 !== (f.trial === "yes")) return false;
  if (f.schedule !== "all" && isSeasonal(p) !== (f.schedule === "seasonal"))
    return false;
  return true;
}

/** The web's search fields: id, name, description, tier, price, modes, status. */
function matchesSearch(p: MembershipPlanRow, q: string): boolean {
  if (!q) return true;
  const tier = typeof p.raw.tier === "string" ? p.raw.tier : "";
  return [
    String(p.id),
    p.name,
    p.description,
    tier,
    String(p.price),
    p.billingCycle,
    p.intervalLabel,
    p.usageType,
    p.usageLabel,
    p.locationAccessMode,
    p.raw.cancellation_mode ?? "",
    p.isActive ? "active" : "inactive",
  ].some((v) => v.toLowerCase().includes(q));
}

/** A plan as a card — the Cards layout of the list. */
function PlanCard({
  plan,
  handlers,
}: {
  plan: MembershipPlanRow;
  handlers: PlanRowHandlers;
}) {
  return (
    <View className="mb-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
      <View className="flex-row items-start justify-between gap-2">
        <View className="flex-1">
          <Text
            numberOfLines={2}
            className="text-base font-semibold text-gray-900 dark:text-white"
          >
            {plan.name}
          </Text>
          <Text className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">
            {planPrice(plan)}
          </Text>
        </View>
        <PlanStatusToggle plan={plan} h={handlers} />
      </View>

      <View className="mt-3 flex-row overflow-hidden rounded-xl border border-gray-200 dark:border-neutral-800">
        <SpecCell label="Interval" value={plan.intervalLabel} />
        <SpecCell label="Usage" value={plan.usageLabel} divider />
        <SpecCell label="Access" value={plan.accessLabel} divider />
      </View>

      <View className="mt-3">
        <PlanActions plan={plan} h={handlers} />
      </View>
    </View>
  );
}

/** One CSV cell, quoted. */
const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const humanize = (v: string | null | undefined) => (v ?? "").replace(/_/g, " ");

/** The web export's default columns plus the plan settings behind them. */
function plansCsv(rows: MembershipPlanRow[]): string {
  const header = [
    "Plan #",
    "Name",
    "Price",
    "Interval",
    "Trial (days)",
    "Term (months)",
    "Usage",
    "Visits/Term",
    "Punch Card Total",
    "Access",
    "Family/Group",
    "Cancellation",
    "Grace Period (days)",
    "Payment Retry (days)",
    "Season Start",
    "Season End",
    "Status",
    "Description",
  ];
  const lines = rows.map((p) =>
    [
      p.id,
      p.name,
      p.price.toFixed(2),
      humanize(p.billingCycle),
      trialDays(p),
      p.raw.term_length_months ?? "",
      humanize(p.usageType),
      p.raw.visits_per_term ?? "",
      p.raw.punch_card_total ?? "",
      p.locationAccessMode,
      p.raw.is_family_or_group ? "Yes" : "No",
      humanize(p.raw.cancellation_mode),
      p.raw.grace_period_days ?? "",
      p.raw.failed_payment_retry_days ?? "",
      toDateInput(p.raw.season_start_date),
      toDateInput(p.raw.season_end_date),
      p.isActive ? "Active" : "Inactive",
      p.description,
    ]
      .map(csvCell)
      .join(","),
  );
  return [header.map(csvCell).join(","), ...lines].join("\n");
}

const MembershipPlans = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const role = getCurrentUser()?.role;
  // Web: New Plan and the row actions are admin / location-manager only.
  const canManage = role === "company_admin" || role === "location_manager";

  const { plans, loading, error, refetch, applyStatus, invalidate } =
    useMembershipPlans();

  const [refreshing, setRefreshing] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [editing, setEditing] = useState<MembershipPlanRow | null | undefined>(
    undefined, // undefined = closed, null = new plan, row = edit
  );
  const [benefitsPlan, setBenefitsPlan] = useState<MembershipPlanRow | null>(null);

  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<PlanFilters>(NO_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("table");

  // From the Memberships hub's "New Plan" shortcut (?create=1): open the
  // New Plan form once, as the "New Plan" button does.
  const { create } = useLocalSearchParams<{ create?: string }>();
  useEffect(() => {
    if (create !== "1") return;
    if (canManage) setEditing(null);
    router.setParams({ create: undefined });
  }, [create, router, canManage]);

  // Search + filters, sorted by name like the web table's default.
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return plans
      .filter((p) => matchesSearch(p, q) && matchesFilters(p, filters))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [plans, search, filters]);

  // Client-side pagination over the filtered list.
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);
  const paged = useMemo(
    () => filtered.slice((page - 1) * perPage, page * perPage),
    [filtered, page, perPage],
  );
  // Deleting the last page's only row would otherwise leave an empty page.
  useEffect(() => {
    const last = Math.max(1, Math.ceil(filtered.length / perPage));
    if (page > last) setPage(last);
  }, [page, filtered.length, perPage]);
  // Back to the first page whenever the search, filters or page size move.
  useEffect(() => {
    setPage(1);
  }, [search, filters, perPage]);

  const activeFilterCount = (Object.keys(filters) as (keyof PlanFilters)[]).filter(
    (k) => filters[k] !== "all",
  ).length;
  const statusCounts = useMemo(() => {
    const active = plans.filter((p) => p.isActive).length;
    return { all: plans.length, active, inactive: plans.length - active };
  }, [plans]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refetch();
    setRefreshing(false);
  }, [refetch]);

  // Optimistically flip the status, then reconcile with the server's response.
  const handleToggle = useCallback(
    async (plan: MembershipPlanRow) => {
      const token = getToken();
      if (!token) return;
      const next = !plan.isActive;
      applyStatus(plan.id, next);
      setTogglingId(plan.id);
      try {
        const confirmed = await togglePlanStatus(token, plan.id);
        applyStatus(plan.id, confirmed);
      } catch (err) {
        applyStatus(plan.id, !next); // revert
        Alert.alert(
          "Update failed",
          err instanceof Error ? err.message : "Could not update plan status.",
        );
      } finally {
        setTogglingId(null);
      }
    },
    [applyStatus],
  );

  const handleDelete = useCallback(
    (plan: MembershipPlanRow) => {
      Alert.alert(
        "Delete plan?",
        `"${plan.name}" will be permanently deleted. This cannot be undone.`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete",
            style: "destructive",
            onPress: async () => {
              const token = getToken();
              if (!token) return;
              setDeletingId(plan.id);
              try {
                await deletePlan(token, plan.id);
                invalidate();
                await refetch();
              } catch (err) {
                Alert.alert(
                  "Delete failed",
                  err instanceof Error ? err.message : "Could not delete plan.",
                );
              } finally {
                setDeletingId(null);
              }
            },
          },
        ],
      );
    },
    [invalidate, refetch],
  );

  // Web: "Export CSV" exports the rows the search and filters leave.
  const exportCsv = useCallback(async () => {
    if (filtered.length === 0) {
      Alert.alert("Nothing to export", "No plans match your search or filters.");
      return;
    }
    setExporting(true);
    try {
      // Loaded lazily so these native modules never run at app startup.
      const FileSystem = await import("expo-file-system/legacy");
      const Sharing = await import("expo-sharing");
      const date = new Date().toISOString().split("T")[0];
      const uri = `${FileSystem.cacheDirectory}membership-plans-${date}.csv`;
      await FileSystem.writeAsStringAsync(uri, plansCsv(filtered), {
        encoding: FileSystem.EncodingType.UTF8,
      });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: "text/csv",
          dialogTitle: "Export Membership Plans",
          UTI: "public.comma-separated-values-text",
        });
      } else {
        Alert.alert("Sharing unavailable", "Sharing isn't available on this device.");
      }
    } catch (err) {
      Alert.alert(
        "Export failed",
        err instanceof Error ? err.message : "Could not export.",
      );
    } finally {
      setExporting(false);
    }
  }, [filtered]);

  const handlers: PlanRowHandlers = {
    canManage,
    togglingId,
    deletingId,
    onToggle: (p) => void handleToggle(p),
    onBenefits: setBenefitsPlan,
    onEdit: setEditing,
    onDelete: handleDelete,
  };

  const clearSearchAndFilters = () => {
    setSearch("");
    setFilters(NO_FILTERS);
  };

  // Sibling Memberships screens plus the web header's Export CSV.
  const moreShortcuts: HubQuickLink[] = [
    { label: "Memberships", icon: "credit-card", route: "/memberships/memberships" },
    {
      label: "Membership Reports",
      icon: "bar-chart-2",
      route: "/memberships/membership-reports",
    },
    {
      label: exporting ? "Exporting…" : "Export CSV",
      icon: "download",
      onPress: () => {
        if (!exporting) void exportCsv();
      },
    },
    { label: "Refresh", icon: "refresh-cw", onPress: () => void onRefresh() },
  ];

  const showInitialLoader = loading && plans.length === 0;
  const showError = !loading && !!error && plans.length === 0;

  return (
    <View className="flex-1 bg-gray-50 dark:bg-black">
      {/* Header — back, title, and the web's New Plan. */}
      <ModuleHeader
        title="Membership Plans"
        action={
          canManage
            ? {
                onPress: () => setEditing(null),
                label: "New Plan",
                icon: "plus",
                accessibilityLabel: "New plan",
              }
            : undefined
        }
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
        <View className="px-4 mt-4">
          <Text className="text-sm text-gray-500 dark:text-gray-400 mb-4">
            Pricing, billing cadence, and access rules
          </Text>

          {showError && (
            <ListErrorBanner
              title="Could not load plans"
              message={error ?? ""}
              onRetry={onRefresh}
            />
          )}

          {/* More — sibling screens and Export CSV as hub shortcuts. */}
          <HubShortcuts title="More" links={moreShortcuts} gutter={SCREEN_GUTTER} />

          {/* Search + Filters — the web toolbar. */}
          <View className="flex-row items-center gap-2 mt-4 mb-3">
            <SearchField
              value={search}
              onChangeText={setSearch}
              placeholder="Search plans..."
            />
            <FiltersButton
              count={activeFilterCount}
              onPress={() => setShowFilters(true)}
            />
          </View>

          <AppliedFiltersHint
            count={activeFilterCount}
            onClear={() => setFilters(NO_FILTERS)}
          />

          {/* Status chips — a visible surface over the sheet's Status filter. */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingRight: 4, gap: 8 }}
            className="mb-4 -mx-1 px-1"
          >
            {STATUS_CHIPS.map((s) => (
              <FilterChip
                key={s.value}
                label={s.label}
                count={showInitialLoader ? undefined : statusCounts[s.value]}
                selected={filters.status === s.value}
                onPress={() => setFilters((f) => ({ ...f, status: s.value }))}
              />
            ))}
          </ScrollView>

          {!showInitialLoader && !showError && (
            <ListHeader title="All Plans" count={filtered.length}>
              <ViewToggle mode={viewMode} onChange={setViewMode} />
            </ListHeader>
          )}

          {showInitialLoader ? (
            <View key="s-loading">
              {viewMode === "table" ? (
                <AttractionsTableSkeleton />
              ) : (
                <AttractionsListSkeleton />
              )}
            </View>
          ) : showError ? null : filtered.length === 0 ? (
            plans.length === 0 ? (
              <View key="s-empty">
                <ListEmptyState
                  icon="credit-card"
                  title="No plans yet"
                  message={
                    canManage
                      ? "Tap New Plan to create one."
                      : "No membership plans have been set up."
                  }
                  actionLabel={canManage ? "New Plan" : undefined}
                  actionIcon="plus"
                  primary
                  onAction={canManage ? () => setEditing(null) : undefined}
                />
              </View>
            ) : (
              <View key="s-no-match">
                <ListEmptyState
                  icon="search"
                  title="No plans found"
                  message="No plans match your search or filters."
                  actionLabel="Clear search & filters"
                  onAction={clearSearchAndFilters}
                />
              </View>
            )
          ) : (
            <View key="s-list">
              {viewMode === "table" ? (
                <MembershipPlansTable plans={paged} handlers={handlers} />
              ) : (
                paged.map((p) => (
                  <PlanCard key={p.id} plan={p} handlers={handlers} />
                ))
              )}
              <Pagination
                page={page}
                perPage={perPage}
                total={filtered.length}
                onPageChange={setPage}
                onPerPageChange={setPerPage}
              />
            </View>
          )}
        </View>
      </ScrollView>

      {/* Filters sheet — the web's select filters as chip groups. */}
      <BottomSheet
        visible={showFilters}
        onClose={() => setShowFilters(false)}
        title="Filters"
      >
        <ScrollView className="px-4 pb-8" showsVerticalScrollIndicator={false}>
          {FILTER_GROUPS.map((g) => (
            <FilterChipGroup
              key={g.key}
              label={g.label}
              options={g.options}
              value={filters[g.key]}
              onChange={(v) => setFilters((f) => ({ ...f, [g.key]: v }))}
            />
          ))}
          <FilterSheetFooter
            canReset={activeFilterCount > 0}
            onReset={() => setFilters(NO_FILTERS)}
            onDone={() => setShowFilters(false)}
            doneLabel={`Show ${filtered.length} ${filtered.length === 1 ? "plan" : "plans"}`}
          />
        </ScrollView>
      </BottomSheet>

      {/* Create / edit form */}
      <PlanFormSheet
        // undefined = closed; null = new; row = edit
        state={editing}
        onClose={() => setEditing(undefined)}
        onSaved={() => {
          setEditing(undefined);
          invalidate();
          refetch();
        }}
      />

      {/* Enforceable benefits */}
      <BenefitsSheet
        plan={benefitsPlan}
        canManage={canManage}
        onClose={() => setBenefitsPlan(null)}
      />
    </View>
  );
};

/* ------------------------------------------------------------------ */
/* Plan create / edit form                                             */
/* ------------------------------------------------------------------ */

function PlanFormSheet({
  state,
  onClose,
  onSaved,
}: {
  state: MembershipPlanRow | null | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const visible = state !== undefined;
  const editingPlan = state ?? null;

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("0");
  const [cycle, setCycle] = useState<BillingCycle>("monthly");
  const [trialDays, setTrialDays] = useState("0");
  const [termMonths, setTermMonths] = useState("1");
  const [seasonStart, setSeasonStart] = useState("");
  const [seasonEnd, setSeasonEnd] = useState("");
  const [usageType, setUsageType] = useState<UsageType>("unlimited");
  const [visits, setVisits] = useState("");
  const [uses, setUses] = useState("");
  const [punch, setPunch] = useState("");
  const [accessMode, setAccessMode] = useState<LocationAccessMode>("single");
  const [planLocationId, setPlanLocationId] = useState<number | null>(null);
  const [approvedIds, setApprovedIds] = useState<number[]>([]);
  const [billingAccountId, setBillingAccountId] = useState<number | null>(null);
  const [cancellationMode, setCancellationMode] =
    useState<CancellationMode>("end_of_term");
  const [graceDays, setGraceDays] = useState("7");
  const [retryDays, setRetryDays] = useState("3");
  const [requiresPhoto, setRequiresPhoto] = useState(false);
  const [isFamily, setIsFamily] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [locations, setLocations] = useState<LocationOption[]>([]);
  const [locationsLoading, setLocationsLoading] = useState(false);
  const [locationsError, setLocationsError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<BillingAccount[]>([]);

  // Load the locations picker; surfaced with loading/error/retry so it can never
  // silently stick (used by both Plan Location and Approved Locations).
  const loadLocations = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    setLocationsLoading(true);
    setLocationsError(null);
    try {
      setLocations(await fetchLocations(token));
    } catch (err) {
      setLocationsError(
        err instanceof Error ? err.message : "Failed to load locations",
      );
    } finally {
      setLocationsLoading(false);
    }
  }, []);

  // Load the location + billing-account pickers lazily when the form opens.
  useEffect(() => {
    if (!visible) return;
    loadLocations();
    const token = getToken();
    if (!token) return;
    fetchBillingAccounts(token).then(setAccounts).catch(() => setAccounts([]));
  }, [visible, loadLocations]);

  // Prime the form each time it opens (blank for new, pre-filled for edit).
  useEffect(() => {
    if (!visible) return;
    if (editingPlan) {
      const raw = editingPlan.raw;
      setName(editingPlan.name);
      setDescription(editingPlan.description);
      setPrice(String(editingPlan.price));
      setCycle(editingPlan.billingCycle);
      setTrialDays(String(raw.trial_days ?? 0));
      setTermMonths(String(raw.term_length_months ?? 1));
      setSeasonStart(toDateInput(raw.season_start_date));
      setSeasonEnd(toDateInput(raw.season_end_date));
      setUsageType(editingPlan.usageType);
      setVisits(raw.visits_per_term != null ? String(raw.visits_per_term) : "");
      setUses(raw.uses_per_term != null ? String(raw.uses_per_term) : "");
      setPunch(raw.punch_card_total != null ? String(raw.punch_card_total) : "");
      setAccessMode(editingPlan.locationAccessMode);
      setPlanLocationId(raw.location_id ?? null);
      setApprovedIds(editingPlan.approvedLocationIds);
      setBillingAccountId(editingPlan.billingAccountId);
      setCancellationMode(raw.cancellation_mode ?? "end_of_term");
      setGraceDays(String(raw.grace_period_days ?? 7));
      setRetryDays(String(raw.failed_payment_retry_days ?? 3));
      setRequiresPhoto(!!raw.requires_photo);
      setIsFamily(!!raw.is_family_or_group);
      setIsActive(editingPlan.isActive);
    } else {
      setName("");
      setDescription("");
      setPrice("0");
      setCycle("monthly");
      setTrialDays("0");
      setTermMonths("1");
      setSeasonStart("");
      setSeasonEnd("");
      setUsageType("unlimited");
      setVisits("");
      setUses("");
      setPunch("");
      setAccessMode("single");
      setPlanLocationId(null);
      setApprovedIds([]);
      setBillingAccountId(null);
      setCancellationMode("end_of_term");
      setGraceDays("7");
      setRetryDays("3");
      setRequiresPhoto(false);
      setIsFamily(false);
      setIsActive(true);
    }
    setSubmitting(false);
  }, [visible, editingPlan]);

  const priceNum = Number(price);
  const priceValid = price.trim() !== "" && !Number.isNaN(priceNum) && priceNum >= 0;
  const canSubmit = name.trim() !== "" && priceValid && !submitting;

  const toggleApproved = (id: number) =>
    setApprovedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );

  const locationOptions: SelectOption[] = locations.map((l) => ({
    label: l.name,
    value: l.id,
  }));
  const billingOptions: SelectOption[] = [
    { label: "Each member's home location (default)", value: DEFAULT_BILLING },
    ...accounts.map((a) => ({
      label: a.locationName ? `${a.label} · ${a.locationName}` : a.label,
      value: a.id,
    })),
  ];

  /** Only the usage field the chosen mode actually sends is judged. */
  const planFormError = (): string | null => {
    if (!name.trim()) return "Plan name is required";
    if (!priceValid) return "Price must be 0 or more";
    const checks: [string, string, number][] = [
      ["Term length", termMonths, 1],
      ["Trial days", trialDays, 0],
      ["Grace period days", graceDays, 0],
      ["Failed payment retry days", retryDays, 0],
    ];
    if (usageType === "limited_visits") checks.push(["Visits per term", visits, 1]);
    if (usageType === "limited") checks.push(["Uses per term", uses, 1]);
    if (usageType === "punch_card") checks.push(["Punch card total", punch, 1]);
    for (const [label, raw, min] of checks) {
      const problem = intFieldError(label, raw, min);
      if (problem) return problem;
    }
    return null;
  };

  const handleSave = async () => {
    const token = getToken();
    if (!token || !canSubmit) return;
    const problem = planFormError();
    if (problem) {
      Alert.alert("Check this plan", problem);
      return;
    }
    setSubmitting(true);
    try {
      await savePlan(token, editingPlan?.id ?? null, {
        name: name.trim(),
        description: description.trim() || null,
        price: priceNum,
        billing_cycle: cycle,
        trial_days: intOrNull(trialDays, 0),
        term_length_months: intOrNull(termMonths, 1),
        season_start_date: seasonStart.trim() || null,
        season_end_date: seasonEnd.trim() || null,
        usage_type: usageType,
        unlimited_visits_per_term: usageType === "unlimited",
        visits_per_term:
          usageType === "limited_visits" ? intOrNull(visits, 1) : null,
        uses_per_term: usageType === "limited" ? intOrNull(uses, 1) : null,
        punch_card_total:
          usageType === "punch_card" ? intOrNull(punch, 1) : null,
        location_access_mode: accessMode,
        location_id: planLocationId,
        approved_location_ids: accessMode === "multi" ? approvedIds : undefined,
        billing_account_id: billingAccountId,
        cancellation_mode: cancellationMode,
        grace_period_days: intOrNull(graceDays, 0),
        failed_payment_retry_days: intOrNull(retryDays, 0),
        requires_photo: requiresPhoto,
        is_family_or_group: isFamily,
        is_active: isActive,
      });
      onSaved();
    } catch (err) {
      Alert.alert(
        "Could not save plan",
        err instanceof Error ? err.message : "Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={editingPlan ? "Edit Plan" : "New Plan"}
    >
      <ScrollView
        className="px-6 pb-6"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text className="text-sm text-gray-500 dark:text-gray-400 mb-4 -mt-1">
          Configure pricing, usage limits, and access rules.
        </Text>

        <View className="gap-4">
          <TextField
            label="Name"
            required
            value={name}
            onChangeText={setName}
            placeholder="e.g. Season Pass"
          />
          <TextField
            label="Description"
            value={description}
            onChangeText={setDescription}
            placeholder="What this plan includes"
            multiline
            numberOfLines={3}
            style={{ minHeight: 72, textAlignVertical: "top" }}
          />

          <TextField
            label="Price (USD)"
            required
            value={price}
            onChangeText={setPrice}
            placeholder="0.00"
            keyboardType="decimal-pad"
          />
          <SelectField
            label="Billing Interval"
            value={cycle}
            options={BILLING_CYCLES}
            onSelect={(v) => setCycle(v as BillingCycle)}
          />

          <TextField
            label="Trial Period (days)"
            value={trialDays}
            onChangeText={setTrialDays}
            placeholder="0"
            keyboardType="number-pad"
          />
          <TextField
            label="Term Length (months)"
            value={termMonths}
            onChangeText={setTermMonths}
            placeholder="1"
            keyboardType="number-pad"
          />

          <TextField
            label="Season Start Date"
            value={seasonStart}
            onChangeText={setSeasonStart}
            placeholder="YYYY-MM-DD"
            autoCapitalize="none"
          />
          <TextField
            label="Season End Date"
            value={seasonEnd}
            onChangeText={setSeasonEnd}
            placeholder="YYYY-MM-DD"
            autoCapitalize="none"
          />

          <SelectField
            label="Usage Type"
            value={usageType}
            options={USAGE_TYPES}
            onSelect={(v) => setUsageType(v as UsageType)}
          />
          {usageType === "limited_visits" && (
            <TextField
              label="Visits per term"
              value={visits}
              onChangeText={setVisits}
              placeholder="e.g. 10"
              keyboardType="number-pad"
            />
          )}
          {usageType === "limited" && (
            <TextField
              label="Uses per term"
              value={uses}
              onChangeText={setUses}
              placeholder="e.g. 10"
              keyboardType="number-pad"
            />
          )}
          {usageType === "punch_card" && (
            <TextField
              label="Punch card total"
              value={punch}
              onChangeText={setPunch}
              placeholder="e.g. 10"
              keyboardType="number-pad"
            />
          )}

          <SelectField
            label="Location Access"
            value={accessMode}
            options={ACCESS_MODES}
            onSelect={(v) => setAccessMode(v as LocationAccessMode)}
          />

          {accessMode === "multi" ? (
            <View>
              <FieldLabel>Approved Locations</FieldLabel>
              {locationsLoading && locations.length === 0 ? (
                <View className="flex-row items-center gap-2 py-2">
                  <ActivityIndicator size="small" color={PRIMARY} />
                  <Text className="text-sm text-gray-400 dark:text-gray-500">
                    Loading locations…
                  </Text>
                </View>
              ) : locationsError && locations.length === 0 ? (
                <View className="flex-row items-center justify-between py-1">
                  <Text className="text-sm text-red-600 dark:text-red-400 flex-1 mr-2">
                    {locationsError}
                  </Text>
                  <Pressable
                    onPress={loadLocations}
                    className="px-3 py-1.5 rounded-lg bg-[#0644C7]"
                  >
                    <Text className="text-xs font-semibold text-white">Retry</Text>
                  </Pressable>
                </View>
              ) : locations.length === 0 ? (
                <Text className="text-sm text-gray-400 dark:text-gray-500">
                  No locations available.
                </Text>
              ) : (
                <View className="flex-row flex-wrap gap-2">
                  {locations.map((l) => {
                    const checked = approvedIds.includes(l.id);
                    return (
                      <Pressable
                        key={l.id}
                        onPress={() => toggleApproved(l.id)}
                        className={`flex-row items-center gap-2 px-3 py-2.5 rounded-xl border min-w-[47%] ${
                          checked
                            ? "border-[#0644C7] bg-[#0644C7]/5"
                            : "border-gray-200 dark:border-neutral-800 bg-white dark:bg-neutral-900"
                        }`}
                      >
                        <View
                          className={`w-4 h-4 rounded border items-center justify-center ${
                            checked
                              ? "bg-[#0644C7] border-[#0644C7]"
                              : "border-gray-300 dark:border-neutral-700"
                          }`}
                        >
                          {checked && (
                            <Feather name="check" size={11} color="#FFFFFF" />
                          )}
                        </View>
                        <Text
                          className={`text-xs flex-1 ${
                            checked
                              ? "text-[#0644C7] font-medium"
                              : "text-gray-700 dark:text-gray-200"
                          }`}
                        >
                          {l.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          ) : (
            <SelectField
              label="Plan Location"
              placeholder="Select a location..."
              value={planLocationId}
              options={locationOptions}
              onSelect={(v) => setPlanLocationId(Number(v))}
            />
          )}

          <View>
            <SelectField
              label="Billing Account (Authorize.Net)"
              value={billingAccountId ?? DEFAULT_BILLING}
              options={billingOptions}
              onSelect={(v) =>
                setBillingAccountId(v === DEFAULT_BILLING ? null : Number(v))
              }
            />
            {billingAccountId == null && (
              <View className="flex-row items-start gap-2 bg-blue-50 dark:bg-blue-900/20 rounded-xl px-3 py-2.5 mt-2">
                <Feather name="dollar-sign" size={14} color={PRIMARY} style={{ marginTop: 1 }} />
                <Text className="text-xs text-gray-600 dark:text-gray-300 flex-1">
                  Payments use the Authorize.Net account registered to the
                  member&apos;s home location.
                </Text>
              </View>
            )}
          </View>

          <SelectField
            label="Cancellation Mode"
            value={cancellationMode}
            options={CANCELLATION_MODES}
            onSelect={(v) => setCancellationMode(v as CancellationMode)}
          />
          <TextField
            label="Grace Period (days)"
            value={graceDays}
            onChangeText={setGraceDays}
            placeholder="7"
            keyboardType="number-pad"
          />
          <TextField
            label="Retry Failed Payment (days)"
            value={retryDays}
            onChangeText={setRetryDays}
            placeholder="3"
            keyboardType="number-pad"
          />

          <View className="gap-3 mt-1">
            <CheckboxRow
              label="Requires member photo"
              checked={requiresPhoto}
              onToggle={() => setRequiresPhoto((v) => !v)}
            />
            <CheckboxRow
              label="Family / Group plan"
              checked={isFamily}
              onToggle={() => setIsFamily((v) => !v)}
            />
          </View>

          <ToggleRow label="Active" value={isActive} onValueChange={setIsActive} />
        </View>

        {/* Submit */}
        <View className="flex-row gap-3 mt-7">
          <Pressable
            onPress={onClose}
            className="flex-1 items-center py-3.5 rounded-xl border border-gray-200 dark:border-neutral-800"
          >
            <Text className="text-sm font-semibold text-gray-700 dark:text-gray-200">
              Cancel
            </Text>
          </Pressable>
          <Pressable
            onPress={handleSave}
            disabled={!canSubmit}
            className={`flex-1 flex-row items-center justify-center gap-2 py-3.5 rounded-xl ${
              canSubmit ? "bg-[#0644C7]" : "bg-gray-300 dark:bg-neutral-700"
            }`}
          >
            {submitting && <ActivityIndicator size="small" color="#FFFFFF" />}
            <Text className="text-sm font-semibold text-white">
              {editingPlan ? "Save Changes" : "Create Plan"}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </BottomSheet>
  );
}

/* ------------------------------------------------------------------ */
/* Enforceable benefits (web parity: PlanBenefitsManager.tsx)          */
/* ------------------------------------------------------------------ */

type ScopeCatalog = Record<ScopeTargetType, ScopeOption[]>;

const EMPTY_CATALOG: ScopeCatalog = {
  package: [],
  attraction: [],
  event: [],
  addon: [],
  location: [],
};

/** A plan's parent id, however the API typed it. */
const planIdOf = (v: unknown): number | null => {
  const n = Number(v);
  return v != null && v !== "" && Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * Everything a benefit can target, loaded once when the sheet opens — the web
 * loads the same five catalogs plus categories up front. A catalog that fails
 * stays empty rather than blocking the others.
 */
async function fetchBenefitCatalog(
  token: string,
  userId: number,
): Promise<{ catalog: ScopeCatalog; categories: string[] }> {
  const withLocation = (rows: { id: number; name: string; locationName?: string }[]) =>
    rows.map((r) => ({ id: r.id, name: r.name, locationName: r.locationName || null }));
  const [pk, at, ev, ad, lo, ca] = await Promise.allSettled([
    fetchPackages({ token, userId }),
    fetchAttractions({ token, userId }),
    fetchEvents({ token, userId }),
    fetchAddOns({ token, userId }),
    fetchLocations(token),
    fetchCategories(token),
  ]);
  return {
    catalog: {
      package: pk.status === "fulfilled" ? withLocation(pk.value) : [],
      attraction: at.status === "fulfilled" ? withLocation(at.value) : [],
      event: ev.status === "fulfilled" ? withLocation(ev.value) : [],
      addon: ad.status === "fulfilled" ? withLocation(ad.value) : [],
      location:
        lo.status === "fulfilled" ? lo.value.map((l) => ({ id: l.id, name: l.name })) : [],
    },
    categories:
      ca.status === "fulfilled"
        ? Array.from(new Set(ca.value.map((c) => c.name).filter(Boolean)))
        : [],
  };
}

/** The web's InfoTooltip: a small (i) that explains the field on tap. */
function InfoTip({ title, content }: { title: string; content: string }) {
  return (
    <Pressable
      onPress={() => Alert.alert(title, content)}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={`About ${title}`}
    >
      <Feather name="info" size={13} color="#6B7280" />
    </Pressable>
  );
}

/** A field label with the web's optional info icon beside it. */
function BenefitLabel({ text, info }: { text: string; info?: string }) {
  return (
    <View className="flex-row items-center gap-1 mb-1.5">
      <Text className="text-xs font-medium text-gray-800 dark:text-gray-200">{text}</Text>
      {info ? <InfoTip title={text} content={info} /> : null}
    </View>
  );
}

/** One cell of the web's two-column form grid (`sm:grid-cols-2`); `full` spans both. */
function GridCell({ full, children }: { full?: boolean; children: React.ReactNode }) {
  return <View style={{ width: full ? "100%" : "48%" }}>{children}</View>;
}

/** A row's small tag — STACKABLE / MANUAL / INACTIVE. */
function RowTag({ text, tone }: { text: string; tone: "gray" | "amber" | "red" }) {
  const cls =
    tone === "amber"
      ? "text-amber-600 bg-amber-50 dark:bg-amber-900/30 px-1.5 py-0.5 rounded"
      : tone === "red"
        ? "text-red-400"
        : "text-gray-400";
  return <Text className={`text-[10px] uppercase ${cls}`}>{text}</Text>;
}

/** A checkbox with the web's (i) after its label. */
function CheckboxWithInfo({
  label,
  info,
  checked,
  onToggle,
}: {
  label: string;
  info: string;
  checked: boolean;
  onToggle: () => void;
}) {
  // Drawn here rather than through CheckboxRow, whose flex-1 label would
  // measure to nothing when the row is sized by its content.
  return (
    <View className="flex-row items-center gap-1.5">
      <Pressable
        onPress={onToggle}
        className="flex-row items-center gap-2.5 flex-shrink"
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
      >
        <View
          className={`w-5 h-5 rounded border items-center justify-center ${
            checked
              ? "bg-[#0644C7] border-[#0644C7]"
              : "bg-white dark:bg-neutral-900 border-gray-300 dark:border-neutral-700"
          }`}
        >
          {checked && <Feather name="check" size={13} color="#FFFFFF" />}
        </View>
        <Text className="flex-shrink text-sm font-medium text-gray-700 dark:text-gray-200">
          {label}
        </Text>
      </Pressable>
      <InfoTip title={label} content={info} />
    </View>
  );
}

function BenefitsSheet({
  plan,
  canManage,
  onClose,
}: {
  plan: MembershipPlanRow | null;
  canManage: boolean;
  onClose: () => void;
}) {
  const [benefits, setBenefits] = useState<PlanBenefit[]>([]);
  const [inherited, setInherited] = useState<PlanBenefit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shownName, setShownName] = useState("");
  const [inheritsId, setInheritsId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const [catalog, setCatalog] = useState<ScopeCatalog>(EMPTY_CATALOG);
  const [categories, setCategories] = useState<string[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<BenefitForm>(EMPTY_BENEFIT_FORM);
  // The number inputs hold text while typing; the form holds the parsed values.
  const [valueText, setValueText] = useState(String(EMPTY_BENEFIT_FORM.value));
  const [maxText, setMaxText] = useState("");
  const [priorityText, setPriorityText] = useState("0");
  const [saving, setSaving] = useState(false);

  const planId = plan?.id ?? null;
  const parentId = plan ? planIdOf(plan.raw.inherits_plan_id) : null;

  const load = useCallback(async () => {
    const token = getToken();
    if (!token || planId == null) return;
    setLoading(true);
    setError(null);
    try {
      const [own, parent] = await Promise.all([
        fetchPlanBenefits(token, planId),
        parentId != null
          ? fetchPlanBenefits(token, parentId)
          : Promise.resolve([] as PlanBenefit[]),
      ]);
      setBenefits(own);
      setInherited(parent);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load benefits");
    } finally {
      setLoading(false);
    }
  }, [planId, parentId]);

  useEffect(() => {
    if (!plan) return;
    setShownName(plan.name);
    setInheritsId(parentId);
    setShowForm(false);
    setEditingId(null);
    setBenefits([]);
    setInherited([]);
    load();
  }, [plan, parentId, load]);

  // The target catalogs, once per opening of the sheet.
  useEffect(() => {
    if (planId == null) return;
    const token = getToken();
    if (!token) return;
    let active = true;
    setCatalogLoading(true);
    fetchBenefitCatalog(token, getCurrentUser()?.id ?? 0)
      .then((result) => {
        if (!active) return;
        setCatalog(result.catalog);
        setCategories(result.categories);
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });
    return () => {
      active = false;
    };
  }, [planId]);

  /** Load a form into the editor, syncing the text inputs to it. */
  const openForm = (next: BenefitForm, id: number | null) => {
    setEditingId(id);
    setForm(next);
    setValueText(String(next.value));
    setMaxText(next.max_redemptions != null ? String(next.max_redemptions) : "");
    setPriorityText(String(next.priority ?? 0));
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingId(null);
  };

  /** Apply a change that may reset the value or the cap, keeping the inputs in step. */
  const applyForm = (next: BenefitForm) => {
    if (next.value !== form.value) setValueText(String(next.value));
    if (next.max_redemptions !== form.max_redemptions) {
      setMaxText(next.max_redemptions != null ? String(next.max_redemptions) : "");
    }
    setForm(next);
  };

  const onValueText = (text: string) => {
    if (text.trim() === "") {
      setValueText("");
      setForm((f) => ({ ...f, value: 0 }));
      return;
    }
    const raw = Number(text);
    if (!Number.isFinite(raw)) return; // keep the last good number
    const clamped = clampValue(form.value_mode, raw);
    // Leave a half-typed decimal ("12.") alone unless clamping changed it.
    setValueText(clamped === raw ? text : String(clamped));
    setForm((f) => ({ ...f, value: clamped }));
  };

  const onMaxText = (text: string) => {
    const n = benefitIntOrNull(text, 1);
    setMaxText(n == null ? "" : String(n));
    setForm((f) => ({ ...f, max_redemptions: n }));
  };

  const onPriorityText = (text: string) => {
    const n = benefitIntOrNull(text, 0);
    setPriorityText(n == null ? "" : String(n));
    setForm((f) => ({ ...f, priority: n ?? 0 }));
  };

  const save = async () => {
    const token = getToken();
    if (!token || planId == null) return;
    const problem = benefitFormError(form);
    if (problem) {
      Alert.alert("Check this benefit", problem);
      return;
    }
    setSaving(true);
    try {
      if (editingId != null) await updateBenefit(token, planId, editingId, form);
      else await createBenefit(token, planId, form);
      closeForm();
      await load();
    } catch (err) {
      Alert.alert("Save failed", err instanceof Error ? err.message : "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const remove = (b: PlanBenefit) => {
    if (planId == null) return;
    Alert.alert("Delete benefit?", `Delete this ${b.benefit_type.replace(/_/g, " ")} benefit?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          const token = getToken();
          if (!token) return;
          setDeletingId(b.id);
          try {
            await deleteBenefit(token, planId, b.id);
            if (editingId === b.id) closeForm();
            await load();
          } catch (err) {
            Alert.alert("Delete failed", err instanceof Error ? err.message : "Please try again.");
          } finally {
            setDeletingId(null);
          }
        },
      },
    ]);
  };

  const targetType = isTargetScope(form.scope_type) ? form.scope_type : null;
  const targetOptions = targetType ? catalog[targetType] : [];

  const benefitRow = (b: PlanBenefit, readOnly: boolean) => (
    <View
      key={`${readOnly ? "inh" : "own"}-${b.id}`}
      className={`flex-row items-center justify-between gap-3 p-3 rounded-lg border ${
        readOnly
          ? "border-dashed border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800/60 opacity-80"
          : b.is_active
            ? "border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            : "border-gray-100 dark:border-neutral-800 bg-gray-50 dark:bg-neutral-800/60 opacity-70"
      }`}
    >
      <View className="flex-1 min-w-0">
        <View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
          <Text
            className={`text-sm font-medium ${
              readOnly ? "text-gray-700 dark:text-gray-300" : "text-gray-900 dark:text-white"
            }`}
          >
            {benefitTypeTitle(b.benefit_type)}
          </Text>
          <View
            className={`px-2 py-0.5 rounded-full ${
              readOnly ? "bg-gray-100 dark:bg-neutral-700" : "bg-blue-50 dark:bg-blue-900/30"
            }`}
          >
            <Text
              className={`text-xs ${
                readOnly ? "text-gray-600 dark:text-gray-300" : "text-blue-700 dark:text-blue-300"
              }`}
            >
              {describeBenefit(b)}
            </Text>
          </View>
          <Text className="text-xs text-gray-500 dark:text-gray-400">
            scope: {scopeTargetLabel(b, catalog)}
          </Text>
          {!readOnly && b.is_stackable && <RowTag text="stackable" tone="gray" />}
          {!readOnly && b.requires_manual_redemption && <RowTag text="manual" tone="amber" />}
          {!b.is_active && <RowTag text="inactive" tone="red" />}
        </View>
        {!!b.label && (
          <Text
            className={`text-xs mt-0.5 ${readOnly ? "text-gray-400" : "text-gray-500 dark:text-gray-400"}`}
            numberOfLines={1}
          >
            {b.label}
          </Text>
        )}
      </View>
      {!readOnly && canManage && (
        <View className="flex-row items-center gap-1 shrink-0">
          <Pressable
            onPress={() => openForm(formFromBenefit(b), b.id)}
            hitSlop={6}
            className="p-1.5 rounded active:bg-gray-100 dark:active:bg-neutral-800"
            accessibilityRole="button"
            accessibilityLabel="Edit benefit"
          >
            <Feather name="edit-2" size={15} color="#4B5563" />
          </Pressable>
          <Pressable
            onPress={() => remove(b)}
            disabled={deletingId === b.id}
            hitSlop={6}
            className="p-1.5 rounded active:bg-red-50"
            accessibilityRole="button"
            accessibilityLabel="Delete benefit"
          >
            {deletingId === b.id ? (
              <ActivityIndicator size="small" color="#EF4444" />
            ) : (
              <Feather name="trash-2" size={15} color="#EF4444" />
            )}
          </Pressable>
        </View>
      )}
    </View>
  );

  return (
    <BottomSheet
      visible={!!plan}
      onClose={onClose}
      title={`Enforceable Benefits — ${shownName}`}
      icon={<Sparkles size={20} color={PRIMARY} />}
    >
      <ScrollView
        style={{ flexShrink: 1 }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 20 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text className="text-xs text-gray-600 dark:text-gray-400 -mt-1 mb-2">
          These rules are applied automatically at checkout and check-in (server-enforced).
        </Text>

        {loading ? (
          <View className="py-12 items-center">
            <ActivityIndicator size="small" color={PRIMARY} />
          </View>
        ) : error ? (
          <View className="py-6 items-center">
            <Text className="text-sm text-red-600 dark:text-red-400 text-center">{error}</Text>
            <Pressable
              onPress={load}
              className="mt-3 px-4 py-2 rounded-lg border border-gray-200 dark:border-neutral-700"
              accessibilityRole="button"
            >
              <Text className="text-sm font-semibold text-gray-700 dark:text-gray-200">Try again</Text>
            </Pressable>
          </View>
        ) : benefits.length === 0 && inherited.length === 0 ? (
          <View className="py-10 items-center">
            <View className="p-3 rounded-full bg-blue-50 dark:bg-blue-900/30 mb-2">
              <Feather name="tag" size={24} color={PRIMARY} />
            </View>
            <Text className="text-base text-gray-500 dark:text-gray-400">
              No enforceable benefits yet.
            </Text>
            <Text className="text-xs text-gray-500 dark:text-gray-400 mt-1 text-center">
              Add one to automate discounts or passes for this plan.
            </Text>
          </View>
        ) : (
          <View className="gap-2 mt-2">
            {inherited.length > 0 && (
              <>
                <Text className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">
                  Inherited from {inheritsId != null ? `Plan #${inheritsId}` : "parent plan"} (read-only)
                </Text>
                {inherited.map((b) => benefitRow(b, true))}
                {benefits.length > 0 && (
                  <Text className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide mt-3 mb-1">
                    This plan&apos;s own benefits
                  </Text>
                )}
              </>
            )}
            {benefits.map((b) => benefitRow(b, false))}
          </View>
        )}

        {/* The add / edit form, under the list — the web's layout. */}
        {showForm && canManage && (
          <View className="mt-5 border-t border-gray-100 dark:border-neutral-800 pt-5">
            <Text className="text-sm font-semibold text-gray-900 dark:text-white mb-3">
              {editingId != null ? "Edit benefit" : "New benefit"}
            </Text>

            <View className="flex-row flex-wrap justify-between" style={{ rowGap: 16 }}>
              <GridCell>
                <BenefitLabel text="Benefit type" />
                <SelectField
                  value={form.benefit_type}
                  options={BENEFIT_TYPES}
                  onSelect={(v) => applyForm(withBenefitType(form, v as BenefitType))}
                />
              </GridCell>

              <GridCell>
                <BenefitLabel
                  text="Value mode"
                  info="How this benefit's value is applied. Options are limited to what fits the benefit type: discounts reduce price, passes grant a count, access benefits are flags."
                />
                <SelectField
                  value={form.value_mode}
                  options={valueModeOptionsFor(form.benefit_type)}
                  onSelect={(v) => applyForm(withValueMode(form, v as BenefitValueMode))}
                />
              </GridCell>

              {valueModeHasValue(form.value_mode) && (
                <GridCell>
                  <BenefitLabel
                    text={valueLabelFor(form.value_mode)}
                    info={
                      form.value_mode === "count"
                        ? "How many passes the member gets each reset period. This count is itself the usage cap — there's no separate redemption limit."
                        : undefined
                    }
                  />
                  <TextField
                    value={valueText}
                    onChangeText={onValueText}
                    keyboardType={form.value_mode === "count" ? "number-pad" : "decimal-pad"}
                  />
                </GridCell>
              )}

              <GridCell>
                <BenefitLabel
                  text="Applies to"
                  info="Which items this benefit covers. Options are limited to what makes sense for the selected benefit type."
                />
                <SelectField
                  value={form.scope_type}
                  options={scopeOptionsFor(form.benefit_type)}
                  onSelect={(v) => applyForm(withScopeType(form, v as BenefitScopeType))}
                />
              </GridCell>

              {targetType && (
                <GridCell full>
                  <BenefitLabel
                    text={`Target ${targetType}s`}
                    info={`Tick one or more ${targetType}s this benefit applies to. Select none to apply to every ${targetType}.`}
                  />
                  {catalogLoading ? (
                    <Text className="text-xs text-gray-500 py-2">Loading {targetType}s…</Text>
                  ) : targetOptions.length === 0 ? (
                    <Text className="text-xs text-gray-500 py-2">No {targetType}s available.</Text>
                  ) : (
                    <>
                      <View className="border border-gray-200 dark:border-neutral-700 rounded-lg overflow-hidden">
                        <ScrollView
                          style={{ maxHeight: 160 }}
                          nestedScrollEnabled
                          keyboardShouldPersistTaps="handled"
                        >
                          {targetOptions.map((o, i) => (
                            <View
                              key={o.id}
                              className={`px-3 py-2 ${
                                i > 0 ? "border-t border-gray-100 dark:border-neutral-800" : ""
                              }`}
                            >
                              <CheckboxRow
                                checked={(form.scope_ids ?? []).includes(o.id)}
                                onToggle={() => setForm((f) => withTargetToggled(f, o.id))}
                                label={
                                  <View className="flex-row items-center">
                                    <Text
                                      className="flex-1 text-sm text-gray-700 dark:text-gray-200"
                                      numberOfLines={1}
                                    >
                                      {o.name}
                                    </Text>
                                    {!!o.locationName && (
                                      <Text className="text-[11px] text-gray-400 ml-1">
                                        — {o.locationName}
                                      </Text>
                                    )}
                                  </View>
                                }
                              />
                            </View>
                          ))}
                        </ScrollView>
                      </View>
                      <Text className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">
                        {targetSelectionSummary(form)}
                      </Text>
                    </>
                  )}
                </GridCell>
              )}

              {form.scope_type === "category" && (
                <GridCell>
                  <BenefitLabel text="Category" />
                  {categories.length > 0 ? (
                    <SelectField
                      value={form.scope_category ?? ""}
                      placeholder="Select a category…"
                      options={categories.map((c) => ({ label: c, value: c }))}
                      onSelect={(v) => setForm((f) => ({ ...f, scope_category: String(v) || null }))}
                    />
                  ) : (
                    <TextField
                      value={form.scope_category ?? ""}
                      onChangeText={(t) => setForm((f) => ({ ...f, scope_category: t || null }))}
                      placeholder="Category name"
                    />
                  )}
                </GridCell>
              )}

              {showsMaxRedemptions(form.value_mode) && (
                <GridCell>
                  <BenefitLabel
                    text="Max redemptions"
                    info="Cap on how many times this discount can be used. Leave empty for unlimited — the reset window only matters when a cap is set."
                  />
                  <TextField
                    value={maxText}
                    onChangeText={onMaxText}
                    placeholder="Unlimited"
                    keyboardType="number-pad"
                  />
                </GridCell>
              )}

              {showsPeriod(form) && (
                <GridCell>
                  <BenefitLabel
                    text="Resets"
                    info={
                      form.value_mode === "count"
                        ? "How often the pass count refills back to full."
                        : "How often the redemption cap above resets back to full."
                    }
                  />
                  <SelectField
                    value={normalizePeriod(form.period)}
                    options={PERIODS}
                    onSelect={(v) => setForm((f) => ({ ...f, period: v as BenefitPeriod }))}
                  />
                </GridCell>
              )}

              <GridCell>
                <BenefitLabel
                  text="Priority"
                  info="Higher priority benefits are applied first when multiple match a line."
                />
                <TextField value={priorityText} onChangeText={onPriorityText} keyboardType="number-pad" />
              </GridCell>

              <GridCell full>
                <BenefitLabel text="Label (optional)" />
                <TextField
                  value={form.label}
                  onChangeText={(t) => setForm((f) => ({ ...f, label: t }))}
                  placeholder="e.g. Member 15% off all packages"
                />
              </GridCell>

              <GridCell>
                <CheckboxWithInfo
                  label="Stackable with other benefits"
                  info="If off, this benefit will not combine with other discounts on the same line."
                  checked={form.is_stackable}
                  onToggle={() => setForm((f) => ({ ...f, is_stackable: !f.is_stackable }))}
                />
              </GridCell>

              <GridCell>
                <CheckboxWithInfo
                  label="Manual redemption only"
                  info="When enabled, this benefit is NOT auto-applied at checkout. Staff must redeem it manually. Use for birthday rewards, special staff discounts, etc."
                  checked={form.requires_manual_redemption}
                  onToggle={() =>
                    setForm((f) => ({ ...f, requires_manual_redemption: !f.requires_manual_redemption }))
                  }
                />
              </GridCell>

              <GridCell>
                <CheckboxRow
                  label="Active"
                  checked={form.is_active}
                  onToggle={() => setForm((f) => ({ ...f, is_active: !f.is_active }))}
                />
              </GridCell>
            </View>

            <View className="flex-row gap-2 justify-end mt-4">
              <Pressable
                onPress={closeForm}
                disabled={saving}
                className="px-4 py-2.5 rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 active:opacity-70"
                accessibilityRole="button"
              >
                <Text className="text-sm font-medium text-gray-700 dark:text-gray-200">Cancel</Text>
              </Pressable>
              <Pressable
                onPress={save}
                disabled={saving}
                className={`flex-row items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0644C7] ${
                  saving ? "opacity-60" : "active:opacity-90"
                }`}
                accessibilityRole="button"
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Feather name="save" size={15} color="#FFFFFF" />
                )}
                <Text className="text-sm font-semibold text-white">
                  {editingId != null ? "Update" : "Add"} benefit
                </Text>
              </Pressable>
            </View>
          </View>
        )}
      </ScrollView>

      {/* The web's footer: Add benefit on the left (hidden while the form is
          open), Done on the right — pinned under the scrolling content. */}
      <View className="px-5 py-3 border-t border-gray-100 dark:border-neutral-800 bg-gray-50 dark:bg-neutral-800/50 flex-row items-center justify-between gap-2">
        <View>
          {canManage && !showForm && (
            <Pressable
              onPress={() => openForm(EMPTY_BENEFIT_FORM, null)}
              className="flex-row items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0644C7] active:opacity-90"
              accessibilityRole="button"
            >
              <Feather name="plus" size={15} color="#FFFFFF" />
              <Text className="text-sm font-semibold text-white">Add benefit</Text>
            </Pressable>
          )}
        </View>
        <Pressable
          onPress={onClose}
          className="px-4 py-2.5 rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 active:opacity-70"
          accessibilityRole="button"
        >
          <Text className="text-sm font-medium text-gray-700 dark:text-gray-200">Done</Text>
        </Pressable>
      </View>
    </BottomSheet>
  );
}

export default MembershipPlans;

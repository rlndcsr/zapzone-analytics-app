import { Feather } from "@expo/vector-icons";
import { router } from "expo-router";
import { useColorScheme } from "nativewind";
import { type ComponentProps, useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BottomSheet } from "../../components/ui/BottomSheet";
import { DatePickerSheet } from "../../components/ui/DatePickerSheet";
import { SelectField, type SelectOption } from "../../components/ui/FormControls";
import { Pagination } from "../../components/ui/Pagination";
import { TimePickerSheet } from "../../components/ui/TimePickerSheet";
import { ViewToggle, type ViewMode } from "../../components/ui/ViewToggle";
import {
  DayOffCard,
  DayOffsTable,
  type DayOffRowActions,
} from "../../components/dayOffs/DayOffBlocks";
import { DayOffHistoryList } from "../../components/dayOffs/DayOffHistoryList";
import {
  describeBlockedPeriod,
  describeOperatingWindow,
  operatingWindowError,
} from "../../lib/dayOffClosure";
import { Toast, type ToastType } from "../../components/ui/Toast";
import { ApiError } from "../../lib/api";
import {
  blockFormError,
  blockFormErrors,
  blockPayload,
  blockUpdatedMessage,
  blockUpdatePayload,
  combinesWithPartners,
  olderPartnersOf,
  recordedRoleLabel,
  SCOPE_FIELD,
  windowFromSource,
  type BlockFormInput,
  type WindowChoice,
} from "../../lib/dayOffs/blockForm";
import { useTransientAlert } from "../../lib/hooks/useTransientAlert";
import { useDayOffs } from "../../lib/hooks/useDayOffs";
import { useLocationOptions } from "../../lib/hooks/useLocationOptions";
import { useActiveLocation } from "../../lib/location/activeLocationStore";
import { getCurrentUser, getToken } from "../../lib/session";
import { fetchAttractions } from "../../services/attractionsService";
import { fetchRooms } from "../../services/bookingsService";
import { fetchEvents } from "../../services/eventsService";
import { fetchPackages } from "../../services/packagesService";
import {
  bulkDeleteDayOffs,
  createDayOff,
  deleteDayOff,
  fetchDayOffs,
  updateDayOff,
  type BlockScope,
  type DayOff,
  type DayOffFilters,
} from "../../services/dayOffsService";

const PRIMARY = "#0644C7";

const PER_PAGE_OPTIONS = [5, 10, 25, 50];

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/* ----------------------------------------------------------- filter options -- */

type DateRange = "upcoming" | "all";
type TypeFilter = "all" | "recurring" | "one-time";
type SortBy = "date" | "created_at";
type SortOrder = "asc" | "desc";

const DATE_RANGE_OPTIONS: { label: string; value: DateRange }[] = [
  { label: "Upcoming only", value: "upcoming" },
  { label: "All dates", value: "all" },
];
const TYPE_OPTIONS: { label: string; value: TypeFilter }[] = [
  { label: "All", value: "all" },
  { label: "Every year", value: "recurring" },
  { label: "One time", value: "one-time" },
];
const SORT_BY_OPTIONS: { label: string; value: SortBy }[] = [
  { label: "Date", value: "date" },
  { label: "Created", value: "created_at" },
];
const SORT_ORDER_OPTIONS: { label: string; value: SortOrder }[] = [
  { label: "Ascending", value: "asc" },
  { label: "Descending", value: "desc" },
];

/** What a block applies to — one kind of item per block (web BlockingScope). */
type BlockingScope = BlockScope;
type ResourceOption = { id: number; name: string; category?: string | null };

/** Same five tiles, order and copy as the web block form's scope grid. */
const SCOPE_OPTIONS: {
  value: BlockingScope;
  title: string;
  sub: string;
  icon: ComponentProps<typeof Feather>["name"];
}[] = [
  { value: "location", title: "Entire location", sub: "Everything at this location", icon: "home" },
  { value: "packages", title: "Birthday packages", sub: "Choose packages", icon: "package" },
  { value: "rooms", title: "Rooms", sub: "Choose rooms / spaces", icon: "columns" },
  { value: "attractions", title: "Attractions", sub: "Choose one or more", icon: "grid" },
  { value: "events", title: "Events", sub: "Choose events", icon: "calendar" },
];

/** Which id list each scope requires the user to fill in. */
const SCOPE_REQUIRES: Record<
  BlockingScope,
  ("packages" | "rooms" | "attractions" | "events")[]
> = {
  location: [],
  packages: ["packages"],
  rooms: ["rooms"],
  attractions: ["attractions"],
  events: ["events"],
};

/** The picker's label — the web uses the scope tile's own name. */
const RESOURCE_LABEL = {
  packages: { title: "Birthday packages" },
  rooms: { title: "Rooms" },
  attractions: { title: "Attractions" },
  events: { title: "Events" },
} as const;

/* ------------------------------------------------------------------ dates -- */

/** Local date as YYYY-MM-DD. */
function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function prettyDate(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** "14:30" → "2:30 PM"; empty stays empty so the field shows its placeholder. */
function prettyTime(time: string): string {
  if (!time) return "";
  const [hStr, mStr] = time.split(":");
  const h = Number(hStr);
  const m = Number(mStr ?? 0);
  if (Number.isNaN(h) || Number.isNaN(m)) return time;
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

/** Grid cells for a month: leading nulls + YYYY-MM-DD day keys. */
function monthGridCells(viewMonth: Date): (string | null)[] {
  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const leading = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = Array.from({ length: leading }, () => null);
  for (let d = 1; d <= days; d += 1) cells.push(ymd(new Date(year, month, d)));
  return cells;
}

function isPastYmd(dateStr: string): boolean {
  return dateStr < ymd(new Date());
}

/* ------------------------------------------------------------- components -- */

/** Field label with the web's red required asterisk. */
function FieldLabel({
  children,
  required = false,
}: {
  children: string;
  required?: boolean;
}) {
  return (
    <Text className="text-sm font-medium text-gray-700 dark:text-gray-200 mb-2">
      {children}
      {required && <Text className="text-red-500"> *</Text>}
    </Text>
  );
}

/** An amber heads-up above the form (older-format or mixed-scope blocks). */
function Notice({ children }: { children: string }) {
  return (
    <View className="flex-row gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 mb-3 dark:border-amber-900/40 dark:bg-amber-900/20">
      <Feather name="alert-triangle" size={14} color="#B45309" style={{ marginTop: 2 }} />
      <Text className="flex-1 text-sm text-amber-900 dark:text-amber-200">{children}</Text>
    </View>
  );
}

/** The web's grey bordered panel that wraps a group of related fields. */
function SectionCard({ children }: { children: React.ReactNode }) {
  return (
    <View className="rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800/40 p-4 mb-4">
      {children}
    </View>
  );
}

/**
 * The web's LocationSelector rendered as a two-column card grid — the picker is
 * inline in the form (not a separate sheet) so it matches the web modal.
 */
function LocationGrid({
  locations,
  selectedId,
  onSelect,
}: {
  locations: { id: number; name: string }[];
  selectedId: number | null;
  onSelect: (id: number) => void;
}) {
  return (
    <>
      <View className="flex-row items-center gap-1.5 mb-2">
        <Feather name="map-pin" size={13} color="#6B7280" />
        <Text className="text-xs font-medium text-gray-500 dark:text-gray-400">
          Select Location
        </Text>
      </View>
      <View className="flex-row flex-wrap -mx-1">
        {locations.map((loc) => {
          const active = selectedId === loc.id;
          return (
            <View key={loc.id} className="w-1/2 px-1 mb-2">
              <Pressable
                onPress={() => onSelect(loc.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                className={`flex-row items-center gap-2 rounded-xl border p-2.5 ${
                  active
                    ? "border-[#0644C7] bg-blue-50 dark:bg-blue-900/20"
                    : "border-gray-200 dark:border-neutral-700"
                }`}
              >
                <View
                  className={`w-8 h-8 rounded-lg items-center justify-center ${
                    active ? "bg-[#0644C7]" : "bg-blue-50 dark:bg-blue-900/20"
                  }`}
                >
                  <Feather
                    name="user"
                    size={15}
                    color={active ? "#FFFFFF" : PRIMARY}
                  />
                </View>
                <Text
                  className={`flex-1 text-xs font-semibold ${
                    active
                      ? "text-[#0644C7]"
                      : "text-gray-800 dark:text-gray-100"
                  }`}
                  numberOfLines={1}
                >
                  {loc.name}
                </Text>
                {active && (
                  <Feather name="check-circle" size={14} color={PRIMARY} />
                )}
              </Pressable>
            </View>
          );
        })}
      </View>
    </>
  );
}

/** Inline field error, as under each web form field. */
function FieldError({ message }: { message?: string | null }) {
  if (!message) return null;
  return <Text className="mt-1 text-xs text-red-600 dark:text-red-400">{message}</Text>;
}

/** Small bordered quick-pick button (web "Select all" / "Clear"). */
function MiniButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      className="rounded-md border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2 py-1 active:bg-gray-50 dark:active:bg-neutral-800"
    >
      <Text className="text-xs text-gray-700 dark:text-gray-200">{label}</Text>
    </Pressable>
  );
}

/**
 * The web block form's item picker: "{Kind} * (n chosen)" with All Birthday
 * packages / Select all / Clear, a scrolling checklist with each item's
 * category on the right, and a note when chosen items are no longer active.
 */
function ResourceChecklist({
  kind,
  options,
  selectedIds,
  loading,
  error,
  onToggle,
  onSetItems,
}: {
  kind: keyof typeof RESOURCE_LABEL;
  options: ResourceOption[];
  selectedIds: Set<number>;
  loading: boolean;
  error?: string;
  onToggle: (id: number) => void;
  onSetItems: (ids: number[]) => void;
}) {
  const label = RESOURCE_LABEL[kind];
  const chosen = [...selectedIds];
  const birthdayIds =
    kind === "packages"
      ? options
          .filter((item) => (item.category ?? "").toLowerCase().includes("birthday"))
          .map((item) => item.id)
      : [];
  const hasInactive =
    !loading && options.length > 0 && chosen.some((id) => !options.some((o) => o.id === id));
  return (
    <View className="mt-3">
      <View className="flex-row flex-wrap items-center justify-between gap-2 mb-2">
        <Text className="text-xs font-medium text-gray-700 dark:text-gray-200">
          {label.title}
          <Text className="text-red-500"> *</Text>
          {chosen.length > 0 && (
            <Text className="text-gray-500 dark:text-gray-400">{` (${chosen.length} chosen)`}</Text>
          )}
        </Text>
        <View className="flex-row flex-wrap gap-1">
          {birthdayIds.length > 0 && (
            <MiniButton
              label="All Birthday packages"
              onPress={() => onSetItems([...chosen, ...birthdayIds])}
            />
          )}
          {options.length > 0 && (
            <MiniButton label="Select all" onPress={() => onSetItems(options.map((o) => o.id))} />
          )}
          {chosen.length > 0 && <MiniButton label="Clear" onPress={() => onSetItems([])} />}
        </View>
      </View>
      {loading ? (
        <Text className="text-sm text-gray-500 dark:text-gray-400">Loading…</Text>
      ) : options.length === 0 ? (
        <Text className="text-sm text-gray-500 dark:text-gray-400">
          Nothing to choose at this location.
        </Text>
      ) : (
        // max-h mirrors the web's `max-h-44 overflow-y-auto` scroll box.
        <View className="rounded-lg border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 overflow-hidden">
          <ScrollView style={{ maxHeight: 176 }} nestedScrollEnabled showsVerticalScrollIndicator>
            {options.map((option, idx) => {
              const checked = selectedIds.has(option.id);
              return (
                <Pressable
                  key={option.id}
                  onPress={() => onToggle(option.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  className={`flex-row items-center gap-2 px-3 py-2.5 active:bg-gray-50 dark:active:bg-neutral-800 ${
                    idx > 0 ? "border-t border-gray-100 dark:border-neutral-800" : ""
                  }`}
                >
                  <Feather
                    name={checked ? "check-square" : "square"}
                    size={16}
                    color={checked ? PRIMARY : "#9CA3AF"}
                  />
                  <Text className="flex-1 text-sm text-gray-800 dark:text-gray-100" numberOfLines={1}>
                    {option.name}
                  </Text>
                  {!!option.category && (
                    <Text className="text-xs text-gray-400 dark:text-gray-500" numberOfLines={1}>
                      {option.category}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}
      {hasInactive && (
        <Text className="mt-1 text-xs text-amber-700 dark:text-amber-400">
          Some chosen items are no longer active at this location; they stay on the block until you clear them.
        </Text>
      )}
      <FieldError message={error} />
    </View>
  );
}

/** The web's "Recorded as" panel: who the save is recorded under. */
function RecordedAsCard({
  name,
  role,
  originallySetBy,
}: {
  name: string;
  role: string;
  originallySetBy?: string | null;
}) {
  return (
    <View className="flex-row items-start gap-2 rounded-lg border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800/40 px-3 py-2 mb-4">
      <Feather name="shield" size={15} color="#4B5563" style={{ marginTop: 2 }} />
      <View className="flex-1">
        <Text className="text-sm text-gray-700 dark:text-gray-200">
          Recorded as{" "}
          <Text className="font-semibold text-gray-900 dark:text-white">{name}</Text>
          {!!role && <Text className="text-gray-500 dark:text-gray-400">{` · ${role}`}</Text>}
        </Text>
        {!!originallySetBy && (
          <Text className="text-xs text-gray-500 dark:text-gray-400">
            Originally set by {originallySetBy}
          </Text>
        )}
      </View>
    </View>
  );
}

/** Tappable read-only field that opens a picker sheet, with an optional clear. */
function PickerField({
  icon,
  value,
  placeholder,
  onPress,
  onClear,
}: {
  icon: ComponentProps<typeof Feather>["name"];
  value: string;
  placeholder: string;
  onPress: () => void;
  onClear?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      className="flex-row items-center gap-2 bg-white dark:bg-neutral-900 px-3.5 py-3 rounded-xl border border-gray-200 dark:border-neutral-700"
    >
      <Text
        className={`flex-1 text-sm ${
          value
            ? "text-gray-900 dark:text-white"
            : "text-gray-400 dark:text-gray-500"
        }`}
        numberOfLines={1}
      >
        {value || placeholder}
      </Text>
      {value && onClear ? (
        <Pressable onPress={onClear} hitSlop={10} accessibilityLabel="Clear">
          <Feather name="x" size={16} color="#9CA3AF" />
        </Pressable>
      ) : (
        <Feather name={icon} size={16} color="#9CA3AF" />
      )}
    </Pressable>
  );
}

const WINDOW_OPTIONS: {
  value: WindowChoice;
  title: string;
  sub: string;
  icon: ComponentProps<typeof Feather>["name"];
}[] = [
  { value: "full_day", title: "Closed all day", sub: "Full-day closure", icon: "sun" },
  {
    value: "operating_window",
    title: "Open for set hours",
    sub: "One continuous window; blocked outside it",
    icon: "clock",
  },
];

/**
 * "When" (web AvailabilityBlockForm): closed all day, or open only between
 * Opens at and Closes at — one window, blocked outside it — with the hours and
 * what they leave blocked in plain English beneath, or why it cannot be saved.
 */
function WindowFields({
  choice,
  opensAt,
  closesAt,
  onChoose,
  onPickOpens,
  onPickCloses,
  onClearOpens,
  onClearCloses,
  errors,
}: {
  errors?: Record<string, string>;
  choice: WindowChoice | null;
  opensAt: string;
  closesAt: string;
  onChoose: (choice: WindowChoice) => void;
  onPickOpens: () => void;
  onPickCloses: () => void;
  onClearOpens: () => void;
  onClearCloses: () => void;
}) {
  const problem = choice === "operating_window" ? operatingWindowError(opensAt, closesAt) : null;
  // The web's plain-English preview under "When".
  const preview =
    choice === "full_day"
      ? "Closed all day — nothing can be booked online."
      : choice === "operating_window" && !problem
        ? `${describeOperatingWindow(opensAt, closesAt)}. ${describeBlockedPeriod(opensAt, closesAt)}.`
        : null;
  return (
    <>
      <View className="gap-2 mb-1">
        {WINDOW_OPTIONS.map((opt) => {
          const active = choice === opt.value;
          return (
            <Pressable
              key={opt.value}
              onPress={() => onChoose(opt.value)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              className={`flex-row items-start gap-2 rounded-xl border-2 p-3 ${
                active
                  ? "border-[#0644C7] bg-blue-50 dark:bg-blue-900/20"
                  : "border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
              }`}
            >
              <Feather name={opt.icon} size={16} color={active ? PRIMARY : "#6B7280"} />
              <View className="flex-1">
                <Text className="text-sm font-medium text-gray-900 dark:text-white">{opt.title}</Text>
                <Text className="text-[11px] text-gray-500 dark:text-gray-400">{opt.sub}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      {choice === "operating_window" && (
        <View className="flex-row gap-3 mt-2">
          <View className="flex-1">
            <Text className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
              Opens at
            </Text>
            <PickerField
              icon="clock"
              value={prettyTime(opensAt)}
              placeholder="--:-- --"
              onPress={onPickOpens}
              onClear={onClearOpens}
            />
            <Text className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">
              Leave blank to open at the usual time.
            </Text>
          </View>
          <View className="flex-1">
            <Text className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
              Closes at
            </Text>
            <PickerField
              icon="clock"
              value={prettyTime(closesAt)}
              placeholder="--:-- --"
              onPress={onPickCloses}
              onClear={onClearCloses}
            />
            {/* Web Special Days form (zappoint 0ae3e2f, 24058fa, cea8810). */}
            <Text className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">
              Leave blank to close at the usual time. 12:00 AM means midnight; to close at midnight or later, also fill in Opens at.
            </Text>
            <Text className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">
              For packages, a later close than usual adds bookable times when these hours start before the package’s usual close. A package that usually closes by midnight stops at midnight. With Entire location this applies to every package; choose Birthday packages to limit it.
            </Text>
          </View>
        </View>
      )}
      <FieldError message={errors?.block_type} />
      {choice === "operating_window" && problem && (opensAt || closesAt || errors?.opens_at) ? (
        <Text className="text-xs text-red-600 dark:text-red-400 mt-2">{problem}</Text>
      ) : null}
      <FieldError message={errors?.closes_at} />
      {preview && (
        <View className="flex-row items-start gap-1.5 mt-2">
          <Feather name="check-circle" size={13} color="#6B7280" style={{ marginTop: 1 }} />
          <Text className="flex-1 text-xs text-gray-600 dark:text-gray-400">{preview}</Text>
        </View>
      )}
    </>
  );
}

/** Required group/event name and reason (web block form). */
function GroupAndReasonFields({
  groupName,
  reason,
  onGroupName,
  onReason,
  errors,
}: {
  groupName: string;
  reason: string;
  onGroupName: (text: string) => void;
  onReason: (text: string) => void;
  errors?: Record<string, string>;
}) {
  const input =
    "rounded-xl border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-3 text-sm text-gray-900 dark:text-white";
  return (
    <>
      <FieldLabel required>Group or event name</FieldLabel>
      <TextInput
        value={groupName}
        onChangeText={onGroupName}
        maxLength={150}
        placeholder="e.g. Acme Corp holiday party"
        placeholderTextColor="#9CA3AF"
        className={input}
      />
      <FieldError message={errors?.group_name} />
      <View className="mb-4" />
      <FieldLabel required>Reason</FieldLabel>
      <TextInput
        value={reason}
        onChangeText={onReason}
        maxLength={255}
        placeholder="e.g. Private buyout, maintenance, holiday"
        placeholderTextColor="#9CA3AF"
        className={input}
      />
      <FieldError message={errors?.reason} />
    </>
  );
}

/** The web's six-tile "What should be blocked?" grid. */
function ScopeGrid({
  scope,
  onChange,
}: {
  scope: BlockingScope | null;
  onChange: (scope: BlockingScope) => void;
}) {
  return (
    <View className="flex-row flex-wrap -mx-1 mb-1">
      {SCOPE_OPTIONS.map((opt) => {
        const active = scope === opt.value;
        return (
          <View key={opt.value} className="w-1/2 px-1 mb-2">
            <Pressable
              onPress={() => onChange(opt.value)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              className={`flex-row items-start gap-2 rounded-xl border-2 p-3 ${
                active
                  ? "border-[#0644C7] bg-blue-50 dark:bg-blue-900/20"
                  : "border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
              }`}
            >
              <Feather
                name={opt.icon}
                size={18}
                color={active ? PRIMARY : "#6B7280"}
              />
              <View className="flex-1">
                <Text
                  className={`text-sm font-medium ${
                    active ? "text-[#0644C7]" : "text-gray-900 dark:text-white"
                  }`}
                >
                  {opt.title}
                </Text>
                <Text className="text-[11px] text-gray-500 dark:text-gray-400">
                  {opt.sub}
                </Text>
              </View>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

/* --------------------------------------------------------------- form types -- */

/** The four selectable resource kinds, keyed the same way in state and payload. */
type ResourceKind = "packages" | "rooms" | "attractions" | "events";

type SelectionState = Record<ResourceKind, Set<number>>;

const emptySelection = (): SelectionState => ({
  packages: new Set<number>(),
  rooms: new Set<number>(),
  attractions: new Set<number>(),
  events: new Set<number>(),
});

type FormState = {
  id: number | null;
  /** YYYY-MM-DD; empty until the user picks one (required, like the web). */
  date: string;
  reason: string;
  groupName: string;
  locationId: number | null;
  isRecurring: boolean;
  /** Closed all day, or open only between opensAt and closesAt; null until chosen. */
  windowChoice: WindowChoice | null;
  opensAt: string;
  closesAt: string;
  /** Null until chosen, or for an older block that covered more than one kind. */
  scope: BlockingScope | null;
  selection: SelectionState;
  /** The block being edited, for the older-format and mixed-scope notices. */
  source: DayOff | null;
  /** Web "Copy to another date": a new block pre-filled from another one. */
  copy: boolean;
  /** Other older-format blocks for the same day; the server merges them in on save. */
  partners: DayOff[];
};

const emptyForm = (locationId: number | null): FormState => ({
  copy: false,
  partners: [],
  id: null,
  date: "",
  reason: "",
  groupName: "",
  locationId,
  isRecurring: false,
  windowChoice: null,
  opensAt: "",
  closesAt: "",
  scope: "location",
  selection: emptySelection(),
  source: null,
});

/** The form in the shape the shared block rules check and send (lib/dayOffs/blockForm). */
const blockInput = (
  f: Pick<FormState, "locationId" | "windowChoice" | "opensAt" | "closesAt" | "scope" | "selection" | "groupName" | "reason" | "isRecurring">,
): BlockFormInput => ({
  locationId: f.locationId,
  windowChoice: f.windowChoice,
  opensAt: f.opensAt,
  closesAt: f.closesAt,
  scope: f.scope,
  selected: {
    packages: [...f.selection.packages],
    rooms: [...f.selection.rooms],
    attractions: [...f.selection.attractions],
    events: [...f.selection.events],
  },
  groupName: f.groupName,
  reason: f.reason,
  isRecurring: f.isRecurring,
});

/* ------------------------------------------------------------------ screen -- */

const DayOffs = () => {
  const insets = useSafeAreaInsets();
  const { colorScheme } = useColorScheme();
  const headerIcon = colorScheme === "dark" ? "#FFFFFF" : "#111827";

  const currentUser = getCurrentUser();
  const role = currentUser?.role;
  const isCompanyAdmin = role === "company_admin";
  const canManage = isCompanyAdmin || role === "location_manager";
  const ownLocationId = currentUser?.location_id ?? null;

  // Filters. The location filter starts on, and follows, the global workspace
  // location (the web sends it with the list); the Filters sheet can still
  // change it. It is the default, so it isn't counted as an applied filter.
  const activeLocation = useActiveLocation();
  const defaultLocationFilter: number | null =
    isCompanyAdmin && activeLocation.id !== "all" ? activeLocation.id : null;
  const [locationFilter, setLocationFilter] = useState<number | null>(
    defaultLocationFilter,
  );
  useEffect(() => {
    setLocationFilter(defaultLocationFilter);
  }, [defaultLocationFilter]);
  const [dateRange, setDateRange] = useState<DateRange>("upcoming");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [sortBy, setSortBy] = useState<SortBy>("date");
  const [sortOrder, setSortOrder] = useState<SortOrder>("asc");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [sheet, setSheet] = useState<
    | null
    | "filters"
    | "form"
    | "formDate"
    | "formCloses"
    | "formOpens"
    | "bulk"
    | "bulkCloses"
    | "bulkOpens"
    | "history"
  >(null);
  // The block whose history is open; null shows every block's changes.
  const [historyFor, setHistoryFor] = useState<DayOff | null>(null);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(5);
  const [refreshing, setRefreshing] = useState(false);
  const [form, setForm] = useState<FormState>(() => emptyForm(ownLocationId));
  const [saving, setSaving] = useState(false);
  // The web form's inline field errors and the server's message, shown in the sheet.
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [formServerError, setFormServerError] = useState<string | null>(null);
  const [toast, showToast] = useTransientAlert<{ message: string; type: ToastType }>();

  // Web page tabs: the blocks list, or every block's change history.
  const [tab, setTab] = useState<"blocks" | "history">("blocks");
  // Cards first, as on the web page; the toggle is the shared Table / Cards one.
  const [viewMode, setViewMode] = useState<ViewMode>("cards");

  // Selection mode
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  // Bulk add
  const [bulkDates, setBulkDates] = useState<Set<string>>(new Set());
  const [bulkMonth, setBulkMonth] = useState<Date>(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), 1);
  });
  const [bulkReason, setBulkReason] = useState("");
  const [bulkGroupName, setBulkGroupName] = useState("");
  const [bulkIsRecurring, setBulkIsRecurring] = useState(false);
  const [bulkWindowChoice, setBulkWindowChoice] = useState<WindowChoice | null>(null);
  const [bulkOpensAt, setBulkOpensAt] = useState("");
  const [bulkClosesAt, setBulkClosesAt] = useState("");
  const [bulkLocationId, setBulkLocationId] = useState<number | null>(
    ownLocationId,
  );
  const [bulkCreating, setBulkCreating] = useState(false);
  // "What should be blocked?" scope + selectable resources for the location.
  const [bulkScope, setBulkScope] = useState<BlockingScope | null>("location");
  const [bulkSelection, setBulkSelection] =
    useState<SelectionState>(emptySelection);
  const [resources, setResources] = useState<
    Record<ResourceKind, ResourceOption[]>
  >({ packages: [], rooms: [], attractions: [], events: [] });
  const [loadingResources, setLoadingResources] = useState(false);

  const { locations } = useLocationOptions();

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 400);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [
    locationFilter,
    dateRange,
    typeFilter,
    sortBy,
    sortOrder,
    debouncedSearch,
    perPage,
  ]);

  const filters = useMemo<DayOffFilters>(
    () => ({
      search: debouncedSearch || undefined,
      locationId:
        isCompanyAdmin && locationFilter != null ? locationFilter : undefined,
      upcomingOnly: dateRange === "upcoming",
      isRecurring: typeFilter === "all" ? undefined : typeFilter === "recurring",
      sortBy,
      sortOrder,
    }),
    [
      debouncedSearch,
      isCompanyAdmin,
      locationFilter,
      dateRange,
      typeFilter,
      sortBy,
      sortOrder,
    ],
  );

  const { dayOffs, total, loading, error, refetch } = useDayOffs({
    filters,
    page,
    perPage,
  });

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      setRefreshing(false);
    }
  }, [refetch]);

  /* ---- single create / edit ---- */

  const openCreate = useCallback(() => {
    // Company admins start on the filtered location (or the first one), the
    // same default the web modal opens with — so the resource lists load
    // straight away instead of waiting on a location tap.
    setForm(
      emptyForm(
        isCompanyAdmin
          ? (locationFilter ?? locations[0]?.id ?? null)
          : ownLocationId,
      ),
    );
    setFormErrors({});
    setFormServerError(null);
    setSheet("form");
  }, [isCompanyAdmin, ownLocationId, locationFilter, locations]);

  /**
   * Edit fills the form from the block; Copy (web "Copy to another date") fills
   * it the same way but as a new block with no date, so it saves as a create.
   */
  const fillFromBlock = useCallback((d: DayOff, copy: boolean, partners: DayOff[]) => {
    // The web's windowFromSource: an older "Closed until 3:00 PM" starts as open
    // from 3:00 PM (combined with its same-day partner when there is one).
    const initialWindow = windowFromSource(d, partners);
    setFormErrors({});
    setFormServerError(null);
    setForm({
      id: copy ? null : d.id,
      copy,
      partners: copy ? [] : partners,
      date: copy ? "" : d.date || ymd(new Date()),
      reason: d.reason ?? "",
      groupName: d.groupName ?? "",
      locationId: d.locationId,
      isRecurring: d.isRecurring,
      windowChoice: initialWindow.choice,
      opensAt: initialWindow.opensAt,
      closesAt: initialWindow.closesAt,
      // A block that covered more than one kind keeps only the kind chosen now.
      scope: d.scope === "mixed" ? null : d.scope,
      // The edit-only notices (older format, mixed scope, set by) read `source`.
      source: copy ? null : d,
      selection: {
        packages: new Set(d.packageIds),
        rooms: new Set(d.roomIds),
        attractions: new Set(d.attractionIds),
        events: new Set(d.eventIds),
      },
    });
    setSheet("form");
  }, []);

  /**
   * The web's openEdit: an older-format block first looks up the other older
   * blocks for that day, which the server merges into it on save.
   */
  const openEdit = useCallback(
    async (d: DayOff) => {
      if (d.blockType !== "legacy_closure") {
        fillFromBlock(d, false, []);
        return;
      }
      const day = d.date.split("T")[0];
      let candidates: DayOff[] = dayOffs;
      const token = getToken();
      if (token) {
        try {
          const sameDay = await fetchDayOffs(
            token,
            {
              locationId: d.locationId ?? undefined,
              startDate: day,
              endDate: day,
              sortBy: "date",
              sortOrder: "asc",
            },
            1,
            100,
          );
          candidates = [...sameDay.dayOffs, ...dayOffs];
        } catch {
          candidates = dayOffs;
        }
      }
      fillFromBlock(d, false, olderPartnersOf(d, candidates));
    },
    [dayOffs, fillFromBlock],
  );
  const openCopy = useCallback((d: DayOff) => fillFromBlock(d, true, []), [fillFromBlock]);

  const confirmDelete = useCallback(
    (d: DayOff) => {
      Alert.alert(
        "Remove block",
        `Remove the block on ${prettyDate(d.date)}${d.groupName ? ` for ${d.groupName}` : ""}? Online booking reopens for that time. The removal is recorded permanently.`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Remove",
            style: "destructive",
            onPress: async () => {
              try {
                await deleteDayOff(getToken() ?? "", d.id);
                refetch();
              } catch (err) {
                Alert.alert(
                  "Delete failed",
                  err instanceof Error ? err.message : "Could not remove this block.",
                );
              }
            },
          },
        ],
      );
    },
    [refetch],
  );

  /** The web form's submit: inline field errors, then save with the web's messages. */
  const saveForm = useCallback(async () => {
    if (saving) return;
    setFormServerError(null);
    const input = blockInput(form);
    const editing = form.id != null;
    // An existing yearly Feb 29 block may stay on its own date (web validate).
    const keepsOwnLeapDay =
      editing && !!form.source?.isRecurring && (form.source.date ?? "").split("T")[0] === form.date;
    const found = blockFormErrors(input, form.date ? [form.date] : [], { keepsOwnLeapDay });
    setFormErrors(found);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    try {
      if (editing) {
        // The web drops location_id from an edit: a block keeps its location.
        const result = await updateDayOff(
          getToken() ?? "",
          form.id as number,
          blockUpdatePayload(input, form.date),
        );
        const { message, type } = blockUpdatedMessage(result.message, result.mergedIds.length);
        showToast({ message, type });
      } else {
        await createDayOff(getToken() ?? "", blockPayload(input, form.date));
        showToast({ message: "Block saved.", type: "success" });
      }
      setSheet(null);
      refetch();
    } catch (err) {
      const fields: Record<string, string> = {};
      if (err instanceof ApiError) {
        Object.entries(err.fieldErrors ?? {}).forEach(([key, messages]) => {
          if (Array.isArray(messages) && messages[0]) fields[key] = messages[0];
        });
      }
      setFormErrors(fields);
      setFormServerError(err instanceof Error && err.message ? err.message : "Could not save this block.");
    } finally {
      setSaving(false);
    }
  }, [form, saving, refetch, showToast]);

  const rowActions = useMemo<DayOffRowActions>(
    () => ({
      onEdit: openEdit,
      onCopy: openCopy,
      onHistory: (d) => {
        setHistoryFor(d);
        setSheet("history");
      },
      onDelete: confirmDelete,
    }),
    [openEdit, openCopy, confirmDelete],
  );

  /* ---- selection mode ---- */

  const toggleSelectionMode = useCallback(() => {
    setSelectionMode((m) => !m);
    setSelectedIds(new Set());
  }, []);

  const toggleSelect = useCallback((id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const allSelected = dayOffs.length > 0 && selectedIds.size === dayOffs.length;
  const toggleSelectAll = useCallback(() => {
    setSelectedIds((prev) =>
      prev.size === dayOffs.length ? new Set() : new Set(dayOffs.map((d) => d.id)),
    );
  }, [dayOffs]);

  const confirmBulkDelete = useCallback(() => {
    if (selectedIds.size === 0) return;
    const ids = [...selectedIds];
    Alert.alert(
      "Remove blocks",
      `Remove ${ids.length} block${ids.length === 1 ? "" : "s"}? Each removal is recorded permanently.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            try {
              await bulkDeleteDayOffs(getToken() ?? "", ids);
              setSelectionMode(false);
              setSelectedIds(new Set());
              refetch();
            } catch (err) {
              Alert.alert(
                "Delete failed",
                err instanceof Error ? err.message : "Could not remove the selected blocks.",
              );
            }
          },
        },
      ],
    );
  }, [selectedIds, refetch]);

  /* ---- bulk add ---- */

  const openBulk = useCallback(() => {
    const n = new Date();
    setBulkMonth(new Date(n.getFullYear(), n.getMonth(), 1));
    setBulkDates(new Set());
    setBulkReason("");
    setBulkGroupName("");
    setBulkIsRecurring(false);
    setBulkWindowChoice(null);
    setBulkOpensAt("");
    setBulkClosesAt("");
    setBulkScope("location");
    setBulkSelection(emptySelection());
    // Admins start on the list's location (the global one by default), as the
    // single-day form does.
    setBulkLocationId(
      isCompanyAdmin ? (locationFilter ?? locations[0]?.id ?? null) : ownLocationId,
    );
    setSheet("bulk");
  }, [isCompanyAdmin, ownLocationId, locations, locationFilter]);

  // Load packages, spaces, attractions and events for the "What should be
  // blocked?" scope selector whenever the create/edit form OR the bulk sheet is
  // open (and on location change). Mirrors the web's four-way Promise.all;
  // reuses the existing mobile services — no backend change. Selections are
  // cleared by the location pickers (not here) so an edit's pre-selected ids
  // survive the initial load. Nested picker sheets ("formDate", "formTimeStart",
  // …) keep the form's location so the lists aren't dropped and refetched.
  const inFormFlow = sheet != null && sheet.startsWith("form");
  const inBulkFlow = sheet != null && sheet.startsWith("bulk");
  const resourceLocationId = inFormFlow
    ? form.locationId
    : inBulkFlow
      ? bulkLocationId
      : null;
  const userId = currentUser?.id;
  useEffect(() => {
    if (resourceLocationId == null) return;
    const token = getToken();
    if (!token) return;
    const controller = new AbortController();
    setLoadingResources(true);
    Promise.all([
      fetchPackages({
        token,
        userId,
        locationId: resourceLocationId,
        signal: controller.signal,
      }).catch(() => []),
      fetchRooms(token, resourceLocationId).catch(() => []),
      // The attractions/events endpoints scope by user, so they need an id.
      userId == null
        ? Promise.resolve([])
        : fetchAttractions({
            token,
            userId,
            locationId: resourceLocationId,
            isActive: true,
            signal: controller.signal,
          }).catch(() => []),
      userId == null
        ? Promise.resolve([])
        : fetchEvents({
            token,
            userId,
            locationId: resourceLocationId,
            signal: controller.signal,
          }).catch(() => []),
    ])
      .then(([pkgs, rooms, attractions, events]) => {
        if (controller.signal.aborted) return;
        setResources({
          // The mobile packages endpoint has no is_active filter, so drop
          // inactive rows here to match the web's `is_active: true` query.
          packages: pkgs
            .filter((p) => p.status === "active")
            .map((p) => ({ id: p.id, name: p.name, category: p.category || null })),
          rooms: rooms.map((r) => ({ id: r.id, name: r.name })),
          attractions: attractions.map((a) => ({ id: a.id, name: a.name })),
          events: events
            .filter((e) => e.status === "active")
            .map((e) => ({ id: e.id, name: e.name })),
        });
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingResources(false);
      });
    return () => controller.abort();
  }, [resourceLocationId, userId]);

  const toggleBulkDate = useCallback((key: string) => {
    setBulkDates((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const bulkCells = useMemo(() => monthGridCells(bulkMonth), [bulkMonth]);

  /** Flip one id inside one resource kind of a SelectionState. */
  const toggleIn = (
    selection: SelectionState,
    kind: ResourceKind,
    id: number,
  ): SelectionState => {
    const next = new Set(selection[kind]);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return { ...selection, [kind]: next };
  };

  const toggleFormResource = useCallback((kind: ResourceKind, id: number) => {
    setForm((f) => ({ ...f, selection: toggleIn(f.selection, kind, id) }));
  }, []);

  const toggleBulkResource = useCallback((kind: ResourceKind, id: number) => {
    setBulkSelection((prev) => toggleIn(prev, kind, id));
  }, []);

  /** Web setItems: replace one kind's choices (Select all / Clear / All Birthday packages). */
  const setFormResources = useCallback((kind: ResourceKind, ids: number[]) => {
    setForm((f) => ({ ...f, selection: { ...f.selection, [kind]: new Set(ids) } }));
  }, []);

  const setBulkResources = useCallback((kind: ResourceKind, ids: number[]) => {
    setBulkSelection((prev) => ({ ...prev, [kind]: new Set(ids) }));
  }, []);

  const bulkCreate = useCallback(async () => {
    if (bulkCreating) return;
    const input = blockInput({
      locationId: bulkLocationId,
      windowChoice: bulkWindowChoice,
      opensAt: bulkOpensAt,
      closesAt: bulkClosesAt,
      scope: bulkScope,
      selection: bulkSelection,
      groupName: bulkGroupName,
      reason: bulkReason,
      isRecurring: bulkIsRecurring,
    });
    const dates = [...bulkDates].sort();
    const problem = blockFormError(input, dates);
    if (problem) {
      Alert.alert("Check the block", problem);
      return;
    }

    setBulkCreating(true);
    const failures: { date: string; message: string }[] = [];
    // The web bulk-add loops createDayOff per selected date (no batch endpoint)
    // and tolerates partial failures — mirror that exactly.
    for (const date of dates) {
      try {
        await createDayOff(getToken() ?? "", blockPayload(input, date));
      } catch (err) {
        failures.push({
          date,
          message: err instanceof Error && err.message ? err.message : "Could not save this date.",
        });
      }
    }
    setBulkCreating(false);
    refetch();
    const created = dates.length - failures.length;
    if (failures.length === 0) {
      setSheet(null);
      Alert.alert("Bulk add complete", `Blocked ${created} date${created === 1 ? "" : "s"}.`);
      return;
    }
    // Web parity: the dates that did not save stay selected, with why.
    setBulkDates(new Set(failures.map((f) => f.date)));
    Alert.alert(
      created > 0 ? "Some dates were not saved" : "None of the dates were saved",
      `${created > 0 ? `Blocked ${created} date${created === 1 ? "" : "s"}. The dates still selected were not saved.\n\n` : ""}${failures
        .map((f) => `${prettyDate(f.date)}: ${f.message}`)
        .join("\n")}`,
    );
  }, [
    bulkCreating,
    bulkLocationId,
    bulkDates,
    bulkScope,
    bulkSelection,
    bulkWindowChoice,
    bulkOpensAt,
    bulkClosesAt,
    bulkGroupName,
    bulkReason,
    bulkIsRecurring,
    refetch,
  ]);

  /* ---- filters ---- */

  const clearFilters = useCallback(() => {
    setDateRange("upcoming");
    setTypeFilter("all");
    setSortBy("date");
    setSortOrder("asc");
    setLocationFilter(defaultLocationFilter);
    setSearch("");
    setDebouncedSearch("");
    setPage(1);
  }, [defaultLocationFilter]);

  const hasActiveFilters =
    dateRange !== "upcoming" ||
    typeFilter !== "all" ||
    sortBy !== "date" ||
    sortOrder !== "asc" ||
    locationFilter !== defaultLocationFilter ||
    search.trim() !== "";

  /** Non-default filters — drives the "Filters (N)" pill badge. Search isn't
   *  counted: it has its own visible field above the pill. */
  const activeFilterCount =
    (dateRange !== "upcoming" ? 1 : 0) +
    (typeFilter !== "all" ? 1 : 0) +
    (sortBy !== "date" ? 1 : 0) +
    (sortOrder !== "asc" ? 1 : 0) +
    (locationFilter !== defaultLocationFilter ? 1 : 0);

  /** Location options for the filter panel ("All Locations" + each location). */
  const locationFilterOptions: SelectOption[] = [
    { label: "All Locations", value: 0 },
    ...locations.map((l) => ({ label: l.name, value: l.id })),
  ];

  /** Which resource checklists the current scope needs, in the web's order. */
  const formResourceKinds = form.scope ? SCOPE_REQUIRES[form.scope] : [];
  const bulkResourceKinds = bulkScope ? SCOPE_REQUIRES[bulkScope] : [];
  // Saves are recorded against the signed-in employee (web "Recorded as").
  const recordedAs =
    [currentUser?.first_name, currentUser?.last_name].filter(Boolean).join(" ") ||
    currentUser?.email ||
    "you";

  // Editing an existing past-dated day off must keep that date reachable, so the
  // calendar's floor is the earlier of today and the date already on the record.
  const formMinDate =
    form.date && form.date < ymd(new Date()) ? form.date : ymd(new Date());

  return (
    <View className="flex-1 bg-gray-50 dark:bg-black">
      {/* Header — back and title (Manage Attractions layout). */}
      <View className="bg-white dark:bg-neutral-900 pt-12 pb-3 px-4 w-full z-10 border-b border-gray-100 dark:border-neutral-800">
        <View className="flex-row items-center gap-3">
          <Pressable
            onPress={() => router.back()}
            className="w-9 h-9 items-center justify-center bg-gray-100 dark:bg-neutral-800 rounded-full active:opacity-70"
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Feather name="chevron-left" size={20} color={headerIcon} />
          </Pressable>
          <Text
            numberOfLines={1}
            className="flex-1 text-gray-900 dark:text-white text-lg font-semibold"
          >
            Special Days
          </Text>
        </View>
      </View>

      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        refreshControl={
          tab === "blocks" ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={PRIMARY}
              colors={[PRIMARY]}
              progressBackgroundColor="#FFFFFF"
            />
          ) : undefined
        }
      >
        <View className="px-4 mt-4">
          <Text className="text-sm text-gray-600 dark:text-gray-400 mb-4">
            Close the location, birthday packages, rooms or attractions for a day, or set special hours for a date, including a later close.
          </Text>

          {/* Actions — Select and Several dates, with Add block full width below. */}
          {canManage && (
            <View className="mb-4">
              <View className="flex-row gap-2 mb-2">
              {tab === "blocks" && dayOffs.length > 0 && (
                <Pressable
                  onPress={toggleSelectionMode}
                  className={`flex-1 h-11 rounded-xl items-center justify-center flex-row gap-2 border active:opacity-70 ${
                    selectionMode
                      ? "border-[#0644C7]/40 bg-blue-50 dark:bg-blue-900/30"
                      : "border-gray-200 dark:border-neutral-800 bg-white dark:bg-neutral-900"
                  }`}
                  accessibilityRole="button"
                >
                  <Feather name={selectionMode ? "x" : "check-square"} size={16} color={PRIMARY} />
                  <Text numberOfLines={1} className="text-gray-700 dark:text-gray-200 font-semibold text-sm">
                    {selectionMode ? "Cancel" : "Select"}
                  </Text>
                </Pressable>
              )}
              <Pressable
                onPress={openBulk}
                className="flex-1 h-11 rounded-xl items-center justify-center flex-row gap-2 border border-gray-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 active:opacity-70"
                accessibilityRole="button"
              >
                <Feather name="calendar" size={16} color={PRIMARY} />
                <Text numberOfLines={1} className="text-gray-700 dark:text-gray-200 font-semibold text-sm">
                  Several dates
                </Text>
              </Pressable>
              </View>
              <Pressable
                onPress={openCreate}
                className="h-11 rounded-xl items-center justify-center flex-row gap-2 bg-[#0644C7] active:opacity-90"
                accessibilityRole="button"
                accessibilityLabel="Add block"
              >
                <Feather name="plus" size={16} color="#FFFFFF" />
                <Text numberOfLines={1} className="text-white font-semibold text-sm">
                  Add block
                </Text>
              </Pressable>
            </View>
          )}

          {/* Tabs — Blocks / Change history (web segmented tabs). */}
          <View className="flex-row self-start bg-gray-100 dark:bg-neutral-800 rounded-xl p-1 mb-4">
            {(
              [
                { key: "blocks", label: "Blocks" },
                { key: "history", label: "Change history" },
              ] as const
            ).map((t) => {
              const active = tab === t.key;
              return (
                <Pressable
                  key={t.key}
                  onPress={() => {
                    setTab(t.key);
                    if (t.key === "history") {
                      setSelectionMode(false);
                      setSelectedIds(new Set());
                    }
                  }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  className={`px-3.5 py-1.5 rounded-lg ${active ? "bg-white dark:bg-neutral-700" : ""}`}
                >
                  <Text
                    className={`text-sm font-medium ${
                      active ? "text-gray-900 dark:text-white" : "text-gray-600 dark:text-gray-400"
                    }`}
                  >
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {tab === "history" ? (
            <View className="bg-white dark:bg-neutral-900 rounded-2xl border border-gray-200 dark:border-neutral-800 p-4">
              <DayOffHistoryList
                locationId={isCompanyAdmin ? locationFilter : null}
                showLocation={isCompanyAdmin}
              />
            </View>
          ) : (
            <>
              {/* Search + Filters (Manage Attractions layout) */}
              <View className="flex-row items-center gap-2 mb-3">
                <View className="flex-1 flex-row items-center gap-2 h-11 px-3.5 rounded-xl bg-white dark:bg-neutral-900 border border-gray-200 dark:border-neutral-800">
                  <Feather name="search" size={16} color="#9CA3AF" />
                  <TextInput
                    value={search}
                    onChangeText={setSearch}
                    placeholder="Search group, event or reason…"
                    placeholderTextColor="#9CA3AF"
                    returnKeyType="search"
                    className="flex-1 text-sm text-gray-900 dark:text-white"
                  />
                  {search.length > 0 && (
                    <Pressable
                      onPress={() => setSearch("")}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Clear search"
                    >
                      <Feather name="x-circle" size={16} color="#9CA3AF" />
                    </Pressable>
                  )}
                </View>
                <Pressable
                  onPress={() => setSheet("filters")}
                  accessibilityRole="button"
                  accessibilityLabel={
                    activeFilterCount > 0 ? `Filters, ${activeFilterCount} applied` : "Filters"
                  }
                  className={`flex-row items-center gap-1.5 h-11 px-3.5 rounded-xl border active:opacity-70 ${
                    activeFilterCount > 0
                      ? "bg-blue-50 dark:bg-blue-900/30 border-[#0644C7]/40"
                      : "bg-white dark:bg-neutral-900 border-gray-200 dark:border-neutral-800"
                  }`}
                >
                  <Feather name="sliders" size={15} color={activeFilterCount > 0 ? PRIMARY : "#6B7280"} />
                  <Text
                    className={`text-sm font-medium ${
                      activeFilterCount > 0
                        ? "text-[#0644C7] dark:text-blue-300"
                        : "text-gray-700 dark:text-gray-200"
                    }`}
                  >
                    Filters
                  </Text>
                  {activeFilterCount > 0 && (
                    <View className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#0644C7] items-center justify-center">
                      <Text className="text-[10px] font-bold text-white">{activeFilterCount}</Text>
                    </View>
                  )}
                </Pressable>
              </View>

              {/* Applied-filters hint with a one-tap reset. */}
              {activeFilterCount > 0 && (
                <View className="flex-row items-center justify-between mb-3 -mt-1">
                  <Text className="text-xs text-gray-500 dark:text-gray-400">
                    {activeFilterCount} {activeFilterCount === 1 ? "filter" : "filters"} applied
                  </Text>
                  <Pressable onPress={clearFilters} hitSlop={8} accessibilityRole="button">
                    <Text className="text-xs font-semibold text-[#0644C7] dark:text-blue-300">
                      Clear all
                    </Text>
                  </Pressable>
                </View>
              )}

              {/* Error state */}
              {!loading && error && (
                <View className="flex-row gap-3 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900/40 rounded-2xl p-4 mb-4">
                  <Feather name="alert-circle" size={18} color="#DC2626" />
                  <View className="flex-1">
                    <Text className="text-sm font-semibold text-red-700 dark:text-red-400">
                      Could not load blocked dates
                    </Text>
                    <Text className="text-sm text-red-600/90 dark:text-red-400/80 mt-0.5">{error}</Text>
                    <Pressable
                      onPress={onRefresh}
                      className="self-start mt-2.5 px-3 py-1.5 rounded-lg bg-white dark:bg-neutral-900 border border-red-200 dark:border-red-900/50 active:opacity-70"
                      accessibilityRole="button"
                    >
                      <Text className="text-xs font-semibold text-red-700 dark:text-red-400">Try again</Text>
                    </Pressable>
                  </View>
                </View>
              )}

              {/* Selection bar — select all on this page, count, remove. */}
              {selectionMode && dayOffs.length > 0 && (
                <View className="flex-row items-center justify-between bg-blue-50 dark:bg-blue-900/20 rounded-xl px-4 py-3 border border-blue-200 dark:border-blue-900/40 mb-3">
                  <Pressable onPress={toggleSelectAll} className="flex-row items-center gap-2" hitSlop={8}>
                    <Feather name={allSelected ? "check-square" : "square"} size={18} color={PRIMARY} />
                    <Text className="text-sm font-medium text-gray-700 dark:text-gray-200">
                      Select all on this page
                    </Text>
                  </Pressable>
                  <Text className="text-xs text-gray-600 dark:text-gray-400">{selectedIds.size} selected</Text>
                  <Pressable
                    onPress={confirmBulkDelete}
                    disabled={selectedIds.size === 0}
                    className={`flex-row items-center gap-1.5 px-3 py-2 rounded-lg ${
                      selectedIds.size === 0 ? "opacity-40" : "bg-red-50 dark:bg-red-900/20"
                    }`}
                  >
                    <Feather name="trash-2" size={15} color="#EF4444" />
                    <Text className="text-sm font-semibold text-red-600">Remove {selectedIds.size}</Text>
                  </Pressable>
                </View>
              )}

              {/* List header — "N blocks" and the Table / Cards toggle. */}
              {!loading && !error && (
                <View className="flex-row items-center justify-between gap-2 mb-3">
                  <Text className="text-sm text-gray-500 dark:text-gray-400">
                    {total} block{total === 1 ? "" : "s"}
                  </Text>
                  <ViewToggle mode={viewMode} onChange={setViewMode} />
                </View>
              )}

              {/* List / states */}
              {loading ? (
                <View className="bg-white dark:bg-neutral-900 rounded-2xl border border-gray-200 dark:border-neutral-800 p-10 items-center">
                  <ActivityIndicator color={PRIMARY} />
                </View>
              ) : !error && dayOffs.length === 0 ? (
                <View className="bg-white dark:bg-neutral-900 rounded-2xl border border-gray-200 dark:border-neutral-800 px-6 py-10 items-center">
                  <View className="w-12 h-12 rounded-full bg-blue-50 dark:bg-blue-900/30 items-center justify-center mb-3">
                    <Feather name="calendar" size={20} color={PRIMARY} />
                  </View>
                  <Text className="text-base font-semibold text-gray-900 dark:text-white">
                    No blocked dates
                  </Text>
                  <Text className="text-sm text-gray-500 dark:text-gray-400 text-center mt-1 max-w-xs">
                    {hasActiveFilters
                      ? "Nothing matches these filters."
                      : "Block a date for a private group, a holiday, maintenance or shorter hours."}
                  </Text>
                  {canManage && (
                    <Pressable
                      onPress={openCreate}
                      className="flex-row items-center gap-1.5 mt-4 px-4 py-2.5 rounded-xl bg-[#0644C7] active:opacity-90"
                      accessibilityRole="button"
                    >
                      <Feather name="plus" size={15} color="#FFFFFF" />
                      <Text className="text-sm font-semibold text-white">Add block</Text>
                    </Pressable>
                  )}
                </View>
              ) : (
                !error && (
                  <>
                    {/* Both layouts render the same page of blocks; switching never refetches. */}
                    {viewMode === "table" ? (
                      <DayOffsTable
                        blocks={dayOffs}
                        showLocation={isCompanyAdmin}
                        canManage={canManage}
                        selectionMode={selectionMode}
                        selectedIds={selectedIds}
                        actions={rowActions}
                        onToggleRow={toggleSelect}
                        onToggleAll={toggleSelectAll}
                      />
                    ) : (
                      dayOffs.map((d) => (
                        <DayOffCard
                          key={d.id}
                          block={d}
                          showLocation={isCompanyAdmin}
                          canManage={canManage}
                          selectionMode={selectionMode}
                          selected={selectedIds.has(d.id)}
                          actions={rowActions}
                          onToggleSelect={() => toggleSelect(d.id)}
                        />
                      ))
                    )}

                    {!selectionMode && (
                      <Pagination
                        page={page}
                        perPage={perPage}
                        total={total}
                        options={PER_PAGE_OPTIONS}
                        onPageChange={setPage}
                        onPerPageChange={setPerPage}
                      />
                    )}
                  </>
                )
              )}
            </>
          )}
        </View>
      </ScrollView>

      {/* Filters — one panel holding every filter (same shape as the catalog
          screens' FiltersSheet). Values apply live to the list behind it. */}
      <BottomSheet
        visible={sheet === "filters"}
        onClose={() => setSheet(null)}
        title="Filters"
      >
        <ScrollView
          className="px-5"
          contentContainerStyle={{ paddingBottom: 28 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View className="gap-4 pt-1">
            {isCompanyAdmin && (
              <SelectField
                label="Location"
                value={locationFilter ?? 0}
                options={locationFilterOptions}
                onSelect={(v) => setLocationFilter(Number(v) || null)}
              />
            )}
            <SelectField
              label="Dates"
              value={dateRange}
              options={DATE_RANGE_OPTIONS as SelectOption[]}
              onSelect={(v) => setDateRange(String(v) as DateRange)}
            />
            <SelectField
              label="Repeats"
              value={typeFilter}
              options={TYPE_OPTIONS as SelectOption[]}
              onSelect={(v) => setTypeFilter(String(v) as TypeFilter)}
            />
            <SelectField
              label="Sort By"
              value={sortBy}
              options={SORT_BY_OPTIONS as SelectOption[]}
              onSelect={(v) => setSortBy(String(v) as SortBy)}
            />
            <SelectField
              label="Sort Order"
              value={sortOrder}
              options={SORT_ORDER_OPTIONS as SelectOption[]}
              onSelect={(v) => setSortOrder(String(v) as SortOrder)}
            />

            {/* Footer: Clear Filters (secondary) + Done (primary) */}
            <View className="flex-row gap-3 mt-2">
              <Pressable
                onPress={clearFilters}
                className="flex-1 h-12 rounded-xl items-center justify-center border border-gray-200 dark:border-neutral-700 active:opacity-70"
              >
                <Text className="text-gray-700 dark:text-gray-200 font-semibold text-base">
                  Clear Filters
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setSheet(null)}
                className="flex-1 h-12 rounded-xl items-center justify-center bg-[#0644C7] active:opacity-90"
              >
                <Text className="text-white font-semibold text-base">Done</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </BottomSheet>

      {/* Create / edit form */}
      <BottomSheet
        visible={sheet === "form"}
        onClose={() => (saving ? undefined : setSheet(null))}
        title={form.id != null ? "Edit block" : form.copy ? "Copy block" : "Add a block"}
        subtitle="Guests cannot buy online during a block. Staff are warned before booking inside one."
      >
        {/* Same order as the web AvailabilityBlockForm: notices, Recorded as,
            Location, Date, What, When, name + reason, repeat, then actions. */}
        <ScrollView
          className="px-5 pb-8"
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Older blocks have to be re-chosen in the current format. */}
          {form.id != null && form.source?.blockType === "legacy_closure" && (
            <Notice>
              {`This block was saved in the older format (${form.source.durationLabel}). Choose a full-day closure or the hours it stays open; a day can no longer be split into two separate windows.${
                form.partners.length > 0
                  ? ` The other older block for this day (${form.partners
                      .map((p) => p.durationLabel)
                      .join(", ")}) is merged into this one when you save, as long as you keep the same date, repeat setting, location and items, and the new hours still include it.${
                      combinesWithPartners(form.source, form.partners)
                        ? " The hours below already combine both."
                        : ""
                    }`
                  : ""
              }`}
            </Notice>
          )}
          {form.id != null && form.source?.scope === "mixed" && (
            <Notice>
              {`This block covered more than one kind of item (${form.source.scopeLabel}). Choose one kind to keep it on.`}
            </Notice>
          )}

          <RecordedAsCard
            name={recordedAs}
            role={recordedRoleLabel(role)}
            originallySetBy={
              form.id != null && form.source?.setByName && form.source.setByName !== recordedAs
                ? form.source.setByName
                : null
            }
          />

          {/* Location: chosen when an admin creates a block; an edit keeps its location. */}
          {isCompanyAdmin && form.id == null ? (
            <View className="mb-4">
              <FieldLabel required>Location</FieldLabel>
              <LocationGrid
                locations={locations}
                selectedId={form.locationId}
                onSelect={(id) =>
                  setForm((f) => ({
                    ...f,
                    locationId: id,
                    // Selections belong to the previous location's resources.
                    selection: f.locationId === id ? f.selection : emptySelection(),
                  }))
                }
              />
              <FieldError message={formErrors.location_id} />
            </View>
          ) : (
            <Text className="text-sm text-gray-700 dark:text-gray-200 mb-4">
              Location:{" "}
              <Text className="font-semibold text-gray-900 dark:text-white">
                {locations.find((l) => l.id === form.locationId)?.name ??
                  form.source?.locationName ??
                  currentUser?.location?.name ??
                  "Not set"}
              </Text>
            </Text>
          )}

          {/* Date */}
          <View className="mb-5">
            <FieldLabel required>Date</FieldLabel>
            <PickerField
              icon="calendar"
              value={form.date ? prettyDate(form.date) : ""}
              placeholder="Select a date"
              onPress={() => setSheet("formDate")}
            />
            <FieldError message={formErrors.date} />
          </View>

          {/* What should be blocked? */}
          <View className="mb-5">
            <FieldLabel required>What should be blocked?</FieldLabel>
            <ScopeGrid
              scope={form.scope}
              onChange={(scope) => setForm((f) => ({ ...f, scope }))}
            />
            <FieldError message={formErrors.scope} />
            {formResourceKinds.map((kind) => (
              <ResourceChecklist
                key={kind}
                kind={kind}
                options={resources[kind]}
                selectedIds={form.selection[kind]}
                loading={loadingResources}
                error={formErrors[SCOPE_FIELD[kind]]}
                onToggle={(id) => toggleFormResource(kind, id)}
                onSetItems={(ids) => setFormResources(kind, ids)}
              />
            ))}
          </View>

          {/* When: closed all day, or open only for set hours */}
          <View className="mb-5">
            <FieldLabel required>When</FieldLabel>
            <WindowFields
              choice={form.windowChoice}
              opensAt={form.opensAt}
              closesAt={form.closesAt}
              errors={formErrors}
              onChoose={(windowChoice) => setForm((f) => ({ ...f, windowChoice }))}
              onPickOpens={() => setSheet("formOpens")}
              onPickCloses={() => setSheet("formCloses")}
              onClearOpens={() => setForm((f) => ({ ...f, opensAt: "" }))}
              onClearCloses={() => setForm((f) => ({ ...f, closesAt: "" }))}
            />
          </View>

          <View className="mb-5">
            <GroupAndReasonFields
              groupName={form.groupName}
              reason={form.reason}
              errors={formErrors}
              onGroupName={(t) => setForm((f) => ({ ...f, groupName: t }))}
              onReason={(t) => setForm((f) => ({ ...f, reason: t }))}
            />
          </View>

          {/* Recurring */}
          <Pressable
            onPress={() => setForm((f) => ({ ...f, isRecurring: !f.isRecurring }))}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: form.isRecurring }}
            className="flex-row items-center gap-2 mb-5"
          >
            <Feather
              name={form.isRecurring ? "check-square" : "square"}
              size={18}
              color={form.isRecurring ? PRIMARY : "#9CA3AF"}
            />
            <Text className="text-sm text-gray-800 dark:text-gray-200">
              Repeat every year on this date
            </Text>
          </Pressable>

          {!!formServerError && (
            <View className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 mb-5 dark:border-red-900/40 dark:bg-red-900/20">
              <Text className="text-sm text-red-800 dark:text-red-300">{formServerError}</Text>
            </View>
          )}

          {/* Actions — the web footer: Cancel and Save changes / Save block. */}
          <View className="flex-row gap-3 border-t border-gray-100 dark:border-neutral-800 pt-4">
            <Pressable
              onPress={() => setSheet(null)}
              disabled={saving}
              accessibilityRole="button"
              className="flex-1 h-12 items-center justify-center rounded-xl border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 active:opacity-70"
            >
              <Text className="text-base font-semibold text-gray-700 dark:text-gray-200">Cancel</Text>
            </Pressable>
            <Pressable
              onPress={saveForm}
              disabled={saving}
              accessibilityRole="button"
              className={`flex-1 h-12 flex-row items-center justify-center gap-2 rounded-xl bg-[#0644C7] active:opacity-90 ${
                saving ? "opacity-60" : ""
              }`}
            >
              {saving && <ActivityIndicator color="#FFFFFF" />}
              <Text numberOfLines={1} className="text-base font-semibold text-white">
                {form.id != null ? "Save changes" : "Save block"}
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </BottomSheet>

      {/* Form date + time pickers. Each swaps the form sheet out and back so
          only one Modal is ever presented at a time. */}
      <DatePickerSheet
        visible={sheet === "formDate"}
        value={form.date || null}
        minDate={formMinDate}
        title="Select Date"
        onClose={() => setSheet("form")}
        onSelect={(date) => {
          setForm((f) => ({ ...f, date }));
          setSheet("form");
        }}
      />
      <TimePickerSheet
        visible={sheet === "formCloses"}
        value={form.closesAt}
        title="Closes at"
        onClose={() => setSheet("form")}
        onSelect={(time) => {
          setForm((f) => ({ ...f, closesAt: time }));
          setSheet("form");
        }}
      />
      <TimePickerSheet
        visible={sheet === "formOpens"}
        value={form.opensAt}
        title="Opens at"
        onClose={() => setSheet("form")}
        onSelect={(time) => {
          setForm((f) => ({ ...f, opensAt: time }));
          setSheet("form");
        }}
      />

      {/* Bulk Add */}
      <BottomSheet
        visible={sheet === "bulk"}
        onClose={() => (bulkCreating ? undefined : setSheet(null))}
        title="Block several dates"
      >
        <ScrollView className="px-5 pb-8" showsVerticalScrollIndicator={false}>
          {/* Month navigation */}
          <View className="flex-row items-center justify-between mb-3">
            <Pressable
              onPress={() =>
                setBulkMonth(
                  (m) => new Date(m.getFullYear(), m.getMonth() - 1, 1),
                )
              }
              hitSlop={8}
              className="w-9 h-9 rounded-full items-center justify-center bg-gray-100 dark:bg-neutral-800 active:opacity-70"
            >
              <Feather name="chevron-left" size={20} color={PRIMARY} />
            </Pressable>
            <Text className="text-base font-bold text-gray-900 dark:text-white">
              {MONTHS[bulkMonth.getMonth()]} {bulkMonth.getFullYear()}
            </Text>
            <Pressable
              onPress={() =>
                setBulkMonth(
                  (m) => new Date(m.getFullYear(), m.getMonth() + 1, 1),
                )
              }
              hitSlop={8}
              className="w-9 h-9 rounded-full items-center justify-center bg-gray-100 dark:bg-neutral-800 active:opacity-70"
            >
              <Feather name="chevron-right" size={20} color={PRIMARY} />
            </Pressable>
          </View>

          {/* Weekday header */}
          <View className="flex-row mb-1">
            {WEEKDAYS.map((w, i) => (
              <View key={i} style={{ width: `${100 / 7}%` }} className="items-center py-1">
                <Text className="text-[11px] font-medium text-gray-400">{w}</Text>
              </View>
            ))}
          </View>

          {/* Day grid (multi-select) */}
          <View className="flex-row flex-wrap">
            {bulkCells.map((key, i) => {
              if (!key) {
                return (
                  <View key={`b${i}`} style={{ width: `${100 / 7}%` }} className="h-11" />
                );
              }
              const isSelected = bulkDates.has(key);
              const past = isPastYmd(key);
              return (
                <View
                  key={key}
                  style={{ width: `${100 / 7}%` }}
                  className="h-11 items-center justify-center"
                >
                  <Pressable
                    onPress={() => !past && toggleBulkDate(key)}
                    disabled={past}
                    className={`w-9 h-9 rounded-full items-center justify-center ${
                      isSelected
                        ? "bg-[#0644C7]"
                        : past
                          ? ""
                          : "active:bg-gray-100 dark:active:bg-neutral-800"
                    }`}
                  >
                    <Text
                      className={`text-sm ${
                        isSelected
                          ? "text-white font-bold"
                          : past
                            ? "text-gray-300 dark:text-neutral-700"
                            : "text-gray-800 dark:text-gray-100"
                      }`}
                    >
                      {Number(key.substring(8, 10))}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </View>

          {/* Selected count + clear */}
          <View className="flex-row items-center justify-between mt-3 mb-4">
            <Text className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {bulkDates.size} date{bulkDates.size === 1 ? "" : "s"} selected
            </Text>
            {bulkDates.size > 0 && (
              <Pressable onPress={() => setBulkDates(new Set())} hitSlop={8}>
                <Text className="text-xs font-medium text-blue-600 dark:text-blue-400">
                  Clear all
                </Text>
              </Pressable>
            )}
          </View>

          {/* Location (company admin) — inline card grid, as on the web */}
          {isCompanyAdmin && (
            <>
              <FieldLabel required>Location</FieldLabel>
              <LocationGrid
                locations={locations}
                selectedId={bulkLocationId}
                onSelect={(id) => {
                  // Selections belong to the previous location's resources.
                  if (id !== bulkLocationId) setBulkSelection(emptySelection());
                  setBulkLocationId(id);
                }}
              />
              <View className="mb-2" />
            </>
          )}

          <Text className="text-xs text-gray-500 dark:text-gray-400 mb-4">
            Recorded as{" "}
            <Text className="font-semibold text-gray-700 dark:text-gray-200">
              {recordedAs}
            </Text>
            . The same block is added on every selected date.
          </Text>

          {/* What should be blocked? (scope) */}
          <SectionCard>
            <Text className="text-sm font-medium text-gray-700 dark:text-gray-200 mb-3">
              What should be blocked? <Text className="text-red-500">*</Text>
            </Text>
            <ScopeGrid scope={bulkScope} onChange={setBulkScope} />
            {bulkResourceKinds.map((kind) => (
              <ResourceChecklist
                key={kind}
                kind={kind}
                options={resources[kind]}
                selectedIds={bulkSelection[kind]}
                loading={loadingResources}
                onToggle={(id) => toggleBulkResource(kind, id)}
                onSetItems={(ids) => setBulkResources(kind, ids)}
              />
            ))}
          </SectionCard>

          {/* When: closed all day, or open only for set hours */}
          <SectionCard>
            <Text className="text-sm font-medium text-gray-700 dark:text-gray-200 mb-3">
              When <Text className="text-red-500">*</Text>
            </Text>
            <WindowFields
              choice={bulkWindowChoice}
              opensAt={bulkOpensAt}
              closesAt={bulkClosesAt}
              onChoose={setBulkWindowChoice}
              onPickOpens={() => setSheet("bulkOpens")}
              onPickCloses={() => setSheet("bulkCloses")}
              onClearOpens={() => setBulkOpensAt("")}
              onClearCloses={() => setBulkClosesAt("")}
            />
          </SectionCard>

          <View className="mb-4">
            <GroupAndReasonFields
              groupName={bulkGroupName}
              reason={bulkReason}
              onGroupName={setBulkGroupName}
              onReason={setBulkReason}
            />
          </View>

          {/* Recurring */}
          <Pressable
            onPress={() => setBulkIsRecurring((v) => !v)}
            className="flex-row items-center gap-2 mb-6"
          >
            <Feather
              name={bulkIsRecurring ? "check-square" : "square"}
              size={18}
              color={PRIMARY}
            />
            <Text className="text-sm font-medium text-gray-700 dark:text-gray-200">
              Repeat every year on this date
            </Text>
          </Pressable>

          <Pressable
            onPress={bulkCreate}
            disabled={bulkCreating || bulkDates.size === 0}
            className={`h-14 flex-row items-center justify-center rounded-full bg-[#0644C7] active:opacity-90 ${
              bulkCreating || bulkDates.size === 0 ? "opacity-60" : ""
            }`}
          >
            {bulkCreating ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text className="text-base font-semibold text-white">
                Block {bulkDates.size} date{bulkDates.size === 1 ? "" : "s"}
              </Text>
            )}
          </Pressable>
        </ScrollView>
      </BottomSheet>

      {/* Bulk time pickers */}
      <TimePickerSheet
        visible={sheet === "bulkCloses"}
        value={bulkClosesAt}
        title="Closes at"
        onClose={() => setSheet("bulk")}
        onSelect={(time) => {
          setBulkClosesAt(time);
          setSheet("bulk");
        }}
      />
      <TimePickerSheet
        visible={sheet === "bulkOpens"}
        value={bulkOpensAt}
        title="Opens at"
        onClose={() => setSheet("bulk")}
        onSelect={(time) => {
          setBulkOpensAt(time);
          setSheet("bulk");
        }}
      />

      {/* One block's history (row History action). Every block's changes live in
          the "Change history" tab. */}
      <BottomSheet
        visible={sheet === "history" && historyFor != null}
        onClose={() => {
          setSheet(null);
          setHistoryFor(null);
        }}
        title={historyFor ? "History" : "Change history"}
        subtitle={
          historyFor
            ? `${prettyDate(historyFor.date)} · ${historyFor.groupName ?? historyFor.scopeLabel}`
            : undefined
        }
      >
        <ScrollView className="px-5 pb-8" showsVerticalScrollIndicator={false}>
          {sheet === "history" && (
            <DayOffHistoryList
              dayOffId={historyFor?.id}
              locationId={historyFor ? null : isCompanyAdmin ? locationFilter : null}
              showLocation={isCompanyAdmin}
            />
          )}
        </ScrollView>
      </BottomSheet>

      {/* The web's toast after a save ("Block updated.", "Nothing changed.", …). */}
      {toast && (
        <Toast message={toast.message} type={toast.type} onClose={() => showToast(null)} />
      )}
    </View>
  );
};

export default DayOffs;

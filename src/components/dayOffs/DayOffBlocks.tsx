import { Feather } from "@expo/vector-icons";
import type { ComponentProps, ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import type { DayOff } from "../../services/dayOffsService";

/**
 * Card and table layouts for the Days Off & Availability list, mirroring the
 * web admin's DayOffs page (zappoint `pages/admin/dayoffs/DayOffs.tsx`): the
 * same fields, badges and per-block actions (Edit, Copy to another date,
 * History, Remove). Built the same way as the Manage Attractions card and
 * table (`AttractionCard`, `AttractionsTable`) so the two lists look alike.
 */

type FeatherIconName = ComponentProps<typeof Feather>["name"];

const PRIMARY = "#0644C7";
const HEADER_MIN_HEIGHT = 44;
const ROW_MIN_HEIGHT = 64;
const CHECKBOX_WIDTH = 48;

/** Local date as YYYY-MM-DD. */
const todayYmd = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** "Fri, Dec 25, 2026" — the web's formatDay. */
export function formatBlockDay(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** A one-time block whose date is before today (web isPastBlock). */
export const isPastBlock = (block: DayOff): boolean =>
  !block.isRecurring && !!block.date && block.date < todayYmd();

/** Web windowBadgeClass: red closed all day, amber set hours, gray older format. */
const WINDOW_TONE: Record<DayOff["blockType"], { bg: string; text: string; icon: string }> = {
  full_day: {
    bg: "bg-red-100 dark:bg-red-900/30",
    text: "text-red-700 dark:text-red-400",
    icon: "#B91C1C",
  },
  operating_window: {
    bg: "bg-amber-100 dark:bg-amber-900/30",
    text: "text-amber-800 dark:text-amber-400",
    icon: "#92400E",
  },
  legacy_closure: {
    bg: "bg-gray-100 dark:bg-neutral-800",
    text: "text-gray-700 dark:text-gray-300",
    icon: "#374151",
  },
};

/** "Closed all day" / "Open only 12:00 PM – 3:00 PM" badge with a clock. */
const WindowBadge = ({ block }: { block: DayOff }) => {
  const tone = WINDOW_TONE[block.blockType] ?? WINDOW_TONE.legacy_closure;
  return (
    <View className={`flex-row items-center gap-1 self-start px-2 py-1 rounded-lg ${tone.bg}`}>
      <Feather name="clock" size={11} color={tone.icon} />
      <Text className={`text-xs font-medium ${tone.text}`}>{block.durationLabel}</Text>
    </View>
  );
};

/** "Entire location" / "Attraction: Laser Tag" badge. */
const ScopeBadge = ({ block }: { block: DayOff }) => (
  <View className="self-start max-w-full px-2 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-900/30">
    <Text numberOfLines={1} className="text-xs font-medium text-indigo-700 dark:text-indigo-300">
      {block.scopeLabel}
    </Text>
  </View>
);

const SmallChip = ({ label }: { label: string }) => (
  <View className="px-2 py-0.5 rounded-full bg-gray-200 dark:bg-neutral-700">
    <Text className="text-[11px] text-gray-600 dark:text-gray-300">{label}</Text>
  </View>
);

/** "Set by X · changed by Y" (web renderPeople). */
const peopleLine = (block: DayOff): string =>
  `Set by ${block.setByName ?? "not recorded"}${
    block.lastChangedByName && block.lastChangedByName !== block.setByName
      ? ` · changed by ${block.lastChangedByName}`
      : ""
  }`;

export type DayOffRowActions = {
  onEdit: (block: DayOff) => void;
  /** Web "Copy to another date": the form opens pre-filled, without a date. */
  onCopy: (block: DayOff) => void;
  onHistory: (block: DayOff) => void;
  onDelete: (block: DayOff) => void;
};

const ActionIconButton = ({
  icon,
  color,
  label,
  divider = false,
  onPress,
}: {
  icon: FeatherIconName;
  color: string;
  label: string;
  divider?: boolean;
  onPress: () => void;
}) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={label}
    className={`w-8 h-8 items-center justify-center active:bg-gray-100 dark:active:bg-neutral-800 ${
      divider ? "border-l border-gray-200 dark:border-neutral-700" : ""
    }`}
  >
    <Feather name={icon} size={16} color={color} />
  </Pressable>
);

/** Edit, Copy, History, Remove — the web's order — as one segmented group. */
const BlockActions = ({ block, actions }: { block: DayOff; actions: DayOffRowActions }) => {
  const day = formatBlockDay(block.date);
  return (
    <View className="flex-row items-center self-start rounded-lg border border-gray-200 dark:border-neutral-700 overflow-hidden">
      <ActionIconButton
        icon="edit-2"
        color={PRIMARY}
        label={`Edit the block on ${day}`}
        onPress={() => actions.onEdit(block)}
      />
      <ActionIconButton
        divider
        icon="copy"
        color="#6B7280"
        label={`Copy the block on ${day} to another date`}
        onPress={() => actions.onCopy(block)}
      />
      <ActionIconButton
        divider
        icon="rotate-ccw"
        color="#6B7280"
        label={`History of the block on ${day}`}
        onPress={() => actions.onHistory(block)}
      />
      <ActionIconButton
        divider
        icon="trash-2"
        color="#DC2626"
        label={`Remove the block on ${day}`}
        onPress={() => actions.onDelete(block)}
      />
    </View>
  );
};

const Checkbox = ({ checked }: { checked: boolean }) => (
  <View
    className={`w-[18px] h-[18px] rounded-[5px] items-center justify-center border ${
      checked
        ? "border-[#0644C7] bg-[#0644C7]"
        : "border-gray-300 dark:border-neutral-600 bg-white dark:bg-neutral-900"
    }`}
  >
    {checked && <Feather name="check" size={12} color="#FFFFFF" />}
  </View>
);

/* ------------------------------------------------------------------ card -- */

export const DayOffCard = ({
  block,
  showLocation,
  canManage,
  selectionMode,
  selected,
  actions,
  onToggleSelect,
}: {
  block: DayOff;
  /** Company admins see which location each block belongs to. */
  showLocation: boolean;
  canManage: boolean;
  selectionMode: boolean;
  selected: boolean;
  actions: DayOffRowActions;
  onToggleSelect: () => void;
}) => {
  const past = isPastBlock(block);
  return (
    <Pressable
      onPress={selectionMode ? onToggleSelect : undefined}
      disabled={!selectionMode}
      accessibilityRole={selectionMode ? "checkbox" : undefined}
      accessibilityState={selectionMode ? { checked: selected } : undefined}
      className={`rounded-2xl border p-4 mb-3 ${
        selected
          ? "border-[#0644C7] bg-blue-50 dark:bg-blue-900/20"
          : past
            ? "border-gray-200 dark:border-neutral-800 bg-gray-50 dark:bg-neutral-900/60"
            : "border-gray-200 dark:border-neutral-800 bg-white dark:bg-neutral-900"
      }`}
    >
      {/* Date + Every year / Past / Older format, actions on the right */}
      <View className="flex-row items-start justify-between gap-2">
        <View className="flex-1 flex-row items-center gap-2">
          {selectionMode && <Checkbox checked={selected} />}
          <View className="flex-1">
            <Text numberOfLines={1} className="text-base font-semibold text-gray-900 dark:text-white">
              {formatBlockDay(block.date)}
            </Text>
            {(block.isRecurring || past || block.blockType === "legacy_closure") && (
              <View className="flex-row flex-wrap items-center gap-1.5 mt-0.5">
                {block.isRecurring && (
                  <View className="flex-row items-center gap-1">
                    <Feather name="refresh-cw" size={11} color="#7E22CE" />
                    <Text className="text-xs text-purple-700 dark:text-purple-400">Every year</Text>
                  </View>
                )}
                {past && <SmallChip label="Past" />}
                {block.blockType === "legacy_closure" && <SmallChip label="Older format" />}
              </View>
            )}
          </View>
        </View>
        {canManage && !selectionMode && <BlockActions block={block} actions={actions} />}
      </View>

      {/* Group or event */}
      <View className="flex-row items-start gap-1.5 mt-2">
        <Feather name="users" size={14} color="#6B7280" style={{ marginTop: 2 }} />
        <Text
          className={`flex-1 text-sm ${
            block.groupName
              ? "font-semibold text-gray-900 dark:text-white"
              : "italic text-gray-400 dark:text-gray-500"
          }`}
        >
          {block.groupName ?? "No group or event name"}
        </Text>
      </View>

      {/* When + what is blocked */}
      <View className="flex-row flex-wrap gap-1.5 mt-2">
        <WindowBadge block={block} />
        <ScopeBadge block={block} />
      </View>

      {!!block.reason && (
        <Text numberOfLines={2} className="text-sm text-gray-600 dark:text-gray-300 mt-2">
          {block.reason}
        </Text>
      )}

      {/* Location + who set it */}
      <View className="mt-2 pt-2 border-t border-gray-100 dark:border-neutral-800 gap-1">
        {showLocation && !!block.locationName && (
          <View className="flex-row items-center gap-1">
            <Feather name="map-pin" size={12} color="#6B7280" />
            <Text numberOfLines={1} className="flex-1 text-xs text-gray-500 dark:text-gray-400">
              {block.locationName}
            </Text>
          </View>
        )}
        <View className="flex-row items-center gap-1">
          <Feather name="user" size={12} color="#6B7280" />
          <Text numberOfLines={1} className="flex-1 text-xs text-gray-500 dark:text-gray-400">
            {peopleLine(block)}
          </Text>
        </View>
      </View>
    </Pressable>
  );
};

/* ----------------------------------------------------------------- table -- */

type Column = {
  key: string;
  label: string;
  width: number;
  align?: "right";
  render: (block: DayOff) => ReactNode;
};

/**
 * The web table's columns, in its order: Date, Group or event, Blocked, When,
 * Reason, Set by, Location (company admins), Actions. The whole grid scrolls
 * sideways; fixed widths keep the header and rows aligned.
 */
export const DayOffsTable = ({
  blocks,
  showLocation,
  canManage,
  selectionMode,
  selectedIds,
  actions,
  onToggleRow,
  onToggleAll,
}: {
  blocks: DayOff[];
  showLocation: boolean;
  canManage: boolean;
  selectionMode: boolean;
  selectedIds: Set<number>;
  actions: DayOffRowActions;
  onToggleRow: (id: number) => void;
  onToggleAll: () => void;
}) => {
  const columns: Column[] = [
    {
      key: "date",
      label: "DATE",
      width: 170,
      render: (b) => {
        const past = isPastBlock(b);
        return (
          <View className="flex-row flex-wrap items-center gap-1.5">
            <Text className="text-sm font-medium text-gray-900 dark:text-white">{formatBlockDay(b.date)}</Text>
            {b.isRecurring && (
              <Feather name="refresh-cw" size={13} color="#A855F7" accessibilityLabel="Every year" />
            )}
            {past && (
              <View className="px-1.5 py-0.5 rounded-full bg-gray-200 dark:bg-neutral-700">
                <Text className="text-[10px] text-gray-600 dark:text-gray-300">Past</Text>
              </View>
            )}
          </View>
        );
      },
    },
    {
      key: "group",
      label: "GROUP OR EVENT",
      width: 190,
      render: (b) => (
        <Text numberOfLines={2} className="text-sm text-gray-900 dark:text-white">
          {b.groupName ?? "—"}
        </Text>
      ),
    },
    {
      key: "blocked",
      label: "BLOCKED",
      width: 200,
      render: (b) => (
        <Text numberOfLines={2} className="text-xs text-gray-700 dark:text-gray-300">
          {b.scopeLabel}
        </Text>
      ),
    },
    {
      key: "when",
      label: "WHEN",
      width: 220,
      render: (b) => <WindowBadge block={b} />,
    },
    {
      key: "reason",
      label: "REASON",
      width: 200,
      render: (b) => (
        <Text numberOfLines={2} className="text-sm text-gray-600 dark:text-gray-300">
          {b.reason ?? "—"}
        </Text>
      ),
    },
    {
      key: "setBy",
      label: "SET BY",
      width: 150,
      render: (b) => (
        <Text numberOfLines={2} className="text-xs text-gray-600 dark:text-gray-400">
          {b.setByName ?? "Not recorded"}
        </Text>
      ),
    },
    ...(showLocation
      ? [
          {
            key: "location",
            label: "LOCATION",
            width: 180,
            render: (b: DayOff) => (
              <Text numberOfLines={2} className="text-xs text-gray-600 dark:text-gray-400">
                {b.locationName ?? "—"}
              </Text>
            ),
          },
        ]
      : []),
    ...(canManage
      ? [
          {
            key: "actions",
            label: "ACTIONS",
            width: 168,
            align: "right" as const,
            render: (b: DayOff) => (selectionMode ? null : <BlockActions block={b} actions={actions} />),
          },
        ]
      : []),
  ];

  const tableWidth = (selectionMode ? CHECKBOX_WIDTH : 0) + columns.reduce((sum, c) => sum + c.width, 0);
  const allSelected = blocks.length > 0 && blocks.every((b) => selectedIds.has(b.id));

  return (
    <View className="rounded-2xl bg-white dark:bg-neutral-900 overflow-hidden border border-gray-200 dark:border-neutral-800 mb-3">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} nestedScrollEnabled>
        <View style={{ width: tableWidth }}>
          {/* Header */}
          <View
            className="flex-row items-center bg-gray-50 dark:bg-neutral-800/50 border-b border-gray-200 dark:border-neutral-800"
            style={{ minHeight: HEADER_MIN_HEIGHT }}
          >
            {selectionMode && (
              <Pressable
                onPress={onToggleAll}
                hitSlop={10}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: allSelected }}
                accessibilityLabel={allSelected ? "Deselect all on this page" : "Select all on this page"}
                className="items-center justify-center"
                style={{ width: CHECKBOX_WIDTH }}
              >
                <Checkbox checked={allSelected} />
              </Pressable>
            )}
            {columns.map((col) => (
              <View
                key={col.key}
                className={`justify-center px-3 py-3 ${col.align === "right" ? "items-end" : ""}`}
                style={{ width: col.width }}
              >
                <Text numberOfLines={1} className="text-xs font-semibold tracking-wider text-gray-600 dark:text-gray-400">
                  {col.label}
                </Text>
              </View>
            ))}
          </View>

          {/* Rows */}
          {blocks.map((block, i) => {
            const selected = selectedIds.has(block.id);
            const past = isPastBlock(block);
            return (
              <Pressable
                key={block.id}
                onPress={selectionMode ? () => onToggleRow(block.id) : undefined}
                disabled={!selectionMode}
                accessibilityRole={selectionMode ? "checkbox" : undefined}
                accessibilityState={selectionMode ? { checked: selected } : undefined}
                className={`flex-row items-center ${
                  selected
                    ? "bg-blue-50/70 dark:bg-blue-900/20"
                    : past
                      ? "bg-gray-50/60 dark:bg-neutral-800/30"
                      : ""
                } ${i < blocks.length - 1 ? "border-b border-gray-100 dark:border-neutral-800" : ""}`}
                style={{ minHeight: ROW_MIN_HEIGHT }}
              >
                {selectionMode && (
                  <View className="items-center justify-center" style={{ width: CHECKBOX_WIDTH }}>
                    <Checkbox checked={selected} />
                  </View>
                )}
                {columns.map((col) => (
                  <View
                    key={col.key}
                    className={`justify-center px-3 py-3 ${col.align === "right" ? "items-end" : ""}`}
                    style={{ width: col.width }}
                  >
                    {col.render(block)}
                  </View>
                ))}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
};

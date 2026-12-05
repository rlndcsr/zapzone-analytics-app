import { Feather } from "@expo/vector-icons";
import { memo, type ComponentProps, type ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";

import { DEPOSIT_FLAG_LABEL, type DepositFlag } from "../../lib/pricing/depositFee";
import { feeChargeTypeLabel } from "../../lib/pricing/feeChargeType";
import {
  feeSupportLocationLabel,
  type FeeSupportEntityType,
  type FeeSupportRow,
} from "../../services/feeSupportService";


// Comfortable, SaaS-style row rhythm (matches AttractionsTable).
const HEADER_MIN_HEIGHT = 44;
const ROW_MIN_HEIGHT = 64;

type ComponentIconName = ComponentProps<typeof Feather>["name"];

/** Per-entity icon, label and badge tint. Colors mirror the web's Entity Type
 *  pill: amber for events, purple for memberships, theme blue otherwise. */
const ENTITY_META: Record<
  FeeSupportEntityType,
  { icon: ComponentIconName; label: string; bg: string; text: string; tint: string }
> = {
  package: {
    icon: "package",
    label: "Package",
    bg: "bg-blue-50 dark:bg-blue-900/30",
    text: "text-[#0644C7] dark:text-blue-300",
    tint: "#0644C7",
  },
  attraction: {
    icon: "zap",
    label: "Attraction",
    bg: "bg-blue-50 dark:bg-blue-900/30",
    text: "text-[#0644C7] dark:text-blue-300",
    tint: "#0644C7",
  },
  event: {
    icon: "calendar",
    label: "Event",
    bg: "bg-amber-100 dark:bg-amber-900/30",
    text: "text-amber-800 dark:text-amber-300",
    tint: "#92400E",
  },
  membership: {
    icon: "credit-card",
    label: "Membership",
    bg: "bg-purple-100 dark:bg-purple-900/30",
    text: "text-purple-800 dark:text-purple-300",
    tint: "#6B21A8",
  },
};

/** Status pill — a toggle when `onPress` is given, a plain label otherwise (read-only role or
 *  a fee whose deposit setting is unresolved, spec 007). */
const StatusBadge = ({
  status,
  busy,
  onPress,
}: {
  status: FeeSupportRow["status"];
  busy: boolean;
  onPress?: () => void;
}) => {
  const active = status === "active";
  return (
    <Pressable
      onPress={onPress}
      disabled={busy || !onPress}
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityLabel={
        onPress ? (active ? "Deactivate" : "Activate") : active ? "Active" : "Inactive"
      }
      className={`flex-row items-center gap-1 self-start px-2.5 py-1 rounded-full ${
        active
          ? "bg-green-50 dark:bg-green-900/30"
          : "bg-gray-100 dark:bg-neutral-800"
      }`}
    >
      {busy ? (
        <ActivityIndicator size="small" color={active ? "#16A34A" : "#9CA3AF"} />
      ) : (
        <Feather name="power" size={11} color={active ? "#16A34A" : "#9CA3AF"} />
      )}
      <Text
        className={`text-xs font-semibold ${
          active
            ? "text-green-600 dark:text-green-400"
            : "text-gray-500 dark:text-gray-400"
        }`}
      >
        {active ? "Active" : "Inactive"}
      </Text>
    </Pressable>
  );
};

/** "Add on deposit?" as Web 1857a4d shows it: emphasised when on the deposit, plain for the
 *  order total, neutral gray when the server didn't confirm either (spec 007 data-model §2). */
export const DepositFlagBadge = ({ flag }: { flag: DepositFlag }) => {
  if (flag === "deposit") {
    return (
      <View className="flex-row items-center gap-1 self-start px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-900/30">
        <Feather name="credit-card" size={11} color="#0644C7" />
        <Text numberOfLines={1} className="text-xs font-medium text-[#0644C7] dark:text-blue-300">
          {DEPOSIT_FLAG_LABEL.deposit}
        </Text>
      </View>
    );
  }
  return (
    <Text
      numberOfLines={1}
      className={
        flag === "order"
          ? "text-sm text-gray-600 dark:text-gray-300"
          : "text-sm text-gray-400 dark:text-gray-500"
      }
    >
      {DEPOSIT_FLAG_LABEL[flag]}
    </Text>
  );
};

/** Column-visibility toggles shared with the card view. */
export type FeeColKey =
  | "amount"
  | "calculation"
  | "application"
  | "chargeType"
  | "addOnDeposit"
  | "entityType"
  | "entities"
  | "location"
  | "status";
export type FeeCols = Record<FeeColKey, boolean>;

const CELL_TEXT = "text-sm text-gray-600 dark:text-gray-300";

type RowContext = {
  busy: boolean;
  /** Company admin (spec 007 FR-015): the only role that sees mutation controls. */
  canManage: boolean;
  /** False while this fee's deposit setting is unresolved (D1): no status switch, no Delete. */
  resolved: boolean;
  /** Opens the detail sheet — the row itself isn't tappable. */
  onView: () => void;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

type Column = {
  key: FeeColKey | "feeName" | "actions";
  label: string;
  width: number;
  /** Undefined for always-on columns (feeName / actions). */
  toggle?: FeeColKey;
  render: (row: FeeSupportRow, ctx: RowContext) => ReactNode;
};

const COLUMNS: Column[] = [
  {
    key: "feeName",
    label: "Fee Name",
    width: 200,
    render: (row) => (
      <Text
        numberOfLines={2}
        className="text-sm font-semibold text-gray-900 dark:text-white"
      >
        {row.feeName}
      </Text>
    ),
  },
  {
    key: "amount",
    label: "Amount",
    width: 120,
    toggle: "amount",
    render: (row) => (
      <Text
        numberOfLines={1}
        className="text-sm font-bold text-[#0644C7] dark:text-blue-300"
      >
        {row.amountLabel}
      </Text>
    ),
  },
  {
    key: "calculation",
    label: "Calculation",
    width: 130,
    toggle: "calculation",
    render: (row) => (
      <Text numberOfLines={1} className={CELL_TEXT}>
        {row.calculationType === "percentage" ? "Percentage" : "Fixed"}
      </Text>
    ),
  },
  {
    key: "application",
    label: "Application",
    width: 130,
    toggle: "application",
    render: (row) => (
      <Text numberOfLines={1} className={CELL_TEXT}>
        {row.applicationType === "additive" ? "Additive" : "Inclusive"}
      </Text>
    ),
  },
  {
    key: "chargeType",
    label: "Charge Type",
    width: 130,
    toggle: "chargeType",
    render: (row) => (
      <Text numberOfLines={1} className={CELL_TEXT}>
        {feeChargeTypeLabel(row.chargeType)}
      </Text>
    ),
  },
  {
    key: "addOnDeposit",
    label: "Add On Deposit",
    width: 160,
    toggle: "addOnDeposit",
    render: (row) => <DepositFlagBadge flag={row.depositFlag} />,
  },
  {
    key: "entityType",
    label: "Entity Type",
    width: 150,
    toggle: "entityType",
    render: (row) => {
      const entity = ENTITY_META[row.entityType];
      return (
        <View
          className={`flex-row items-center gap-1 self-start px-2.5 py-1 rounded-full ${entity.bg}`}
        >
          <Feather name={entity.icon} size={11} color={entity.tint} />
          <Text
            numberOfLines={1}
            className={`text-xs font-medium ${entity.text}`}
          >
            {entity.label}
          </Text>
        </View>
      );
    },
  },
  {
    key: "entities",
    label: "Entities",
    width: 110,
    toggle: "entities",
    render: (row) => (
      <Text numberOfLines={1} className={CELL_TEXT}>
        {/* A count would read "0 items" for a rule that actually covers
            everything — the two are opposite meanings, not a rounding. */}
        {row.appliesToAll
          ? "All"
          : `${row.entityCount} item${row.entityCount === 1 ? "" : "s"}`}
      </Text>
    ),
  },
  {
    key: "location",
    label: "Location",
    width: 190,
    toggle: "location",
    render: (row) => (
      <View className="flex-row items-center gap-1.5">
        <Feather name="map-pin" size={13} color="#9CA3AF" />
        <Text numberOfLines={2} className={CELL_TEXT}>
          {feeSupportLocationLabel(row)}
        </Text>
      </View>
    ),
  },
  {
    key: "status",
    label: "Status",
    width: 120,
    toggle: "status",
    render: (row, ctx) => (
      <StatusBadge
        status={row.status}
        busy={ctx.busy}
        onPress={ctx.canManage && ctx.resolved ? ctx.onToggle : undefined}
      />
    ),
  },
  {
    key: "actions",
    label: "Actions",
    width: 150,
    render: (_row, ctx) => (
      <View className="flex-row items-center gap-2">
        <Pressable
          onPress={ctx.onView}
          className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-neutral-800 items-center justify-center"
          accessibilityRole="button"
          accessibilityLabel="View fee support details"
        >
          <Feather name="eye" size={15} color="#6B7280" />
        </Pressable>
        {ctx.canManage && (
          <Pressable
            onPress={ctx.onEdit}
            className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-neutral-800 items-center justify-center"
            accessibilityRole="button"
            accessibilityLabel="Edit fee support"
          >
            <Feather name="edit-2" size={15} color="#6B7280" />
          </Pressable>
        )}
        {ctx.canManage && ctx.resolved && (
          <Pressable
            onPress={ctx.onDelete}
            className="w-8 h-8 rounded-lg bg-red-50 dark:bg-red-900/30 items-center justify-center"
            accessibilityRole="button"
            accessibilityLabel="Delete fee support"
          >
            <Feather name="trash-2" size={15} color="#EF4444" />
          </Pressable>
        )}
        {ctx.canManage && !ctx.resolved && (
          <Feather name="pause-circle" size={15} color="#D97706" accessibilityLabel="Changes paused" />
        )}
      </View>
    ),
  },
];

/**
 * Table layout for the Fee Supports list. The whole grid scrolls horizontally
 * (fixed per-column widths keep header + rows aligned); columns respect the
 * same visibility toggles as the card view. Renders from the same
 * `FeeSupportRow[]` — no separate data source, no refetch on layout switch.
 * Rows are deliberately NOT tappable — a whole-row target makes it too easy to
 * open the detail sheet while scrolling the table sideways, so viewing happens
 * through the eye button in the trailing Actions cell (same as the Templates and
 * Attractions tables).
 */
export const FeeSupportTable = memo(function FeeSupportTable({
  rows,
  cols,
  busyId,
  canManage,
  isResolved,
  onView,
  onToggle,
  onEdit,
  onDelete,
}: {
  rows: FeeSupportRow[];
  cols: FeeCols;
  busyId: number | null;
  canManage: boolean;
  isResolved: (row: FeeSupportRow) => boolean;
  onView: (row: FeeSupportRow) => void;
  onToggle: (row: FeeSupportRow) => void;
  onEdit: (row: FeeSupportRow) => void;
  onDelete: (row: FeeSupportRow) => void;
}) {
  const visible = COLUMNS.filter((c) => !c.toggle || cols[c.toggle]);
  const tableWidth = visible.reduce((sum, c) => sum + c.width, 0);

  return (
    <View
      className="rounded-2xl bg-white dark:bg-neutral-900 overflow-hidden border border-gray-200 dark:border-neutral-800 mb-3"
    >
      <ScrollView horizontal showsHorizontalScrollIndicator={false} nestedScrollEnabled>
        <View style={{ width: tableWidth }}>
          {/* Header */}
          <View
            className="flex-row items-center bg-gray-50 dark:bg-neutral-800/50 border-b border-gray-200 dark:border-neutral-800"
            style={{ minHeight: HEADER_MIN_HEIGHT }}
          >
            {visible.map((col) => (
              <View
                key={col.key}
                className="justify-center px-4 py-3"
                style={{ width: col.width }}
              >
                <Text
                  numberOfLines={1}
                  className="text-xs font-medium text-gray-500 dark:text-gray-400"
                >
                  {col.label}
                </Text>
              </View>
            ))}
          </View>

          {/* Rows */}
          {rows.map((row, i) => {
            const ctx: RowContext = {
              busy: busyId === row.id,
              canManage,
              resolved: isResolved(row),
              onView: () => onView(row),
              onToggle: () => onToggle(row),
              onEdit: () => onEdit(row),
              onDelete: () => onDelete(row),
            };
            return (
              // Inert row — details open from the eye action only, so the cells
              // (status pill, actions) own every touch.
              <View
                key={row.id}
                accessibilityLabel={row.feeName}
                className={`flex-row items-center ${
                  i < rows.length - 1
                    ? "border-b border-gray-100 dark:border-neutral-800"
                    : ""
                }`}
                style={{ minHeight: ROW_MIN_HEIGHT }}
              >
                {visible.map((col) => (
                  <View
                    key={col.key}
                    className="justify-center px-4 py-3"
                    style={{ width: col.width }}
                  >
                    {col.render(row, ctx)}
                  </View>
                ))}
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
});

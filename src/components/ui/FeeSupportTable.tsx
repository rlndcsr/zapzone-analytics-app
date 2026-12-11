import { Feather, Ionicons } from "@expo/vector-icons";
import { memo, useMemo, type ReactNode } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";

import { DEPOSIT_FLAG_LABEL, type DepositFlag } from "../../lib/pricing/depositFee";
import { feeChargeTypeLabel } from "../../lib/pricing/feeChargeType";
import {
  feeSupportLocationLabel,
  type FeeSupportEntityType,
  type FeeSupportRow,
} from "../../services/feeSupportService";
import { SelectableTable, type TableColumn, type TableSort } from "./SelectableTable";

const PRIMARY = "#0644C7";

/** The web's theme pill (`bg-{theme}-100 text-{theme}`): light blue with blue text. */
const THEME_PILL = "bg-blue-100 dark:bg-blue-900/30";
const THEME_PILL_TEXT = "text-xs font-medium text-[#0644C7] dark:text-blue-300";
const GRAY_PILL = "bg-gray-100 dark:bg-neutral-800";

/** A rounded pill, optionally with an icon, as the web table draws its badges. */
const Pill = ({
  bg,
  textClass,
  icon,
  children,
}: {
  bg: string;
  textClass: string;
  icon?: ReactNode;
  children: ReactNode;
}) => (
  <View className={`flex-row items-center gap-1 self-start px-2 py-1 rounded-full ${bg}`}>
    {icon}
    <Text numberOfLines={1} className={textClass}>
      {children}
    </Text>
  </View>
);

/** Per-entity icon, label and badge tint — the web's Entity Type pill: amber for events,
 *  purple for memberships, theme blue otherwise; Package, Ticket, Layers and Card icons. */
const ENTITY_META: Record<
  FeeSupportEntityType,
  { icon: (color: string) => ReactNode; label: string; bg: string; text: string; tint: string }
> = {
  package: {
    icon: (c) => <Feather name="package" size={11} color={c} />,
    label: "Package",
    bg: THEME_PILL,
    text: THEME_PILL_TEXT,
    tint: PRIMARY,
  },
  attraction: {
    icon: (c) => <Ionicons name="ticket-outline" size={12} color={c} />,
    label: "Attraction",
    bg: THEME_PILL,
    text: THEME_PILL_TEXT,
    tint: PRIMARY,
  },
  event: {
    icon: (c) => <Feather name="layers" size={11} color={c} />,
    label: "Event",
    bg: "bg-amber-100 dark:bg-amber-900/30",
    text: "text-xs font-medium text-amber-800 dark:text-amber-300",
    tint: "#92400E",
  },
  membership: {
    icon: (c) => <Feather name="credit-card" size={11} color={c} />,
    label: "Membership",
    bg: "bg-purple-100 dark:bg-purple-900/30",
    text: "text-xs font-medium text-purple-800 dark:text-purple-300",
    tint: "#6B21A8",
  },
};

/** Status pill with the power icon — theme blue when active, gray when inactive, as on the
 *  web. A toggle when `onPress` is given, a plain label otherwise (read-only role or a fee
 *  whose deposit setting is unresolved, spec 007). */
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
  const tint = active ? PRIMARY : "#6B7280";
  return (
    <Pressable
      onPress={onPress}
      disabled={busy || !onPress}
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityLabel={
        onPress ? (active ? "Deactivate" : "Activate") : active ? "Active" : "Inactive"
      }
      className={`flex-row items-center gap-1 self-start px-2 py-1 rounded-full ${
        active ? THEME_PILL : GRAY_PILL
      }`}
    >
      {busy ? (
        <ActivityIndicator size="small" color={tint} />
      ) : (
        <Feather name="power" size={11} color={tint} />
      )}
      <Text
        className={
          active
            ? THEME_PILL_TEXT
            : "text-xs font-medium text-gray-500 dark:text-gray-400"
        }
      >
        {active ? "Active" : "Inactive"}
      </Text>
    </Pressable>
  );
};

/** "Add on deposit?" as the web table shows it: a theme pill when on the deposit, small gray
 *  text for the order total, and a lighter gray when the server didn't confirm either
 *  (spec 007 data-model §2). */
export const DepositFlagBadge = ({ flag }: { flag: DepositFlag }) => {
  if (flag === "deposit") {
    return (
      <Pill bg={THEME_PILL} textClass={THEME_PILL_TEXT}>
        {DEPOSIT_FLAG_LABEL.deposit}
      </Pill>
    );
  }
  return (
    <Text
      numberOfLines={1}
      className={
        flag === "order"
          ? "text-xs text-gray-500 dark:text-gray-400"
          : "text-xs text-gray-400 dark:text-gray-500"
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

type RowContext = {
  busy: boolean;
  /** Company admin (spec 007 FR-015): the only role that sees mutation controls. */
  canManage: boolean;
  /** False while this fee's deposit setting is unresolved (D1): no status switch, no Delete. */
  resolved: boolean;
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
  /** Sorts from its header, as the web marks it (every column but Actions). */
  sortable: boolean;
  render: (row: FeeSupportRow, ctx: RowContext) => ReactNode;
};

/** The web table's default columns, in its order and labels. */
const COLUMNS: Column[] = [
  {
    key: "feeName",
    label: "Fee Name",
    width: 200,
    sortable: true,
    render: (row) => (
      <Text numberOfLines={2} className="text-sm font-medium text-gray-900 dark:text-white">
        {row.feeName}
      </Text>
    ),
  },
  {
    key: "amount",
    label: "Amount",
    width: 110,
    toggle: "amount",
    sortable: true,
    render: (row) => (
      <Text numberOfLines={1} className="text-sm font-semibold text-gray-900 dark:text-white">
        {row.amountLabel}
      </Text>
    ),
  },
  {
    key: "calculation",
    label: "Calculation",
    width: 140,
    toggle: "calculation",
    sortable: true,
    render: (row) => {
      const percent = row.calculationType === "percentage";
      return (
        <Pill
          bg={THEME_PILL}
          textClass={THEME_PILL_TEXT}
          icon={<Feather name={percent ? "percent" : "dollar-sign"} size={11} color={PRIMARY} />}
        >
          {percent ? "Percentage" : "Fixed"}
        </Pill>
      );
    },
  },
  {
    key: "application",
    label: "Application",
    width: 130,
    toggle: "application",
    sortable: true,
    render: (row) =>
      row.applicationType === "additive" ? (
        <Pill bg={THEME_PILL} textClass={THEME_PILL_TEXT}>
          Additive
        </Pill>
      ) : (
        <Pill bg={GRAY_PILL} textClass="text-xs font-medium text-gray-600 dark:text-gray-300">
          Inclusive
        </Pill>
      ),
  },
  {
    key: "chargeType",
    label: "Charge Type",
    width: 140,
    toggle: "chargeType",
    sortable: true,
    render: (row) => (
      <Pill bg={GRAY_PILL} textClass="text-xs font-medium text-gray-700 dark:text-gray-300">
        {feeChargeTypeLabel(row.chargeType)}
      </Pill>
    ),
  },
  {
    key: "addOnDeposit",
    label: "Add On Deposit",
    width: 170,
    toggle: "addOnDeposit",
    sortable: true,
    render: (row) => <DepositFlagBadge flag={row.depositFlag} />,
  },
  {
    key: "entityType",
    label: "Entity Type",
    width: 150,
    toggle: "entityType",
    sortable: true,
    render: (row) => {
      const entity = ENTITY_META[row.entityType];
      return (
        <Pill bg={entity.bg} textClass={entity.text} icon={entity.icon(entity.tint)}>
          {entity.label}
        </Pill>
      );
    },
  },
  {
    key: "entities",
    label: "Entities",
    width: 120,
    toggle: "entities",
    sortable: true,
    render: (row) =>
      // A count would read "0 item(s)" for a rule that actually covers everything.
      row.appliesToAll ? (
        <Text numberOfLines={1} className="text-xs font-medium text-green-700 dark:text-green-400">
          All
        </Text>
      ) : (
        <Text numberOfLines={1} className="text-xs text-gray-500 dark:text-gray-400">
          {row.entityCount} item(s)
        </Text>
      ),
  },
  {
    key: "location",
    label: "Location",
    width: 200,
    toggle: "location",
    sortable: true,
    render: (row) => (
      <Text numberOfLines={2} className="text-sm text-gray-600 dark:text-gray-300">
        {feeSupportLocationLabel(row)}
      </Text>
    ),
  },
  {
    key: "status",
    label: "Status",
    width: 120,
    toggle: "status",
    sortable: true,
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
    width: 110,
    sortable: false,
    // Edit and Delete only, as on the web table — no view-details button.
    render: (_row, ctx) => (
      <View className="flex-row items-center gap-2">
        {ctx.canManage && (
          <Pressable
            onPress={ctx.onEdit}
            hitSlop={4}
            className="w-8 h-8 rounded-lg items-center justify-center active:bg-gray-100 dark:active:bg-neutral-800"
            accessibilityRole="button"
            accessibilityLabel="Edit fee support"
          >
            <Feather name="edit-2" size={15} color="#374151" />
          </Pressable>
        )}
        {ctx.canManage && ctx.resolved && (
          <Pressable
            onPress={ctx.onDelete}
            hitSlop={4}
            className="w-8 h-8 rounded-lg items-center justify-center active:bg-red-50 dark:active:bg-red-900/30"
            accessibilityRole="button"
            accessibilityLabel="Delete fee support"
          >
            <Feather name="trash-2" size={15} color="#6B7280" />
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
 * Table layout for the Fee Supports list — the web `/fee-supports` table: the same
 * default columns, order, labels and badges, every column but Actions sorting from
 * its header, and (for company admins only, as on the web) a checkbox column with a
 * select-all for the current page. Built on the shared SelectableTable `flat` look.
 * Rows are deliberately NOT tappable, so a stray tap while scrolling sideways does
 * nothing; Edit and Delete sit in the trailing Actions cell. Columns respect the
 * same visibility toggles as the card view, from the same `FeeSupportRow[]`.
 */
export const FeeSupportTable = memo(function FeeSupportTable({
  rows,
  cols,
  busyId,
  canManage,
  isResolved,
  onToggle,
  onEdit,
  onDelete,
  sort,
  onSortPress,
  selectedIds,
  onToggleRow,
  onToggleAll,
}: {
  rows: FeeSupportRow[];
  cols: FeeCols;
  busyId: number | null;
  canManage: boolean;
  isResolved: (row: FeeSupportRow) => boolean;
  onToggle: (row: FeeSupportRow) => void;
  onEdit: (row: FeeSupportRow) => void;
  onDelete: (row: FeeSupportRow) => void;
  /** The column the parent sorted `rows` by; null for the default order. */
  sort: TableSort;
  onSortPress: (key: string) => void;
  /** Omit all three for a role that cannot delete — the checkbox column then disappears. */
  selectedIds?: Set<number>;
  onToggleRow?: (id: number) => void;
  onToggleAll?: () => void;
}) {
  const columns = useMemo<TableColumn<FeeSupportRow>[]>(() => {
    const ctxFor = (row: FeeSupportRow): RowContext => ({
      busy: busyId === row.id,
      canManage,
      resolved: isResolved(row),
      onToggle: () => onToggle(row),
      onEdit: () => onEdit(row),
      onDelete: () => onDelete(row),
    });
    return COLUMNS.filter((c) => !c.toggle || cols[c.toggle]).map((c) => ({
      key: c.key,
      label: c.label,
      width: c.width,
      sortable: c.sortable,
      render: (row: FeeSupportRow) => c.render(row, ctxFor(row)),
    }));
  }, [cols, busyId, canManage, isResolved, onToggle, onEdit, onDelete]);

  return (
    <SelectableTable
      flat
      columns={columns}
      rows={rows}
      rowId={(row) => row.id}
      selectedIds={selectedIds}
      onToggleRow={onToggleRow}
      onToggleAll={onToggleAll}
      rowLabel={(row) => `fee support ${row.feeName}`}
      sort={sort}
      onSortPress={onSortPress}
    />
  );
});

import { Feather } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { useColorScheme } from "nativewind";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ApiError, firstFieldError } from "../../lib/api";
import { markFeeSupportsStale } from "../../lib/hooks/useFeeSupports";
import {
  DEPOSIT_LEGACY_NOTICE,
  DEPOSIT_READ_ONLY_NOTICE,
  DEPOSIT_SUPPORT_TEXT,
  SESSION_ENDED_TEXT,
  UNKNOWN_CREATE_TEXT,
  UNKNOWN_EDIT_TEXT,
  classifyEditDeposit,
  confirmDepositSave,
  depositPayload,
  depositSaveNotice,
  depositSupportFromRows,
  needsDepositProbe,
  validateDepositPercent,
  type DepositFlag,
  type DepositSupport,
  type EditKind,
} from "../../lib/pricing/depositFee";
import { INITIAL_FEE_FORM, feeFormReducer } from "../../lib/pricing/depositFeeForm";
import {
  FEE_CHARGE_TYPE_HINT,
  FEE_CHARGE_TYPE_OPTIONS,
  feeChargeTypePayload,
  type FeeChargeType,
} from "../../lib/pricing/feeChargeType";
import {
  feeReplyOutcome,
  isOwnerCurrent,
  type SessionOwner,
} from "../../lib/pricing/feeMutationOwner";
import { FEE_ADMIN_ONLY_MESSAGE, canManageFees } from "../../lib/pricing/feePermissions";
import { captureOwner, readSessionView } from "../../lib/pricing/feeSessionReader";
import { getActiveLocationId } from "../../lib/location/activeLocationStore";
import {
  getCurrentUser,
  useCurrentUserRole,
  useSessionEpoch,
} from "../../lib/session";
import { useTerminalLocked } from "../../lib/staffTerminal/terminalStore";
import {
  createFeeSupport,
  fetchDepositProbeRows,
  fetchFeeSupport,
  updateFeeSupport,
  type FeeSupportEntityType,
  type FeeSupportInput,
} from "../../services/feeSupportService";
import {
  fetchLocations,
  type LocationOption,
} from "../../services/locationsService";
import { fetchPackages } from "../../services/bookingsService";
import { fetchAttractions } from "../../services/attractionsService";
import { fetchEvents } from "../../services/eventsService";
import { fetchMembershipPlans } from "../../services/membershipPlansService";

const PRIMARY = "#0644C7";

type EntityOption = { id: number; name: string };

const ENTITY: { label: string; value: FeeSupportEntityType }[] = [
  { label: "Packages", value: "package" },
  { label: "Attractions", value: "attraction" },
  { label: "Events", value: "event" },
  { label: "Membership Plans", value: "membership" },
];

/** Lower-case nouns for the "apply to all" copy, e.g. "all membership plans". */
const ENTITY_NOUN: Record<FeeSupportEntityType, { one: string; many: string }> =
  {
    package: { one: "package", many: "packages" },
    attraction: { one: "attraction", many: "attractions" },
    event: { one: "event", many: "events" },
    membership: { one: "membership plan", many: "membership plans" },
  };

/** Web Admin wording for "Add on deposit?" (1857a4d; the Yes hint as of f903085). */
const DEPOSIT_OPTIONS: { value: boolean; label: string; hint: string }[] = [
  {
    value: false,
    label: "No",
    hint: "Added to the order total, like your Venue Fee. Paid with the balance, or right away when the guest pays in full.",
  },
  {
    value: true,
    label: "Yes",
    hint: "A percentage of what the guest pays online by card: the deposit, a full payment, or a balance paid online. Shown at checkout and charged with that payment. Never charged at the desk, including when you book on the booking site while signed in as staff. It also covers packages, attractions or events that have no booking fee setting of their own, as long as all of the venue’s active booking fees share this name and percentage (a company-wide setting counts here only when it applies to all items). Only active settings charge, and only for the items they cover. To stop the fee for a category, set its setting to Inactive. If it is the venue’s only booking fee, that also stops it for the categories it covers.",
  },
];

const DEPOSIT_SURCHARGE_WARNING =
  "Card networks count a fee charged only on card payments as a surcharge, which has its own rules (for example a 3% cap on Visa, no surcharge on debit cards, and limits in some states). Check with your card processor before turning it on.";

/** Edit-only record load: nothing is editable or savable until it succeeds (FR-010). */
type LoadState = "loading" | "failed" | "ready";

/** `session_ended` and `outcome_unknown` are terminal for this mount (FR-011a, FR-027). */
type Phase = "editing" | "outcome_unknown" | "session_ended";

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  required,
  prefix,
  editable = true,
}: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  placeholder?: string;
  keyboardType?: "default" | "number-pad" | "decimal-pad";
  required?: boolean;
  prefix?: string;
  editable?: boolean;
}) {
  return (
    <View className="mb-4">
      <Text className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5">
        {label}
        {required ? " *" : ""}
      </Text>
      <View
        className={`flex-row items-center bg-gray-50 dark:bg-neutral-800 rounded-xl px-3.5 border border-gray-200 dark:border-neutral-700 ${
          editable ? "" : "opacity-60"
        }`}
      >
        {!!prefix && (
          <Text className="text-sm text-gray-500 dark:text-gray-400 mr-1">
            {prefix}
          </Text>
        )}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor="#9CA3AF"
          keyboardType={keyboardType}
          editable={editable}
          className="flex-1 py-3 text-sm text-gray-900 dark:text-white"
        />
      </View>
    </View>
  );
}

function Segmented<T extends string>({
  options,
  value,
  onChange,
  disabled = false,
}: {
  options: { label: string; value: T }[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <View
      className={`flex-row bg-gray-100 dark:bg-neutral-800 rounded-xl p-1 ${
        disabled ? "opacity-50" : ""
      }`}
    >
      {options.map((opt) => {
        const on = value === opt.value;
        return (
          <Pressable
            key={opt.value}
            onPress={() => onChange(opt.value)}
            disabled={disabled}
            accessibilityState={{ selected: on, disabled }}
            className={`flex-1 items-center py-2 rounded-lg ${
              on ? "bg-[#0644C7]" : "bg-transparent"
            }`}
          >
            <Text
              className={`text-[11px] font-semibold ${
                on ? "text-white" : "text-gray-600 dark:text-gray-300"
              }`}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A notice with an optional action, used for the deposit, legacy and read-only states. */
function Notice({
  tone,
  text,
  actionLabel,
  onAction,
}: {
  tone: "info" | "warning";
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const warning = tone === "warning";
  return (
    <View
      className={
        warning
          ? "rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 mb-4 dark:border-amber-900/50 dark:bg-amber-900/20"
          : "rounded-xl border border-blue-100 bg-blue-50 px-3.5 py-3 mb-4 dark:border-blue-900/40 dark:bg-blue-900/20"
      }
    >
      <Text
        className={
          warning
            ? "text-xs leading-4 text-amber-800 dark:text-amber-200"
            : "text-xs leading-4 text-gray-700 dark:text-gray-200"
        }
      >
        {text}
      </Text>
      {!!actionLabel && !!onAction && (
        <Pressable
          onPress={onAction}
          accessibilityRole="button"
          className="self-start mt-2 active:opacity-70"
        >
          <Text className="text-xs font-semibold text-blue-600 dark:text-blue-400">
            {actionLabel}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

/** Full-screen message with Back: the blocked, session-ended and load-failed states. */
function ScreenMessage({
  icon,
  title,
  lines,
  actionLabel,
  onAction,
}: {
  icon: React.ComponentProps<typeof Feather>["name"];
  title: string;
  lines: string[];
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View className="flex-1 items-center justify-center px-8">
      <View className="w-12 h-12 rounded-full bg-gray-100 dark:bg-neutral-800 items-center justify-center mb-4">
        <Feather name={icon} size={22} color="#6B7280" />
      </View>
      <Text className="text-base font-semibold text-gray-900 dark:text-white text-center">
        {title}
      </Text>
      {lines.map((line) => (
        <Text
          key={line}
          className="text-sm text-gray-500 dark:text-gray-400 text-center mt-2"
        >
          {line}
        </Text>
      ))}
      <View className="flex-row gap-3 mt-6">
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          className="px-5 py-3 rounded-xl border border-gray-200 dark:border-neutral-700 active:opacity-70"
        >
          <Text className="text-sm font-semibold text-gray-700 dark:text-gray-200">
            Back
          </Text>
        </Pressable>
        {!!actionLabel && !!onAction && (
          <Pressable
            onPress={onAction}
            accessibilityRole="button"
            className="px-5 py-3 rounded-xl bg-[#0644C7] active:opacity-90"
          >
            <Text className="text-sm font-semibold text-white">{actionLabel}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const CreateFeeSupport = () => {
  const { colorScheme } = useColorScheme();
  const headerIcon = colorScheme === "dark" ? "#ffffff" : "#000000";
  const insets = useSafeAreaInsets();

  const params = useLocalSearchParams<{ id?: string }>();
  const editId = params.id ? Number(params.id) : null;
  const mode: "create" | "edit" = editId != null ? "edit" : "create";

  // Company admins only (FR-014/016); the server's 403 stays the real boundary.
  const role = useCurrentUserRole();
  const capable = canManageFees(role);

  // The session this form belongs to (F2): captured once, never re-taken. A lock, unlock,
  // sign-out or account switch ends the form for good — even if the same employee comes back.
  const [owner] = useState<SessionOwner | null>(() => captureOwner());
  const sessionEpoch = useSessionEpoch();
  const terminalLocked = useTerminalLocked();
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  /** True only while this form's session is still the one in charge. */
  const ownerCurrent = useCallback(
    () => mountedRef.current && isOwnerCurrent(owner, readSessionView()),
    [owner],
  );

  const [phase, setPhase] = useState<Phase>("editing");
  const [endedWhileSaving, setEndedWhileSaving] = useState(false);

  const [form, dispatch] = useReducer(feeFormReducer, INITIAL_FEE_FORM);
  const [feeName, setFeeName] = useState("");
  const [locationId, setLocationId] = useState<number | null>(null);
  const [active, setActive] = useState(true);
  // What the edit form opened with; null until the record loads. A save sends charge_type and
  // add_on_deposit only when the choice differs from these (BR-FEE-003, Q2-A).
  const [loadedChargeType, setLoadedChargeType] = useState<FeeChargeType | null>(null);
  const [loadedFlag, setLoadedFlag] = useState<DepositFlag | null>(null);
  const [load, setLoad] = useState<LoadState>(editId != null ? "loading" : "ready");
  const [loadError, setLoadError] = useState("");
  const [editKind, setEditKind] = useState<EditKind | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [support, setSupport] = useState<DepositSupport>("checking");
  const [supportKey, setSupportKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [editWarning, setEditWarning] = useState<string | null>(null);

  const [locations, setLocations] = useState<LocationOption[]>([]);
  const [entities, setEntities] = useState<EntityOption[]>([]);
  const [entitiesLoading, setEntitiesLoading] = useState(false);

  // End the form as soon as its session stops being current (FR-027). Everything it held is
  // discarded; a save in flight has an unknown outcome. Nothing is resubmitted or reopened.
  useEffect(() => {
    if (phase === "session_ended") return;
    if (isOwnerCurrent(owner, readSessionView())) return;
    setEndedWhileSaving(savingRef.current);
    setPhase("session_ended");
    dispatch({ type: "reset" });
    setFeeName("");
    setLocationId(null);
    setActive(true);
    setLoadedChargeType(null);
    setLoadedFlag(null);
    setEditKind(null);
    setSupport("checking");
    setEntities([]);
    setLocations([]);
    setEditWarning(null);
  }, [sessionEpoch, terminalLocked, owner, phase]);

  const working = capable && phase !== "session_ended" && owner != null;

  useEffect(() => {
    if (!working || !owner) return;
    let cancelled = false;
    fetchLocations(owner.token)
      .then((list) => {
        if (!cancelled && ownerCurrent()) setLocations(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [working, owner, ownerCurrent]);

  // Edit: load the record, classify its deposit configuration (FR-010, FR-012), then prefill.
  useEffect(() => {
    if (editId == null || !working || !owner) return;
    let cancelled = false;
    const controller = new AbortController();
    setLoad("loading");
    setEditKind(null);
    (async () => {
      try {
        const d = await fetchFeeSupport(owner.token, editId);
        if (cancelled || !ownerCurrent()) return;
        const probeRows = needsDepositProbe(d.depositFlag)
          ? await fetchDepositProbeRows(owner.token, controller.signal)
          : null;
        if (cancelled || !ownerCurrent()) return;
        const kind = classifyEditDeposit({ recordId: editId, recordFlag: d.depositFlag, probeRows });
        setFeeName(d.feeName);
        setLocationId(d.locationId);
        setActive(d.isActive);
        setLoadedChargeType(d.chargeType);
        setLoadedFlag(d.depositFlag);
        dispatch({
          type: "loaded",
          detail: {
            calculationType: d.calculationType,
            feeAmount: d.feeAmount,
            applicationType: d.applicationType,
            chargeType: d.chargeType,
            entityType: d.entityType,
            entityIds: d.entityIds,
            appliesToAll: d.appliesToAll,
            depositFlag: d.depositFlag,
          },
        });
        setEditKind(kind);
        setLoad("ready");
      } catch (err) {
        if (cancelled || !ownerCurrent()) return;
        setLoadError(err instanceof Error ? err.message : "Could not load the fee.");
        setLoad("failed");
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [editId, working, owner, ownerCurrent, reloadKey]);

  // Create: decide whether "Yes" can be offered, from existing endpoints only (FR-012a). The
  // result belongs to this form and session; it is never cached or shared.
  useEffect(() => {
    if (editId != null || !working || !owner) return;
    let cancelled = false;
    const controller = new AbortController();
    setSupport("checking");
    fetchDepositProbeRows(owner.token, controller.signal).then((rows) => {
      if (!cancelled && ownerCurrent()) setSupport(depositSupportFromRows(rows));
    });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [editId, working, owner, ownerCurrent, supportKey]);

  const formReady = editId == null || (load === "ready" && editKind != null);
  // A fee whose deposit configuration is unknown is read-only on Mobile (D1).
  const readOnly = editId != null && editKind === "unknown";

  // Load the entity list whenever Entity Type (or location scope) changes. Only the latest
  // request may write, and the reducer ignores a list for another entity type (FR-006a).
  const entityReqRef = useRef(0);
  const loadEntities = useCallback(async () => {
    const user = getCurrentUser();
    if (!owner || !user) return;
    const type = form.entityType;
    const rid = ++entityReqRef.current;
    setEntitiesLoading(true);
    // A company-wide new rule lists the global workspace location's items, as
    // the web does. Never when editing: a saved rule may target items at
    // other locations, and a narrower list would drop them on save.
    const loc = locationId ?? (editId ? undefined : getActiveLocationId());
    const token = owner.token;
    try {
      let list: EntityOption[] = [];
      if (type === "package") {
        list = (await fetchPackages(token, loc)).map((p) => ({
          id: p.id,
          name: p.name,
        }));
      } else if (type === "attraction") {
        list = (
          await fetchAttractions({ token, userId: user.id, locationId: loc })
        ).map((a) => ({ id: a.id, name: a.name }));
      } else if (type === "event") {
        list = (
          await fetchEvents({ token, userId: user.id, locationId: loc })
        ).map((e) => ({ id: e.id, name: e.name }));
      } else {
        list = (await fetchMembershipPlans({ token, locationId: loc })).map(
          (m) => ({ id: m.id, name: m.name }),
        );
      }
      if (rid !== entityReqRef.current || !ownerCurrent()) return;
      setEntities(list);
      dispatch({ type: "itemsLoaded", entityType: type, ids: list.map((e) => e.id) });
    } catch {
      if (rid === entityReqRef.current && ownerCurrent()) setEntities([]);
    } finally {
      if (rid === entityReqRef.current && mountedRef.current) setEntitiesLoading(false);
    }
  }, [form.entityType, locationId, editId, owner, ownerCurrent]);

  useEffect(() => {
    if (working && formReady) loadEntities();
  }, [working, formReady, loadEntities]);

  const preview = useMemo(() => {
    const amt = Number(form.amountText) || 0;
    const base = 100;
    const fee = form.calcType === "percentage" ? base * (amt / 100) : amt;
    const total = form.applicationType === "additive" ? base + fee : base;
    return { fee, total };
  }, [form.amountText, form.calcType, form.applicationType]);

  const allSelected =
    entities.length > 0 && form.selectedIds.length === entities.length;
  const toggleAll = () =>
    dispatch({ type: "setAllItems", ids: allSelected ? [] : entities.map((e) => e.id) });

  // Whether "Add on deposit?" is shown, and whether Yes can be chosen (FR-003, FR-012, FR-012a).
  const showDepositControl = editId == null || editKind === "confirmed";
  const yesAvailable = editId == null ? support === "supported" : editKind === "confirmed";

  const submit = async () => {
    if (savingRef.current || phase !== "editing" || readOnly || !formReady) return;
    // Re-check at the moment of sending, never from what the screen rendered with (FR-017).
    if (!canManageFees(getCurrentUser()?.role)) {
      Alert.alert("Not allowed", FEE_ADMIN_ONLY_MESSAGE);
      return;
    }
    if (!owner || !ownerCurrent()) return; // the session-end effect closes the form
    if (!feeName.trim()) {
      Alert.alert("Name required", "Please enter a fee name.");
      return;
    }
    // "Apply to all" is the alternative to naming items, not an extra on top
    // of it — the same rule the backend enforces.
    if (!form.appliesToAll && form.selectedIds.length === 0) {
      Alert.alert(
        "Select entities",
        "Choose at least one item this fee applies to, or apply it to all of them.",
      );
      return;
    }
    let feeAmount = Number(form.amountText) || 0;
    if (form.deposit) {
      if (!yesAvailable) return; // defensive: Yes is never selectable without support
      const checked = validateDepositPercent(form.amountText);
      if (!checked.ok) {
        Alert.alert("Check the amount", checked.message);
        return;
      }
      feeAmount = checked.value;
    }
    const deposit = depositPayload({ mode, editKind, loaded: loadedFlag, chosen: form.deposit });
    const input: FeeSupportInput = {
      fee_name: feeName.trim(),
      location_id: locationId,
      fee_calculation_type: form.calcType,
      fee_amount: feeAmount,
      fee_application_type: form.applicationType,
      entity_type: form.entityType,
      // The server ignores these when the rule covers everything; sent empty
      // so a stale hand-picked list can't linger on the record.
      entity_ids: form.appliesToAll ? [] : form.selectedIds,
      applies_to_all: form.appliesToAll,
      is_active: active,
      // always on create; on edit only when changed (WS4 Phase 1)
      ...feeChargeTypePayload({
        editing: editId != null,
        loaded: loadedChargeType,
        chosen: form.chargeType,
      }),
      // always on create; on a confirmed edit only when changed (spec 007, Q2-A)
      ...deposit,
    };
    const supportAtSave = support;
    savingRef.current = true;
    setSaving(true);
    setEditWarning(null);
    try {
      const result =
        editId != null
          ? await updateFeeSupport(owner.token, editId, input)
          : await createFeeSupport(owner.token, input);
      markFeeSupportsStale();
      // A reply for a session that has ended may only mark the list for reload (FR-026).
      if (!ownerCurrent()) return;
      const outcome = confirmDepositSave({
        mode,
        editKind,
        support: editId != null ? null : supportAtSave,
        sent: deposit.add_on_deposit,
        loaded: loadedFlag,
        reported: result.reported,
      });
      if (outcome === "confirmed") {
        router.back();
        return;
      }
      // Saved, but the server didn't confirm the deposit setting — never shown as a failure
      // (FR-011). No corrective request is sent.
      const notice = depositSaveNotice(mode, result.reported);
      Alert.alert(notice.title, notice.message, [
        {
          text: "OK",
          onPress: () => {
            if (ownerCurrent()) router.back();
          },
        },
      ]);
    } catch (err) {
      const outcome = feeReplyOutcome(
        owner,
        readSessionView(),
        err instanceof ApiError ? err.status : 0,
      );
      if (outcome === "stale" || !mountedRef.current) {
        markFeeSupportsStale(); // the only effect a previous session's reply may have (FR-026)
        return;
      }
      if (outcome === "unknown") {
        markFeeSupportsStale();
        // The request may have been applied (FR-011a, R5). Never retried automatically, never
        // shown as a failure; the user is pointed at the list before another attempt.
        if (editId != null) setEditWarning(UNKNOWN_EDIT_TEXT);
        else setPhase("outcome_unknown");
        return;
      }
      Alert.alert(
        editId != null ? "Couldn't save changes" : "Couldn't create fee",
        firstFieldError(err) ??
          (err instanceof Error && err.message ? err.message : "Please try again."),
      );
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  };

  const title = editId != null ? "Edit Fee Support" : "Create Fee Support";

  const header = (
    <View className="bg-white dark:bg-neutral-900 pt-12 pb-5 px-5 w-full border-b border-gray-100 dark:border-neutral-800">
      <View className="flex-row items-center justify-between">
        <Pressable
          onPress={() => router.back()}
          className="bg-gray-100 dark:bg-neutral-800 p-2 rounded-full"
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Feather name="chevron-left" size={20} color={headerIcon} />
        </Pressable>
        <Text className="text-gray-900 dark:text-white text-lg font-bold">
          {title}
        </Text>
        <View style={{ width: 36 }} />
      </View>
    </View>
  );

  // A session change ends the form before anything else is considered (FR-016, FR-027).
  if (phase === "session_ended") {
    return (
      <View className="flex-1 bg-gray-50 dark:bg-black">
        {header}
        <ScreenMessage
          icon="lock"
          title="Session ended"
          lines={
            endedWhileSaving
              ? [SESSION_ENDED_TEXT, editId != null ? UNKNOWN_EDIT_TEXT : UNKNOWN_CREATE_TEXT]
              : [SESSION_ENDED_TEXT]
          }
        />
      </View>
    );
  }

  // Not a company admin: no form, no load, no save, no self-navigation (FR-016, Q4-A).
  if (!capable) {
    return (
      <View className="flex-1 bg-gray-50 dark:bg-black">
        {header}
        <ScreenMessage icon="shield" title="Read only" lines={[FEE_ADMIN_ONLY_MESSAGE]} />
      </View>
    );
  }

  if (editId != null && load !== "ready") {
    return (
      <View className="flex-1 bg-gray-50 dark:bg-black">
        {header}
        {load === "loading" ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator color={PRIMARY} />
          </View>
        ) : (
          <ScreenMessage
            icon="alert-circle"
            title="Couldn't load this fee"
            lines={[loadError || "Could not load the fee."]}
            actionLabel="Retry"
            onAction={() => setReloadKey((k) => k + 1)}
          />
        )}
      </View>
    );
  }

  const settingsLocked = readOnly || form.deposit;

  return (
    <View className="flex-1 bg-gray-50 dark:bg-black">
      {header}

      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
      >
        <View className="px-5 pt-5">
          <View className="flex-row items-center gap-2.5 mb-4">
            <View className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-900/20 items-center justify-center">
              <Feather name="dollar-sign" size={18} color={PRIMARY} />
            </View>
            <Text className="text-sm text-gray-500 dark:text-gray-400 flex-1">
              Add a new fee that will be applied to selected packages or
              attractions.
            </Text>
          </View>

          {readOnly && (
            <Notice
              tone="warning"
              text={DEPOSIT_READ_ONLY_NOTICE}
              actionLabel="Check again"
              onAction={() => setReloadKey((k) => k + 1)}
            />
          )}

          <Field
            label="Fee Name"
            required
            value={feeName}
            onChangeText={setFeeName}
            placeholder="e.g., Processing Fee, Service Fee"
            editable={!readOnly}
          />

          {/* Location */}
          <Text className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5">
            Location
          </Text>
          <View
            className={`flex-row flex-wrap gap-2 mb-2 ${readOnly ? "opacity-60" : ""}`}
            pointerEvents={readOnly ? "none" : "auto"}
          >
            <Pressable
              onPress={() => setLocationId(null)}
              className={`px-3.5 py-2 rounded-lg border ${
                locationId === null
                  ? "bg-[#0644C7] border-[#0644C7]"
                  : "bg-white dark:bg-neutral-900 border-gray-200 dark:border-neutral-700"
              }`}
            >
              <Text
                className={`text-xs font-medium ${
                  locationId === null
                    ? "text-white"
                    : "text-gray-600 dark:text-gray-300"
                }`}
              >
                All Locations (Company-wide)
              </Text>
            </Pressable>
            {locations.map((loc) => {
              const on = locationId === loc.id;
              return (
                <Pressable
                  key={loc.id}
                  onPress={() => setLocationId(loc.id)}
                  className={`px-3.5 py-2 rounded-lg border ${
                    on
                      ? "bg-[#0644C7] border-[#0644C7]"
                      : "bg-white dark:bg-neutral-900 border-gray-200 dark:border-neutral-700"
                  }`}
                >
                  <Text
                    className={`text-xs font-medium ${
                      on ? "text-white" : "text-gray-600 dark:text-gray-300"
                    }`}
                  >
                    {loc.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Fee Settings */}
          <View className="mt-2 mb-3 pt-4 border-t border-gray-100 dark:border-neutral-800">
            <View className="flex-row items-center gap-2">
              <Feather name="dollar-sign" size={16} color={PRIMARY} />
              <Text className="text-sm font-bold text-gray-900 dark:text-white">
                Fee Settings
              </Text>
            </View>
            <Text className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
              Define the fee amount and how it&apos;s calculated.
            </Text>
          </View>

          {/* Add on deposit? (Web 1857a4d) */}
          {showDepositControl ? (
            <View className="mb-4">
              <Text className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5">
                Add on deposit?
              </Text>
              {DEPOSIT_OPTIONS.map((opt) => {
                const on = form.deposit === opt.value;
                const disabled = opt.value && !yesAvailable;
                return (
                  <Pressable
                    key={opt.label}
                    onPress={() => dispatch({ type: "setDeposit", value: opt.value })}
                    disabled={disabled}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on, disabled }}
                    accessibilityLabel={`Add on deposit: ${opt.label}`}
                    className={`flex-row items-start gap-3 rounded-xl border p-3 mb-2 bg-gray-50 dark:bg-neutral-800 ${
                      on ? "border-[#0644C7]" : "border-gray-200 dark:border-neutral-700"
                    } ${disabled ? "opacity-50" : ""}`}
                  >
                    <Feather
                      name={on ? "check-circle" : "circle"}
                      size={18}
                      color={on ? PRIMARY : "#9CA3AF"}
                    />
                    <View className="flex-1">
                      <Text className="text-sm font-medium text-gray-800 dark:text-gray-100">
                        {opt.label}
                      </Text>
                      <Text className="mt-0.5 text-xs leading-4 text-gray-500 dark:text-gray-400">
                        {opt.hint}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
              {editId == null && support !== "supported" && (
                <View className="flex-row items-center gap-2 mt-0.5">
                  {support === "checking" && <ActivityIndicator size="small" color={PRIMARY} />}
                  <Text className="flex-1 text-xs text-gray-500 dark:text-gray-400">
                    {DEPOSIT_SUPPORT_TEXT[support]}
                  </Text>
                  {support === "unknown" && (
                    <Pressable
                      onPress={() => setSupportKey((k) => k + 1)}
                      accessibilityRole="button"
                      className="active:opacity-70"
                    >
                      <Text className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                        Check again
                      </Text>
                    </Pressable>
                  )}
                </View>
              )}
              {form.deposit && (
                <Text className="text-xs leading-4 text-amber-700 dark:text-amber-300 mt-2">
                  {DEPOSIT_SURCHARGE_WARNING}
                </Text>
              )}
            </View>
          ) : (
            editKind === "legacy" && <Notice tone="info" text={DEPOSIT_LEGACY_NOTICE} />
          )}

          <View className="flex-row gap-3">
            <View className="flex-1">
              <Text className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5">
                Calculation
              </Text>
              <Segmented
                options={[
                  { label: "Fixed ($)", value: "fixed" },
                  { label: "Percent (%)", value: "percentage" },
                ]}
                value={form.calcType}
                onChange={(value) => dispatch({ type: "setCalcType", value })}
                disabled={settingsLocked}
              />
            </View>
            <View className="w-28">
              <Field
                label={`Amount (${form.calcType === "percentage" ? "%" : "$"})`}
                value={form.amountText}
                onChangeText={(value) => dispatch({ type: "setAmountText", value })}
                placeholder="0"
                keyboardType="decimal-pad"
                prefix={form.calcType === "percentage" ? "%" : "$"}
                editable={!readOnly}
              />
            </View>
          </View>
          <Text className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5">
            Application Type
          </Text>
          <Segmented
            options={[
              { label: "Additive (on top)", value: "additive" },
              { label: "Inclusive", value: "inclusive" },
            ]}
            value={form.applicationType}
            onChange={(value) => dispatch({ type: "setApplicationType", value })}
            disabled={settingsLocked}
          />
          <Text className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5 mt-3">
            Charge Type
          </Text>
          <Segmented
            options={FEE_CHARGE_TYPE_OPTIONS}
            value={form.chargeType}
            onChange={(value) => dispatch({ type: "setChargeType", value })}
            disabled={settingsLocked}
          />
          <Text className="text-xs text-gray-400 dark:text-gray-500 mt-1.5">
            {FEE_CHARGE_TYPE_HINT}
          </Text>
          <View className="bg-blue-50 dark:bg-blue-900/20 rounded-xl px-3 py-2.5 mt-3 mb-1">
            <Text className="text-sm text-gray-600 dark:text-gray-300">
              {form.deposit ? "Preview ($100 paid online): " : "Preview ($100): "}
              <Text className="font-bold text-[#0644C7] dark:text-blue-300">
                +${preview.fee.toFixed(2)}
              </Text>{" "}
              = ${preview.total.toFixed(2)}{" "}
              {form.deposit ? "charged to the card" : "total"}
            </Text>
          </View>

          {/* Apply To */}
          <View className="mt-2 mb-3 pt-4 border-t border-gray-100 dark:border-neutral-800">
            <View className="flex-row items-center gap-2">
              <Feather name="layers" size={16} color={PRIMARY} />
              <Text className="text-sm font-bold text-gray-900 dark:text-white">
                Apply To
              </Text>
            </View>
            <Text className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
              Select which packages, attractions, events, or membership plans
              include this fee.
            </Text>
          </View>
          <Text className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5">
            Entity Type
          </Text>
          <View
            className={`flex-row flex-wrap gap-2 mb-4 ${readOnly ? "opacity-60" : ""}`}
            pointerEvents={readOnly ? "none" : "auto"}
          >
            {ENTITY.map((opt) => {
              const on = form.entityType === opt.value;
              // Fees added on the deposit apply to packages, attractions and events only.
              const locked = form.deposit && opt.value === "membership";
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => dispatch({ type: "setEntityType", value: opt.value })}
                  disabled={locked}
                  accessibilityState={{ selected: on, disabled: locked }}
                  className={`px-3.5 py-2 rounded-lg border ${
                    on
                      ? "bg-[#0644C7] border-[#0644C7]"
                      : "bg-white dark:bg-neutral-900 border-gray-200 dark:border-neutral-700"
                  } ${locked ? "opacity-40" : ""}`}
                >
                  <Text
                    className={`text-xs font-medium ${
                      on ? "text-white" : "text-gray-600 dark:text-gray-300"
                    }`}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* The company-wide option. A fee meant to cover everything used to
              have to be saved as a list of every current item, which stopped
              covering anything added later — this is a rule the server keeps
              re-evaluating instead of a snapshot of today's catalogue. */}
          <Pressable
            onPress={() => dispatch({ type: "setAppliesToAll", value: !form.appliesToAll })}
            disabled={readOnly}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: form.appliesToAll, disabled: readOnly }}
            accessibilityLabel={`Apply to all ${ENTITY_NOUN[form.entityType].many}`}
            className="mb-3 flex-row items-start gap-3 rounded-xl border border-gray-200 bg-gray-50 p-3 active:opacity-80 dark:border-neutral-700 dark:bg-neutral-800"
          >
            <Feather
              name={form.appliesToAll ? "check-square" : "square"}
              size={18}
              color={form.appliesToAll ? PRIMARY : "#9CA3AF"}
            />
            <View className="flex-1">
              <Text className="text-sm font-medium text-gray-800 dark:text-gray-100">
                Apply to all {ENTITY_NOUN[form.entityType].many}
              </Text>
              <Text className="mt-0.5 text-xs leading-4 text-gray-500 dark:text-gray-400">
                Covers every current and future{" "}
                {ENTITY_NOUN[form.entityType].one} automatically, so new ones are
                never missed.
              </Text>
            </View>
          </Pressable>

          <View className="flex-row items-center justify-between mb-1.5">
            <Text className="text-xs font-semibold text-gray-500 dark:text-gray-400">
              Select Items{form.appliesToAll ? "" : " *"}
            </Text>
            {entities.length > 0 && (
              <Pressable onPress={toggleAll} disabled={form.appliesToAll || readOnly}>
                <Text
                  className={`text-xs font-semibold text-blue-600 dark:text-blue-400 ${
                    form.appliesToAll || readOnly ? "opacity-40" : ""
                  }`}
                >
                  {allSelected ? "Clear All" : "Select All"}
                </Text>
              </Pressable>
            )}
          </View>
          <View
            pointerEvents={form.appliesToAll || readOnly ? "none" : "auto"}
            className={`bg-gray-50 dark:bg-neutral-800 rounded-xl border border-gray-200 dark:border-neutral-700 max-h-64 mb-4 ${
              form.appliesToAll || readOnly ? "opacity-40" : ""
            }`}
          >
            {entitiesLoading ? (
              <View className="py-8 items-center">
                <ActivityIndicator color={PRIMARY} />
              </View>
            ) : entities.length === 0 ? (
              <View className="py-8 items-center">
                <Text className="text-sm text-gray-400 dark:text-gray-500">
                  No items available for this type.
                </Text>
              </View>
            ) : (
              <ScrollView nestedScrollEnabled showsVerticalScrollIndicator>
                {entities.map((ent) => {
                  const checked = form.selectedIds.includes(ent.id);
                  return (
                    <Pressable
                      key={ent.id}
                      onPress={() => dispatch({ type: "toggleItem", id: ent.id })}
                      className="flex-row items-center gap-3 px-3.5 py-3 border-b border-gray-100 dark:border-neutral-700"
                    >
                      <View
                        className={`w-5 h-5 rounded-md items-center justify-center border ${
                          checked
                            ? "bg-[#0644C7] border-[#0644C7]"
                            : "border-gray-300 dark:border-neutral-600"
                        }`}
                      >
                        {checked && (
                          <Feather
                            name="check"
                            size={13}
                            color="#FFFFFF"
                            strokeWidth={3}
                          />
                        )}
                      </View>
                      <Text
                        className="text-sm text-gray-800 dark:text-gray-100 flex-1"
                        numberOfLines={1}
                      >
                        {ent.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>

          {/* Active */}
          <View className="flex-row items-center justify-between mb-5 pt-3 border-t border-gray-100 dark:border-neutral-800">
            <Text className="text-sm font-semibold text-gray-800 dark:text-gray-100">
              Active
            </Text>
            <Switch
              value={active}
              onValueChange={setActive}
              disabled={readOnly}
              trackColor={{ false: "#D1D5DB", true: "#0644C7" }}
              thumbColor="#FFFFFF"
            />
          </View>

          {!!editWarning && (
            <Notice
              tone="warning"
              text={editWarning}
              actionLabel="Go to Fee Supports"
              onAction={() => router.dismissTo("/pricing/fee-support" as never)}
            />
          )}

          {phase === "outcome_unknown" ? (
            // The create may have been applied: no Save, no retry, point to the list (FR-011a).
            <View>
              <Notice tone="warning" text={UNKNOWN_CREATE_TEXT} />
              <Pressable
                onPress={() => router.dismissTo("/pricing/fee-support" as never)}
                accessibilityRole="button"
                className="items-center justify-center py-3.5 rounded-xl bg-[#0644C7] active:opacity-90"
              >
                <Text className="text-sm font-semibold text-white">Go to Fee Supports</Text>
              </Pressable>
            </View>
          ) : readOnly ? (
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              className="items-center justify-center py-3.5 rounded-xl border border-gray-200 dark:border-neutral-700"
            >
              <Text className="text-sm font-semibold text-gray-700 dark:text-gray-200">
                Back
              </Text>
            </Pressable>
          ) : (
            <View className="flex-row gap-3">
              <Pressable
                onPress={() => router.back()}
                className="flex-1 items-center justify-center py-3.5 rounded-xl border border-gray-200 dark:border-neutral-700"
              >
                <Text className="text-sm font-semibold text-gray-700 dark:text-gray-200">
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                onPress={submit}
                disabled={saving}
                className="flex-1 flex-row items-center justify-center gap-2 bg-[#0644C7] py-3.5 rounded-xl active:opacity-90"
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text className="text-sm font-semibold text-white">
                    {editId != null ? "Update" : "Create"}
                  </Text>
                )}
              </Pressable>
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
};

export default CreateFeeSupport;

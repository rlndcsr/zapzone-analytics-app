import { Feather } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { useColorScheme } from "nativewind";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";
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

import { WaiverConnectionCard } from "../../components/ui/WaiverConnectionCard";
import { formatDateTimeET } from "../../lib/date/venueTime";
import { OrderQRSheet } from "../../components/ui/OrderQRSheet";
import { getToken } from "../../lib/session";
import { cardLabelFromPayments } from "../../lib/payments/cardLabel";
import {
  PAYMENT_TYPE,
  fetchPaymentsForPayable,
  recordPayment,
  recordPaymentGuarded,
  type PaymentRow,
} from "../../services/paymentsService";
import { ReceiptNumberField } from "../../components/ui/ReceiptNumberField";
import {
  checkReceiptNumber,
  orderVenuePaymentInput,
  receiptNumberError,
} from "../../lib/payments/receiptNumber";
import { recordKey, unconfirmedRecordingFor } from "../../lib/payments/recordingGuard";
import {
  blockedNotice,
  recordedNote,
  recordingNotice,
} from "../../lib/payments/recordingOutcome";
import { confirmDespiteUnconfirmed } from "../../lib/payments/unconfirmedPrompt";
import {
  cancelTicketOrder,
  checkInTicketOrder,
  fetchTicketOrder,
  type TicketOrderDetail,
  type TicketOrderLine,
} from "../../services/ticketOrdersService";
import {
  fetchEntityWaivers,
  type EntityWaivers,
} from "../../services/waiversService";

const PRIMARY = "#0644C7";

type IconName = ComponentProps<typeof Feather>["name"];

const money = (n: number | null | undefined) => `$${Number(n ?? 0).toFixed(2)}`;

const ENDED = ["cancelled", "refunded"];

const STATUS_LABEL: Record<
  string,
  { label: string; wrap: string; text: string }
> = {
  draft: {
    label: "Draft",
    wrap: "bg-gray-100 dark:bg-neutral-800",
    text: "text-gray-800 dark:text-gray-200",
  },
  pending: {
    label: "Pending",
    wrap: "bg-yellow-100 dark:bg-yellow-900/30",
    text: "text-yellow-800 dark:text-yellow-300",
  },
  confirmed: {
    label: "Confirmed",
    wrap: "bg-blue-100 dark:bg-blue-900/30",
    text: "text-blue-800 dark:text-blue-300",
  },
  "checked-in": {
    label: "Checked In",
    wrap: "bg-green-100 dark:bg-green-900/30",
    text: "text-green-800 dark:text-green-300",
  },
  cancelled: {
    label: "Cancelled",
    wrap: "bg-gray-100 dark:bg-neutral-800",
    text: "text-gray-800 dark:text-gray-200",
  },
  refunded: {
    label: "Refunded",
    wrap: "bg-purple-100 dark:bg-purple-900/30",
    text: "text-purple-800 dark:text-purple-300",
  },
};

/**
 * Starts a waivers load for one ticket and returns whether it is still that
 * ticket's newest. Only the newest may fill the card (web parity:
 * WaiverConnectionPanel's latestLoad), so a slow earlier reply can't land last.
 */
function startLineWaiversLoad(
  requests: Record<number, number>,
  lineId: number,
): () => boolean {
  const requestId = (requests[lineId] ?? 0) + 1;
  requests[lineId] = requestId;
  return () => requests[lineId] === requestId;
}

/** "14:00" | "14:00:00" -> "2:00 PM". */
function fmtTime(raw: string | null): string | null {
  if (!raw) return null;
  const m = /(\d{1,2}):(\d{2})/.exec(raw);
  if (!m) return null;
  let hour = Number(m[1]);
  const meridian = hour >= 12 ? "PM" : "AM";
  hour = hour % 12 || 12;
  return `${hour}:${m[2]} ${meridian}`;
}

function methodLabel(method: string | null): string {
  if (method === "authorize.net") return "Card (Authorize.Net)";
  if (method === "paylater") return "Pay Later";
  if (method === "in-store") return "In-Store";
  return method ?? "—";
}

function StatusPill({ status }: { status: string }) {
  const style = STATUS_LABEL[status] ?? STATUS_LABEL.pending;
  return (
    <View className={`self-start rounded-full px-3 py-1 ${style.wrap}`}>
      <Text className={`text-xs font-medium ${style.text}`}>{style.label}</Text>
    </View>
  );
}

/** Icon tile, two to a row; `full` takes the whole row (the customer's email). */
function InfoTile({
  icon,
  label,
  full = false,
  children,
}: {
  icon: IconName;
  label: string;
  full?: boolean;
  children: React.ReactNode;
}) {
  return (
    <View className={`${full ? "w-full" : "w-1/2"} px-2 pb-4`}>
      <View className="flex-row items-start gap-3">
        <View className="h-9 w-9 items-center justify-center rounded-lg bg-[#0644C7]/10">
          <Feather name={icon} size={16} color={PRIMARY} />
        </View>
        <View className="flex-1">
          <Text className="text-xs text-gray-500 dark:text-gray-400">
            {label}
          </Text>
          {children}
        </View>
      </View>
    </View>
  );
}

/** One section of the single details card, divided like the web's. */
function Section({
  last = false,
  children,
}: {
  last?: boolean;
  children: React.ReactNode;
}) {
  return (
    <View
      className={`p-4 ${last ? "" : "border-b border-gray-100 dark:border-neutral-800"}`}
    >
      {children}
    </View>
  );
}

const PAYMENT_PILL: Record<string, string> = {
  completed:
    "bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300",
  refunded:
    "bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300",
  voided:
    "bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300",
};
const PAYMENT_PILL_PENDING =
  "bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-300";

function LineCard({
  line,
  order,
  busy,
  waivers,
  onCheckIn,
  onEdit,
  onWaiversChanged,
}: {
  line: TicketOrderLine;
  order: TicketOrderDetail;
  busy: number | "all" | null;
  /** `undefined` while loading; `null` when the fetch failed (shown as unknown, never as none, like the web). */
  waivers: EntityWaivers | null | undefined;
  onCheckIn: () => void;
  onEdit: () => void;
  onWaiversChanged: () => Promise<void>;
}) {
  const time = fmtTime(line.scheduledTime);
  const unpaid = line.amountPaid < line.totalAmount;
  const status = STATUS_LABEL[line.status] ?? STATUS_LABEL.pending;
  const checkInDisabled =
    busy !== null || order.status === "cancelled" || unpaid;

  return (
    <View className="mb-4 rounded-lg bg-gray-50 p-4 dark:bg-neutral-800/40">
      {/* One row, as on the web: what it is, then what it costs and where it
          stands. */}
      <View className="flex-row items-center gap-3">
        <View className="h-9 w-9 items-center justify-center rounded-lg bg-[#0644C7]/10">
          <Feather
            name={line.type === "event" ? "calendar" : "tag"}
            size={16}
            color={PRIMARY}
          />
        </View>
        <View className="min-w-0 flex-1">
          <Text
            className="text-sm font-medium text-gray-900 dark:text-white"
            numberOfLines={2}
          >
            {line.position}. {line.name}
          </Text>
          <Text className="mt-0.5 text-xs text-gray-600 dark:text-gray-300">
            {line.unitPrice != null
              ? `${line.quantity} × ${money(line.unitPrice)}`
              : `${line.quantity} ${line.quantity === 1 ? "ticket" : "tickets"}`}
            {line.scheduledDate ? ` · ${line.scheduledDate}` : ""}
            {time ? ` at ${time}` : ""}
            {line.referenceNumber ? ` · ${line.referenceNumber}` : ""}
          </Text>
          {line.discountLabels.map((label, i) => (
            <Text
              key={i}
              className="text-[11px] text-green-600 dark:text-green-400"
            >
              {label}
            </Text>
          ))}
          {line.addOns.map((addOn, i) => (
            <Text
              key={`a${i}`}
              className="text-[11px] text-gray-600 dark:text-gray-300"
            >
              + {addOn.quantity}× {addOn.name} · {money(addOn.lineTotal)}
            </Text>
          ))}
        </View>
        <View className="flex-row items-center gap-2">
          <View className="items-end">
            <Text className="text-sm font-semibold text-gray-900 dark:text-white">
              {money(line.totalAmount)}
            </Text>
            {unpaid && (
              <Text className="text-[11px] text-yellow-700 dark:text-yellow-400">
                {money(line.totalAmount - line.amountPaid)} due
              </Text>
            )}
          </View>
          {line.checkedInAt ? (
            <View className="flex-row items-center gap-1 rounded-full bg-green-100 px-2.5 py-1 dark:bg-green-900/40">
              <Feather name="check-circle" size={12} color="#16A34A" />
              <Text className="text-[11px] font-medium text-green-800 dark:text-green-300">
                Checked In
              </Text>
            </View>
          ) : (
            <View className={`rounded-full px-2.5 py-1 ${status.wrap}`}>
              <Text className={`text-[11px] font-medium ${status.text}`}>
                {status.label}
              </Text>
            </View>
          )}
        </View>
      </View>

      <View className="mt-3 flex-row flex-wrap items-center gap-3">
        {!line.checkedInAt && (
          <Pressable
            onPress={onCheckIn}
            disabled={checkInDisabled}
            accessibilityRole="button"
            accessibilityLabel={`Check in ${line.name}`}
            className={`min-h-[34px] flex-row items-center justify-center gap-1.5 rounded-lg bg-[#0644C7] px-3 py-1.5 active:opacity-90 ${
              checkInDisabled ? "opacity-50" : ""
            }`}
          >
            {busy === line.id ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text className="text-xs font-semibold text-white">Check In</Text>
            )}
          </Pressable>
        )}
        <Pressable
          onPress={onEdit}
          accessibilityRole="button"
          accessibilityLabel={`Edit schedule and notes for ${line.name}`}
          className="min-h-[34px] flex-row items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 active:opacity-70 dark:border-neutral-700 dark:bg-neutral-900"
        >
          <Feather name="edit-2" size={13} color="#374151" />
          <Text
            className="text-xs font-medium text-gray-700 dark:text-gray-200"
            numberOfLines={1}
          >
            Edit Schedule & Notes
          </Text>
        </Pressable>
      </View>

      {line.type === "attraction" && (
        <View className="mt-3">
          <WaiverConnectionCard
            type="attraction_purchase"
            id={line.id}
            waivers={waivers ?? null}
            loading={waivers === undefined}
            onChanged={onWaiversChanged}
            loadFailed={waivers === null}
            onRetry={onWaiversChanged}
            compact
            emptyMessage="Covered by this order's waiver — one signature per visit day (see the ticket holding it)."
          />
        </View>
      )}
    </View>
  );
}

export default function OrderDetailsScreen() {
  const insets = useSafeAreaInsets();
  const { colorScheme } = useColorScheme();
  const headerIcon = colorScheme === "dark" ? "#FFFFFF" : "#111827";
  const { id } = useLocalSearchParams<{ id?: string }>();
  const orderId = Number(id);

  const [order, setOrder] = useState<TicketOrderDetail | null>(null);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [waivers, setWaivers] = useState<Record<number, EntityWaivers | null>>(
    {},
  );
  const waiverRequestsRef = useRef<Record<number, number>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkingIn, setCheckingIn] = useState<number | "all" | null>(null);
  const [acting, setActing] = useState<"pay" | "cancel" | null>(null);
  /** Receipt Number for the venue payment (spec 005, web TicketOrderDetails). */
  const [receiptInput, setReceiptInput] = useState("");
  const recordingRef = useRef(false);
  const [showQr, setShowQr] = useState(false);

  const load = useCallback(async () => {
    if (!Number.isInteger(orderId) || orderId <= 0) {
      setError("Order not found");
      setLoading(false);
      return;
    }
    const token = getToken();
    if (!token) {
      setError("Your session has expired. Please sign in again.");
      setLoading(false);
      return;
    }
    try {
      const fetched = await fetchTicketOrder(token, orderId);
      setOrder(fetched);
      setError(null);

      try {
        setPayments(
          await fetchPaymentsForPayable(
            token,
            PAYMENT_TYPE.TICKET_ORDER,
            fetched.id,
          ),
        );
      } catch {
        setPayments([]);
      }

      const attractionLines = fetched.lines.filter(
        (l) => l.type === "attraction",
      );
      const entries = await Promise.all(
        attractionLines.map(async (line) => {
          const isCurrent = startLineWaiversLoad(
            waiverRequestsRef.current,
            line.id,
          );
          let value: EntityWaivers | null;
          try {
            value = await fetchEntityWaivers(
              token,
              "attraction_purchase",
              line.id,
            );
          } catch {
            value = null;
          }
          return { lineId: line.id, value, isCurrent };
        }),
      );
      // A ticket re-read since this load started keeps that newer answer.
      const fresh = new Set(
        entries.filter((e) => e.isCurrent()).map((e) => e.lineId),
      );
      setWaivers((shown) => {
        const next: Record<number, EntityWaivers | null> = {};
        for (const { lineId, value } of entries) {
          if (fresh.has(lineId)) next[lineId] = value;
          else if (lineId in shown) next[lineId] = shown[lineId];
        }
        return next;
      });
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "We could not load that order.",
      );
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const checkIn = useCallback(
    async (lineIds?: number[]) => {
      if (!order) return;
      const token = getToken();
      if (!token) return;
      setCheckingIn(lineIds ? lineIds[0] : "all");
      try {
        const res = await checkInTicketOrder(token, order.id, lineIds);
        const skipped = res.skipped.length
          ? ` — skipped: ${res.skipped.map((s) => s.reason).join(", ")}`
          : "";
        Alert.alert(
          res.checkedIn > 0 ? "Check-in complete" : "Nothing checked in",
          `Checked in ${res.checkedIn}${skipped}`,
        );
        await load();
      } catch (e) {
        Alert.alert(
          "Check-in failed",
          e instanceof Error ? e.message : "Please try again.",
        );
      } finally {
        setCheckingIn(null);
      }
    },
    [order, load],
  );

  const recordVenuePayment = useCallback(async () => {
    // Synchronous: one confirmation dialog, and one recording, at a time.
    if (!order || order.remainingBalance <= 0 || recordingRef.current) return;
    const receiptCheck = checkReceiptNumber(receiptInput);
    if (!receiptCheck.ok) {
      Alert.alert("Receipt Number too long", receiptNumberError(receiptInput) ?? "");
      return;
    }
    const token = getToken();
    if (!token) return;

    // Captured now: the dialog shows exactly what is sent.
    const amount = order.remainingBalance;
    const receipt = receiptCheck.value;
    const target = {
      id: order.id,
      locationId: order.locationId,
      referenceNumber: order.referenceNumber,
    };

    recordingRef.current = true;
    try {
      const key = recordKey("ticket_order", target.id);
      const earlier = key ? unconfirmedRecordingFor(token, key) : null;
      if (earlier && !(await confirmDespiteUnconfirmed("order", money(earlier.amount)))) {
        return;
      }
      const confirmed = await new Promise<boolean>((resolve) => {
        Alert.alert(
          "Record payment",
          `Record ${money(amount)} collected at the venue for ${target.referenceNumber}?${
            receipt ? `\n\nReceipt Number: ${receipt}` : ""
          }`,
          [
            { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
            { text: "Record", onPress: () => resolve(true) },
          ],
          { cancelable: true, onDismiss: () => resolve(false) },
        );
      });
      if (!confirmed) return;

      setActing("pay");
      const outcome = await recordPaymentGuarded({
        token,
        payableType: "ticket_order",
        payableId: target.id,
        amount,
        receipt,
        acknowledgedUnconfirmed: earlier !== null,
        send: () =>
          recordPayment(
            token,
            orderVenuePaymentInput({
              orderId: target.id,
              amount,
              locationId: target.locationId,
              referenceNumber: target.referenceNumber,
              externalReference: receipt,
            }),
          ),
      });

      if (outcome.kind === "stale") return; // signed out or switched account meanwhile
      if (outcome.kind === "blocked") {
        const n = blockedNotice("order");
        Alert.alert(n.title, n.message);
      } else if (outcome.kind === "needsAcknowledgement") {
        Alert.alert(
          "Earlier payment unconfirmed",
          "An earlier payment on this order could not be confirmed. Verify its payments, then record again.",
        );
      } else if (outcome.kind === "recorded") {
        setReceiptInput("");
        const note = recordedNote(outcome);
        if (outcome.matchedExisting) Alert.alert("Already recorded", note ?? "");
        else
          Alert.alert(
            "Payment recorded",
            `Every ticket on the order is settled.${note ? `\n\n${note}` : ""}`,
          );
      } else {
        // Not recorded, or not confirmed: the typed receipt stays for staff.
        const n = recordingNotice(outcome, "order")!;
        Alert.alert(n.title, n.message);
      }
    } finally {
      recordingRef.current = false;
      setActing(null);
    }

    // Reload on its own: a failed reload never changes what was reported above.
    try {
      await load();
    } catch {
      // the screen shows its own load error
    }
  }, [order, receiptInput, load]);

  const cancelOrder = useCallback(() => {
    if (!order) return;
    Alert.alert(
      "Cancel order",
      `Cancel order ${order.referenceNumber}? Every ticket on it will be cancelled.`,
      [
        { text: "Keep order", style: "cancel" },
        {
          text: "Cancel order",
          style: "destructive",
          onPress: async () => {
            const token = getToken();
            if (!token) return;
            setActing("cancel");
            try {
              await cancelTicketOrder(token, order.id);
              Alert.alert(
                "Order cancelled",
                `${order.referenceNumber} was cancelled.`,
              );
              await load();
            } catch (e) {
              Alert.alert(
                "Cancel failed",
                e instanceof Error ? e.message : "Please try again.",
              );
            } finally {
              setActing(null);
            }
          },
        },
      ],
    );
  }, [order, load]);

  /** After a waiver check-in on one ticket, re-read only that ticket's waivers. */
  const reloadLineWaivers = useCallback(async (lineId: number) => {
    const token = getToken();
    if (!token) return;
    const isCurrent = startLineWaiversLoad(waiverRequestsRef.current, lineId);
    try {
      const fresh = await fetchEntityWaivers(
        token,
        "attraction_purchase",
        lineId,
      );
      if (isCurrent()) setWaivers((current) => ({ ...current, [lineId]: fresh }));
    } catch {
      // keep what is on screen; the check-in itself already succeeded
    }
  }, []);

  const openLineEdit = useCallback((line: TicketOrderLine) => {
    router.push({
      pathname:
        line.type === "attraction"
          ? "/attractions/edit-purchase"
          : "/events/edit-purchase",
      params: { id: String(line.id), from: "order" },
    });
  }, []);

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center bg-gray-50 dark:bg-black">
        <ActivityIndicator color={PRIMARY} size="large" />
      </View>
    );
  }

  if (error || !order) {
    return (
      <View className="flex-1 items-center justify-center bg-gray-50 px-8 dark:bg-black">
        <Feather name="alert-circle" size={44} color="#DC2626" />
        <Text className="mt-3 text-center text-xl font-bold text-gray-900 dark:text-white">
          {error ?? "Order not found"}
        </Text>
        <Pressable
          onPress={() => router.back()}
          className="mt-5 rounded-xl bg-[#0644C7] px-5 py-3.5 active:opacity-90"
          accessibilityRole="button"
        >
          <Text className="text-sm font-semibold text-white">
            Back to Bulk Orders
          </Text>
        </Pressable>
      </View>
    );
  }

  const allIn =
    order.lines.length > 0 && order.lines.every((l) => l.checkedInAt);
  const ended = ENDED.includes(order.status);
  // `payments` comes from a separate fetch (the show endpoint doesn't eager-load
  // it) — pick the same card the per-payment rows below would show.
  const orderCardLabel = cardLabelFromPayments(
    payments.map((p) => ({
      status: p.status,
      card_label: p.cardLabel,
      paid_at: p.paidAt,
      created_at: p.createdAt,
      id: p.id,
    })),
  );
  const canRecordPayment = order.remainingBalance > 0 && !ended;
  const canCancel =
    order.amountPaid === 0 &&
    !ENDED.includes(order.status) &&
    order.status !== "checked-in" &&
    !order.lines.some((l) => l.checkedInAt);
  const checkInAllDisabled =
    checkingIn !== null ||
    allIn ||
    order.status === "cancelled" ||
    order.remainingBalance > 0;

  return (
    <View className="flex-1 bg-gray-50 dark:bg-black">
      <View className="z-10 w-full border-b border-gray-100 bg-white px-5 pb-4 pt-12 dark:border-neutral-800 dark:bg-neutral-900">
        <View className="flex-row items-center gap-3">
          <Pressable
            onPress={() => router.back()}
            className="rounded-full bg-gray-100 p-2 dark:bg-neutral-800"
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Feather name="chevron-left" size={20} color={headerIcon} />
          </Pressable>
          <View className="flex-1">
            <Text className="text-lg font-bold text-gray-900 dark:text-white">
              Order Details
            </Text>
            <Text
              className="text-xs text-gray-500 dark:text-gray-400"
              numberOfLines={1}
            >
              Order: {order.referenceNumber}
            </Text>
          </View>
          <Pressable
            onPress={() => setShowQr(true)}
            className="flex-row items-center gap-1.5 rounded-lg bg-[#0644C7] px-3 py-2 active:opacity-90"
            accessibilityRole="button"
            accessibilityLabel="View order QR code"
          >
            <Feather name="grid" size={14} color="#FFFFFF" />
            <Text className="text-xs font-semibold text-white">
              View QR Code
            </Text>
          </Pressable>
        </View>
      </View>

      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={PRIMARY}
            colors={[PRIMARY]}
          />
        }
      >
        <View className="px-5 pt-5">
          {/* Receipt Number for the venue payment — beside Record payment, as on the web. */}
          {canRecordPayment && (
            <ReceiptNumberField
              value={receiptInput}
              onChangeText={setReceiptInput}
              editable={acting === null}
              className="mb-3"
            />
          )}
          {(canRecordPayment || canCancel) && (
            <View className="mb-4 flex-row gap-3">
              {canRecordPayment && (
                <Pressable
                  onPress={recordVenuePayment}
                  disabled={acting !== null}
                  accessibilityRole="button"
                  className={`flex-1 flex-row items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 py-3.5 active:opacity-70 dark:border-amber-900/40 dark:bg-amber-900/20 ${
                    acting !== null ? "opacity-50" : ""
                  }`}
                >
                  {acting === "pay" ? (
                    <ActivityIndicator size="small" color="#D97706" />
                  ) : (
                    <>
                      <Feather name="dollar-sign" size={15} color="#D97706" />
                      <Text className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                        Record {money(order.remainingBalance)}
                      </Text>
                    </>
                  )}
                </Pressable>
              )}
              {canCancel && (
                <Pressable
                  onPress={cancelOrder}
                  disabled={acting !== null}
                  accessibilityRole="button"
                  className={`flex-1 flex-row items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 py-3.5 active:opacity-70 dark:border-red-900/40 dark:bg-red-900/20 ${
                    acting !== null ? "opacity-50" : ""
                  }`}
                >
                  {acting === "cancel" ? (
                    <ActivityIndicator size="small" color="#DC2626" />
                  ) : (
                    <>
                      <Feather name="x-circle" size={15} color="#DC2626" />
                      <Text className="text-xs font-semibold text-red-700 dark:text-red-400">
                        Cancel Order
                      </Text>
                    </>
                  )}
                </Pressable>
              )}
            </View>
          )}

          {/* One card, sectioned like the web TicketOrderDetails. */}
          <View className="overflow-hidden rounded-2xl border border-gray-100 bg-white dark:border-neutral-800 dark:bg-neutral-900">
            {/* Order Information */}
            <Section>
              <Text className="mb-3 text-lg font-semibold text-gray-900 dark:text-white">
                Order Information
              </Text>
              <View className="-mx-2 flex-row flex-wrap">
                <InfoTile icon="user" label="Customer" full>
                  <Text className="text-sm font-medium text-gray-900 dark:text-white">
                    {order.customerName}
                  </Text>
                  {!!order.customerEmail && (
                    <Text className="text-xs text-gray-600 dark:text-gray-400">
                      {order.customerEmail}
                    </Text>
                  )}
                  {!!order.customerPhone && (
                    <Text className="text-xs text-gray-600 dark:text-gray-400">
                      {order.customerPhone}
                    </Text>
                  )}
                </InfoTile>
                <InfoTile icon="calendar" label="Order Date">
                  <Text className="text-sm font-medium text-gray-800 dark:text-white">
                    {order.purchaseDate ?? "—"}
                  </Text>
                </InfoTile>
                <InfoTile icon="check-circle" label="Status">
                  <View className="mt-0.5">
                    <StatusPill status={order.status} />
                  </View>
                </InfoTile>
                <InfoTile icon="map-pin" label="Location">
                  <Text className="text-sm font-medium text-gray-800 dark:text-white">
                    {order.locationName ?? "—"}
                  </Text>
                </InfoTile>
                <InfoTile icon="credit-card" label="Payment Method">
                  <Text className="text-sm font-medium text-gray-900 dark:text-white">
                    {methodLabel(order.paymentMethod)}
                  </Text>
                </InfoTile>
                {!!orderCardLabel && (
                  <InfoTile icon="credit-card" label="Card Used">
                    <Text className="text-sm font-medium text-gray-900 dark:text-white">
                      {orderCardLabel}
                    </Text>
                    <Text className="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">
                      Ask the guest to confirm the last four digits.
                    </Text>
                  </InfoTile>
                )}
                <InfoTile icon="tag" label="Items">
                  <Text className="text-sm font-medium text-gray-900 dark:text-white">
                    {order.itemCount} {order.itemCount === 1 ? "item" : "items"}{" "}
                    · {order.ticketCount} tickets
                    {allIn ? " · all checked in" : ""}
                  </Text>
                </InfoTile>
              </View>

              {/* Extra confirmations — the web's CustomFieldAnswers block. */}
              {order.customFieldResponses.length > 0 && (
                <View className="mt-1 border-t border-gray-100 pt-3 dark:border-neutral-800">
                  <Text className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    Extra confirmations
                  </Text>
                  {order.customFieldResponses.map((r) => (
                    <View
                      key={r.id}
                      className="flex-row items-start gap-2 py-0.5"
                    >
                      <Feather
                        name={r.value ? "check" : "x"}
                        size={15}
                        color={r.value ? "#16a34a" : "#9ca3af"}
                        style={{ marginTop: 2 }}
                      />
                      <Text
                        className={`flex-1 text-sm ${
                          r.value
                            ? "text-gray-800 dark:text-gray-100"
                            : "text-gray-500 dark:text-gray-400"
                        }`}
                      >
                        {r.label}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </Section>

            {/* Tickets on this Order */}
            <Section>
              <View className="mb-3 flex-row items-center justify-between gap-3">
                <Text className="flex-1 text-lg font-semibold text-gray-900 dark:text-white">
                  Tickets on this Order
                </Text>
                <Pressable
                  onPress={() => void checkIn()}
                  disabled={checkInAllDisabled}
                  accessibilityRole="button"
                  accessibilityLabel="Check in every ticket on this order"
                  className={`flex-row items-center gap-1.5 rounded-lg bg-[#0644C7] px-3 py-2 active:opacity-90 ${
                    checkInAllDisabled ? "opacity-50" : ""
                  }`}
                >
                  {checkingIn === "all" ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text className="text-xs font-semibold text-white">
                      {allIn ? "All Checked In" : "Check In All"}
                    </Text>
                  )}
                </Pressable>
              </View>

              {order.lines.length === 0 ? (
                <Text className="py-4 text-center text-sm text-gray-400 dark:text-gray-500">
                  This order has no ticket lines.
                </Text>
              ) : (
                order.lines.map((line) => (
                  <LineCard
                    key={line.id}
                    line={line}
                    order={order}
                    busy={checkingIn}
                    waivers={waivers[line.id]}
                    onCheckIn={() => void checkIn([line.id])}
                    onEdit={() => openLineEdit(line)}
                    onWaiversChanged={() => reloadLineWaivers(line.id)}
                  />
                ))
              )}
            </Section>

            {/* Payment Information */}
            <Section last>
              <Text className="mb-3 text-lg font-semibold text-gray-900 dark:text-white">
                Payment Information
              </Text>

              <View className="-mx-2 flex-row flex-wrap">
                <InfoTile icon="dollar-sign" label="Subtotal">
                  <Text className="text-sm font-medium text-gray-900 dark:text-white">
                    {money(order.subtotal)}
                  </Text>
                  {order.discountAmount > 0 && (
                    <Text className="text-xs text-green-600 dark:text-green-400">
                      −{money(order.discountAmount)} discounts
                    </Text>
                  )}
                  {order.feeTotal > 0 && (
                    <Text className="text-xs text-gray-600 dark:text-gray-400">
                      +{money(order.feeTotal)} fees
                    </Text>
                  )}
                </InfoTile>
                <InfoTile icon="credit-card" label="Total / Paid">
                  <Text className="text-sm font-medium text-gray-900 dark:text-white">
                    {money(order.totalAmount)} / {money(order.amountPaid)}
                  </Text>
                  {order.remainingBalance > 0 && !ended && (
                    <Text className="text-xs font-medium text-yellow-700 dark:text-yellow-400">
                      {money(order.remainingBalance)} due at the venue
                    </Text>
                  )}
                </InfoTile>
              </View>

              {payments.length === 0 ? (
                <Text className="text-sm text-gray-500 dark:text-gray-400">
                  {order.remainingBalance > 0
                    ? "No payments recorded yet — the balance is collected at the venue."
                    : "No payment rows found for this order."}
                </Text>
              ) : (
                <View className="gap-2">
                  {/* One row per payment, as on the web: amount, method, status,
                    card, transaction ID, and when it was taken. */}
                  {payments.map((p) => {
                    const pill = PAYMENT_PILL[p.status] ?? PAYMENT_PILL_PENDING;
                    return (
                      <View
                        key={p.id}
                        className="flex-row flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-gray-50 p-3 dark:bg-neutral-800/40"
                      >
                        <View>
                          <Text className="text-sm font-semibold text-gray-900 dark:text-white">
                            {money(p.amount)}
                          </Text>
                          {p.bookingFee > 0 && (
                            <Text className="text-xs text-gray-500 dark:text-gray-400">
                              + {money(p.bookingFee)} booking fee
                              {p.status === "refunded" || p.status === "voided" ? " returned" : ""}
                            </Text>
                          )}
                        </View>
                        <Text className="text-sm text-gray-600 dark:text-gray-300">
                          {p.methodLabel}
                        </Text>
                        <View className={`rounded-full px-2.5 py-0.5 ${pill}`}>
                          <Text className={`text-xs font-medium ${pill}`}>
                            {p.status}
                          </Text>
                        </View>
                        {!!p.cardLabel && (
                          <Text className="text-xs text-gray-600 dark:text-gray-400">
                            {p.cardLabel}
                          </Text>
                        )}
                        {!!p.transactionId && (
                          <Text
                            className="font-mono text-xs text-gray-500 dark:text-gray-400"
                            numberOfLines={1}
                          >
                            {p.transactionId}
                          </Text>
                        )}
                        <Text className="ml-auto text-xs text-gray-500 dark:text-gray-400">
                          {p.createdAt
                            ? formatDateTimeET(p.createdAt, {
                                month: "short",
                                showZone: false,
                              })
                            : ""}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </Section>
          </View>
        </View>
      </ScrollView>

      <OrderQRSheet
        visible={showQr}
        onClose={() => setShowQr(false)}
        orderId={order.id}
        referenceNumber={order.referenceNumber}
        ticketCount={order.ticketCount}
        customerName={order.customerName}
      />
    </View>
  );
}

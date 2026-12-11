import { Feather } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";

import {
  PAYABLE_LABELS,
  PAYMENT_KIND_LABELS,
  cardMethodLabel,
  cardShowsRecords,
  gatewayNetMath,
  recordsCountLabel,
  sameAmount,
  titleCase,
  type AccountingCardView,
  type CardDetail,
  type CardPayment,
  type CardRecord,
  type CardScope,
} from "../../lib/analytics/accountingCards";
import { formatShortDate } from "../../lib/date/calendar";
import { formatDateET, formatDateTimeET } from "../../lib/date/venueTime";
import { formatMoney } from "../../lib/customers/customerAnalyticsDisplay";
import { getToken } from "../../lib/session";
import { fetchAccountingCardDetail } from "../../services/analyticsService";
import { BottomSheet } from "../ui/BottomSheet";

const PRIMARY = "#0644C7";
const LOAD_FAILED = "The details for this card could not be loaded.";
/** Rows shown before "Show all" — the web modal's ROW_LIMIT. */
const ROW_LIMIT = 200;

const negativeMoney = (n: number) => (Math.abs(n) < 0.005 ? formatMoney(0) : `-${formatMoney(Math.abs(n))}`);
const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const when = (iso: string | null) =>
  formatDateTimeET(iso, { month: "short", showZone: false, separator: ", " });
const day = (value: string | null) =>
  !value ? "—" : /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatShortDate(value) : formatDateET(value, { month: "short" });

const STATUS_TONE: Record<string, string> = {
  completed: "text-green-700 dark:text-green-400",
  pending: "text-amber-700 dark:text-amber-400",
  refunded: "text-orange-700 dark:text-orange-400",
  voided: "text-red-700 dark:text-red-400",
  failed: "text-red-700 dark:text-red-400",
};

function Chip({ label, value, lines = [], negative = false }: { label: string; value: string; lines?: string[]; negative?: boolean }) {
  return (
    <View className="w-[48%] rounded-xl border border-gray-100 bg-gray-50 px-3 py-2 dark:border-neutral-800 dark:bg-neutral-800/40">
      <Text className="text-[11px] font-medium text-gray-500 dark:text-gray-400">{label}</Text>
      <Text
        numberOfLines={1}
        className={`text-base font-semibold ${negative ? "text-red-600 dark:text-red-400" : "text-gray-900 dark:text-white"}`}
      >
        {value}
      </Text>
      {lines.map((line) => (
        <Text key={line} className="text-[10px] text-gray-400 dark:text-gray-500">
          {line}
        </Text>
      ))}
    </View>
  );
}

/** An amount that may be only this report's share of a larger payment: "$40.00 of $50.00". */
function Share({ label, value, full }: { label: string; value: number; full: number }) {
  return (
    <View className="flex-1">
      <Text className="text-[11px] text-gray-500 dark:text-gray-400">{label}</Text>
      <Text className="text-sm font-medium text-gray-900 dark:text-white">{formatMoney(value)}</Text>
      {!sameAmount(value, full) && (
        <Text className="text-[11px] text-gray-500 dark:text-gray-400">of {formatMoney(full)}</Text>
      )}
    </View>
  );
}

function PaymentItem({ payment }: { payment: CardPayment }) {
  return (
    <View className="py-3 border-t border-gray-100 dark:border-neutral-800">
      <View className="flex-row items-start justify-between gap-2">
        <View className="flex-1">
          <Text className="text-sm font-semibold text-gray-900 dark:text-white">
            {payment.reference || "—"}
          </Text>
          <Text className="text-xs text-gray-500 dark:text-gray-400">
            Payment #{payment.id} · {when(payment.paidAt)}
          </Text>
        </View>
        <Text className={`text-xs font-medium ${STATUS_TONE[payment.status] ?? "text-gray-600 dark:text-gray-300"}`}>
          {payment.status ? titleCase(payment.status) : "—"}
        </Text>
      </View>
      <Text className="text-xs text-gray-600 dark:text-gray-300 mt-1">
        {PAYMENT_KIND_LABELS[payment.kind] ?? titleCase(payment.kind)} · {payment.category ?? "Several categories"} ·{" "}
        {cardMethodLabel(payment.method)}
        {payment.cardLabel ? ` · ${payment.cardLabel}` : ""}
      </Text>
      <View className="flex-row gap-3 mt-2">
        <Share label="Amount" value={payment.inReportAmount} full={payment.amount} />
        <Share label="Booking fee" value={payment.inReportFee} full={payment.bookingFee} />
      </View>
      {payment.reversals.map((r) => (
        <View key={r.id} className="flex-row items-center gap-2 mt-2 ml-2 rounded-lg bg-gray-50 px-2.5 py-1.5 dark:bg-neutral-800/40">
          <Feather name="corner-down-right" size={12} color="#9CA3AF" />
          <Text className="flex-1 text-xs text-gray-600 dark:text-gray-300">
            {r.kind === "void" ? "Void" : "Refund"} · Payment #{r.id} · {when(r.at)}
          </Text>
          <View className="items-end">
            <Text className="text-xs font-medium text-red-600 dark:text-red-400">{negativeMoney(r.amount)}</Text>
            {Math.abs(r.bookingFee) >= 0.005 && (
              <Text className="text-[11px] text-red-600 dark:text-red-400">
                {negativeMoney(r.bookingFee)} fee
              </Text>
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <View className="w-1/3 pr-2 mt-1.5">
      <Text className="text-[11px] text-gray-500 dark:text-gray-400">{label}</Text>
      <Text numberOfLines={1} className={`text-xs font-medium ${tone ?? "text-gray-900 dark:text-white"}`}>
        {value}
      </Text>
    </View>
  );
}

function RecordItem({ record }: { record: CardRecord }) {
  return (
    <View className="py-3 border-t border-gray-100 dark:border-neutral-800">
      <View className="flex-row items-start justify-between gap-2">
        <View className="flex-1">
          <Text className="text-sm font-semibold text-gray-900 dark:text-white" numberOfLines={1}>
            {record.name || "—"}
          </Text>
          <Text className="text-xs text-gray-500 dark:text-gray-400">
            {record.reference || "—"} · {PAYABLE_LABELS[record.payableType] ?? "Sale"} #{record.id}
          </Text>
          <Text className="text-xs text-gray-500 dark:text-gray-400">
            {record.category || "—"} · {day(record.date)} · Qty {record.quantity.toLocaleString("en-US")}
          </Text>
          {record.cancelled && (
            <View className="self-start mt-1 rounded-full border border-gray-300 bg-white px-2 py-0.5 dark:border-neutral-600 dark:bg-neutral-900">
              <Text className="text-xs font-medium text-gray-700 dark:text-gray-300">Cancelled</Text>
            </View>
          )}
        </View>
        <View className="items-end">
          <Text className="text-[11px] text-gray-500 dark:text-gray-400">Collected</Text>
          <Text className="text-sm font-semibold text-gray-900 dark:text-white">{formatMoney(record.collected)}</Text>
        </View>
      </View>
      <View className="flex-row flex-wrap">
        <Figure label="Total billed" value={formatMoney(record.totalBilled)} />
        <Figure
          label="Discount"
          value={negativeMoney(record.discount)}
          tone={record.discount > 0 ? "text-red-600 dark:text-red-400" : undefined}
        />
        <Figure label="Tax" value={formatMoney(record.tax)} />
        <Figure label="Paid" value={formatMoney(record.amountPaid)} />
        <Figure label="Booking fee" value={formatMoney(record.bookingFee)} />
        <Figure
          label="Balance"
          value={formatMoney(record.balance)}
          tone={record.balance > 0 ? "text-orange-600 dark:text-orange-400" : undefined}
        />
      </View>
    </View>
  );
}

function Section({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <View className="mt-5">
      <View className="flex-row items-baseline justify-between mb-1">
        <Text className="text-sm font-semibold text-gray-900 dark:text-white">{title}</Text>
        <Text className="text-xs text-gray-500 dark:text-gray-400">{subtitle}</Text>
      </View>
      {children}
    </View>
  );
}

function ShowAll({ shown, total, onPress }: { shown: number; total: number; onPress: () => void }) {
  if (total <= shown) return null;
  return (
    <View className="flex-row items-center justify-between mt-2">
      <Text className="text-xs text-gray-500 dark:text-gray-400">
        Showing {shown.toLocaleString("en-US")} of {total.toLocaleString("en-US")}
      </Text>
      <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button">
        <Text className="text-xs font-semibold text-[#0644C7]">Show all</Text>
      </Pressable>
    </View>
  );
}

/**
 * One accounting card's drill-down (web `CardDetailModal`, zappoint@78beb5d): the unique payments
 * behind it with their refunds and voids, the deposit / full / balance split, booking fees, and —
 * for the record cards and category cards — the bookings and purchases. Read-only.
 */
export function AccountingCardDetailSheet({
  card,
  scope,
  scopeLabel,
  onClose,
}: {
  /** Null when closed. Kept by the caller through the exit animation. */
  card: AccountingCardView | null;
  scope: CardScope | null;
  /** The report's location name, shown until the detail answers. */
  scopeLabel: string;
  onClose: () => void;
}) {
  const visible = !!card && !!scope;
  const [detail, setDetail] = useState<CardDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [allPayments, setAllPayments] = useState(false);
  const [allRecords, setAllRecords] = useState(false);

  const cardKey = card?.key ?? null;
  const scopeKey = scope ? JSON.stringify(scope) : null;

  useEffect(() => {
    setDetail(null);
    setError(null);
    setAllPayments(false);
    setAllRecords(false);
    if (!cardKey || !scopeKey) return;
    const token = getToken();
    if (!token) {
      setError("Not authenticated");
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    fetchAccountingCardDetail(token, cardKey, JSON.parse(scopeKey) as CardScope, controller.signal)
      .then((next) => {
        if (!cancelled) setDetail(next);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error && err.message ? err.message : LOAD_FAILED);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [cardKey, scopeKey, attempt]);

  const isCategory = !!cardKey?.startsWith("category:");
  const value = detail?.value ?? card?.value ?? 0;
  const valueText = !card
    ? ""
    : !card.isCurrency
      ? value.toLocaleString("en-US")
      : card.isNegative
        ? negativeMoney(value)
        : formatMoney(value);
  const totals = detail?.totals;
  const payments = detail?.payments ?? [];
  const records = detail?.records ?? [];
  const shownPayments = allPayments ? payments : payments.slice(0, ROW_LIMIT);
  const shownRecords = allRecords ? records : records.slice(0, ROW_LIMIT);
  const dates = detail
    ? detail.startDate === detail.endDate
      ? formatShortDate(detail.startDate)
      : `${formatShortDate(detail.startDate)} – ${formatShortDate(detail.endDate)}`
    : "";
  const netMath = detail && cardKey === "collected_via_gateway_net" ? gatewayNetMath(detail.totals, value, formatMoney) : null;

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={detail?.label || card?.title || "Card details"}
      subtitle={isCategory ? "Collected by category" : undefined}
    >
      <ScrollView className="px-5" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
        <Text
          className={`text-2xl font-bold ${card?.isNegative ? "text-red-600 dark:text-red-400" : "text-gray-900 dark:text-white"}`}
        >
          {valueText}
        </Text>
        <Text className="text-xs text-gray-500 dark:text-gray-400 mt-1">
          {[
            detail?.locationName || scopeLabel,
            dates,
            detail ? `View: ${detail.viewMode === "booked_on" ? "Created On" : "Booked For"}` : "",
            detail ? (detail.categoryFilter ? `Category: ${detail.categoryFilter}` : "All categories") : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>

        {!detail && !error && (
          <View className="items-center py-12">
            <ActivityIndicator color={PRIMARY} />
            <Text className="text-sm text-gray-500 dark:text-gray-400 mt-2">Loading details…</Text>
          </View>
        )}

        {!!error && (
          <View className="items-center py-10" accessibilityRole="alert">
            <Feather name="alert-triangle" size={24} color="#F59E0B" />
            <Text className="text-sm text-gray-700 dark:text-gray-300 text-center mt-2">{error}</Text>
            <Pressable
              onPress={() => setAttempt((a) => a + 1)}
              className="mt-3 px-4 py-2 rounded-xl border border-gray-300 dark:border-neutral-700 active:opacity-70"
              accessibilityRole="button"
            >
              <Text className="text-sm font-semibold text-gray-700 dark:text-gray-200">Try again</Text>
            </Pressable>
          </View>
        )}

        {detail && totals && (
          <View>
            <View className="flex-row flex-wrap justify-between gap-y-2 mt-4">
              <Chip label="Transactions" value={totals.paymentCount.toLocaleString("en-US")} lines={["Unique payment IDs"]} />
              <Chip label="Deposits" value={formatMoney(totals.deposits)} />
              <Chip label="Full payments" value={formatMoney(totals.fullPayments)} />
              <Chip label="Balance payments" value={formatMoney(totals.balancePayments)} />
              <Chip
                label="Booking fee"
                value={formatMoney(totals.bookingFee)}
                lines={[`Charged ${formatMoney(totals.bookingFeeCharged)}`, `Refunded ${formatMoney(totals.bookingFeeRefunded)}`]}
              />
              <Chip
                label="Reversals"
                value={negativeMoney(totals.reversals)}
                lines={["Refunds and voids"]}
                negative={totals.reversals >= 0.005}
              />
            </View>

            {totals.unlinkedPaid >= 0.005 && (
              <Text className="text-xs text-gray-500 dark:text-gray-400 mt-3">
                {formatMoney(totals.unlinkedPaid)} of what was paid has no payment record (for example, imported
                bookings), so it is not in the payment types above.
              </Text>
            )}

            {!!netMath && <Text className="text-xs text-gray-500 dark:text-gray-400 mt-3">{netMath}</Text>}

            {!!cardKey && cardShowsRecords(cardKey) && (
              <Section title="Bookings & purchases" subtitle={recordsCountLabel(records)}>
                {records.length === 0 ? (
                  <Text className="text-sm text-gray-500 dark:text-gray-400 py-4 text-center">
                    No bookings or purchases for these dates.
                  </Text>
                ) : (
                  shownRecords.map((r) => <RecordItem key={r.key} record={r} />)
                )}
                <ShowAll shown={shownRecords.length} total={records.length} onPress={() => setAllRecords(true)} />
              </Section>
            )}

            <Section title="Payments" subtitle={count(payments.length, "payment", "payments")}>
              {payments.length === 0 ? (
                <Text className="text-sm text-gray-500 dark:text-gray-400 py-4 text-center">
                  No payments for these dates.
                </Text>
              ) : (
                shownPayments.map((p) => <PaymentItem key={p.id} payment={p} />)
              )}
              <ShowAll shown={shownPayments.length} total={payments.length} onPress={() => setAllPayments(true)} />
            </Section>
          </View>
        )}
      </ScrollView>
    </BottomSheet>
  );
}

import { Feather } from "@expo/vector-icons";
import { Link2, ShieldCheck, Tablet, UserCheck, Users } from "lucide-react-native";
import * as Clipboard from "expo-clipboard";
import React from "react";
import { ActivityIndicator, Alert, Pressable, Text, View } from "react-native";

import { cardFromPayments } from "../../lib/payments/cardLabel";
import { resolvePaymentState } from "../../lib/payments/paymentState";
import { formatDuration } from "../../lib/time";
import { launchKioskSession } from "../../lib/waivers/kiosk";
import {
  countLabel,
  entityCoverage,
  peopleOnForm,
} from "../../lib/waivers/waiverCoverage";
import { ConnectedWaiversPanel } from "../ui/ConnectedWaiversPanel";
import { WaiverCoverageLine } from "../ui/WaiverCoverageLine";
import type { BookingDetail } from "../../services/bookingsService";
import type {
  ConnectedWaiver,
  EntityWaivers,
} from "../../services/waiversService";

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const money = (n: number | null | undefined) => `$${Number(n ?? 0).toFixed(2)}`;

/**
 * "• Protective Rage Suit - $24.00 (x2)" — the web's own line, except that the
 * web reads a `price` the API does not send on these rows and prints "$NaN".
 * The charged unit price is what the desk has to be able to read back, so use
 * the resolved one the rest of the app already prices these lines with.
 */
const lineLabel = (name: string, unitPrice: number, quantity: number) =>
  `• ${name} - ${money(unitPrice)}${quantity > 1 ? ` (x${quantity})` : ""}`;

function fmtDate(raw: string | null | undefined): string {
  if (!raw) return "—";
  const d = new Date(`${raw.substring(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return "—";
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

const PRIMARY = "#0644C7";

const PANEL_SHADOW = {
  shadowColor: "#000",
  shadowOpacity: 0.05,
  shadowRadius: 2,
  shadowOffset: { width: 0, height: 1 },
  elevation: 1,
};

/** The web panel's status pills (WaiverConnectionPanel statusStyles). */
const WAIVER_PILL: Record<string, { label: string; box: string; text: string }> = {
  completed: {
    label: "Signed",
    box: "bg-emerald-50 border-emerald-100 dark:bg-emerald-900/20 dark:border-emerald-900/40",
    text: "text-emerald-700 dark:text-emerald-300",
  },
  pending: {
    label: "Not signed",
    box: "bg-amber-50 border-amber-100 dark:bg-amber-900/20 dark:border-amber-900/40",
    text: "text-amber-700 dark:text-amber-300",
  },
  expired: {
    label: "Expired",
    box: "bg-gray-50 border-gray-200 dark:bg-neutral-800 dark:border-neutral-700",
    text: "text-gray-500 dark:text-gray-400",
  },
  replaced: {
    label: "Replaced",
    box: "bg-gray-50 border-gray-200 dark:bg-neutral-800 dark:border-neutral-700",
    text: "text-gray-500 dark:text-gray-400",
  },
  deleted: {
    label: "Deleted",
    box: "bg-red-50 border-red-100 dark:bg-red-900/20 dark:border-red-900/40",
    text: "text-red-700 dark:text-red-300",
  },
};

/** ISO timestamp -> "Dec 8, 12:19 AM" (the web panel's formatDateTime). */
function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  let hour = d.getHours();
  const meridian = hour >= 12 ? "PM" : "AM";
  hour = hour % 12 || 12;
  const minutes = String(d.getMinutes()).padStart(2, "0");
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${hour}:${minutes} ${meridian}`;
}

function fmtTime(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const m = /(\d{2}):(\d{2})/.exec(raw);
  if (!m) return null;
  let hour = Number(m[1]);
  const meridian = hour >= 12 ? "PM" : "AM";
  hour = hour % 12 || 12;
  return `${hour}:${m[2]} ${meridian}`;
}

const titleCase = (s: string) =>
  s.replace(/[_-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * Colour a *booking* status value like the web verify modal. Payment status no
 * longer comes through here — lib/payments/paymentState.ts decides that one.
 */
function statusColor(status: string): string {
  switch (status.toLowerCase()) {
    case "paid":
    case "confirmed":
    case "completed":
    case "checked-in":
      return "text-green-600 dark:text-green-400";
    case "partial":
    case "pending":
      return "text-amber-600 dark:text-amber-400";
    case "cancelled":
    case "refunded":
    case "failed":
      return "text-red-600 dark:text-red-400";
    default:
      return "text-gray-900 dark:text-white";
  }
}

type IconName = React.ComponentProps<typeof Feather>["name"];

/** One icon-led detail tile (icon square + label + value, or a list as children). */
function InfoTile({
  icon,
  label,
  value,
  subValue,
  valueClass = "text-gray-900 dark:text-white",
  full,
  lines = 2,
  children,
}: {
  icon: IconName;
  label: string;
  value?: string;
  subValue?: string | null;
  valueClass?: string;
  full?: boolean;
  /** 0 lets the value run as long as it needs — notes and requests are not clamped. */
  lines?: number;
  /** Rendered in place of `value`, for the tiles that hold a list of lines. */
  children?: React.ReactNode;
}) {
  return (
    <View className={`${full ? "w-full" : "w-1/2"} px-2 mb-4`}>
      <View className="flex-row items-start gap-2.5">
        <View className="h-9 w-9 rounded-lg bg-[#0644C7]/10 items-center justify-center">
          <Feather name={icon} size={16} color="#0644C7" />
        </View>
        <View className="flex-1">
          <Text className="text-[11px] text-gray-400 dark:text-gray-500">
            {label}
          </Text>
          {children ?? (
            <Text
              className={`text-sm font-semibold ${valueClass}`}
              numberOfLines={lines > 0 ? lines : undefined}
            >
              {value}
            </Text>
          )}
          {subValue ? (
            <Text className="text-[11px] text-gray-400 dark:text-gray-500">
              {subValue}
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** Status banner wording and colour, mirroring the web's Booking Details modal. */
const DETAILS_BANNER: Record<
  string,
  { title: string; body: string; icon: IconName; tint: string; box: string }
> = {
  "checked-in": {
    title: "Checked In",
    body: "This booking has been checked in.",
    icon: "check-circle",
    tint: "#16A34A",
    box: "border-green-200 bg-green-50 dark:border-green-900/40 dark:bg-green-900/20",
  },
  completed: {
    title: "Booking Completed",
    body: "This booking has been completed.",
    icon: "check-circle",
    tint: "#2563EB",
    box: "border-blue-200 bg-blue-50 dark:border-blue-900/40 dark:bg-blue-900/20",
  },
  cancelled: {
    title: "Booking Cancelled",
    body: "This booking has been cancelled.",
    icon: "x-circle",
    tint: "#DC2626",
    box: "border-red-200 bg-red-50 dark:border-red-900/40 dark:bg-red-900/20",
  },
  confirmed: {
    title: "Confirmed Booking",
    body: "This booking is confirmed and ready to be checked in.",
    icon: "alert-circle",
    tint: "#CA8A04",
    box: "border-yellow-200 bg-yellow-50 dark:border-yellow-900/40 dark:bg-yellow-900/20",
  },
};

const BANNER_TEXT: Record<string, string> = {
  "checked-in": "text-green-800 dark:text-green-300",
  completed: "text-blue-800 dark:text-blue-300",
  cancelled: "text-red-800 dark:text-red-300",
  confirmed: "text-yellow-800 dark:text-yellow-300",
};

const BANNER_BODY_TEXT: Record<string, string> = {
  "checked-in": "text-green-600 dark:text-green-400",
  completed: "text-blue-600 dark:text-blue-400",
  cancelled: "text-red-600 dark:text-red-400",
  confirmed: "text-yellow-700 dark:text-yellow-400",
};

/** The rich, read-only "Verify Booking Details" body (mirrors the web modal). */
export function VerifyBookingDetails({
  detail,
  waivers,
  onCheckInWaiver,
  onCheckInAllWaivers,
  checkingWaiverId,
  variant = "verify",
  waiversFailed = false,
  onRetryWaivers,
}: {
  detail: BookingDetail;
  waivers: EntityWaivers | null;
  onCheckInWaiver: (waiverId: number) => void;
  /** The web panel's "Check In All (n)", offered when more than one is waiting. */
  onCheckInAllWaivers?: () => void;
  checkingWaiverId: number | "all" | null;
  /** The waiver lookup failed — shown as unknown, never as "none connected". */
  waiversFailed?: boolean;
  onRetryWaivers?: () => Promise<unknown> | void;
  /**
   * "verify" heads the body with the scan review's Scheduled + Valid Booking
   * banners and its "check this person in now?" prompt. "details" heads it with
   * a single status banner instead — the same body reached from a list's
   * Details action, where nothing is being approved.
   */
  variant?: "verify" | "details";
}) {
  const time = fmtTime(detail.time);
  const dateTime = detail.date
    ? `${fmtDate(detail.date)}${time ? ` at ${time}` : ""}`
    : "—";
  const durationLabel = formatDuration(detail.duration, detail.durationUnit);
  const banner = DETAILS_BANNER[(detail.status ?? "").toLowerCase()] ?? null;
  const payment = resolvePaymentState({
    payment_status: detail.paymentStatus,
    total_amount: detail.totalAmount,
    amount_paid: detail.amountPaid,
  });
  // The card the guest actually paid with, picked from the payment history the
  // same way the web's modal picks it — not the booking's stored method.
  const card = cardFromPayments(detail.payments);

  const [launchingKiosk, setLaunchingKiosk] = React.useState(false);
  const checkableCount =
    waivers?.waivers.filter((w) => w.status === "completed" && !w.checkedIn).length ?? 0;

  const openKiosk = async () => {
    setLaunchingKiosk(true);
    try {
      await launchKioskSession("booking", detail.id);
    } finally {
      setLaunchingKiosk(false);
    }
  };

  const copyLink = async (w: ConnectedWaiver) => {
    if (!w.signingUrl) return;
    try {
      await Clipboard.setStringAsync(w.signingUrl);
      Alert.alert("Link copied", "The waiver link was copied to your clipboard.");
    } catch {
      Alert.alert("Copy failed", "Could not copy the waiver link.");
    }
  };

  return (
    <View>
      {variant === "details" ? (
        /* One status banner — the head of the web's Booking Details modal. */
        banner && (
          <View className={`flex-row gap-3 rounded-2xl border p-4 ${banner.box}`}>
            <Feather name={banner.icon} size={18} color={banner.tint} />
            <View className="flex-1">
              <Text
                className={`text-base font-bold ${
                  BANNER_TEXT[detail.status?.toLowerCase() ?? ""] ??
                  "text-gray-900 dark:text-white"
                }`}
              >
                {banner.title}
              </Text>
              <Text
                className={`mt-0.5 text-sm ${
                  BANNER_BODY_TEXT[detail.status?.toLowerCase() ?? ""] ??
                  "text-gray-600 dark:text-gray-300"
                }`}
              >
                {banner.body}
              </Text>
            </View>
          </View>
        )
      ) : (
        <>
          {/* Scheduled banner */}
          <View className="rounded-2xl border border-blue-100 bg-blue-50/70 p-4 dark:border-blue-900/40 dark:bg-blue-900/20">
            <View className="flex-row items-center justify-center gap-2">
              <Feather name="clock" size={18} color="#0644C7" />
              <Text className="text-base font-bold text-[#0644C7] dark:text-blue-300">
                {time ? `Scheduled for ${time}` : "Scheduled"}
              </Text>
            </View>
            {!!detail.date && (
              <Text className="mt-1 text-center text-sm text-gray-600 dark:text-gray-300">
                {fmtDate(detail.date)}
              </Text>
            )}
            <Text className="mt-2 text-center text-sm text-[#0644C7] dark:text-blue-300">
              Would you like to check this person in now?
            </Text>
          </View>

          {/* Valid booking banner */}
          <View className="mt-4 rounded-2xl border border-green-100 bg-green-50/70 p-4 dark:border-green-900/40 dark:bg-green-900/20">
            <View className="flex-row items-center gap-2">
              <Feather name="check-circle" size={18} color="#16A34A" />
              <Text className="text-base font-bold text-green-700 dark:text-green-400">
                Valid Booking
              </Text>
            </View>
            <Text className="mt-0.5 text-sm text-green-700/90 dark:text-green-400/90">
              This booking is ready to be checked in.
            </Text>
          </View>
        </>
      )}

      {/* Waivers — the web's WaiverConnectionPanel, row for row */}
      {waivers && (
        <View
          className="mt-4 rounded-xl border border-gray-100 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900"
          style={PANEL_SHADOW}
        >
          <View className="mb-2 flex-row flex-wrap items-center justify-between gap-2">
            <View className="flex-row items-center gap-2">
              <ShieldCheck size={16} color={PRIMARY} />
              <Text className="text-sm font-bold text-gray-900 dark:text-white">Waivers</Text>
            </View>
            <View className="flex-row flex-wrap items-center gap-2">
              {/* Kiosk — opens a prefilled session (Already Completed / form). */}
              <Pressable
                onPress={openKiosk}
                disabled={launchingKiosk}
                hitSlop={6}
                className="flex-row items-center gap-1 rounded px-2 py-1 active:bg-blue-50"
                style={launchingKiosk ? { opacity: 0.5 } : undefined}
                accessibilityRole="button"
                accessibilityLabel="Open waiver kiosk"
              >
                <Tablet size={12} color={PRIMARY} />
                <Text className="text-[11px] font-semibold text-[#0644C7] dark:text-blue-300">
                  {launchingKiosk
                    ? "…"
                    : waivers.summary.total === 0
                      ? "Prefilled kiosk"
                      : "Kiosk"}
                </Text>
              </Pressable>
              {!!onCheckInAllWaivers && checkableCount > 1 && (
                <Pressable
                  onPress={onCheckInAllWaivers}
                  disabled={checkingWaiverId != null}
                  className="flex-row items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 active:bg-emerald-700"
                  style={checkingWaiverId != null ? { opacity: 0.5 } : undefined}
                  accessibilityRole="button"
                  accessibilityLabel={`Check in all ${checkableCount} waivers`}
                >
                  {checkingWaiverId === "all" ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <UserCheck size={12} color="#FFFFFF" />
                  )}
                  <Text className="text-[11px] font-semibold text-white">
                    Check In All ({checkableCount})
                  </Text>
                </Pressable>
              )}
            </View>
          </View>

          {waivers.waivers.length > 0 ? (
            <>
              <View className="mb-3">
                <WaiverCoverageLine coverage={entityCoverage(waivers)} />
              </View>

              {waivers.waivers.map((w, i) => {
                const pill = WAIVER_PILL[w.status] ?? WAIVER_PILL.pending;
                const checking = checkingWaiverId === w.id;
                const canCheckIn = w.status === "completed" && !w.checkedIn;
                const signedAt = fmtDateTime(w.submittedAt);
                const checkedAt = fmtDateTime(w.checkedInAt);
                return (
                  <View
                    key={w.id}
                    className={`flex-row items-start justify-between gap-3 py-2.5 ${
                      i > 0 ? "border-t border-gray-50 dark:border-neutral-800" : ""
                    }`}
                  >
                    <View className="flex-1">
                      <View className="flex-row flex-wrap items-center gap-2">
                        <Text
                          className="text-sm font-medium text-gray-900 dark:text-white"
                          numberOfLines={1}
                        >
                          {w.displayName || w.adultName}
                        </Text>
                        <View className={`rounded-full border px-1.5 py-0.5 ${pill.box}`}>
                          <Text className={`text-[10px] font-semibold ${pill.text}`}>
                            {pill.label}
                          </Text>
                        </View>
                        {peopleOnForm(w) > 1 && (
                          <View className="flex-row items-center gap-0.5 rounded-full border border-gray-200 bg-gray-50 px-1.5 py-0.5 dark:border-neutral-700 dark:bg-neutral-800">
                            <Users size={10} color="#374151" />
                            <Text className="text-[10px] font-semibold text-gray-700 dark:text-gray-300">
                              {countLabel(peopleOnForm(w), "participant", "participants")}
                            </Text>
                          </View>
                        )}
                        {w.checkedIn ? (
                          <View className="flex-row items-center gap-0.5 rounded-full border border-emerald-100 bg-emerald-50 px-1.5 py-0.5 dark:border-emerald-900/40 dark:bg-emerald-900/20">
                            <UserCheck size={10} color="#047857" />
                            <Text className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                              Checked In
                            </Text>
                          </View>
                        ) : (
                          <View className="rounded-full border border-gray-200 bg-gray-50 px-1.5 py-0.5 dark:border-neutral-700 dark:bg-neutral-800">
                            <Text className="text-[10px] font-semibold text-gray-400">
                              Not Checked In
                            </Text>
                          </View>
                        )}
                      </View>
                      <Text className="mt-0.5 text-[11px] text-gray-400 dark:text-gray-500">
                        {w.template ? `${w.template} · ` : ""}
                        {w.selectedDate ? fmtDate(w.selectedDate) : ""}
                        {w.minors.length > 0
                          ? ` · ${w.status === "completed" ? "Minors covered by this waiver" : "Minors"}: ${w.minors.join(", ")}`
                          : ""}
                        {signedAt ? ` · Signed ${signedAt}` : ""}
                        {checkedAt ? ` · Checked in ${checkedAt}` : ""}
                      </Text>
                    </View>

                    <View className="flex-row items-center gap-1">
                      {/* Copy link — only pending waivers still have one. */}
                      {w.status === "pending" && !!w.signingUrl && (
                        <Pressable
                          onPress={() => copyLink(w)}
                          hitSlop={6}
                          className="flex-row items-center gap-1 rounded px-2 py-1 active:bg-blue-50"
                          accessibilityRole="button"
                          accessibilityLabel="Copy waiver link"
                        >
                          <Link2 size={12} color={PRIMARY} />
                          <Text className="text-[11px] font-semibold text-[#0644C7] dark:text-blue-300">
                            Copy link
                          </Text>
                        </Pressable>
                      )}
                      {canCheckIn && (
                        <Pressable
                          onPress={() => onCheckInWaiver(w.id)}
                          disabled={checkingWaiverId != null}
                          className="flex-row items-center gap-1 rounded-lg border border-emerald-100 bg-emerald-50 px-2 py-1 active:bg-emerald-100 dark:border-emerald-900/40 dark:bg-emerald-900/20"
                          style={checkingWaiverId != null ? { opacity: 0.5 } : undefined}
                          accessibilityRole="button"
                          accessibilityLabel="Check in this waiver"
                        >
                          {checking ? (
                            <ActivityIndicator size="small" color="#047857" />
                          ) : (
                            <UserCheck size={12} color="#047857" />
                          )}
                          <Text className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            Check In
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                );
              })}
            </>
          ) : (
            <Text className="text-xs text-gray-400 dark:text-gray-500">
              No waiver connected to this booking.
            </Text>
          )}
        </View>
      )}
      {!waivers && waiversFailed && (
        <View
          className="mt-4 rounded-xl border border-gray-100 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900"
          style={PANEL_SHADOW}
        >
          <View className="mb-2 flex-row items-center gap-2">
            <ShieldCheck size={16} color={PRIMARY} />
            <Text className="text-sm font-bold text-gray-900 dark:text-white">
              Waivers
            </Text>
          </View>
          <ConnectedWaiversPanel
            sourceType="booking"
            sourceId={detail.id}
            entityLabel="booking"
            waivers={null}
            loading={false}
            loadFailed
            onRetry={onRetryWaivers}
          />
        </View>
      )}

      {/* Booking information */}
      <View className="mt-4 rounded-2xl border border-gray-100 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
        <Text className="mb-3 text-base font-bold text-gray-900 dark:text-white">
          Booking Information
        </Text>

        <View className="flex-row flex-wrap -mx-2">
          <InfoTile
            icon="hash"
            label="Reference Number"
            value={detail.referenceNumber ? `#${detail.referenceNumber}` : "—"}
          />
          <InfoTile icon="user" label="Customer" value={detail.customerName} />
          <InfoTile icon="package" label="Package" value={detail.packageName} full />
          <InfoTile icon="calendar" label="Date & Time" value={dateTime} />
          <InfoTile
            icon="users"
            label="Participants"
            value={`${detail.participants}`}
          />
          <InfoTile icon="clock" label="Duration" value={durationLabel} />
          <InfoTile
            icon="dollar-sign"
            label="Total Amount"
            value={money(detail.totalAmount)}
          />
          <InfoTile
            icon="dollar-sign"
            label="Amount Paid"
            value={money(detail.amountPaid)}
          />
          {detail.discountAmount > 0 && (
            <InfoTile
              icon="dollar-sign"
              label="Discount Amount"
              value={money(detail.discountAmount)}
            />
          )}
        </View>

        {/* Applied fees */}
        {detail.appliedFees.length > 0 && (
          <View className="mt-1 border-t border-gray-100 pt-3 dark:border-neutral-800">
            <Text className="mb-2 text-sm font-semibold text-gray-900 dark:text-white">
              Applied Fees
            </Text>
            {detail.appliedFees.map((fee, i) => (
              <View
                key={`${fee.name}-${i}`}
                className="flex-row items-center justify-between py-1"
              >
                <Text className="text-sm text-gray-600 dark:text-gray-300">
                  {fee.name}{" "}
                  <Text className="text-xs text-gray-400">
                    ({titleCase(fee.applicationType)})
                  </Text>
                </Text>
                <Text className="text-sm font-semibold text-red-500">
                  +{money(fee.amount)}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* Applied discounts — what came off, against the fees that went on. */}
        {detail.appliedDiscounts.length > 0 && (
          <View className="mt-1 border-t border-gray-100 pt-3 dark:border-neutral-800">
            <Text className="mb-2 text-sm font-semibold text-gray-900 dark:text-white">
              Applied Discounts
            </Text>
            {detail.appliedDiscounts.map((discount, i) => (
              <View
                key={`${discount.name}-${i}`}
                className="flex-row items-center justify-between py-1"
              >
                <Text className="flex-1 pr-2 text-sm text-gray-600 dark:text-gray-300">
                  {discount.name}
                  {!!discount.type && (
                    <Text className="text-xs text-gray-400">
                      {" "}
                      ({titleCase(discount.type)})
                    </Text>
                  )}
                </Text>
                <Text className="text-sm font-semibold text-green-600">
                  -{money(discount.amount)}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* Payment / status / contact / space / guest of honor */}
        <View className="mt-3 flex-row flex-wrap -mx-2 border-t border-gray-100 pt-4 dark:border-neutral-800">
          {!!detail.paymentMethod && (
            <InfoTile
              icon="credit-card"
              label="Payment Method"
              value={titleCase(detail.paymentMethod)}
            />
          )}
          {/* Its own tile, as on the web — the hint below it is what the desk acts on. */}
          {!!card && (
            <InfoTile
              icon="credit-card"
              label="Card Used"
              value={card.label}
              subValue="Ask the guest to confirm the last four digits."
            />
          )}
          <InfoTile
            icon="dollar-sign"
            label="Payment Status"
            // Not `titleCase(paymentStatus)`: the stored word alone can't say
            // whether anything is owed (it misses a part payment that has since
            // settled, and a refund), and amber said "nearly" where the desk
            // needs "yes" or "no".
            value={payment.label}
            valueClass={payment.amountClass}
          />
          <InfoTile
            icon="check-circle"
            label="Booking Status"
            value={titleCase(detail.status)}
            valueClass={statusColor(detail.status)}
          />
          {!!detail.customerEmail && (
            <InfoTile icon="mail" label="Email" value={detail.customerEmail} full />
          )}
          {!!detail.customerPhone && (
            <InfoTile
              icon="smartphone"
              label="Phone"
              value={detail.customerPhone}
            />
          )}
          {!!detail.locationName && (
            <InfoTile
              icon="home"
              label="Location"
              value={detail.locationName}
              subValue={detail.locationAddress}
              full
            />
          )}
          {!!detail.roomName && (
            <InfoTile icon="grid" label="Space" value={detail.roomName} full />
          )}
          {!!detail.guestOfHonorName && (
            <InfoTile
              icon="user"
              label="Guest of Honor"
              value={detail.guestOfHonorName}
              subValue={
                detail.guestOfHonorAge != null
                  ? `${detail.guestOfHonorAge} years old`
                  : null
              }
              full
            />
          )}

          {/* What the party has bought beyond the package — the desk hands these
              over at check-in, so they belong on the same screen as the booking. */}
          {detail.attractions.length > 0 && (
            <InfoTile
              icon="package"
              label={`Attractions (${detail.attractions.length})`}
              full
            >
              {detail.attractions.map((attraction, i) => (
                <Text
                  key={`attraction-${attraction.id}-${i}`}
                  className="text-sm font-semibold text-gray-900 dark:text-white"
                >
                  {lineLabel(
                    attraction.name,
                    attraction.priceAtBooking,
                    attraction.quantity,
                  )}
                </Text>
              ))}
            </InfoTile>
          )}

          {detail.addOns.length > 0 && (
            <InfoTile
              icon="package"
              label={`Add-Ons (${detail.addOns.length})`}
              full
            >
              {detail.addOns.map((addOn, i) => (
                <Text
                  key={`addon-${addOn.id}-${i}`}
                  className="text-sm font-semibold text-gray-900 dark:text-white"
                >
                  {lineLabel(addOn.name, addOn.unitPrice, addOn.quantity)}
                </Text>
              ))}
            </InfoTile>
          )}

          {!!detail.specialRequests && (
            <InfoTile
              icon="alert-circle"
              label="Special Requests"
              value={detail.specialRequests}
              lines={0}
              full
            />
          )}

          {!!detail.customerNotes && (
            <InfoTile
              icon="alert-circle"
              label="Customer Notes"
              value={detail.customerNotes}
              lines={0}
              full
            />
          )}
        </View>

        {/* Internal staff notes — read-only here. This is the desk's scan review,
            not the booking's editor, so it shows what is written, nothing more. */}
        {!!detail.internalNotes && (
          <View className="flex-row items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/40 dark:bg-amber-900/20">
            <View className="h-9 w-9 items-center justify-center rounded-lg bg-amber-100 dark:bg-amber-900/40">
              <Feather name="alert-circle" size={16} color="#D97706" />
            </View>
            <View className="flex-1">
              <View className="flex-row items-center gap-2">
                <Text className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                  Internal Staff Notes
                </Text>
                <View className="rounded bg-amber-100 px-1.5 py-0.5 dark:bg-amber-900/40">
                  <Text className="text-[10px] text-amber-700 dark:text-amber-300">
                    Staff Only
                  </Text>
                </View>
              </View>
              <Text className="text-sm font-semibold text-gray-900 dark:text-white">
                {detail.internalNotes}
              </Text>
            </View>
          </View>
        )}
      </View>
    </View>
  );
}

import { Feather } from "@expo/vector-icons";
import { FileSignature } from "lucide-react-native";
import React, { useRef } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";

import { formatDateTimeET } from "../../lib/date/venueTime";
import { countLabel } from "../../lib/waivers/waiverCoverage";
import { formatDateLong } from "../../lib/waivers/returningCustomers";
import type { ScannedWaiver } from "../../services/waiversService";
import { CenterModal } from "../ui/CenterModal";

const PRIMARY = "#0644C7";

const LABEL = "mb-1 text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400";
const VALUE = "text-sm text-gray-900 dark:text-white";

type Props = {
  waiver: ScannedWaiver | null;
  busy: boolean;
  /** A refusal from the last check-in attempt, shown inside the dialog. */
  notice?: string | null;
  onClose: () => void;
  onCheckIn: () => void;
};

/**
 * The scanned / opened waiver, as the web Check-In page's waiver dialog
 * (zappoint CheckIn.tsx) shows it: who it's for, the visit date and
 * location, who it covers, and Close / Check In Waiver.
 */
export function WaiverDetailsModal({ waiver: current, busy, notice, onClose, onCheckIn }: Props) {
  // Keep the last waiver on the card while it animates out.
  const last = useRef<ScannedWaiver | null>(null);
  if (current) last.current = current;
  const waiver = current ?? last.current;
  const canCheckIn = !!waiver && waiver.isSigned && !waiver.checkedInAt;

  return (
    <CenterModal visible={!!current} onClose={busy ? () => {} : onClose}>
      {waiver && (
        <View
          className="overflow-hidden rounded-xl bg-white dark:bg-neutral-900"
          style={{ maxHeight: "90%" }}
        >
          {/* Header */}
          <View className="flex-row items-start justify-between gap-3 border-b border-gray-200 p-5 dark:border-neutral-800">
            <View className="flex-1 flex-row items-center gap-3">
              <View className="rounded-lg bg-blue-100 p-2 dark:bg-blue-900/30">
                <FileSignature size={20} color={PRIMARY} />
              </View>
              <View className="flex-1">
                <Text className="text-lg font-semibold text-gray-900 dark:text-white">
                  Waiver
                </Text>
                <Text
                  className="text-xs text-gray-500 dark:text-gray-400"
                  style={{ fontFamily: "monospace" }}
                  numberOfLines={1}
                >
                  {waiver.referenceNumber || `#${waiver.id}`}
                </Text>
              </View>
            </View>
            <Pressable
              onPress={onClose}
              disabled={busy}
              hitSlop={8}
              className="rounded-md p-1 active:bg-gray-100 dark:active:bg-neutral-800"
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Feather name="x" size={20} color="#9CA3AF" />
            </Pressable>
          </View>

          {/* Body */}
          <ScrollView bounces={false} contentContainerStyle={{ padding: 20, gap: 16 }}>
            <View>
              <Text className={LABEL}>{waiver.isSigned ? "Signed by" : "Waiver for"}</Text>
              {!!waiver.adultName && (
                <Text className="text-base font-medium text-gray-900 dark:text-white">
                  {waiver.adultName}
                </Text>
              )}
              {!!waiver.templateTitle && (
                <Text className="text-sm text-gray-500 dark:text-gray-400">
                  {waiver.templateTitle}
                </Text>
              )}
            </View>

            <View className="flex-row gap-4">
              <View className="flex-1">
                <Text className={LABEL}>Visit date</Text>
                <Text className={VALUE}>{formatDateLong(waiver.selectedDate)}</Text>
              </View>
              <View className="flex-1">
                <Text className={LABEL}>Location</Text>
                <Text className={VALUE}>{waiver.locationName ?? "—"}</Text>
              </View>
            </View>

            <View>
              <Text className={LABEL}>Participants covered</Text>
              <Text className={VALUE}>
                {waiver.isSigned
                  ? `${1 + waiver.minorsCount} — ${
                      waiver.minorsCount === 0
                        ? "the signer"
                        : `the signer and ${countLabel(waiver.minorsCount, "minor", "minors")}`
                    }`
                  : "None until this waiver is signed"}
              </Text>
            </View>

            {waiver.minorsCount > 0 && (
              <View>
                <Text className={LABEL}>
                  Minors covered by this waiver ({waiver.minorsCount})
                </Text>
                {waiver.minors.map((minor) => (
                  <Text key={minor.id} className={VALUE}>
                    {minor.name}
                  </Text>
                ))}
              </View>
            )}

            {!waiver.isSigned && (
              <View className="flex-row items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/40 dark:bg-amber-900/20">
                <Feather name="alert-circle" size={16} color="#D97706" style={{ marginTop: 2 }} />
                <Text className="flex-1 text-sm text-amber-800 dark:text-amber-300">
                  This waiver has not been signed yet, so it cannot be checked in.
                </Text>
              </View>
            )}

            {!!waiver.checkedInAt && (
              <View className="flex-row items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900/40 dark:bg-emerald-900/20">
                <Feather name="check-circle" size={16} color="#059669" style={{ marginTop: 2 }} />
                <Text className="flex-1 text-sm text-emerald-800 dark:text-emerald-300">
                  Already checked in {formatDateTimeET(waiver.checkedInAt)}.
                </Text>
              </View>
            )}

            {!!notice && (
              <View className="flex-row items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-900/40 dark:bg-red-900/20">
                <Feather name="alert-circle" size={16} color="#DC2626" style={{ marginTop: 2 }} />
                <Text className="flex-1 text-sm text-red-800 dark:text-red-300">{notice}</Text>
              </View>
            )}
          </ScrollView>

          {/* Footer */}
          <View className="flex-row justify-end gap-2 border-t border-gray-200 p-5 dark:border-neutral-800">
            <Pressable
              onPress={onClose}
              disabled={busy}
              className="items-center justify-center rounded-lg border border-gray-300 bg-white px-4 py-2.5 active:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-900"
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Text className="text-sm font-medium text-gray-700 dark:text-gray-200">Close</Text>
            </Pressable>
            {canCheckIn && (
              <Pressable
                onPress={onCheckIn}
                disabled={busy}
                className="flex-row items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 active:opacity-90"
                style={{ backgroundColor: PRIMARY, opacity: busy ? 0.7 : 1 }}
                accessibilityRole="button"
                accessibilityLabel="Check In Waiver"
              >
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Feather name="check-circle" size={15} color="#FFFFFF" />
                )}
                <Text className="text-sm font-semibold text-white">
                  {busy ? "Checking in..." : "Check In Waiver"}
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      )}
    </CenterModal>
  );
}

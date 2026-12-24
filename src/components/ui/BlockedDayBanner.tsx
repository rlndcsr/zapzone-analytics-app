import { CalendarOff } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";

import {
  BLOCK_KIND_LABELS,
  blockedPeriodLine,
  blockKindsFor,
  blocksSpanLocations,
  sharedBlockLocationId,
  type BlockBookingKind,
} from "../../lib/calendar/blockedDay";
import type { ScheduleBlockedPeriod } from "../../services/scheduleWindowService";

type Props = {
  periods?: ScheduleBlockedPeriod[] | null;
  className?: string;
  /** Left out on a past day, as on the web, so no button is offered. */
  onBook?: (kind: BlockBookingKind, locationId: number | null) => void;
};

/**
 * "Blocked on this day — guests cannot book these times online" (web
 * BlockedPeriodBanner): every availability block on the day, and a button to
 * book inside it anyway.
 */
export function BlockedDayBanner({ periods, className = "", onBook }: Props) {
  if (!periods || periods.length === 0) return null;

  const showLocation = blocksSpanLocations(periods);
  const locationId = sharedBlockLocationId(periods);

  return (
    <View
      className={`border-red-200 bg-red-50 px-4 py-2.5 dark:border-red-900/40 dark:bg-red-900/10 ${className}`}
      accessibilityRole="summary"
    >
      <View className="flex-row items-center gap-1.5">
        <CalendarOff size={14} color="#991b1b" />
        <Text className="flex-1 text-xs font-semibold text-red-900 dark:text-red-300">
          Blocked on this day — guests cannot book these times online
        </Text>
      </View>
      {periods.map((period) => {
        const line = blockedPeriodLine(period, showLocation);
        return (
          <Text
            key={`${period.id}-${period.occurrence_date ?? period.date ?? ""}`}
            className="mt-1 text-xs text-red-900 dark:text-red-300"
          >
            {line.prefix}
            <Text className="font-semibold">{line.name}</Text>
            {line.detail}
          </Text>
        );
      })}
      {onBook && (
        <View className="mt-2 flex-row flex-wrap gap-2">
          {blockKindsFor(periods).map((kind) => (
            <Pressable
              key={kind}
              onPress={() => onBook(kind, locationId)}
              accessibilityRole="button"
              className="rounded-md border border-red-300 bg-white px-2.5 py-1.5 active:bg-red-100 dark:border-red-800 dark:bg-neutral-900"
            >
              <Text className="text-xs font-semibold text-red-800 dark:text-red-300">
                {BLOCK_KIND_LABELS[kind]}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

export default BlockedDayBanner;

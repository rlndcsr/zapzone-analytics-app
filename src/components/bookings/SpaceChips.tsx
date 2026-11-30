import { Pressable, Text, View } from "react-native";

import { SPACE_MESSAGES, type SpaceFlag } from "../../lib/bookings/spaceSelection";
import { sortRoomsNumerically } from "../../lib/rooms";

export type SpaceChipRoom = { id: number; name: string; isAvailable?: boolean };

type Props = {
  /** The location's spaces (as loaded). */
  rooms: SpaceChipRoom[];
  /** Ordered selection; [0] is the main space. */
  selected: number[];
  /** Spaces the booking already holds (Edit Booking). */
  assigned?: number[];
  /** Names for selected spaces the list doesn't show (held spaces, or stale ones). */
  knownNames?: Record<number, string>;
  flags: SpaceFlag[];
  onToggle: (id: number, switchedOff: boolean) => void;
  disabled?: boolean;
};

/**
 * Multi-select space chips for a custom-package booking (spec 006). Tap order is the order; the
 * first carries a "Main" tag and an ordered summary sits below. Selected spaces the list doesn't
 * show stay visible (flagged) — nothing is dropped silently. Chips are keyed by their state so a
 * change remounts them rather than toggling classes on a live view (css-interop note).
 */
export function SpaceChips({
  rooms,
  selected,
  assigned = [],
  knownNames = {},
  flags,
  onToggle,
  disabled = false,
}: Props) {
  const listed = new Set(rooms.map((r) => r.id));
  const nameOf = (id: number) =>
    rooms.find((r) => r.id === id)?.name ?? knownNames[id] ?? `Space #${id}`;
  const flagOf = (id: number) => flags.find((f) => f.id === id) ?? null;
  // held or stale selections the list no longer names stay on screen
  const unlisted: SpaceChipRoom[] = selected
    .filter((id) => !listed.has(id))
    .map((id) => ({ id, name: nameOf(id) }));

  return (
    <View>
      <View className="flex-row flex-wrap gap-1.5">
        {[...sortRoomsNumerically(rooms), ...unlisted].map((room) => {
          const position = selected.indexOf(room.id);
          const active = position >= 0;
          const main = position === 0;
          const flagged = flagOf(room.id) !== null;
          const switchedOff = room.isAvailable === false;
          // an unselected switched-off space can't be newly chosen (a held one can come back)
          const blocked = !active && switchedOff && !assigned.includes(room.id);
          return (
            <Pressable
              key={`${room.id}-${active}-${main}-${flagged}-${blocked}`}
              onPress={() => onToggle(room.id, switchedOff)}
              disabled={disabled}
              className={
                flagged
                  ? "flex-row items-center gap-1 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 active:opacity-80 dark:border-amber-700 dark:bg-amber-900/30"
                  : active
                    ? "flex-row items-center gap-1 rounded-lg border border-[#0644C7] bg-[#0644C7] px-3 py-2 active:opacity-80"
                    : blocked
                      ? "flex-row items-center gap-1 rounded-lg border border-gray-200 bg-gray-100 px-3 py-2 opacity-60 dark:border-neutral-800 dark:bg-neutral-800"
                      : "flex-row items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-2 active:opacity-80 dark:border-neutral-700 dark:bg-neutral-900"
              }
              accessibilityRole="button"
              accessibilityState={{ selected: active, disabled: disabled || blocked }}
              accessibilityLabel={`${room.name}${main ? ", main space" : ""}${switchedOff ? ", switched off" : ""}`}
            >
              <Text
                className={
                  flagged
                    ? "text-sm font-semibold text-amber-800 dark:text-amber-300"
                    : active
                      ? "text-sm font-semibold text-white"
                      : "text-sm text-gray-800 dark:text-gray-200"
                }
              >
                {room.name}
              </Text>
              {main && (
                <Text
                  className={
                    flagged
                      ? "rounded bg-amber-200 px-1 text-[10px] font-semibold text-amber-900"
                      : "rounded bg-white/25 px-1 text-[10px] font-semibold text-white"
                  }
                >
                  Main
                </Text>
              )}
              {switchedOff && (
                <Text className="text-[10px] text-gray-500 dark:text-gray-400">off</Text>
              )}
            </Pressable>
          );
        })}
      </View>

      {selected.length > 0 && (
        <Text className="mt-2 text-xs text-gray-600 dark:text-gray-300">
          {selected.length === 1 ? "Space: " : `Spaces (${selected.length}, in order): `}
          {selected.map((id, i) => `${nameOf(id)}${i === 0 && selected.length > 1 ? " (Main)" : ""}`).join(", ")}
        </Text>
      )}
      {flags.map((flag) => (
        <Text key={`flag-${flag.id}`} className="mt-1 text-xs text-amber-700 dark:text-amber-400">
          {nameOf(flag.id)}: {flag.reason === "missing" ? SPACE_MESSAGES.missing : SPACE_MESSAGES.switchedOffFlag}
          {" — remove or replace it."}
        </Text>
      ))}
    </View>
  );
}

import { Feather } from "@expo/vector-icons";
import { type ReactNode, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

function Key({
  label,
  busy,
  onPress,
  children,
}: {
  label: string;
  busy: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      className={`flex-1 h-16 items-center justify-center rounded-xl bg-gray-100 dark:bg-neutral-800 active:bg-gray-300 dark:active:bg-neutral-700 ${
        busy ? "opacity-50" : ""
      }`}
    >
      {children}
    </Pressable>
  );
}

/** The web's PinPad: dots, a 3×4 keypad, submits on the last digit. */
export function PinPad({
  length,
  onSubmit,
  busy = false,
  error,
  onClearError,
}: {
  length: number;
  onSubmit: (pin: string) => void;
  busy?: boolean;
  error?: string | null;
  onClearError?: () => void;
}) {
  const [pin, setPin] = useState("");

  const press = (digit: string) => {
    if (busy) return;
    onClearError?.();
    setPin((current) => (current.length >= length ? current : current + digit));
  };

  const back = () => {
    if (busy) return;
    onClearError?.();
    setPin((current) => current.slice(0, -1));
  };

  useEffect(() => {
    if (pin.length === length && !busy) {
      onSubmit(pin);
      setPin("");
    }
  }, [pin, length, busy, onSubmit]);

  const rows = [
    ["1", "2", "3"],
    ["4", "5", "6"],
    ["7", "8", "9"],
  ];

  return (
    <View className="w-full">
      <View className="flex-row justify-center gap-3 mb-6">
        {Array.from({ length }).map((_, index) => (
          <View
            key={index}
            className={`w-4 h-4 rounded-full border-2 ${
              index < pin.length
                ? "border-gray-900 bg-gray-900 dark:border-white dark:bg-white"
                : "border-gray-300 dark:border-neutral-600"
            }`}
          />
        ))}
      </View>

      {!!error && (
        <Text
          accessibilityRole="alert"
          className="mb-4 text-center text-sm font-medium text-rose-600 dark:text-rose-400"
        >
          {error}
        </Text>
      )}

      <View className="gap-3">
        {rows.map((row) => (
          <View key={row[0]} className="flex-row gap-3">
            {row.map((digit) => (
              <Key key={digit} label={digit} busy={busy} onPress={() => press(digit)}>
                <Text className="text-2xl font-semibold text-gray-900 dark:text-white">
                  {digit}
                </Text>
              </Key>
            ))}
          </View>
        ))}
        <View className="flex-row gap-3">
          <View className="flex-1" />
          <Key label="0" busy={busy} onPress={() => press("0")}>
            <Text className="text-2xl font-semibold text-gray-900 dark:text-white">0</Text>
          </Key>
          <Key label="Delete last digit" busy={busy} onPress={back}>
            <Feather name="delete" size={22} color="#6B7280" />
          </Key>
        </View>
      </View>
    </View>
  );
}

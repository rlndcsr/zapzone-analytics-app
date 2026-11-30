import { Text, TextInput, View } from "react-native";

import {
  RECEIPT_NUMBER_LABEL,
  RECEIPT_NUMBER_PLACEHOLDER,
  receiptNumberError,
} from "../../lib/payments/receiptNumber";

type Props = {
  value: string;
  onChangeText: (value: string) => void;
  editable?: boolean;
  className?: string;
};

/**
 * The optional Receipt Number for a counter payment (spec 005, web 47b70b1).
 *
 * No `maxLength`: it would silently cut a pasted reference and counts UTF-16
 * units, not the characters the server counts. Instead an over-long value shows
 * an inline error and the screen refuses to submit it. Classes stay static (the
 * error is its own element) so a toggling dark-mode class never upgrades a
 * mounted view (see the css-interop post-mount note).
 */
export function ReceiptNumberField({ value, onChangeText, editable = true, className = "" }: Props) {
  const error = receiptNumberError(value);
  return (
    <View className={className}>
      <Text className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-200">
        {RECEIPT_NUMBER_LABEL}
      </Text>
      <View className="h-12 flex-row items-center rounded-lg border border-gray-300 bg-white px-4 dark:border-neutral-700 dark:bg-neutral-900">
        <TextInput
          value={value}
          onChangeText={onChangeText}
          editable={editable}
          placeholder={RECEIPT_NUMBER_PLACEHOLDER}
          placeholderTextColor="#9CA3AF"
          autoCorrect={false}
          autoCapitalize="none"
          spellCheck={false}
          accessibilityLabel="Receipt Number"
          className="flex-1 text-base text-gray-900 dark:text-white"
          style={{ paddingVertical: 0 }}
        />
      </View>
      {error ? (
        <Text className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</Text>
      ) : null}
    </View>
  );
}

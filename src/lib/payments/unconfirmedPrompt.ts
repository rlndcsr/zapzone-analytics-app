import { Alert } from "react-native";

import { type RecordSubject, unconfirmedPromptCopy } from "./recordingOutcome";

/**
 * Asks staff to acknowledge an earlier unconfirmed payment on this record
 * before another one is sent (spec 005, F3). Resolves true only on an explicit
 * "Record anyway"; Cancel or dismissing sends nothing.
 */
export function confirmDespiteUnconfirmed(
  subject: RecordSubject,
  amountText: string,
): Promise<boolean> {
  const { title, message } = unconfirmedPromptCopy(subject, amountText);
  return new Promise((resolve) => {
    let settled = false;
    const settle = (value: boolean) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    Alert.alert(
      title,
      message,
      [
        { text: "Cancel", style: "cancel", onPress: () => settle(false) },
        { text: "Record anyway", onPress: () => settle(true) },
      ],
      { cancelable: true, onDismiss: () => settle(false) },
    );
  });
}

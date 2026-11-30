import { Alert } from "react-native";

import type { Notice } from "./bookingOutcome";

/**
 * Asks staff to acknowledge an unresolved booking create or save before another one goes
 * (spec 006, F2). Resolves true only on an explicit "I've checked"; Cancel or dismissing sends
 * nothing.
 */
export function confirmUnresolvedAttempt(notice: Notice): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (value: boolean) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    Alert.alert(
      notice.title,
      notice.message,
      [
        { text: "Cancel", style: "cancel", onPress: () => settle(false) },
        { text: "I've checked", onPress: () => settle(true) },
      ],
      { cancelable: true, onDismiss: () => settle(false) },
    );
  });
}

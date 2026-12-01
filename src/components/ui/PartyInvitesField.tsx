import React from "react";
import { Switch, Text, View } from "react-native";

import {
  PARTY_INVITES_HELP,
  PARTY_INVITES_LABEL,
  PARTY_INVITES_UNKNOWN_HELP,
} from "../../lib/packages/partyInvites";

const PRIMARY = "#0644C7";

/**
 * The package's party invitations switch (WS6; Web Admin's "Send party invitations and waivers"
 * checkbox). `unknown` means the server didn't state the current setting: the switch is disabled
 * and says so, so nothing can be guessed or sent.
 */
export function PartyInvitesField({
  value,
  unknown = false,
  onChange,
}: {
  value: boolean;
  unknown?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <View className="flex-row items-start gap-3">
      <View className="flex-1">
        <Text className="text-sm font-medium text-gray-700 dark:text-gray-200">
          {PARTY_INVITES_LABEL}
        </Text>
        <Text className="mt-1 text-xs leading-5 text-gray-500 dark:text-gray-400">
          {PARTY_INVITES_HELP}
        </Text>
        {unknown && (
          <Text className="mt-1 text-xs leading-5 text-amber-700 dark:text-amber-300">
            {PARTY_INVITES_UNKNOWN_HELP}
          </Text>
        )}
      </View>
      <Switch
        value={value}
        disabled={unknown}
        onValueChange={onChange}
        accessibilityLabel={PARTY_INVITES_LABEL}
        trackColor={{ false: "#D1D5DB", true: "#86B7FF" }}
        thumbColor={value ? PRIMARY : "#F3F4F6"}
      />
    </View>
  );
}

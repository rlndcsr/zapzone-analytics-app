import { Feather } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, Switch, Text, View } from "react-native";

import {
  getCurrentUser,
  getToken,
  useCurrentUserId,
  useSessionEpoch,
} from "../../lib/session";
import {
  WELCOME_POPUP_COPY,
  welcomePopupDescription,
  welcomePopupNextValue,
  welcomePopupSaveError,
  type WelcomePopupState,
} from "../../lib/settings/welcomePopup";
import {
  getWelcomePopupEnabled,
  saveWelcomePopupEnabled,
} from "../../services/companySettingsService";

const PRIMARY = "#0644C7";

/**
 * Settings > Booking Site: the company's welcome pop-up on/off switch, the Web
 * Admin's "Booking Site" card (bng-fe@a804358 `pages/admin/Settings.tsx`).
 * The screen renders it for company admins only (`canManageWelcomePopup`).
 *
 * The switch never moves ahead of the server: it is disabled while the value is
 * unknown or a save is in flight, and it flips only once the reply confirms the
 * sent value. `onSaved` receives Web's success line for the screen's toast.
 */
export function BookingSiteCard({ onSaved }: { onSaved?: (message: string) => void }) {
  const userId = useCurrentUserId();
  const sessionEpoch = useSessionEpoch();
  const [state, setState] = useState<WelcomePopupState>("loading");
  const [saving, setSaving] = useState(false);
  // Synchronous guard against a double tap landing before `saving` re-renders.
  const savingRef = useRef(false);
  // Bumped per load, so a reply for an earlier load or session is ignored.
  const loadSeq = useRef(0);

  const load = useCallback(async (signal?: AbortSignal) => {
    const seq = ++loadSeq.current;
    const token = getToken();
    const companyId = getCurrentUser()?.company_id ?? null;
    if (!token || !companyId) {
      setState("error");
      return;
    }
    setState("loading");
    try {
      const enabled = await getWelcomePopupEnabled(companyId, token, signal);
      if (seq === loadSeq.current) setState(enabled ? "on" : "off");
    } catch {
      if (seq === loadSeq.current) setState("error");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => {
      controller.abort();
      // A counter, not a DOM ref: bumping its live value is the point, so any
      // reply or save still in flight for this session is ignored.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      loadSeq.current++;
    };
  }, [load, userId, sessionEpoch]);

  const toggle = useCallback(async () => {
    const next = welcomePopupNextValue(state);
    const token = getToken();
    const companyId = getCurrentUser()?.company_id ?? null;
    if (next === null || savingRef.current || !token || !companyId) return;

    savingRef.current = true;
    setSaving(true);
    const seq = loadSeq.current;
    try {
      const confirmed = await saveWelcomePopupEnabled(companyId, next, token);
      // The account changed while saving: this row now belongs to another session.
      if (seq !== loadSeq.current) return;
      if (!confirmed) {
        Alert.alert(WELCOME_POPUP_COPY.label, WELCOME_POPUP_COPY.notSaved);
        return;
      }
      setState(next ? "on" : "off");
      onSaved?.(next ? WELCOME_POPUP_COPY.turnedOn : WELCOME_POPUP_COPY.turnedOff);
    } catch (err) {
      if (seq !== loadSeq.current) return;
      Alert.alert(WELCOME_POPUP_COPY.label, welcomePopupSaveError(err));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [state, onSaved]);

  const known = state === "on" || state === "off";
  const description = welcomePopupDescription(state);

  return (
    <View className="overflow-hidden rounded-2xl bg-white dark:bg-neutral-900 shadow-sm border border-gray-100 dark:border-neutral-800">
      <Pressable
        // A failed read retries on tap; a known value toggles, like the switch.
        onPress={state === "error" ? () => void load() : known ? toggle : undefined}
        disabled={saving || state === "loading"}
        accessibilityRole={state === "error" ? "button" : "switch"}
        accessibilityLabel={WELCOME_POPUP_COPY.label}
        accessibilityHint={description}
        accessibilityState={{
          checked: known ? state === "on" : undefined,
          disabled: saving || !known,
          busy: saving || state === "loading",
        }}
        className="flex-row items-center px-5 py-4 active:bg-gray-50/50 dark:active:bg-neutral-800/50"
      >
        <View className="w-10 h-10 rounded-xl items-center justify-center bg-[#0644C7]/10">
          <Feather name="layout" size={20} color={PRIMARY} />
        </View>
        <View className="ml-3 mr-3 flex-1">
          <Text className="text-sm font-medium text-gray-800 dark:text-gray-100">
            {WELCOME_POPUP_COPY.label}
          </Text>
          <Text
            className={`text-xs mt-0.5 ${
              state === "error" ? "text-red-500" : "text-gray-400 dark:text-gray-500"
            }`}
          >
            {saving ? "Saving…" : description}
          </Text>
        </View>
        {saving || state === "loading" ? (
          <ActivityIndicator size="small" color={PRIMARY} />
        ) : state === "error" ? (
          <Feather name="refresh-cw" size={18} color={PRIMARY} />
        ) : (
          <Switch
            value={state === "on"}
            onValueChange={() => void toggle()}
            // The row carries the accessible switch; this one is visual only.
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            trackColor={{ false: "#D1D5DB", true: PRIMARY }}
            thumbColor="#FFFFFF"
            ios_backgroundColor="#D1D5DB"
          />
        )}
      </Pressable>
    </View>
  );
}

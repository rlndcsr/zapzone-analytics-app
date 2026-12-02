import { Feather } from "@expo/vector-icons";
import { usePathname, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { isPublicRoute } from "../../lib/navigation/publicRoutes";
import {
  clearSession,
  getCurrentUser,
  getToken,
  setSession,
  useAuthStatus,
} from "../../lib/session";
import {
  DEFAULT_PIN_LENGTH,
  hasBeenIdle,
  terminalIdleSeconds,
} from "../../lib/staffPins";
import {
  clearStoredTerminal,
  getLastTerminalActivity,
  getStoredTerminal,
  markTerminalActivity,
  setTerminalLocked,
  useStoredTerminal,
  useTerminalLocked,
} from "../../lib/staffTerminal/terminalStore";
import type { AuthUser } from "../../services/auth";
import {
  fetchTerminalContext,
  lockStaffTerminal,
  unlockWithStaffPin,
  type TerminalContext,
} from "../../services/staffPinService";
import { PinPad } from "./PinPad";

const IDLE_CHECK_MS = 1000;
const CONTEXT_RETRY_MS = 30000;

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/**
 * The web's TerminalLockHost. On a device set up as a shared terminal, a
 * signed-in session left untouched for the terminal's idle time is ended and
 * covered by a PIN screen; a PIN brings back a session for whoever typed it.
 * On any other device it renders nothing.
 */
export function TerminalLockHost() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();
  const authed = useAuthStatus();
  const terminal = useStoredTerminal();
  const locked = useTerminalLocked();

  const [context, setContext] = useState<TerminalContext | null>(null);
  const [idleSeconds, setIdleSeconds] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [contextNonce, setContextNonce] = useState(0);

  // Ask the server whether this terminal is still set up, and for its idle time.
  useEffect(() => {
    if (!terminal) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const load = () => {
      fetchTerminalContext(terminal.token, locked ? null : getToken())
        .then((next) => {
          if (cancelled) return;
          if (!next.registered) {
            // Removed from Automatic logout (or expired): stop acting as a terminal.
            void clearStoredTerminal();
            return;
          }
          setContext(next);
          setIdleSeconds(terminalIdleSeconds(next));
        })
        .catch(() => {
          if (!cancelled) retry = setTimeout(load, CONTEXT_RETRY_MS);
        });
    };
    load();
    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
    };
    // `locked` is read once per load; a lock change doesn't need a new check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terminal, authed, contextNonce]);

  const lock = useCallback(() => {
    const current = getStoredTerminal();
    if (!current) return;
    const token = getToken();
    // Sent before the lock goes up: once locked, signed-in requests are held.
    if (token) {
      void lockStaffTerminal(token, current.token).catch(() => {
        /* the PIN screen is up regardless; the token dies on the server or at expiry */
      });
    }
    setError(null);
    setTerminalLocked(true);
  }, []);

  // Idle clock: only while signed in, unlocked and automatic logout is on.
  useEffect(() => {
    if (!terminal || !authed || locked || idleSeconds == null) return;
    markTerminalActivity();
    const check = () => {
      if (hasBeenIdle(getLastTerminalActivity(), Date.now(), idleSeconds)) lock();
    };
    const timer = setInterval(check, IDLE_CHECK_MS);
    // Time in the background counts as idle; check the moment the app returns.
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        check();
        setContextNonce((n) => n + 1);
      }
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [terminal, authed, locked, idleSeconds, lock]);

  const submit = useCallback(
    async (pin: string) => {
      const current = getStoredTerminal();
      if (!current) return;
      setBusy(true);
      setError(null);
      try {
        const session = await unlockWithStaffPin(current.token, pin);
        const previousUserId = getCurrentUser()?.id ?? null;
        const user = {
          ...session.user,
          role: session.data.effective_role,
        } as AuthUser;
        await setSession(session.token, user);
        setIdleSeconds(terminalIdleSeconds(session.data));
        markTerminalActivity();
        setTerminalLocked(false);
        // Someone else's PIN, or the old session already ended: start a fresh
        // tree for this person, the same hand-off as switching accounts.
        if (previousUserId !== user.id || isPublicRoute(pathname)) {
          if (router.canDismiss()) router.dismissAll();
          router.replace({
            pathname: "/switch-account",
            params: { userId: String(user.id) },
          });
        }
      } catch (err) {
        setError(errorMessage(err, "That PIN was not recognised."));
      } finally {
        setBusy(false);
      }
    },
    [pathname, router],
  );

  const onPin = useCallback((pin: string) => void submit(pin), [submit]);

  const signInInstead = useCallback(async () => {
    setTerminalLocked(false);
    await clearSession();
    if (router.canDismiss()) router.dismissAll();
    router.replace("/");
  }, [router]);

  if (!terminal || !locked) return null;

  const pinLength = context?.pin_length ?? DEFAULT_PIN_LENGTH;
  const firstName = getCurrentUser()?.first_name;

  return (
    <View
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 11000, elevation: 11000 }}
      className="bg-gray-900/80"
      accessibilityViewIsModal
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          padding: 16,
          paddingTop: insets.top + 16,
          paddingBottom: insets.bottom + 16,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View className="w-full max-w-sm self-center rounded-2xl bg-white dark:bg-neutral-900 p-6">
          <View className="items-center mb-6">
            <View className="w-12 h-12 rounded-full bg-gray-100 dark:bg-neutral-800 items-center justify-center mb-3">
              <Feather name="lock" size={22} color="#374151" />
            </View>
            <Text className="text-lg font-semibold text-gray-900 dark:text-white text-center">
              {context?.label || terminal.label || "Shared terminal"}
            </Text>
            <Text className="mt-1 text-sm text-gray-600 dark:text-gray-400 text-center">
              Enter your PIN to carry on
              {firstName ? `. ${firstName}'s work is still open underneath.` : "."}
            </Text>
          </View>

          <PinPad
            length={pinLength}
            onSubmit={onPin}
            busy={busy}
            error={error}
            onClearError={() => setError(null)}
          />

          <Pressable
            onPress={() => void signInInstead()}
            disabled={busy}
            accessibilityRole="button"
            className="mt-6 flex-row items-center justify-center gap-2 active:opacity-70"
          >
            <Feather name="log-in" size={15} color="#6B7280" />
            <Text className="text-sm font-medium text-gray-500 dark:text-gray-400">
              Sign in with email and password instead
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

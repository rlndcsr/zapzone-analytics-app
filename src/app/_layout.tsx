import { useFonts } from "expo-font";
import { Stack, usePathname } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useColorScheme } from "nativewind";
import { useEffect, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { AppUpdateGate } from "../components/AppUpdateGate";
import { AuthGuard } from "../components/AuthGuard";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { BlockedPeriodHost } from "../components/ui/BlockedPeriodHost";
import { ChangeReasonHost } from "../components/ui/ChangeReasonHost";
import {
  AUTH_SCREEN_OPTIONS,
  stackScreenOptions,
} from "../components/navigation/navMotion";
import { screenEnterLayout } from "../components/navigation/ScreenEnter";
import { PushDeviceRegistrar } from "../components/PushDeviceRegistrar";
import { PushNotificationRouter } from "../components/PushNotificationRouter";
import "../global.css";
import { restoreSavedAccounts } from "../lib/accounts/savedAccountsStore";
// TEMP: investigation instrumentation — see docs/MAX_UPDATE_DEPTH_DEBUG_REPORT.md
import { authDebug } from "../lib/debug/authDebug";
import { restoreTimeframeSelection } from "../lib/dashboard/timeframeStore";
import {
  installGlobalErrorReporting,
  setReportingPage,
} from "../lib/errorReporting";
import { applyMontserratDefault, montserratFonts } from "../lib/fonts";
import { restoreActiveLocation } from "../lib/location/activeLocationStore";
import { restoreSession } from "../lib/session";
import {
  markTerminalActivity,
  restoreStaffTerminal,
} from "../lib/staffTerminal/terminalStore";
import { TerminalLockHost } from "../components/staffTerminal/TerminalLockHost";
import { applyStoredTheme } from "../lib/theme";
import { validateStoredSession } from "../services/auth";

SplashScreen.preventAutoHideAsync();

applyMontserratDefault();

// Uncaught errors and unhandled rejections reach the backend's log (see
// lib/errorReporting.ts) — installed once, before anything can throw.
installGlobalErrorReporting();

export const unstable_settings = {
  initialRouteName: "splash",
};

export default function RootLayout() {
  const [sessionRestored, setSessionRestored] = useState(false);
  const [fontsLoaded] = useFonts(montserratFonts);

  authDebug("RootLayout render", { sessionRestored, fontsLoaded });

  const { colorScheme } = useColorScheme();

  // A report names the screen it came from, like the web's location.pathname.
  const pathname = usePathname();
  useEffect(() => {
    setReportingPage(pathname);
  }, [pathname]);

  useEffect(() => {
    authDebug("RootLayout hydration START");
    Promise.all([
      restoreSavedAccounts().then(() =>
        restoreSession().then(async (restored) => {
          await restoreTimeframeSelection();
          return restored ? validateStoredSession() : undefined;
        }),
      ),
      applyStoredTheme(),
      restoreActiveLocation(),
      restoreStaffTerminal(),
    ]).finally(() => {
      authDebug("RootLayout hydration COMPLETE → mounting <Stack>");
      setSessionRestored(true);
    });
  }, []);

  if (!sessionRestored || !fontsLoaded) {
    return null;
  }

  return (
    // Every touch resets a shared terminal's idle clock (no re-render).
    <GestureHandlerRootView style={{ flex: 1 }} onTouchStart={markTerminalActivity}>
      {/* A render error anywhere below lands here: reported, and the person
          sees "This page stopped working" instead of a blank screen. */}
      <ErrorBoundary>
        <StatusBar style="auto" />
        <AuthGuard />
        {/* Registers this device for push once an eligible staff account is live. */}
        <PushDeviceRegistrar />
        {/* Opens the destination behind a tapped push notification, once the
          session is restored and the navigator has settled. */}
        <PushNotificationRouter />

        <Stack
          screenOptions={stackScreenOptions(colorScheme)}
          screenLayout={screenEnterLayout}
        >
          {/* The auth boundary cross-fades rather than sliding: these three are
            router.replace() hand-offs between full-screen surfaces, not pushes. */}
          <Stack.Screen name="splash" options={AUTH_SCREEN_OPTIONS} />
          <Stack.Screen name="index" options={AUTH_SCREEN_OPTIONS} />
          <Stack.Screen name="(tabs)" options={AUTH_SCREEN_OPTIONS} />

          <Stack.Screen
            name="switch-account"
            options={{ ...AUTH_SCREEN_OPTIONS, gestureEnabled: false }}
          />
        </Stack>

        <AppUpdateGate />
        {/* Prompts for a reason whenever a booking mutation comes back 422
          asking for one, then retries — see lib/changeReasonPrompt.ts. */}
        <ChangeReasonHost />
        {/* Asks staff to confirm a save inside an availability block — see lib/blockedPeriodPrompt.ts. */}
        <BlockedPeriodHost />
        {/* On a device set up as a shared terminal, covers the app with a PIN
          screen once it is left idle — see lib/staffTerminal. Last, so it sits on top. */}
        <TerminalLockHost />
      </ErrorBoundary>
    </GestureHandlerRootView>
  );
}

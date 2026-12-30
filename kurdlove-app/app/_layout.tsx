import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack, router, useGlobalSearchParams, usePathname, useRootNavigationState } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect } from "react";
import { AppState, Platform, StyleSheet, View } from "react-native";
import { LocalizedActivityIndicator as ActivityIndicator, LocalizedHeaderTitle, LocalizedTouchableOpacity as TouchableOpacity, LocalizedText as Text } from "@/components/LocalizedText";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { StatusBar } from "expo-status-bar";
import { RefreshCw } from "lucide-react-native";
import { ThemeProvider, useTheme } from "@/contexts/ThemeContext";
import { LanguageProvider } from "@/contexts/LanguageContext";
import LanguageStartupGate from "@/components/LanguageStartupGate";
import { MobileLayoutProvider } from "@/contexts/MobileLayoutContext";
import { MotionPreferenceProvider, useReducedMotion } from "@/contexts/MotionPreferenceContext";
import { AppAccessProvider, useAppAccess } from "@/contexts/AppAccessContext";
import { PostAccessRuntime } from "@/lib/feed/usePostAccess";
import { AppDataProvider } from "@/contexts/AppDataContext";
import { MemberTranslationProvider } from "@/contexts/MemberTranslationContext";
import AppAlertHost from "@/components/AppAlertHost";
import AppErrorBoundary from "@/components/AppErrorBoundary";
import { Sentry } from "@/lib/monitoring/sentry";
import { platformShadow } from "@/lib/ui/shadows";
import { recoverPendingMediaUploads } from "@/lib/media/mediaUploadRecovery";
import { startPushNotificationRuntime } from "@/lib/notifications/pushRuntime";
import { pushNavigationAccount } from "@/lib/notifications/pushNavigationReady";
import { startPersonalDataExportCleanup } from "@/lib/privacy/personalDataExportCache";
import { retryDeviceRecoveryCleanup } from "@/lib/privacy/deviceRecoveryCleanup";
import LocalCleanupNotice from "@/components/LocalCleanupNotice";
import NativeReleaseNotice from "@/components/NativeReleaseNotice";
import CameraInterruptionNotice from "@/components/CameraInterruptionNotice";

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

const queryClient = new QueryClient();
const REQUIRE_AUTH = true;
const E2E_AUTH_ENABLED = (process.env.EXPO_PUBLIC_ENABLE_E2E_AUTH ?? "false").toLowerCase() === "true";

function ThemedStack() {
  const reducedMotion = useReducedMotion();
  const { colors } = useTheme();
  const pathname = usePathname();
  const isFullBleedRoute = Platform.OS === "web" && (
    pathname === "/swipe"
    || pathname === "/dating"
    || pathname.startsWith("/story-viewer")
  );

  return (
    <View style={[styles.stage, { backgroundColor: colors.background }]}>
      <StatusBar style={colors.statusBar} />
      <View
        style={[
          styles.appSurface,
          isFullBleedRoute && styles.fullBleedSurface,
          Platform.OS === "web" && {
            backgroundColor: colors.background,
          },
          Platform.OS === "web" && !isFullBleedRoute && platformShadow({ color: colors.shadowColor, offsetY: 18, radius: 42, opacity: 0.16 }),
        ]}
      >
        <Stack
          screenOptions={{
            animation: reducedMotion ? "none" : "default",
            headerShown: false,
            headerStyle: { backgroundColor: colors.background },
            headerTintColor: colors.foreground,
            headerTitle: LocalizedHeaderTitle,
            contentStyle: { backgroundColor: colors.background },
            headerShadowVisible: false,
          }}
        >
          <Stack.Screen name="welcome" options={{ headerShown: false }} />
          <Stack.Screen name="auth" options={{ headerShown: false }} />
          <Stack.Screen name="legal-consent" options={{ headerShown: false }} />
          <Stack.Screen name="onboarding-profile" options={{ headerShown: false }} />
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="user-profile" options={{ headerShown: false }} />
          <Stack.Screen name="service-profile" options={{ headerShown: false }} />
          <Stack.Screen name="social-list" options={{ headerShown: false }} />
          <Stack.Screen name="search" options={{ headerShown: true }} />
          <Stack.Screen name="story-viewer" options={{ headerShown: false, animation: reducedMotion ? "none" : "fade" }} />
          <Stack.Screen name="create-post" options={{ presentation: "modal", headerShown: true }} />
          <Stack.Screen name="edit-profile" options={{ presentation: "modal", headerShown: true }} />
          <Stack.Screen name="event-detail" options={{ headerShown: false }} />
          <Stack.Screen name="message-requests" options={{ headerShown: true }} />
          <Stack.Screen name="premium" options={{ presentation: "modal", headerShown: true }} />
          <Stack.Screen name="report" options={{ headerShown: true }} />
          <Stack.Screen name="safety" options={{ headerShown: true }} />
          <Stack.Screen name="settings-detail" options={{ headerShown: true }} />
          <Stack.Screen name="photo-access" options={{ headerShown: false }} />
          <Stack.Screen name="swipe-filters" options={{ presentation: "modal", headerShown: true }} />
          <Stack.Screen name="incoming-likes" options={{ headerShown: true }} />
          <Stack.Screen name="admin-dashboard" options={{ headerShown: false }} />
          <Stack.Screen name="admin" options={{ headerShown: false }} />
          <Stack.Screen name="modal" options={{ presentation: "modal", headerShown: false }} />
        </Stack>
        <LocalCleanupNotice />
        <NativeReleaseNotice />
        <CameraInterruptionNotice />
        <AppAlertHost />
      </View>
    </View>
  );
}

function RootLayoutNav() {
  return (
    <ThemeProvider>
      <AppAccessProvider>
        <AppDataProvider>
          <MemberTranslationProvider><AccessReadyGate /></MemberTranslationProvider>
        </AppDataProvider>
      </AppAccessProvider>
    </ThemeProvider>
  );
}

function AccessReadyGate() {
  const { colors } = useTheme();
  const {
    dataSourceMode,
    hasLoadedStoredAccess,
    hasLiveAuthSession,
    hasSessionRestoreError,
    requiresLegalConsent,
    retryStoredAccess,
  } = useAppAccess();
  const pathname = usePathname();
  const { mode } = useGlobalSearchParams<{ mode?: string }>();
  const isPasswordRecoveryRoute = pathname === "/auth" && mode === "recovery";
  const isPublicAccessRoute = pathname === "/auth" || pathname === "/welcome";

  useEffect(() => {
    // A retryable restore failure must not discard the route we are restoring.
    if (isPasswordRecoveryRoute || !hasLoadedStoredAccess || (hasSessionRestoreError && !hasLiveAuthSession) || !REQUIRE_AUTH) {
      return;
    }

    if (!E2E_AUTH_ENABLED && (dataSourceMode !== "live" || !hasLiveAuthSession) && pathname !== "/auth" && pathname !== "/welcome") {
      router.replace("/welcome" as never);
      return;
    }

    if (!E2E_AUTH_ENABLED && hasLiveAuthSession && requiresLegalConsent && pathname !== "/legal-consent") {
      router.replace("/legal-consent" as never);
    }
  }, [dataSourceMode, hasLoadedStoredAccess, hasLiveAuthSession, hasSessionRestoreError, isPasswordRecoveryRoute, pathname, requiresLegalConsent]);

  if (isPasswordRecoveryRoute) {
    return <ThemedStack />;
  }

  if (!hasLoadedStoredAccess) {
    return (
      <View style={[styles.stage, { backgroundColor: colors.background }]}>
        <StatusBar style={colors.statusBar} />
        <View testID="access-ready-state" style={[styles.appSurface, styles.loadingSurface, { backgroundColor: colors.background }]}>
          <ActivityIndicator accessibilityLabel="Loading KurdLove" aria-label="Loading KurdLove" color={colors.primary} />
          <Text style={[styles.loadingTitle, { color: colors.foreground }]}>Loading KurdLove</Text>
          <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>Checking your session before opening the app.</Text>
        </View>
      </View>
    );
  }

  if (hasSessionRestoreError && !hasLiveAuthSession) {
    return (
      <View style={[styles.stage, { backgroundColor: colors.background }]}>
        <StatusBar style={colors.statusBar} />
        <View testID="session-recovery-error" style={[styles.appSurface, styles.loadingSurface, { backgroundColor: colors.background }]}>
          <Text style={[styles.loadingTitle, { color: colors.foreground }]}>Connection needed</Text>
          <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>Your saved session could not be verified. Check your connection and try again.</Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Retry session check"
            testID="session-recovery-retry"
            style={[styles.retryButton, { backgroundColor: colors.primary }]}
            onPress={() => void retryStoredAccess()}
          >
            <RefreshCw size={17} color={colors.primaryButtonText} />
            <Text style={[styles.retryButtonText, { color: colors.primaryButtonText }]}>Try again</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  if (REQUIRE_AUTH && !E2E_AUTH_ENABLED && (dataSourceMode !== "live" || !hasLiveAuthSession) && pathname !== "/auth" && pathname !== "/welcome") {
    return (
      <View style={[styles.stage, { backgroundColor: colors.background }]}>
        <StatusBar style={colors.statusBar} />
        <View testID="auth-redirect-state" style={[styles.appSurface, styles.loadingSurface, { backgroundColor: colors.background }]}>
          <ActivityIndicator accessibilityLabel="Opening sign in" aria-label="Opening sign in" color={colors.primary} />
          <Text style={[styles.loadingTitle, { color: colors.foreground }]}>Opening sign in</Text>
          <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>A real account is required before using KurdLove.</Text>
        </View>
      </View>
    );
  }

  if (!E2E_AUTH_ENABLED && hasLiveAuthSession && requiresLegalConsent && pathname !== "/legal-consent") {
    return (
      <View style={[styles.stage, { backgroundColor: colors.background }]}>
        <StatusBar style={colors.statusBar} />
        <View testID="legal-consent-redirect-state" style={[styles.appSurface, styles.loadingSurface, { backgroundColor: colors.background }]}>
          <ActivityIndicator accessibilityLabel="Opening policy review" aria-label="Opening policy review" color={colors.primary} />
          <Text style={[styles.loadingTitle, { color: colors.foreground }]}>Opening policy review</Text>
          <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>Your consent must match the current policy versions.</Text>
        </View>
      </View>
    );
  }

  // Keep OAuth completion mounted while its session becomes authenticated.
  if (!E2E_AUTH_ENABLED && isPublicAccessRoute) {
    return <ThemedStack />;
  }

  return (
    <>
      <PushNotificationRuntime />
      <PostAccessRuntime />
      <ThemedStack />
    </>
  );
}

const styles = StyleSheet.create({
  stage: {
    flex: 1,
    alignItems: Platform.OS === "web" ? "center" : "stretch",
  },
  appSurface: {
    flex: 1,
    width: "100%",
    maxWidth: Platform.OS === "web" ? 430 : undefined,
    overflow: "hidden",
  },
  fullBleedSurface: {
    maxWidth: undefined,
  },
  loadingSurface: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    gap: 10,
  },
  loadingTitle: {
    fontSize: 17,
    fontWeight: "700" as const,
  },
  loadingText: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center" as const,
  },
  retryButton: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 18,
    borderRadius: 999,
  },
  retryButtonText: {
    fontSize: 14,
    fontWeight: "700" as const,
  },
});

function RootLayout() {
  useEffect(() => {
    if (Platform.OS === "web" && typeof document !== "undefined") {
      document.title = "KurdLove";
    }

    const stopExportCleanup = startPersonalDataExportCleanup();
    const recoverUploads = () => {
      void recoverPendingMediaUploads().catch(() => undefined);
      void retryDeviceRecoveryCleanup();
    };
    recoverUploads();
    const appStateSubscription = AppState.addEventListener("change", (state) => {
      if (state === "active") recoverUploads();
    });
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.addEventListener("online", recoverUploads);
    }
    return () => {
      appStateSubscription.remove();
      stopExportCleanup();
      if (Platform.OS === "web" && typeof window !== "undefined") {
        window.removeEventListener("online", recoverUploads);
      }
    };
  }, []);

  return (
    <LanguageProvider>
      <LanguageStartupGate>
        <AppErrorBoundary>
          <QueryClientProvider client={queryClient}>
            <GestureHandlerRootView style={{ flex: 1 }}>
              <MotionPreferenceProvider><MobileLayoutProvider><RootLayoutNav /></MobileLayoutProvider></MotionPreferenceProvider>
            </GestureHandlerRootView>
          </QueryClientProvider>
        </AppErrorBoundary>
      </LanguageStartupGate>
    </LanguageProvider>
  );
}

function PushNotificationRuntime() {
  const access = useAppAccess();
  const pathname = usePathname();
  const navigation = useRootNavigationState();
  const userId = pushNavigationAccount({ ...access, userId: access.authUserId, pathname, navigationKey: navigation?.key });
  useEffect(() => {
    if (!userId) return;
    let stopped = false;
    let cleanup: (() => void) | undefined;
    void startPushNotificationRuntime(userId).then((stop) => {
      if (stopped) stop();
      else cleanup = stop;
    }).catch(() => undefined);
    return () => {
      stopped = true;
      cleanup?.();
    };
  }, [userId]);
  return null;
}

export default Sentry.wrap(RootLayout);

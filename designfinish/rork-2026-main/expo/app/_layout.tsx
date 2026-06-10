import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack, router, usePathname } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect } from "react";
import { ActivityIndicator, Platform, StyleSheet, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { StatusBar } from "expo-status-bar";
import { ThemeProvider, useTheme } from "@/contexts/ThemeContext";
import { AppAccessProvider, useAppAccess } from "@/contexts/AppAccessContext";
import { AppDataProvider } from "@/contexts/AppDataContext";
import AppAlertHost from "@/components/AppAlertHost";
import { platformShadow } from "@/lib/ui/shadows";

void SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient();
const ALLOW_DEMO_ACCESS = process.env.EXPO_PUBLIC_ALLOW_DEMO_ACCESS === "true";
const REQUIRE_AUTH = (process.env.NODE_ENV === "production" && !ALLOW_DEMO_ACCESS) || process.env.EXPO_PUBLIC_REQUIRE_AUTH === "true";

function ThemedStack() {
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
            headerShown: false,
            headerStyle: { backgroundColor: colors.background },
            headerTintColor: colors.foreground,
            contentStyle: { backgroundColor: colors.background },
            headerShadowVisible: false,
          }}
        >
          <Stack.Screen name="welcome" options={{ headerShown: false }} />
          <Stack.Screen name="auth" options={{ headerShown: false }} />
          <Stack.Screen name="onboarding-profile" options={{ headerShown: false }} />
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="user-profile" options={{ headerShown: false }} />
          <Stack.Screen name="service-profile" options={{ headerShown: false }} />
          <Stack.Screen name="social-list" options={{ headerShown: false }} />
          <Stack.Screen name="search" options={{ headerShown: true }} />
          <Stack.Screen name="story-viewer" options={{ headerShown: false, animation: "fade" }} />
          <Stack.Screen name="create-post" options={{ presentation: "modal", headerShown: true }} />
          <Stack.Screen name="edit-profile" options={{ presentation: "modal", headerShown: true }} />
          <Stack.Screen name="event-detail" options={{ headerShown: false }} />
          <Stack.Screen name="message-requests" options={{ headerShown: true }} />
          <Stack.Screen name="premium" options={{ presentation: "modal", headerShown: true }} />
          <Stack.Screen name="report" options={{ headerShown: true }} />
          <Stack.Screen name="settings-detail" options={{ headerShown: true }} />
          <Stack.Screen name="swipe-filters" options={{ presentation: "modal", headerShown: true }} />
          <Stack.Screen name="admin-dashboard" options={{ headerShown: false }} />
          <Stack.Screen name="admin" options={{ headerShown: false }} />
          <Stack.Screen name="modal" options={{ presentation: "modal", headerShown: false }} />
        </Stack>
        <AppAlertHost />
      </View>
    </View>
  );
}

function RootLayoutNav() {
  return (
    <ThemeProvider>
      <AppAccessProvider>
        <AccessReadyGate />
      </AppAccessProvider>
    </ThemeProvider>
  );
}

function AccessReadyGate() {
  const { colors } = useTheme();
  const { dataSourceMode, hasLoadedStoredAccess } = useAppAccess();
  const pathname = usePathname();

  useEffect(() => {
    if (!hasLoadedStoredAccess || !REQUIRE_AUTH) {
      return;
    }

    if (dataSourceMode !== "live" && pathname !== "/auth" && pathname !== "/welcome") {
      router.replace("/welcome" as never);
    }
  }, [dataSourceMode, hasLoadedStoredAccess, pathname]);

  if (!hasLoadedStoredAccess) {
    return (
      <View style={[styles.stage, { backgroundColor: colors.background }]}>
        <StatusBar style={colors.statusBar} />
        <View testID="access-ready-state" style={[styles.appSurface, styles.loadingSurface, { backgroundColor: colors.background }]}>
          <ActivityIndicator color={colors.primary} />
          <Text style={[styles.loadingTitle, { color: colors.foreground }]}>Loading KurdLove</Text>
          <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>Checking your session before opening the app.</Text>
        </View>
      </View>
    );
  }

  if (REQUIRE_AUTH && dataSourceMode !== "live" && pathname !== "/auth" && pathname !== "/welcome") {
    return (
      <View style={[styles.stage, { backgroundColor: colors.background }]}>
        <StatusBar style={colors.statusBar} />
        <View testID="auth-redirect-state" style={[styles.appSurface, styles.loadingSurface, { backgroundColor: colors.background }]}>
          <ActivityIndicator color={colors.primary} />
          <Text style={[styles.loadingTitle, { color: colors.foreground }]}>Opening sign in</Text>
          <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>A real account is required before using KurdLove.</Text>
        </View>
      </View>
    );
  }

  return (
    <AppDataProvider>
      <ThemedStack />
    </AppDataProvider>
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
    fontWeight: "900" as const,
  },
  loadingText: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center" as const,
  },
});

export default function RootLayout() {
  useEffect(() => {
    if (Platform.OS === "web" && typeof document !== "undefined") {
      document.title = "KurdLove";
    }
    void SplashScreen.hideAsync();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <RootLayoutNav />
      </GestureHandlerRootView>
    </QueryClientProvider>
  );
}

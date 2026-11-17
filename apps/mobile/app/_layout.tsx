import "react-native-gesture-handler";
import "react-native-reanimated";
import { useEffect } from "react";
import { Stack, router, useSegments } from "expo-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { appQueryClient } from "@/services/query-client";
import { reconcileAuthenticatedSession, useAuthStore } from "@/store/auth-store";

function AppNavigator() {
  const user = useAuthStore((state) => state.user);
  const segments = useSegments();
  const rootSegment = segments[0];
  const isAuthRoute = rootSegment === "(auth)";
  const isOnboardingRoute = rootSegment === "(onboarding)";

  useEffect(() => {
    if (user) {
      void reconcileAuthenticatedSession(user);
    }
  }, [user?.token, user?.uid, user?.displayName]);

  useEffect(() => {
    // Keep auth gating centralized without stealing valid deep links from logged-in users.
    if (!user) {
      if (!isAuthRoute) {
        router.replace("/(auth)");
      }
      return;
    }

    if (!user.onboardingComplete) {
      if (!isOnboardingRoute) {
        router.replace("/(onboarding)");
      }
      return;
    }

    if (isAuthRoute || isOnboardingRoute) {
      router.replace("/(tabs)");
    }
  }, [isAuthRoute, isOnboardingRoute, user]);

  return (
    <Stack screenOptions={{ headerShown: false, animation: "fade" }}>
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="(onboarding)" />
      <Stack.Screen name="(tabs)" />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={appQueryClient}>
          <AppNavigator />
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

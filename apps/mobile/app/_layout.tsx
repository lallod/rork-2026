import "react-native-gesture-handler";
import "react-native-reanimated";
import { useEffect } from "react";
import { Stack, router } from "expo-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { appQueryClient } from "@/services/query-client";
import { useAuthStore } from "@/store/auth-store";

function AppNavigator() {
  const user = useAuthStore((state) => state.user);

  useEffect(() => {
    // The root layout keeps auth gating centralized, so every tab screen stays focused on product UX.
    if (user?.onboardingComplete) {
      router.replace("/(tabs)");
      return;
    }

    if (user && !user.onboardingComplete) {
      router.replace("/(onboarding)");
      return;
    }

    router.replace("/(auth)");
  }, [user]);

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

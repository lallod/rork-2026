import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { StatusBar } from "expo-status-bar";
import { ThemeProvider, useTheme } from "@/contexts/ThemeContext";
import { AppAccessProvider } from "@/contexts/AppAccessContext";
import { AppDataProvider } from "@/contexts/AppDataContext";
import { platformShadow } from "@/lib/ui/shadows";

void SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient();

function ThemedStack() {
  const { colors } = useTheme();

  return (
    <View style={[styles.stage, { backgroundColor: colors.background }]}>
      <StatusBar style={colors.statusBar} />
      <View
        style={[
          styles.appSurface,
          Platform.OS === "web" && {
            backgroundColor: colors.background,
          },
          Platform.OS === "web" && platformShadow({ color: colors.shadowColor, offsetY: 18, radius: 42, opacity: 0.16 }),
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
          <Stack.Screen name="auth" options={{ headerShown: false }} />
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="discover" options={{ headerShown: false }} />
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
      </View>
    </View>
  );
}

function RootLayoutNav() {
  return (
    <ThemeProvider>
      <AppAccessProvider>
        <AppDataProvider>
          <ThemedStack />
        </AppDataProvider>
      </AppAccessProvider>
    </ThemeProvider>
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

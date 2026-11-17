import React from "react";
import { Stack } from "expo-router";
import { useTheme } from "@/contexts/ThemeContext";
import { LocalizedHeaderTitle } from "@/components/LocalizedText";

export default function AdminLayout() {
  const { colors } = useTheme();

  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.foreground,
        headerTitle: LocalizedHeaderTitle,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
        headerTitleStyle: { fontWeight: "700" as const, fontSize: 17 },
      }}
    >
      <Stack.Screen name="services" options={{ title: "Admin - Services" }} />
      <Stack.Screen name="events" options={{ title: "Admin - Events" }} />
      <Stack.Screen name="users" options={{ title: "Admin - Users" }} />
      <Stack.Screen name="moderation" options={{ title: "Admin - Moderation" }} />
    </Stack>
  );
}

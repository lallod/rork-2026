import React, { useEffect } from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Stack, router } from "expo-router";
import { useTheme } from "@/contexts/ThemeContext";
import { useAuth } from "@/contexts/AuthContext";

export default function WelcomeScreen() {
  const { colors } = useTheme();
  const { sessionStatus } = useAuth();

  useEffect(() => {
    if (sessionStatus === "authenticated") {
      router.replace("/(tabs)/profile");
    }
  }, [sessionStatus]);

  if (sessionStatus === "loading") {
    return <View style={[styles.screen, { backgroundColor: colors.background }]} />;
  }

  if (sessionStatus === "authenticated") {
    return null;
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.top}>
        <Text style={[styles.logo, { color: colors.primary }]}>KurdLove</Text>
        <Text style={[styles.tagline, { color: colors.mutedForeground }]}>
          Connect with Kurds around the world
        </Text>
      </View>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        <TouchableOpacity
          style={[styles.primaryButton, { backgroundColor: colors.primary }]}
          activeOpacity={0.8}
          onPress={() => router.push("/signup")}
        >
          <Text style={[styles.primaryButtonText, { color: colors.primaryButtonText }]}>
            Create account
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.secondaryButton, { borderColor: colors.border }]}
          activeOpacity={0.8}
          onPress={() => router.push("/login")}
        >
          <Text style={[styles.secondaryButtonText, { color: colors.foreground }]}>
            Sign in
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.guestButton}
          activeOpacity={0.8}
          onPress={() => router.replace("/(tabs)/(feed)")}
        >
          <Text style={[styles.guestText, { color: colors.mutedForeground }]}>
            Browse as guest
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 24, justifyContent: "center", gap: 32 },
  top: { alignItems: "center", gap: 10 },
  logo: { fontSize: 42, fontWeight: "900" as const, letterSpacing: -1 },
  tagline: { fontSize: 16, textAlign: "center", lineHeight: 22 },
  card: { borderWidth: 1, borderRadius: 24, padding: 20, gap: 10 },
  primaryButton: { borderRadius: 18, paddingVertical: 15, alignItems: "center" },
  primaryButtonText: { fontSize: 16, fontWeight: "700" as const },
  secondaryButton: { borderRadius: 18, borderWidth: 1, paddingVertical: 14, alignItems: "center" },
  secondaryButtonText: { fontSize: 16, fontWeight: "600" as const },
  guestButton: { alignItems: "center", paddingVertical: 6 },
  guestText: { fontSize: 13, fontWeight: "500" as const },
});

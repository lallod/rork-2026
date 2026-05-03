import React, { useCallback } from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Stack, router } from "expo-router";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";

export default function WelcomeScreen() {
  const { colors } = useTheme();
  const { completeOnboarding } = useAppAccess();
  const handleContinue = useCallback(() => {
    completeOnboarding();
    router.replace("/(tabs)/profile");
  }, [completeOnboarding]);
  const handleSkip = useCallback(() => {
    router.replace("/(tabs)/profile");
  }, []);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        <Text style={[styles.title, { color: colors.foreground }]}>Welcome to KurdLove</Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>A simple start for your profile, feed, swipe, and chat.</Text>
        <TouchableOpacity
          style={[styles.button, { backgroundColor: colors.primary }]}
          activeOpacity={0.8}
          onPress={handleContinue}
        >
          <Text style={[styles.buttonText, { color: colors.primaryButtonText }]}>Get started</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.skipButton} activeOpacity={0.8} onPress={handleSkip}>
          <Text style={[styles.skipText, { color: colors.mutedForeground }]}>Continue later</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, justifyContent: "center" },
  card: { borderWidth: 1, borderRadius: 24, padding: 22, gap: 12 },
  title: { fontSize: 26, fontWeight: "800" as const },
  subtitle: { fontSize: 15, lineHeight: 21 },
  button: { marginTop: 8, borderRadius: 18, paddingVertical: 14, alignItems: "center" },
  buttonText: { fontSize: 15, fontWeight: "700" as const },
  skipButton: { alignItems: "center", paddingVertical: 6 },
  skipText: { fontSize: 13, fontWeight: "600" as const },
});
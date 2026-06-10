import React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import AppBottomNav from "@/components/AppBottomNav";

type NavKey = "feed" | "dating" | "chat" | "alerts" | "profile";

interface LiveCurrentUserStateProps {
  activeTab?: NavKey;
  isError?: boolean;
  errorMessage?: string | null;
}

export default function LiveCurrentUserState({ activeTab = "feed", isError = false, errorMessage }: LiveCurrentUserStateProps) {
  const { colors } = useTheme();
  return (
    <View testID="live-current-user-state" style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.content}>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          {!isError ? <ActivityIndicator color={colors.primary} /> : null}
          <Text style={[styles.title, { color: colors.foreground }]}>
            {isError ? "Could not load profile" : "Loading your profile"}
          </Text>
          <Text style={[styles.text, { color: colors.mutedForeground }]}>
            {isError ? errorMessage ?? "Sign in again before continuing." : "Waiting for your live account before opening this action."}
          </Text>
        </View>
      </View>
      <AppBottomNav active={activeTab} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flex: 1, justifyContent: "center", paddingHorizontal: 18 },
  card: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, padding: 18, alignItems: "center", gap: 10 },
  title: { fontSize: 17, fontWeight: "800" as const, textAlign: "center" as const },
  text: { fontSize: 13, lineHeight: 19, textAlign: "center" as const },
});

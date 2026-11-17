import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { LocalizedActivityIndicator as ActivityIndicator, LocalizedPressable as Pressable , LocalizedText as Text } from "@/components/LocalizedText";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import AppBottomNav from "@/components/AppBottomNav";
import { queryKeys } from "@/lib/api/queryKeys";

type NavKey = "feed" | "dating" | "chat" | "alerts" | "profile";

interface LiveCurrentUserStateProps {
  activeTab?: NavKey;
  isError?: boolean;
  errorMessage?: string | null;
  showBottomNav?: boolean;
}

export default function LiveCurrentUserState({ activeTab = "feed", isError = false, errorMessage, showBottomNav = true }: LiveCurrentUserStateProps) {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const isSignedOutError = isError && errorMessage?.toLowerCase().includes("not signed in");
  const retryLiveProfile = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.currentUser });
    void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live });
  };

  useEffect(() => {
    if (isSignedOutError) {
      router.replace("/auth");
    }
  }, [isSignedOutError]);

  return (
    <View testID="live-current-user-state" style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.content}>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          {!isError ? <ActivityIndicator accessibilityLabel="Loading your profile" aria-label="Loading your profile" color={colors.primary} /> : null}
          <Text style={[styles.title, { color: colors.foreground }]}>
            {isSignedOutError ? "Opening sign in" : isError ? "Could not load profile" : "Loading your profile"}
          </Text>
          <Text style={[styles.text, { color: colors.mutedForeground }]}>
            {isSignedOutError ? "Your session is not active on this device." : isError ? errorMessage ?? "Sign in again before continuing." : "Waiting for your live account before opening this action."}
          </Text>
          {isError ? (
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                onPress={retryLiveProfile}
                style={[styles.primaryButton, { backgroundColor: colors.primary }]}
                testID="live-current-user-retry"
              >
                <Text style={[styles.primaryButtonText, { color: colors.primaryButtonText }]}>Try again</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.replace("/auth")}
                style={[styles.secondaryButton, { borderColor: colors.cardBorder, backgroundColor: colors.secondary }]}
                testID="live-current-user-auth"
              >
                <Text style={[styles.secondaryButtonText, { color: colors.foreground }]}>Sign in again</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      </View>
      {showBottomNav ? <AppBottomNav active={activeTab} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flex: 1, justifyContent: "center", paddingHorizontal: 18 },
  card: { borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, padding: 18, alignItems: "center", gap: 10 },
  title: { fontSize: 17, fontWeight: "800" as const, textAlign: "center" as const },
  text: { fontSize: 13, lineHeight: 19, textAlign: "center" as const },
  actions: { alignSelf: "stretch", gap: 10, marginTop: 4 },
  primaryButton: { minHeight: 44, borderRadius: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  primaryButtonText: { fontSize: 14, fontWeight: "800" as const },
  secondaryButton: { minHeight: 44, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  secondaryButtonText: { fontSize: 14, fontWeight: "800" as const },
});

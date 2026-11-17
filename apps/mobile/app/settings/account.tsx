import { ScrollView, StyleSheet, Text } from "react-native";
import { router } from "expo-router";
import { useState } from "react";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { confirmAppAction } from "@/lib/ui-alerts";
import { appQueryClient } from "@/services/query-client";
import { useTheme } from "@/hooks/use-theme";
import { useAppStore } from "@/store/app-store";
import { useAuthStore } from "@/store/auth-store";

export default function AccountSettingsScreen() {
  const { colors } = useTheme();
  const user = useAuthStore((state) => state.user);
  const signOut = useAuthStore((state) => state.signOut);
  const restartOnboarding = useAuthStore((state) => state.restartOnboarding);
  const clearLocalDemoActivity = useAppStore((state) => state.clearLocalDemoActivity);
  const dismissDemoGuide = useAppStore((state) => state.dismissDemoGuide);
  const setPresenterMode = useAppStore((state) => state.setPresenterMode);
  const setLastDemoSummary = useAppStore((state) => state.setLastDemoSummary);
  const profile = useAppStore((state) => state.profile);
  const [isSigningOut, setIsSigningOut] = useState(false);

  function resetSessionUi() {
    clearLocalDemoActivity();
    dismissDemoGuide();
    setPresenterMode(false);
    setLastDemoSummary(null);
    appQueryClient.clear();
  }

  function confirmRestartOnboarding() {
    if (isSigningOut) {
      return;
    }

    confirmAppAction(
      "Restart onboarding?",
      "This sends you back through the setup flow without deleting your account.",
      "Restart",
      () => {
        resetSessionUi();
        restartOnboarding();
        router.replace("/(onboarding)");
      }
    );
  }

  function confirmSignOut() {
    if (isSigningOut) {
      return;
    }

    confirmAppAction(
      "Sign out?",
      "You will return to the KurdLove launcher and can sign in again anytime.",
      "Sign out",
      () => {
        setIsSigningOut(true);
        resetSessionUi();
        void signOut().finally(() => {
          setIsSigningOut(false);
          router.replace("/(auth)");
        });
      }
    );
  }

  return (
    <Screen title="Account" subtitle="Manage your session, identity, and setup flow.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.kicker, { color: colors.accent }]}>Current account</Text>
          <Text style={[styles.summary, { color: colors.text }]}>{user?.displayName ?? profile.name}</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            {(user?.email ?? "Current session") + " | " + (user?.onboardingComplete ? "Onboarding completed" : "Onboarding in progress")}
          </Text>
        </DetailSectionCard>

        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.title, { color: colors.text }]}>Session actions</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            Use these when you want to walk through the setup again or leave the account and return to the launcher.
          </Text>
          <ActionPillButton
            label="Restart onboarding"
            backgroundColor={colors.background}
            textColor={colors.text}
            borderColor={colors.border}
            disabled={isSigningOut}
            onPress={confirmRestartOnboarding}
          />
          <ActionPillButton label={isSigningOut ? "Signing out..." : "Sign out"} backgroundColor="#C84A2A" textColor="#FFFFFF" disabled={isSigningOut} busy={isSigningOut} onPress={confirmSignOut} />
        </DetailSectionCard>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 120,
    gap: 14
  },
  kicker: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase"
  },
  summary: {
    fontSize: 18,
    fontWeight: "700"
  },
  title: {
    fontSize: 16,
    fontWeight: "700"
  },
  body: {
    fontSize: 14,
    lineHeight: 20
  }
});

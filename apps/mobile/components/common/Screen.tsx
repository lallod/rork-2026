import { useState, type PropsWithChildren, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { BlurView } from "expo-blur";
import { router } from "expo-router";
import { ALLOW_DEMO_TOOLS } from "@/lib/demo-access";
import { resetDemoEnvironment } from "@/lib/demo-tools";
import { confirmAppAction } from "@/lib/ui-alerts";
import { useNotifications } from "@/hooks/use-notifications";
import { useTheme } from "@/hooks/use-theme";
import { useAppStore } from "@/store/app-store";
import { useAuthStore } from "@/store/auth-store";

export function Screen({ title, subtitle, right, children }: PropsWithChildren<{ title: string; subtitle?: string; right?: ReactNode }>) {
  const { colors, isDark } = useTheme();
  const [isReturningToLauncher, setIsReturningToLauncher] = useState(false);
  const presenterMode = useAppStore((state) => state.presenterMode);
  const activeDemoGuide = useAppStore((state) => state.activeDemoGuide);
  const activeDemoScenario = useAppStore((state) => state.activeDemoScenario);
  const setPresenterMode = useAppStore((state) => state.setPresenterMode);
  const setLastDemoSummary = useAppStore((state) => state.setLastDemoSummary);
  const isDemoSession = useAuthStore((state) => state.user?.uid === "demo-user");
  const { data: visibleNotifications } = useNotifications();

  const shouldShowLauncherChip = ALLOW_DEMO_TOOLS && (presenterMode || activeDemoGuide !== null || activeDemoScenario !== null || isDemoSession);
  const launcherLabel = presenterMode ? "End session" : "Launcher";

  async function returnToLauncher() {
    if (isReturningToLauncher) {
      return;
    }

    setIsReturningToLauncher(true);

    try {
      const state = useAppStore.getState();
      const localOverrideCount =
        state.recentSearches.length +
        state.localNotifications.length +
        state.likedPostIds.length +
        state.followedProfileIds.length +
        state.connectedProfileIds.length +
        state.draftedPosts.length +
        state.draftedPostComments.length +
        state.draftedQuestions.length +
        state.draftedAnswers.length +
        state.draftedEvents.length +
        state.draftedServices.length +
        state.savedEntries.length +
        state.reports.length;
      const createdItemsCount =
        state.draftedPosts.length +
        state.draftedPostComments.length +
        state.draftedQuestions.length +
        state.draftedAnswers.length +
        state.draftedEvents.length +
        state.draftedServices.length;

      setLastDemoSummary({
        scenario: activeDemoScenario ?? "custom",
        guideFlow: activeDemoGuide,
        presenterMode,
        city: state.city,
        country: state.country,
        lastRoute:
          activeDemoGuide === "events"
            ? "/events"
            : activeDemoGuide === "services"
              ? "/services"
              : "/",
        localOverrideCount,
        createdItemsCount,
        notificationsCount: visibleNotifications?.length ?? state.localNotifications.length,
        endedAt: new Date().toISOString()
      });
      await resetDemoEnvironment(false);
    } finally {
      setIsReturningToLauncher(false);
      router.replace("/");
    }
  }

  function confirmReturnToLauncher() {
    if (isReturningToLauncher) {
      return;
    }

    confirmAppAction(
      presenterMode ? "End presenter session?" : "Return to launcher?",
      presenterMode
        ? "This closes the current presenter flow, clears temporary activity, and returns KurdLove to the launcher."
        : "This clears the current session state and returns KurdLove to the launcher.",
      presenterMode ? "End session" : "Return",
      () => {
        void returnToLauncher();
      }
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <BlurView intensity={28} tint={isDark ? "dark" : "light"} style={[styles.header, { borderColor: colors.border }]}>
        <View style={styles.headerCopy}>
          <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
          {subtitle ? <Text style={[styles.subtitle, { color: colors.muted }]}>{subtitle}</Text> : null}
        </View>
        <View style={styles.headerActions}>
          {shouldShowLauncherChip ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isReturningToLauncher ? "Returning to launcher" : launcherLabel}
              accessibilityState={{ disabled: isReturningToLauncher }}
              disabled={isReturningToLauncher}
              onPress={() => {
                confirmReturnToLauncher();
              }}
              style={({ pressed }) => [
                styles.presenterChip,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  opacity: isReturningToLauncher || pressed ? 0.72 : 1
                }
              ]}
            >
              <Text style={[styles.presenterChipText, { color: colors.text }]}>
                {isReturningToLauncher ? "Returning..." : launcherLabel}
              </Text>
            </Pressable>
          ) : null}
          {presenterMode ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Turn off presenter mode"
              onPress={() => {
                setPresenterMode(false);
              }}
              style={({ pressed }) => [
                styles.presenterChip,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.accent,
                  opacity: pressed ? 0.72 : 1
                }
              ]}
            >
              <Text style={[styles.presenterChipText, { color: colors.accent }]}>Presenter on</Text>
            </Pressable>
          ) : null}
          {right}
        </View>
      </BlurView>
      <View style={styles.body}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1
  },
  header: {
    paddingTop: 18,
    paddingHorizontal: 20,
    paddingBottom: 18,
    borderBottomWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start"
  },
  headerCopy: {
    flex: 1,
    gap: 6
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8
  },
  title: {
    fontSize: 30,
    lineHeight: 34,
    fontWeight: "700"
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    maxWidth: 260
  },
  presenterChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8
  },
  presenterChipText: {
    fontSize: 12,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.6
  },
  body: {
    flex: 1
  }
});

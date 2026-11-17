import { ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { APP_CHANNEL, APP_NAME, APP_VERSION } from "@/constants/mock-data";
import { useTheme } from "@/hooks/use-theme";
import { shareAppMessage } from "@/lib/share";
import { useAppStore } from "@/store/app-store";

export default function AboutSettingsScreen() {
  const { colors } = useTheme();
  const qaCompletedCount = useAppStore((state) => state.qaCompletedIds.length);
  const feedbackEntries = useAppStore((state) => state.feedbackEntries);
  const activeDemoScenario = useAppStore((state) => state.activeDemoScenario);
  const qaTotalCount = 5;
  const openFeedbackCount = feedbackEntries.filter((item) => !item.reviewed).length;
  const readinessLabel = qaCompletedCount === qaTotalCount && openFeedbackCount === 0 ? "Ready to share" : "Needs final review";

  async function handleShareAbout() {
    const message = [
      `${APP_NAME}`,
      `Version: ${APP_VERSION}`,
      `Channel: ${APP_CHANNEL}`,
      "A Kurdish community app built for real local use.",
      `Readiness: ${readinessLabel}`,
      `QA signoff: ${qaCompletedCount}/${qaTotalCount}`,
      `Open feedback: ${openFeedbackCount}`,
      `Scenario: ${activeDemoScenario ?? "Personalized session"}`
    ].join("\n");

    await shareAppMessage({
      title: `About ${APP_NAME}`,
      message
    });
  }

  return (
    <Screen title="About KurdLove" subtitle="Product context, readiness, and a quick summary of what this app is built to do.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.kicker, { color: colors.accent }]}>{APP_NAME}</Text>
          <Text style={[styles.summary, { color: colors.text }]}>A Kurdish community app built for real local use.</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            {APP_VERSION} | {APP_CHANNEL}
          </Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            KurdLove brings together people, questions, events, services, saved items, notifications, moderation, and community activity in one mobile experience.
          </Text>
        </DetailSectionCard>

        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.title, { color: colors.text }]}>Current readiness</Text>
          <Text style={[styles.summary, { color: colors.text }]}>{readinessLabel}</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            QA signoff is at {qaCompletedCount}/{qaTotalCount}, with {openFeedbackCount} open feedback note{openFeedbackCount === 1 ? "" : "s"}.
          </Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            Active scenario: {activeDemoScenario ?? "Personalized session"}.
          </Text>
          <View style={styles.actions}>
            <ActionPillButton
              label="Open QA Signoff"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/qa");
              }}
            />
            <ActionPillButton
              label="Open Support"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/support");
              }}
            />
            <ActionPillButton
              label="Community guidelines"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/guidelines");
              }}
            />
            <ActionPillButton
              label="FAQ"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/faq");
              }}
            />
            <ActionPillButton
              label="Share app status"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                void handleShareAbout();
              }}
            />
            <ActionPillButton
              label="What's new"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/whats-new");
              }}
            />
          </View>
        </DetailSectionCard>

        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.title, { color: colors.text }]}>What KurdLove includes</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            Community feed, Ask, Events, Services, People, Search, Saved, Notifications, Profile, moderation flows, and an in-app QA and support layer for product review.
          </Text>
        </DetailSectionCard>

        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.title, { color: colors.text }]}>Quick links</Text>
          <View style={styles.actions}>
            <ActionPillButton
              label="Getting started"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/getting-started");
              }}
            />
            <ActionPillButton
              label="Legal & privacy"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/legal");
              }}
            />
            <ActionPillButton
              label="FAQ"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/faq");
              }}
            />
          </View>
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
  },
  actions: {
    gap: 10
  }
});

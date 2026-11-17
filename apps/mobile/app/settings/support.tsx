import { ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { useTheme } from "@/hooks/use-theme";
import { shareAppMessage } from "@/lib/share";
import { useAppStore } from "@/store/app-store";

export default function SupportSettingsScreen() {
  const { colors } = useTheme();
  const feedbackEntries = useAppStore((state) => state.feedbackEntries);
  const feedbackCount = useAppStore((state) => state.feedbackEntries.length);
  const reviewedCount = useAppStore((state) => state.feedbackEntries.filter((item) => item.reviewed).length);
  const qaCompletedCount = useAppStore((state) => state.qaCompletedIds.length);
  const openCount = feedbackCount - reviewedCount;
  const qaTotalCount = 5;
  const isDemoReady = qaCompletedCount === qaTotalCount && openCount === 0;
  const categorySummary = [
    `bugs ${feedbackEntries.filter((item) => item.category === "bug").length}`,
    `ideas ${feedbackEntries.filter((item) => item.category === "idea").length}`,
    `safety ${feedbackEntries.filter((item) => item.category === "safety").length}`,
    `content ${feedbackEntries.filter((item) => item.category === "content").length}`
  ].join(" | ");

  async function handleShareStatusSummary() {
    const summary = [
      "KurdLove Status Summary",
      `Status: ${isDemoReady ? "Ready to share" : "Needs final review"}`,
      `QA signoff: ${qaCompletedCount}/${qaTotalCount}`,
      `Feedback: ${feedbackCount} total, ${openCount} open, ${reviewedCount} reviewed`,
      "",
      isDemoReady
        ? "The current build looks ready to share."
        : "A final pass through QA signoff and open feedback is still recommended."
    ].join("\n");

    await shareAppMessage({
      title: "KurdLove Status Summary",
      message: summary
    });
  }

  return (
    <Screen title="Help & Support" subtitle="Quick guidance for using, presenting, and validating KurdLove.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.kicker, { color: colors.accent }]}>Product support</Text>
          <Text style={[styles.summary, { color: colors.text }]}>Need help navigating the app?</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            Use the tools below to validate the current app state, inspect content, or run a final QA signoff before sharing KurdLove.
          </Text>
        </DetailSectionCard>

        <DetailSectionCard backgroundColor={colors.card} borderColor={isDemoReady ? colors.accentAlt : colors.border}>
          <Text style={[styles.kicker, { color: isDemoReady ? colors.accentAlt : colors.accent }]}>Release readiness</Text>
          <Text style={[styles.summary, { color: colors.text }]}>
            {isDemoReady ? "KurdLove looks ready to share" : "A final review is still recommended"}
          </Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            QA signoff is at {qaCompletedCount}/{qaTotalCount}, and the app currently has {openCount} open feedback note{openCount === 1 ? "" : "s"}.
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
              label="Review feedback log"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/feedback-log");
              }}
            />
            <ActionPillButton
              label="Share status summary"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                void handleShareStatusSummary();
              }}
            />
          </View>
        </DetailSectionCard>

        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.title, { color: colors.text }]}>Quality and release tools</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            Best for internal review, handoff, and final release checks before showing the product to others.
          </Text>
          <View style={styles.actions}>
            <ActionPillButton
              label="What's new"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/whats-new");
              }}
            />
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
              label="Open Inspector"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/inspector");
              }}
            />
            <ActionPillButton
              label="Open Snapshot"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/snapshot");
              }}
            />
          </View>
        </DetailSectionCard>

        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.title, { color: colors.text }]}>Safety and control</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            If something feels off in the community experience, review blocked users or revisit privacy settings.
          </Text>
          <View style={styles.actions}>
            <ActionPillButton
              label="Safety Center"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/safety-center");
              }}
            />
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
              label="Privacy settings"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/privacy");
              }}
            />
            <ActionPillButton
              label="Blocked users"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/blocked");
              }}
            />
          </View>
        </DetailSectionCard>

        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.title, { color: colors.text }]}>Product feedback</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            Log bugs, ideas, content gaps, or trust concerns directly from the app. {feedbackCount} note{feedbackCount === 1 ? "" : "s"} saved, {openCount} open, {reviewedCount} reviewed.
          </Text>
          {feedbackCount > 0 ? <Text style={[styles.body, { color: colors.muted }]}>{categorySummary}</Text> : null}
          <View style={styles.actions}>
            <ActionPillButton
              label="Send feedback"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/feedback");
              }}
            />
            <ActionPillButton
              label="Review feedback log"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/feedback-log");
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

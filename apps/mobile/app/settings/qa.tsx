import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { SectionHeader } from "@/components/common/SectionHeader";
import { radius } from "@/constants/theme";
import { shareAppMessage } from "@/lib/share";
import { useAppStore } from "@/store/app-store";
import { useTheme } from "@/hooks/use-theme";

const qaSections = [
  {
    id: "launcher",
    eyebrow: "1. Launcher",
    title: "Launcher and setup",
    body: "Verify featured scenario, walkthroughs, presenter quick start, quick presets, and launcher status refresh.",
    actions: [
      { label: "Open launcher", route: "/" as const },
      { label: "Open settings", route: "/settings" as const }
    ]
  },
  {
    id: "core",
    eyebrow: "2. Core flows",
    title: "Onboarding, Home, Ask, Events, Services, People",
    body: "Walk through the main product surfaces and confirm save, create, and detail flows still feel coherent.",
    actions: [
      { label: "Open Home", route: "/" as const },
      { label: "Open Ask", route: "/ask" as const },
      { label: "Open Events", route: "/events" as const },
      { label: "Open Services", route: "/services" as const },
      { label: "Open People", route: "/people" as const }
    ]
  },
  {
    id: "utility",
    eyebrow: "3. Utility",
    title: "Search, Saved, Notifications, Profile",
    body: "Check that the supporting layers still feel premium and are directly usable with inline actions and smart empty states.",
    actions: [
      { label: "Open Search", route: "/search" as const },
      { label: "Open Saved", route: "/saved" as const },
      { label: "Open Notifications", route: "/notifications" as const },
      { label: "Open Profile", route: "/profile" as const }
    ]
  },
  {
    id: "demo-tools",
    eyebrow: "4. Support tools",
    title: "Inspector, snapshot, sync, reset",
    body: "Confirm the support tool layer still works for presets, inspection, sharing, sync, and reset across mobile and backend state.",
    actions: [
      { label: "Open inspector", route: "/settings/inspector" as const },
      { label: "Open snapshot", route: "/settings/snapshot" as const },
      { label: "Open settings", route: "/settings" as const }
    ]
  },
  {
    id: "safety",
    eyebrow: "5. Safety",
    title: "Report and block flows",
    body: "Use a person, question, event, or service detail page to verify moderation actions still land cleanly and show success feedback.",
    actions: [
      { label: "Open People", route: "/people" as const },
      { label: "Open Ask", route: "/ask" as const }
    ]
  }
] as const;

export default function QaChecklistScreen() {
  const { colors } = useTheme();
  const qaCompletedIds = useAppStore((state) => state.qaCompletedIds);
  const toggleQaCompleted = useAppStore((state) => state.toggleQaCompleted);
  const resetQaChecklist = useAppStore((state) => state.resetQaChecklist);
  const completedCount = qaCompletedIds.length;
  const totalCount = qaSections.length;
  const completedSections = qaSections.filter((section) => qaCompletedIds.includes(section.id));
  const pendingSections = qaSections.filter((section) => !qaCompletedIds.includes(section.id));

  async function handleShareQaSummary() {
    const summary = [
      "KurdLove QA Signoff",
      `Progress: ${completedCount}/${totalCount}`,
      "",
      `Completed: ${completedSections.length > 0 ? completedSections.map((section) => section.title).join(", ") : "None yet"}`,
      `Pending: ${pendingSections.length > 0 ? pendingSections.map((section) => section.title).join(", ") : "None"}`
    ].join("\n");

    await shareAppMessage({
      title: "KurdLove QA Signoff",
      message: summary
    });
  }

  return (
    <Screen
      title="QA Signoff"
      subtitle="A lightweight in-app checklist for final KurdLove verification."
      right={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share QA signoff"
          onPress={() => {
            void handleShareQaSummary();
          }}
          style={({ pressed }) => [
            styles.headerButton,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              opacity: pressed ? 0.72 : 1
            }
          ]}
        >
          <Text style={[styles.headerButtonText, { color: colors.text }]}>Share</Text>
        </Pressable>
      }
    >
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard
          backgroundColor={colors.card}
          borderColor={colors.border}
          title="How to use this screen"
          titleColor={colors.text}
          description="Run through the sections below before handoff. Each card points to the most useful place to continue testing."
          descriptionColor={colors.muted}
        >
          <View style={styles.progressRow}>
            <View style={[styles.progressPill, { backgroundColor: colors.background, borderColor: colors.border }]}>
              <Text style={[styles.progressPillText, { color: colors.text }]}>
                {completedCount}/{totalCount} complete
              </Text>
            </View>
            <ActionPillButton
              label="Reset checklist"
              onPress={() => resetQaChecklist()}
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              fullWidth={false}
            />
          </View>
        </DetailSectionCard>

        {qaSections.map((section) => (
          <View key={section.id} style={styles.sectionWrap}>
            <SectionHeader eyebrow={section.eyebrow} title={section.title} detail={section.body} size="compact" />
            <DetailSectionCard
              backgroundColor={colors.card}
              borderColor={qaCompletedIds.includes(section.id) ? colors.accentAlt : colors.border}
              title="Suggested actions"
              titleColor={colors.text}
              description="Use these entry points to complete this signoff block quickly."
              descriptionColor={colors.muted}
            >
              <View style={styles.sectionTopRow}>
                <View
                  style={[
                    styles.progressPill,
                    {
                      backgroundColor: colors.background,
                      borderColor: qaCompletedIds.includes(section.id) ? colors.accentAlt : colors.border
                    }
                  ]}
                >
                  <Text
                    style={[
                      styles.progressPillText,
                      { color: qaCompletedIds.includes(section.id) ? colors.accentAlt : colors.text }
                    ]}
                  >
                    {qaCompletedIds.includes(section.id) ? "Signed off" : "Pending"}
                  </Text>
                </View>
                <ActionPillButton
                  label={qaCompletedIds.includes(section.id) ? "Mark pending" : "Mark done"}
                  onPress={() => toggleQaCompleted(section.id)}
                  backgroundColor={qaCompletedIds.includes(section.id) ? colors.card : colors.accent}
                  textColor={qaCompletedIds.includes(section.id) ? colors.text : "#FFFFFF"}
                  borderColor={qaCompletedIds.includes(section.id) ? colors.border : undefined}
                  fullWidth={false}
                />
              </View>
              <View style={styles.actionRow}>
                {section.actions.map((action) => (
                  <ActionPillButton
                    key={`${section.id}-${action.label}`}
                    label={action.label}
                    onPress={() => router.push(action.route)}
                    backgroundColor={colors.background}
                    textColor={colors.text}
                    borderColor={colors.border}
                    fullWidth={false}
                  />
                ))}
              </View>
            </DetailSectionCard>
          </View>
        ))}

        <DetailSectionCard
          backgroundColor={colors.card}
          borderColor={colors.border}
          title="Docs"
          titleColor={colors.text}
          description="Use the repo docs for the full written release notes and QA checklist alongside this in-app signoff flow."
          descriptionColor={colors.muted}
        >
          <Text style={[styles.docHint, { color: colors.muted }]}>
            See `docs/KurdLove-demo-release-notes.md` and the root `PLAN.md`.
          </Text>
          <View style={styles.actionRow}>
            <ActionPillButton
              label="Open feedback log"
              onPress={() => router.push("/settings/feedback-log")}
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              fullWidth={false}
            />
            <ActionPillButton
              label="Send feedback"
              onPress={() => router.push("/settings/feedback")}
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              fullWidth={false}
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
    gap: 18
  },
  headerButton: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 10
  },
  headerButtonText: {
    fontSize: 13,
    fontWeight: "800"
  },
  sectionWrap: {
    gap: 8
  },
  sectionTopRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    alignItems: "center"
  },
  progressRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    alignItems: "center"
  },
  progressPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8
  },
  progressPillText: {
    fontSize: 13,
    fontWeight: "800"
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  docHint: {
    fontSize: 13,
    lineHeight: 18
  }
});

import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { APP_NAME } from "@/constants/mock-data";
import { radius } from "@/constants/theme";
import { shareAppMessage } from "@/lib/share";
import { useTheme } from "@/hooks/use-theme";

const guidelineSections = [
  {
    title: "Be warm and respectful",
    body: "KurdLove is built for real Kurdish community life. Speak to people the way you would want your family, neighbors, or friends to be treated."
  },
  {
    title: "Share useful, honest information",
    body: "Questions, services, events, and posts should help people navigate everyday life. Avoid misleading details, fake recommendations, or exaggerated claims."
  },
  {
    title: "Protect trust and safety",
    body: "Harassment, hate, threats, discrimination, and pressure are not welcome. Use report and block when something crosses the line."
  },
  {
    title: "Respect privacy",
    body: "Do not post private contact details, private family information, or sensitive personal content about someone else without clear permission."
  },
  {
    title: "Keep services and events real",
    body: "Only publish services, meetups, and offers that are genuine, current, and relevant to the local community."
  }
] as const;

export default function CommunityGuidelinesScreen() {
  const { colors } = useTheme();

  async function handleShareGuidelines() {
    const message = [
      `${APP_NAME} - Community Guidelines`,
      "",
      ...guidelineSections.flatMap((section) => [section.title, section.body, ""])
    ].join("\n");

    await shareAppMessage({
      title: `${APP_NAME} - Community Guidelines`,
      message
    });
  }

  return (
    <Screen
      title="Community Guidelines"
      subtitle="A simple shared standard for how people should show up in KurdLove."
      right={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share community guidelines"
          onPress={() => {
            void handleShareGuidelines();
          }}
          style={({ pressed }) => [
            styles.shareButton,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              opacity: pressed ? 0.72 : 1
            }
          ]}
        >
          <Text style={[styles.shareButtonText, { color: colors.text }]}>Share</Text>
        </Pressable>
      }
    >
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.kicker, { color: colors.accent }]}>Community first</Text>
          <Text style={[styles.summary, { color: colors.text }]}>KurdLove works best when trust stays visible.</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            These guidelines keep the app warm, practical, and safe for people using it to find help, ask questions, meet others, and participate in local Kurdish life.
          </Text>
        </DetailSectionCard>

        {guidelineSections.map((section) => (
          <DetailSectionCard key={section.title} backgroundColor={colors.card} borderColor={colors.border}>
            <Text style={[styles.title, { color: colors.text }]}>{section.title}</Text>
            <Text style={[styles.body, { color: colors.muted }]}>{section.body}</Text>
          </DetailSectionCard>
        ))}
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
  shareButton: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 10
  },
  shareButtonText: {
    fontSize: 13,
    fontWeight: "800"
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

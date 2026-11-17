import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { APP_NAME } from "@/constants/mock-data";
import { radius } from "@/constants/theme";
import { shareAppMessage } from "@/lib/share";
import { useTheme } from "@/hooks/use-theme";

const quickSteps = [
  {
    title: "Explore Home",
    body: "Start in Home to see the community feed, local questions, services, and event signals.",
    route: "/" as const,
    label: "Open Home"
  },
  {
    title: "Ask the community",
    body: "Use Ask to read questions, answer people, or publish your own community question.",
    route: "/ask" as const,
    label: "Open Ask"
  },
  {
    title: "Find people, services, and events",
    body: "Use People, Services, and Events to discover trusted connections and useful local activity.",
    route: "/people" as const,
    label: "Open People"
  },
  {
    title: "Tune your experience",
    body: "Visit Settings to adjust language, privacy, notifications, support, and safety controls.",
    route: "/settings" as const,
    label: "Open Settings"
  }
] as const;

export default function GettingStartedScreen() {
  const { colors } = useTheme();

  async function handleShareGettingStarted() {
    const message = [
      `${APP_NAME} - Getting Started`,
      "",
      ...quickSteps.flatMap((step, index) => [`${index + 1}. ${step.title}`, step.body, ""])
    ].join("\n");

    await shareAppMessage({
      title: `${APP_NAME} - Getting Started`,
      message
    });
  }

  return (
    <Screen
      title="Getting Started"
      subtitle="A quick path through the most important parts of KurdLove for first-time users."
      right={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share getting started"
          onPress={() => {
            void handleShareGettingStarted();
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
        {quickSteps.map((step, index) => (
          <DetailSectionCard key={step.title} backgroundColor={colors.card} borderColor={colors.border}>
            <Text style={[styles.kicker, { color: colors.accentAlt }]}>Step {index + 1}</Text>
            <Text style={[styles.title, { color: colors.text }]}>{step.title}</Text>
            <Text style={[styles.body, { color: colors.muted }]}>{step.body}</Text>
            <View style={styles.actions}>
              <ActionPillButton
                label={step.label}
                backgroundColor={colors.background}
                textColor={colors.text}
                borderColor={colors.border}
                onPress={() => {
                  router.push(step.route);
                }}
              />
            </View>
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

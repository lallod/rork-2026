import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { APP_NAME } from "@/constants/mock-data";
import { radius } from "@/constants/theme";
import { shareAppMessage } from "@/lib/share";
import { useTheme } from "@/hooks/use-theme";

const releaseHighlights = [
  {
    title: "A stronger community core",
    body: "Home, Ask, People, Events, and Services now work together as one coherent Kurdish community experience instead of feeling like isolated screens."
  },
  {
    title: "Real product tooling inside the app",
    body: "KurdLove now includes QA signoff, feedback capture, feedback review, guided presets, snapshot sharing, and launch-ready status checks directly in mobile."
  },
  {
    title: "Safer moderation and privacy flows",
    body: "Report, block, privacy settings, notification preferences, blocked-user filtering, and community guidelines are now visible and usable from the app itself."
  },
  {
    title: "A more complete settings experience",
    body: "Language, appearance, location, purpose, support, account, about, guidelines, and readiness tools now make Settings feel much closer to a real product."
  }
] as const;

export default function WhatsNewScreen() {
  const { colors } = useTheme();

  async function handleShareWhatsNew() {
    const message = [
      `${APP_NAME} - What's New`,
      "",
      ...releaseHighlights.flatMap((item, index) => [`${index + 1}. ${item.title}`, item.body, ""])
    ].join("\n");

    await shareAppMessage({
      title: `${APP_NAME} - What's New`,
      message
    });
  }

  return (
    <Screen
      title="What's New"
      subtitle={`A quick look at what has been added to ${APP_NAME}.`}
      right={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share what's new"
          onPress={() => {
            void handleShareWhatsNew();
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
        {releaseHighlights.map((item, index) => (
          <DetailSectionCard key={item.title} backgroundColor={colors.card} borderColor={colors.border}>
            <Text style={[styles.kicker, { color: colors.accentAlt }]}>Update {index + 1}</Text>
            <Text style={[styles.title, { color: colors.text }]}>{item.title}</Text>
            <Text style={[styles.body, { color: colors.muted }]}>{item.body}</Text>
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
  }
});

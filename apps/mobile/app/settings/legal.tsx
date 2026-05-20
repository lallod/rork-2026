import { Pressable, ScrollView, Share, StyleSheet, Text } from "react-native";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { APP_NAME } from "@/constants/mock-data";
import { radius } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

const legalSections = [
  {
    title: "Beta product notice",
    body: "KurdLove is currently presented as a beta build. Some data is sample-based, and product behavior may evolve as testing continues."
  },
  {
    title: "Privacy and visibility",
    body: "KurdLove includes privacy controls for profile visibility, city, languages, blocking, and notification preferences. Users should review these settings before sharing broadly."
  },
  {
    title: "Reporting and safety",
    body: "Community safety relies on report, block, moderation flows, and shared guidelines. Content that harms trust, safety, or dignity should be reported."
  },
  {
    title: "Local and sample data",
    body: "Parts of the KurdLove experience may run on local sample state, mock backend state, or API-backed sample data depending on environment and beta mode."
  }
] as const;

export default function LegalSettingsScreen() {
  const { colors } = useTheme();

  async function handleShareLegal() {
    const message = [
      `${APP_NAME} - Legal & Privacy`,
      "",
      ...legalSections.flatMap((section) => [section.title, section.body, ""])
    ].join("\n");

    await Share.share({
      title: `${APP_NAME} - Legal & Privacy`,
      message
    });
  }

  return (
    <Screen
      title="Legal & Privacy"
      subtitle="A lightweight overview of privacy, safety, and beta expectations inside KurdLove."
      right={
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            void handleShareLegal();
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
        {legalSections.map((section) => (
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
  title: {
    fontSize: 16,
    fontWeight: "700"
  },
  body: {
    fontSize: 14,
    lineHeight: 20
  }
});

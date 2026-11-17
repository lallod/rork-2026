import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { APP_NAME } from "@/constants/mock-data";
import { radius } from "@/constants/theme";
import { shareAppMessage } from "@/lib/share";
import { useTheme } from "@/hooks/use-theme";

const legalSections = [
  {
    title: "Product notice",
    body: "KurdLove is built for dating, services, events, and local community discovery. Product behavior may evolve as the platform grows."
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
    title: "Data availability",
    body: "Parts of the KurdLove experience may use API-backed account data or device-saved state depending on the current environment."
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

    await shareAppMessage({
      title: `${APP_NAME} - Legal & Privacy`,
      message
    });
  }

  return (
    <Screen
      title="Legal & Privacy"
      subtitle="A lightweight overview of privacy, safety, and platform expectations inside KurdLove."
      right={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share legal and privacy"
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

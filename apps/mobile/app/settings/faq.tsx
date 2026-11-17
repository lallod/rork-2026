import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { APP_NAME } from "@/constants/mock-data";
import { radius } from "@/constants/theme";
import { shareAppMessage } from "@/lib/share";
import { useTheme } from "@/hooks/use-theme";

const faqItems = [
  {
    question: "How do I ask the community something?",
    answer: "Go to Ask or use the create flow to publish a question. Questions can also appear in Home when they are locally relevant."
  },
  {
    question: "How do I save something for later?",
    answer: "Use Save from cards or detail screens. Saved items show up in Saved and in the Profile saved tab."
  },
  {
    question: "How do I report or block someone?",
    answer: "Use the actions on person, question, event, service, or post detail screens. KurdLove also includes blocked users and privacy controls in Settings."
  },
  {
    question: "What is presenter mode?",
    answer: "Presenter mode hides the more technical testing tools and keeps the app cleaner when showing it to partners, investors, or stakeholders."
  },
  {
    question: "How do I leave feedback?",
    answer: "Open Support or Settings and use the feedback flow. Notes can be reviewed, filtered, shared, and marked as reviewed later."
  }
] as const;

export default function FaqScreen() {
  const { colors } = useTheme();

  async function handleShareFaq() {
    const message = [
      `${APP_NAME} - FAQ`,
      "",
      ...faqItems.flatMap((item, index) => [`${index + 1}. ${item.question}`, item.answer, ""])
    ].join("\n");

    await shareAppMessage({
      title: `${APP_NAME} - FAQ`,
      message
    });
  }

  return (
    <Screen
      title="FAQ"
      subtitle="Quick answers to the most common questions about using KurdLove."
      right={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share FAQ"
          onPress={() => {
            void handleShareFaq();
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
        {faqItems.map((item, index) => (
          <DetailSectionCard key={item.question} backgroundColor={colors.card} borderColor={colors.border}>
            <Text style={[styles.kicker, { color: colors.accentAlt }]}>Question {index + 1}</Text>
            <Text style={[styles.question, { color: colors.text }]}>{item.question}</Text>
            <Text style={[styles.answer, { color: colors.muted }]}>{item.answer}</Text>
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
  question: {
    fontSize: 16,
    fontWeight: "700"
  },
  answer: {
    fontSize: 14,
    lineHeight: 20
  }
});

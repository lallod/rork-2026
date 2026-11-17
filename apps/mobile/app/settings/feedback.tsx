import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { CreateSubmitBar } from "@/components/common/CreateSubmitBar";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { FormField } from "@/components/common/FormField";
import { Screen } from "@/components/common/Screen";
import { SelectionChip } from "@/components/common/SelectionChip";
import { SuccessStateCard } from "@/components/common/SuccessStateCard";
import { useTheme } from "@/hooks/use-theme";
import { useAppStore } from "@/store/app-store";
import type { FeedbackEntry } from "@/types";

const categories: Array<{ id: FeedbackEntry["category"]; label: string }> = [
  { id: "bug", label: "Bug" },
  { id: "idea", label: "Idea" },
  { id: "safety", label: "Safety" },
  { id: "content", label: "Content" }
];

export default function FeedbackSettingsScreen() {
  const { colors } = useTheme();
  const addFeedbackEntry = useAppStore((state) => state.addFeedbackEntry);
  const feedbackEntries = useAppStore((state) => state.feedbackEntries);
  const [category, setCategory] = useState<FeedbackEntry["category"]>("bug");
  const [message, setMessage] = useState("");
  const [didSucceed, setDidSucceed] = useState(false);

  const canSubmit = message.trim().length > 8;

  function submitFeedback() {
    if (!canSubmit) {
      return;
    }

    addFeedbackEntry({
      category,
      message: message.trim()
    });
    setMessage("");
    setDidSucceed(true);
  }

  return (
    <Screen title="Send Feedback" subtitle="Capture bugs, ideas, and trust signals directly during product use.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard
          backgroundColor={colors.card}
          borderColor={colors.border}
          title="Product feedback"
          titleColor={colors.text}
          description={`You have logged ${feedbackEntries.length} feedback note${feedbackEntries.length === 1 ? "" : "s"} in this session.`}
          descriptionColor={colors.muted}
        />

        {didSucceed ? (
          <SuccessStateCard
            title="Feedback saved"
            description="Your note is now part of the KurdLove review flow and can be picked up during QA."
          />
        ) : null}

        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <View style={styles.chipRow}>
            {categories.map((item) => (
              <SelectionChip
                key={item.id}
                label={item.label}
                selected={category === item.id}
                onPress={() => {
                  setCategory(item.id);
                  setDidSucceed(false);
                }}
                backgroundColor={colors.background}
                borderColor={colors.border}
                selectedBackgroundColor={colors.accent}
                selectedBorderColor={colors.accent}
                textColor={colors.text}
                selectedTextColor="#FFFFFF"
              />
            ))}
          </View>

          <FormField
            label="What should the team know?"
            value={message}
            onChangeText={(value) => {
              setMessage(value);
              setDidSucceed(false);
            }}
            placeholder="Describe the bug, product gap, or improvement idea..."
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            multiline
            minHeight={160}
            maxLength={1000}
          />
        </DetailSectionCard>

        <CreateSubmitBar
          label="Save feedback"
          disabled={!canSubmit}
          onPress={submitFeedback}
          accentColor={colors.accent}
          borderColor={colors.border}
        />

        <CreateSubmitBar
          label="Open feedback log"
          onPress={() => {
            router.push("/settings/feedback-log");
          }}
          accentColor={colors.accentAlt}
          borderColor={colors.border}
        />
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
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  }
});

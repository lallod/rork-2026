import { ScrollView, StyleSheet, Text, View } from "react-native";
import { CreateSubmitBar } from "@/components/common/CreateSubmitBar";
import { FormField } from "@/components/common/FormField";
import { Screen } from "@/components/common/Screen";
import { SelectionChip } from "@/components/common/SelectionChip";
import { SuccessStateCard } from "@/components/common/SuccessStateCard";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { questionCategories } from "@/constants/mock-data";
import { useCreateQuestion } from "@/hooks/use-create-question";
import { useTheme } from "@/hooks/use-theme";
import { useThemeV2 } from "@/hooks/use-theme-v2";

const MAX_SHORT_TEXT_LENGTH = 160;
const MAX_LONG_TEXT_LENGTH = 4000;

export default function CreateQuestionScreen() {
  const { colors } = useTheme();
  const { colors: v2Colors, palette, typography } = useThemeV2();
  const { body, canSubmit, category, city, country, didSucceed, isSubmitting, setBody, setCategory, setTitle, submitQuestion, title } =
    useCreateQuestion();

  return (
    <Screen title="Start a Thread" subtitle="Turn a local question into a social conversation with hashtags and city energy.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <GlassPanel glow="forum">
          <View style={styles.heroCopy}>
            <Text style={[styles.kicker, { color: palette.ice }]}>Forum composer</Text>
            <Text style={[styles.heroTitle, { color: v2Colors.text, fontSize: typography.title.lg }]}>Start a thread people actually want to reply to.</Text>
            <Text style={[styles.heroBody, { color: v2Colors.muted }]}>
              Ask for advice, start a city conversation, or invite recommendations from your Kurdish community in {city}.
            </Text>
          </View>
          <AIInsightChip label={`Posting to ${city}, ${country}`} tone="mint" />
        </GlassPanel>

        <GlassPanel glow="default">
          <FormField
            label="Thread title"
            value={title}
            onChangeText={setTitle}
            placeholder="What is the topic or question?"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            disabled={isSubmitting}
            maxLength={MAX_SHORT_TEXT_LENGTH}
          />
          <FormField
            label="Context"
            value={body}
            onChangeText={setBody}
            placeholder="Add enough detail to make replies warmer, faster, and more useful."
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            multiline
            disabled={isSubmitting}
            maxLength={MAX_LONG_TEXT_LENGTH}
          />
          <Text style={[styles.label, { color: v2Colors.text }]}>Channel</Text>
          <View style={styles.chipWrap}>
            {questionCategories.map((item) => {
              const selected = item.id === category.id;
              return (
                <SelectionChip
                  key={item.id}
                  label={item.label}
                  selected={selected}
                  disabled={isSubmitting}
                  onPress={() => setCategory(item)}
                  backgroundColor={colors.background}
                  borderColor={colors.border}
                  selectedBackgroundColor={colors.accent}
                  selectedBorderColor={colors.accent}
                  textColor={colors.text}
                  selectedTextColor="#FFFFFF"
                />
              );
            })}
          </View>
          <Text style={[styles.meta, { color: v2Colors.muted }]}>This thread will appear as local conversation in {city}, {country}.</Text>
        </GlassPanel>

        {didSucceed ? (
          <SuccessStateCard
            title="Thread published"
            description={`Your thread is now live in ${city}, ${country}.`}
          />
        ) : null}

        <CreateSubmitBar
          label={isSubmitting ? "Publishing..." : "Publish Thread"}
          disabled={!canSubmit || isSubmitting}
          busy={isSubmitting}
          accentColor={colors.accent}
          borderColor={colors.border}
          onPress={() => {
            void submitQuestion();
          }}
        />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 120,
    gap: 16
  },
  heroCopy: {
    gap: 8
  },
  kicker: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase"
  },
  heroTitle: {
    fontWeight: "800"
  },
  heroBody: {
    fontSize: 14,
    lineHeight: 20
  },
  label: {
    fontSize: 14,
    fontWeight: "700"
  },
  chipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  meta: {
    fontSize: 13,
    lineHeight: 18
  }
});

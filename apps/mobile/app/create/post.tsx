import { ScrollView, StyleSheet, Text, View } from "react-native";
import { CreateSubmitBar } from "@/components/common/CreateSubmitBar";
import { FormField } from "@/components/common/FormField";
import { Screen } from "@/components/common/Screen";
import { SuccessStateCard } from "@/components/common/SuccessStateCard";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { useCreatePost } from "@/hooks/use-create-post";
import { useTheme } from "@/hooks/use-theme";
import { useThemeV2 } from "@/hooks/use-theme-v2";

export default function CreatePostScreen() {
  const { colors } = useTheme();
  const { colors: v2Colors, palette, typography } = useThemeV2();
  const { canSubmit, caption, city, country, didSucceed, imageUrl, isSubmitting, setCaption, setImageUrl, submitPost } =
    useCreatePost();

  return (
    <Screen title="Create Story" subtitle="Share a warm update, image, invitation, or social signal with your city.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <GlassPanel glow="default">
          <View style={styles.heroCopy}>
            <Text style={[styles.kicker, { color: palette.aurora }]}>Feed composer</Text>
            <Text style={[styles.heroTitle, { color: v2Colors.text, fontSize: typography.title.lg }]}>Post something that feels alive in the feed.</Text>
            <Text style={[styles.heroBody, { color: v2Colors.muted }]}>
              Share a local story, invite people to something, or drop a visual moment from Kurdish life in {city}.
            </Text>
          </View>
          <AIInsightChip label={`Publishing to ${city}, ${country}`} tone="ice" />
        </GlassPanel>

        <GlassPanel glow="default">
          <FormField
            label="Story caption"
            value={caption}
            onChangeText={setCaption}
            placeholder="What is happening in your community today?"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            multiline
            minHeight={140}
          />
          <FormField
            label="Image URL (optional)"
            value={imageUrl}
            onChangeText={setImageUrl}
            placeholder="https://..."
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
          />
          <Text style={[styles.meta, { color: v2Colors.muted }]}>This story will appear in the feed for {city}, {country}.</Text>
        </GlassPanel>

        {didSucceed ? (
          <SuccessStateCard
            title="Story published"
            description={`Your update is now live in ${city}, ${country}.`}
          />
        ) : null}

        <CreateSubmitBar
          label={isSubmitting ? "Publishing..." : "Publish Story"}
          disabled={!canSubmit}
          accentColor={colors.accent}
          borderColor={colors.border}
          onPress={() => {
            void submitPost();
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
  meta: {
    fontSize: 13,
    lineHeight: 18
  }
});

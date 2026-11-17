import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { CardSurface } from "@/components/common/CardSurface";
import { SplitMetaRow } from "@/components/common/SplitMetaRow";
import { useTheme } from "@/hooks/use-theme";
import type { CommunityQuestion, StatusBadge, StatusBadgeTone } from "@/types";

type QuestionCardProps = {
  question: CommunityQuestion;
  onPress?: () => void;
  statusBadges?: StatusBadge[];
  isSaved?: boolean;
  onSave?: () => void;
  onOpen?: () => void;
};

export const QuestionCard = memo(function QuestionCard({
  question,
  onPress,
  statusBadges = [],
  isSaved = false,
  onSave,
  onOpen
}: QuestionCardProps) {
  const { colors } = useTheme();
  const hasInlineActions = Boolean(onSave || onOpen);

  function getBadgeColors(tone?: StatusBadgeTone) {
    if (tone === "success") {
      return { textColor: colors.accentAlt, backgroundColor: colors.background, borderColor: colors.border };
    }
    if (tone === "neutral") {
      return { textColor: colors.text, backgroundColor: colors.background, borderColor: colors.border };
    }
    return { textColor: colors.accent, backgroundColor: colors.background, borderColor: colors.border };
  }

  return (
    <CardSurface backgroundColor={colors.card} borderColor={colors.border} onPress={hasInlineActions ? undefined : onPress} accessibilityLabel={`Open question ${question.title}`} gap={10}>
      <View style={styles.badgeRow}>
        <BadgeLabel label={question.category.label} textColor={colors.accent} />
        {statusBadges.map((badge) => (
          <BadgeLabel key={`${question.id}-${badge.label}`} label={badge.label} {...getBadgeColors(badge.tone)} />
        ))}
      </View>
      <Text style={[styles.title, { color: colors.text }]}>{question.title}</Text>
      <Text style={[styles.body, { color: colors.muted }]} numberOfLines={3}>
        {question.body}
      </Text>
      <SplitMetaRow
        left={`${question.city}, ${question.country}`}
        right={`${question.answersCount} answers`}
        leftColor={colors.text}
        rightColor={colors.muted}
      />
      {onSave || onOpen ? (
        <View style={styles.actionRow}>
          {onSave ? (
            <ActionPillButton
              label={isSaved ? "Saved" : "Save"}
              onPress={(event) => {
                event.stopPropagation();
                onSave();
              }}
              backgroundColor={isSaved ? colors.accentAlt : colors.background}
              textColor={isSaved ? "#FFFFFF" : colors.text}
              borderColor={colors.border}
              minHeight={40}
              fontSize={13}
            />
          ) : null}
          {onOpen ? (
            <ActionPillButton
              label="Answer"
              onPress={(event) => {
                event.stopPropagation();
                onOpen();
              }}
              backgroundColor={colors.accent}
              textColor="#FFFFFF"
              minHeight={40}
              fontSize={13}
            />
          ) : null}
        </View>
      ) : null}
    </CardSurface>
  );
});

const styles = StyleSheet.create({
  badgeRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap"
  },
  title: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "700"
  },
  body: {
    fontSize: 15,
    lineHeight: 22
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  }
});

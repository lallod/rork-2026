import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import type { CommunityQuestion, StatusBadge } from "@/types";

type ForumThreadCardProps = {
  thread: CommunityQuestion;
  hashtags: string[];
  statusBadges?: StatusBadge[];
  isSaved?: boolean;
  onPress?: () => void;
  onSave?: () => void;
  onReply?: () => void;
};

export function ForumThreadCard({
  thread,
  hashtags,
  statusBadges = [],
  isSaved = false,
  onPress,
  onSave,
  onReply
}: ForumThreadCardProps) {
  const { colors, palette, typography } = useThemeV2();
  const hasInlineActions = Boolean(onPress || onSave || onReply);

  return (
    <Pressable
      accessibilityRole={hasInlineActions ? undefined : "button"}
      accessibilityLabel={hasInlineActions ? undefined : `Open thread ${thread.title}`}
      onPress={hasInlineActions ? undefined : onPress}
      style={({ pressed }) => [pressed && !hasInlineActions ? styles.pressed : null]}
    >
      <GlassPanel glow="forum">
        <View style={styles.header}>
          <View style={styles.authorBlock}>
            <Text style={[styles.author, { color: colors.text }]}>{thread.author.name}</Text>
            <Text style={[styles.meta, { color: colors.muted }]}>
              {thread.city}, {thread.country} · {thread.createdAtLabel}
            </Text>
          </View>
          <AIInsightChip label={thread.featured ? "Trending in your circles" : "Community thread"} tone={thread.featured ? "mint" : "ice"} />
        </View>

        <View style={styles.badgeRow}>
          <BadgeLabel label={thread.category.label} textColor={palette.white} backgroundColor="rgba(255,107,122,0.18)" borderColor="rgba(255,255,255,0.08)" />
          {statusBadges.slice(0, 2).map((badge, index) => (
            <BadgeLabel
              key={`${thread.id}-${badge.label}-${index}`}
              label={badge.label}
              textColor={palette.white}
              backgroundColor="rgba(255,255,255,0.06)"
              borderColor="rgba(255,255,255,0.08)"
            />
          ))}
        </View>

        <Text style={[styles.title, { color: colors.text, fontSize: typography.title.lg }]}>{thread.title}</Text>
        <Text style={[styles.body, { color: colors.muted }]} numberOfLines={4}>
          {thread.body}
        </Text>

        <View style={styles.hashtagRow}>
          {hashtags.map((tag, index) => (
            <Text key={`${thread.id}-${tag}-${index}`} style={[styles.hashtag, { color: palette.ice }]}>
              #{tag}
            </Text>
          ))}
        </View>

        <View style={styles.footer}>
          <View style={styles.metrics}>
            <View style={styles.metricItem}>
              <Ionicons name="chatbubble-ellipses-outline" size={15} color={palette.mist} />
              <Text style={[styles.metricText, { color: colors.text }]}>{thread.answersCount} replies</Text>
            </View>
            <View style={styles.metricItem}>
              <Ionicons name="flame-outline" size={15} color={palette.coral} />
              <Text style={[styles.metricText, { color: colors.text }]}>{thread.featured ? "Hot" : "Live"}</Text>
            </View>
          </View>

          <View style={styles.actions}>
            {onPress ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open thread ${thread.title}`}
                onPress={(event) => {
                  event.stopPropagation();
                  onPress();
                }}
                style={styles.actionButton}
              >
                <Text style={[styles.actionText, { color: colors.text }]}>Open</Text>
              </Pressable>
            ) : null}
            {onSave ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isSaved ? `Unsave ${thread.title}` : `Save ${thread.title}`}
                accessibilityState={{ selected: isSaved }}
                onPress={(event) => {
                  event.stopPropagation();
                  onSave();
                }}
                style={styles.actionButton}
              >
                <Text style={[styles.actionText, { color: isSaved ? palette.mint : colors.text }]}>{isSaved ? "Saved" : "Save"}</Text>
              </Pressable>
            ) : null}
            {onReply ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Reply to ${thread.title}`}
                onPress={(event) => {
                  event.stopPropagation();
                  onReply();
                }}
                style={[styles.actionButton, styles.replyButton]}
              >
                <Text style={[styles.actionText, { color: palette.white }]}>Reply</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </GlassPanel>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.92
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12
  },
  authorBlock: {
    flex: 1,
    gap: 4
  },
  author: {
    fontSize: 15,
    fontWeight: "800"
  },
  meta: {
    fontSize: 12,
    lineHeight: 17
  },
  badgeRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap"
  },
  title: {
    fontWeight: "800",
    lineHeight: 28
  },
  body: {
    fontSize: 14,
    lineHeight: 21
  },
  hashtagRow: {
    flexDirection: "row",
    gap: 10,
    flexWrap: "wrap"
  },
  hashtag: {
    fontSize: 12,
    fontWeight: "700"
  },
  footer: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    alignItems: "center"
  },
  metrics: {
    flexDirection: "row",
    gap: 14,
    flexWrap: "wrap"
  },
  metricItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6
  },
  metricText: {
    fontSize: 12,
    fontWeight: "700"
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  actionButton: {
    minHeight: 34,
    borderRadius: 999,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.06)"
  },
  replyButton: {
    backgroundColor: "rgba(255,107,122,0.88)"
  },
  actionText: {
    fontSize: 12,
    fontWeight: "800"
  }
});

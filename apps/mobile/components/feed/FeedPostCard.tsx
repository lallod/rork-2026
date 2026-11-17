import { memo } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { CardSurface } from "@/components/common/CardSurface";
import { SplitMetaRow } from "@/components/common/SplitMetaRow";
import { useTheme } from "@/hooks/use-theme";
import type { FeedPost, StatusBadge, StatusBadgeTone } from "@/types";

type FeedPostCardProps = {
  post: FeedPost;
  likeCount?: number;
  commentCount?: number;
  onPress?: () => void;
  statusBadges?: StatusBadge[];
  isLiked?: boolean;
  onLike?: () => void;
  onComment?: () => void;
};

export const FeedPostCard = memo(function FeedPostCard({
  post,
  likeCount,
  commentCount,
  onPress,
  statusBadges = [],
  isLiked = false,
  onLike,
  onComment
}: FeedPostCardProps) {
  const { colors } = useTheme();
  const hasInlineActions = Boolean(onPress || onLike || onComment);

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
    <CardSurface backgroundColor={colors.card} borderColor={colors.border} onPress={hasInlineActions ? undefined : onPress} accessibilityLabel={`Open post by ${post.author.name}`}>
      <View style={styles.header}>
        <Image source={{ uri: post.author.avatar }} style={styles.avatar} />
        <View style={styles.copy}>
          <Text style={[styles.name, { color: colors.text }]}>{post.author.name}</Text>
          <Text style={[styles.meta, { color: colors.muted }]}>
            {post.author.city} - {new Date(post.createdAt).toLocaleDateString()}
          </Text>
        </View>
        {post.author.verified ? <Ionicons name="checkmark-circle" size={18} color={colors.accentAlt} /> : null}
      </View>
      {statusBadges.length ? (
        <View style={styles.badgeRow}>
          {statusBadges.map((badge) => (
            <BadgeLabel key={`${post.id}-${badge.label}`} label={badge.label} {...getBadgeColors(badge.tone)} />
          ))}
        </View>
      ) : null}
      <Text style={[styles.caption, { color: colors.text }]}>{post.caption}</Text>
      {post.media ? <Image source={{ uri: post.media }} style={styles.media} /> : null}
      <SplitMetaRow
        left={`${likeCount ?? post.likes} likes`}
        right={`${commentCount ?? post.comments} comments`}
        leftColor={colors.muted}
        rightColor={colors.muted}
      />
      {onPress || onLike || onComment ? (
        <View style={styles.actionRow}>
          {onPress ? (
            <ActionPillButton
              label="Open"
              onPress={(event) => {
                event.stopPropagation();
                onPress();
              }}
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              minHeight={40}
              fontSize={13}
              fullWidth={false}
            />
          ) : null}
          {onLike ? (
            <ActionPillButton
              label={isLiked ? "Liked" : "Like"}
              onPress={(event) => {
                event.stopPropagation();
                onLike();
              }}
              backgroundColor={isLiked ? colors.accentAlt : colors.background}
              textColor={isLiked ? "#FFFFFF" : colors.text}
              borderColor={colors.border}
              minHeight={40}
              fontSize={13}
            />
          ) : null}
          {onComment ? (
            <ActionPillButton
              label="Comment"
              onPress={(event) => {
                event.stopPropagation();
                onComment();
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
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21
  },
  copy: {
    flex: 1,
    gap: 2
  },
  badgeRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap"
  },
  name: {
    fontWeight: "700"
  },
  meta: {
    fontSize: 13,
    lineHeight: 18
  },
  media: {
    width: "100%",
    height: 220,
    borderRadius: 18
  },
  caption: {
    fontSize: 15,
    lineHeight: 22
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  }
});

import React, { useState, useCallback, useRef, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  Platform,
} from "react-native";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import {
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  MoreHorizontal,
  BadgeCheck,
  Crown,
  ImageIcon,
} from "lucide-react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { Post } from "@/mocks/posts";
import CommentsSheet from "@/components/CommentsSheet";
import { router } from "expo-router";
import { likeLivePost, toggleLiveSavedItem, type LiveFeedPost } from "@/lib/api/social";
import { toLiveUserId } from "@/lib/api/userIds";
import { queryKeys } from "@/lib/api/queryKeys";
import { openChat } from "@/lib/routing/chat";
import { getFirstShareTarget } from "@/lib/routing/shareTarget";
import { platformShadow } from "@/lib/ui/shadows";
import { fetchLocalSavedItems, toggleLocalSavedItem } from "@/lib/social/localSaved";
import { fetchLocalPostComments } from "@/lib/feed/localComments";
import { fetchLocalPostLike, saveLocalPostLike } from "@/lib/feed/localLikes";

interface PostCardProps {
  post: Post;
  index?: number;
  onHidden?: () => void;
}

const CLEAN_REACTION_EMOJIS = [
  { type: "love", emoji: "\u2764\uFE0F" },
  { type: "fire", emoji: "\uD83D\uDD25" },
  { type: "haha", emoji: "\uD83D\uDE02" },
  { type: "wow", emoji: "\uD83D\uDE2E" },
  { type: "sad", emoji: "\uD83D\uDE22" },
  { type: "applause", emoji: "\uD83D\uDC4F" },
  { type: "thoughtful", emoji: "\uD83E\uDD14" },
];
const USE_NATIVE_DRIVER = Platform.OS !== "web";

function uniqueHashtags(tags: string[]) {
  const seen = new Set<string>();
  return tags
    .map((tag) => tag.replace(/^#/, "").trim())
    .filter(Boolean)
    .filter((tag) => {
      const key = tag.toLowerCase();
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
}

function extractHashtags(text: string) {
  const seen = new Set<string>();
  return Array.from(text.matchAll(/#([\p{L}\p{N}_]+)/gu))
    .map((match) => match[1])
    .filter((tag) => {
      const key = tag.toLowerCase();
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
}

function formatCommentCount(count: number) {
  return `${count} ${count === 1 ? "comment" : "comments"}`;
}

export default React.memo(function PostCard({ post, index = 0, onHidden }: PostCardProps) {
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles } = useAppData();
  const queryClient = useQueryClient();
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const shareTarget = getFirstShareTarget(currentUser, profiles, [post.userId]);
  const visibleHashtags = uniqueHashtags([...post.hashtags, ...extractHashtags(post.content)]);
  const contentText = post.content.trim();
  const [liked, setLiked] = useState(post.liked);
  const [saved, setSaved] = useState(post.saved);
  const [likeCount, setLikeCount] = useState(post.likes);
  const [commentCount, setCommentCount] = useState(post.comments);
  const [hidden, setHidden] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [showReactions, setShowReactions] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [selectedReaction, setSelectedReaction] = useState<string | null>(null);
  const [mediaFailed, setMediaFailed] = useState(false);
  const scaleAnim = React.useRef(new Animated.Value(1)).current;
  const reactionAnims = useRef(CLEAN_REACTION_EMOJIS.map(() => new Animated.Value(0))).current;
  const entranceAnim = useRef(new Animated.Value(0)).current;
  const entranceSlide = useRef(new Animated.Value(20)).current;
  const localSavedItemsQuery = useQuery({
    queryKey: queryKeys.saved.local(liveCurrentUserId),
    queryFn: () => fetchLocalSavedItems(liveCurrentUserId),
    enabled: dataSourceMode !== "live",
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const localCommentsQuery = useQuery({
    queryKey: queryKeys.feed.localComments(post.id),
    queryFn: () => fetchLocalPostComments(post.id),
    enabled: dataSourceMode !== "live",
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const localLikeQuery = useQuery({
    queryKey: queryKeys.feed.localLike(liveCurrentUserId, post.id),
    queryFn: () => fetchLocalPostLike(liveCurrentUserId, post.id),
    enabled: dataSourceMode !== "live",
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const locallySaved = Boolean(localSavedItemsQuery.data?.some((item) => item.entityType === "post" && item.entityId === post.id));
  const localCommentCount = dataSourceMode !== "live" ? localCommentsQuery.data?.length ?? 0 : 0;
  const localLike = dataSourceMode !== "live" ? localLikeQuery.data : null;
  const effectiveLiked = dataSourceMode !== "live" && localLike ? localLike.liked : post.liked;
  const effectiveReaction = dataSourceMode !== "live" && localLike ? localLike.reactionType : null;
  const effectiveLikeCount = post.likes + (dataSourceMode !== "live" && localLike && localLike.liked !== post.liked ? (localLike.liked ? 1 : -1) : 0);

  useEffect(() => {
    const delay = Math.min(index * 80, 400);
    Animated.parallel([
      Animated.timing(entranceAnim, { toValue: 1, duration: 350, delay, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(entranceSlide, { toValue: 0, duration: 350, delay, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
  }, [entranceAnim, entranceSlide, index]);

  useEffect(() => {
    setLiked(effectiveLiked);
    setSaved(dataSourceMode === "live" ? post.saved : locallySaved);
    setLikeCount(Math.max(0, effectiveLikeCount));
    setSelectedReaction(effectiveReaction);
    setCommentCount(post.comments + localCommentCount);
  }, [dataSourceMode, effectiveLikeCount, effectiveLiked, effectiveReaction, localCommentCount, locallySaved, post.comments, post.id, post.saved]);

  const handleLike = useCallback(async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Animated.sequence([
      Animated.timing(scaleAnim, { toValue: 1.3, duration: 100, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(scaleAnim, { toValue: 1, duration: 100, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
    const previousLiked = liked;
    const nextLiked = !previousLiked;
    const applyLikeDelta = (targetLiked: boolean, baseLiked: boolean) => {
      if (targetLiked === baseLiked) return;
      setLikeCount((prev) => (targetLiked ? prev + 1 : Math.max(0, prev - 1)));
    };

    setLiked(nextLiked);
    applyLikeDelta(nextLiked, previousLiked);

    if (dataSourceMode === "live") {
      try {
        const syncedLiked = await likeLivePost(post.id, liveCurrentUserId, nextLiked);
        if (syncedLiked !== nextLiked) {
          setLiked(syncedLiked);
          applyLikeDelta(syncedLiked, nextLiked);
        }
        queryClient.setQueryData<LiveFeedPost[]>(queryKeys.feed.live, (previous = []) => previous.map((item) => {
          if (item.id !== post.id) return item;
          const nextLikes = item.likes + (syncedLiked && !previousLiked ? 1 : !syncedLiked && previousLiked ? -1 : 0);
          return { ...item, liked: syncedLiked, likes: Math.max(0, nextLikes) };
        }));
      } catch {
        setLiked(previousLiked);
        applyLikeDelta(previousLiked, nextLiked);
      }
      return;
    }

    try {
      const storedLike = await saveLocalPostLike(liveCurrentUserId, post.id, nextLiked, nextLiked ? selectedReaction : null);
      queryClient.setQueryData(queryKeys.feed.localLike(liveCurrentUserId, post.id), storedLike);
      void queryClient.invalidateQueries({ queryKey: queryKeys.feed.localLikes(liveCurrentUserId) });
    } catch {
      setLiked(previousLiked);
      applyLikeDelta(previousLiked, nextLiked);
    }
  }, [dataSourceMode, liked, liveCurrentUserId, post.id, queryClient, scaleAnim, selectedReaction]);

  const openReactions = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setShowReactions(true);
    reactionAnims.forEach((anim, idx) => {
      anim.setValue(0);
      Animated.spring(anim, { toValue: 1, speed: 14, bounciness: 10, delay: idx * 40, useNativeDriver: USE_NATIVE_DRIVER }).start();
    });
  }, [reactionAnims]);

  const selectReaction = useCallback(async (type: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSelectedReaction(type);
    setShowReactions(false);
    if (liked) {
      if (dataSourceMode !== "live") {
        try {
          const storedLike = await saveLocalPostLike(liveCurrentUserId, post.id, true, type);
          queryClient.setQueryData(queryKeys.feed.localLike(liveCurrentUserId, post.id), storedLike);
          void queryClient.invalidateQueries({ queryKey: queryKeys.feed.localLikes(liveCurrentUserId) });
        } catch {
          setSelectedReaction(selectedReaction);
        }
      }
      return;
    }

    setLiked(true);
    setLikeCount((prev) => prev + 1);

    if (dataSourceMode === "live") {
      try {
        const syncedLiked = await likeLivePost(post.id, liveCurrentUserId, true);
        queryClient.setQueryData<LiveFeedPost[]>(queryKeys.feed.live, (previous = []) => previous.map((item) => {
          if (item.id !== post.id) return item;
          const nextLikes = item.likes + (syncedLiked && !item.liked ? 1 : !syncedLiked && item.liked ? -1 : 0);
          return { ...item, liked: syncedLiked, likes: Math.max(0, nextLikes) };
        }));

        if (!syncedLiked) {
          setLiked(false);
          setLikeCount((prev) => Math.max(0, prev - 1));
          setSelectedReaction(null);
        }
      } catch {
        setLiked(false);
        setLikeCount((prev) => Math.max(0, prev - 1));
        setSelectedReaction(null);
      }
      return;
    }

    try {
      const storedLike = await saveLocalPostLike(liveCurrentUserId, post.id, true, type);
      queryClient.setQueryData(queryKeys.feed.localLike(liveCurrentUserId, post.id), storedLike);
      void queryClient.invalidateQueries({ queryKey: queryKeys.feed.localLikes(liveCurrentUserId) });
    } catch {
      setLiked(false);
      setLikeCount((prev) => Math.max(0, prev - 1));
      setSelectedReaction(null);
    }
  }, [dataSourceMode, liked, liveCurrentUserId, post.id, queryClient, selectedReaction]);

  const handleSave = useCallback(async () => {
    const nextSaved = !saved;
    setSaved(nextSaved);
    setShowOptions(false);

    if (dataSourceMode === "live") {
      try {
        const syncedSaved = await toggleLiveSavedItem("post", post.id, liveCurrentUserId);
        setSaved(syncedSaved);
        queryClient.setQueryData<LiveFeedPost[]>(queryKeys.feed.live, (previous = []) => previous.map((item) => (
          item.id === post.id ? { ...item, saved: syncedSaved } : item
        )));
        void queryClient.invalidateQueries({ queryKey: queryKeys.saved.live(liveCurrentUserId) });
      } catch {
        setSaved(!nextSaved);
      }
      return;
    }

    try {
      const result = await toggleLocalSavedItem({
        entityType: "post",
        entityId: post.id,
        userId: liveCurrentUserId,
        entityTitle: post.userName,
        entityMeta: contentText || "Post",
        route: "/post-detail",
      });
      setSaved(result.saved);
      queryClient.setQueryData(queryKeys.saved.local(liveCurrentUserId), result.items);
    } catch {
      setSaved(!nextSaved);
    }
  }, [contentText, dataSourceMode, liveCurrentUserId, post.id, post.userName, queryClient, saved]);

  const handleShare = useCallback(() => {
    if (!shareTarget) return;
    openChat({
      userId: shareTarget.id,
      userName: shareTarget.name,
      draftMessage: contentText
        ? `I wanted to share this post from ${post.userName}: ${contentText.slice(0, 80)}`
        : `I wanted to share this post from ${post.userName}.`,
    });
  }, [contentText, post.userName, shareTarget]);

  const openPostDetail = useCallback(() => {
    router.push({ pathname: "/post-detail", params: { postId: post.id } });
  }, [post.id]);

  const getReactionEmoji = (type: string): string => {
    const map: Record<string, string> = { love: "\u2764\uFE0F", fire: "\uD83D\uDD25", wow: "\uD83D\uDE2E", applause: "\uD83D\uDC4F", thoughtful: "\uD83E\uDD14", haha: "\uD83D\uDE02", sad: "\uD83D\uDE22" };
    return map[type] ?? "\u2764\uFE0F";
  };

  if (hidden) return null;

  return (
    <Animated.View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder, opacity: entranceAnim, transform: [{ translateY: entranceSlide }] }, platformShadow({ color: colors.shadowColor, offsetY: 2, radius: 8, opacity: 0.08, elevation: 2 })]} testID={`post-${post.id}`}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.userRow} activeOpacity={0.7} onPress={() => router.push({ pathname: "/user-profile", params: { userId: post.userId, source: "feed" } })}>
          <Image source={{ uri: post.userAvatar }} style={[styles.avatar, { backgroundColor: colors.secondary }]} contentFit="cover" transition={200} />
          <View style={styles.userInfo}>
            <View style={styles.nameRow}>
              <Text style={[styles.userName, { color: colors.foreground }]}>{post.userName}</Text>
              {post.userVerified && <BadgeCheck size={14} color={colors.info} style={styles.badge} />}
              {post.userPremium && <Crown size={13} color={colors.gold} style={styles.badge} />}
            </View>
            <Text style={[styles.time, { color: colors.mutedForeground }]}>{post.timeAgo}</Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity style={styles.moreButton} activeOpacity={0.6} accessibilityLabel="Post options" testID={`post-options-${post.id}`} onPress={() => setShowOptions((value) => !value)}>
          <MoreHorizontal size={20} color={colors.mutedForeground} />
        </TouchableOpacity>
      </View>

      {showOptions && (
        <View style={[styles.optionsMenu, { backgroundColor: colors.cardAlt, borderColor: colors.cardBorder }]}>
          <TouchableOpacity style={styles.optionItem} activeOpacity={0.7} onPress={() => router.push({ pathname: "/user-profile", params: { userId: post.userId, source: "feed-options" } })}>
            <Text style={[styles.optionText, { color: colors.foreground }]}>View profile</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.optionItem} activeOpacity={0.7} onPress={handleSave}>
            <Text style={[styles.optionText, { color: colors.foreground }]}>{saved ? "Remove saved post" : "Save post"}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.optionItem}
            activeOpacity={0.7}
            onPress={() => {
              setShowOptions(false);
              if (onHidden) {
                onHidden();
                return;
              }
              setHidden(true);
            }}
          >
            <Text style={[styles.optionText, { color: colors.foreground }]}>Hide this post</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.optionItem} activeOpacity={0.7} onPress={() => router.push({ pathname: "/report", params: { targetType: "post", targetId: post.id } })}>
            <Text style={[styles.optionText, { color: colors.destructive }]}>Report post</Text>
          </TouchableOpacity>
        </View>
      )}

      {contentText.length > 0 && (
        <TouchableOpacity activeOpacity={0.82} accessibilityLabel="Open post detail" testID={`post-open-${post.id}`} onPress={openPostDetail}>
          <Text style={[styles.content, { color: colors.foreground }]}>{contentText}</Text>
        </TouchableOpacity>
      )}

      {visibleHashtags.length > 0 && (
        <View style={styles.hashtagRow}>
          {visibleHashtags.map((tag) => (
            <TouchableOpacity key={tag} activeOpacity={0.7} accessibilityLabel={`Search hashtag ${tag}`} testID={`post-hashtag-${post.id}-${tag.toLowerCase()}`} onPress={() => router.push({ pathname: "/search", params: { query: `#${tag}` } })}>
              <Text style={[styles.hashtag, { color: colors.accent }]}>#{tag}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {post.media && (
        <TouchableOpacity style={[styles.mediaFrame, { backgroundColor: colors.secondary }]} activeOpacity={0.9} accessibilityLabel="Open post media" testID={`post-media-open-${post.id}`} onPress={openPostDetail}>
          <LinearGradient
            colors={[colors.secondary, colors.accent + "18", colors.info + "16"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          {!mediaFailed && (
            <Image
              source={{ uri: post.media }}
              style={styles.media}
              contentFit="cover"
              transition={300}
              onError={() => setMediaFailed(true)}
            />
          )}
          {mediaFailed && (
            <View style={styles.mediaFallback}>
              <View style={[styles.mediaFallbackIcon, { backgroundColor: colors.cardAlt }]}>
                <ImageIcon size={22} color={colors.info} />
              </View>
              <Text style={[styles.mediaFallbackText, { color: colors.textSecondary }]}>Media preview unavailable</Text>
            </View>
          )}
        </TouchableOpacity>
      )}

      {post.reactions.length > 0 && (
        <View style={styles.reactionsBar}>
          <View style={styles.reactionsList}>
            {post.reactions.slice(0, 3).map((r) => (
              <Text key={r.type} style={styles.reactionEmoji}>{getReactionEmoji(r.type)}</Text>
            ))}
            <Text style={[styles.reactionCount, { color: colors.mutedForeground }]}>{post.reactions.reduce((sum, r) => sum + r.count, 0)}</Text>
          </View>
          <Text style={[styles.commentCount, { color: colors.mutedForeground }]}>{formatCommentCount(commentCount)}</Text>
        </View>
      )}

      <View style={[styles.divider, { backgroundColor: colors.border }]} />

      <View style={styles.actions}>
        <TouchableOpacity style={styles.actionButton} onPress={handleLike} onLongPress={openReactions} activeOpacity={0.6} accessibilityLabel={liked ? "Unlike post" : "Like post"} testID={`like-${post.id}`}>
          <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
            {selectedReaction ? (
              <Text style={styles.selectedReactionEmoji}>{CLEAN_REACTION_EMOJIS.find((r) => r.type === selectedReaction)?.emoji ?? "\u2764\uFE0F"}</Text>
            ) : (
              <Heart size={20} color={liked ? colors.primary : colors.mutedForeground} fill={liked ? colors.primary : "none"} />
            )}
          </Animated.View>
          <Text style={[styles.actionText, { color: colors.mutedForeground }, liked && { color: colors.primary }]}>{likeCount}</Text>
        </TouchableOpacity>

        {showReactions && (
          <View style={[styles.reactionPopup, { backgroundColor: colors.card, borderColor: colors.cardBorder }, platformShadow({ color: "#000000", offsetY: 6, radius: 12, opacity: 0.25, elevation: 10 })]}>
            {CLEAN_REACTION_EMOJIS.map((r, idx) => (
              <Animated.View key={r.type} style={{ transform: [{ scale: reactionAnims[idx] }, { translateY: reactionAnims[idx].interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }}>
                <TouchableOpacity style={styles.reactionEmojiBtn} onPress={() => selectReaction(r.type)} activeOpacity={0.7} testID={`post-reaction-${post.id}-${r.type}`}>
                  <Text style={styles.reactionEmojiLarge}>{r.emoji}</Text>
                </TouchableOpacity>
              </Animated.View>
            ))}
          </View>
        )}

        <TouchableOpacity style={styles.actionButton} activeOpacity={0.6} accessibilityLabel="Open comments" testID={`comments-${post.id}`} onPress={() => setShowComments(true)}>
          <MessageCircle size={20} color={colors.mutedForeground} />
          <Text style={[styles.actionText, { color: colors.mutedForeground }]}>{commentCount}</Text>
        </TouchableOpacity>

        <TouchableOpacity style={[styles.actionButton, !shareTarget && styles.disabledAction]} activeOpacity={0.6} accessibilityLabel="Share post" testID={`share-${post.id}`} disabled={!shareTarget} onPress={handleShare}>
          <Share2 size={20} color={colors.mutedForeground} />
          <Text style={[styles.actionText, { color: colors.mutedForeground }]}>{post.shares}</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.actionButton} onPress={handleSave} activeOpacity={0.6} accessibilityLabel={saved ? "Remove saved post" : "Save post"} testID={`save-${post.id}`}>
          <Bookmark size={20} color={saved ? colors.gold : colors.mutedForeground} fill={saved ? colors.gold : "none"} />
        </TouchableOpacity>
      </View>

      <CommentsSheet visible={showComments} onClose={() => setShowComments(false)} postId={post.id} onCommentAdded={() => setCommentCount((value) => value + 1)} />
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    marginHorizontal: 16,
    marginBottom: 12,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
  },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8 },
  userRow: { flexDirection: "row", alignItems: "center", flex: 1 },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  userInfo: { marginLeft: 10, flex: 1 },
  nameRow: { flexDirection: "row", alignItems: "center" },
  userName: { fontSize: 14, fontWeight: "700" as const },
  badge: { marginLeft: 4 },
  time: { fontSize: 12, marginTop: 1 },
  moreButton: { padding: 4 },
  optionsMenu: {
    marginHorizontal: 14,
    marginBottom: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    overflow: "hidden",
  },
  optionItem: {
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  optionText: { fontSize: 13, fontWeight: "800" as const },
  content: { fontSize: 14, lineHeight: 20, paddingHorizontal: 14, marginBottom: 6 },
  hashtagRow: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 14, marginBottom: 8, gap: 6 },
  hashtag: { fontSize: 13, fontWeight: "500" as const },
  mediaFrame: { width: "100%", height: 210, overflow: "hidden" },
  media: { width: "100%", height: "100%" },
  mediaFallback: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
  mediaFallbackIcon: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  mediaFallbackText: { fontSize: 12, fontWeight: "600" as const },
  reactionsBar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 14, paddingVertical: 8 },
  reactionsList: { flexDirection: "row", alignItems: "center", gap: 2 },
  reactionEmoji: { fontSize: 14 },
  reactionCount: { fontSize: 12, marginLeft: 6 },
  commentCount: { fontSize: 12 },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 14 },
  actions: { flexDirection: "row", justifyContent: "space-around", paddingVertical: 8, paddingHorizontal: 6 },
  actionButton: { flexDirection: "row", alignItems: "center", paddingVertical: 6, paddingHorizontal: 10, gap: 6 },
  disabledAction: { opacity: 0.5 },
  actionText: { fontSize: 13, fontWeight: "500" as const },
  selectedReactionEmoji: { fontSize: 18 },
  reactionPopup: {
    position: "absolute", bottom: 48, left: 8, flexDirection: "row", borderRadius: 26, paddingHorizontal: 6, paddingVertical: 6, borderWidth: 1,
    gap: 2, zIndex: 100,
  },
  reactionEmojiBtn: { width: 38, height: 38, borderRadius: 19, justifyContent: "center", alignItems: "center" },
  reactionEmojiLarge: { fontSize: 22 },
});

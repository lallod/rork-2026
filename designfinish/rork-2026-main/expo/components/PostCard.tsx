import React, { useState, useCallback, useRef, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  Platform,
} from "react-native";
import * as Haptics from "@/lib/ui/haptics";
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
import { mockPosts, type Post } from "@/mocks/posts";
import CommentsSheet from "@/components/CommentsSheet";
import { router } from "expo-router";
import { likeLivePost, toggleLiveSavedItem, type LiveFeedPost } from "@/lib/api/social";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { queryKeys } from "@/lib/api/queryKeys";
import { openChat } from "@/lib/routing/chat";
import { getFirstShareTarget } from "@/lib/routing/shareTarget";
import { platformShadow } from "@/lib/ui/shadows";
import { fetchLocalSavedItems, toggleLocalSavedItem } from "@/lib/social/localSaved";
import { fetchLocalPostComments } from "@/lib/feed/localComments";
import { fetchLocalPostLike, saveLocalPostLike } from "@/lib/feed/localLikes";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { showAppAlert } from "@/lib/ui/alerts";

interface PostCardProps {
  post: Post;
  index?: number;
  onHidden?: () => void;
}

type WebMenuEvent =
  | React.MouseEvent<HTMLElement>
  | React.PointerEvent<HTMLElement>
  | React.TouchEvent<HTMLElement>;

const WEB_OPTIONS_DETAILS_STYLE: React.CSSProperties = {
  position: "relative",
  width: 44,
  height: 44,
  zIndex: 60,
};

const WEB_OPTIONS_MENU_STYLE: React.CSSProperties = {
  position: "absolute",
  top: 48,
  right: 0,
  width: 190,
  borderWidth: StyleSheet.hairlineWidth,
  borderStyle: "solid",
  borderRadius: 14,
  overflow: "hidden",
  zIndex: 50,
  boxShadow: "0 14px 28px rgba(43, 21, 46, 0.14)",
};

const WEB_OPTION_BUTTON_STYLE: React.CSSProperties = {
  minHeight: 44,
  width: "100%",
  borderTopWidth: 0,
  borderRightWidth: 0,
  borderBottomWidth: StyleSheet.hairlineWidth,
  borderLeftWidth: 0,
  borderStyle: "solid",
  backgroundColor: "transparent",
  textAlign: "left",
  paddingTop: 10,
  paddingRight: 12,
  paddingBottom: 10,
  paddingLeft: 12,
  fontSize: 13,
  fontWeight: 800,
  cursor: "pointer",
};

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

function isLocalOrMockPost(post: Post) {
  if (post.source === "live") {
    return false;
  }
  if (post.source === "local" || post.source === "mock") {
    return true;
  }

  const stablePostId = post.id.replace(/-page-\d+$/, "");
  return stablePostId.startsWith("local-post-") || mockPosts.some((item) => item.id === stablePostId);
}

export default React.memo(function PostCard({ post, index = 0, onHidden }: PostCardProps) {
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError } = useAppData();
  const queryClient = useQueryClient();
  const useLivePostInteractions = dataSourceMode === "live" && !isLocalOrMockPost(post);
  const liveCurrentUserId = useLivePostInteractions && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const canUseLiveIdentity = !useLivePostInteractions || (!isCurrentUserLoading && !isCurrentUserError && Boolean(liveCurrentUserId));
  const shareTarget = getFirstShareTarget(currentUser, profiles, [post.userId]);
  const contentText = post.content.trim();
  const visibleHashtags = uniqueHashtags([...post.hashtags, ...extractHashtags(contentText)]);
  const isOwnPost = Boolean(liveCurrentUserId && isSameLiveUserId(post.userId, liveCurrentUserId));
  const [liked, setLiked] = useState(post.liked);
  const [saved, setSaved] = useState(post.saved);
  const [likeCount, setLikeCount] = useState(post.likes);
  const [commentCount, setCommentCount] = useState(post.comments);
  const [hidden, setHidden] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [showReactions, setShowReactions] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [selectedReaction, setSelectedReaction] = useState<string | null>(null);
  const [isLikePending, setIsLikePending] = useState(false);
  const [isSavePending, setIsSavePending] = useState(false);
  const [mediaFailed, setMediaFailed] = useState(false);
  const scaleAnim = React.useRef(new Animated.Value(1)).current;
  const reactionAnims = useRef(CLEAN_REACTION_EMOJIS.map(() => new Animated.Value(0))).current;
  const entranceAnim = useRef(new Animated.Value(Platform.OS === "web" ? 1 : 0)).current;
  const entranceSlide = useRef(new Animated.Value(Platform.OS === "web" ? 0 : 20)).current;
  const webMenuActionGuardRef = useRef(0);
  const localSavedItemsQuery = useQuery({
    queryKey: queryKeys.saved.local(liveCurrentUserId),
    queryFn: () => fetchLocalSavedItems(liveCurrentUserId),
    enabled: !useLivePostInteractions,
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const localCommentsQuery = useQuery({
    queryKey: queryKeys.feed.localComments(post.id),
    queryFn: () => fetchLocalPostComments(post.id),
    enabled: !useLivePostInteractions,
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const localLikeQuery = useQuery({
    queryKey: queryKeys.feed.localLike(liveCurrentUserId, post.id),
    queryFn: () => fetchLocalPostLike(liveCurrentUserId, post.id),
    enabled: !useLivePostInteractions,
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const locallySaved = Boolean(localSavedItemsQuery.data?.some((item) => item.entityType === "post" && item.entityId === post.id));
  const localCommentCount = !useLivePostInteractions ? localCommentsQuery.data?.length ?? 0 : 0;
  const localLike = !useLivePostInteractions ? localLikeQuery.data : null;
  const effectiveLiked = !useLivePostInteractions && localLike ? localLike.liked : post.liked;
  const effectiveReaction = !useLivePostInteractions && localLike ? localLike.reactionType : null;
  const effectiveLikeCount = post.likes + (!useLivePostInteractions && localLike && localLike.liked !== post.liked ? (localLike.liked ? 1 : -1) : 0);
  const authorProfile = [currentUser, ...profiles].find((profile) => isSameLiveUserId(profile.id, post.userId));
  const isAuthorHiddenByAdmin = Boolean(authorProfile && !isSameLiveUserId(authorProfile.id, currentUser.id) && !isPublicProfile(authorProfile));

  useEffect(() => {
    if (Platform.OS === "web") {
      return;
    }
    const delay = Math.min(index * 80, 400);
    Animated.parallel([
      Animated.timing(entranceAnim, { toValue: 1, duration: 350, delay, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(entranceSlide, { toValue: 0, duration: 350, delay, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
  }, [entranceAnim, entranceSlide, index]);

  useEffect(() => {
    setLiked(effectiveLiked);
    setSaved(useLivePostInteractions ? post.saved : locallySaved);
    setLikeCount(Math.max(0, effectiveLikeCount));
    setSelectedReaction(effectiveReaction);
    setCommentCount(post.comments + localCommentCount);
  }, [effectiveLikeCount, effectiveLiked, effectiveReaction, localCommentCount, locallySaved, post.comments, post.id, post.saved, useLivePostInteractions]);

  const openPostOptions = useCallback(() => {
    setShowOptions(true);
  }, []);

  const runWebMenuAction = useCallback((event: WebMenuEvent, action: () => void) => {
    event.preventDefault();
    event.stopPropagation();

    const now = Date.now();
    if (now - webMenuActionGuardRef.current < 250) {
      return;
    }

    webMenuActionGuardRef.current = now;
    event.currentTarget.closest("details")?.removeAttribute("open");
    action();
  }, []);

  const handleLike = useCallback(async () => {
    if (isLikePending) return;
    setIsLikePending(true);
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

    if (useLivePostInteractions) {
      if (!canUseLiveIdentity) {
        setLiked(previousLiked);
        applyLikeDelta(previousLiked, nextLiked);
        showAppAlert("Could not update like", "Wait for your profile to finish loading and try again.");
        setIsLikePending(false);
        return;
      }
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
        showAppAlert("Could not update like", "Your like was not saved. Try again.");
      } finally {
        setIsLikePending(false);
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
      showAppAlert("Could not update like", "Your like was not saved on this device. Try again.");
    } finally {
      setIsLikePending(false);
    }
  }, [canUseLiveIdentity, isLikePending, liked, liveCurrentUserId, post.id, queryClient, scaleAnim, selectedReaction, useLivePostInteractions]);

  const openReactions = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setShowReactions(true);
    reactionAnims.forEach((anim, idx) => {
      anim.setValue(0);
      Animated.spring(anim, { toValue: 1, speed: 14, bounciness: 10, delay: idx * 40, useNativeDriver: USE_NATIVE_DRIVER }).start();
    });
  }, [reactionAnims]);

  const selectReaction = useCallback(async (type: string) => {
    if (isLikePending) return;
    setIsLikePending(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSelectedReaction(type);
    setShowReactions(false);
    if (liked) {
      if (!useLivePostInteractions) {
        try {
          const storedLike = await saveLocalPostLike(liveCurrentUserId, post.id, true, type);
          queryClient.setQueryData(queryKeys.feed.localLike(liveCurrentUserId, post.id), storedLike);
          void queryClient.invalidateQueries({ queryKey: queryKeys.feed.localLikes(liveCurrentUserId) });
        } catch {
          setSelectedReaction(selectedReaction);
          showAppAlert("Could not update reaction", "Your reaction was not saved. Try again.");
        } finally {
          setIsLikePending(false);
        }
      } else {
        setIsLikePending(false);
      }
      return;
    }

    setLiked(true);
    setLikeCount((prev) => prev + 1);

    if (useLivePostInteractions) {
      if (!canUseLiveIdentity) {
        setLiked(false);
        setLikeCount((prev) => Math.max(0, prev - 1));
        setSelectedReaction(null);
        showAppAlert("Could not update reaction", "Wait for your profile to finish loading and try again.");
        setIsLikePending(false);
        return;
      }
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
        showAppAlert("Could not update reaction", "Your reaction was not saved. Try again.");
      } finally {
        setIsLikePending(false);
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
      showAppAlert("Could not update reaction", "Your reaction was not saved on this device. Try again.");
    } finally {
      setIsLikePending(false);
    }
  }, [canUseLiveIdentity, isLikePending, liked, liveCurrentUserId, post.id, queryClient, selectedReaction, useLivePostInteractions]);

  const handleSave = useCallback(async () => {
    if (isSavePending) return;
    const nextSaved = !saved;
    setIsSavePending(true);
    setSaved(nextSaved);
    setShowOptions(false);

    if (useLivePostInteractions) {
      if (!canUseLiveIdentity) {
        setSaved(!nextSaved);
        showAppAlert("Could not update saved post", "Wait for your profile to finish loading and try again.");
        return;
      }
      try {
        const syncedSaved = await toggleLiveSavedItem("post", post.id, liveCurrentUserId);
        setSaved(syncedSaved);
        queryClient.setQueryData<LiveFeedPost[]>(queryKeys.feed.live, (previous = []) => previous.map((item) => (
          item.id === post.id ? { ...item, saved: syncedSaved } : item
        )));
        void queryClient.invalidateQueries({ queryKey: queryKeys.saved.live(liveCurrentUserId) });
      } catch {
        setSaved(!nextSaved);
        showAppAlert("Could not update saved post", "The post was not saved. Try again.");
      } finally {
        setIsSavePending(false);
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
      showAppAlert("Could not update saved post", "The post was not saved on this device. Try again.");
    } finally {
      setIsSavePending(false);
    }
  }, [canUseLiveIdentity, contentText, isSavePending, liveCurrentUserId, post.id, post.userName, queryClient, saved, useLivePostInteractions]);

  const handleShare = useCallback(() => {
    if (!shareTarget) return;
    openChat({
      userId: shareTarget.id,
      userName: shareTarget.name,
      sharedPostId: post.id,
      sharedPostName: `${post.userName}'s post`,
      sharedPostImage: post.media ?? post.userAvatar,
      draftMessage: contentText
        ? `I wanted to share this post from ${post.userName}: ${contentText.slice(0, 80)}`
        : `I wanted to share this post from ${post.userName}.`,
    });
  }, [contentText, post.id, post.media, post.userAvatar, post.userName, shareTarget]);

  const openPostDetail = useCallback(() => {
    router.push({ pathname: "/post-detail", params: { postId: post.id } });
  }, [post.id]);

  const getReactionEmoji = (type: string): string => {
    const map: Record<string, string> = { love: "\u2764\uFE0F", fire: "\uD83D\uDD25", wow: "\uD83D\uDE2E", applause: "\uD83D\uDC4F", thoughtful: "\uD83E\uDD14", haha: "\uD83D\uDE02", sad: "\uD83D\uDE22" };
    return map[type] ?? "\u2764\uFE0F";
  };

  if (hidden || isAuthorHiddenByAdmin) return null;

  const postLabel = contentText.length > 0
    ? `${post.userName}'s post: ${contentText.slice(0, 54)}${contentText.length > 54 ? "..." : ""}`
    : `${post.userName}'s post`;
  const isWeb = Platform.OS === "web";
  const webMoreButtonStyle = isWeb
    ? StyleSheet.flatten([styles.moreButton, styles.webMoreButton])
    : undefined;

  return (
    <Animated.View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder, opacity: entranceAnim, transform: [{ translateY: entranceSlide }] }, platformShadow({ color: colors.shadowColor, offsetY: 2, radius: 8, opacity: 0.08, elevation: 2 })]} testID={`post-${post.id}`}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Open ${post.userName} profile`} style={styles.userRow} activeOpacity={0.7} onPress={() => router.push({ pathname: "/user-profile", params: { userId: post.userId, source: "feed" } })}>
          <Image source={{ uri: post.userAvatar }} style={[styles.avatar, { backgroundColor: colors.secondary }]} contentFit="cover" transition={Platform.OS === "web" ? 0 : 200} />
          <View style={styles.userInfo}>
            <View style={styles.nameRow}>
              <Text style={[styles.userName, { color: colors.foreground }]}>{post.userName}</Text>
              {post.userVerified && <BadgeCheck size={14} color={colors.info} style={styles.badge} />}
              {post.userPremium && <Crown size={13} color={colors.gold} style={styles.badge} />}
            </View>
            <Text style={[styles.time, { color: colors.mutedForeground }]}>{post.timeAgo}</Text>
          </View>
        </TouchableOpacity>
        {isWeb ? (
          <details data-testid={`post-options-menu-${post.id}`} style={WEB_OPTIONS_DETAILS_STYLE}>
            <summary role="button" tabIndex={0} aria-label={`Post options for ${postLabel}`} data-testid={`post-options-${post.id}`} style={webMoreButtonStyle as React.CSSProperties}>
              <MoreHorizontal size={20} color={colors.mutedForeground} />
            </summary>
            <div style={{ ...WEB_OPTIONS_MENU_STYLE, backgroundColor: colors.cardAlt, borderColor: colors.cardBorder }}>
              <button
                type="button"
                data-testid={`post-option-view-profile-${post.id}`}
                aria-label={`View ${post.userName} profile`}
                style={{ ...WEB_OPTION_BUTTON_STYLE, color: colors.foreground, borderBottomColor: colors.cardBorder }}
                onPointerDown={(event) => runWebMenuAction(event, () => router.push({ pathname: "/user-profile", params: { userId: post.userId, source: "feed-options" } }))}
                onTouchEnd={(event) => runWebMenuAction(event, () => router.push({ pathname: "/user-profile", params: { userId: post.userId, source: "feed-options" } }))}
                onClick={(event) => runWebMenuAction(event, () => router.push({ pathname: "/user-profile", params: { userId: post.userId, source: "feed-options" } }))}
              >
                View profile
              </button>
              <button
                type="button"
                data-testid={`post-option-save-${post.id}`}
                aria-label={saved ? `Remove saved ${postLabel}` : `Save ${postLabel}`}
                aria-disabled={isSavePending}
                disabled={isSavePending}
                style={{ ...WEB_OPTION_BUTTON_STYLE, color: isSavePending ? colors.mutedForeground : colors.foreground, borderBottomColor: colors.cardBorder, opacity: isSavePending ? 0.55 : 1, cursor: isSavePending ? "default" : "pointer" }}
                onPointerDown={(event) => runWebMenuAction(event, () => void handleSave())}
                onTouchEnd={(event) => runWebMenuAction(event, () => void handleSave())}
                onClick={(event) => runWebMenuAction(event, () => void handleSave())}
              >
                {isSavePending ? "Saving..." : saved ? "Remove saved post" : "Save post"}
              </button>
              <button
                type="button"
                data-testid={`post-option-hide-${post.id}`}
                aria-label={`Hide ${postLabel}`}
                style={{ ...WEB_OPTION_BUTTON_STYLE, color: colors.foreground, borderBottomColor: colors.cardBorder }}
                onPointerDown={(event) => runWebMenuAction(event, () => {
                  if (onHidden) {
                    onHidden();
                    return;
                  }
                  setHidden(true);
                })}
                onTouchEnd={(event) => runWebMenuAction(event, () => {
                  if (onHidden) {
                    onHidden();
                    return;
                  }
                  setHidden(true);
                })}
                onClick={(event) => runWebMenuAction(event, () => {
                  if (onHidden) {
                    onHidden();
                    return;
                  }
                  setHidden(true);
                })}
              >
                Hide this post
              </button>
              {!isOwnPost ? (
                <button
                  type="button"
                  data-testid={`post-option-report-${post.id}`}
                  aria-label={`Report ${postLabel}`}
                  style={{ ...WEB_OPTION_BUTTON_STYLE, color: colors.destructive, borderBottomWidth: 0 }}
                  onPointerDown={(event) => runWebMenuAction(event, () => router.push({ pathname: "/report", params: { targetType: "post", targetId: post.id } }))}
                  onTouchEnd={(event) => runWebMenuAction(event, () => router.push({ pathname: "/report", params: { targetType: "post", targetId: post.id } }))}
                  onClick={(event) => runWebMenuAction(event, () => router.push({ pathname: "/report", params: { targetType: "post", targetId: post.id } }))}
                >
                  Report post
                </button>
              ) : null}
            </div>
          </details>
        ) : (
          <TouchableOpacity style={styles.moreButton} accessibilityRole="button" accessibilityLabel={`Post options for ${postLabel}`} testID={`post-options-${post.id}`} activeOpacity={0.7} onPress={openPostOptions} onPressIn={openPostOptions}>
            <MoreHorizontal size={20} color={colors.mutedForeground} />
          </TouchableOpacity>
        )}
      </View>

      {!isWeb && showOptions && (
        <View style={[styles.optionsMenu, { backgroundColor: colors.cardAlt, borderColor: colors.cardBorder }]}>
          <TouchableOpacity testID={`post-option-view-profile-${post.id}`} accessibilityRole="button" accessibilityLabel={`View ${post.userName} profile`} style={styles.optionItem} activeOpacity={0.7} onPress={() => router.push({ pathname: "/user-profile", params: { userId: post.userId, source: "feed-options" } })}>
            <Text style={[styles.optionText, { color: colors.foreground }]}>View profile</Text>
          </TouchableOpacity>
          <TouchableOpacity testID={`post-option-save-${post.id}`} accessibilityRole="button" accessibilityLabel={saved ? `Remove saved ${postLabel}` : `Save ${postLabel}`} accessibilityState={{ disabled: isSavePending, busy: isSavePending }} aria-disabled={isSavePending} disabled={isSavePending} style={[styles.optionItem, isSavePending && styles.disabledAction]} activeOpacity={isSavePending ? 1 : 0.7} onPress={handleSave}>
            <Text style={[styles.optionText, { color: isSavePending ? colors.mutedForeground : colors.foreground }]}>{isSavePending ? "Saving..." : saved ? "Remove saved post" : "Save post"}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID={`post-option-hide-${post.id}`}
            accessibilityRole="button"
            accessibilityLabel={`Hide ${postLabel}`}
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
          {!isOwnPost ? (
            <TouchableOpacity testID={`post-option-report-${post.id}`} accessibilityRole="button" accessibilityLabel={`Report ${postLabel}`} style={styles.optionItem} activeOpacity={0.7} onPress={() => router.push({ pathname: "/report", params: { targetType: "post", targetId: post.id } })}>
              <Text style={[styles.optionText, { color: colors.destructive }]}>Report post</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )}

      {contentText.length > 0 && (
        <TouchableOpacity activeOpacity={0.82} accessibilityRole="button" accessibilityLabel={`Open ${postLabel}`} testID={`post-open-${post.id}`} onPress={openPostDetail}>
          <Text style={[styles.content, { color: colors.foreground }]}>{contentText}</Text>
        </TouchableOpacity>
      )}

      {visibleHashtags.length > 0 && (
        <View style={styles.hashtagRow}>
          {visibleHashtags.map((tag) => (
            <TouchableOpacity key={tag} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`Search hashtag ${tag} from ${postLabel}`} testID={`post-hashtag-${post.id}-${tag.toLowerCase()}`} style={styles.hashtagButton} onPress={() => router.push({ pathname: "/search", params: { query: `#${tag}`, filter: "hashtags" } })}>
              <Text style={[styles.hashtag, { color: colors.accent }]}>#{tag}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {post.media && (
        <TouchableOpacity style={[styles.mediaFrame, { backgroundColor: colors.secondary }]} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel={`Open media for ${postLabel}`} testID={`post-media-open-${post.id}`} onPress={openPostDetail}>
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
              transition={Platform.OS === "web" ? 0 : 300}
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
        <TouchableOpacity style={[styles.actionButton, isLikePending && styles.disabledAction]} onPress={handleLike} onLongPress={isLikePending ? undefined : openReactions} activeOpacity={isLikePending ? 1 : 0.6} accessibilityRole="button" accessibilityLabel={liked ? `Unlike ${postLabel}` : `Like ${postLabel}`} accessibilityState={{ disabled: isLikePending, busy: isLikePending }} aria-disabled={isLikePending} disabled={isLikePending} testID={`like-${post.id}`}>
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
                <TouchableOpacity style={[styles.reactionEmojiBtn, isLikePending && styles.disabledAction]} accessibilityRole="button" accessibilityLabel={`React with ${r.type}`} accessibilityState={{ disabled: isLikePending, busy: isLikePending }} aria-disabled={isLikePending} disabled={isLikePending} onPress={() => selectReaction(r.type)} activeOpacity={isLikePending ? 1 : 0.7} testID={`post-reaction-${post.id}-${r.type}`}>
                  <Text style={styles.reactionEmojiLarge}>{r.emoji}</Text>
                </TouchableOpacity>
              </Animated.View>
            ))}
          </View>
        )}

        <TouchableOpacity style={styles.actionButton} activeOpacity={0.6} accessibilityRole="button" accessibilityLabel={`Open comments for ${postLabel}`} testID={`comments-${post.id}`} onPress={() => setShowComments(true)}>
          <MessageCircle size={20} color={colors.mutedForeground} />
          <Text style={[styles.actionText, { color: colors.mutedForeground }]}>{commentCount}</Text>
        </TouchableOpacity>

        <TouchableOpacity style={[styles.actionButton, !shareTarget && styles.disabledAction]} activeOpacity={0.6} accessibilityRole="button" accessibilityLabel={`Share ${postLabel}`} accessibilityState={{ disabled: !shareTarget }} aria-disabled={!shareTarget} testID={`share-${post.id}`} disabled={!shareTarget} onPress={handleShare}>
          <Share2 size={20} color={colors.mutedForeground} />
          <Text style={[styles.actionText, { color: colors.mutedForeground }]}>{post.shares}</Text>
        </TouchableOpacity>

        <TouchableOpacity style={[styles.actionButton, isSavePending && styles.disabledAction]} onPress={handleSave} activeOpacity={isSavePending ? 1 : 0.6} accessibilityRole="button" accessibilityLabel={saved ? `Remove saved ${postLabel}` : `Save ${postLabel}`} accessibilityState={{ disabled: isSavePending, busy: isSavePending }} aria-disabled={isSavePending} disabled={isSavePending} testID={`save-${post.id}`}>
          <Bookmark size={20} color={isSavePending ? colors.mutedForeground : saved ? colors.gold : colors.mutedForeground} fill={saved && !isSavePending ? colors.gold : "none"} />
        </TouchableOpacity>
      </View>

      <CommentsSheet visible={showComments} onClose={() => setShowComments(false)} postId={post.id} postSource={post.source} onCommentAdded={() => setCommentCount((value) => value + 1)} />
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
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8, zIndex: 20 },
  userRow: { flexDirection: "row", alignItems: "center", flex: 1 },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  userInfo: { marginLeft: 10, flex: 1 },
  nameRow: { flexDirection: "row", alignItems: "center" },
  userName: { fontSize: 14, fontWeight: "700" as const },
  badge: { marginLeft: 4 },
  time: { fontSize: 12, marginTop: 1 },
  moreButton: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  webMoreButton: { borderWidth: 0, padding: 0, backgroundColor: "transparent", cursor: "pointer" } as const,
  optionsMenu: {
    marginHorizontal: 14,
    marginBottom: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    overflow: "hidden",
  },
  optionItem: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: "center",
  },
  optionText: { fontSize: 13, fontWeight: "800" as const },
  content: { fontSize: 14, lineHeight: 20, paddingHorizontal: 14, marginBottom: 6 },
  hashtagRow: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 14, marginBottom: 8, gap: 6 },
  hashtagButton: { minWidth: 44, minHeight: 40, justifyContent: "center" },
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
  actionButton: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: 8, paddingHorizontal: 10, gap: 6 },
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

import React, { useState, useCallback, useRef, useEffect } from "react";
import { View, StyleSheet, Animated, Platform, type TextInputInstance } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";

import * as Haptics from "@/lib/ui/haptics";
import {
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  MoreHorizontal,
  BadgeCheck,
  Crown,
  RefreshCw,
  MapPin,
  Smile,
} from "lucide-react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import type { Post } from "@/types/domain";
import Avatar from "@/components/Avatar";
import CommentsSheet from "@/components/CommentsSheet";
import PostMediaGallery from "@/components/PostMediaGallery";
import { usePostAccessIds } from "@/lib/feed/usePostAccess";
import { isRestrictedPost } from "@/lib/feed/postAudience";
import { MemberTranslationField } from "@/components/translation/MemberTranslationField";
import { SyntheticPostTranslation } from "@/components/translation/SyntheticPostTranslation";
import { router } from "expo-router";
import { fetchLiveMatches, likeLivePost, toggleLiveSavedItem, type LiveFeedPost } from "@/lib/api/social";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { queryKeys } from "@/lib/api/queryKeys";
import { openChat } from "@/lib/routing/chat";
import { getFirstShareTarget } from "@/lib/routing/shareTarget";
import { platformShadow } from "@/lib/ui/shadows";
import { useLocalSavedItem } from "@/lib/social/useLocalSavedItem";
import LocalSavedFeedback from "@/components/LocalSavedFeedback";
import { fetchLocalPostComments } from "@/lib/feed/localComments";
import { fetchLocalPostLike, saveLocalPostLike, type LocalPostLike } from "@/lib/feed/localLikes";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { showAppAlert } from "@/lib/ui/alerts";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";

interface PostCardProps {
  post: Post;
  index?: number;
  onHidden?: () => void;
  onComposerFocus?: (input: TextInputInstance | null) => void;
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
  insetInlineEnd: 0,
  width: 190,
  borderWidth: StyleSheet.hairlineWidth,
  borderStyle: "solid",
  borderRadius: 8,
  overflow: "hidden",
  zIndex: 50,
  boxShadow: "0 14px 28px rgba(23, 34, 27, 0.14)",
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

function updateReactionCounts(
  reactions: LiveFeedPost["reactions"],
  previousType: string | null,
  nextType: string | null,
) {
  const counts = new Map((reactions ?? []).map((reaction) => [reaction.type, reaction.count]));
  if (previousType) {
    counts.set(previousType, Math.max(0, (counts.get(previousType) ?? 0) - 1));
  }
  if (nextType) {
    counts.set(nextType, (counts.get(nextType) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count > 0)
    .map(([type, count]) => ({ type, count }));
}

function applyPostReaction(item: LiveFeedPost, postId: string, liked: boolean, reaction: string | null): LiveFeedPost {
  if (item.id !== postId) return item;
  const nextReaction = liked ? reaction ?? "like" : null;
  return {
    ...item, liked, reactionType: nextReaction,
    likes: Math.max(0, item.likes + Number(liked) - Number(item.liked)),
    reactions: updateReactionCounts(item.reactions, item.liked ? item.reactionType ?? "like" : null, nextReaction),
  };
}

function isLocalPost(post: Post) {
  if (post.source === "live") {
    return false;
  }
  if (post.source === "local") {
    return true;
  }

  const stablePostId = post.id.replace(/-page-\d+$/, "");
  return stablePostId.startsWith("local-post-");
}

export default React.memo(function PostCard(props: PostCardProps) {
  const { authUserId, dataSourceMode } = useAppAccess();
  const { currentUser } = useAppData();
  const cardKey = JSON.stringify([authUserId, dataSourceMode, currentUser.id, props.post.id, props.post.source]);
  const restricted = dataSourceMode === "live" && isRestrictedPost(props.post.visibility);
  const access = usePostAccessIds(restricted ? [props.post.id] : []);
  if (restricted && !access.allowed(props.post.id)) return null;
  return <PostCardContent key={cardKey} {...props} />;
});

function PostCardContent({ post, index = 0, onHidden, onComposerFocus }: PostCardProps) {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const { t, isRTL } = useLanguage();
  const { dataSourceMode, authUserId } = useAppAccess();
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError } = useAppData();
  const queryClient = useQueryClient();
  const useLivePostInteractions = dataSourceMode === "live" && !isLocalPost(post);
  const liveCurrentUserId = dataSourceMode === "live" && isSupabaseAuthEnabled() ? authUserId ?? "" : toLiveUserId(currentUser.id);
  const canUseLiveIdentity = !useLivePostInteractions || (!isCurrentUserLoading && !isCurrentUserError
    && Boolean(liveCurrentUserId) && isSameLiveUserId(currentUser.id, liveCurrentUserId));
  const reactionAccount = useSettingsAccount(liveCurrentUserId, JSON.stringify([dataSourceMode, post.id, post.source]));
  const pendingReactionRef = useRef<object | null>(null);
  const reactionStateRef = useRef({ liked: post.liked, reaction: post.reactionType ?? null, count: post.likes });
  const liveShareMatchesQuery = useQuery({
    queryKey: queryKeys.messages.matches(liveCurrentUserId),
    queryFn: () => fetchLiveMatches(liveCurrentUserId),
    enabled: useLivePostInteractions && canUseLiveIdentity,
    staleTime: 30_000,
  });
  const shareTarget = getFirstShareTarget(
    currentUser,
    profiles,
    [post.userId],
    useLivePostInteractions ? (liveShareMatchesQuery.data ?? []).map((match) => match.id) : undefined,
  );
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
  const [selectedReaction, setSelectedReaction] = useState<string | null>(post.reactionType ?? null);
  const [isLikePending, setIsLikePending] = useState(false);
  const [isSavePending, setIsSavePending] = useState(false);
  const mediaUrls = post.mediaUrls?.length ? post.mediaUrls : post.media ? [post.media] : [];
  const scaleAnim = React.useRef(new Animated.Value(1)).current;
  const reactionAnims = useRef(CLEAN_REACTION_EMOJIS.map(() => new Animated.Value(0))).current;
  const entranceAnim = useRef(new Animated.Value(Platform.OS === "web" ? 1 : 0)).current;
  const entranceSlide = useRef(new Animated.Value(Platform.OS === "web" ? 0 : 20)).current;
  const webMenuActionGuardRef = useRef(0);
  const localBookmark = useLocalSavedItem(liveCurrentUserId, "post", post.id, !useLivePostInteractions);
  const saveDisabled = useLivePostInteractions ? isSavePending : localBookmark.blocked;
  const localCommentsQuery = useQuery({
    queryKey: queryKeys.feed.localComments(post.id),
    queryFn: ({ signal }) => fetchLocalPostComments(post.id, signal),
    enabled: !useLivePostInteractions && Boolean(liveCurrentUserId),
    retry: false,
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const localLikeQuery = useQuery({
    queryKey: queryKeys.feed.localLike(liveCurrentUserId, post.id),
    queryFn: () => fetchLocalPostLike(liveCurrentUserId, post.id),
    enabled: !useLivePostInteractions && Boolean(liveCurrentUserId),
    retry: false,
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const localReactionReadBlocked = !useLivePostInteractions && !localLikeQuery.isSuccess;
  const reactionDisabled = isLikePending || localReactionReadBlocked;
  const locallySaved = localBookmark.saved;
  const localCommentCount = !useLivePostInteractions ? localCommentsQuery.data?.length ?? 0 : 0;
  const localLike = !useLivePostInteractions ? localLikeQuery.data : null;
  const effectiveLiked = !useLivePostInteractions && localLike ? localLike.liked : post.liked;
  const effectiveReaction = !useLivePostInteractions && localLike ? localLike.reactionType : post.reactionType ?? null;
  const effectiveLikeCount = post.likes + (!useLivePostInteractions && localLike && localLike.liked !== post.liked ? (localLike.liked ? 1 : -1) : 0);
  const authorProfile = [currentUser, ...profiles].find((profile) => isSameLiveUserId(profile.id, post.userId));
  const isAuthorHiddenByAdmin = Boolean(authorProfile && !isSameLiveUserId(authorProfile.id, currentUser.id) && !isSameLiveUserId(authorProfile.id, liveCurrentUserId) && !isPublicProfile(authorProfile));

  useEffect(() => {
    if (Platform.OS === "web" || reducedMotion) {
      entranceAnim.setValue(1);
      entranceSlide.setValue(0);
      return;
    }
    const delay = Math.min(index * 80, 400);
    const animation = Animated.parallel([
      Animated.timing(entranceAnim, { toValue: 1, duration: 350, delay, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(entranceSlide, { toValue: 0, duration: 350, delay, useNativeDriver: USE_NATIVE_DRIVER }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [entranceAnim, entranceSlide, index, reducedMotion]);

  useEffect(() => {
    setSaved(useLivePostInteractions ? post.saved : locallySaved);
    if (!pendingReactionRef.current && !localReactionReadBlocked) {
      reactionStateRef.current = { liked: effectiveLiked, reaction: effectiveReaction, count: Math.max(0, effectiveLikeCount) };
      setLiked(effectiveLiked);
      setLikeCount(Math.max(0, effectiveLikeCount));
      setSelectedReaction(effectiveReaction);
    }
  }, [effectiveLikeCount, effectiveLiked, effectiveReaction, localReactionReadBlocked, locallySaved, post.id, post.saved, useLivePostInteractions]);

  useEffect(() => {
    if (!useLivePostInteractions && !localCommentsQuery.isSuccess) return;
    setCommentCount(post.comments + localCommentCount);
  }, [localCommentCount, localCommentsQuery.isSuccess, post.comments, post.id, useLivePostInteractions]);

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

  const updatePostReaction = useCallback(async (nextLiked: boolean, nextReaction: string | null, isReaction = false) => {
    if (pendingReactionRef.current || localReactionReadBlocked || !reactionAccount.isCurrent()) return;
    const title = isReaction ? "Could not update reaction" : "Could not update like";
    if (!liveCurrentUserId || !canUseLiveIdentity) {
      showAppAlert(title, "Wait for your profile to finish loading and try again.");
      return;
    }
    const operation = {};
    pendingReactionRef.current = operation;
    setIsLikePending(true);
    setShowReactions(false);
    const previous = reactionStateRef.current;
    const cancelReactionReads = async () => {
      if (useLivePostInteractions) {
        await queryClient.cancelQueries({ queryKey: queryKeys.feed.live });
        if (!reactionAccount.isCurrent()) return;
        await queryClient.cancelQueries({ queryKey: queryKeys.feed.detail(post.id, liveCurrentUserId) });
      } else {
        await queryClient.cancelQueries({ queryKey: queryKeys.feed.localLike(liveCurrentUserId, post.id) });
      }
    };
    try {
      await cancelReactionReads();
      if (!reactionAccount.isCurrent()) return;
      let storedLike: LocalPostLike | undefined;
      if (useLivePostInteractions) {
        const confirmed = await likeLivePost(post.id, liveCurrentUserId, nextLiked, nextReaction ?? "like");
        if (!reactionAccount.isCurrent()) return;
        if (confirmed !== nextLiked) throw new Error("Post reaction was not confirmed");
      } else {
        storedLike = await saveLocalPostLike(liveCurrentUserId, post.id, nextLiked, nextReaction);
        if (!reactionAccount.isCurrent()) return;
        if (storedLike.userId !== liveCurrentUserId || storedLike.postId !== post.id
          || storedLike.liked !== nextLiked || storedLike.reactionType !== nextReaction) {
          throw new Error("Post reaction was not confirmed");
        }
      }
      try {
        await cancelReactionReads();
        if (!reactionAccount.isCurrent()) return;
        if (useLivePostInteractions) {
          queryClient.setQueriesData<LiveFeedPost[]>({ queryKey: queryKeys.feed.account(liveCurrentUserId) }, (items) => items?.map((item) => (
            applyPostReaction(item, post.id, nextLiked, nextReaction)
          )));
          queryClient.setQueryData<LiveFeedPost>(queryKeys.feed.detail(post.id, liveCurrentUserId), (item) => (
            item ? applyPostReaction(item, post.id, nextLiked, nextReaction) : undefined
          ));
          void queryClient.invalidateQueries({ queryKey: [...queryKeys.feed.account(liveCurrentUserId), "liked"] }).catch(() => {});
        } else {
          queryClient.setQueryData(queryKeys.feed.localLike(liveCurrentUserId, post.id), storedLike);
          void queryClient.invalidateQueries({ queryKey: queryKeys.feed.localLikes(liveCurrentUserId) }).catch(() => {});
        }
      } catch {
        // A cache failure must not turn confirmed persistence into a failed reaction.
      }
      if (!reactionAccount.isCurrent()) return;
      const nextCount = Math.max(0, previous.count + Number(nextLiked) - Number(previous.liked));
      reactionStateRef.current = { liked: nextLiked, reaction: nextReaction, count: nextCount };
      setLiked(nextLiked);
      setLikeCount(nextCount);
      setSelectedReaction(nextReaction);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      if (!reducedMotion) Animated.sequence([
        Animated.timing(scaleAnim, { toValue: 1.3, duration: 100, useNativeDriver: USE_NATIVE_DRIVER }),
        Animated.timing(scaleAnim, { toValue: 1, duration: 100, useNativeDriver: USE_NATIVE_DRIVER }),
      ]).start();
    } catch {
      if (reactionAccount.isCurrent()) {
        showAppAlert(title, "We could not confirm your reaction. Check your connection and try again.");
      }
    } finally {
      if (pendingReactionRef.current === operation) {
        pendingReactionRef.current = null;
        if (reactionAccount.isCurrent()) setIsLikePending(false);
      }
    }
  }, [canUseLiveIdentity, liveCurrentUserId, localReactionReadBlocked, post.id, queryClient, reactionAccount, scaleAnim, useLivePostInteractions, reducedMotion]);

  const handleLike = useCallback(() => {
    const nextLiked = !reactionStateRef.current.liked;
    return updatePostReaction(nextLiked, nextLiked ? "like" : null);
  }, [updatePostReaction]);

  const openReactions = useCallback(() => {
    if (pendingReactionRef.current || localReactionReadBlocked || !reactionAccount.isCurrent()) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setShowReactions(true);
    reactionAnims.forEach((anim, idx) => {
      if (reducedMotion) { anim.setValue(1); return; }
      anim.setValue(0);
      Animated.spring(anim, { toValue: 1, speed: 14, bounciness: 10, delay: idx * 40, useNativeDriver: USE_NATIVE_DRIVER }).start();
    });
  }, [localReactionReadBlocked, reactionAccount, reactionAnims, reducedMotion]);

  const selectReaction = useCallback((type: string) => {
    if (!CLEAN_REACTION_EMOJIS.some((reaction) => reaction.type === type)) return;
    return updatePostReaction(true, type, true);
  }, [updatePostReaction]);

  const handleSave = useCallback(async () => {
    if (!useLivePostInteractions) {
      setShowOptions(false);
      await localBookmark.toggle({ entityTitle: post.userName, entityMeta: contentText || "Post", route: "/post-detail" });
      return;
    }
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
        queryClient.setQueryData<LiveFeedPost[]>(queryKeys.feed.account(liveCurrentUserId), (previous = []) => previous.map((item) => (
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


  }, [canUseLiveIdentity, contentText, isSavePending, liveCurrentUserId, localBookmark, post.id, post.userName, queryClient, saved, useLivePostInteractions]);

  const handleShare = useCallback(() => {
    if (!shareTarget) return;
    openChat({
      userId: shareTarget.id,
      userName: shareTarget.name,
      sharedPostId: post.id,
      sharedPostName: isRestrictedPost(post.visibility) ? "Post" : `${post.userName}'s post`,
      sharedPostImage: isRestrictedPost(post.visibility) ? undefined : post.media ?? post.userAvatar,
      draftMessage: isRestrictedPost(post.visibility) ? "I wanted to share this post." : contentText
        ? `I wanted to share this post from ${post.userName}: ${contentText.slice(0, 80)}`
        : `I wanted to share this post from ${post.userName}.`,
    });
  }, [contentText, post.id, post.media, post.userAvatar, post.userName, post.visibility, shareTarget]);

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
    <Animated.View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder, opacity: entranceAnim, transform: [{ translateY: entranceSlide }] }, platformShadow({ color: colors.shadowColor, offsetY: 1, radius: 5, opacity: 0.035, elevation: 1 })]} testID={`post-${post.id}`}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Open ${post.userName} profile`} style={styles.userRow} activeOpacity={0.7} onPress={() => router.push({ pathname: "/user-profile", params: { userId: post.userId, source: "feed" } })}>
          <Avatar uri={post.userAvatar} name={post.userName} style={[styles.avatar, { backgroundColor: colors.secondary }]} transition={Platform.OS === "web" ? 0 : 200} />
          <View style={styles.userInfo}>
            <View style={styles.nameRow}>
              <Text translate={false} style={[styles.userName, { color: colors.foreground }]}>{post.userName}</Text>
              {post.userVerified && <BadgeCheck size={14} color={colors.info} style={styles.badge} />}
              {post.userPremium && <Crown size={13} color={colors.gold} style={styles.badge} />}
            </View>
            <Text style={[styles.time, { color: colors.mutedForeground }]}>{post.timeAgo}</Text>
          </View>
        </TouchableOpacity>
        {isWeb ? (
          <details data-testid={`post-options-menu-${post.id}`} style={WEB_OPTIONS_DETAILS_STYLE}>
            <summary role="button" tabIndex={0} aria-label={t(`Post options for ${postLabel}`)} data-testid={`post-options-${post.id}`} style={webMoreButtonStyle as React.CSSProperties}>
              <MoreHorizontal size={20} color={colors.mutedForeground} />
            </summary>
            <div style={{ ...WEB_OPTIONS_MENU_STYLE, backgroundColor: colors.cardAlt, borderColor: colors.cardBorder }}>
              <button
                type="button"
                data-testid={`post-option-view-profile-${post.id}`}
                aria-label={t(`View ${post.userName} profile`)}
                style={{ ...WEB_OPTION_BUTTON_STYLE, color: colors.foreground, borderBottomColor: colors.cardBorder, textAlign: isRTL ? "right" : "left" }}
                onPointerDown={(event) => runWebMenuAction(event, () => router.push({ pathname: "/user-profile", params: { userId: post.userId, source: "feed-options" } }))}
                onTouchEnd={(event) => runWebMenuAction(event, () => router.push({ pathname: "/user-profile", params: { userId: post.userId, source: "feed-options" } }))}
                onClick={(event) => runWebMenuAction(event, () => router.push({ pathname: "/user-profile", params: { userId: post.userId, source: "feed-options" } }))}
              >
                {t("View profile")}
              </button>
              <button
                type="button"
                data-testid={`post-option-save-${post.id}`}
                aria-label={t(saved ? `Remove saved ${postLabel}` : `Save ${postLabel}`)}
                aria-disabled={isSavePending}
                disabled={isSavePending}
                style={{ ...WEB_OPTION_BUTTON_STYLE, color: isSavePending ? colors.mutedForeground : colors.foreground, borderBottomColor: colors.cardBorder, opacity: isSavePending ? 0.55 : 1, cursor: isSavePending ? "default" : "pointer", textAlign: isRTL ? "right" : "left" }}
                onPointerDown={(event) => runWebMenuAction(event, () => void handleSave())}
                onTouchEnd={(event) => runWebMenuAction(event, () => void handleSave())}
                onClick={(event) => runWebMenuAction(event, () => void handleSave())}
              >
                {t(isSavePending ? "Saving..." : saved ? "Remove saved post" : "Save post")}
              </button>
              <button
                type="button"
                data-testid={`post-option-hide-${post.id}`}
                aria-label={t(`Hide ${postLabel}`)}
                style={{ ...WEB_OPTION_BUTTON_STYLE, color: colors.foreground, borderBottomColor: colors.cardBorder, cursor: "pointer", textAlign: isRTL ? "right" : "left" }}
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
                {t("Hide this post")}
              </button>
              {!isOwnPost ? (
                <button
                  type="button"
                  data-testid={`post-option-report-${post.id}`}
                  aria-label={t(`Report ${postLabel}`)}
                  style={{ ...WEB_OPTION_BUTTON_STYLE, color: colors.destructive, borderBottomWidth: 0, cursor: "pointer", textAlign: isRTL ? "right" : "left" }}
                  onPointerDown={(event) => runWebMenuAction(event, () => router.push({ pathname: "/report", params: { targetType: "post", targetId: post.id } }))}
                  onTouchEnd={(event) => runWebMenuAction(event, () => router.push({ pathname: "/report", params: { targetType: "post", targetId: post.id } }))}
                  onClick={(event) => runWebMenuAction(event, () => router.push({ pathname: "/report", params: { targetType: "post", targetId: post.id } }))}
                >
                  {t("Report post")}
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

      {(post.mood || post.locationLabel) && (
        <View style={styles.metadataRow}>
          {post.mood && (
            <View style={styles.metadataItem}>
              <Smile size={14} color={colors.mutedForeground} />
              <Text testID={`post-mood-${post.id}`} style={[styles.metadataText, { color: colors.mutedForeground }]}>{post.mood}</Text>
            </View>
          )}
          {post.locationLabel && (
            <View style={styles.metadataItem}>
              <MapPin size={14} color={colors.mutedForeground} />
              <Text testID={`post-location-${post.id}`} translate={false} style={[styles.metadataText, { color: colors.mutedForeground }]}>{post.locationLabel}</Text>
            </View>
          )}
        </View>
      )}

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
        <MemberTranslationField kind="post" id={post.id} field="body" memberId={liveCurrentUserId}
          original={post.translationBody ?? post.content} displayText={contentText}
          eligible={useLivePostInteractions && post.isSynthetic !== true && typeof post.translationBody === "string" && canUseLiveIdentity}
          isAccessible={() => reactionAccount.isCurrent() && !hidden && !isAuthorHiddenByAdmin}>
          {(ordinaryText) => (
            <SyntheticPostTranslation type="post" id={post.id} ownerId={post.userId} memberId={liveCurrentUserId}
              original={post.translationBody ?? ""} displayText={ordinaryText}
              eligible={useLivePostInteractions && post.isSynthetic === true && canUseLiveIdentity}
              isAccessible={() => reactionAccount.isCurrent() && !hidden && !isAuthorHiddenByAdmin}>
              {(text) => (
                <TouchableOpacity style={styles.contentButton} activeOpacity={0.82} accessibilityRole="button"
                  accessibilityLabel={`Open ${text === contentText ? postLabel : `${post.userName}'s post: ${text.slice(0, 54)}${text.length > 54 ? "..." : ""}`}`}
                  testID={`post-open-${post.id}`} onPress={openPostDetail}>
                  <Text translate={false} style={[styles.content, { color: colors.foreground }]}>{text}</Text>
                </TouchableOpacity>
              )}
            </SyntheticPostTranslation>
          )}
        </MemberTranslationField>
      )}

      {visibleHashtags.length > 0 && (
        <View style={styles.hashtagRow}>
          {visibleHashtags.map((tag) => (
            <TouchableOpacity key={tag} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`Search hashtag ${tag} from ${postLabel}`} testID={`post-hashtag-${post.id}-${tag.toLowerCase()}`} style={styles.hashtagButton} onPress={() => router.push({ pathname: "/search", params: { query: `#${tag}`, filter: "hashtags" } })}>
              <Text translate={false} style={[styles.hashtag, { color: colors.accent }]}>#{tag}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {mediaUrls.length > 0 && (
        <PostMediaGallery key={JSON.stringify([post.id, mediaUrls])} postId={post.id} mediaUrls={mediaUrls}
          accessibilityLabel={`Open media for ${postLabel}`} onOpen={openPostDetail} />
      )}

      {post.reactions.length > 0 && (
        <View style={styles.reactionsBar}>
          <View style={styles.reactionsList}>
            {post.reactions.slice(0, 3).map((r) => (
              <Text key={r.type} style={styles.reactionEmoji}>{getReactionEmoji(r.type)}</Text>
            ))}
            <Text style={[styles.reactionCount, { color: colors.mutedForeground }]}>{post.reactions.reduce((sum, r) => sum + r.count, 0)}</Text>
          </View>
          <TouchableOpacity
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={showComments ? `Hide comments for ${postLabel}` : `Show comments for ${postLabel}`}
            testID={`comment-count-${post.id}`}
            style={styles.commentCountButton}
            onPress={() => setShowComments((value) => !value)}
          >
            <Text style={[styles.commentCount, { color: showComments ? colors.primary : colors.mutedForeground }]}>{!useLivePostInteractions && !localCommentsQuery.isSuccess ? "..." : formatCommentCount(commentCount)}</Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={[styles.divider, { backgroundColor: colors.border }]} />

      <View style={styles.actions}>
        <TouchableOpacity style={[styles.actionButton, reactionDisabled && styles.disabledAction]} onPress={handleLike} onLongPress={reactionDisabled ? undefined : openReactions} activeOpacity={reactionDisabled ? 1 : 0.6} accessibilityRole="button" accessibilityLabel={liked ? `Unlike ${postLabel}` : `Like ${postLabel}`} accessibilityState={{ disabled: reactionDisabled, busy: isLikePending || (!useLivePostInteractions && localLikeQuery.isFetching) }} aria-disabled={reactionDisabled} disabled={reactionDisabled} testID={`like-${post.id}`}>
          <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
            {selectedReaction ? (
              <Text style={styles.selectedReactionEmoji}>{CLEAN_REACTION_EMOJIS.find((r) => r.type === selectedReaction)?.emoji ?? "\u2764\uFE0F"}</Text>
            ) : (
              <Heart size={20} color={liked ? colors.primary : colors.mutedForeground} fill={liked ? colors.primary : "none"} />
            )}
          </Animated.View>
          <Text style={[styles.actionText, { color: colors.mutedForeground }, liked && { color: colors.primary }]}>{likeCount}</Text>
        </TouchableOpacity>

        {showReactions && !localReactionReadBlocked && (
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

        <TouchableOpacity style={styles.actionButton} activeOpacity={0.6} accessibilityRole="button" accessibilityLabel={showComments ? `Hide comments for ${postLabel}` : `Show comments for ${postLabel}`} testID={`comments-${post.id}`} onPress={() => setShowComments((value) => !value)}>
          <MessageCircle size={20} color={showComments ? colors.primary : colors.mutedForeground} />
          {post.reactions.length === 0 ? <Text style={[styles.actionText, { color: showComments ? colors.primary : colors.mutedForeground }]}>{!useLivePostInteractions && !localCommentsQuery.isSuccess ? "..." : commentCount}</Text> : null}
        </TouchableOpacity>

        <TouchableOpacity style={[styles.actionButton, !shareTarget && styles.disabledAction]} activeOpacity={0.6} accessibilityRole="button" accessibilityLabel={`Share ${postLabel}`} accessibilityState={{ disabled: !shareTarget }} aria-disabled={!shareTarget} testID={`share-${post.id}`} disabled={!shareTarget} onPress={handleShare}>
          <Share2 size={20} color={colors.mutedForeground} />
          <Text style={[styles.actionText, { color: colors.mutedForeground }]}>{post.shares}</Text>
        </TouchableOpacity>

        <TouchableOpacity style={[styles.actionButton, saveDisabled && styles.disabledAction]} onPress={handleSave} activeOpacity={saveDisabled ? 1 : 0.6} accessibilityRole="button" accessibilityLabel={saved ? `Remove saved ${postLabel}` : `Save ${postLabel}`} accessibilityState={{ disabled: saveDisabled, busy: useLivePostInteractions ? isSavePending : localBookmark.isPending || localBookmark.query.isFetching }} aria-disabled={saveDisabled} disabled={saveDisabled} testID={`save-${post.id}`}>
          <Bookmark size={20} color={isSavePending ? colors.mutedForeground : saved ? colors.gold : colors.mutedForeground} fill={saved && !isSavePending ? colors.gold : "none"} />
        </TouchableOpacity>
      </View>

      {!useLivePostInteractions && localLikeQuery.isError && (
        <View style={[styles.reactionError, { borderColor: colors.border }]} testID={`post-reaction-read-error-${post.id}`}>
          <Text accessibilityRole="alert" style={[styles.reactionErrorText, { color: colors.destructive }]}>Could not load your reactions on this device.</Text>
          <TouchableOpacity testID={`post-reaction-retry-${post.id}`} accessibilityRole="button" accessibilityLabel="Retry loading reactions" disabled={localLikeQuery.isFetching} accessibilityState={{ disabled: localLikeQuery.isFetching, busy: localLikeQuery.isFetching }} style={styles.reactionRetry} onPress={() => { void localLikeQuery.refetch(); }}>
            <RefreshCw size={18} color={colors.primary} />
          </TouchableOpacity>
        </View>
      )}

      {!useLivePostInteractions && <LocalSavedFeedback readError={localBookmark.query.isError} writeError={localBookmark.error} fetching={localBookmark.query.isFetching} onRetry={() => { void localBookmark.query.refetch(); }} />}

      <CommentsSheet
        onComposerFocus={onComposerFocus}
        visible={showComments}
        onClose={() => setShowComments(false)}
        postId={post.id}
        postSource={post.source}
        totalCount={commentCount}
        onCommentCountChange={(delta) => setCommentCount((value) => Math.max(0, value + delta))}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    marginHorizontal: 16,
    marginBottom: 12,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
  },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8, zIndex: 20 },
  userRow: { flexDirection: "row", alignItems: "center", flex: 1, minHeight: 48, minWidth: 0 },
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
    borderRadius: 8,
    overflow: "hidden",
  },
  optionItem: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: "center",
  },
  optionText: { fontSize: 13, fontWeight: "700" as const },
  contentButton: { minHeight: 48, justifyContent: "center" },
  content: { fontSize: 14, lineHeight: 20, paddingHorizontal: 14, marginBottom: 6 },
  hashtagRow: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 14, marginBottom: 8, gap: 6 },
  hashtagButton: { minWidth: 44, minHeight: 44, justifyContent: "center" },
  hashtag: { fontSize: 13, fontWeight: "500" as const },
  metadataRow: { flexDirection: "row", flexWrap: "wrap", gap: 10, paddingHorizontal: 14, paddingBottom: 8 },
  metadataItem: { flexDirection: "row", alignItems: "center", gap: 4, maxWidth: "100%" },
  metadataText: { flexShrink: 1, fontSize: 12, lineHeight: 18 },
  reactionsBar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 14 },
  reactionsList: { flexDirection: "row", alignItems: "center", gap: 2 },
  reactionEmoji: { fontSize: 14 },
  reactionCount: { fontSize: 12, marginLeft: 6 },
  commentCountButton: { minHeight: 48, minWidth: 48, justifyContent: "center" },
  commentCount: { fontSize: 12 },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 14 },
  actions: { flexDirection: "row", justifyContent: "space-around", paddingVertical: 4, paddingHorizontal: 6 },
  actionButton: { minHeight: 48, minWidth: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: 8, paddingHorizontal: 10, gap: 6 },
  disabledAction: { opacity: 0.5 },
  actionText: { fontSize: 13, fontWeight: "500" as const },
  reactionError: { flexDirection: "row", alignItems: "center", paddingStart: 14, paddingEnd: 6, borderTopWidth: StyleSheet.hairlineWidth, gap: 8 },
  reactionErrorText: { flex: 1, fontSize: 13, lineHeight: 20, paddingVertical: 8 },
  reactionRetry: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  selectedReactionEmoji: { fontSize: 18 },
  reactionPopup: {
    position: "absolute", bottom: 48, left: 4, right: 4, flexDirection: "row", flexWrap: "wrap", justifyContent: "center",
    borderRadius: 8, padding: 4, borderWidth: 1, zIndex: 100,
  },
  reactionEmojiBtn: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  reactionEmojiLarge: { fontSize: 22 },
});

import { usePostAccessIds } from "@/lib/feed/usePostAccess";
import { isRestrictedPost } from "@/lib/feed/postAudience";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, View , type ScrollViewInstance } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";

import { Stack, router, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, Trash2 } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import AppBottomNav from "@/components/AppBottomNav";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import PostCard from "@/components/PostCard";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import type { Post } from "@/types/domain";
import { deleteLiveFeedPost, fetchLiveFeedPost, hideLiveFeedPost, type LiveFeedPost, unhideLiveFeedPost } from "@/lib/api/social";
import { getApiBaseUrl } from "@/lib/api/client";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { firstParam } from "@/lib/routing/params";
import { useAppData } from "@/contexts/AppDataContext";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalFeedPost as fetchLocalDraftFeedPost, fetchLocalFeedPosts, removeLocalFeedPost } from "@/lib/feed/localFeed";
import { fetchAllLocalHiddenPostIds, hideLocalFeedPost, unhideLocalFeedPost } from "@/lib/feed/localHiddenPosts";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { confirmAppAction, showAppAlert } from "@/lib/ui/alerts";
import { useCommentComposerScroll } from "@/lib/ui/useCommentComposerScroll";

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

function stripHashtags(text: string) {
  const cleanText = text.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, " ").replace(/\s+/g, " ").trim();
  return cleanText.length > 0 ? cleanText : text.trim();
}

function formatLivePostTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Just now";
  const minutes = Math.max(1, Math.round((Date.now() - date.getTime()) / 60_000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function liveFeedPostToPost(post: LiveFeedPost): Post {
  const author = post.author;
  return {
    id: post.id,
    source: "live",
    userId: author?.id ?? post.authorId,
    userName: author?.name ?? "Community member",
    userAvatar: author?.avatar ?? "",
    userVerified: Boolean(author?.verified),
    userPremium: Boolean(author?.premium),
    content: stripHashtags(post.caption),
    mood: post.mood,
    locationLabel: post.locationLabel,
    translationBody: post.caption,
    isSynthetic: post.isSynthetic === true,
    media: post.mediaUrl,
    mediaUrls: post.mediaUrls,
    visibility: post.visibility,
    hashtags: [...(post.hashtags ?? []), ...extractHashtags(post.caption)],
    likes: post.likes,
    comments: post.comments,
    shares: 0,
    reactions: post.reactions?.length ? post.reactions : (post.likes > 0 ? [{ type: "love", count: post.likes }] : []),
    timeAgo: formatLivePostTime(post.createdAt),
    saved: Boolean(post.saved),
    liked: Boolean(post.liked),
    reactionType: post.reactionType ?? null,
  };
}

function isNotFoundError(error: unknown) {
  return error instanceof Error && /not found|removed|AI test post is not available/i.test(error.message);
}

function isLocalPostId(value?: string) {
  return Boolean(value?.startsWith("local-post-"));
}

function stableFeedPostId(postId: string) {
  return postId.replace(/-page-\d+$/, "");
}

function getPostLookupIds(postId?: string) {
  if (!postId) return [];
  const stableId = stableFeedPostId(postId);
  const prefixedId = stableId.match(/^\d+$/) ? `p${stableId}` : null;
  return Array.from(new Set([postId, stableId, prefixedId].filter(Boolean))) as string[];
}

export default function PostDetailScreen() {
  const postScrollRef = useRef<ScrollViewInstance | null>(null);
  const scrollToComposer = useCallback((offset: number, animated: boolean) => {
    postScrollRef.current?.scrollTo({ y: offset, animated });
  }, []);
  const { onComposerFocus, onScroll: onComposerScroll, onContentSizeChange: onComposerContentSizeChange, keyboardInset } = useCommentComposerScroll(scrollToComposer);
  const { topInset } = useMobileLayout();
  const params = useLocalSearchParams<{ postId?: string | string[]; id?: string | string[] }>();
  const postId = firstParam(params.postId) ?? firstParam(params.id);
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const [postHidden, setPostHidden] = useState(false);
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const hasApiBaseUrl = Boolean(getApiBaseUrl());
  const hasLivePostBackend = hasApiBaseUrl || isSupabaseAuthEnabled();
  const postLookupIds = useMemo(() => getPostLookupIds(postId), [postId]);
  const canUseLocalPostFallback = !isLiveMode;
  const localDraftPostsQuery = useQuery<Post[]>({
    queryKey: queryKeys.feed.localDrafts,
    queryFn: fetchLocalFeedPosts,
    enabled: canUseLocalPostFallback,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const localDraftPostQuery = useQuery<Post | null>({
    queryKey: queryKeys.feed.localDetail(postId ?? "unknown"),
    queryFn: () => fetchLocalDraftFeedPost(postId ?? ""),
    enabled: canUseLocalPostFallback && Boolean(postId),
    initialData: () => {
      if (!canUseLocalPostFallback || !postId) return null;
      return queryClient.getQueryData<Post>(queryKeys.feed.localDetail(postId)) ?? null;
    },
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const draftPost = canUseLocalPostFallback
    ? localDraftPostQuery.data ?? (localDraftPostsQuery.data ?? []).find((item) => postLookupIds.includes(item.id))
    : undefined;
  const shouldFetchLivePostDetail = Boolean(postId && hasLivePostBackend && !isLocalPostId(postId) && !draftPost);
  const livePostQuery = useQuery({
    queryKey: queryKeys.feed.detail(postId ?? "", liveCurrentUserId),
    queryFn: () => fetchLiveFeedPost(postId ?? "", liveCurrentUserId),
    enabled: (isLiveMode || shouldFetchLivePostDetail) && !isCurrentUserLoading && Boolean(liveCurrentUserId) && Boolean(postId),
    retry: false,
  });

  const post = useMemo(() => {
    if (!postId) return undefined;
    if (isLiveMode) {
      return livePostQuery.data ? liveFeedPostToPost(livePostQuery.data) : undefined;
    }
    if (draftPost) return draftPost;
    if ((isLiveMode || shouldFetchLivePostDetail) && livePostQuery.data) return liveFeedPostToPost(livePostQuery.data);
    if ((isLiveMode || shouldFetchLivePostDetail) && (isCurrentUserLoading || livePostQuery.isLoading)) return undefined;

    return undefined;
  }, [draftPost, isCurrentUserLoading, isLiveMode, livePostQuery.data, livePostQuery.isLoading, postId, shouldFetchLivePostDetail]);
  const canShowPost = useMemo(() => {
    if (!post) return false;
    if (isSameLiveUserId(post.userId, currentUser.id) || isSameLiveUserId(post.userId, liveCurrentUserId)) return true;
    if (isLiveMode) return true;

    const authorProfile = profiles.find((profile) => isSameLiveUserId(profile.id, post.userId));
    return Boolean(authorProfile && isPublicProfile(authorProfile));
  }, [currentUser.id, isLiveMode, liveCurrentUserId, post, profiles]);
  const restricted = isRestrictedPost(post?.visibility);
  const access = usePostAccessIds(restricted && post ? [post.id] : []);
  const visiblePost = canShowPost && !livePostQuery.isError && (!restricted || access.allowed(post!.id)) ? post : undefined;
  const isOwnPost = Boolean(visiblePost && (isSameLiveUserId(visiblePost.userId, currentUser.id) || isSameLiveUserId(visiblePost.userId, liveCurrentUserId)));
  const canRemoveLocalPost = Boolean(visiblePost && !isLiveMode && isLocalPostId(visiblePost.id) && isOwnPost);
  const canRemovePost = Boolean(visiblePost && isOwnPost && (canRemoveLocalPost || (isLiveMode && visiblePost.source === "live")));

  const isLoading = (isLiveMode || shouldFetchLivePostDetail) && livePostQuery.isLoading;
  const hasError = (isLiveMode || shouldFetchLivePostDetail) && livePostQuery.isError;
  const postNotFound = isNotFoundError(livePostQuery.error);

  useEffect(() => {
    setPostHidden(false);
  }, [postId]);

  const handleHidePost = useCallback((targetPostId: string) => {
    if (!liveCurrentUserId) {
      setPostHidden(true);
      return;
    }

    const hiddenKey = queryKeys.feed.hidden(liveCurrentUserId, dataSourceMode);
    const allHiddenKey = queryKeys.feed.localHidden("all");
    const targetStableId = stableFeedPostId(targetPostId);

    setPostHidden(true);
    queryClient.setQueryData<string[]>(hiddenKey, (previous = []) => (
      previous.some((id) => stableFeedPostId(id) === targetStableId) ? previous : [targetPostId, ...previous]
    ));
    if (!isLiveMode) {
      queryClient.setQueryData<string[]>(allHiddenKey, (previous = []) => (
        previous.some((id) => stableFeedPostId(id) === targetStableId) ? previous : [targetPostId, ...previous]
      ));
    }

    const hidePostPromise = isLiveMode
      ? hideLiveFeedPost(targetPostId, liveCurrentUserId)
      : hideLocalFeedPost(liveCurrentUserId, targetPostId);
    void hidePostPromise
      .then(async (nextHiddenPostIds) => {
        queryClient.setQueryData(hiddenKey, nextHiddenPostIds);
        if (!isLiveMode) {
          queryClient.setQueryData(allHiddenKey, await fetchAllLocalHiddenPostIds());
        }
      })
      .catch(() => {
        void queryClient.invalidateQueries({ queryKey: hiddenKey });
        if (!isLiveMode) {
          void queryClient.invalidateQueries({ queryKey: allHiddenKey });
        }
      });
  }, [dataSourceMode, isLiveMode, liveCurrentUserId, queryClient]);

  const handleUndoHidePost = useCallback((targetPostId?: string) => {
    if (!targetPostId || !liveCurrentUserId) {
      setPostHidden(false);
      return;
    }

    const hiddenKey = queryKeys.feed.hidden(liveCurrentUserId, dataSourceMode);
    const allHiddenKey = queryKeys.feed.localHidden("all");
    const targetStableId = stableFeedPostId(targetPostId);

    setPostHidden(false);
    queryClient.setQueryData<string[]>(hiddenKey, (previous = []) => previous.filter((id) => stableFeedPostId(id) !== targetStableId));
    if (!isLiveMode) {
      queryClient.setQueryData<string[]>(allHiddenKey, (previous = []) => previous.filter((id) => stableFeedPostId(id) !== targetStableId));
    }

    const unhidePostPromise = isLiveMode
      ? unhideLiveFeedPost(targetPostId, liveCurrentUserId)
      : unhideLocalFeedPost(liveCurrentUserId, targetPostId);
    void unhidePostPromise
      .then(async (nextHiddenPostIds) => {
        queryClient.setQueryData(hiddenKey, nextHiddenPostIds);
        if (!isLiveMode) {
          queryClient.setQueryData(allHiddenKey, await fetchAllLocalHiddenPostIds());
        }
      })
      .catch(() => {
        void queryClient.invalidateQueries({ queryKey: hiddenKey });
        if (!isLiveMode) {
          void queryClient.invalidateQueries({ queryKey: allHiddenKey });
        }
      });
  }, [dataSourceMode, isLiveMode, liveCurrentUserId, queryClient]);

  const handleRemovePost = useCallback(() => {
    if (!visiblePost || !canRemovePost) {
      return;
    }

    if (isLiveMode && visiblePost.source === "live") {
      confirmAppAction("Delete post?", "This removes your post from the live feed.", "Delete", () => {
        void deleteLiveFeedPost(visiblePost.id)
          .then(() => {
            queryClient.removeQueries({ queryKey: queryKeys.feed.detail(visiblePost.id, liveCurrentUserId) });
            void queryClient.invalidateQueries({ queryKey: queryKeys.feed.live });
            showAppAlert("Post deleted", "Your post was removed from the feed.");
            router.replace("/");
          })
          .catch(() => showAppAlert("Could not delete post", "Only the owner can delete this post. Check your connection and try again."));
      });
      return;
    }

    confirmAppAction("Delete post?", "This removes your local post from this device.", "Delete", () => {
      void removeLocalFeedPost(visiblePost.id, liveCurrentUserId)
        .then((nextPosts) => {
          queryClient.setQueryData<Post[]>(queryKeys.feed.localDrafts, nextPosts);
          queryClient.removeQueries({ queryKey: queryKeys.feed.localDetail(visiblePost.id) });
          showAppAlert("Post deleted", "Your local post was removed.");
          router.replace("/");
        })
        .catch(() => showAppAlert("Could not delete post", "Try again from the post detail screen."));
    });
  }, [canRemovePost, isLiveMode, liveCurrentUserId, queryClient, visiblePost]);

  if (isLiveMode && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: topInset }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView ref={postScrollRef} onScroll={onComposerScroll} onContentSizeChange={onComposerContentSizeChange} scrollEventThrottle={16} contentContainerStyle={[styles.content, { paddingTop: 14, paddingBottom: 120 + keyboardInset }]} showsVerticalScrollIndicator={false} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
        <View style={styles.headerRow}>
          <TouchableOpacity testID="post-detail-back" accessibilityRole="button" accessibilityLabel="Go back" style={[styles.headerButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/")}>
            <BackIcon size={18} color={colors.primary} />
          </TouchableOpacity>
          <View style={styles.headerTextBlock}>
            <Text style={[styles.title, { color: colors.foreground }]}>Post</Text>
          </View>
        </View>

        {visiblePost && !postHidden ? (
          <>
            {isOwnPost ? (
              <View style={styles.ownerActionsRow}>
                <TouchableOpacity
                  testID="post-detail-delete-post"
                  accessibilityRole="button"
                  accessibilityLabel={canRemovePost ? "Delete post" : "Post delete unavailable"}
                  accessibilityState={{ disabled: !canRemovePost }}
                  aria-disabled={!canRemovePost}
                  style={[styles.deleteButton, { backgroundColor: colors.destructive + "12" }, !canRemovePost && styles.disabledAction]}
                  activeOpacity={canRemovePost ? 0.75 : 1}
                  disabled={!canRemovePost}
                  onPress={handleRemovePost}
                >
                  <Trash2 size={15} color={colors.destructive} />
                  <Text style={[styles.deleteButtonText, { color: colors.destructive }]}>Delete post</Text>
                </TouchableOpacity>
              </View>
            ) : null}
            <PostCard post={visiblePost} onHidden={() => handleHidePost(visiblePost.id)} onComposerFocus={onComposerFocus} />
          </>
        ) : postHidden ? (
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Search size={28} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Post hidden</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]} numberOfLines={3}>This post is hidden from this view. You can undo it or go back to the feed.</Text>
            <View style={styles.emptyActionsRow}>
              <TouchableOpacity testID="post-detail-undo-hide" accessibilityRole="button" accessibilityLabel="Undo hidden post" style={[styles.secondaryButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => handleUndoHidePost(visiblePost?.id)}>
                <Text style={[styles.secondaryButtonText, { color: colors.primary }]}>Undo</Text>
              </TouchableOpacity>
              <TouchableOpacity testID="post-detail-back-feed" accessibilityRole="button" accessibilityLabel="Back to feed" style={[styles.primaryButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => router.replace("/")}>
                <Text style={[styles.primaryButtonText, { color: colors.primaryButtonText }]}>Back to feed</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Search size={28} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{isLoading ? "Loading post..." : postNotFound ? "Post not found" : hasError ? "Could not load post" : "Post not found"}</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]} numberOfLines={3}>
              {isLoading ? "Checking the latest post details." : postNotFound ? "The post may have been deleted or is not available." : hasError ? "Connection unavailable. Try again." : "The post may have been deleted or is not available."}
            </Text>
            <TouchableOpacity testID="post-detail-search-posts" accessibilityRole="button" accessibilityLabel="Search posts" style={[styles.primaryButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => router.push("/search")}>
              <Text style={[styles.primaryButtonText, { color: colors.primaryButtonText }]}>Search posts</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
      <AppBottomNav active="feed" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 14, paddingBottom: 120 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 12 },
  headerButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  headerTextBlock: { flex: 1 },
  title: { fontSize: 22, fontWeight: "800" as const },
  subtitle: { fontSize: 13, lineHeight: 18, marginTop: 3 },
  ownerActionsRow: { paddingHorizontal: 16, paddingBottom: 10, alignItems: "flex-end" },
  deleteButton: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 999, paddingHorizontal: 14 },
  deleteButtonText: { fontSize: 13, fontWeight: "700" as const },
  disabledAction: { opacity: 0.5 },
  emptyState: { alignItems: "center", borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, marginHorizontal: 16, marginTop: 22, padding: 24, gap: 8 },
  emptyTitle: { fontSize: 17, fontWeight: "700" as const },
  emptyText: { fontSize: 13, lineHeight: 18, textAlign: "center" as const },
  primaryButton: { minHeight: 44, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10, marginTop: 6, justifyContent: "center" },
  primaryButtonText: { fontSize: 13, fontWeight: "700" as const },
  emptyActionsRow: { flexDirection: "row", gap: 8, marginTop: 6 },
  secondaryButton: { minHeight: 44, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10, justifyContent: "center" },
  secondaryButtonText: { fontSize: 13, fontWeight: "700" as const },
});

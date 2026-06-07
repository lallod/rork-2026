import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Search } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import AppBottomNav from "@/components/AppBottomNav";
import PostCard from "@/components/PostCard";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { mockPosts, type Post } from "@/mocks/posts";
import { fetchLiveFeedPost, type LiveFeedPost } from "@/lib/api/social";
import { getApiBaseUrl } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { firstParam } from "@/lib/routing/params";
import { useAppData } from "@/contexts/AppDataContext";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalFeedPost as fetchLocalDraftFeedPost, fetchLocalFeedPosts } from "@/lib/feed/localFeed";
import { fetchAllLocalHiddenPostIds, hideLocalFeedPost, unhideLocalFeedPost } from "@/lib/feed/localHiddenPosts";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";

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
    userAvatar: author?.avatar ?? "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&h=200&fit=crop&crop=face",
    userVerified: Boolean(author?.verified),
    userPremium: Boolean(author?.premium),
    content: stripHashtags(post.caption),
    media: post.mediaUrl,
    hashtags: extractHashtags(post.caption),
    likes: post.likes,
    comments: post.comments,
    shares: 0,
    reactions: post.likes > 0 ? [{ type: "love", count: post.likes }] : [],
    timeAgo: formatLivePostTime(post.createdAt),
    saved: Boolean(post.saved),
    liked: Boolean(post.liked),
  };
}

function isNotFoundError(error: unknown) {
  return error instanceof Error && /not found|removed/i.test(error.message);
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
  const params = useLocalSearchParams<{ postId?: string | string[]; id?: string | string[]; source?: string | string[] }>();
  const postId = firstParam(params.postId) ?? firstParam(params.id);
  const source = firstParam(params.source);
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const [postHidden, setPostHidden] = useState(false);
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const hasApiBaseUrl = Boolean(getApiBaseUrl());
  const postLookupIds = useMemo(() => getPostLookupIds(postId), [postId]);
  const shouldPreferMockPost = source === "profile-liked" || source === "search-fallback" || Boolean(postId?.match(/-page-\d+$/));
  const canUseLocalPostFallback = !isLiveMode || shouldPreferMockPost;
  const mockPost = canUseLocalPostFallback ? mockPosts.find((item) => postLookupIds.includes(item.id)) : undefined;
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
  const shouldFetchLivePostDetail = Boolean(postId && hasApiBaseUrl && !isLocalPostId(postId) && !shouldPreferMockPost && !draftPost && !mockPost);
  const livePostQuery = useQuery({
    queryKey: queryKeys.feed.detail(postId ?? ""),
    queryFn: () => fetchLiveFeedPost(postId ?? "", liveCurrentUserId),
    enabled: (isLiveMode || shouldFetchLivePostDetail) && !isCurrentUserLoading && Boolean(liveCurrentUserId) && Boolean(postId) && !shouldPreferMockPost,
    retry: false,
  });

  const post = useMemo(() => {
    if (!postId) return undefined;
    if (isLiveMode && !shouldPreferMockPost) {
      return livePostQuery.data ? liveFeedPostToPost(livePostQuery.data) : undefined;
    }
    if (draftPost) return draftPost;
    if ((isLiveMode || shouldFetchLivePostDetail) && livePostQuery.data) return liveFeedPostToPost(livePostQuery.data);
    if (shouldPreferMockPost && mockPost) return mockPost;
    if ((isLiveMode || shouldFetchLivePostDetail) && (isCurrentUserLoading || livePostQuery.isLoading) && !mockPost) return undefined;

    return mockPost;
  }, [draftPost, isCurrentUserLoading, isLiveMode, livePostQuery.data, livePostQuery.isLoading, mockPost, postId, shouldFetchLivePostDetail, shouldPreferMockPost]);
  const canShowPost = useMemo(() => {
    if (!post) return false;
    if (isSameLiveUserId(post.userId, currentUser.id)) return true;

    const authorProfile = profiles.find((profile) => isSameLiveUserId(profile.id, post.userId));
    return !authorProfile || isPublicProfile(authorProfile);
  }, [currentUser.id, post, profiles]);
  const visiblePost = canShowPost ? post : undefined;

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

    const hiddenKey = queryKeys.feed.localHidden(liveCurrentUserId);
    const allHiddenKey = queryKeys.feed.localHidden("all");
    const targetStableId = stableFeedPostId(targetPostId);

    setPostHidden(true);
    queryClient.setQueryData<string[]>(hiddenKey, (previous = []) => (
      previous.some((id) => stableFeedPostId(id) === targetStableId) ? previous : [targetPostId, ...previous]
    ));
    queryClient.setQueryData<string[]>(allHiddenKey, (previous = []) => (
      previous.some((id) => stableFeedPostId(id) === targetStableId) ? previous : [targetPostId, ...previous]
    ));

    void hideLocalFeedPost(liveCurrentUserId, targetPostId)
      .then(async (nextHiddenPostIds) => {
        queryClient.setQueryData(hiddenKey, nextHiddenPostIds);
        queryClient.setQueryData(allHiddenKey, await fetchAllLocalHiddenPostIds());
      })
      .catch(() => {
        void queryClient.invalidateQueries({ queryKey: hiddenKey });
        void queryClient.invalidateQueries({ queryKey: allHiddenKey });
      });
  }, [liveCurrentUserId, queryClient]);

  const handleUndoHidePost = useCallback((targetPostId?: string) => {
    if (!targetPostId || !liveCurrentUserId) {
      setPostHidden(false);
      return;
    }

    const hiddenKey = queryKeys.feed.localHidden(liveCurrentUserId);
    const allHiddenKey = queryKeys.feed.localHidden("all");
    const targetStableId = stableFeedPostId(targetPostId);

    setPostHidden(false);
    queryClient.setQueryData<string[]>(hiddenKey, (previous = []) => previous.filter((id) => stableFeedPostId(id) !== targetStableId));
    queryClient.setQueryData<string[]>(allHiddenKey, (previous = []) => previous.filter((id) => stableFeedPostId(id) !== targetStableId));

    void unhideLocalFeedPost(liveCurrentUserId, targetPostId)
      .then(async (nextHiddenPostIds) => {
        queryClient.setQueryData(hiddenKey, nextHiddenPostIds);
        queryClient.setQueryData(allHiddenKey, await fetchAllLocalHiddenPostIds());
      })
      .catch(() => {
        void queryClient.invalidateQueries({ queryKey: hiddenKey });
        void queryClient.invalidateQueries({ queryKey: allHiddenKey });
      });
  }, [liveCurrentUserId, queryClient]);

  if (isLiveMode && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <TouchableOpacity testID="post-detail-back" accessibilityRole="button" accessibilityLabel="Go back" style={[styles.headerButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/")}>
            <ArrowLeft size={18} color={colors.primary} />
          </TouchableOpacity>
          <View style={styles.headerTextBlock}>
            <Text style={[styles.title, { color: colors.foreground }]}>Post</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Open content, comments, reactions and sharing from one place.</Text>
          </View>
        </View>

        {visiblePost && !postHidden ? (
          <PostCard post={visiblePost} onHidden={() => handleHidePost(visiblePost.id)} />
        ) : postHidden ? (
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Search size={28} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Post hidden</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>This post is hidden from this view. You can undo it or go back to the feed.</Text>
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
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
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
  title: { fontSize: 22, fontWeight: "900" as const },
  subtitle: { fontSize: 13, lineHeight: 18, marginTop: 3 },
  emptyState: { alignItems: "center", borderWidth: StyleSheet.hairlineWidth, borderRadius: 22, marginHorizontal: 16, marginTop: 22, padding: 24, gap: 8 },
  emptyTitle: { fontSize: 17, fontWeight: "900" as const },
  emptyText: { fontSize: 13, lineHeight: 18, textAlign: "center" as const },
  primaryButton: { minHeight: 44, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 10, marginTop: 6, justifyContent: "center" },
  primaryButtonText: { fontSize: 13, fontWeight: "900" as const },
  emptyActionsRow: { flexDirection: "row", gap: 8, marginTop: 6 },
  secondaryButton: { minHeight: 44, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 10, justifyContent: "center" },
  secondaryButtonText: { fontSize: 13, fontWeight: "900" as const },
});

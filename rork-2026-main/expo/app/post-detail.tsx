import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Search } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import AppBottomNav from "@/components/AppBottomNav";
import PostCard from "@/components/PostCard";
import { mockPosts, type Post } from "@/mocks/posts";
import { fetchLiveFeedPost, type LiveFeedPost } from "@/lib/api/social";
import { queryKeys } from "@/lib/api/queryKeys";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { firstParam } from "@/lib/routing/params";
import { useAppData } from "@/contexts/AppDataContext";
import { toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalFeedPosts } from "@/lib/feed/localFeed";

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

export default function PostDetailScreen() {
  const params = useLocalSearchParams<{ postId?: string | string[]; source?: string | string[] }>();
  const postId = firstParam(params.postId);
  const source = firstParam(params.source);
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser } = useAppData();
  const [postHidden, setPostHidden] = useState(false);
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const stableMockId = postId?.replace(/-page-\d+$/, "");
  const mockPost = stableMockId ? mockPosts.find((item) => item.id === stableMockId) : undefined;
  const shouldPreferMockPost = source === "profile-liked" || source === "search-fallback" || Boolean(postId?.match(/-page-\d+$/));
  const localDraftPostsQuery = useQuery<Post[]>({
    queryKey: queryKeys.feed.localDrafts,
    queryFn: fetchLocalFeedPosts,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const livePostQuery = useQuery({
    queryKey: queryKeys.feed.detail(postId ?? ""),
    queryFn: () => fetchLiveFeedPost(postId ?? "", liveCurrentUserId),
    enabled: isLiveMode && Boolean(postId) && !shouldPreferMockPost,
    retry: false,
  });

  const post = useMemo(() => {
    if (!postId) return undefined;
    const draftPost = (localDraftPostsQuery.data ?? []).find((item) => item.id === postId);
    if (draftPost) return draftPost;
    if (shouldPreferMockPost && mockPost) return mockPost;
    if (isLiveMode && livePostQuery.data) return liveFeedPostToPost(livePostQuery.data);

    return mockPost;
  }, [isLiveMode, livePostQuery.data, localDraftPostsQuery.data, mockPost, postId, shouldPreferMockPost]);

  const isLoading = isLiveMode && livePostQuery.isLoading;
  const hasError = isLiveMode && livePostQuery.isError;
  const postNotFound = isNotFoundError(livePostQuery.error);

  useEffect(() => {
    setPostHidden(false);
  }, [postId]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: "Post", headerShown: true, headerShadowVisible: false, headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground }} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <TouchableOpacity accessibilityLabel="Go back" style={[styles.headerButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/")}>
            <ArrowLeft size={18} color={colors.primary} />
          </TouchableOpacity>
          <View style={styles.headerTextBlock}>
            <Text style={[styles.title, { color: colors.foreground }]}>Post</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Open content, comments, reactions and sharing from one place.</Text>
          </View>
        </View>

        {post && !postHidden ? (
          <PostCard post={post} onHidden={() => setPostHidden(true)} />
        ) : postHidden ? (
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Search size={28} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Post hidden</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>This post is hidden from this view. You can undo it or go back to the feed.</Text>
            <View style={styles.emptyActionsRow}>
              <TouchableOpacity style={[styles.secondaryButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => setPostHidden(false)}>
                <Text style={[styles.secondaryButtonText, { color: colors.primary }]}>Undo</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.primaryButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => router.replace("/")}>
                <Text style={[styles.primaryButtonText, { color: colors.primaryButtonText }]}>Back to feed</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Search size={28} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{isLoading ? "Loading post..." : postNotFound ? "Post not found" : hasError ? "Could not load post" : "Post not found"}</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              {postNotFound ? "The post may have been deleted or is not available in this data mode." : hasError ? "Check the API connection, then try again." : "The post may have been deleted or is not available in this data mode."}
            </Text>
            <TouchableOpacity style={[styles.primaryButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => router.push("/search")}>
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
  headerButton: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  headerTextBlock: { flex: 1 },
  title: { fontSize: 22, fontWeight: "900" as const },
  subtitle: { fontSize: 13, lineHeight: 18, marginTop: 3 },
  emptyState: { alignItems: "center", borderWidth: StyleSheet.hairlineWidth, borderRadius: 22, marginHorizontal: 16, marginTop: 22, padding: 24, gap: 8 },
  emptyTitle: { fontSize: 17, fontWeight: "900" as const },
  emptyText: { fontSize: 13, lineHeight: 18, textAlign: "center" as const },
  primaryButton: { borderRadius: 18, paddingHorizontal: 18, paddingVertical: 10, marginTop: 6 },
  primaryButtonText: { fontSize: 13, fontWeight: "900" as const },
  emptyActionsRow: { flexDirection: "row", gap: 8, marginTop: 6 },
  secondaryButton: { borderRadius: 18, paddingHorizontal: 18, paddingVertical: 10 },
  secondaryButtonText: { fontSize: 13, fontWeight: "900" as const },
});

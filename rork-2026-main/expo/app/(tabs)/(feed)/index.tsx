import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
  Platform,
} from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Search, PenSquare, Compass, WifiOff, HelpCircle } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { useTheme } from "@/contexts/ThemeContext";
import { mockStories, type Story } from "@/mocks/stories";
import { mockPosts } from "@/mocks/posts";
import StoryCircle from "@/components/StoryCircle";
import PostCard from "@/components/PostCard";
import { Image } from "expo-image";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { ThemeColors } from "@/constants/colors";
import AppBrandBadge from "@/components/AppBrandBadge";
import { fetchLiveFeedPosts, LiveFeedPost } from "@/lib/api/social";
import { queryKeys } from "@/lib/api/queryKeys";
import { platformShadow } from "@/lib/ui/shadows";
import { toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalFeedPosts, fetchLocalStories } from "@/lib/feed/localFeed";

type FeedPost = typeof mockPosts[number];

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

function liveFeedPostToPost(post: LiveFeedPost): FeedPost {
  const author = post.author;
  const hashtags = extractHashtags(post.caption);
  return {
    id: post.id,
    userId: author?.id ?? post.authorId,
    userName: author?.name ?? "Community member",
    userAvatar: author?.avatar ?? "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&h=200&fit=crop&crop=face",
    userVerified: Boolean(author?.verified),
    userPremium: Boolean(author?.premium),
    content: stripHashtags(post.caption),
    media: post.mediaUrl,
    hashtags,
    likes: post.likes,
    comments: post.comments,
    shares: 0,
    reactions: post.likes > 0 ? [{ type: "love", count: post.likes }] : [],
    timeAgo: formatLivePostTime(post.createdAt),
    saved: Boolean(post.saved),
    liked: Boolean(post.liked),
  };
}

function buildFeedPage(page: number): FeedPost[] {
  if (page === 0) return mockPosts;
  return mockPosts.map((post, index) => ({
    ...post,
    id: `${post.id}-page-${page}`,
    timeAgo: `${page + index + 1}d ago`,
    liked: false,
    saved: false,
  }));
}

function StoriesRow({ localStories }: { localStories: Story[] }) {
  const stories = localStories.length > 0 ? [localStories[0], ...mockStories.filter((story) => !story.isOwn)] : mockStories;
  return (
    <View style={s.storiesContainer}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.storiesScroll}>
        {stories.map((story) => (
          <StoryCircle
            key={story.id}
            story={story}
            onPress={() => {
              if (story.isOwn && story.id === "s0") {
                router.push({ pathname: "/create-post", params: { mode: "story" } });
              } else {
                router.push({ pathname: "/story-viewer", params: { storyId: story.id } });
              }
            }}
          />
        ))}
      </ScrollView>
    </View>
  );
}

function ComposerShortcut({ colors }: { colors: ThemeColors }) {
  const { currentUser } = useAppData();
  return (
    <TouchableOpacity
      style={[s.composer, { backgroundColor: colors.card }, platformShadow({ color: colors.shadowColor, offsetY: 2, radius: 10, opacity: 0.06, elevation: 2 })]}
      activeOpacity={0.7}
      onPress={() => router.push("/create-post")}
    >
      <Image source={{ uri: currentUser.avatar }} style={[s.composerAvatar, { backgroundColor: colors.secondary }]} contentFit="cover" />
      <Text style={[s.composerPlaceholder, { color: colors.mutedForeground }]}>
        What{"'s"} on your mind?
      </Text>
      <View style={[s.composerButton, { backgroundColor: colors.primary }]}>
        <PenSquare size={16} color={colors.primaryButtonText} />
      </View>
      <TouchableOpacity
        testID="feed-questions-button"
        accessibilityLabel="Open questions"
        style={[s.composerSecondaryButton, { backgroundColor: colors.secondary }]}
        activeOpacity={0.75}
        onPress={(event) => {
          event.stopPropagation();
          router.push("/questions");
        }}
      >
        <HelpCircle size={16} color={colors.primary} />
      </TouchableOpacity>
    </TouchableOpacity>
  );
}

function GlassHeader({ paddingTop, colors }: { paddingTop: number; colors: ThemeColors }) {
  const content = (
    <>
      <View style={s.headerLeft}>
        <AppBrandBadge />
      </View>
      <View style={s.headerCenter}>
        <View style={[s.feedTabsWrap, { backgroundColor: colors.secondary }]}>
          <TouchableOpacity style={[s.feedTabActive, { backgroundColor: colors.primary }]} activeOpacity={0.7} onPress={() => router.replace("/")}>
            <Text style={[s.feedTabTextActive, { color: colors.primaryButtonText }]}>Feed</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={s.feedTab}
            activeOpacity={0.7}
            accessibilityLabel="Open services"
            onPress={() => router.push("/discover")}
          >
            <Compass size={13} color={colors.mutedForeground} />
            <Text style={[s.feedTabText, { color: colors.mutedForeground }]}>Services</Text>
          </TouchableOpacity>
        </View>
      </View>
      <TouchableOpacity
        style={[s.searchButton, { backgroundColor: colors.secondary }]}
        activeOpacity={0.7}
        accessibilityLabel="Open search"
        testID="feed-search-button"
        hitSlop={{ top: 10, right: 10, bottom: 10, left: 10 }}
        onPress={() => router.push("/search")}
      >
        <View style={s.searchIconPassthrough}>
          <Search size={18} color={colors.primary} />
        </View>
      </TouchableOpacity>
    </>
  );

  if (Platform.OS === "web") {
    return (
      <View style={[s.customHeader, { paddingTop: paddingTop + 4, backgroundColor: colors.glass }]}>
        {content}
      </View>
    );
  }

  return (
    <BlurView tint={colors.blurTint} intensity={60} style={[s.customHeader, { paddingTop: paddingTop + 4 }]}>
      {content}
    </BlurView>
  );
}

export default function FeedScreen() {
  const [refreshing, setRefreshing] = useState(false);
  const [feedPosts, setFeedPosts] = useState<FeedPost[]>(() => buildFeedPage(0));
  const pageRef = useRef(0);
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser } = useAppData();
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const usingLiveFeed = dataSourceMode === "live";
  const liveFeedQuery = useQuery({
    queryKey: queryKeys.feed.live,
    queryFn: () => fetchLiveFeedPosts(liveCurrentUserId),
    enabled: usingLiveFeed,
    staleTime: 30_000,
    retry: 1,
  });
  const localDraftPostsQuery = useQuery<FeedPost[]>({
    queryKey: queryKeys.feed.localDrafts,
    queryFn: fetchLocalFeedPosts,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const localDraftStoriesQuery = useQuery<Story[]>({
    queryKey: queryKeys.stories.localDrafts,
    queryFn: fetchLocalStories,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const liveFeedPosts = useMemo(() => liveFeedQuery.data?.map(liveFeedPostToPost) ?? [], [liveFeedQuery.data]);
  const localDraftPosts = localDraftPostsQuery.data ?? [];
  const visibleFeedPosts = usingLiveFeed ? [...localDraftPosts, ...liveFeedPosts] : [...localDraftPosts, ...feedPosts];

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    if (usingLiveFeed) {
      void liveFeedQuery.refetch().finally(() => setRefreshing(false));
      return;
    }
    setTimeout(() => {
      pageRef.current = 0;
      setFeedPosts(buildFeedPage(0));
      setRefreshing(false);
    }, 700);
  }, [liveFeedQuery, usingLiveFeed]);

  const loadMorePosts = useCallback(() => {
    if (usingLiveFeed) {
      return;
    }
    pageRef.current += 1;
    setFeedPosts((items) => [...items, ...buildFeedPage(pageRef.current)]);
  }, [usingLiveFeed]);

  const renderItem = useCallback(({ item, index }: { item: FeedPost; index: number }) => {
    return <PostCard post={item} index={index} />;
  }, []);

  const keyExtractor = useCallback((item: FeedPost) => item.id, []);

  const ListHeader = useCallback(() => (
    <View>
      <StoriesRow localStories={localDraftStoriesQuery.data ?? []} />
      <ComposerShortcut colors={colors} />
    </View>
  ), [colors, localDraftStoriesQuery.data]);

  return (
    <View style={[s.screen, { backgroundColor: colors.background }]}>
      <GlassHeader paddingTop={insets.top} colors={colors} />
      <FlatList
        data={visibleFeedPosts}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={ListHeader}
        ListEmptyComponent={
          <View style={s.emptyState}>
            <WifiOff size={30} color={colors.mutedForeground} />
            <Text style={[s.emptyTitle, { color: colors.foreground }]}>
              {liveFeedQuery.isLoading ? "Loading feed..." : liveFeedQuery.isError ? "Could not load feed" : "No posts yet"}
            </Text>
            <Text style={[s.emptyText, { color: colors.mutedForeground }]}>
              {liveFeedQuery.isError ? "Check that the API is running, then pull to refresh." : "Create the first post or pull to refresh."}
            </Text>
          </View>
        }
        showsVerticalScrollIndicator={false}
        contentContainerStyle={s.feedList}
        onEndReached={loadMorePosts}
        onEndReachedThreshold={0.7}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={colors.card}
          />
        }
      />
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1 },
  customHeader: {
    position: "relative",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 8,
    zIndex: 10,
  },
  headerLeft: { flexDirection: "row", alignItems: "center" },
  headerCenter: { flex: 1, alignItems: "center", marginHorizontal: 12 },
  feedTabsWrap: {
    flexDirection: "row",
    borderRadius: 24,
    padding: 3,
  },
  feedTab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 21,
  },
  feedTabActive: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 21,
  },
  feedTabText: { fontSize: 12, fontWeight: "600" as const },
  feedTabTextActive: { fontSize: 12, fontWeight: "700" as const },
  searchButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: "center",
    alignItems: "center",
  },
  searchIconPassthrough: { pointerEvents: "none" as const },
  storiesContainer: { paddingTop: 6, paddingBottom: 8 },
  storiesScroll: { paddingHorizontal: 16 },
  composer: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 16,
    marginBottom: 10,
    borderRadius: 24,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  composerAvatar: { width: 34, height: 34, borderRadius: 17 },
  composerPlaceholder: { flex: 1, fontSize: 14, marginLeft: 10 },
  composerButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: "center",
    alignItems: "center",
  },
  composerSecondaryButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: "center",
    alignItems: "center",
    marginLeft: 7,
  },
  feedList: { paddingBottom: 100 },
  emptyState: { alignItems: "center", paddingHorizontal: 32, paddingTop: 42, gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: "900" as const },
  emptyText: { fontSize: 13, lineHeight: 18, textAlign: "center" as const },
});

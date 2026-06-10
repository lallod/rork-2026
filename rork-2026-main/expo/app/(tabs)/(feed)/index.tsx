import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, PenSquare, Compass, WifiOff, HelpCircle, Hash, Calendar } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { useTheme } from "@/contexts/ThemeContext";
import { mockStories, type Story } from "@/mocks/stories";
import { mockPosts } from "@/mocks/posts";
import StoryCircle from "@/components/StoryCircle";
import PostCard from "@/components/PostCard";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { Image } from "expo-image";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { ThemeColors } from "@/constants/colors";
import AppBrandBadge from "@/components/AppBrandBadge";
import ArtGlowCanvas from "@/components/ArtGlowCanvas";
import GlowingOrb from "@/components/GlowingOrb";
import { fetchLiveFeedPosts, LiveFeedPost } from "@/lib/api/social";
import { queryKeys } from "@/lib/api/queryKeys";
import { LONG_LIST_PERFORMANCE_PROPS } from "@/lib/ui/listPerformance";
import { platformShadow } from "@/lib/ui/shadows";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalFeedPosts, fetchLocalStories } from "@/lib/feed/localFeed";
import { clearLocalHiddenPostsForUser, fetchAllLocalHiddenPostIds, fetchLocalHiddenPostIds, hideLocalFeedPost } from "@/lib/feed/localHiddenPosts";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";

type FeedPost = typeof mockPosts[number];
const FEED_PAGE_SIZE = 12;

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
    source: "live",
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
  if (page === 0) return mockPosts.map((post) => ({ ...post, source: "mock" }));
  return mockPosts.map((post, index) => ({
    ...post,
    source: "mock",
    id: `${post.id}-page-${page}`,
    timeAgo: `${page + index + 1}d ago`,
    liked: false,
    saved: false,
  }));
}

function getFeedDisplayDedupeKey(post: FeedPost) {
  return [
    post.userId,
    post.content.trim().replace(/\s+/g, " ").toLowerCase(),
    post.media?.trim().toLowerCase() ?? "",
  ].join("|");
}

function dedupeFeedPostsForDisplay(posts: FeedPost[]) {
  const seen = new Set<string>();
  return posts.filter((post) => {
    const key = getFeedDisplayDedupeKey(post);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function stableFeedPostId(postId: string) {
  return postId.replace(/-page-\d+$/, "");
}

function StoriesRow({ localStories, showDemoStories }: { localStories: Story[]; showDemoStories: boolean }) {
  const { currentUser, profiles } = useAppData();
  const canShowStory = useCallback((story: Story) => {
    if (story.isOwn || isSameLiveUserId(story.userId, currentUser.id)) {
      return true;
    }

    const profile = profiles.find((item) => isSameLiveUserId(item.id, story.userId));
    return !profile || isPublicProfile(profile);
  }, [currentUser.id, profiles]);
  const ownStory = mockStories.find((story) => story.isOwn);
  const localStorySource = localStories.length > 0 ? localStories : [];
  const storySource = showDemoStories
    ? (localStorySource.length > 0 ? [...localStorySource, ...mockStories.filter((story) => !story.isOwn)] : mockStories)
    : ownStory ? [ownStory, ...localStorySource.filter((story) => story.id !== ownStory.id)] : localStorySource;
  const stories = storySource
    .filter(canShowStory);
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
    <View
      style={[s.composer, { backgroundColor: colors.card }, platformShadow({ color: colors.shadowColor, offsetY: 2, radius: 10, opacity: 0.06, elevation: 2 })]}
    >
      <TouchableOpacity
        testID="feed-create-post-composer"
        accessibilityRole="button"
        accessibilityLabel="Create post"
        style={s.composerMain}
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
      </TouchableOpacity>
      <TouchableOpacity
        testID="feed-questions-button"
        accessibilityRole="button"
        accessibilityLabel="Open questions from composer"
        style={[s.composerSecondaryButton, { backgroundColor: colors.secondary }]}
        activeOpacity={0.75}
        onPress={(event) => {
          event.stopPropagation();
          router.push("/questions");
        }}
      >
        <HelpCircle size={16} color={colors.primary} />
      </TouchableOpacity>
    </View>
  );
}

function FeedQuickActions({ colors }: { colors: ThemeColors }) {
  return (
    <View style={s.quickActionRow}>
      <TouchableOpacity
        testID="feed-trending-button"
        accessibilityRole="button"
        accessibilityLabel="Open trending hashtags"
        style={[s.quickAction, { backgroundColor: colors.card }, platformShadow({ color: colors.shadowColor, offsetY: 2, radius: 8, opacity: 0.05, elevation: 2 })]}
        activeOpacity={0.75}
        onPress={() => router.push({ pathname: "/search", params: { filter: "hashtags" } } as never)}
      >
        <View style={[s.quickActionIcon, { backgroundColor: colors.primary + "14" }]}>
          <Hash size={14} color={colors.primary} />
        </View>
        <Text style={[s.quickActionText, { color: colors.foreground }]} numberOfLines={1}>Trending</Text>
      </TouchableOpacity>
      <TouchableOpacity
        testID="feed-events-button"
        accessibilityRole="button"
        accessibilityLabel="Open events"
        style={[s.quickAction, { backgroundColor: colors.card }, platformShadow({ color: colors.shadowColor, offsetY: 2, radius: 8, opacity: 0.05, elevation: 2 })]}
        activeOpacity={0.75}
        onPress={() => router.push("/events")}
      >
        <View style={[s.quickActionIcon, { backgroundColor: colors.warning + "18" }]}>
          <Calendar size={14} color={colors.warning} />
        </View>
        <Text style={[s.quickActionText, { color: colors.foreground }]} numberOfLines={1}>Events</Text>
      </TouchableOpacity>
      <TouchableOpacity
        testID="feed-questions-quick-button"
        accessibilityRole="button"
        accessibilityLabel="Open questions hub"
        style={[s.quickAction, { backgroundColor: colors.card }, platformShadow({ color: colors.shadowColor, offsetY: 2, radius: 8, opacity: 0.05, elevation: 2 })]}
        activeOpacity={0.75}
        onPress={() => router.push("/questions")}
      >
        <View style={[s.quickActionIcon, { backgroundColor: colors.accent + "14" }]}>
          <HelpCircle size={14} color={colors.accent} />
        </View>
        <Text style={[s.quickActionText, { color: colors.foreground }]} numberOfLines={1}>Q&A</Text>
      </TouchableOpacity>
    </View>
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
          <TouchableOpacity testID="feed-feed-tab" accessibilityRole="button" accessibilityLabel="Open feed" style={[s.feedTabActive, { backgroundColor: colors.primary }]} activeOpacity={0.7} onPress={() => router.replace("/")}>
            <Text style={[s.feedTabTextActive, { color: colors.primaryButtonText }]}>Feed</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="feed-services-tab"
            style={s.feedTab}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Open services"
            onPress={() => router.push("/services")}
          >
            <Compass size={13} color={colors.mutedForeground} />
            <Text style={[s.feedTabText, { color: colors.mutedForeground }]}>Services</Text>
          </TouchableOpacity>
        </View>
      </View>
      <TouchableOpacity
        style={[s.searchButton, { backgroundColor: colors.secondary }]}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel="Open search"
        testID="feed-search-button"
        hitSlop={{ top: 10, right: 10, bottom: 10, left: 10 }}
        onPress={() => router.push("/search")}
      >
        <View>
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
  const [liveFeedItems, setLiveFeedItems] = useState<FeedPost[]>([]);
  const [isRestoringHiddenPosts, setIsRestoringHiddenPosts] = useState(false);
  const pageRef = useRef(0);
  const liveFeedOffsetRef = useRef(0);
  const liveFeedHasMoreRef = useRef(true);
  const loadingMoreRef = useRef(false);
  const loadingMoreTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const usingLiveFeed = dataSourceMode === "live";
  const liveCurrentUserId = usingLiveFeed && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const liveFeedQuery = useQuery({
    queryKey: queryKeys.feed.live,
    queryFn: () => fetchLiveFeedPosts({ limit: FEED_PAGE_SIZE, offset: 0 }),
    enabled: usingLiveFeed && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
    retry: 1,
  });
  const localDraftPostsQuery = useQuery<FeedPost[]>({
    queryKey: queryKeys.feed.localDrafts,
    queryFn: fetchLocalFeedPosts,
    enabled: !usingLiveFeed,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const localDraftStoriesQuery = useQuery<Story[]>({
    queryKey: queryKeys.stories.localDrafts,
    queryFn: fetchLocalStories,
    initialData: [],
    refetchOnMount: "always",
    staleTime: 0,
  });
  const hiddenPostIdsQuery = useQuery<string[]>({
    queryKey: queryKeys.feed.localHidden(liveCurrentUserId),
    queryFn: () => fetchLocalHiddenPostIds(liveCurrentUserId),
    enabled: Boolean(liveCurrentUserId),
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const liveFeedPosts = useMemo(() => liveFeedQuery.data?.map(liveFeedPostToPost) ?? [], [liveFeedQuery.data]);
  const localDraftPosts = useMemo(() => localDraftPostsQuery.data ?? [], [localDraftPostsQuery.data]);
  const hiddenPostIds = useMemo(() => new Set((hiddenPostIdsQuery.data ?? []).map(stableFeedPostId)), [hiddenPostIdsQuery.data]);
  const visibleFeedPosts = useMemo(
    () => dedupeFeedPostsForDisplay(usingLiveFeed ? liveFeedItems : [...localDraftPosts, ...feedPosts])
      .filter((post) => !hiddenPostIds.has(stableFeedPostId(post.id))),
    [feedPosts, hiddenPostIds, liveFeedItems, localDraftPosts, usingLiveFeed]
  );
  const totalFeedPostsBeforeHidden = usingLiveFeed ? liveFeedItems.length : localDraftPosts.length + feedPosts.length;
  const isEmptyBecausePostsAreHidden = totalFeedPostsBeforeHidden > 0 && visibleFeedPosts.length === 0 && hiddenPostIds.size > 0;

  useEffect(() => {
    if (!usingLiveFeed) {
      return;
    }

    setLiveFeedItems(liveFeedPosts);
    liveFeedOffsetRef.current = liveFeedPosts.length;
    liveFeedHasMoreRef.current = liveFeedPosts.length >= FEED_PAGE_SIZE;
  }, [liveFeedPosts, usingLiveFeed]);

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
    if (loadingMoreRef.current) {
      return;
    }

    if (usingLiveFeed) {
      if (!liveFeedHasMoreRef.current || !liveCurrentUserId) {
        return;
      }

      loadingMoreRef.current = true;
      void fetchLiveFeedPosts({
        limit: FEED_PAGE_SIZE,
        offset: liveFeedOffsetRef.current,
      }).then((posts) => {
        const nextPosts = posts.map(liveFeedPostToPost);
        liveFeedHasMoreRef.current = nextPosts.length >= FEED_PAGE_SIZE;
        liveFeedOffsetRef.current += nextPosts.length;
        setLiveFeedItems((items) => {
          const seenIds = new Set(items.map((item) => item.id));
          const uniqueNextPosts = nextPosts.filter((item) => !seenIds.has(item.id));
          return uniqueNextPosts.length > 0 ? [...items, ...uniqueNextPosts] : items;
        });
      }).finally(() => {
        loadingMoreRef.current = false;
      });
      return;
    }

    loadingMoreRef.current = true;
    pageRef.current += 1;
    setFeedPosts((items) => [...items, ...buildFeedPage(pageRef.current)]);
    loadingMoreTimeoutRef.current = setTimeout(() => {
      loadingMoreRef.current = false;
      loadingMoreTimeoutRef.current = null;
    }, 450);
  }, [liveCurrentUserId, usingLiveFeed]);

  useEffect(() => () => {
    if (loadingMoreTimeoutRef.current) {
      clearTimeout(loadingMoreTimeoutRef.current);
    }
  }, []);

  const handleHidePost = useCallback((postId: string) => {
    if (!liveCurrentUserId) {
      return;
    }

    const hiddenKey = queryKeys.feed.localHidden(liveCurrentUserId);
    const allHiddenKey = queryKeys.feed.localHidden("all");
    queryClient.setQueryData<string[]>(hiddenKey, (previous = []) => (
      previous.includes(postId) ? previous : [postId, ...previous]
    ));
    queryClient.setQueryData<string[]>(allHiddenKey, (previous = []) => (
      previous.some((id) => id.replace(/-page-\d+$/, "") === postId.replace(/-page-\d+$/, ""))
        ? previous
        : [postId, ...previous]
    ));
    void hideLocalFeedPost(liveCurrentUserId, postId)
      .then(async (nextHiddenPostIds) => {
        queryClient.setQueryData(hiddenKey, nextHiddenPostIds);
        queryClient.setQueryData(allHiddenKey, await fetchAllLocalHiddenPostIds());
      })
      .catch(() => {
        void queryClient.invalidateQueries({ queryKey: hiddenKey });
        void queryClient.invalidateQueries({ queryKey: allHiddenKey });
      });
  }, [liveCurrentUserId, queryClient]);

  const handleShowHiddenPosts = useCallback(() => {
    if (!liveCurrentUserId || isRestoringHiddenPosts) {
      return;
    }

    setIsRestoringHiddenPosts(true);
    const hiddenKey = queryKeys.feed.localHidden(liveCurrentUserId);
    const allHiddenKey = queryKeys.feed.localHidden("all");
    queryClient.setQueryData<string[]>(hiddenKey, []);
    void clearLocalHiddenPostsForUser(liveCurrentUserId)
      .then((remainingHiddenPostIds) => {
        queryClient.setQueryData(allHiddenKey, remainingHiddenPostIds);
      })
      .catch(() => {
        void queryClient.invalidateQueries({ queryKey: hiddenKey });
        void queryClient.invalidateQueries({ queryKey: allHiddenKey });
      })
      .finally(() => {
        setIsRestoringHiddenPosts(false);
      });
  }, [isRestoringHiddenPosts, liveCurrentUserId, queryClient]);

  const renderItem = useCallback(({ item, index }: { item: FeedPost; index: number }) => {
    return <PostCard post={item} index={index} onHidden={() => handleHidePost(item.id)} />;
  }, [handleHidePost]);

  const keyExtractor = useCallback((item: FeedPost) => item.id, []);

  const ListHeader = useCallback(() => (
    <View>
      <StoriesRow localStories={localDraftStoriesQuery.data ?? []} showDemoStories={!usingLiveFeed} />
      <ComposerShortcut colors={colors} />
      <FeedQuickActions colors={colors} />
    </View>
  ), [colors, localDraftStoriesQuery.data, usingLiveFeed]);

  if (usingLiveFeed && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  return (
    <View style={[s.screen, { backgroundColor: colors.background }]}>
      <ArtGlowCanvas variant="flowing" intensity="subtle" opacity={0.7} />
      <GlowingOrb size={160} position={{ top: 60, right: -30 }} intensity={0.2} color={colors.accent} pulseSpeed={6000} />
      <GlowingOrb size={100} position={{ top: 240, left: -20 }} intensity={0.15} color={colors.primary} pulseSpeed={8000} />
      <GlowingOrb size={130} position={{ top: 500, right: -40 }} intensity={0.18} color={colors.gold} pulseSpeed={7500} />
      <GlassHeader paddingTop={insets.top} colors={colors} />
      <FlatList
        {...LONG_LIST_PERFORMANCE_PROPS}
        style={s.feedScroller}
        data={visibleFeedPosts}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={ListHeader}
        ListEmptyComponent={
          liveFeedQuery.isLoading ? (
            <View style={s.loadingPosts} accessibilityLabel="Loading feed posts">
              {[0, 1].map((item) => (
                <View key={item} style={[s.loadingPostCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                  <View style={s.loadingPostHeader}>
                    <View style={[s.loadingAvatar, { backgroundColor: colors.secondary }]} />
                    <View style={s.loadingTextBlock}>
                      <View style={[s.loadingLineStrong, { backgroundColor: colors.secondary }]} />
                      <View style={[s.loadingLineSoft, { backgroundColor: colors.secondary }]} />
                    </View>
                  </View>
                  <View style={[s.loadingLineFull, { backgroundColor: colors.secondary }]} />
                  <View style={[s.loadingLineMid, { backgroundColor: colors.secondary }]} />
                  <View style={[s.loadingMedia, { backgroundColor: colors.secondary }]} />
                </View>
              ))}
            </View>
          ) : (
            <View style={s.emptyState}>
              <WifiOff size={30} color={colors.mutedForeground} />
              <Text style={[s.emptyTitle, { color: colors.foreground }]}>
                {liveFeedQuery.isError ? "Could not load feed" : isEmptyBecausePostsAreHidden ? "All posts are hidden" : "No posts yet"}
              </Text>
              <Text style={[s.emptyText, { color: colors.mutedForeground }]}>
                {liveFeedQuery.isError
                  ? "Connection unavailable. Pull to refresh and try again."
                  : isEmptyBecausePostsAreHidden
                    ? "Show hidden posts again to restore your feed."
                    : "Create the first post or pull to refresh."}
              </Text>
              {isEmptyBecausePostsAreHidden && (
                <TouchableOpacity
                  testID="feed-show-hidden-posts"
                  accessibilityRole="button"
                  accessibilityLabel="Show hidden posts"
                  accessibilityState={{ disabled: isRestoringHiddenPosts, busy: isRestoringHiddenPosts }}
                  aria-disabled={isRestoringHiddenPosts}
                  disabled={isRestoringHiddenPosts}
                  style={[s.emptyAction, { backgroundColor: colors.primary }, isRestoringHiddenPosts && s.disabledAction]}
                  activeOpacity={isRestoringHiddenPosts ? 1 : 0.78}
                  onPress={handleShowHiddenPosts}
                >
                  <Text style={[s.emptyActionText, { color: colors.primaryButtonText }]}>{isRestoringHiddenPosts ? "Restoring..." : "Show hidden posts"}</Text>
                </TouchableOpacity>
              )}
            </View>
          )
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
    minHeight: 40,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 22,
  },
  feedTabActive: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 40,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 22,
  },
  feedTabText: { fontSize: 12, fontWeight: "600" as const },
  feedTabTextActive: { fontSize: 12, fontWeight: "700" as const },
  searchButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
  },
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
  composerMain: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center" },
  composerAvatar: { width: 34, height: 34, borderRadius: 17 },
  composerPlaceholder: { flex: 1, fontSize: 14, marginLeft: 10 },
  composerButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
  },
  composerSecondaryButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
    marginLeft: 8,
  },
  quickActionRow: {
    flexDirection: "row",
    gap: 6,
    marginHorizontal: 14,
    marginBottom: 10,
  },
  quickAction: {
    flex: 1,
    minWidth: 0,
    minHeight: 42,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 6,
  },
  quickActionIcon: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  quickActionText: { flexShrink: 1, fontSize: 11, fontWeight: "800" as const },
  feedScroller: { flex: 1 },
  feedList: { paddingBottom: 18 },
  loadingPosts: { paddingHorizontal: 16, paddingTop: 2, gap: 12 },
  loadingPostCard: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, padding: 14, gap: 10 },
  loadingPostHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  loadingAvatar: { width: 42, height: 42, borderRadius: 21, opacity: 0.78 },
  loadingTextBlock: { flex: 1, gap: 7 },
  loadingLineStrong: { width: "46%", height: 12, borderRadius: 6, opacity: 0.84 },
  loadingLineSoft: { width: "30%", height: 10, borderRadius: 5, opacity: 0.62 },
  loadingLineFull: { width: "92%", height: 10, borderRadius: 5, opacity: 0.7 },
  loadingLineMid: { width: "64%", height: 10, borderRadius: 5, opacity: 0.58 },
  loadingMedia: { height: 142, borderRadius: 14, opacity: 0.72 },
  emptyState: { alignItems: "center", paddingHorizontal: 32, paddingTop: 42, gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: "900" as const },
  emptyText: { fontSize: 13, lineHeight: 18, textAlign: "center" as const },
  emptyAction: {
    minHeight: 42,
    borderRadius: 21,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  emptyActionText: { fontSize: 13, fontWeight: "900" as const },
  disabledAction: { opacity: 0.55 },
});

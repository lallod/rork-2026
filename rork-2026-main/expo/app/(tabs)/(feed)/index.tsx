import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, StyleSheet, FlatList, ScrollView, Platform, useWindowDimensions } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity, LocalizedText as Text } from "@/components/LocalizedText";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, PenSquare, Compass, WifiOff, HelpCircle, Hash, Calendar } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import type { Post as FeedPost, Story } from "@/types/domain";
import StoryCircle from "@/components/StoryCircle";
import PostCard from "@/components/PostCard";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import AccessibleRefreshControl from "@/components/AccessibleRefreshControl";
import Avatar from "@/components/Avatar";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { ThemeColors } from "@/constants/colors";
import AppBrandBadge from "@/components/AppBrandBadge";
import { fetchLiveFeedPosts, fetchLiveHiddenPostIds, fetchLiveStories, hideLiveFeedPost, LiveFeedPost, unhideLiveFeedPost } from "@/lib/api/social";
import { queryKeys } from "@/lib/api/queryKeys";
import { LONG_LIST_PERFORMANCE_PROPS } from "@/lib/ui/listPerformance";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalFeedPosts, fetchLocalStories } from "@/lib/feed/localFeed";
import { clearLocalHiddenPostsForUser, fetchAllLocalHiddenPostIds, fetchLocalHiddenPostIds, hideLocalFeedPost } from "@/lib/feed/localHiddenPosts";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { useDirectStory } from "@/lib/stories/useDirectStory";
import { isStoryExpired } from "@/lib/stories/storyExpiry";
import { useStoryExpiryClock } from "@/lib/stories/useStoryExpiryClock";
import StoryRecoveryNotice from "@/components/StoryRecoveryNotice";
import { prioritizeDiscoveryCity } from "@/lib/settings/discoveryCity";
import { useDiscoveryCity } from "@/lib/settings/useDiscoveryCity";
import { useCommentComposerScroll } from "@/lib/ui/useCommentComposerScroll";

const FEED_PAGE_SIZE = 12;
const CREATE_STORY_ID = "create-story";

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
  const hashtags = [...(post.hashtags ?? []), ...extractHashtags(post.caption)];
  return {
    id: post.id,
    city: post.city,
    country: post.country,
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
    hashtags,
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

function StoriesRow({ localStories }: { localStories: Story[] }) {
  const { currentUser, profiles } = useAppData();
  const { dataSourceMode } = useAppAccess();
  const queryClient = useQueryClient();
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const { openDirectStoryPicker, isCreatingStory, recovery } = useDirectStory(currentUser, liveCurrentUserId, queryClient);
  const storyNow = useStoryExpiryClock(localStories, dataSourceMode === "live");

  const canShowStory = useCallback((story: Story) => {
    if (dataSourceMode === "live" && story.id !== CREATE_STORY_ID && isStoryExpired(story, storyNow)) return false;
    if (story.isOwn || isSameLiveUserId(story.userId, currentUser.id) || isSameLiveUserId(story.userId, liveCurrentUserId)) {
      return true;
    }

    if (dataSourceMode === "live") {
      return true;
    }

    const profile = profiles.find((item) => isSameLiveUserId(item.id, story.userId));
    return Boolean(profile && isPublicProfile(profile));
  }, [currentUser.id, dataSourceMode, liveCurrentUserId, profiles, storyNow]);
  const ownStory: Story = {
    id: CREATE_STORY_ID,
    userId: currentUser.id,
    userName: "Your Story",
    userAvatar: currentUser.avatar,
    seen: false,
    hasNew: false,
    isOwn: true,
  };
  const localStorySource = localStories.length > 0 ? localStories : [];
  const storySource = [ownStory, ...localStorySource.filter((story) => story.id !== ownStory.id)];
  const stories = storySource
    .filter(canShowStory);
  return (
    <View style={s.storiesContainer}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.storiesScroll}>
        {stories.map((story) => (
          <StoryCircle
            busy={story.id === CREATE_STORY_ID && isCreatingStory}
            key={story.id}
            story={story}
            onPress={() => {
              if (story.id === CREATE_STORY_ID) {
                openDirectStoryPicker();
              } else {
                router.push({ pathname: "/story-viewer", params: { storyId: story.id } });
              }
            }}
          />
        ))}
      </ScrollView>
      <StoryRecoveryNotice {...recovery} />
    </View>
  );
}

function ComposerShortcut({ colors }: { colors: ThemeColors }) {
  const { currentUser } = useAppData();
  return (
    <View
      style={[s.composer, { backgroundColor: colors.card, borderColor: colors.cardBorder, borderWidth: StyleSheet.hairlineWidth }]}
    >
      <TouchableOpacity
        testID="feed-create-post-composer"
        accessibilityRole="button"
        accessibilityLabel="Create post"
        style={s.composerMain}
        activeOpacity={0.7}
        onPress={() => router.push("/create-post")}
      >
        <Avatar uri={currentUser.avatar} name={currentUser.name} style={[s.composerAvatar, { backgroundColor: colors.secondary }]} />
        <Text style={[s.composerPlaceholder, { color: colors.mutedForeground }]}>
          {"What's on your mind?"}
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
        style={[s.quickAction, { backgroundColor: colors.card, borderColor: colors.cardBorder, borderWidth: StyleSheet.hairlineWidth }]}
        activeOpacity={0.75}
        onPress={() => router.push({ pathname: "/search", params: { filter: "hashtags" } } as never)}
      >
        <View style={[s.quickActionIcon, { backgroundColor: colors.primary + "14" }]}>
          <Hash size={14} color={colors.primary} />
        </View>
        <Text style={[s.quickActionText, { color: colors.foreground }]}>Trending</Text>
      </TouchableOpacity>
      <TouchableOpacity
        testID="feed-events-button"
        accessibilityRole="button"
        accessibilityLabel="Open events"
        style={[s.quickAction, { backgroundColor: colors.card, borderColor: colors.cardBorder, borderWidth: StyleSheet.hairlineWidth }]}
        activeOpacity={0.75}
        onPress={() => router.push("/events")}
      >
        <View style={[s.quickActionIcon, { backgroundColor: colors.warning + "18" }]}>
          <Calendar size={14} color={colors.warning} />
        </View>
        <Text style={[s.quickActionText, { color: colors.foreground }]}>Events</Text>
      </TouchableOpacity>
      <TouchableOpacity
        testID="feed-questions-quick-button"
        accessibilityRole="button"
        accessibilityLabel="Open questions hub"
        style={[s.quickAction, { backgroundColor: colors.card, borderColor: colors.cardBorder, borderWidth: StyleSheet.hairlineWidth }]}
        activeOpacity={0.75}
        onPress={() => router.push("/questions")}
      >
        <View style={[s.quickActionIcon, { backgroundColor: colors.accent + "14" }]}>
          <HelpCircle size={14} color={colors.accent} />
        </View>
        <Text style={[s.quickActionText, { color: colors.foreground }]}>Q&A</Text>
      </TouchableOpacity>
    </View>
  );
}

function GlassHeader({ paddingTop, colors }: { paddingTop: number; colors: ThemeColors }) {
  const { width, fontScale } = useWindowDimensions();
  const content = (
    <>
      <View style={s.headerLeft}>
        <AppBrandBadge compact={width < 480} markOnly={width < 400 || fontScale > 1.2} />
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
            {width >= 480 && <Compass size={13} color={colors.mutedForeground} />}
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
  const feedListRef = useRef<FlatList<FeedPost>>(null);
  const scrollToComposer = useCallback((offset: number, animated: boolean) => {
    feedListRef.current?.scrollToOffset({ offset, animated });
  }, []);
  const { onComposerFocus, onScroll: onComposerScroll, onContentSizeChange: onComposerContentSizeChange, keyboardInset } = useCommentComposerScroll(scrollToComposer);
  const [refreshing, setRefreshing] = useState(false);
  const [liveFeedItems, setLiveFeedItems] = useState<FeedPost[]>([]);
  const [feedPaginationError, setFeedPaginationError] = useState(false);
  const [isRestoringHiddenPosts, setIsRestoringHiddenPosts] = useState(false);
  const liveFeedOffsetRef = useRef(0);
  const liveFeedHasMoreRef = useRef(true);
  const loadingMoreRef = useRef(false);
  const feedRequestGenerationRef = useRef(0);
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useLanguage();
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
    enabled: !usingLiveFeed,
    initialData: [],
    refetchOnMount: "always",
    staleTime: 0,
  });
  const liveStoriesQuery = useQuery<Story[]>({
    queryKey: queryKeys.stories.live,
    queryFn: fetchLiveStories,
    enabled: usingLiveFeed && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    refetchOnMount: "always",
    staleTime: 30_000,
  });
  const hiddenPostIdsQuery = useQuery<string[]>({
    queryKey: queryKeys.feed.hidden(liveCurrentUserId, dataSourceMode),
    queryFn: () => usingLiveFeed ? fetchLiveHiddenPostIds(liveCurrentUserId) : fetchLocalHiddenPostIds(liveCurrentUserId),
    enabled: Boolean(liveCurrentUserId),
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const liveFeedPosts = useMemo(() => liveFeedQuery.data?.map(liveFeedPostToPost) ?? [], [liveFeedQuery.data]);
  const localDraftPosts = useMemo(() => localDraftPostsQuery.data ?? [], [localDraftPostsQuery.data]);
  const hiddenPostIds = useMemo(() => new Set((hiddenPostIdsQuery.data ?? []).map(stableFeedPostId)), [hiddenPostIdsQuery.data]);
  const discoveryCity = useDiscoveryCity();
  const visibleFeedPosts = useMemo(
    () => prioritizeDiscoveryCity(
      dedupeFeedPostsForDisplay(usingLiveFeed ? liveFeedItems : localDraftPosts)
        .filter((post) => !hiddenPostIds.has(stableFeedPostId(post.id))),
      discoveryCity, (post) => post,
    ),
    [discoveryCity, hiddenPostIds, liveFeedItems, localDraftPosts, usingLiveFeed]
  );
  const totalFeedPostsBeforeHidden = usingLiveFeed ? liveFeedItems.length : localDraftPosts.length;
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
    const generation = ++feedRequestGenerationRef.current;
    loadingMoreRef.current = false;
    setFeedPaginationError(false);
    setRefreshing(true);
    if (usingLiveFeed) {
      return Promise.allSettled([
        liveFeedQuery.refetch(),
        liveStoriesQuery.refetch(),
        hiddenPostIdsQuery.refetch(),
      ]).finally(() => {
        if (generation === feedRequestGenerationRef.current) setRefreshing(false);
      });
    }
    return Promise.allSettled([
      localDraftPostsQuery.refetch(),
      localDraftStoriesQuery.refetch(),
      hiddenPostIdsQuery.refetch(),
    ]).finally(() => {
      if (generation === feedRequestGenerationRef.current) setRefreshing(false);
    });
  }, [hiddenPostIdsQuery, liveFeedQuery, liveStoriesQuery, localDraftPostsQuery, localDraftStoriesQuery, usingLiveFeed]);

  const loadMorePosts = useCallback(() => {
    if (!usingLiveFeed || loadingMoreRef.current || refreshing) {
      return;
    }

    if (usingLiveFeed) {
      if (!liveFeedHasMoreRef.current || !liveCurrentUserId) {
        return;
      }

      loadingMoreRef.current = true;
      setFeedPaginationError(false);
      const generation = feedRequestGenerationRef.current;
      return fetchLiveFeedPosts({
        limit: FEED_PAGE_SIZE,
        offset: liveFeedOffsetRef.current,
      }).then((posts) => {
        if (generation !== feedRequestGenerationRef.current) return;
        const nextPosts = posts.map(liveFeedPostToPost);
        liveFeedHasMoreRef.current = nextPosts.length >= FEED_PAGE_SIZE;
        liveFeedOffsetRef.current += nextPosts.length;
        setLiveFeedItems((items) => {
          const seenIds = new Set(items.map((item) => item.id));
          const uniqueNextPosts = nextPosts.filter((item) => !seenIds.has(item.id));
          return uniqueNextPosts.length > 0 ? [...items, ...uniqueNextPosts] : items;
        });
      }).catch(() => {
        if (generation === feedRequestGenerationRef.current) setFeedPaginationError(true);
      }).finally(() => {
        if (generation === feedRequestGenerationRef.current) loadingMoreRef.current = false;
      });
    }

  }, [liveCurrentUserId, refreshing, usingLiveFeed]);

  useEffect(() => {
    feedRequestGenerationRef.current += 1;
    loadingMoreRef.current = false;
    setRefreshing(false);
    setFeedPaginationError(false);
    return () => { feedRequestGenerationRef.current += 1; };
  }, [liveCurrentUserId, usingLiveFeed]);

  const handleHidePost = useCallback((postId: string) => {
    if (!liveCurrentUserId) {
      return;
    }

    const hiddenKey = queryKeys.feed.hidden(liveCurrentUserId, dataSourceMode);
    const allHiddenKey = queryKeys.feed.localHidden("all");
    queryClient.setQueryData<string[]>(hiddenKey, (previous = []) => (
      previous.includes(postId) ? previous : [postId, ...previous]
    ));
    if (!usingLiveFeed) {
      queryClient.setQueryData<string[]>(allHiddenKey, (previous = []) => (
        previous.some((id) => id.replace(/-page-\d+$/, "") === postId.replace(/-page-\d+$/, ""))
          ? previous
          : [postId, ...previous]
      ));
    }
    const hidePostPromise = usingLiveFeed
      ? hideLiveFeedPost(postId, liveCurrentUserId)
      : hideLocalFeedPost(liveCurrentUserId, postId);
    void hidePostPromise
      .then(async (nextHiddenPostIds) => {
        queryClient.setQueryData(hiddenKey, nextHiddenPostIds);
        if (!usingLiveFeed) {
          queryClient.setQueryData(allHiddenKey, await fetchAllLocalHiddenPostIds());
        }
      })
      .catch(() => {
        void queryClient.invalidateQueries({ queryKey: hiddenKey });
        if (!usingLiveFeed) {
          void queryClient.invalidateQueries({ queryKey: allHiddenKey });
        }
      });
  }, [dataSourceMode, liveCurrentUserId, queryClient, usingLiveFeed]);

  const handleShowHiddenPosts = useCallback(() => {
    if (!liveCurrentUserId || isRestoringHiddenPosts) {
      return;
    }

    setIsRestoringHiddenPosts(true);
    const hiddenKey = queryKeys.feed.hidden(liveCurrentUserId, dataSourceMode);
    const allHiddenKey = queryKeys.feed.localHidden("all");
    const previousHiddenPostIds = hiddenPostIdsQuery.data ?? [];
    queryClient.setQueryData<string[]>(hiddenKey, []);
    const restoreHiddenPosts = usingLiveFeed
      ? Promise.all(previousHiddenPostIds.map((postId) => unhideLiveFeedPost(postId, liveCurrentUserId))).then(() => [])
      : clearLocalHiddenPostsForUser(liveCurrentUserId);
    void restoreHiddenPosts
      .then((remainingHiddenPostIds) => {
        if (!usingLiveFeed) {
          queryClient.setQueryData(allHiddenKey, remainingHiddenPostIds);
        }
      })
      .catch(() => {
        void queryClient.invalidateQueries({ queryKey: hiddenKey });
        if (!usingLiveFeed) {
          void queryClient.invalidateQueries({ queryKey: allHiddenKey });
        }
      })
      .finally(() => {
        setIsRestoringHiddenPosts(false);
      });
  }, [dataSourceMode, hiddenPostIdsQuery.data, isRestoringHiddenPosts, liveCurrentUserId, queryClient, usingLiveFeed]);

  const renderItem = useCallback(({ item, index }: { item: FeedPost; index: number }) => {
    return <PostCard post={item} index={index} onHidden={() => handleHidePost(item.id)} onComposerFocus={onComposerFocus} />;
  }, [handleHidePost, onComposerFocus]);

  const keyExtractor = useCallback((item: FeedPost) => item.id, []);
  const retryLiveStories = liveStoriesQuery.refetch;

  const ListHeader = useCallback(() => (
    <View>
      <StoriesRow localStories={usingLiveFeed ? liveStoriesQuery.data ?? [] : localDraftStoriesQuery.data ?? []} />
      {usingLiveFeed && liveStoriesQuery.isError ? (
        <TouchableOpacity testID="feed-stories-retry" accessibilityRole="button" accessibilityLabel="Retry loading stories" onPress={() => { void retryLiveStories(); }} style={s.retryRow}>
          <Text style={[s.emptyText, { color: colors.mutedForeground }]}>Could not load stories</Text>
          <Text style={[s.emptyText, { color: colors.primary }]}>Retry</Text>
        </TouchableOpacity>
      ) : null}
      <ComposerShortcut colors={colors} />
      <FeedQuickActions colors={colors} />
    </View>
  ), [colors, liveStoriesQuery.data, liveStoriesQuery.isError, retryLiveStories, localDraftStoriesQuery.data, usingLiveFeed]);

  if (usingLiveFeed && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} showBottomNav={false} />;
  }

  return (
    <View style={[s.screen, { backgroundColor: colors.background }]}>
      <GlassHeader paddingTop={insets.top} colors={colors} />
      <FlatList
        {...LONG_LIST_PERFORMANCE_PROPS}
        ref={feedListRef}
        onScroll={onComposerScroll}
        scrollEventThrottle={16}
        style={s.feedScroller}
        data={visibleFeedPosts}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={ListHeader}
        ListFooterComponent={feedPaginationError ? (
          <TouchableOpacity testID="feed-more-retry" accessibilityRole="button" accessibilityLabel="Retry loading posts" onPress={loadMorePosts} style={s.retryRow}>
            <Text style={[s.emptyText, { color: colors.mutedForeground }]}>Could not load more posts</Text>
            <Text style={[s.emptyText, { color: colors.primary }]}>Retry</Text>
          </TouchableOpacity>
        ) : null}
        ListEmptyComponent={
          liveFeedQuery.isLoading ? (
            <View style={s.loadingPosts} accessibilityLabel={t("Loading feed posts")}>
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
        contentContainerStyle={[s.feedList, { paddingBottom: 18 + keyboardInset }]}
        onContentSizeChange={onComposerContentSizeChange}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        onEndReached={loadMorePosts}
        onEndReachedThreshold={0.7}
        refreshControl={
          <AccessibleRefreshControl
            accessibilityLabel="Refresh community feed"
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
  headerLeft: { flexDirection: "row", alignItems: "center", flexShrink: 0 },
  headerCenter: { flex: 1, minWidth: 0, alignItems: "center", marginHorizontal: 8 },
  feedTabsWrap: {
    width: "100%",
    maxWidth: 300,
    flexDirection: "row",
    borderRadius: 8,
    padding: 3,
  },
  feedTab: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 48,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 6,
  },
  feedTabActive: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 48,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 6,
  },
  feedTabText: { flexShrink: 1, minWidth: 0, textAlign: "center", fontSize: 12, fontWeight: "600" as const },
  feedTabTextActive: { flexShrink: 1, minWidth: 0, textAlign: "center", fontSize: 12, fontWeight: "700" as const },
  searchButton: {
    width: 48,
    height: 48,
    flexShrink: 0,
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
    borderRadius: 8,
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
    marginHorizontal: 16,
    marginBottom: 10,
  },
  quickAction: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    borderRadius: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 6,
    paddingVertical: 6,
  },
  quickActionIcon: {
    width: 24,
    height: 24,
    flexShrink: 0,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  quickActionText: { flexShrink: 1, minWidth: 0, textAlign: "center", fontSize: 12, lineHeight: 16, fontWeight: "800" as const },
  feedScroller: { flex: 1 },
  feedList: { paddingBottom: 18 },
  loadingPosts: { paddingHorizontal: 16, paddingTop: 2, gap: 12 },
  loadingPostCard: { borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, padding: 14, gap: 10 },
  loadingPostHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  loadingAvatar: { width: 42, height: 42, borderRadius: 21, opacity: 0.78 },
  loadingTextBlock: { flex: 1, gap: 7 },
  loadingLineStrong: { width: "46%", height: 12, borderRadius: 6, opacity: 0.84 },
  loadingLineSoft: { width: "30%", height: 10, borderRadius: 5, opacity: 0.62 },
  loadingLineFull: { width: "92%", height: 10, borderRadius: 5, opacity: 0.7 },
  loadingLineMid: { width: "64%", height: 10, borderRadius: 5, opacity: 0.58 },
  loadingMedia: { height: 142, borderRadius: 8, opacity: 0.72 },
  emptyState: { alignItems: "center", paddingHorizontal: 32, paddingTop: 42, gap: 8 },
  retryRow: { alignItems: "center", justifyContent: "center", minHeight: 48, paddingHorizontal: 20, paddingVertical: 12, gap: 4 },
  emptyTitle: { fontSize: 16, fontWeight: "900" as const },
  emptyText: { fontSize: 13, lineHeight: 18, textAlign: "center" as const },
  emptyAction: {
    minHeight: 44,
    borderRadius: 8,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  emptyActionText: { fontSize: 13, fontWeight: "900" as const },
  disabledAction: { opacity: 0.55 },
});

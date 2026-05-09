import React, { useCallback, useRef, useState } from "react";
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
import { Search, PenSquare, Compass } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { useTheme } from "@/contexts/ThemeContext";
import { mockStories } from "@/mocks/stories";
import { mockPosts } from "@/mocks/posts";
import StoryCircle from "@/components/StoryCircle";
import PostCard from "@/components/PostCard";
import { Image } from "expo-image";
import { useAppData } from "@/contexts/AppDataContext";
import { ThemeColors } from "@/constants/colors";
import AppBrandBadge from "@/components/AppBrandBadge";

type FeedPost = typeof mockPosts[number];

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

function StoriesRow() {
  return (
    <View style={s.storiesContainer}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.storiesScroll}>
        {mockStories.map((story) => (
          <StoryCircle
            key={story.id}
            story={story}
            onPress={() => {
              if (story.isOwn) {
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
      style={[s.composer, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]}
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
            onPress={() => router.push("/(tabs)/(feed)/discover")}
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
        <Search size={18} color={colors.primary} />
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

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setTimeout(() => {
      pageRef.current = 0;
      setFeedPosts(buildFeedPage(0));
      setRefreshing(false);
    }, 700);
  }, []);

  const loadMorePosts = useCallback(() => {
    pageRef.current += 1;
    setFeedPosts((items) => [...items, ...buildFeedPage(pageRef.current)]);
  }, []);

  const renderItem = useCallback(({ item, index }: { item: FeedPost; index: number }) => {
    return <PostCard post={item} index={index} />;
  }, []);

  const keyExtractor = useCallback((item: FeedPost) => item.id, []);

  const ListHeader = useCallback(() => (
    <View>
      <StoriesRow />
      <ComposerShortcut colors={colors} />
    </View>
  ), [colors]);

  return (
    <View style={[s.screen, { backgroundColor: colors.background }]}>
      <GlassHeader paddingTop={insets.top} colors={colors} />
      <FlatList
        data={feedPosts}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={ListHeader}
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
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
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
  feedList: { paddingBottom: 100 },
});

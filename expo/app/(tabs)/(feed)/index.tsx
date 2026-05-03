import React, { useCallback, useMemo, useState } from "react";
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
import { Search, PenSquare, Bell } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { useTheme } from "@/contexts/ThemeContext";
import { mockStories } from "@/mocks/stories";
import { mockPosts, Post } from "@/mocks/posts";
import StoryCircle from "@/components/StoryCircle";
import PostCard from "@/components/PostCard";
import { Image } from "expo-image";
import { useAppData } from "@/contexts/AppDataContext";
import { ThemeColors } from "@/constants/colors";
import { mockEvents } from "@/mocks/events";

type FeedItem =
  | { type: "post"; id: string; post: Post }
  | { type: "event"; id: string; event: (typeof mockEvents)[number] }
  | {
      type: "market";
      id: string;
      market: {
        title: string;
        image: string;
        price: string;
        sellerId: string;
      };
    };

const currentCountry = "Iraq";
const currentCity = "Erbil";
const currentInterests = ["music", "culture", "architecture", "food", "heritage"];

const MARKET_ITEMS = [
  { title: "Handmade Kurdish rug", image: "https://images.unsplash.com/photo-1541123356219-284ebe98ae3b?w=800&h=600&fit=crop", price: "$120", sellerId: "2" },
  { title: "Ceramic tea set", image: "https://images.unsplash.com/photo-1517705008128-361805f42e86?w=800&h=600&fit=crop", price: "$38", sellerId: "5" },
  { title: "Vintage camera bag", image: "https://images.unsplash.com/photo-1512436991641-6745cdb1723f?w=800&h=600&fit=crop", price: "$55", sellerId: "4" },
];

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
                console.log("Open story creator");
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
        <Text style={[s.logoText, { color: colors.primary }]}>Kurd</Text>
        <Text style={[s.logoAccent, { color: colors.accent }]}>Love</Text>
      </View>
      <View style={s.headerCenter}>
        <View style={[s.feedTabsWrap, { backgroundColor: colors.secondary }]}>
          <TouchableOpacity style={[s.feedTabActive, { backgroundColor: colors.primary }]} activeOpacity={0.7}>
            <Text style={[s.feedTabTextActive, { color: colors.primaryButtonText }]}>Feed</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.feedTab} activeOpacity={0.7} onPress={() => router.push("/swipe")}>
            <Text style={[s.feedTabText, { color: colors.mutedForeground }]}>Swipe</Text>
          </TouchableOpacity>
        </View>
      </View>
      <View style={s.headerActions}>
        <TouchableOpacity style={[s.searchButton, { backgroundColor: colors.secondary }]} activeOpacity={0.7} onPress={() => router.push("/search")}>
          <Search size={18} color={colors.primary} />
        </TouchableOpacity>
        <TouchableOpacity style={[s.searchButton, { backgroundColor: colors.secondary }]} activeOpacity={0.7} onPress={() => router.push("/notifications")}>
          <Bell size={18} color={colors.primary} />
          <View style={[s.alertDot, { backgroundColor: colors.accent }]} />
        </TouchableOpacity>
      </View>
    </>
  );

  if (Platform.OS === "web") {
    return (
      <View style={[s.customHeader, { paddingTop: paddingTop - 32, backgroundColor: colors.glass }]}>
        {content}
      </View>
    );
  }

  return (
    <BlurView tint={colors.blurTint} intensity={60} style={[s.customHeader, { paddingTop: paddingTop - 32 }]}>
      {content}
    </BlurView>
  );
}

export default function FeedScreen() {
  const [refreshing, setRefreshing] = useState(false);
  const [page, setPage] = useState(1);
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const feedItems = useMemo<FeedItem[]>(() => {
    const posts = [...mockPosts].sort((a, b) => {
      const score = (post: Post) =>
        (post.country === currentCountry ? 30 : 0) +
        (post.city === currentCity ? 10 : 0) +
        (post.relationship === "local" ? 20 : post.relationship === "mutual" ? 12 : 6) +
        post.mutualFollowers +
        post.sharedInterests.filter((interest) => currentInterests.includes(interest)).length * 5;
      return score(b) - score(a);
    });
    const events = [...mockEvents].sort((a, b) => {
      const aScore = (a.city === currentCity ? 18 : 0) + (a.city === "Berlin" ? 8 : 0) + (a.isRsvp ? 6 : 0);
      const bScore = (b.city === currentCity ? 18 : 0) + (b.city === "Berlin" ? 8 : 0) + (b.isRsvp ? 6 : 0);
      return bScore - aScore;
    });
    const base: FeedItem[] = [];
    posts.forEach((post, index) => {
      base.push({ type: "post", id: post.id, post });
      if (index === 1 || index === 3) {
        const event = events.shift();
        if (event) base.push({ type: "event", id: `event-${event.id}-${index}`, event });
      }
      if (index === 2) {
        const market = MARKET_ITEMS[index % MARKET_ITEMS.length];
        base.push({ type: "market", id: `market-${market.title}-${index}`, market });
      }
    });
    return Array.from({ length: Math.max(page, 1) }, (_, round) =>
      base.map((item, index) => ({
        ...item,
        id: `${item.id}-${round}-${index}`,
        ...(item.type === "post" ? { post: { ...item.post, id: `${item.post.id}-${round}-${index}`, timeAgo: round === 0 ? item.post.timeAgo : `• ${round + 1} more` } } : {}),
      }))
    ).flat();
  }, [page]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setTimeout(() => setRefreshing(false), 1500);
  }, []);

  const loadMore = useCallback(() => {
    setPage((current) => current + 1);
  }, []);

  const renderItem = useCallback(({ item, index }: { item: FeedItem; index: number }) => {
    if (item.type === "event") {
      return (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => router.push("/events")}
          style={[s.inlineEventCard, { backgroundColor: colors.card, borderColor: colors.cardBorder, shadowColor: colors.shadowColor }]}
        >
          <View style={[s.inlineEventThumbWrap, { backgroundColor: colors.secondary }]}>
            <Image source={{ uri: item.event.cover }} style={s.inlineEventThumb} contentFit="cover" transition={200} />
          </View>
          <View style={s.inlineEventBody}>
            <Text style={[s.inlineEventTitle, { color: colors.foreground }]} numberOfLines={1}>{item.event.title}</Text>
            <Text style={[s.inlineEventSubtext, { color: colors.mutedForeground }]} numberOfLines={1}>{item.event.date} · {item.event.location}</Text>
          </View>
        </TouchableOpacity>
      );
    }
    if (item.type === "market") {
      return (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => router.push({ pathname: "/user-profile", params: { userId: item.market.sellerId, source: "feed" } })}
          style={[s.inlineMarketCard, { backgroundColor: colors.card, borderColor: colors.cardBorder, shadowColor: colors.shadowColor }]}
        >
          <View style={[s.inlineEventThumbWrap, { backgroundColor: colors.secondary }]}>
            <Image source={{ uri: item.market.image }} style={s.inlineEventThumb} contentFit="cover" transition={200} />
          </View>
          <View style={s.inlineEventBody}>
            <Text style={[s.inlineEventTitle, { color: colors.foreground }]} numberOfLines={1}>{item.market.title}</Text>
            <Text style={[s.inlineEventSubtext, { color: colors.mutedForeground }]} numberOfLines={1}>{item.market.price}</Text>
          </View>
        </TouchableOpacity>
      );
    }
    return <PostCard post={item.post} index={index} />;
  }, []);

  const keyExtractor = useCallback((item: FeedItem) => item.id, []);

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
        data={feedItems}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={ListHeader}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={s.feedList}
        onEndReachedThreshold={0.5}
        onEndReached={loadMore}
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
    paddingHorizontal: 12,
    paddingBottom: 2,
    zIndex: 10,
  },
  headerLeft: { flexDirection: "row", alignItems: "center" },
  headerCenter: { flex: 1, alignItems: "center", marginHorizontal: 6 },
  headerActions: { flexDirection: "row", gap: 8 },
  feedTabsWrap: {
    flexDirection: "row",
    borderRadius: 18,
    padding: 2,
  },
  feedTab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
  },
  feedTabActive: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
  },
  feedTabText: { fontSize: 12, fontWeight: "600" as const },
  feedTabTextActive: { fontSize: 12, fontWeight: "700" as const },
  logoText: { fontSize: 22, fontWeight: "800" as const, letterSpacing: -0.5 },
  logoAccent: { fontSize: 22, fontWeight: "800" as const, letterSpacing: -0.5 },
  searchButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: "center",
    alignItems: "center",
    position: "relative",
  },
  alertDot: {
    position: "absolute",
    top: 7,
    right: 7,
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  storiesContainer: { paddingTop: 8, paddingBottom: 0 },
  storiesScroll: { paddingHorizontal: 12, paddingTop: 0, marginTop: 0 },
  composer: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 10,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 8,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  composerAvatar: { width: 30, height: 30, borderRadius: 15 },
  composerPlaceholder: { flex: 1, fontSize: 13, marginLeft: 8 },
  composerButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    justifyContent: "center",
    alignItems: "center",
  },
  feedList: { paddingBottom: 16 },
  footerSection: { paddingHorizontal: 16, gap: 10 },
  sectionCard: {
    borderRadius: 18,
    padding: 14,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 15, fontWeight: "700" as const },
  inlineEventCard: {
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    flexDirection: "row",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  inlineMarketCard: {
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    flexDirection: "row",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  inlineEventThumbWrap: { width: 96, minHeight: 96 },
  inlineEventThumb: { width: "100%", height: "100%" },
  inlineEventBody: { flex: 1, paddingHorizontal: 12, paddingVertical: 10, justifyContent: "center" },
  inlineEventTitle: { fontSize: 14, fontWeight: "700" as const, marginBottom: 3 },
  inlineEventSubtext: { fontSize: 11 },
});

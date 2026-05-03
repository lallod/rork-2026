import React, { useCallback, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
} from "react-native";
import { router } from "expo-router";
import { Bell, PenSquare, Calendar, MapPin, ShoppingBag } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import KurdLoveHeader, { HeaderActionButton } from "@/components/KurdLoveHeader";
import { mockStories } from "@/mocks/stories";
import { mockPosts, Post } from "@/mocks/posts";
import StoryCircle from "@/components/StoryCircle";
import PostCard from "@/components/PostCard";
import { Image } from "expo-image";
import { useAppData } from "@/contexts/AppDataContext";
import { ThemeColors } from "@/constants/colors";
import { mockEvents, Event } from "@/mocks/events";

type MarketItem = { title: string; image: string; price: string; sellerId: string };

type FeedItem =
  | { type: "post"; id: string; post: Post }
  | { type: "event"; id: string; event: Event }
  | { type: "market"; id: string; market: MarketItem };

const currentCountry = "Iraq";
const currentCity = "Erbil";
const currentInterests = ["music", "culture", "architecture", "food", "heritage"];

const MARKET_ITEMS: MarketItem[] = [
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
              if (!story.isOwn) {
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
      style={[s.composer, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
      activeOpacity={0.7}
      onPress={() => router.push("/create-post")}
    >
      <Image source={{ uri: currentUser.avatar }} style={[s.composerAvatar, { backgroundColor: colors.secondary }]} contentFit="cover" />
      <Text style={[s.composerPlaceholder, { color: colors.mutedForeground }]}>What&apos;s on your mind today?</Text>
      <View style={[s.composerButton, { backgroundColor: colors.primary }]}>
        <PenSquare size={16} color={colors.primaryButtonText} />
      </View>
    </TouchableOpacity>
  );
}

function FeedEventCard({ event, colors }: { event: Event; colors: ThemeColors }) {
  return (
    <TouchableOpacity
      style={[s.eventCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
      activeOpacity={0.85}
      onPress={() => router.push({ pathname: "/event-detail", params: { eventId: event.id } })}
    >
      <Image source={{ uri: event.cover }} style={s.eventCover} contentFit="cover" />
      <View style={s.eventBody}>
        <View style={[s.eventTag, { backgroundColor: colors.primary + "18" }]}>
          <Calendar size={10} color={colors.primary} />
          <Text style={[s.eventTagText, { color: colors.primary }]}>Event</Text>
        </View>
        <Text style={[s.eventTitle, { color: colors.foreground }]} numberOfLines={2}>{event.title}</Text>
        <View style={s.eventMeta}>
          <MapPin size={12} color={colors.mutedForeground} />
          <Text style={[s.eventMetaText, { color: colors.mutedForeground }]} numberOfLines={1}>{event.location} · {event.date}</Text>
        </View>
        <View style={[s.eventRsvpBtn, { backgroundColor: event.isRsvp ? colors.success + "18" : colors.primary }]}>
          <Text style={[s.eventRsvpText, { color: event.isRsvp ? colors.success : colors.primaryButtonText }]}>
            {event.isRsvp ? "Going ✓" : "RSVP"}
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

function FeedMarketCard({ market, colors }: { market: MarketItem; colors: ThemeColors }) {
  return (
    <TouchableOpacity
      style={[s.marketCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
      activeOpacity={0.85}
      onPress={() => router.push("/(tabs)/marketplace")}
    >
      <Image source={{ uri: market.image }} style={s.marketImage} contentFit="cover" />
      <View style={s.marketBody}>
        <View style={[s.eventTag, { backgroundColor: colors.accent + "18" }]}>
          <ShoppingBag size={10} color={colors.accent} />
          <Text style={[s.eventTagText, { color: colors.accent }]}>Marketplace</Text>
        </View>
        <Text style={[s.marketTitle, { color: colors.foreground }]} numberOfLines={2}>{market.title}</Text>
        <Text style={[s.marketPrice, { color: colors.primary }]}>{market.price}</Text>
      </View>
    </TouchableOpacity>
  );
}

function FeedHeader({ colors }: { colors: ThemeColors }) {
  return (
    <>
      <StoriesRow />
      <ComposerShortcut colors={colors} />
    </>
  );
}

export default function FeedScreen() {
  const [refreshing, setRefreshing] = useState(false);
  const [page, setPage] = useState(1);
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
      base.map((item, index) => ({ ...item, id: `${item.id}-r${round}-i${index}` }))
    ).flat();
  }, [page]);

  const renderItem = useCallback(({ item }: { item: FeedItem }) => {
    if (item.type === "post") return <PostCard post={item.post} />;
    if (item.type === "event") return <FeedEventCard event={item.event} colors={colors} />;
    if (item.type === "market") return <FeedMarketCard market={item.market} colors={colors} />;
    return null;
  }, [colors]);

  const ListHeader = useCallback(() => <FeedHeader colors={colors} />, [colors]);

  return (
    <View style={[s.screen, { backgroundColor: colors.background }]}>
      <KurdLoveHeader
        right={
          <HeaderActionButton onPress={() => router.push("/(tabs)/messages")}>
            <Bell size={16} color="#fff" />
          </HeaderActionButton>
        }
      />
      <FlatList
        data={feedItems}
        renderItem={renderItem}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={ListHeader}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={s.feedList}
        onEndReached={() => setPage((p) => p + 1)}
        onEndReachedThreshold={0.6}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setPage(1); setRefreshing(false); }}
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
  feedList: { paddingBottom: 24 },
  storiesContainer: { paddingTop: 8 },
  storiesScroll: { paddingHorizontal: 12 },
  composer: {
    flexDirection: "row", alignItems: "center", gap: 10,
    marginHorizontal: 12, marginVertical: 8,
    paddingHorizontal: 12, paddingVertical: 10,
    borderRadius: 16, borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.04, shadowRadius: 4, elevation: 1,
  },
  composerAvatar: { width: 36, height: 36, borderRadius: 18 },
  composerPlaceholder: { flex: 1, fontSize: 14 },
  composerButton: { width: 34, height: 34, borderRadius: 17, justifyContent: "center", alignItems: "center" },
  eventCard: {
    flexDirection: "row", marginHorizontal: 12, marginVertical: 4,
    borderRadius: 16, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.05, shadowRadius: 6, elevation: 1,
  },
  eventCover: { width: 110, height: 110 },
  eventBody: { flex: 1, padding: 12, justifyContent: "space-between" },
  eventTag: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, alignSelf: "flex-start", marginBottom: 4 },
  eventTagText: { fontSize: 10, fontWeight: "700" as const },
  eventTitle: { fontSize: 14, fontWeight: "700" as const, lineHeight: 19, flex: 1 },
  eventMeta: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  eventMetaText: { fontSize: 11, flex: 1 },
  eventRsvpBtn: { marginTop: 6, paddingHorizontal: 14, paddingVertical: 5, borderRadius: 10, alignSelf: "flex-start" },
  eventRsvpText: { fontSize: 11, fontWeight: "700" as const },
  marketCard: {
    flexDirection: "row", marginHorizontal: 12, marginVertical: 4,
    borderRadius: 16, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.05, shadowRadius: 6, elevation: 1,
  },
  marketImage: { width: 110, height: 110 },
  marketBody: { flex: 1, padding: 12, justifyContent: "space-between" },
  marketTitle: { fontSize: 14, fontWeight: "700" as const, lineHeight: 19, flex: 1 },
  marketPrice: { fontSize: 16, fontWeight: "800" as const, marginTop: 4 },
});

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
import { Bell, PenSquare } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import KurdLoveHeader, { HeaderActionButton } from "@/components/KurdLoveHeader";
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
      style={[s.composer, { backgroundColor: colors.card, shadowColor: colors.shadowColor, borderColor: colors.cardBorder }]}
      activeOpacity={0.7}
      onPress={() => router.push("/create-post")}
    >
      <Image source={{ uri: currentUser.avatar }} style={[s.composerAvatar, { backgroundColor: colors.secondary }]} contentFit="cover" />
      <Text style={[s.composerPlaceholder, { color: colors.mutedForeground }]}>Hva skjer hos deg i dag?</Text>
      <View style={[s.composerButton, { backgroundColor: colors.primary }]}> 
        <PenSquare size={16} color={colors.primaryButtonText} />
      </View>
    </TouchableOpacity>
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
      base.map((item, index) => ({
        ...item,
        id: `${item.id}-${round}-${index}`,
      }))
    ).flat();
  }, [page]);

  const renderItem = useCallback(({ item }: { item: FeedItem }) => {
    if (item.type === "post") return <PostCard post={item.post} />;
    return null;
  }, []);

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
        ListHeaderComponent={StoriesRow}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={s.feedList}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => setRefreshing(false)}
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
  composer: { flexDirection: "row" },
  composerAvatar: { width: 36, height: 36, borderRadius: 18 },
  composerPlaceholder: { flex: 1 },
  composerButton: { width: 30, height: 30, borderRadius: 15 },
});
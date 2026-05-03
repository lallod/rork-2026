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
import { Search, PenSquare, Flame, TrendingUp, Calendar, Compass } from "lucide-react-native";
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
  | { type: "event"; id: string; event: (typeof mockEvents)[number] };

const currentCountry = "Iraq";
const currentCity = "Erbil";
const currentInterests = ["music", "culture", "architecture", "food", "heritage"];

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

function MomentumCard({ colors }: { colors: ThemeColors }) {
  return (
    <View style={[s.sectionCard, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]}>
      <View style={s.sectionHeader}>
        <Flame size={15} color={colors.accent} />
        <Text style={[s.sectionTitle, { color: colors.foreground }]}>Why this feed</Text>
      </View>
      <Text style={[s.momentumText, { color: colors.mutedForeground }]}>Local people first, then mutuals and shared interests. Event cards are woven in near the top of the queue.</Text>
    </View>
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
          <TouchableOpacity
            style={s.feedTab}
            activeOpacity={0.7}
            onPress={() => router.push("/(tabs)/(feed)/discover")}
          >
            <Compass size={13} color={colors.mutedForeground} />
            <Text style={[s.feedTabText, { color: colors.mutedForeground }]}>Discover</Text>
          </TouchableOpacity>
        </View>
      </View>
      <TouchableOpacity style={[s.searchButton, { backgroundColor: colors.secondary }]} activeOpacity={0.7}>
        <Search size={18} color={colors.primary} />
      </TouchableOpacity>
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
      const score = (post: Post) => (post.country === currentCountry ? 30 : 0) + (post.city === currentCity ? 10 : 0) + (post.relationship === "local" ? 20 : post.relationship === "mutual" ? 12 : 6) + post.mutualFollowers;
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
      if (index === 0 || index === 2) {
        const event = events.shift();
        if (event) base.push({ type: "event", id: `event-${event.id}-${index}`, event });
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
      const event = item.event;
      const isSoon = event.city === currentCity;
      return (
        <View style={[s.inlineEventCard, { backgroundColor: colors.card, borderColor: colors.cardBorder, shadowColor: colors.shadowColor }]}>
          <View style={[s.inlineEventThumbWrap, { backgroundColor: colors.secondary }]}>
            <Image source={{ uri: event.cover }} style={s.inlineEventThumb} contentFit="cover" transition={200} />
          </View>
          <View style={s.inlineEventBody}>
            <View style={s.inlineEventMetaRow}>
              <Calendar size={12} color={colors.warning} />
              <Text style={[s.inlineEventMeta, { color: colors.warning }]}>{isSoon ? "Nearby event soon" : "Next event in your network"}</Text>
            </View>
            <Text style={[s.inlineEventTitle, { color: colors.foreground }]} numberOfLines={1}>{event.title}</Text>
            <Text style={[s.inlineEventSubtext, { color: colors.mutedForeground }]} numberOfLines={1}>{event.city} · {event.date} · {event.time}</Text>
          </View>
        </View>
      );
    }
    return <PostCard post={item.post} index={index} />;
  }, []);

  const keyExtractor = useCallback((item: FeedItem) => item.id, []);

  const ListHeader = useCallback(() => (
    <View>
      <StoriesRow />
      <ComposerShortcut colors={colors} />
      <MomentumCard colors={colors} />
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
  momentumText: { fontSize: 12, lineHeight: 17 },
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
  inlineEventThumbWrap: { width: 96, minHeight: 96 },
  inlineEventThumb: { width: "100%", height: "100%" },
  inlineEventBody: { flex: 1, paddingHorizontal: 12, paddingVertical: 10, justifyContent: "center" },
  inlineEventMetaRow: { flexDirection: "row", alignItems: "center", gap: 5, marginBottom: 4 },
  inlineEventMeta: { fontSize: 11, fontWeight: "700" as const },
  inlineEventTitle: { fontSize: 14, fontWeight: "700" as const, marginBottom: 3 },
  inlineEventSubtext: { fontSize: 11 },
});

import React, { useCallback, useState } from "react";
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
import { Search, PenSquare, Flame, TrendingUp, Users, Calendar, Compass } from "lucide-react-native";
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

const TRENDING_TAGS = [
  { tag: "Kurdistan", count: "2.4k", hot: true },
  { tag: "Newroz", count: "1.8k", hot: true },
  { tag: "KurdishMusic", count: "956", hot: false },
  { tag: "Erbil", count: "743", hot: false },
  { tag: "KurdishFood", count: "621", hot: false },
];

const SUGGESTED_GROUPS = [
  { id: "g1", name: "Kurdish Artists", members: "2.1k", avatar: "https://images.unsplash.com/photo-1513364776144-60967b0f800f?w=200&h=200&fit=crop" },
  { id: "g2", name: "Newroz Planning", members: "856", avatar: "https://images.unsplash.com/photo-1533174072545-7a4b6ad7a6c3?w=200&h=200&fit=crop" },
];

const UPCOMING_EVENTS = [
  { id: "e1", title: "Kurdish Film Night", date: "Mar 8", location: "Oslo" },
  { id: "e2", title: "Newroz Celebration", date: "Mar 21", location: "Berlin" },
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

function QuickActions({ colors }: { colors: ThemeColors }) {
  return (
    <View style={s.quickActionsRow}>
      <TouchableOpacity style={[s.quickAction, { backgroundColor: colors.card }]} activeOpacity={0.7}>
        <View style={[s.quickActionIcon, { backgroundColor: colors.primary + "12" }]}>
          <TrendingUp size={15} color={colors.primary} />
        </View>
        <Text style={[s.quickActionLabel, { color: colors.foreground }]}>Trending</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[s.quickAction, { backgroundColor: colors.card }]} activeOpacity={0.7} onPress={() => router.push("/groups")}>
        <View style={[s.quickActionIcon, { backgroundColor: colors.info + "12" }]}>
          <Users size={15} color={colors.info} />
        </View>
        <Text style={[s.quickActionLabel, { color: colors.foreground }]}>Groups</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[s.quickAction, { backgroundColor: colors.card }]} activeOpacity={0.7} onPress={() => router.push("/events")}>
        <View style={[s.quickActionIcon, { backgroundColor: colors.warning + "12" }]}>
          <Calendar size={15} color={colors.warning} />
        </View>
        <Text style={[s.quickActionLabel, { color: colors.foreground }]}>Events</Text>
      </TouchableOpacity>
    </View>
  );
}

function TrendingSection({ colors }: { colors: ThemeColors }) {
  return (
    <View style={[s.sectionCard, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]}>
      <View style={s.sectionHeader}>
        <Flame size={15} color={colors.accent} />
        <Text style={[s.sectionTitle, { color: colors.foreground }]}>Trending Now</Text>
      </View>
      {TRENDING_TAGS.map((item) => (
        <TouchableOpacity key={item.tag} style={s.trendingItem} activeOpacity={0.7}>
          <View style={s.trendingLeft}>
            <Text style={[s.trendingTag, { color: colors.primary }]}>#{item.tag}</Text>
            <Text style={[s.trendingCount, { color: colors.mutedForeground }]}>{item.count} posts</Text>
          </View>
          {item.hot && (
            <View style={[s.hotBadge, { backgroundColor: colors.accent + "18" }]}>
              <Flame size={10} color={colors.accent} />
              <Text style={[s.hotText, { color: colors.accent }]}>Hot</Text>
            </View>
          )}
        </TouchableOpacity>
      ))}
    </View>
  );
}

function SuggestedGroupsSection({ colors }: { colors: ThemeColors }) {
  return (
    <View style={[s.sectionCard, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]}>
      <View style={s.sectionHeader}>
        <Users size={15} color={colors.info} />
        <Text style={[s.sectionTitle, { color: colors.foreground }]}>Suggested Groups</Text>
      </View>
      {SUGGESTED_GROUPS.map((group) => (
        <TouchableOpacity key={group.id} style={s.groupItem} activeOpacity={0.7}>
          <Image source={{ uri: group.avatar }} style={[s.groupAvatar, { backgroundColor: colors.secondary }]} contentFit="cover" />
          <View style={s.groupInfo}>
            <Text style={[s.groupName, { color: colors.foreground }]}>{group.name}</Text>
            <Text style={[s.groupMembers, { color: colors.mutedForeground }]}>{group.members} members</Text>
          </View>
          <TouchableOpacity style={[s.joinButton, { backgroundColor: colors.primary }]} activeOpacity={0.7}>
            <Text style={[s.joinButtonText, { color: colors.primaryButtonText }]}>Join</Text>
          </TouchableOpacity>
        </TouchableOpacity>
      ))}
    </View>
  );
}

function UpcomingEventsSection({ colors }: { colors: ThemeColors }) {
  return (
    <View style={[s.sectionCard, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]}>
      <View style={s.sectionHeader}>
        <Calendar size={15} color={colors.warning} />
        <Text style={[s.sectionTitle, { color: colors.foreground }]}>Upcoming Events</Text>
      </View>
      {UPCOMING_EVENTS.map((event) => (
        <TouchableOpacity key={event.id} style={s.eventItem} activeOpacity={0.7}>
          <View style={[s.eventDate, { backgroundColor: colors.warning + "12" }]}>
            <Text style={[s.eventDateText, { color: colors.warning }]}>{event.date.split(" ")[0]}</Text>
            <Text style={[s.eventDateNum, { color: colors.warning }]}>{event.date.split(" ")[1]}</Text>
          </View>
          <View style={s.eventInfo}>
            <Text style={[s.eventTitle, { color: colors.foreground }]}>{event.title}</Text>
            <Text style={[s.eventLocation, { color: colors.mutedForeground }]}>{event.location}</Text>
          </View>
          <TouchableOpacity style={[s.rsvpButton, { backgroundColor: colors.warning + "12" }]} activeOpacity={0.7}>
            <Text style={[s.rsvpText, { color: colors.warning }]}>RSVP</Text>
          </TouchableOpacity>
        </TouchableOpacity>
      ))}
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
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setTimeout(() => setRefreshing(false), 1500);
  }, []);

  const renderItem = useCallback(({ item, index }: { item: typeof mockPosts[0]; index: number }) => {
    return <PostCard post={item} index={index} />;
  }, []);

  const keyExtractor = useCallback((item: typeof mockPosts[0]) => item.id, []);

  const ListHeader = useCallback(() => (
    <View>
      <StoriesRow />
      <ComposerShortcut colors={colors} />
      <QuickActions colors={colors} />
    </View>
  ), [colors]);

  const ListFooter = useCallback(() => (
    <View style={s.footerSection}>
      <TrendingSection colors={colors} />
      <SuggestedGroupsSection colors={colors} />
      <UpcomingEventsSection colors={colors} />
      <View style={s.endMessage}>
        <Text style={[s.endText, { color: colors.foreground }]}>You{"'re"} all caught up!</Text>
        <Text style={[s.endSubtext, { color: colors.mutedForeground }]}>Check back later for new posts</Text>
      </View>
    </View>
  ), [colors]);

  return (
    <View style={[s.screen, { backgroundColor: colors.background }]}>
      <GlassHeader paddingTop={insets.top} colors={colors} />
      <FlatList
        data={mockPosts}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={ListHeader}
        ListFooterComponent={ListFooter}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={s.feedList}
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
  headerLeft: { flexDirection: "row", alignItems: "baseline" },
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
  logoText: { fontSize: 22, fontWeight: "800" as const, letterSpacing: -0.5 },
  logoAccent: { fontSize: 22, fontWeight: "800" as const, letterSpacing: -0.5 },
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
  quickActionsRow: {
    flexDirection: "row",
    paddingHorizontal: 16,
    gap: 8,
    marginBottom: 10,
  },
  quickAction: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 8,
    shadowColor: "rgba(76,25,76,0.06)",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 1,
    shadowRadius: 4,
    elevation: 1,
  },
  quickActionIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: "center",
    alignItems: "center",
  },
  quickActionLabel: { fontSize: 12, fontWeight: "600" as const },
  feedList: { paddingBottom: 100 },
  footerSection: { paddingHorizontal: 16, gap: 12 },
  sectionCard: {
    borderRadius: 20,
    padding: 16,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 12,
  },
  sectionTitle: { fontSize: 15, fontWeight: "700" as const },
  trendingItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
  },
  trendingLeft: { flex: 1 },
  trendingTag: { fontSize: 14, fontWeight: "600" as const },
  trendingCount: { fontSize: 11, marginTop: 1 },
  hotBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  hotText: { fontSize: 10, fontWeight: "700" as const },
  groupItem: { flexDirection: "row", alignItems: "center", paddingVertical: 8 },
  groupAvatar: { width: 40, height: 40, borderRadius: 20 },
  groupInfo: { flex: 1, marginLeft: 12 },
  groupName: { fontSize: 14, fontWeight: "600" as const },
  groupMembers: { fontSize: 11, marginTop: 1 },
  joinButton: { borderRadius: 20, paddingHorizontal: 16, paddingVertical: 7 },
  joinButtonText: { fontSize: 12, fontWeight: "700" as const },
  eventItem: { flexDirection: "row", alignItems: "center", paddingVertical: 8 },
  eventDate: {
    width: 44,
    height: 44,
    borderRadius: 14,
    justifyContent: "center",
    alignItems: "center",
  },
  eventDateText: { fontSize: 10, fontWeight: "600" as const, textTransform: "uppercase" as const },
  eventDateNum: { fontSize: 16, fontWeight: "800" as const },
  eventInfo: { flex: 1, marginLeft: 12 },
  eventTitle: { fontSize: 14, fontWeight: "600" as const },
  eventLocation: { fontSize: 11, marginTop: 1 },
  rsvpButton: { borderRadius: 20, paddingHorizontal: 14, paddingVertical: 7 },
  rsvpText: { fontSize: 12, fontWeight: "700" as const },
  endMessage: { alignItems: "center", paddingVertical: 20 },
  endText: { fontSize: 15, fontWeight: "600" as const },
  endSubtext: { fontSize: 13, marginTop: 4 },
});

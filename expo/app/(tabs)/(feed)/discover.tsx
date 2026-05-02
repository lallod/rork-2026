import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  FlatList,
  Dimensions,
  Platform,
} from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { BlurView } from "expo-blur";
import {
  Search, X, Flame, MapPin, Users, Calendar, Music, Utensils, Camera as CameraIcon,
  BookOpen, Dumbbell, Palette, BadgeCheck, Crown, Sparkles, Heart, TrendingUp, Compass, Newspaper,
} from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import { UserProfile } from "@/mocks/users";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const GRID_GAP = 8;
const GRID_ITEM_WIDTH = (SCREEN_WIDTH - 32 - GRID_GAP) / 2;

type CategoryKey = "all" | "nearby" | "new" | "popular" | "verified";

const CATEGORIES: { label: string; value: CategoryKey }[] = [
  { label: "All", value: "all" }, { label: "Nearby", value: "nearby" }, { label: "New", value: "new" }, { label: "Popular", value: "popular" }, { label: "Verified", value: "verified" },
];

const FEATURED_EVENTS = [
  { id: "fe1", title: "Kurdish Cultural Night", date: "Mar 8, 2026", location: "Oslo Cultural Center", image: "https://images.unsplash.com/photo-1533174072545-7a4b6ad7a6c3?w=600&h=400&fit=crop", attendees: 124 },
  { id: "fe2", title: "Newroz Festival 2026", date: "Mar 21, 2026", location: "Berlin Tempelhof", image: "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=600&h=400&fit=crop", attendees: 892 },
];

const FEATURED_GROUPS = [
  { id: "fg1", name: "Kurdish Artists Worldwide", members: "2.1k", avatar: "https://images.unsplash.com/photo-1513364776144-60967b0f800f?w=200&h=200&fit=crop", description: "A space for Kurdish artists to share and connect" },
  { id: "fg2", name: "Kurdish Cuisine Hub", members: "1.4k", avatar: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=200&h=200&fit=crop", description: "Share recipes, restaurants, and food stories" },
  { id: "fg3", name: "Kurds in Scandinavia", members: "3.2k", avatar: "https://images.unsplash.com/photo-1507272931001-fc06c17e4f43?w=200&h=200&fit=crop", description: "Community for Kurds living in Nordic countries" },
];

function PersonCard({ profile }: { profile: UserProfile }) {
  const { colors } = useTheme();
  const infoBg = colors.isDark ? "rgba(26,26,34,0.8)" : "rgba(76,25,76,0.7)";
  return (
    <TouchableOpacity style={[styles.personCard, { backgroundColor: colors.card }]} activeOpacity={0.8} onPress={() => router.push({ pathname: "/user-profile", params: { userId: profile.id, source: "discover" } })}>
      <Image source={{ uri: profile.photos[0] }} style={[styles.personImage, { backgroundColor: colors.secondary }]} contentFit="cover" transition={200} />
      <LinearGradient
        colors={["transparent", "transparent", colors.isDark ? "rgba(15,15,20,0.85)" : "rgba(47,29,46,0.8)"]}
        locations={[0, 0.4, 1]}
        style={styles.personGradient}
      >
        <View style={styles.personBadges}>
          {profile.online && <View style={[styles.onlineDot, { backgroundColor: colors.onlineGreen }]} />}
          {profile.verified && <BadgeCheck size={13} color="#FFFFFF" />}
          {profile.premium && <Crown size={12} color={colors.gold} />}
        </View>
        <View style={[styles.personInfo, { backgroundColor: infoBg }]}>
          <Text style={styles.personName} numberOfLines={1}>{profile.name.split(" ")[0]}, {profile.age}</Text>
          <View style={styles.personLocationRow}>
            <MapPin size={9} color={colors.accent} />
            <Text style={styles.personLocation} numberOfLines={1}>{profile.distance}</Text>
          </View>
          <View style={styles.personCompatRow}>
            <Sparkles size={9} color={colors.accent} />
            <Text style={[styles.personCompat, { color: colors.accent }]}>{profile.compatibility}%</Text>
          </View>
        </View>
      </LinearGradient>
    </TouchableOpacity>
  );
}

export default function DiscoverScreen() {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<CategoryKey>("all");
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { profiles } = useAppData();

  const INTEREST_CATEGORIES = React.useMemo(() => [
    { id: "music", label: "Music", icon: Music, color: "#8B7BAF" },
    { id: "food", label: "Food", icon: Utensils, color: colors.warning },
    { id: "photo", label: "Photography", icon: CameraIcon, color: colors.info },
    { id: "books", label: "Books", icon: BookOpen, color: colors.success },
    { id: "fitness", label: "Fitness", icon: Dumbbell, color: colors.primary },
    { id: "art", label: "Art", icon: Palette, color: colors.accent },
  ], [colors]);

  const trendingPeople = profiles.slice(0, 3);

  const filteredProfiles = profiles.filter((profile) => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const matchesSearch = !normalizedQuery || profile.name.toLowerCase().includes(normalizedQuery) || profile.interests.some((interest) => interest.toLowerCase().includes(normalizedQuery)) || profile.location.toLowerCase().includes(normalizedQuery);

    const distanceValue = Number.parseInt(profile.distance, 10);
    const isNearby = Number.isFinite(distanceValue) && distanceValue <= 50;
    const isPopular = profile.compatibility >= 90 || profile.premium;
    const isNew = profile.lastActive === "Now" || profile.lastActive.includes("m ago");

    const matchesCategory = activeCategory === "all"
      || (activeCategory === "nearby" && isNearby)
      || (activeCategory === "new" && isNew)
      || (activeCategory === "popular" && isPopular)
      || (activeCategory === "verified" && profile.verified);

    return matchesSearch && matchesCategory;
  });

  const renderHeader = useCallback(() => (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.interestScroll}>
        {INTEREST_CATEGORIES.map((cat) => (
          <TouchableOpacity key={cat.id} style={[styles.interestPill, { backgroundColor: colors.card }]} activeOpacity={0.7}>
            <View style={[styles.interestIcon, { backgroundColor: cat.color + "14" }]}>
              <cat.icon size={15} color={cat.color} />
            </View>
            <Text style={[styles.interestLabel, { color: colors.foreground }]}>{cat.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <View style={styles.trendingSection}>
        <View style={styles.sectionHeaderRow}>
          <Flame size={15} color={colors.accent} />
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Trending Profiles</Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.trendingScroll}>
          {trendingPeople.map((profile) => (
            <TouchableOpacity key={profile.id} style={[styles.trendingCard, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]} activeOpacity={0.8} onPress={() => router.push({ pathname: "/user-profile", params: { userId: profile.id, source: "discover" } })}>
              <Image source={{ uri: profile.avatar }} style={[styles.trendingAvatar, { backgroundColor: colors.secondary }]} contentFit="cover" transition={200} />
              <View style={styles.trendingInfo}>
                <View style={styles.trendingNameRow}>
                  <Text style={[styles.trendingName, { color: colors.foreground }]}>{profile.name.split(" ")[0]}</Text>
                  {profile.verified && <BadgeCheck size={12} color={colors.info} />}
                </View>
                <Text style={[styles.trendingDetail, { color: colors.mutedForeground }]}>{profile.occupation}</Text>
                <View style={[styles.trendingCompatBadge, { backgroundColor: colors.accent + "14" }]}>
                  <Heart size={10} color={colors.accent} fill={colors.accent} />
                  <Text style={[styles.trendingCompatText, { color: colors.accent }]}>{profile.compatibility}% match</Text>
                </View>
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <View style={styles.eventsSection}>
        <View style={styles.sectionHeaderRow}>
          <Calendar size={15} color={colors.warning} />
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Featured Events</Text>
          <TouchableOpacity activeOpacity={0.7} onPress={() => router.push("/events")}>
            <Text style={[styles.seeAll, { color: colors.primary }]}>See All</Text>
          </TouchableOpacity>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.eventsScroll}>
          {FEATURED_EVENTS.map((event) => (
            <TouchableOpacity key={event.id} style={[styles.eventCard, { backgroundColor: colors.card }]} activeOpacity={0.8}>
              <Image source={{ uri: event.image }} style={[styles.eventImage, { backgroundColor: colors.secondary }]} contentFit="cover" transition={200} />
              <View style={styles.eventOverlay}>
                <Text style={styles.eventTitle}>{event.title}</Text>
                <Text style={styles.eventMeta}>{event.date} · {event.location}</Text>
                <View style={styles.eventAttendeesRow}>
                  <Users size={11} color={colors.accent} />
                  <Text style={[styles.eventAttendees, { color: colors.accent }]}>{event.attendees} attending</Text>
                </View>
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <View style={styles.groupsSection}>
        <View style={styles.sectionHeaderRow}>
          <Users size={15} color={colors.info} />
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Popular Groups</Text>
          <TouchableOpacity activeOpacity={0.7} onPress={() => router.push("/groups")}>
            <Text style={[styles.seeAll, { color: colors.primary }]}>See All</Text>
          </TouchableOpacity>
        </View>
        {FEATURED_GROUPS.map((group) => (
          <TouchableOpacity key={group.id} style={[styles.groupCard, { backgroundColor: colors.card }]} activeOpacity={0.7}>
            <Image source={{ uri: group.avatar }} style={[styles.groupAvatar, { backgroundColor: colors.secondary }]} contentFit="cover" transition={200} />
            <View style={styles.groupInfo}>
              <Text style={[styles.groupName, { color: colors.foreground }]}>{group.name}</Text>
              <Text style={[styles.groupDesc, { color: colors.textSecondary }]} numberOfLines={1}>{group.description}</Text>
              <Text style={[styles.groupMembers, { color: colors.mutedForeground }]}>{group.members} members</Text>
            </View>
            <TouchableOpacity style={[styles.joinBtn, { backgroundColor: colors.primary }]} activeOpacity={0.7}>
              <Text style={[styles.joinBtnText, { color: colors.primaryButtonText }]}>Join</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.peopleSectionHeader}>
        <TrendingUp size={15} color={colors.primary} />
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>People to Meet</Text>
      </View>
    </View>
  ), [colors, INTEREST_CATEGORIES, trendingPeople]);

  const renderPerson = useCallback(({ item }: { item: UserProfile }) => <PersonCard profile={item} />, []);
  const keyExtractor = useCallback((item: UserProfile) => item.id, []);

  function HeaderContent() {
    return (
      <>
        <View style={styles.headerLeft}>
          <View style={[styles.logoBadge, { backgroundColor: colors.primary + "1A" }]}>
            <Compass size={14} color={colors.primary} />
            <Text style={[styles.logoBadgeText, { color: colors.primary }]}>KurdLove</Text>
          </View>
        </View>
        <View style={styles.headerCenter}>
          <View style={[styles.feedTabsWrap, { backgroundColor: colors.secondary }]}>
            <TouchableOpacity style={styles.feedTab} activeOpacity={0.7} onPress={() => router.push("/(tabs)/(feed)")}>
              <Newspaper size={13} color={colors.mutedForeground} />
              <Text style={[styles.feedTabText, { color: colors.mutedForeground }]}>Feed</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.feedTabActive, { backgroundColor: colors.primary }]} activeOpacity={0.7}>
              <Compass size={13} color={colors.primaryButtonText} />
              <Text style={[styles.feedTabTextActive, { color: colors.primaryButtonText }]}>Discover</Text>
            </TouchableOpacity>
          </View>
        </View>
        <View style={styles.headerSpacer} />
      </>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {Platform.OS === "web" ? (
        <View style={[styles.customHeader, { paddingTop: insets.top + 4, backgroundColor: colors.glass }]}>
          <HeaderContent />
        </View>
      ) : (
        <BlurView tint={colors.blurTint} intensity={60} style={[styles.customHeader, { paddingTop: insets.top + 4 }]}>
          <HeaderContent />
        </BlurView>
      )}

      <View style={styles.searchContainer}>
        <View style={[styles.searchBar, { backgroundColor: colors.card }]}>
          <Search size={17} color={colors.mutedForeground} />
          <TextInput style={[styles.searchInput, { color: colors.foreground }]} placeholder="Search people, groups, events..." placeholderTextColor={colors.mutedForeground} value={searchQuery} onChangeText={setSearchQuery} />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery("")} activeOpacity={0.6}>
              <X size={17} color={colors.mutedForeground} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <View style={styles.categoryRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryScroll}>
          {CATEGORIES.map((cat) => (
            <TouchableOpacity key={cat.value} style={[styles.categoryChip, { backgroundColor: colors.card }, activeCategory === cat.value && { backgroundColor: colors.primary }]} onPress={() => setActiveCategory(cat.value)} activeOpacity={0.7}>
              <Text style={[styles.categoryText, { color: colors.mutedForeground }, activeCategory === cat.value && { color: colors.primaryButtonText }]}>{cat.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <FlatList
        data={filteredProfiles}
        renderItem={renderPerson}
        keyExtractor={keyExtractor}
        numColumns={2}
        columnWrapperStyle={styles.gridRow}
        ListHeaderComponent={renderHeader}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Search size={40} color={colors.border} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No results found</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>Try adjusting your search or filters</Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  customHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 8, zIndex: 10 },
  headerLeft: { flexDirection: "row", alignItems: "center" },
  logoBadge: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 7 },
  logoBadgeText: { fontSize: 12, fontWeight: "700" as const, letterSpacing: 0.1 },
  headerCenter: { flex: 1, alignItems: "center", marginHorizontal: 12 },
  feedTabsWrap: { flexDirection: "row", borderRadius: 24, padding: 3 },
  feedTab: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 21 },
  feedTabActive: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 21 },
  feedTabText: { fontSize: 12, fontWeight: "600" as const },
  feedTabTextActive: { fontSize: 12, fontWeight: "700" as const },
  headerSpacer: { width: 36 },
  searchContainer: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 6 },
  searchBar: { flexDirection: "row", alignItems: "center", borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10, gap: 8 },
  searchInput: { flex: 1, fontSize: 14 },
  categoryRow: { paddingBottom: 6 },
  categoryScroll: { paddingHorizontal: 16, gap: 6 },
  categoryChip: { paddingHorizontal: 16, paddingVertical: 7, borderRadius: 20 },
  categoryText: { fontSize: 13, fontWeight: "600" as const },
  listContent: { paddingBottom: 120 },
  interestScroll: { paddingHorizontal: 16, paddingBottom: 10, gap: 8 },
  interestPill: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10 },
  interestIcon: { width: 30, height: 30, borderRadius: 15, justifyContent: "center", alignItems: "center" },
  interestLabel: { fontSize: 13, fontWeight: "600" as const },
  trendingSection: { marginBottom: 14 },
  trendingScroll: { paddingHorizontal: 16, gap: 10 },
  trendingCard: { flexDirection: "row", alignItems: "center", borderRadius: 18, padding: 12, width: SCREEN_WIDTH * 0.65, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 10, elevation: 2 },
  trendingAvatar: { width: 48, height: 48, borderRadius: 24 },
  trendingInfo: { flex: 1, marginLeft: 12 },
  trendingNameRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  trendingName: { fontSize: 14, fontWeight: "700" as const },
  trendingDetail: { fontSize: 12, marginTop: 1 },
  trendingCompatBadge: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, alignSelf: "flex-start" },
  trendingCompatText: { fontSize: 10, fontWeight: "700" as const },
  eventsSection: { marginBottom: 14 },
  sectionHeaderRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16, marginBottom: 10 },
  sectionTitle: { fontSize: 15, fontWeight: "700" as const, flex: 1 },
  seeAll: { fontSize: 13, fontWeight: "600" as const },
  eventsScroll: { paddingHorizontal: 16, gap: 12 },
  eventCard: { width: SCREEN_WIDTH * 0.72, height: 150, borderRadius: 20, overflow: "hidden" },
  eventImage: { width: "100%", height: "100%" },
  eventOverlay: { position: "absolute", bottom: 0, left: 0, right: 0, padding: 12, backgroundColor: "rgba(76,25,76,0.7)" },
  eventTitle: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" as const },
  eventMeta: { color: "rgba(255,255,255,0.75)", fontSize: 11, marginTop: 2 },
  eventAttendeesRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 3 },
  eventAttendees: { fontSize: 11, fontWeight: "600" as const },
  groupsSection: { paddingHorizontal: 16, marginBottom: 14 },
  groupCard: { flexDirection: "row", alignItems: "center", borderRadius: 18, padding: 12, marginBottom: 8 },
  groupAvatar: { width: 44, height: 44, borderRadius: 22 },
  groupInfo: { flex: 1, marginLeft: 12 },
  groupName: { fontSize: 14, fontWeight: "700" as const },
  groupDesc: { fontSize: 12, marginTop: 1 },
  groupMembers: { fontSize: 11, marginTop: 2 },
  joinBtn: { borderRadius: 20, paddingHorizontal: 16, paddingVertical: 7 },
  joinBtnText: { fontSize: 12, fontWeight: "700" as const },
  peopleSectionHeader: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16, marginBottom: 10 },
  gridRow: { paddingHorizontal: 16, gap: GRID_GAP, marginBottom: GRID_GAP },
  personCard: { width: GRID_ITEM_WIDTH, height: GRID_ITEM_WIDTH * 1.3, borderRadius: 20, overflow: "hidden" },
  personImage: { width: "100%", height: "100%" },
  personGradient: { position: "absolute", bottom: 0, left: 0, right: 0, top: 0, justifyContent: "space-between", padding: 10 },
  personBadges: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-end" },
  onlineDot: { width: 8, height: 8, borderRadius: 4, borderWidth: 1.5, borderColor: "rgba(255,255,255,0.6)" },
  personInfo: { borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6 },
  personName: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" as const },
  personLocationRow: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 1 },
  personLocation: { color: "rgba(255,255,255,0.8)", fontSize: 10 },
  personCompatRow: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 2 },
  personCompat: { fontSize: 10, fontWeight: "700" as const },
  emptyState: { alignItems: "center", paddingTop: 40, paddingHorizontal: 32 },
  emptyTitle: { fontSize: 18, fontWeight: "700" as const, marginTop: 16 },
  emptySubtitle: { fontSize: 14, textAlign: "center", marginTop: 6 },
});

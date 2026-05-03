import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Dimensions,
  Platform,
} from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { BlurView } from "expo-blur";
import {
  Search, X, Users, Calendar, Flame, MapPin, Music, Utensils,
  Camera as CameraIcon, Dumbbell, Palette, BookOpen, Newspaper,
  BadgeCheck, Heart, Sparkles, Crown, Compass,
} from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

const FEATURED_EVENTS = [
  { id: "fe1", title: "Kurdish Cultural Night", date: "Mar 8, 2026", location: "Oslo Cultural Center", image: "https://images.unsplash.com/photo-1533174072545-7a4b6ad7a6c3?w=600&h=400&fit=crop", attendees: 124 },
  { id: "fe2", title: "Newroz Festival 2026", date: "Mar 21, 2026", location: "Berlin Tempelhof", image: "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=600&h=400&fit=crop", attendees: 892 },
];

const FEATURED_GROUPS = [
  { id: "fg1", name: "Kurdish Artists Worldwide", members: "2.1k", avatar: "https://images.unsplash.com/photo-1513364776144-60967b0f800f?w=200&h=200&fit=crop", description: "Share and connect" },
  { id: "fg2", name: "Kurdish Cuisine Hub", members: "1.4k", avatar: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=200&h=200&fit=crop", description: "Food & recipes" },
  { id: "fg3", name: "Kurds in Scandinavia", members: "3.2k", avatar: "https://images.unsplash.com/photo-1507272931001-fc06c17e4f43?w=200&h=200&fit=crop", description: "Nordic community" },
];

export default function DiscoverScreen() {
  const [searchQuery, setSearchQuery] = useState("");
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { profiles } = useAppData();
  const topInset = Platform.OS === "web" ? 67 : insets.top;

  const NAV_TILES = [
    { label: "People", icon: Heart, color: colors.primary, bg: colors.primary + "18", route: null, subLabel: "Find matches" },
    { label: "Events", icon: Calendar, color: colors.warning, bg: colors.warning + "18", route: "/events", subLabel: "What's on" },
    { label: "Groups", icon: Users, color: colors.info, bg: colors.info + "18", route: "/groups", subLabel: "Communities" },
    { label: "Nearby", icon: MapPin, color: colors.success, bg: colors.success + "18", route: null, subLabel: "Around you" },
    { label: "Trending", icon: Flame, color: colors.accent, bg: colors.accent + "18", route: null, subLabel: "Hot now" },
    { label: "Premium", icon: Crown, color: colors.gold, bg: colors.gold + "18", route: "/premium", subLabel: "Unlock all" },
  ];

  const INTEREST_TILES = [
    { label: "Music", icon: Music, color: "#8B7BAF" },
    { label: "Food", icon: Utensils, color: colors.warning },
    { label: "Photo", icon: CameraIcon, color: colors.info },
    { label: "Books", icon: BookOpen, color: colors.success },
    { label: "Fitness", icon: Dumbbell, color: colors.primary },
    { label: "Art", icon: Palette, color: colors.accent },
  ];

  const trendingPeople = profiles.slice(0, 4);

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
        <View style={[styles.customHeader, { paddingTop: topInset + 4, backgroundColor: colors.glass }]}>
          <HeaderContent />
        </View>
      ) : (
        <BlurView tint={colors.blurTint} intensity={60} style={[styles.customHeader, { paddingTop: topInset + 4 }]}>
          <HeaderContent />
        </BlurView>
      )}

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <View style={[styles.searchContainer]}>
          <View style={[styles.searchBar, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]}>
            <Search size={17} color={colors.mutedForeground} />
            <TextInput
              style={[styles.searchInput, { color: colors.foreground }]}
              placeholder="Search people, groups, events..."
              placeholderTextColor={colors.mutedForeground}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery("")} activeOpacity={0.6}>
                <X size={17} color={colors.mutedForeground} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Explore</Text>
          <View style={styles.navGrid}>
            {NAV_TILES.map((tile) => (
              <TouchableOpacity
                key={tile.label}
                style={[styles.navTile, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]}
                activeOpacity={0.75}
                onPress={() => tile.route ? router.push(tile.route as any) : undefined}
              >
                <View style={[styles.navTileIcon, { backgroundColor: tile.bg }]}>
                  <tile.icon size={28} color={tile.color} />
                </View>
                <Text style={[styles.navTileLabel, { color: colors.foreground }]}>{tile.label}</Text>
                <Text style={[styles.navTileSub, { color: colors.mutedForeground }]}>{tile.subLabel}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Browse by Interest</Text>
          <View style={styles.interestGrid}>
            {INTEREST_TILES.map((item) => (
              <TouchableOpacity
                key={item.label}
                style={[styles.interestTile, { backgroundColor: item.color + "14", borderColor: item.color + "30" }]}
                activeOpacity={0.7}
              >
                <item.icon size={22} color={item.color} />
                <Text style={[styles.interestLabel, { color: item.color }]}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionRow}>
            <Flame size={16} color={colors.accent} />
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Trending People</Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.trendingScroll}>
            {trendingPeople.map((profile) => (
              <TouchableOpacity
                key={profile.id}
                style={[styles.personCard, { shadowColor: colors.shadowColor }]}
                activeOpacity={0.85}
                onPress={() => router.push({ pathname: "/user-profile", params: { userId: profile.id, source: "discover" } })}
              >
                <Image source={{ uri: profile.photos[0] }} style={styles.personImage} contentFit="cover" transition={200} />
                <LinearGradient
                  colors={["transparent", "rgba(30,10,30,0.85)"]}
                  style={styles.personGradient}
                >
                  {profile.premium && (
                    <View style={styles.crownBadge}>
                      <Crown size={11} color={colors.gold} />
                    </View>
                  )}
                  <View style={styles.personInfo}>
                    <View style={styles.personNameRow}>
                      <Text style={styles.personName} numberOfLines={1}>{profile.name.split(" ")[0]}, {profile.age}</Text>
                      {profile.verified && <BadgeCheck size={12} color="#fff" />}
                    </View>
                    <View style={styles.personCompatRow}>
                      <Sparkles size={9} color={colors.accent} />
                      <Text style={[styles.personCompat, { color: colors.accent }]}>{profile.compatibility}% match</Text>
                    </View>
                  </View>
                </LinearGradient>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionRow}>
            <Calendar size={16} color={colors.warning} />
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Featured Events</Text>
            <TouchableOpacity onPress={() => router.push("/events")} activeOpacity={0.7} style={styles.seeAllBtn}>
              <Text style={[styles.seeAll, { color: colors.primary }]}>See all</Text>
            </TouchableOpacity>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.eventsScroll}>
            {FEATURED_EVENTS.map((event) => (
              <TouchableOpacity key={event.id} style={styles.eventCard} activeOpacity={0.85}>
                <Image source={{ uri: event.image }} style={styles.eventImage} contentFit="cover" transition={200} />
                <LinearGradient colors={["transparent", "rgba(30,10,30,0.9)"]} style={styles.eventGradient}>
                  <Text style={styles.eventTitle} numberOfLines={2}>{event.title}</Text>
                  <Text style={styles.eventMeta}>{event.date}</Text>
                  <View style={styles.eventRow}>
                    <MapPin size={10} color="rgba(255,255,255,0.7)" />
                    <Text style={styles.eventLocation} numberOfLines={1}>{event.location}</Text>
                  </View>
                  <View style={styles.eventRow}>
                    <Users size={10} color={colors.accent} />
                    <Text style={[styles.eventAttendees, { color: colors.accent }]}>{event.attendees} attending</Text>
                  </View>
                </LinearGradient>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionRow}>
            <Users size={16} color={colors.info} />
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Popular Groups</Text>
            <TouchableOpacity onPress={() => router.push("/groups")} activeOpacity={0.7} style={styles.seeAllBtn}>
              <Text style={[styles.seeAll, { color: colors.primary }]}>See all</Text>
            </TouchableOpacity>
          </View>
          {FEATURED_GROUPS.map((group) => (
            <TouchableOpacity
              key={group.id}
              style={[styles.groupCard, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]}
              activeOpacity={0.75}
            >
              <Image source={{ uri: group.avatar }} style={[styles.groupAvatar, { backgroundColor: colors.secondary }]} contentFit="cover" transition={200} />
              <View style={styles.groupInfo}>
                <Text style={[styles.groupName, { color: colors.foreground }]} numberOfLines={1}>{group.name}</Text>
                <Text style={[styles.groupDesc, { color: colors.mutedForeground }]} numberOfLines={1}>{group.description}</Text>
                <View style={styles.groupMeta}>
                  <Users size={11} color={colors.mutedForeground} />
                  <Text style={[styles.groupMembers, { color: colors.mutedForeground }]}>{group.members} members</Text>
                </View>
              </View>
              <TouchableOpacity style={[styles.joinBtn, { backgroundColor: colors.primary }]} activeOpacity={0.7}>
                <Text style={[styles.joinBtnText, { color: colors.primaryButtonText }]}>Join</Text>
              </TouchableOpacity>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.bottomSpacer} />
      </ScrollView>
    </View>
  );
}

const TILE_SIZE = (SCREEN_WIDTH - 32 - 12) / 3;
const PERSON_CARD_W = SCREEN_WIDTH * 0.44;

const styles = StyleSheet.create({
  screen: { flex: 1 },
  customHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 8, zIndex: 10 },
  headerLeft: { flexDirection: "row", alignItems: "center" },
  logoBadge: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 7 },
  logoBadgeText: { fontSize: 12, fontWeight: "700" as const },
  headerCenter: { flex: 1, alignItems: "center", marginHorizontal: 12 },
  feedTabsWrap: { flexDirection: "row", borderRadius: 24, padding: 3 },
  feedTab: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 21 },
  feedTabActive: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 21 },
  feedTabText: { fontSize: 12, fontWeight: "600" as const },
  feedTabTextActive: { fontSize: 12, fontWeight: "700" as const },
  headerSpacer: { width: 76 },
  scrollContent: { paddingBottom: 40 },
  searchContainer: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  searchBar: { flexDirection: "row", alignItems: "center", borderRadius: 22, paddingHorizontal: 14, paddingVertical: 11, gap: 8, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 2 },
  searchInput: { flex: 1, fontSize: 14 },
  section: { paddingHorizontal: 16, paddingTop: 20 },
  sectionRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 12 },
  sectionTitle: { fontSize: 16, fontWeight: "700" as const, flex: 1 },
  seeAllBtn: { paddingVertical: 2 },
  seeAll: { fontSize: 13, fontWeight: "600" as const },
  navGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  navTile: {
    width: TILE_SIZE,
    borderRadius: 20,
    padding: 14,
    alignItems: "center",
    gap: 6,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
    elevation: 2,
  },
  navTileIcon: { width: 56, height: 56, borderRadius: 18, justifyContent: "center", alignItems: "center" },
  navTileLabel: { fontSize: 13, fontWeight: "700" as const, textAlign: "center" as const },
  navTileSub: { fontSize: 11, textAlign: "center" as const },
  interestGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  interestTile: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
  },
  interestLabel: { fontSize: 13, fontWeight: "600" as const },
  trendingScroll: { gap: 10 },
  personCard: { width: PERSON_CARD_W, height: PERSON_CARD_W * 1.35, borderRadius: 22, overflow: "hidden", shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.1, shadowRadius: 10, elevation: 3 },
  personImage: { width: "100%", height: "100%" },
  personGradient: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, justifyContent: "flex-end", padding: 12 },
  crownBadge: { position: "absolute", top: 10, right: 10, backgroundColor: "rgba(0,0,0,0.4)", borderRadius: 10, padding: 4 },
  personInfo: {},
  personNameRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  personName: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" as const },
  personCompatRow: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 3 },
  personCompat: { fontSize: 11, fontWeight: "600" as const },
  eventsScroll: { gap: 12 },
  eventCard: { width: SCREEN_WIDTH * 0.7, height: 180, borderRadius: 22, overflow: "hidden" },
  eventImage: { width: "100%", height: "100%" },
  eventGradient: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, justifyContent: "flex-end", padding: 14 },
  eventTitle: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" as const, marginBottom: 4 },
  eventMeta: { color: "rgba(255,255,255,0.7)", fontSize: 11, marginBottom: 3 },
  eventRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
  eventLocation: { color: "rgba(255,255,255,0.7)", fontSize: 11, flex: 1 },
  eventAttendees: { fontSize: 11, fontWeight: "600" as const },
  groupCard: { flexDirection: "row", alignItems: "center", borderRadius: 18, padding: 14, marginBottom: 10, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 2 },
  groupAvatar: { width: 52, height: 52, borderRadius: 16 },
  groupInfo: { flex: 1, marginLeft: 12 },
  groupName: { fontSize: 14, fontWeight: "700" as const },
  groupDesc: { fontSize: 12, marginTop: 2 },
  groupMeta: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  groupMembers: { fontSize: 11 },
  joinBtn: { borderRadius: 20, paddingHorizontal: 18, paddingVertical: 9 },
  joinBtnText: { fontSize: 13, fontWeight: "700" as const },
  bottomSpacer: { height: 60 },
});

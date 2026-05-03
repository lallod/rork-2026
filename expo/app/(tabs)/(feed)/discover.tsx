import React, { useMemo, useState } from "react";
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
  Search,
  X,
  Calendar,
  Flame,
  MapPin,
  Music,
  Utensils,
  Camera as CameraIcon,
  Dumbbell,
  Palette,
  BookOpen,
  Newspaper,
  Heart,
  Crown,
  Compass,
  Globe,
  BadgeInfo,
} from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

const FEATURED_EVENTS = [
  { id: "fe1", title: "Kurdish Cultural Night", date: "Mar 8, 2026", location: "Oslo Cultural Center", image: "https://images.unsplash.com/photo-1533174072545-7a4b6ad7a6c3?w=600&h=400&fit=crop", attendees: 124 },
  { id: "fe2", title: "Newroz Festival 2026", date: "Mar 21, 2026", location: "Berlin Tempelhof", image: "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=600&h=400&fit=crop", attendees: 892 },
];

const COUNTRY_OPTIONS = ["All", "Norway", "Germany", "Sweden", "UK", "Turkey", "Iraq", "France", "Canada", "USA", "Australia"];
const CITY_OPTIONS = ["All", "Oslo", "Erbil", "Duhok", "Sulaymaniyah", "Berlin", "London", "Stockholm", "Toronto", "Paris", "Istanbul"];
const DISTANCE_OPTIONS = ["5 km", "15 km", "30 km", "50 km", "100 km", "Anywhere"];
const TRAIT_LABELS = ["All profile data", "Verified", "Online", "With photos", "Premium", "Language", "Region", "Hometown", "Occupation", "Interests", "Religion", "Goal"];

function getCountryFromLocation(location: string) {
  const parts = location.split(",").map((part) => part.trim());
  return parts[parts.length - 1] ?? location;
}

export default function DiscoverScreen() {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCountry, setSelectedCountry] = useState("All");
  const [selectedCity, setSelectedCity] = useState("All");
  const [selectedDistance, setSelectedDistance] = useState("Anywhere");
  const [selectedTrait, setSelectedTrait] = useState("All profile data");
  const [showNearMe, setShowNearMe] = useState(false);
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { profiles } = useAppData();
  const topInset = insets.top;

  const NAV_TILES = [
    { label: "People", icon: Heart, color: colors.primary, bg: colors.primary + "18", route: null, subLabel: "Find matches" },
    { label: "Events", icon: Calendar, color: colors.warning, bg: colors.warning + "18", route: "/events", subLabel: "What's on" },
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

  const filteredProfiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return profiles.filter((profile) => {
      const profileCountry = getCountryFromLocation(profile.location);
      const profileCity = profile.location.split(",")[0]?.trim() ?? profile.location;
      const haystack = [
        profile.name,
        profile.location,
        profile.region,
        profile.hometown ?? "",
        profile.bio,
        profile.occupation,
        profile.education,
        profile.zodiacSign ?? "",
        profile.personalityType ?? "",
        profile.dating.lookingFor,
        profile.dating.relationshipStatus,
        profile.dating.religion,
        profile.dating.loveLanguage,
        profile.kurdishCulture.dialect,
        profile.kurdishCulture.traditionalDance.join(" "),
        profile.kurdishCulture.favoriteKurdishFood.join(" "),
        profile.kurdishCulture.favoriteKurdishMusic.join(" "),
        profile.kurdishCulture.kurdishValues.join(" "),
        profile.kurdishCulture.otherLanguages.join(" "),
        profile.interests.join(" "),
      ].join(" ").toLowerCase();

      const matchesSearch = !q || haystack.includes(q);
      const matchesCountry = selectedCountry === "All" || profileCountry === selectedCountry;
      const matchesCity = selectedCity === "All" || profileCity === selectedCity || (profile.hometown ?? "").toLowerCase().includes(selectedCity.toLowerCase());
      const matchesDistance = selectedDistance === "Anywhere" || (() => {
        const distance = Number.parseInt(profile.distance.replace(/[^0-9]/g, ""), 10);
        const max = Number.parseInt(selectedDistance, 10);
        return Number.isFinite(distance) && Number.isFinite(max) ? distance <= max : true;
      })();
      const matchesNearMe = !showNearMe || profile.distance === "0 km" || profile.distance === "3 km" || profile.distance === "1 km" || profile.distance === "5 km" || profile.distance === "10 km";
      const matchesTrait = selectedTrait === "All profile data" || (
        (selectedTrait === "Verified" && profile.verified) ||
        (selectedTrait === "Online" && profile.online) ||
        (selectedTrait === "With photos" && profile.photos.length > 0) ||
        (selectedTrait === "Premium" && profile.premium) ||
        (selectedTrait === "Language" && profile.kurdishCulture.otherLanguages.length > 0) ||
        (selectedTrait === "Region" && Boolean(profile.region)) ||
        (selectedTrait === "Hometown" && Boolean(profile.hometown)) ||
        (selectedTrait === "Occupation" && Boolean(profile.occupation)) ||
        (selectedTrait === "Interests" && profile.interests.length > 0) ||
        (selectedTrait === "Religion" && Boolean(profile.dating.religion)) ||
        (selectedTrait === "Goal" && Boolean(profile.dating.lookingFor))
      );

      return matchesSearch && matchesCountry && matchesCity && matchesDistance && matchesNearMe && matchesTrait;
    });
  }, [profiles, searchQuery, selectedCountry, selectedCity, selectedDistance, selectedTrait, showNearMe]);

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
        <View style={styles.searchContainer}>
          <View style={[styles.searchBar, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]}> 
            <Search size={17} color={colors.mutedForeground} />
            <TextInput
              style={[styles.searchInput, { color: colors.foreground }]}
              placeholder="Search people, cities, countries, interests..."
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
            <Heart size={16} color={colors.accent} />
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Discovery filters</Text>
          </View>
          <Text style={[styles.helperText, { color: colors.mutedForeground }]}>Use these to narrow people by distance, country, city, and any profile detail we already have.</Text>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionRow}>
            <MapPin size={16} color={colors.success} />
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Quick distance</Text>
          </View>
          <View style={styles.filterRow}>
            {DISTANCE_OPTIONS.map((opt) => (
              <TouchableOpacity key={opt} style={[styles.filterChip, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selectedDistance === opt && { backgroundColor: colors.primary + "1F", borderColor: colors.primary }]} activeOpacity={0.7} onPress={() => setSelectedDistance(opt)}>
                <Text style={[styles.filterChipText, { color: colors.mutedForeground }, selectedDistance === opt && { color: colors.primary }]}>{opt}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionRow}>
            <Globe size={16} color={colors.info} />
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Country & city</Text>
          </View>
          <Text style={[styles.helperText, { color: colors.mutedForeground }]}>Find people from a specific country or city.</Text>
          <View style={styles.filterRow}>
            <TouchableOpacity style={[styles.togglePill, { backgroundColor: showNearMe ? colors.success + "20" : colors.card, borderColor: showNearMe ? colors.success : colors.cardBorder }]} onPress={() => setShowNearMe((prev) => !prev)} activeOpacity={0.7}>
              <MapPin size={13} color={showNearMe ? colors.success : colors.mutedForeground} />
              <Text style={[styles.filterChipText, { color: showNearMe ? colors.success : colors.mutedForeground }]}>Near me</Text>
            </TouchableOpacity>
            {COUNTRY_OPTIONS.map((opt) => (
              <TouchableOpacity key={opt} style={[styles.filterChip, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selectedCountry === opt && { backgroundColor: colors.success + "20", borderColor: colors.success }]} activeOpacity={0.7} onPress={() => setSelectedCountry(opt)}>
                <Text style={[styles.filterChipText, { color: colors.mutedForeground }, selectedCountry === opt && { color: colors.success }]}>{opt}</Text>
              </TouchableOpacity>
            ))}
            {CITY_OPTIONS.map((opt) => (
              <TouchableOpacity key={opt} style={[styles.filterChip, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selectedCity === opt && { backgroundColor: colors.info + "20", borderColor: colors.info }]} activeOpacity={0.7} onPress={() => setSelectedCity(opt)}>
                <Text style={[styles.filterChipText, { color: colors.mutedForeground }, selectedCity === opt && { color: colors.info }]}>{opt}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionRow}>
            <BadgeInfo size={16} color={colors.primary} />
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Any profile data</Text>
          </View>
          <Text style={[styles.helperText, { color: colors.mutedForeground }]}>Choose any trait from the user profile: region, hometown, language, occupation, education, religion, interests, relationship goal, and more.</Text>
          <View style={styles.filterRow}>
            {TRAIT_LABELS.map((opt) => (
              <TouchableOpacity key={opt} style={[styles.filterChip, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selectedTrait === opt && { backgroundColor: colors.primary + "1F", borderColor: colors.primary }]} activeOpacity={0.7} onPress={() => setSelectedTrait(opt)}>
                <Text style={[styles.filterChipText, { color: colors.mutedForeground }, selectedTrait === opt && { color: colors.primary }]}>{opt}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={[styles.premiumBanner, { backgroundColor: colors.warning + "14", borderColor: colors.warning + "33" }]}>
          <Crown size={20} color={colors.warning} />
          <View style={styles.premiumInfo}><Text style={[styles.premiumTitle, { color: colors.warning }]}>More matching power</Text><Text style={[styles.premiumDesc, { color: colors.mutedForeground }]}>Use backend-controlled filters for future monetization without app updates.</Text></View>
          <TouchableOpacity style={[styles.premiumBtn, { backgroundColor: colors.warning }]} activeOpacity={0.7} onPress={() => router.push("/premium")}><Text style={[styles.premiumBtnText, { color: colors.background }]}>Upgrade</Text></TouchableOpacity>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionRow}>
            <Heart size={16} color={colors.accent} />
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Live results</Text>
          </View>
          <Text style={[styles.helperText, { color: colors.mutedForeground }]}>Showing {filteredProfiles.length} matching profiles.</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.previewRow}>
            {filteredProfiles.slice(0, 6).map((profile) => (
              <TouchableOpacity key={profile.id} style={[styles.previewCard, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]} activeOpacity={0.85} onPress={() => router.push({ pathname: "/user-profile", params: { userId: profile.id, source: "discover" } })}>
                <Text style={[styles.previewName, { color: colors.foreground }]} numberOfLines={1}>{profile.name}, {profile.age}</Text>
                <Text style={[styles.previewMeta, { color: colors.mutedForeground }]} numberOfLines={1}>{profile.location}</Text>
                <Text style={[styles.previewMeta, { color: colors.mutedForeground }]} numberOfLines={1}>{profile.distance} · {profile.interests.slice(0, 2).join(" · ")}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  customHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 8, zIndex: 10 },
  headerLeft: { width: 84, alignItems: "flex-start" },
  headerCenter: { flex: 1, alignItems: "center" },
  headerSpacer: { width: 84 },
  logoBadge: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 7 },
  logoBadgeText: { fontSize: 12, fontWeight: "700" as const },
  feedTabsWrap: { flexDirection: "row", borderRadius: 24, padding: 3 },
  feedTab: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 21 },
  feedTabActive: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 21 },
  feedTabText: { fontSize: 12, fontWeight: "600" as const },
  feedTabTextActive: { fontSize: 12, fontWeight: "700" as const },
  scrollContent: { paddingBottom: 40 },
  searchContainer: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  searchBar: { flexDirection: "row", alignItems: "center", borderRadius: 22, paddingHorizontal: 14, paddingVertical: 11, gap: 8, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 2 },
  searchInput: { flex: 1, fontSize: 14 },
  section: { paddingHorizontal: 16, paddingTop: 20 },
  sectionRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 12 },
  sectionTitle: { fontSize: 16, fontWeight: "700" as const, flex: 1 },
  helperText: { fontSize: 12, lineHeight: 18, marginTop: -4 },
  navGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  navTile: { width: (SCREEN_WIDTH - 32 - 20) / 2, borderRadius: 20, padding: 14, alignItems: "center", gap: 6, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.07, shadowRadius: 8, elevation: 2 },
  navTileIcon: { width: 56, height: 56, borderRadius: 18, justifyContent: "center", alignItems: "center" },
  navTileLabel: { fontSize: 13, fontWeight: "700" as const, textAlign: "center" as const },
  navTileSub: { fontSize: 11, textAlign: "center" as const },
  interestGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  interestTile: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12, borderWidth: 1 },
  interestLabel: { fontSize: 13, fontWeight: "600" as const },
  filterRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  filterChip: { borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1 },
  filterChipText: { fontSize: 13, fontWeight: "600" as const },
  togglePill: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1 },
  premiumBanner: { flexDirection: "row", alignItems: "center", marginHorizontal: 16, marginTop: 22, borderRadius: 16, padding: 16, borderWidth: 1 },
  premiumInfo: { flex: 1, marginLeft: 12 },
  premiumTitle: { fontSize: 14, fontWeight: "700" as const },
  premiumDesc: { fontSize: 11, marginTop: 2, lineHeight: 15 },
  premiumBtn: { borderRadius: 16, paddingHorizontal: 16, paddingVertical: 8 },
  premiumBtnText: { fontSize: 12, fontWeight: "700" as const },
  previewRow: { gap: 10, paddingHorizontal: 16, paddingTop: 2 },
  previewCard: { width: 154, borderRadius: 18, padding: 14, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 2 },
  previewName: { fontSize: 14, fontWeight: "700" as const, marginBottom: 4 },
  previewMeta: { fontSize: 11, marginTop: 2 },
});
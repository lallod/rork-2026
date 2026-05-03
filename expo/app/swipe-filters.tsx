import React, { useMemo, useState, useCallback } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Switch, Platform } from "react-native";
import { Stack, router } from "expo-router";
import { MapPin, Calendar, Heart, Globe, Sparkles, Crown, ChevronLeft, LocateFixed, BadgeInfo, Filter, Building2, Radius, Languages, Hash } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppData } from "@/contexts/AppDataContext";

const AGE_RANGES = ["18-24", "25-30", "31-35", "36-40", "40+"];
const DISTANCE_OPTIONS = ["5 km", "15 km", "30 km", "50 km", "100 km", "Anywhere"];
const COUNTRY_OPTIONS = ["All", "Norway", "Germany", "Sweden", "UK", "Turkey", "Iraq", "France", "Canada", "USA", "Australia"];
const CITY_OPTIONS = ["All", "Oslo", "Erbil", "Duhok", "Sulaymaniyah", "Berlin", "London", "Stockholm", "Toronto", "Paris", "Istanbul"];
const PROFILE_DATA_OPTIONS = [
  "All profile data",
  "Only verified",
  "Only online",
  "With photos",
  "Premium only",
  "Same country",
  "Same city",
  "Same language",
  "Same region",
  "Same hometown",
  "Same occupation",
  "Same interests",
  "Same religion",
  "Same relationship goal",
];

const COUNTRIES_BY_CITY: Record<string, string> = {
  Oslo: "Norway",
  Berlin: "Germany",
  Stockholm: "Sweden",
  London: "UK",
  Diyarbakir: "Turkey",
  Istanbul: "Turkey",
  Erbil: "Iraq",
  Sulaymaniyah: "Iraq",
  Duhok: "Iraq",
  Kirkuk: "Iraq",
  Ranya: "Iraq",
  Halabja: "Iraq",
  Paris: "France",
  Toronto: "Canada",
  Nashville: "USA",
  Melbourne: "Australia",
};

function getCountryFromLocation(location: string) {
  const parts = location.split(",").map((part) => part.trim());
  return parts[parts.length - 1] ?? location;
}

export default function SwipeFiltersScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { profiles } = useAppData();
  const topInset = insets.top;
  const [selectedAge, setSelectedAge] = useState("25-30");
  const [selectedDistance, setSelectedDistance] = useState("50 km");
  const [selectedCountry, setSelectedCountry] = useState("All");
  const [selectedCity, setSelectedCity] = useState("All");
  const [selectedProfileData, setSelectedProfileData] = useState("All profile data");
  const [showVerifiedOnly, setShowVerifiedOnly] = useState(false);
  const [showOnlineOnly, setShowOnlineOnly] = useState(false);
  const [showWithPhotosOnly, setShowWithPhotosOnly] = useState(true);
  const [showPremiumOnly, setShowPremiumOnly] = useState(false);
  const [showSameLanguage, setShowSameLanguage] = useState(false);

  const handleApply = useCallback(() => { router.back(); }, []);
  const handleReset = useCallback(() => {
    setSelectedAge("25-30");
    setSelectedDistance("50 km");
    setSelectedCountry("All");
    setSelectedCity("All");
    setSelectedProfileData("All profile data");
    setShowVerifiedOnly(false);
    setShowOnlineOnly(false);
    setShowWithPhotosOnly(true);
    setShowPremiumOnly(false);
    setShowSameLanguage(false);
  }, []);

  const countryFromCity = selectedCity !== "All" ? COUNTRIES_BY_CITY[selectedCity] : null;

  const sections = useMemo(() => ([
    { title: "Age Range", icon: Calendar, iconColor: colors.accent, options: AGE_RANGES, selected: selectedAge, setter: setSelectedAge },
    { title: "Distance (km)", icon: Radius, iconColor: colors.warning, options: DISTANCE_OPTIONS, selected: selectedDistance, setter: setSelectedDistance },
    { title: "Country", icon: Globe, iconColor: colors.success, options: COUNTRY_OPTIONS, selected: selectedCountry, setter: setSelectedCountry },
    { title: "City", icon: Building2, iconColor: colors.info, options: CITY_OPTIONS, selected: selectedCity, setter: setSelectedCity },
    { title: "Profile Data", icon: BadgeInfo, iconColor: colors.primary, options: PROFILE_DATA_OPTIONS, selected: selectedProfileData, setter: setSelectedProfileData },
  ]), [colors.accent, colors.warning, colors.success, colors.info, colors.primary, selectedAge, selectedDistance, selectedCountry, selectedCity, selectedProfileData]);

  const filteredProfiles = useMemo(() => {
    return profiles.filter((profile) => {
      const profileCountry = getCountryFromLocation(profile.location);
      const profileCity = profile.location.split(",")[0]?.trim() ?? profile.location;
      const countryMatches = selectedCountry === "All" || profileCountry === selectedCountry;
      const cityMatches = selectedCity === "All" || profileCity === selectedCity || profile.hometown?.includes(selectedCity) || profile.location.includes(selectedCity);
      const nearMeMatches = selectedDistance === "Anywhere" || (() => {
        const distance = Number.parseInt(profile.distance.replace(/[^0-9]/g, ""), 10);
        const max = Number.parseInt(selectedDistance, 10);
        return Number.isFinite(distance) && Number.isFinite(max) ? distance <= max : true;
      })();

      const profileDataMatches = selectedProfileData === "All profile data" || [
        selectedProfileData === "Only verified" && profile.verified,
        selectedProfileData === "Only online" && profile.online,
        selectedProfileData === "With photos" && profile.photos.length > 0,
        selectedProfileData === "Premium only" && profile.premium,
        selectedProfileData === "Same country" && countryFromCity ? profileCountry === countryFromCity : false,
        selectedProfileData === "Same city" && selectedCity !== "All" ? profileCity === selectedCity : false,
        selectedProfileData === "Same language" && profile.kurdishCulture.otherLanguages.length > 0,
        selectedProfileData === "Same region" && profile.region.length > 0,
        selectedProfileData === "Same hometown" && Boolean(profile.hometown),
        selectedProfileData === "Same occupation" && Boolean(profile.occupation),
        selectedProfileData === "Same interests" && profile.interests.length > 0,
        selectedProfileData === "Same religion" && Boolean(profile.dating.religion),
        selectedProfileData === "Same relationship goal" && Boolean(profile.dating.lookingFor),
      ].some(Boolean);

      return countryMatches && cityMatches && nearMeMatches && profileDataMatches;
    });
  }, [profiles, selectedCountry, selectedCity, selectedDistance, selectedProfileData, countryFromCity]);

  function HeaderContent() {
    return (
      <>
        <View style={styles.headerLeft}>
          <View style={[styles.logoBadge, { backgroundColor: colors.primary + "1A" }]}>
            <Filter size={14} color={colors.primary} />
            <Text style={[styles.logoBadgeText, { color: colors.primary }]}>KurdLove</Text>
          </View>
        </View>
        <View style={styles.headerCenter}>
          <Text style={[styles.navTitle, { color: colors.foreground }]}>Filters</Text>
        </View>
        <View style={styles.headerSpacer} />
      </>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}> 
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.navHeader, { paddingTop: topInset, backgroundColor: colors.background, borderBottomColor: colors.border }]}> 
        <TouchableOpacity style={styles.navBackBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <ChevronLeft size={24} color={colors.foreground} />
        </TouchableOpacity>
        <HeaderContent />
        <TouchableOpacity style={styles.navBackBtn} onPress={handleReset} activeOpacity={0.7}>
          <Text style={[styles.resetText, { color: colors.primary }]}>Reset</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={[styles.heroCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}> 
          <View style={[styles.heroIcon, { backgroundColor: colors.primary + "1F" }]}> 
            <Filter size={18} color={colors.primary} />
          </View>
          <View style={styles.heroInfo}>
            <Text style={[styles.heroTitle, { color: colors.foreground }]}>Advanced Discovery Filters</Text>
            <Text style={[styles.heroDesc, { color: colors.mutedForeground }]}>Filter by distance, country, city, or any profile data already stored on users.</Text>
          </View>
        </View>

        {sections.map((section) => (
          <View key={section.title} style={styles.section}>
            <View style={styles.sectionHeader}><section.icon size={16} color={section.iconColor} /><Text style={[styles.sectionTitle, { color: colors.foreground }]}>{section.title}</Text></View>
            <View style={styles.chipRow}>
              {section.options.map((opt) => (
                <TouchableOpacity
                  key={opt}
                  style={[
                    styles.chip,
                    { backgroundColor: colors.card, borderColor: colors.cardBorder },
                    section.selected === opt && { backgroundColor: section.iconColor + "1E", borderColor: section.iconColor },
                  ]}
                  onPress={() => section.setter(opt)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.chipText, { color: colors.mutedForeground }, section.selected === opt && { color: section.iconColor }]}>{opt}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ))}

        <View style={[styles.section, { marginTop: 4 }]}> 
          <View style={styles.sectionHeader}>
            <Hash size={16} color={colors.accent} />
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Matching rules</Text>
          </View>
          <Text style={[styles.helperText, { color: colors.mutedForeground }]}>Choose which profile traits should be emphasized while discovering people.</Text>
        </View>

        <View style={[styles.toggleSection, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}> 
          {[
            { label: "Verified Only", desc: "Show only verified profiles", icon: <Sparkles size={16} color={colors.info} />, value: showVerifiedOnly, setter: setShowVerifiedOnly },
            { label: "Online Now", desc: "Show only people who are online", icon: <View style={[styles.onlineDot, { backgroundColor: colors.success }]} />, value: showOnlineOnly, setter: setShowOnlineOnly },
            { label: "With Photos Only", desc: "Profiles with at least one photo", icon: <Heart size={16} color={colors.primary} />, value: showWithPhotosOnly, setter: setShowWithPhotosOnly },
            { label: "Premium Only", desc: "Show only premium profiles", icon: <Crown size={16} color={colors.gold} />, value: showPremiumOnly, setter: setShowPremiumOnly },
            { label: "Same Language", desc: "Prioritize shared languages", icon: <Languages size={16} color={colors.accent} />, value: showSameLanguage, setter: setShowSameLanguage },
          ].map((toggle, idx, arr) => (
            <View key={toggle.label}>
              <View style={styles.toggleRow}>
                <View style={styles.toggleInfo}>
                  {toggle.icon}
                  <View>
                    <Text style={[styles.toggleLabel, { color: colors.foreground }]}>{toggle.label}</Text>
                    <Text style={[styles.toggleDesc, { color: colors.mutedForeground }]}>{toggle.desc}</Text>
                  </View>
                </View>
                <Switch value={toggle.value} onValueChange={toggle.setter} trackColor={{ false: colors.border, true: colors.primary }} thumbColor={colors.isDark ? colors.foreground : "#FFFFFF"} />
              </View>
              {idx < arr.length - 1 && <View style={[styles.toggleDivider, { backgroundColor: colors.border }]} />}
            </View>
          ))}
        </View>

        <View style={[styles.premiumBanner, { backgroundColor: colors.warning + "14", borderColor: colors.warning + "33" }]}> 
          <Crown size={20} color={colors.warning} />
          <View style={styles.premiumInfo}><Text style={[styles.premiumTitle, { color: colors.warning }]}>More matching power</Text><Text style={[styles.premiumDesc, { color: colors.mutedForeground }]}>Use backend-controlled filters for future monetization without app updates.</Text></View>
          <TouchableOpacity style={[styles.premiumBtn, { backgroundColor: colors.warning }]} activeOpacity={0.7} onPress={() => router.push("/premium")}><Text style={[styles.premiumBtnText, { color: colors.background }]}>Upgrade</Text></TouchableOpacity>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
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
  scrollContent: { paddingBottom: 110 },
  resetText: { fontSize: 14, fontWeight: "600" as const },
  navHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  navBackBtn: { width: 44, height: 44, justifyContent: "center", alignItems: "center" },
  navTitle: { fontSize: 17, fontWeight: "700" as const },
  headerLeft: { width: 84, alignItems: "flex-start" },
  headerCenter: { flex: 1, alignItems: "center" },
  headerSpacer: { width: 84 },
  logoBadge: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 7 },
  logoBadgeText: { fontSize: 12, fontWeight: "700" as const },
  heroCard: { marginHorizontal: 16, marginTop: 16, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, padding: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  heroIcon: { width: 44, height: 44, borderRadius: 14, justifyContent: "center", alignItems: "center" },
  heroInfo: { flex: 1 },
  heroTitle: { fontSize: 15, fontWeight: "800" as const, marginBottom: 4 },
  heroDesc: { fontSize: 12, lineHeight: 17 },
  section: { paddingHorizontal: 16, paddingTop: 20 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12 },
  sectionTitle: { fontSize: 16, fontWeight: "700" as const },
  helperText: { fontSize: 12, lineHeight: 18, marginTop: -4 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, borderWidth: 1 },
  chipText: { fontSize: 13, fontWeight: "600" as const },
  toggleSection: { marginHorizontal: 16, marginTop: 18, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  toggleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 12 },
  toggleInfo: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1 },
  toggleLabel: { fontSize: 14, fontWeight: "600" as const },
  toggleDesc: { fontSize: 11, marginTop: 1 },
  toggleDivider: { height: StyleSheet.hairlineWidth, marginLeft: 44 },
  onlineDot: { width: 16, height: 16, borderRadius: 8 },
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
import React, { useState, useCallback, useEffect, useMemo } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Switch, Platform } from "react-native";
import { Stack, router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, Calendar, Heart, Globe, Sparkles, Crown } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { fetchLiveUserPreferences, LiveUserPreference, updateLiveUserPreferences } from "@/lib/api/settings";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalUserPreferences, updateLocalUserPreferences } from "@/lib/settings/localPreferences";

const AGE_RANGES = ["18-24", "24-34", "35-45", "45+"];
const DISTANCE_OPTIONS = ["10 km", "25 km", "50 km", "Worldwide"];
const GENDER_OPTIONS = ["Everyone", "Women", "Men", "Non-binary"];
const INTENT_OPTIONS = ["Any", "Serious", "Marriage", "Friendship", "Casual", "Open"];
const REGIONS = ["All", "Erbil", "Sulaymaniyah", "Duhok", "Kirkuk", "Diaspora"];
const DEFAULT_FILTER_PREFERENCES: Partial<LiveUserPreference> = {
  ageRange: "24-34",
  distance: "Worldwide",
  genderPreference: "Everyone",
  intent: "Any",
  region: "All",
  verifiedOnly: false,
  onlineOnly: false,
  withPhotosOnly: true,
};

export default function SwipeFiltersScreen() {
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const preferencesQueryKey = useMemo(() => queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode), [dataSourceMode, liveCurrentUserId]);
  const [selectedAge, setSelectedAge] = useState("24-34");
  const [selectedDistance, setSelectedDistance] = useState("Worldwide");
  const [selectedGender, setSelectedGender] = useState("Everyone");
  const [selectedIntent, setSelectedIntent] = useState("Any");
  const [selectedRegion, setSelectedRegion] = useState("All");
  const [showVerifiedOnly, setShowVerifiedOnly] = useState(false);
  const [showOnlineOnly, setShowOnlineOnly] = useState(false);
  const [showWithPhotosOnly, setShowWithPhotosOnly] = useState(true);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [isSavingFilters, setIsSavingFilters] = useState(false);

  const returnToSwipe = useCallback((notice?: "filters-saved") => {
    if (notice) {
      router.replace({ pathname: "/swipe", params: { notice } } as never);
      return;
    }

    router.replace("/swipe");
  }, []);

  const preferencesQuery = useQuery({
    queryKey: preferencesQueryKey,
    queryFn: () => isLiveMode ? fetchLiveUserPreferences(liveCurrentUserId) : fetchLocalUserPreferences(liveCurrentUserId),
    refetchOnMount: "always",
    enabled: !isLiveMode || (!isCurrentUserLoading && Boolean(liveCurrentUserId)),
  });

  const preferencesMutation = useMutation({
    mutationFn: (updates: Partial<LiveUserPreference>) => {
      if (!liveCurrentUserId) {
        throw new Error("Missing current user");
      }

      return updateLiveUserPreferences(updates, liveCurrentUserId);
    },
    onSuccess: (preferences) => {
      queryClient.setQueryData(preferencesQueryKey, preferences);
      setSaveNotice("Filters saved");
      returnToSwipe("filters-saved");
    },
    onError: () => {
      setSaveNotice("Could not save filters");
    },
    onSettled: () => {
      setIsSavingFilters(false);
    },
  });

  useEffect(() => {
    const preferences = preferencesQuery.data;
    if (!preferences) {
      return;
    }

    setSelectedAge(AGE_RANGES.includes(preferences.ageRange) ? preferences.ageRange : "24-34");
    setSelectedDistance(DISTANCE_OPTIONS.includes(preferences.distance) ? preferences.distance : "Worldwide");
    setSelectedGender(GENDER_OPTIONS.includes(preferences.genderPreference ?? "Everyone") ? preferences.genderPreference ?? "Everyone" : "Everyone");
    setSelectedIntent(INTENT_OPTIONS.includes(preferences.intent) ? preferences.intent : "Any");
    setSelectedRegion(REGIONS.includes(preferences.region ?? "All") ? preferences.region ?? "All" : "All");
    setShowVerifiedOnly(Boolean(preferences.verifiedOnly));
    setShowOnlineOnly(Boolean(preferences.onlineOnly));
    setShowWithPhotosOnly(preferences.withPhotosOnly ?? true);
  }, [preferencesQuery.data]);

  const buildPreferences = useCallback((): Partial<LiveUserPreference> => ({
    ageRange: selectedAge,
    distance: selectedDistance,
    genderPreference: selectedGender,
    intent: selectedIntent,
    region: selectedRegion,
    verifiedOnly: showVerifiedOnly,
    onlineOnly: showOnlineOnly,
    withPhotosOnly: showWithPhotosOnly,
  }), [selectedAge, selectedDistance, selectedGender, selectedIntent, selectedRegion, showVerifiedOnly, showOnlineOnly, showWithPhotosOnly]);

  const handleApply = useCallback(() => {
    if (isSavingFilters) return;
    if (isLiveMode && !liveCurrentUserId) {
      setSaveNotice("Wait for your profile to finish loading.");
      return;
    }

    const nextPreferences = buildPreferences();
    setIsSavingFilters(true);
    if (isLiveMode) {
      preferencesMutation.mutate(nextPreferences);
      return;
    }

    void updateLocalUserPreferences(nextPreferences, liveCurrentUserId).then((preferences) => {
      queryClient.setQueryData(preferencesQueryKey, preferences);
      setSaveNotice("Filters saved");
      returnToSwipe("filters-saved");
    }).catch(() => {
      setSaveNotice("Could not save filters");
    }).finally(() => {
      setIsSavingFilters(false);
    });
  }, [buildPreferences, isLiveMode, isSavingFilters, liveCurrentUserId, preferencesMutation, preferencesQueryKey, queryClient, returnToSwipe]);

  const handleReset = useCallback(() => {
    if (isSavingFilters) return;
    if (isLiveMode && !liveCurrentUserId) {
      setSaveNotice("Wait for your profile to finish loading.");
      return;
    }

    setSelectedAge(DEFAULT_FILTER_PREFERENCES.ageRange ?? "24-34");
    setSelectedDistance(DEFAULT_FILTER_PREFERENCES.distance ?? "Worldwide");
    setSelectedGender(DEFAULT_FILTER_PREFERENCES.genderPreference ?? "Everyone");
    setSelectedIntent(DEFAULT_FILTER_PREFERENCES.intent ?? "Any");
    setSelectedRegion(DEFAULT_FILTER_PREFERENCES.region ?? "All");
    setShowVerifiedOnly(Boolean(DEFAULT_FILTER_PREFERENCES.verifiedOnly));
    setShowOnlineOnly(Boolean(DEFAULT_FILTER_PREFERENCES.onlineOnly));
    setShowWithPhotosOnly(DEFAULT_FILTER_PREFERENCES.withPhotosOnly ?? true);
    setIsSavingFilters(true);

    if (isLiveMode) {
      preferencesMutation.mutate(DEFAULT_FILTER_PREFERENCES);
      return;
    }

    void updateLocalUserPreferences(DEFAULT_FILTER_PREFERENCES, liveCurrentUserId).then((preferences) => {
      queryClient.setQueryData(preferencesQueryKey, preferences);
      setSaveNotice("Filters saved");
      returnToSwipe("filters-saved");
    }).catch(() => {
      setSaveNotice("Could not save filters");
    }).finally(() => {
      setIsSavingFilters(false);
    });
  }, [isLiveMode, isSavingFilters, liveCurrentUserId, preferencesMutation, preferencesQueryKey, queryClient, returnToSwipe]);

  const applyButton = (
    <TouchableOpacity testID="swipe-filters-apply" accessibilityRole="button" accessibilityLabel="Apply swipe filters" accessibilityState={{ disabled: isSavingFilters, busy: isSavingFilters }} aria-disabled={isSavingFilters} style={[styles.applyBtn, { backgroundColor: colors.primary }, isSavingFilters && styles.disabledControl]} onPress={handleApply} activeOpacity={isSavingFilters ? 1 : 0.7} disabled={isSavingFilters}>
      <Text style={[styles.applyBtnText, { color: colors.primaryButtonText }]}>{isSavingFilters ? "Saving..." : "Apply Filters"}</Text>
    </TouchableOpacity>
  );

  if (usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="dating" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        title: "Filters", headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground, headerShadowVisible: false, headerTitleStyle: { fontWeight: "700" as const, fontSize: 17 },
        headerRight: () => (
          <TouchableOpacity testID="swipe-filters-reset" accessibilityRole="button" accessibilityLabel="Reset swipe filters" accessibilityState={{ disabled: isSavingFilters, busy: isSavingFilters }} aria-disabled={isSavingFilters} disabled={isSavingFilters} style={[styles.resetButton, isSavingFilters && styles.disabledControl]} onPress={handleReset} activeOpacity={isSavingFilters ? 1 : 0.7}>
            <Text style={[styles.resetText, { color: colors.primary }]}>Reset</Text>
          </TouchableOpacity>
        ),
      }} />
      <View style={styles.scrollFrame}>
        <ScrollView contentContainerStyle={[styles.scrollContent, Platform.OS === "web" && styles.scrollContentWeb]} showsVerticalScrollIndicator={false}>
          <View style={styles.brandRow}>
            <AppBrandBadge />
          </View>
          {[
            { title: "Age Range", icon: Calendar, iconColor: colors.accent, options: AGE_RANGES, selected: selectedAge, setter: setSelectedAge },
            { title: "Maximum Distance", icon: MapPin, iconColor: colors.accent, options: DISTANCE_OPTIONS, selected: selectedDistance, setter: setSelectedDistance },
            { title: "Show Me", icon: Heart, iconColor: colors.primary, options: GENDER_OPTIONS, selected: selectedGender, setter: setSelectedGender },
            { title: "Dating Intent", icon: Sparkles, iconColor: colors.accent, options: INTENT_OPTIONS, selected: selectedIntent, setter: setSelectedIntent },
            { title: "Region", icon: Globe, iconColor: colors.accent, options: REGIONS, selected: selectedRegion, setter: setSelectedRegion },
          ].map((section) => (
            <View key={section.title} style={styles.section}>
              <View style={styles.sectionHeader}><section.icon size={16} color={section.iconColor} /><Text style={[styles.sectionTitle, { color: colors.foreground }]}>{section.title}</Text></View>
              <View style={styles.chipRow}>
                {section.options.map((opt) => (
                  <TouchableOpacity
                    key={opt}
                    testID={`swipe-filter-${section.title.toLowerCase().replace(/\s+/g, "-")}-${opt.toLowerCase().replace(/\s+/g, "-")}`}
                    accessibilityRole="radio"
                    accessibilityLabel={`${section.title}: ${opt}`}
                    accessibilityState={{ checked: section.selected === opt, disabled: isSavingFilters, busy: isSavingFilters }}
                    aria-checked={section.selected === opt}
                    aria-disabled={isSavingFilters}
                    disabled={isSavingFilters}
                    style={[styles.chip, { backgroundColor: colors.card, borderColor: colors.cardBorder }, section.selected === opt && { backgroundColor: colors.primary + "1F", borderColor: colors.primary }, isSavingFilters && styles.disabledControl]}
                    onPress={() => section.setter(opt)}
                    activeOpacity={isSavingFilters ? 1 : 0.7}
                  >
                    <Text style={[styles.chipText, { color: colors.mutedForeground }, section.selected === opt && { color: colors.primary }]}>{opt}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ))}

          <View style={[styles.toggleSection, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            {[
              { label: "Verified Only", desc: "Show only verified profiles", testID: "swipe-filter-verified-only", icon: <Sparkles size={16} color={colors.info} />, value: showVerifiedOnly, setter: setShowVerifiedOnly },
              { label: "Online Now", desc: "Show only people who are online", testID: "swipe-filter-online-only", icon: <View style={[styles.onlineDot, { backgroundColor: colors.onlineGreen }]} />, value: showOnlineOnly, setter: setShowOnlineOnly },
              { label: "With Photos Only", desc: "Profiles with at least one photo", testID: "swipe-filter-with-photos-only", icon: <Heart size={16} color={colors.primary} />, value: showWithPhotosOnly, setter: setShowWithPhotosOnly },
            ].map((toggle, idx, arr) => (
              <View key={toggle.label}>
                <TouchableOpacity
                  testID={`${toggle.testID}-row`}
                  accessibilityRole="switch"
                  accessibilityLabel={`Toggle ${toggle.label}`}
                  accessibilityState={{ checked: toggle.value, disabled: isSavingFilters, busy: isSavingFilters }}
                  aria-checked={toggle.value}
                  aria-disabled={isSavingFilters}
                  disabled={isSavingFilters}
                  style={[styles.toggleRow, isSavingFilters && styles.disabledControl]}
                  activeOpacity={isSavingFilters ? 1 : 0.75}
                  onPress={() => toggle.setter(!toggle.value)}
                >
                  <View style={styles.toggleInfo}>
                    {toggle.icon}
                    <View><Text style={[styles.toggleLabel, { color: colors.foreground }]}>{toggle.label}</Text><Text style={[styles.toggleDesc, { color: colors.mutedForeground }]}>{toggle.desc}</Text></View>
                  </View>
                  <Switch testID={toggle.testID} accessibilityLabel={toggle.label} style={styles.switchControl} value={toggle.value} disabled={isSavingFilters} onValueChange={toggle.setter} trackColor={{ false: colors.border, true: colors.primary }} thumbColor={colors.isDark ? colors.foreground : "#FFFFFF"} />
                </TouchableOpacity>
                {idx < arr.length - 1 && <View style={[styles.toggleDivider, { backgroundColor: colors.border }]} />}
              </View>
            ))}
          </View>

          <View style={[styles.premiumBanner, { backgroundColor: colors.warning + "14", borderColor: colors.warning + "33" }]}>
            <Crown size={20} color={colors.warning} />
            <View style={styles.premiumInfo}><Text style={[styles.premiumTitle, { color: colors.warning }]}>Advanced Filters</Text><Text style={[styles.premiumDesc, { color: colors.mutedForeground }]}>Education, height, religion, and more</Text></View>
            <TouchableOpacity testID="swipe-filters-upgrade" accessibilityRole="button" accessibilityLabel="Open premium filters upgrade" style={[styles.premiumBtn, { backgroundColor: colors.warning }]} activeOpacity={0.7} onPress={() => router.push("/premium")}><Text style={[styles.premiumBtnText, { color: colors.background }]}>Upgrade</Text></TouchableOpacity>
          </View>

          {saveNotice ? <Text style={[styles.saveNotice, { color: colors.mutedForeground }]}>{saveNotice}</Text> : null}
          <View style={[styles.applyCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
            {applyButton}
          </View>
        </ScrollView>
      </View>

      <AppBottomNav active="dating" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, scrollFrame: { flex: 1, marginBottom: 70, overflow: "hidden" }, scrollContent: { paddingBottom: 130 }, scrollContentWeb: { paddingBottom: 160 },
  resetButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: 6 },
  resetText: { fontSize: 14, fontWeight: "600" as const },
  brandRow: { alignItems: "center", paddingTop: 8, paddingBottom: 4 },
  section: { paddingHorizontal: 16, paddingTop: 14 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 },
  sectionTitle: { fontSize: 16, fontWeight: "700" as const },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 40, borderRadius: 20, paddingHorizontal: 18, paddingVertical: 8, borderWidth: 1, justifyContent: "center" },
  chipText: { fontSize: 13, fontWeight: "600" as const },
  toggleSection: { marginHorizontal: 16, marginTop: 18, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  toggleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 12 },
  toggleInfo: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1 },
  toggleLabel: { fontSize: 14, fontWeight: "600" as const },
  toggleDesc: { fontSize: 11, marginTop: 1 },
  switchControl: { minWidth: 44, minHeight: 44 },
  toggleDivider: { height: StyleSheet.hairlineWidth, marginLeft: 44 },
  onlineDot: { width: 16, height: 16, borderRadius: 8 },
  premiumBanner: { flexDirection: "row", alignItems: "center", marginHorizontal: 16, marginTop: 22, borderRadius: 16, padding: 16, borderWidth: 1 },
  premiumInfo: { flex: 1, marginLeft: 12 },
  premiumTitle: { fontSize: 14, fontWeight: "700" as const },
  premiumDesc: { fontSize: 11, marginTop: 2 },
  premiumBtn: { minHeight: 44, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, justifyContent: "center" },
  premiumBtnText: { fontSize: 12, fontWeight: "700" as const },
  saveNotice: { fontSize: 12, textAlign: "center", marginTop: 14 },
  applyCard: { marginHorizontal: 16, marginTop: 18, borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, padding: 10 },
  applyBtn: { borderRadius: 28, paddingVertical: 16, alignItems: "center" },
  applyBtnText: { fontSize: 16, fontWeight: "700" as const },
  disabledControl: { opacity: 0.55 },
});

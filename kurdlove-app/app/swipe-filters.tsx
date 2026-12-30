import React, { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { View, StyleSheet, ScrollView, Platform, type GestureResponderEvent, type LayoutChangeEvent } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity, LocalizedSwitch as Switch , LocalizedText as Text } from "@/components/LocalizedText";
import { Stack, router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, Calendar, Heart, Globe, Sparkles, SlidersHorizontal } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { fetchLiveUserPreferences, LiveUserPreference, updateLiveUserPreferences } from "@/lib/api/settings";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalUserPreferences, updateLocalUserPreferences } from "@/lib/settings/localPreferences";
import { DropdownChoicePicker } from "@/components/ProfileChoiceControls";
import { fetchLiveProfileOptionGroups, profileOptionsForGroup } from "@/lib/api/profileOptions";
import { EDUCATION_OPTIONS, KURDISH_DIALECT_OPTIONS, LANGUAGE_OPTIONS } from "@/lib/profile/profileOptions";
import { EMPTY_DISCOVERY_FILTERS, readDiscoveryFilters } from "@/lib/social/discoveryFilters";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { useLanguage } from "@/contexts/LanguageContext";

const AGE_MIN = 18;
const AGE_MAX = 100;
const DISTANCE_MIN = 1;
const DISTANCE_MAX = 500;
const GENDER_OPTIONS = ["Everyone", "Women", "Men"];
const INTENT_OPTIONS = ["Any", "Serious", "Marriage", "Friendship", "Casual", "Open"];
const REGIONS = ["All", "Bakur", "Bashur", "Rojhalat", "Rojava"];
const DEFAULT_FILTER_PREFERENCES: Partial<LiveUserPreference> = {
  ageRange: "24-34",
  distance: "80 km",
  genderPreference: "Women",
  intent: "Any",
  region: "All",
  verifiedOnly: false,
  onlineOnly: false,
  withPhotosOnly: true,
  privacyPreferences: { discoveryFilters: EMPTY_DISCOVERY_FILTERS },
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function ageRangeToBounds(value: string) {
  const match = value.match(/(\d+)\s*-\s*(\d+)/);
  if (!match) return { min: 24, max: 34 };
  return {
    min: clamp(Number(match[1]), AGE_MIN, AGE_MAX),
    max: clamp(Number(match[2]), AGE_MIN, AGE_MAX),
  };
}

function distanceToKm(value: string) {
  const match = value.match(/\d+/);
  return match ? clamp(Number(match[0]), DISTANCE_MIN, DISTANCE_MAX) : 80;
}

function preferredGenderForUser(gender?: string) {
  if (gender === "female") return "Men";
  if (gender === "non-binary") return "Everyone";
  return "Women";
}

function valueFromTouch(event: GestureResponderEvent, width: number, min: number, max: number) {
  const ratio = width <= 0 ? 0 : clamp(event.nativeEvent.locationX / width, 0, 1);
  return Math.round(min + ratio * (max - min));
}

function DistanceSlider({
  value,
  onChange,
  disabled,
  colors,
}: {
  value: number;
  onChange: (value: number) => void;
  disabled: boolean;
  colors: ReturnType<typeof useTheme>["colors"];
}) {
  const { t } = useLanguage();
  const [trackWidth, setTrackWidth] = useState(1);
  const progress = ((value - DISTANCE_MIN) / (DISTANCE_MAX - DISTANCE_MIN)) * 100;

  const updateFromTouch = useCallback((event: GestureResponderEvent) => {
    onChange(clamp(Math.round(valueFromTouch(event, trackWidth, DISTANCE_MIN, DISTANCE_MAX) / 5) * 5, DISTANCE_MIN, DISTANCE_MAX));
  }, [onChange, trackWidth]);

  return (
    <View style={[styles.sliderCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
      <View style={styles.sliderHeader}>
        <Text style={[styles.sliderTitle, { color: colors.foreground }]}>Maximum Distance</Text>
        <Text style={[styles.sliderValue, { color: colors.foreground }]}>{value} km</Text>
      </View>
      <View
        testID="swipe-filters-distance-slider"
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t("Maximum Distance")}
        accessibilityValue={{ min: DISTANCE_MIN, max: DISTANCE_MAX, now: value, text: t(`${value} km`) }}
        accessibilityState={{ disabled, busy: disabled }}
        accessibilityActions={disabled ? [] : [{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={({ nativeEvent }) => {
          if (disabled) return;
          if (nativeEvent.actionName === "increment") onChange(clamp((Math.floor(value / 5) + 1) * 5, DISTANCE_MIN, DISTANCE_MAX));
          if (nativeEvent.actionName === "decrement") onChange(clamp((Math.ceil(value / 5) - 1) * 5, DISTANCE_MIN, DISTANCE_MAX));
        }}
        style={styles.sliderTrackWrap}
        onLayout={(event: LayoutChangeEvent) => setTrackWidth(Math.max(1, event.nativeEvent.layout.width))}
        onStartShouldSetResponder={() => !disabled}
        onMoveShouldSetResponder={() => !disabled}
        onResponderGrant={updateFromTouch}
        onResponderMove={updateFromTouch}
        pointerEvents="box-only"
      >
        <View style={[styles.sliderTrack, { backgroundColor: colors.border }]} />
        <View style={[styles.sliderFill, { width: `${progress}%`, backgroundColor: colors.primary }]} />
        <View style={[styles.sliderThumb, { left: `${progress}%`, borderColor: colors.border, backgroundColor: colors.background }]} />
      </View>
      <View style={styles.sliderScale}>
        <Text style={[styles.scaleLabel, { color: colors.mutedForeground }]}>1 km</Text>
        <Text style={[styles.scaleLabel, { color: colors.mutedForeground }]}>Nearby</Text>
        <Text style={[styles.scaleLabel, { color: colors.mutedForeground }]}>500 km</Text>
      </View>
    </View>
  );
}

function AgeRangeSlider({
  minAge,
  maxAge,
  onChange,
  disabled,
  colors,
}: {
  minAge: number;
  maxAge: number;
  onChange: (minAge: number, maxAge: number) => void;
  disabled: boolean;
  colors: ReturnType<typeof useTheme>["colors"];
}) {
  const { t } = useLanguage();
  const [trackWidth, setTrackWidth] = useState(1);
  const activeThumb = useRef<"min" | "max">("min");
  const minProgress = ((minAge - AGE_MIN) / (AGE_MAX - AGE_MIN)) * 100;
  const maxProgress = ((maxAge - AGE_MIN) / (AGE_MAX - AGE_MIN)) * 100;

  const updateFromTouch = useCallback((event: GestureResponderEvent) => {
    const rawValue = valueFromTouch(event, trackWidth, AGE_MIN, AGE_MAX);
    const roundedValue = Math.round(rawValue);
    if (activeThumb.current === "min") {
      onChange(clamp(roundedValue, AGE_MIN, maxAge - 1), maxAge);
    } else {
      onChange(minAge, clamp(roundedValue, minAge + 1, AGE_MAX));
    }
  }, [activeThumb, maxAge, minAge, onChange, trackWidth]);

  const startFromTouch = useCallback((event: GestureResponderEvent) => {
    const rawValue = valueFromTouch(event, trackWidth, AGE_MIN, AGE_MAX);
    const nextThumb = Math.abs(rawValue - minAge) <= Math.abs(rawValue - maxAge) ? "min" : "max";
    activeThumb.current = nextThumb;
    if (nextThumb === "min") {
      onChange(clamp(Math.round(rawValue), AGE_MIN, maxAge - 1), maxAge);
    } else {
      onChange(minAge, clamp(Math.round(rawValue), minAge + 1, AGE_MAX));
    }
  }, [maxAge, minAge, onChange, trackWidth]);

  return (
    <View style={[styles.sliderCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
      <View style={styles.sliderHeader}>
        <Text style={[styles.sliderTitle, { color: colors.foreground }]}>Age Range</Text>
        <Text style={[styles.sliderValue, { color: colors.foreground }]}>{minAge}-{maxAge}</Text>
      </View>
      <View
        style={styles.sliderTrackWrap}
        onLayout={(event: LayoutChangeEvent) => setTrackWidth(Math.max(1, event.nativeEvent.layout.width))}
        onStartShouldSetResponder={() => !disabled}
        onMoveShouldSetResponder={() => !disabled}
        onResponderGrant={startFromTouch}
        onResponderMove={updateFromTouch}
        onResponderRelease={updateFromTouch}
        pointerEvents="box-only"
      >
        <View style={[styles.sliderTrack, { backgroundColor: colors.border }]} />
        <View style={[styles.rangeFill, { left: `${minProgress}%`, width: `${maxProgress - minProgress}%`, backgroundColor: colors.primary }]} />
        <View
          testID="swipe-filters-min-age-slider"
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={t("Minimum age")}
          accessibilityValue={{ min: AGE_MIN, max: maxAge - 1, now: minAge }}
          accessibilityState={{ disabled, busy: disabled }}
          accessibilityActions={disabled ? [] : [{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={({ nativeEvent }) => {
            if (disabled) return;
            if (nativeEvent.actionName === "increment") onChange(clamp(minAge + 1, AGE_MIN, maxAge - 1), maxAge);
            if (nativeEvent.actionName === "decrement") onChange(clamp(minAge - 1, AGE_MIN, maxAge - 1), maxAge);
          }}
          style={[styles.sliderThumb, { left: `${minProgress}%`, borderColor: colors.border, backgroundColor: colors.background }]}
        />
        <View
          testID="swipe-filters-max-age-slider"
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={t("Maximum age")}
          accessibilityValue={{ min: minAge + 1, max: AGE_MAX, now: maxAge }}
          accessibilityState={{ disabled, busy: disabled }}
          accessibilityActions={disabled ? [] : [{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={({ nativeEvent }) => {
            if (disabled) return;
            if (nativeEvent.actionName === "increment") onChange(minAge, clamp(maxAge + 1, minAge + 1, AGE_MAX));
            if (nativeEvent.actionName === "decrement") onChange(minAge, clamp(maxAge - 1, minAge + 1, AGE_MAX));
          }}
          style={[styles.sliderThumb, { left: `${maxProgress}%`, borderColor: colors.border, backgroundColor: colors.background }]}
        />
      </View>
      <View style={styles.sliderScale}>
        <Text style={[styles.scaleLabel, { color: colors.mutedForeground }]}>18</Text>
        <Text style={[styles.scaleLabel, { color: colors.mutedForeground }]}>Dating age</Text>
        <Text style={[styles.scaleLabel, { color: colors.mutedForeground }]}>100</Text>
      </View>
    </View>
  );
}

export default function SwipeFiltersScreen() {
  const { authUserId, dataSourceMode } = useAppAccess();
  return <SwipeFiltersContent key={JSON.stringify([authUserId, dataSourceMode])} />;
}

function SwipeFiltersContent() {
  const { t } = useLanguage();
  const { bottomNavHeight } = useMobileLayout();
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const account = useSettingsAccount(liveCurrentUserId, dataSourceMode);
  const preferencesQueryKey = useMemo(() => queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode), [dataSourceMode, liveCurrentUserId]);
  const [selectedAge, setSelectedAge] = useState("24-34");
  const [selectedDistance, setSelectedDistance] = useState("80 km");
  const [selectedGender, setSelectedGender] = useState("Women");
  const [selectedIntent, setSelectedIntent] = useState("Any");
  const [selectedRegion, setSelectedRegion] = useState("All");
  const [showVerifiedOnly, setShowVerifiedOnly] = useState(false);
  const [showOnlineOnly, setShowOnlineOnly] = useState(false);
  const [showWithPhotosOnly, setShowWithPhotosOnly] = useState(true);
  const [discoveryFilters, setDiscoveryFilters] = useState({ ...EMPTY_DISCOVERY_FILTERS });
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [isSavingFilters, setIsSavingFilters] = useState(false);
  const defaultGenderPreference = useMemo(() => preferredGenderForUser(currentUser.gender), [currentUser.gender]);
  const defaultFilterPreferences = useMemo<Partial<LiveUserPreference>>(() => ({
    ...DEFAULT_FILTER_PREFERENCES,
    genderPreference: defaultGenderPreference,
  }), [defaultGenderPreference]);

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
  const optionGroups = useQuery({
    queryKey: queryKeys.profileOptions.groups,
    queryFn: fetchLiveProfileOptionGroups,
    enabled: isLiveMode,
  });
  const advancedChoices = [
    { key: "language" as const, label: "Other languages", icon: "language" as const, options: profileOptionsForGroup(optionGroups.data ?? [], "language", LANGUAGE_OPTIONS) },
    { key: "dialect" as const, label: "Kurdish dialect", icon: "language" as const, options: profileOptionsForGroup(optionGroups.data ?? [], "dialect", KURDISH_DIALECT_OPTIONS) },
    { key: "education" as const, label: "Education", icon: "book" as const, options: profileOptionsForGroup(optionGroups.data ?? [], "education", EDUCATION_OPTIONS) },
    { key: "smoking" as const, label: "Smoking", icon: "flame" as const, options: [
      { label: "Never", value: "never" }, { label: "Occasionally", value: "occasionally" }, { label: "Regularly", value: "regularly" },
    ] },
  ];

  const preferencesMutation = useMutation({
    mutationFn: (updates: Partial<LiveUserPreference>) => {
      if (!liveCurrentUserId) {
        throw new Error("Missing current user");
      }

      return updateLiveUserPreferences(updates, liveCurrentUserId);
    },
    onSuccess: (preferences) => {
      if (!account.isCurrent()) return;
      queryClient.setQueryData(preferencesQueryKey, preferences);
      setSaveNotice("Filters saved");
      returnToSwipe("filters-saved");
    },
    onError: () => {
      if (!account.isCurrent()) return;
      setSaveNotice("Could not save filters");
    },
    onSettled: () => {
      if (!account.isCurrent()) return;
      setIsSavingFilters(false);
    },
  });

  useEffect(() => {
    const preferences = preferencesQuery.data;
    if (!preferences) {
      return;
    }

    setSelectedAge(preferences.ageRange ?? "24-34");
    setSelectedDistance(preferences.distance ?? "80 km");
    setSelectedGender(GENDER_OPTIONS.includes(preferences.genderPreference ?? defaultGenderPreference) ? preferences.genderPreference ?? defaultGenderPreference : defaultGenderPreference);
    setSelectedIntent(INTENT_OPTIONS.includes(preferences.intent) ? preferences.intent : "Any");
    setSelectedRegion(REGIONS.includes(preferences.region ?? "All") ? preferences.region ?? "All" : "All");
    setShowVerifiedOnly(Boolean(preferences.verifiedOnly));
    setShowOnlineOnly(Boolean(preferences.onlineOnly));
    setShowWithPhotosOnly(preferences.withPhotosOnly ?? true);
    setDiscoveryFilters(readDiscoveryFilters(preferences.privacyPreferences?.discoveryFilters));
  }, [defaultGenderPreference, preferencesQuery.data]);

  useEffect(() => {
    if (preferencesQuery.data || preferencesQuery.isLoading) {
      return;
    }
    setSelectedGender(defaultGenderPreference);
  }, [defaultGenderPreference, preferencesQuery.data, preferencesQuery.isLoading]);

  const buildPreferences = useCallback((): Partial<LiveUserPreference> => ({
    ageRange: selectedAge,
    distance: selectedDistance,
    genderPreference: selectedGender,
    intent: selectedIntent,
    region: selectedRegion,
    verifiedOnly: showVerifiedOnly,
    onlineOnly: showOnlineOnly,
    withPhotosOnly: showWithPhotosOnly,
    privacyPreferences: { discoveryFilters: { ...discoveryFilters } },
  }), [selectedAge, selectedDistance, selectedGender, selectedIntent, selectedRegion, showVerifiedOnly, showOnlineOnly, showWithPhotosOnly, discoveryFilters]);

  const handleApply = useCallback(() => {
    if (isSavingFilters || !account.isCurrent()) return;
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
      if (!account.isCurrent()) return;
      queryClient.setQueryData(preferencesQueryKey, preferences);
      setSaveNotice("Filters saved");
      returnToSwipe("filters-saved");
    }).catch(() => {
      if (!account.isCurrent()) return;
      setSaveNotice("Could not save filters");
    }).finally(() => {
      if (!account.isCurrent()) return;
      setIsSavingFilters(false);
    });
  }, [account, buildPreferences, isLiveMode, isSavingFilters, liveCurrentUserId, preferencesMutation, preferencesQueryKey, queryClient, returnToSwipe]);

  const handleReset = useCallback(() => {
    if (isSavingFilters || !account.isCurrent()) return;
    if (isLiveMode && !liveCurrentUserId) {
      setSaveNotice("Wait for your profile to finish loading.");
      return;
    }

    setSelectedAge(defaultFilterPreferences.ageRange ?? "24-34");
    setSelectedDistance(defaultFilterPreferences.distance ?? "80 km");
    setSelectedGender(defaultFilterPreferences.genderPreference ?? defaultGenderPreference);
    setSelectedIntent(defaultFilterPreferences.intent ?? "Any");
    setSelectedRegion(defaultFilterPreferences.region ?? "All");
    setShowVerifiedOnly(Boolean(defaultFilterPreferences.verifiedOnly));
    setShowOnlineOnly(Boolean(defaultFilterPreferences.onlineOnly));
    setShowWithPhotosOnly(defaultFilterPreferences.withPhotosOnly ?? true);
    setDiscoveryFilters({ ...EMPTY_DISCOVERY_FILTERS });
    setIsSavingFilters(true);

    if (isLiveMode) {
      preferencesMutation.mutate(defaultFilterPreferences);
      return;
    }

    void updateLocalUserPreferences(defaultFilterPreferences, liveCurrentUserId).then((preferences) => {
      if (!account.isCurrent()) return;
      queryClient.setQueryData(preferencesQueryKey, preferences);
      setSaveNotice("Filters saved");
      returnToSwipe("filters-saved");
    }).catch(() => {
      if (!account.isCurrent()) return;
      setSaveNotice("Could not save filters");
    }).finally(() => {
      if (!account.isCurrent()) return;
      setIsSavingFilters(false);
    });
  }, [account, defaultFilterPreferences, defaultGenderPreference, isLiveMode, isSavingFilters, liveCurrentUserId, preferencesMutation, preferencesQueryKey, queryClient, returnToSwipe]);

  const selectedAgeBounds = useMemo(() => ageRangeToBounds(selectedAge), [selectedAge]);
  const selectedDistanceKm = useMemo(() => distanceToKm(selectedDistance), [selectedDistance]);
  const currentLocationLabel = currentUser.location && !/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(currentUser.location)
    ? currentUser.location
    : "Complete current location in onboarding";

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
        title: t("Filters"), headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground, headerShadowVisible: false, headerTitleStyle: { fontWeight: "700" as const, fontSize: 17 },
        headerRight: () => (
          <TouchableOpacity testID="swipe-filters-reset" accessibilityRole="button" accessibilityLabel="Reset swipe filters" accessibilityState={{ disabled: isSavingFilters, busy: isSavingFilters }} aria-disabled={isSavingFilters} disabled={isSavingFilters} style={[styles.resetButton, isSavingFilters && styles.disabledControl]} onPress={handleReset} activeOpacity={isSavingFilters ? 1 : 0.7}>
            <Text style={[styles.resetText, { color: colors.primary }]}>Reset</Text>
          </TouchableOpacity>
        ),
      }} />
      <View style={[styles.scrollFrame, { marginBottom: bottomNavHeight }]}>
        <ScrollView contentContainerStyle={[styles.scrollContent, Platform.OS === "web" && styles.scrollContentWeb]} showsVerticalScrollIndicator={false}>
          <View style={styles.brandRow}>
            <AppBrandBadge />
          </View>

          <View style={styles.section}>
            <View style={styles.sectionHeader}><MapPin size={16} color={colors.accent} /><Text style={[styles.sectionTitle, { color: colors.foreground }]}>Where you live now</Text></View>
            <View style={[styles.locationCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <View style={[styles.locationIcon, { backgroundColor: colors.primary + "18" }]}>
                <MapPin size={18} color={colors.primary} />
              </View>
              <View style={styles.locationTextBlock}>
                <Text style={[styles.locationTitle, { color: colors.foreground }]}>{currentLocationLabel}</Text>
                <Text style={[styles.locationDesc, { color: colors.mutedForeground }]}>Distance filters use your saved device location. Public profiles only show city and country.</Text>
              </View>
            </View>
          </View>

          <View style={styles.section}>
            <View style={styles.sectionHeader}><MapPin size={16} color={colors.accent} /><Text style={[styles.sectionTitle, { color: colors.foreground }]}>Distance</Text></View>
            <DistanceSlider
              value={selectedDistanceKm}
              disabled={isSavingFilters}
              colors={colors}
              onChange={(value) => setSelectedDistance(`${value} km`)}
            />
          </View>

          <View style={styles.section}>
            <View style={styles.sectionHeader}><Calendar size={16} color={colors.accent} /><Text style={[styles.sectionTitle, { color: colors.foreground }]}>Age Range</Text></View>
            <AgeRangeSlider
              minAge={selectedAgeBounds.min}
              maxAge={selectedAgeBounds.max}
              disabled={isSavingFilters}
              colors={colors}
              onChange={(minAge, maxAge) => setSelectedAge(`${minAge}-${maxAge}`)}
            />
          </View>

          {[
            { title: "Show Me", icon: Heart, iconColor: colors.primary, options: GENDER_OPTIONS, selected: selectedGender, setter: setSelectedGender },
            { title: "Dating Intent", icon: Sparkles, iconColor: colors.accent, options: INTENT_OPTIONS, selected: selectedIntent, setter: setSelectedIntent },
            { title: "Kurdish Region", icon: Globe, iconColor: colors.accent, options: REGIONS, selected: selectedRegion, setter: setSelectedRegion },
          ].map((section) => (
            <View key={section.title} style={styles.section}>
              <View style={styles.sectionHeader}><section.icon size={16} color={section.iconColor} /><Text style={[styles.sectionTitle, { color: colors.foreground }]}>{section.title}</Text></View>
              <View accessibilityRole="radiogroup" accessibilityLabel={t(section.title)} style={styles.chipRow}>
                {section.options.map((opt) => (
                  <TouchableOpacity
                    key={opt}
                    testID={`swipe-filter-${section.title.toLowerCase().replace(/\s+/g, "-")}-${opt.toLowerCase().replace(/\s+/g, "-")}`}
                    accessibilityRole="radio"
                    accessibilityLabel={`${t(section.title)}: ${t(opt)}`}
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
                <View
                  testID={`${toggle.testID}-row`}
                  style={[styles.toggleRow, isSavingFilters && styles.disabledControl]}
                >
                  <View style={styles.toggleInfo}>
                    {toggle.icon}
                    <View><Text style={[styles.toggleLabel, { color: colors.foreground }]}>{toggle.label}</Text><Text style={[styles.toggleDesc, { color: colors.mutedForeground }]}>{toggle.desc}</Text></View>
                  </View>
                  <Switch testID={toggle.testID} accessibilityLabel={`Toggle ${toggle.label}`} accessibilityState={{ checked: toggle.value, disabled: isSavingFilters, busy: isSavingFilters }} style={styles.switchControl} value={toggle.value} disabled={isSavingFilters} onValueChange={toggle.setter} trackColor={{ false: colors.border, true: colors.primary }} thumbColor={colors.isDark ? colors.foreground : "#FFFFFF"} />
                </View>
                {idx < arr.length - 1 && <View style={[styles.toggleDivider, { backgroundColor: colors.border }]} />}
              </View>
            ))}
          </View>

          <View testID="swipe-filters-advanced" style={styles.section}>
            <View style={styles.sectionHeader}><SlidersHorizontal size={16} color={colors.primary} /><Text style={[styles.sectionTitle, { color: colors.foreground }]}>Advanced Filters</Text></View>
            {advancedChoices.map(choice => (
              <DropdownChoicePicker
                key={choice.key}
                label={choice.label}
                value={discoveryFilters[choice.key]}
                options={[{ label: "Any", value: "" }, ...choice.options]}
                placeholder="Any"
                icon={choice.icon}
                searchable={choice.key !== "smoking"}
                disabled={isSavingFilters}
                testIDPrefix={`swipe-filter-${choice.key}`}
                onChange={value => {
                  if (!isSavingFilters) setDiscoveryFilters(current => readDiscoveryFilters({ ...current, [choice.key]: value }));
                }}
              />
            ))}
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
  screen: { flex: 1 }, scrollFrame: { flex: 1, overflow: "hidden" }, scrollContent: { paddingBottom: 130 }, scrollContentWeb: { paddingBottom: 160 },
  resetButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: 6 },
  resetText: { fontSize: 14, fontWeight: "600" as const },
  brandRow: { alignItems: "center", paddingTop: 8, paddingBottom: 4 },
  section: { paddingHorizontal: 16, paddingTop: 14 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 },
  sectionTitle: { fontSize: 16, fontWeight: "700" as const },
  locationCard: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  locationIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  locationTextBlock: { flex: 1 },
  locationTitle: { fontSize: 15, fontWeight: "700" as const },
  locationDesc: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  sliderCard: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 14 },
  sliderHeader: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12 },
  sliderTitle: { fontSize: 20, fontWeight: "500" as const },
  sliderValue: { fontSize: 24, fontWeight: "500" as const },
  sliderTrackWrap: { height: 54, justifyContent: "center", marginTop: 8 },
  sliderTrack: { position: "absolute", left: 0, right: 0, height: 4, borderRadius: 999 },
  sliderFill: { position: "absolute", left: 0, height: 4, borderRadius: 999 },
  rangeFill: { position: "absolute", height: 4, borderRadius: 999 },
  sliderThumb: {
    position: "absolute",
    width: 34,
    height: 34,
    marginLeft: -17,
    borderRadius: 17,
    borderWidth: 2,
    shadowColor: "#000",
    shadowOpacity: 0.14,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  sliderScale: { flexDirection: "row", justifyContent: "space-between", marginTop: -2 },
  scaleLabel: { fontSize: 12, fontWeight: "600" as const },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 44, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 10, borderWidth: 1, justifyContent: "center" },
  chipText: { fontSize: 13, fontWeight: "600" as const },
  toggleSection: { marginHorizontal: 16, marginTop: 18, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  toggleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 14 },
  toggleInfo: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1 },
  toggleLabel: { fontSize: 14, fontWeight: "600" as const },
  toggleDesc: { fontSize: 12, marginTop: 1 },
  switchControl: { minWidth: 44, minHeight: 44 },
  toggleDivider: { height: StyleSheet.hairlineWidth, marginLeft: 44 },
  onlineDot: { width: 16, height: 16, borderRadius: 8 },
  saveNotice: { fontSize: 12, textAlign: "center", marginTop: 14 },
  applyCard: { marginHorizontal: 16, marginTop: 18, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, padding: 10 },
  applyBtn: { borderRadius: 8, paddingVertical: 16, alignItems: "center" },
  applyBtnText: { fontSize: 16, fontWeight: "700" as const },
  disabledControl: { opacity: 0.55 },
});

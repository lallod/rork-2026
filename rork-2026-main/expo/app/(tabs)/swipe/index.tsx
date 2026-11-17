import React, { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { View, StyleSheet, Animated, PanResponder, Platform, useWindowDimensions } from "react-native";
import { LocalizedActivityIndicator as ActivityIndicator, LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";

import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import * as Haptics from "@/lib/ui/haptics";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X, Heart, Star, RotateCcw, SlidersHorizontal, Crown } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";
import type { UserProfile } from "@/types/domain";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { prioritizeDiscoveryCity } from "@/lib/settings/discoveryCity";
import SwipeCard from "@/components/SwipeCard";
import MatchOverlay from "@/components/MatchOverlay";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { fetchLiveProfiles } from "@/lib/api/profiles";
import { fetchLiveDatingActions, removeLiveDatingAction, saveLiveDatingAction } from "@/lib/api/social";
import { fetchLiveUserPreferences, LiveUserPreference, updateLiveUserPreferences } from "@/lib/api/settings";
import { fetchLiveMembership } from "@/lib/api/membership";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { openChat } from "@/lib/routing/chat";
import { platformShadow } from "@/lib/ui/shadows";
import { fetchLocalUserPreferences, updateLocalUserPreferences } from "@/lib/settings/localPreferences";
import { fetchLocalMembership } from "@/lib/membership/localMembership";
import { clearLocalDatingActions, fetchLocalDatingActions, removeLocalDatingAction, saveLocalDatingAction, type LocalDatingAction, type LocalDatingActionType } from "@/lib/social/localDatingActions";
import { formatDailyDatingLimitLabel, getDailyDatingLimits, hasReachedDailyDatingLimit } from "@/lib/social/datingLimits";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { getProfileCompletionReport } from "@/lib/profiles/profileCompletion";
import { isProfileHiddenOrBlocked } from "@/lib/safety/profileVisibility";
import { BOTTOM_NAV_CONTENT_HEIGHT, swipeCardHeight } from "@/lib/ui/mobileLayout";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { EMPTY_DISCOVERY_FILTERS, matchesDiscoveryFilters, readDiscoveryFilters } from "@/lib/social/discoveryFilters";

const USE_NATIVE_DRIVER = Platform.OS !== "web";
const WEB_MIN_STAGE_HEIGHT = 640;
const WEB_HEADER_HEIGHT = 56;
const WEB_ACTION_BAR_HEIGHT = 66;
const WEB_VERTICAL_GAP = 8;
const WEB_MAX_CARD_WIDTH = 560;
const DEFAULT_FILTERS: Pick<LiveUserPreference, "ageRange" | "distance" | "genderPreference" | "intent" | "region" | "verifiedOnly" | "onlineOnly" | "withPhotosOnly" | "hiddenProfileIds" | "blockedProfileIds"> = {
  ageRange: "24-34",
  distance: "80 km",
  genderPreference: "Women",
  intent: "Any",
  region: "All",
  verifiedOnly: false,
  onlineOnly: false,
  withPhotosOnly: true,
  hiddenProfileIds: [],
  blockedProfileIds: [],
};

const RESETTABLE_DATING_FILTERS: Pick<LiveUserPreference, "ageRange" | "distance" | "genderPreference" | "intent" | "region" | "verifiedOnly" | "onlineOnly" | "withPhotosOnly" | "privacyPreferences"> = {
  ageRange: DEFAULT_FILTERS.ageRange,
  distance: DEFAULT_FILTERS.distance,
  genderPreference: DEFAULT_FILTERS.genderPreference,
  intent: DEFAULT_FILTERS.intent,
  region: DEFAULT_FILTERS.region,
  verifiedOnly: DEFAULT_FILTERS.verifiedOnly,
  onlineOnly: DEFAULT_FILTERS.onlineOnly,
  withPhotosOnly: DEFAULT_FILTERS.withPhotosOnly,
  privacyPreferences: { discoveryFilters: EMPTY_DISCOVERY_FILTERS },
};

function preferredGenderForUser(gender?: string) {
  if (gender === "female") return "Men";
  if (gender === "non-binary") return "Everyone";
  return "Women";
}

type SwipeHistoryEntry = {
  direction: "left" | "right" | "up";
  index: number;
  profile: UserProfile;
};

function parseDistance(distance: string) {
  const normalized = distance.replace(",", "");
  const match = normalized.match(/\d+/);
  return match ? Number(match[0]) : null;
}

function matchesAgeRange(age: number, range?: string) {
  if (!range) {
    return true;
  }
  if (!Number.isFinite(age) || age <= 0) {
    return false;
  }

  if (range.endsWith("+")) {
    const minAge = Number(range.replace("+", ""));
    return Number.isFinite(minAge) ? age >= minAge : true;
  }

  const [minAge, maxAge] = range.split("-").map((part) => Number(part.trim()));
  if (!Number.isFinite(minAge) || !Number.isFinite(maxAge)) {
    return true;
  }

  return age >= minAge && age <= maxAge;
}

function matchesDistance(distance: string, selectedDistance?: string) {
  if (!selectedDistance || selectedDistance === "Worldwide" || selectedDistance === "Anywhere") {
    return true;
  }

  const profileDistance = parseDistance(distance);
  const maxDistance = parseDistance(selectedDistance);
  if (profileDistance === null || maxDistance === null) {
    return false;
  }

  return profileDistance <= maxDistance;
}

function matchesRegion(profile: UserProfile, region?: string) {
  if (!region || region === "All") {
    return true;
  }

  if (region === "Diaspora") {
    const locationText = `${profile.location} ${profile.hometown ?? ""}`.toLowerCase();
    return !["erbil", "sulaymaniyah", "duhok", "kirkuk"].some((city) => locationText.includes(city));
  }

  const searchable = `${profile.region} ${profile.hometown ?? ""} ${profile.location}`.toLowerCase();
  return searchable.includes(region.toLowerCase());
}

function matchesGenderPreference(profile: UserProfile, genderPreference?: string) {
  if (!genderPreference || genderPreference === "Everyone") {
    return true;
  }

  const normalizedPreference = genderPreference.toLowerCase();
  if (!profile.gender) {
    return false;
  }
  if (normalizedPreference === "women") return profile.gender === "female";
  if (normalizedPreference === "men") return profile.gender === "male";
  if (normalizedPreference === "non-binary") return profile.gender === "non-binary";
  return true;
}

function matchesIntent(profile: UserProfile, intent?: string) {
  if (!intent || intent === "Any") {
    return true;
  }

  const profileIntent = profile.dating.lookingFor?.toLowerCase();
  if (!profileIntent) {
    return false;
  }
  return profileIntent === intent.toLowerCase();
}

function isSameLocalDay(value: string, now = new Date()) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toDateString() === now.toDateString();
}

function filterProfiles(profiles: UserProfile[], preferences: Partial<LiveUserPreference>) {
  const discoveryFilters = readDiscoveryFilters(preferences.privacyPreferences?.discoveryFilters);
  return profiles.filter((profile) => {
    if (!isPublicProfile(profile)) return false;
    if (profile.role && profile.role !== "member") return false;
    if (isProfileHiddenOrBlocked(profile.id, preferences.hiddenProfileIds, preferences.blockedProfileIds)) return false;
    if (!matchesAgeRange(profile.age, preferences.ageRange)) return false;
    if (!matchesDistance(profile.distance, preferences.distance)) return false;
    if (!matchesGenderPreference(profile, preferences.genderPreference)) return false;
    if (!matchesIntent(profile, preferences.intent)) return false;
    if (!matchesRegion(profile, preferences.region)) return false;
    if (preferences.verifiedOnly && !profile.verified) return false;
    if (preferences.onlineOnly && !profile.online) return false;
    if ((preferences.withPhotosOnly ?? true) && profile.photos.length === 0 && !profile.avatar) return false;
    if (!matchesDiscoveryFilters(profile, discoveryFilters)) return false;
    return true;
  });
}

function AnimatedActionButton({ onPress, style, children, large = false, testID, accessibilityLabel, disabled = false }: { onPress: () => void; style: object; children: React.ReactNode; large?: boolean; testID?: string; accessibilityLabel: string; disabled?: boolean }) {
  const reducedMotion = useReducedMotion();
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const handlePress = useCallback(() => {
    if (disabled) {
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (!reducedMotion) Animated.sequence([
      Animated.timing(scaleAnim, { toValue: 0.88, duration: 80, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.spring(scaleAnim, { toValue: 1, speed: 18, bounciness: 10, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
    onPress();
  }, [disabled, onPress, scaleAnim, reducedMotion]);

  return (
    <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
      <TouchableOpacity
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled }}
        aria-disabled={disabled}
        style={[large ? styles.actionLarge : styles.actionSmall, style]}
        onPress={handlePress}
        activeOpacity={disabled ? 1 : 0.7}
        disabled={disabled}
      >
        {children}
      </TouchableOpacity>
    </Animated.View>
  );
}

export default function SwipeScreen() {
  const { authUserId, dataSourceMode } = useAppAccess();
  return <SwipeContent key={JSON.stringify([authUserId, dataSourceMode])} />;
}

function SwipeContent() {
  const reducedMotion = useReducedMotion();
  const params = useLocalSearchParams<{ notice?: string | string[] }>();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [showMatch, setShowMatch] = useState(false);
  const [matchedProfile, setMatchedProfile] = useState<UserProfile | null>(null);
  const [swipeHistory, setSwipeHistory] = useState<SwipeHistoryEntry[]>([]);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [localDismissedProfileIds, setLocalDismissedProfileIds] = useState<Set<string>>(() => new Set());
  const [isSwiping, setIsSwiping] = useState(false);
  const swipePending = useRef(false);
  const [isResettingSwipes, setIsResettingSwipes] = useState(false);
  const [isResettingFilters, setIsResettingFilters] = useState(false);
  const position = useRef(new Animated.ValueXY()).current;
  const insets = useSafeAreaInsets();
  const [nativeStageHeight, setNativeStageHeight] = useState(0);
  const [noticeHeight, setNoticeHeight] = useState(0);
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [measuredHeaderHeight, setMeasuredHeaderHeight] = useState(WEB_HEADER_HEIGHT);
  const { colors } = useTheme();
  const { dataSourceMode, authUserId } = useAppAccess();
  const { currentUser, profiles: appProfiles, isLoading: isAppDataLoading, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const swipeAccount = useSettingsAccount(liveCurrentUserId, dataSourceMode);
  useEffect(() => () => { position.stopAnimation(); }, [position]);
  const preferencesQueryKey = useMemo(() => queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode), [dataSourceMode, liveCurrentUserId]);
  const membershipQueryKey = useMemo(() => queryKeys.membership.current(liveCurrentUserId, dataSourceMode), [dataSourceMode, liveCurrentUserId]);
  const datingActionsQueryKey = useMemo(
    () => isLiveMode ? queryKeys.profiles.liveDatingActions(liveCurrentUserId) : queryKeys.profiles.localDatingActions(liveCurrentUserId),
    [isLiveMode, liveCurrentUserId],
  );
  const routeNotice = Array.isArray(params.notice) ? params.notice[0] : params.notice;

  const preferencesQuery = useQuery({
    queryKey: preferencesQueryKey,
    queryFn: () => isLiveMode ? fetchLiveUserPreferences(liveCurrentUserId) : fetchLocalUserPreferences(liveCurrentUserId),
    enabled: isLiveMode ? !isCurrentUserLoading && Boolean(liveCurrentUserId) : Boolean(liveCurrentUserId),
    refetchOnMount: "always",
  });
  const membershipQuery = useQuery({
    queryKey: membershipQueryKey,
    queryFn: () => isLiveMode ? fetchLiveMembership(liveCurrentUserId) : fetchLocalMembership(liveCurrentUserId),
    enabled: isLiveMode ? !isCurrentUserLoading && Boolean(liveCurrentUserId) : Boolean(liveCurrentUserId),
    refetchOnMount: "always",
  });
  const datingActionsQuery = useQuery({
    queryKey: datingActionsQueryKey,
    queryFn: () => isLiveMode ? fetchLiveDatingActions(liveCurrentUserId) : fetchLocalDatingActions(liveCurrentUserId),
    enabled: isLiveMode ? !isCurrentUserLoading && Boolean(liveCurrentUserId) : Boolean(liveCurrentUserId),
    refetchOnMount: "always",
  });
  const liveProfilesQuery = useQuery({
    queryKey: queryKeys.profiles.live,
    queryFn: fetchLiveProfiles,
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    refetchOnMount: "always",
    staleTime: 30_000,
  });

  const smartDefaultFilters = useMemo(() => ({
    ...DEFAULT_FILTERS,
    genderPreference: preferredGenderForUser(currentUser.gender),
  }), [currentUser.gender]);
  const retryDatingQueries = useCallback(() => Promise.allSettled([
    liveProfilesQuery.refetch(),
    preferencesQuery.refetch(),
    datingActionsQuery.refetch(),
    membershipQuery.refetch(),
  ]), [datingActionsQuery, liveProfilesQuery, membershipQuery, preferencesQuery]);
  const activeFilters = useMemo(() => ({
    ...smartDefaultFilters,
    ...(preferencesQuery.data ?? {}),
  }), [preferencesQuery.data, smartDefaultFilters]);
  const discoveryFilterKey = JSON.stringify(readDiscoveryFilters(activeFilters.privacyPreferences?.discoveryFilters));

  useEffect(() => {
    if (routeNotice === "filters-saved") {
      setActionNotice("Filters saved");
    }
  }, [routeNotice]);
  const localActedProfileIds = useMemo(
    () => new Set((datingActionsQuery.data ?? []).map((action) => toLiveUserId(action.profileId))),
    [datingActionsQuery.data],
  );
  const actedProfileIds = localActedProfileIds;
  const activeDailyLimitMax = useMemo(
    () => getDailyDatingLimits(membershipQuery.data, !isLiveMode && currentUser.premium),
    [currentUser.premium, isLiveMode, membershipQuery.data],
  );
  const dailyLimits = useMemo(() => {
    const todayActions = (datingActionsQuery.data ?? []).filter((action) => !action.isSynthetic && isSameLocalDay(action.createdAt));
    return {
      likes: {
        used: todayActions.filter((action) => action.action === "like").length,
        max: activeDailyLimitMax.likes,
      },
      superlikes: {
        used: todayActions.filter((action) => action.action === "superlike").length,
        max: activeDailyLimitMax.superlikes,
      },
    };
  }, [activeDailyLimitMax.likes, activeDailyLimitMax.superlikes, datingActionsQuery.data]);

  const hidePassedProfile = useCallback(async (profile: UserProfile) => {
    if (!liveCurrentUserId || !swipeAccount.isCurrent()) {
      throw new Error("Missing current user");
    }
    const passedProfileId = toLiveUserId(profile.id);
    const currentPreferences = queryClient.getQueryData<LiveUserPreference>(preferencesQueryKey);
    const currentHiddenIds = currentPreferences?.hiddenProfileIds ?? activeFilters.hiddenProfileIds ?? [];
    const nextHiddenIds = [...currentHiddenIds, passedProfileId].filter((id, index, all) => all.findIndex((candidate) => isSameLiveUserId(candidate, id)) === index);

    const preferences = isLiveMode
      ? await updateLiveUserPreferences({ hiddenProfileIds: nextHiddenIds }, liveCurrentUserId)
      : await updateLocalUserPreferences({ hiddenProfileIds: nextHiddenIds }, liveCurrentUserId);
    if (!swipeAccount.isCurrent()) return;
    queryClient.setQueryData(preferencesQueryKey, preferences);
  }, [activeFilters.hiddenProfileIds, isLiveMode, liveCurrentUserId, preferencesQueryKey, queryClient, swipeAccount]);

  const unhidePassedProfile = useCallback(async (profile: UserProfile) => {
    if (!liveCurrentUserId || !swipeAccount.isCurrent()) {
      throw new Error("Missing current user");
    }
    const passedProfileId = toLiveUserId(profile.id);
    const currentPreferences = queryClient.getQueryData<LiveUserPreference>(preferencesQueryKey);
    const currentHiddenIds = currentPreferences?.hiddenProfileIds ?? activeFilters.hiddenProfileIds ?? [];
    const nextHiddenIds = currentHiddenIds.filter((id) => !isSameLiveUserId(id, passedProfileId));

    const preferences = isLiveMode
      ? await updateLiveUserPreferences({ hiddenProfileIds: nextHiddenIds }, liveCurrentUserId)
      : await updateLocalUserPreferences({ hiddenProfileIds: nextHiddenIds }, liveCurrentUserId);
    if (swipeAccount.isCurrent()) queryClient.setQueryData(preferencesQueryKey, preferences);
  }, [activeFilters.hiddenProfileIds, isLiveMode, liveCurrentUserId, preferencesQueryKey, queryClient, swipeAccount]);

  const removeProfileAction = useCallback(async (profile: UserProfile) => {
    if (!liveCurrentUserId || !swipeAccount.isCurrent()) {
      throw new Error("Missing current user");
    }
    if (isLiveMode) {
      await removeLiveDatingAction(liveCurrentUserId, profile.id, swipeAccount.isCurrent);
      if (!swipeAccount.isCurrent()) return;
      queryClient.setQueryData<LocalDatingAction[]>(datingActionsQueryKey, (previous = []) => (
        previous.filter((action) => !isSameLiveUserId(action.profileId, profile.id))
      ));
      return;
    }
    const nextActions = await removeLocalDatingAction(liveCurrentUserId, profile.id);
    if (!swipeAccount.isCurrent()) return;
    queryClient.setQueryData<LocalDatingAction[]>(datingActionsQueryKey, nextActions);
  }, [datingActionsQueryKey, isLiveMode, liveCurrentUserId, queryClient, swipeAccount]);

  const restoreFailedSwipe = useCallback((profile: UserProfile, index: number) => {
    setLocalDismissedProfileIds((previous) => {
      const next = new Set(previous);
      next.delete(toLiveUserId(profile.id));
      return next;
    });
    setSwipeHistory((previous) => previous.filter((entry) => (
      entry.index !== index || !isSameLiveUserId(entry.profile.id, profile.id)
    )));
    setCurrentIndex((previous) => Math.min(previous, index));
    position.setValue({ x: 0, y: 0 });
  }, [position]);

  const candidateProfiles = useMemo(
    () => isLiveMode ? (liveProfilesQuery.data ?? []) : appProfiles,
    [appProfiles, isLiveMode, liveProfilesQuery.data],
  );
  const filteredProfiles = useMemo(
    () => prioritizeDiscoveryCity(filterProfiles(candidateProfiles, activeFilters).filter((profile) => {
      const profileId = toLiveUserId(profile.id);
      if (profile.id === "me" || isSameLiveUserId(profile.id, currentUser.id) || isSameLiveUserId(profile.id, liveCurrentUserId)) {
        return false;
      }
      return !actedProfileIds.has(profileId) && !localDismissedProfileIds.has(profileId);
    }), activeFilters.city, (profile) => profile),
    [actedProfileIds, activeFilters, candidateProfiles, currentUser.id, liveCurrentUserId, localDismissedProfileIds],
  );

  useEffect(() => {
    setCurrentIndex(0);
    setSwipeHistory([]);
    setLocalDismissedProfileIds(new Set());
    position.setValue({ x: 0, y: 0 });
  }, [activeFilters.city, activeFilters.ageRange, activeFilters.distance, activeFilters.genderPreference, activeFilters.intent, activeFilters.onlineOnly, activeFilters.region, activeFilters.verifiedOnly, activeFilters.withPhotosOnly, discoveryFilterKey, position]);

  const stageWidth = Platform.OS === "web" ? Math.min(windowWidth - 18, WEB_MAX_CARD_WIDTH) : Math.min(windowWidth, 430);
  const swipeThreshold = stageWidth * 0.25;
  const rotate = position.x.interpolate({ inputRange: [-stageWidth, 0, stageWidth], outputRange: ["-10deg", "0deg", "10deg"], extrapolate: "clamp" });
  const likeOpacity = position.x.interpolate({ inputRange: [0, stageWidth * 0.15], outputRange: [0, 1], extrapolate: "clamp" });
  const nopeOpacity = position.x.interpolate({ inputRange: [-stageWidth * 0.15, 0], outputRange: [1, 0], extrapolate: "clamp" });
  const nextCardScale = position.x.interpolate({ inputRange: [-stageWidth, 0, stageWidth], outputRange: [1, 0.95, 1], extrapolate: "clamp" });
  const nextCardOpacity = position.x.interpolate({ inputRange: [-stageWidth, 0, stageWidth], outputRange: [1, 0.7, 1], extrapolate: "clamp" });

  const syncSwipeAction = useCallback(async (profile: UserProfile, direction: "left" | "right" | "up", swipedIndex: number) => {
    if (!swipeAccount.isCurrent()) return;
    if (direction === "left") {
      try {
        if (!profile.isSynthetic) await hidePassedProfile(profile);
        if (!swipeAccount.isCurrent()) return;
        if (isLiveMode) {
          const savedAction = await saveLiveDatingAction(liveCurrentUserId, profile.id, "pass", swipeAccount.isCurrent);
          if (!swipeAccount.isCurrent()) return;
          queryClient.setQueryData<LocalDatingAction[]>(datingActionsQueryKey, (previous = []) => [
            savedAction,
            ...previous.filter((action) => !isSameLiveUserId(action.profileId, profile.id)),
          ]);
          void queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations(liveCurrentUserId) });
          void queryClient.invalidateQueries({ queryKey: queryKeys.messages.matches(liveCurrentUserId) });
        } else {
          const nextActions = await saveLocalDatingAction(liveCurrentUserId, profile.id, "pass");
          if (!swipeAccount.isCurrent()) return;
          queryClient.setQueryData<LocalDatingAction[]>(datingActionsQueryKey, nextActions);
        }
        setActionNotice(profile.isSynthetic
          ? "AI test profile passed"
          : isLiveMode ? "Profile passed and hidden from dating" : "Profile passed");
      } catch {
        if (!swipeAccount.isCurrent()) return;
        restoreFailedSwipe(profile, swipedIndex);
        void queryClient.invalidateQueries({ queryKey: datingActionsQueryKey });
        void queryClient.invalidateQueries({ queryKey: preferencesQueryKey });
        setActionNotice("Could not save pass action. Try again.");
      }
      return;
    }

    const actionLabel = direction === "up" ? "Super Like" : "Like";
    if (!isLiveMode) {
      try {
        const actionType: LocalDatingActionType = direction === "up" ? "superlike" : "like";
        const nextActions = await saveLocalDatingAction(liveCurrentUserId, profile.id, actionType);
        if (!swipeAccount.isCurrent()) return;
        queryClient.setQueryData<LocalDatingAction[]>(datingActionsQueryKey, nextActions);
        setActionNotice(`${actionLabel} saved`);
        if (direction === "right" && profile.compatibility >= 85) {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          setMatchedProfile(profile);
          setShowMatch(true);
        }
      } catch {
        if (!swipeAccount.isCurrent()) return;
        restoreFailedSwipe(profile, swipedIndex);
        void queryClient.invalidateQueries({ queryKey: datingActionsQueryKey });
        setActionNotice(`Could not save ${actionLabel.toLowerCase()}`);
      }
      return;
    }

    try {
      const actionType: LocalDatingActionType = direction === "up" ? "superlike" : "like";
      const savedAction = await saveLiveDatingAction(liveCurrentUserId, profile.id, actionType, swipeAccount.isCurrent);
      if (!swipeAccount.isCurrent()) return;
      queryClient.setQueryData<LocalDatingAction[]>(datingActionsQueryKey, (previous = []) => [
        savedAction,
        ...previous.filter((action) => !isSameLiveUserId(action.profileId, profile.id)),
      ]);
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.live(liveCurrentUserId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations(liveCurrentUserId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages.matches(liveCurrentUserId) });
      if (savedAction.matched) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setMatchedProfile(profile);
        setShowMatch(true);
        setActionNotice("It's a match");
      } else {
        setActionNotice(profile.isSynthetic
          ? `Test ${actionLabel.toLowerCase()} saved. AI test profiles do not create real matches.`
          : `${actionLabel} sent`);
      }
    } catch {
      if (!swipeAccount.isCurrent()) return;
      restoreFailedSwipe(profile, swipedIndex);
      void queryClient.invalidateQueries({ queryKey: datingActionsQueryKey });
      setActionNotice(`Could not sync ${actionLabel.toLowerCase()}. Try again.`);
    }
  }, [datingActionsQueryKey, hidePassedProfile, isLiveMode, liveCurrentUserId, queryClient, restoreFailedSwipe, preferencesQueryKey, swipeAccount]);

  const swipeCard = useCallback((direction: "left" | "right" | "up") => {
    if (swipePending.current || isSwiping || !swipeAccount.isCurrent()) {
      return;
    }

    if (isLiveMode && !liveCurrentUserId) {
      setActionNotice("Wait for your profile to finish loading before swiping.");
      return;
    }

    if (direction === "right" && hasReachedDailyDatingLimit(dailyLimits.likes.used, dailyLimits.likes.max)) {
      setActionNotice("Daily like limit reached. Upgrade for more likes.");
      return;
    }
    if (direction === "up" && hasReachedDailyDatingLimit(dailyLimits.superlikes.used, dailyLimits.superlikes.max)) {
      setActionNotice("Daily Super Like limit reached");
      return;
    }

    const exitDistance = stageWidth * 1.5;
    const toValue = direction === "left" ? { x: -exitDistance, y: 0 } : direction === "right" ? { x: exitDistance, y: 0 } : { x: 0, y: -exitDistance };
    const currentProfile = filteredProfiles[currentIndex];
    if (!currentProfile) return;
    swipePending.current = true;
    setIsSwiping(true);
    const transition = reducedMotion
      ? Animated.timing(position, { toValue: { x: 0, y: 0 }, duration: 0, useNativeDriver: USE_NATIVE_DRIVER })
      : Animated.spring(position, { toValue, useNativeDriver: USE_NATIVE_DRIVER, speed: 20, bounciness: 0 });
    transition.start(({ finished }) => {
      if (!finished || !swipeAccount.isCurrent()) {
        swipePending.current = false;
        if (swipeAccount.isCurrent()) { position.setValue({ x: 0, y: 0 }); setIsSwiping(false); }
        return;
      }
      if (currentProfile) {
        setSwipeHistory((previous) => [...previous, { direction, index: currentIndex, profile: currentProfile }]);
        setLocalDismissedProfileIds((previous) => {
          const next = new Set(previous);
          next.add(toLiveUserId(currentProfile.id));
          return next;
        });
      }
      position.setValue({ x: 0, y: 0 });
      if (currentProfile) {
        void syncSwipeAction(currentProfile, direction, currentIndex).finally(() => {
          swipePending.current = false;
          if (swipeAccount.isCurrent()) setIsSwiping(false);
        });
      } else {
        setIsSwiping(false);
      }
    });
  }, [currentIndex, dailyLimits.likes.max, dailyLimits.likes.used, dailyLimits.superlikes.max, dailyLimits.superlikes.used, filteredProfiles, isLiveMode, isSwiping, liveCurrentUserId, position, stageWidth, syncSwipeAction, reducedMotion, swipeAccount]);

  const panResponder = useMemo(
    () => PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gs) => !isSwiping && (Math.abs(gs.dx) > 6 || Math.abs(gs.dy) > 6),
      onPanResponderMove: (_, gs) => { position.setValue({ x: gs.dx, y: gs.dy }); },
      onPanResponderRelease: (_, gs) => {
        if (isSwiping) {
          return;
        }
        if (gs.dx > swipeThreshold) swipeCard("right");
        else if (gs.dx < -swipeThreshold) swipeCard("left");
        else if (gs.dy < -swipeThreshold) swipeCard("up");
        else if (reducedMotion) position.setValue({ x: 0, y: 0 });
        else Animated.spring(position, { toValue: { x: 0, y: 0 }, useNativeDriver: USE_NATIVE_DRIVER, speed: 20, bounciness: 8 }).start();
      },
    }),
    [isSwiping, position, swipeCard, swipeThreshold, reducedMotion],
  );

  const handleAction = useCallback((action: "nope" | "like" | "superlike" | "rewind") => {
    if (!swipeAccount.isCurrent() || swipePending.current || isSwiping) {
      return;
    }

    if (action === "rewind") {
      const previousEntry = swipeHistory[swipeHistory.length - 1];
      if (!previousEntry) { setActionNotice("No swipe to undo"); return; }
      swipePending.current = true;
      setIsSwiping(true);
      void (async () => {
        try {
          await removeProfileAction(previousEntry.profile);
          if (!swipeAccount.isCurrent()) return;
          if (previousEntry.direction === "left" && !previousEntry.profile.isSynthetic) await unhidePassedProfile(previousEntry.profile);
          if (!swipeAccount.isCurrent()) return;
          restoreFailedSwipe(previousEntry.profile, previousEntry.index);
          void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.live(liveCurrentUserId) });
          void queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations(liveCurrentUserId) });
          void queryClient.invalidateQueries({ queryKey: queryKeys.messages.matches(liveCurrentUserId) });
          setActionNotice("Last swipe undone");
        } catch {
          if (swipeAccount.isCurrent()) setActionNotice("Could not undo saved swipe");
        } finally {
          swipePending.current = false;
          if (swipeAccount.isCurrent()) setIsSwiping(false);
        }
      })();
      return;
    }

    if (action === "nope") swipeCard("left");
    else if (action === "like") swipeCard("right");
    else if (action === "superlike") swipeCard("up");
  }, [isSwiping, liveCurrentUserId, queryClient, removeProfileAction, restoreFailedSwipe, swipeAccount, swipeCard, swipeHistory, unhidePassedProfile]);

  const resetLocalSwipes = useCallback(async () => {
    if (isLiveMode || isResettingSwipes) {
      return;
    }

    setIsResettingSwipes(true);
    try {
      const passedProfileIds = (datingActionsQuery.data ?? [])
        .filter((action) => action.action === "pass")
        .map((action) => toLiveUserId(action.profileId));
      const currentHiddenIds = queryClient.getQueryData<LiveUserPreference>(preferencesQueryKey)?.hiddenProfileIds ?? activeFilters.hiddenProfileIds ?? [];
      const nextHiddenIds = currentHiddenIds.filter((profileId) => (
        !passedProfileIds.some((passedProfileId) => isSameLiveUserId(passedProfileId, profileId))
      ));

      await clearLocalDatingActions(liveCurrentUserId);
      const preferences = await updateLocalUserPreferences({ hiddenProfileIds: nextHiddenIds }, liveCurrentUserId);
      queryClient.setQueryData<LocalDatingAction[]>(datingActionsQueryKey, []);
      queryClient.setQueryData(preferencesQueryKey, preferences);
      setSwipeHistory([]);
      setLocalDismissedProfileIds(new Set());
      setCurrentIndex(0);
      position.setValue({ x: 0, y: 0 });
      setActionNotice("Profiles reset");
    } catch {
      setActionNotice("Could not reset profiles");
    } finally {
      setIsResettingSwipes(false);
    }
  }, [activeFilters.hiddenProfileIds, datingActionsQuery.data, datingActionsQueryKey, isLiveMode, isResettingSwipes, liveCurrentUserId, position, preferencesQueryKey, queryClient]);

  const resetDatingFilters = useCallback(async () => {
    if (isResettingFilters || (isLiveMode && !liveCurrentUserId)) {
      return;
    }

    setIsResettingFilters(true);
    try {
      const nextResettableFilters = {
        ...RESETTABLE_DATING_FILTERS,
        genderPreference: preferredGenderForUser(currentUser.gender),
      };
      const preferences = isLiveMode
        ? await updateLiveUserPreferences(nextResettableFilters, liveCurrentUserId)
        : await updateLocalUserPreferences(nextResettableFilters, liveCurrentUserId);
      queryClient.setQueryData(preferencesQueryKey, preferences);
      setSwipeHistory([]);
      setLocalDismissedProfileIds(new Set());
      setCurrentIndex(0);
      position.setValue({ x: 0, y: 0 });
      setActionNotice("Filters reset");
    } catch {
      setActionNotice("Could not reset filters");
    } finally {
      setIsResettingFilters(false);
    }
  }, [currentUser.gender, isLiveMode, isResettingFilters, liveCurrentUserId, position, preferencesQueryKey, queryClient]);

  const currentProfile = filteredProfiles[currentIndex];
  const nextProfile = filteredProfiles[currentIndex + 1];
  const isLoadingProfiles = isLiveMode && (isAppDataLoading || isCurrentUserLoading || preferencesQuery.isLoading || liveProfilesQuery.isLoading || datingActionsQuery.isLoading || membershipQuery.isLoading);
  const hasDatingLoadError = isLiveMode && (liveProfilesQuery.isError || preferencesQuery.isError || datingActionsQuery.isError || membershipQuery.isError);
  const isRetryingDating = liveProfilesQuery.isFetching || preferencesQuery.isFetching || datingActionsQuery.isFetching || membershipQuery.isFetching;
  const profileCompletion = useMemo(() => getProfileCompletionReport(currentUser), [currentUser]);
  const shouldCompleteProfile = !isLoadingProfiles && !profileCompletion.canUseSwipe;
  const hasProfiles = !hasDatingLoadError && !shouldCompleteProfile && !isLoadingProfiles && currentIndex < filteredProfiles.length;
  const canResetLocalSwipes = !isLiveMode && (datingActionsQuery.data?.length ?? 0) > 0;
  const likeLimitReached = hasReachedDailyDatingLimit(dailyLimits.likes.used, dailyLimits.likes.max);
  const superlikeLimitReached = hasReachedDailyDatingLimit(dailyLimits.superlikes.used, dailyLimits.superlikes.max);
  const isCompactWeb = Platform.OS === "web" && windowHeight < 520;
  const isShortWeb = Platform.OS === "web" && windowHeight < WEB_MIN_STAGE_HEIGHT;
  const maxWebCardHeight = isShortWeb ? 560 : 760;
  const noticeSpace = actionNotice ? noticeHeight + 8 : 0;
  const webReservedChrome = BOTTOM_NAV_CONTENT_HEIGHT + measuredHeaderHeight + WEB_ACTION_BAR_HEIGHT + WEB_VERTICAL_GAP + noticeSpace;
  const availableWebCardHeight = Math.max(0, windowHeight - webReservedChrome);
  const webCardStageHeight = Math.min(availableWebCardHeight, maxWebCardHeight);
  const webCardContainerStyle = Platform.OS === "web" && hasProfiles
    ? { flexGrow: 0, flexShrink: 0, flexBasis: webCardStageHeight + noticeSpace, height: webCardStageHeight + noticeSpace }
    : null;
  const webScreenStyle = Platform.OS === "web"
    ? ({ height: windowHeight, maxHeight: windowHeight, overflowX: "hidden", overflowY: "hidden" } as const)
    : null;
  const webContentStyle = Platform.OS === "web"
    ? ({ height: "100%", minHeight: 0 } as const)
    : null;
  const nativeCardStageHeight = swipeCardHeight(nativeStageHeight, noticeSpace);
  const cardStageHeight = Platform.OS === "web" ? webCardStageHeight : nativeCardStageHeight;

  if (isLiveMode && isCurrentUserError) {
    return <LiveCurrentUserState activeTab="dating" isError={isCurrentUserError} errorMessage={errorMessage} showBottomNav={false} />;
  }

  const headerContent = (
    <>
      <View style={styles.headerTopRow}>
      <View style={styles.headerLeft}>
        <AppBrandBadge compact={windowWidth < 480} markOnly={windowWidth < 420} />
      </View>
      <View style={styles.headerCenter}>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Dating</Text>
      </View>
      <View style={styles.headerRight}>
        <TouchableOpacity testID="swipe-incoming-likes-button" accessibilityRole="button" accessibilityLabel="See Who Likes You" style={[styles.filterButton, { backgroundColor: colors.secondary }]} activeOpacity={0.7} onPress={() => router.push("/incoming-likes" as never)}>
          <Heart size={19} color={colors.primary} />
        </TouchableOpacity>
        <TouchableOpacity testID="swipe-premium-button" accessibilityRole="button" accessibilityLabel="Open premium" style={[styles.premiumPill, { backgroundColor: colors.accent + "18" }]} activeOpacity={0.7} onPress={() => router.push("/premium")}>
          <Crown size={windowWidth < 480 ? 20 : 12} color={colors.accent} />{windowWidth >= 480 && <Text style={[styles.premiumText, { color: colors.accent }]}>Premium</Text>}
        </TouchableOpacity>
        <TouchableOpacity testID="swipe-filter-button" accessibilityRole="button" accessibilityLabel="Open swipe filters" style={[styles.filterButton, { backgroundColor: colors.secondary }]} activeOpacity={0.7} onPress={() => router.push("/swipe-filters")}>
          <SlidersHorizontal size={17} color={colors.primary} />
        </TouchableOpacity>
      </View>
      </View>
      {isLiveMode ? (
        <View style={[styles.liveModePill, { backgroundColor: colors.success + "14" }]}>
          <View style={[styles.liveModeDot, { backgroundColor: colors.success }]} />
          <Text style={[styles.limitText, { color: colors.success }]}>Live matching</Text>
        </View>
      ) : (
        <View style={styles.limitsRow}>
          <View style={styles.limitItem}><Heart size={13} color={likeLimitReached ? colors.warning : colors.accent} /><Text style={[styles.limitText, { color: likeLimitReached ? colors.warning : colors.mutedForeground }]}>{formatDailyDatingLimitLabel(dailyLimits.likes.used, dailyLimits.likes.max, "likes")}</Text></View>
          <View style={styles.limitItem}><Star size={13} color={superlikeLimitReached ? colors.warning : colors.gold} /><Text style={[styles.limitText, { color: superlikeLimitReached ? colors.warning : colors.mutedForeground }]}>{formatDailyDatingLimitLabel(dailyLimits.superlikes.used, dailyLimits.superlikes.max, "Super Likes")}</Text></View>
        </View>
      )}
    </>
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }, webScreenStyle]}>
      <View style={[styles.contentShell, webContentStyle]}>
        {Platform.OS === "web" ? (
          <View onLayout={(event) => setMeasuredHeaderHeight(event.nativeEvent.layout.height)} style={[styles.customHeader, { paddingTop: insets.top + 4, backgroundColor: colors.glass }]}>{headerContent}</View>
        ) : (
          <BlurView tint={colors.blurTint} intensity={60} style={[styles.customHeader, { paddingTop: insets.top + 4 }]}>{headerContent}</BlurView>
        )}

        <View style={[styles.cardContainer, webCardContainerStyle]} onLayout={Platform.OS !== "web" ? (event) => setNativeStageHeight(event.nativeEvent.layout.height) : undefined}>
          {actionNotice ? (
            <View onLayout={(event) => setNoticeHeight(event.nativeEvent.layout.height)} testID="swipe-action-notice" style={[styles.actionNotice, { backgroundColor: colors.primary + "14", borderColor: colors.primary + "33" }]}>
              <Text style={[styles.actionNoticeText, { color: colors.primary }]}>{actionNotice}</Text>
            </View>
          ) : null}

          {isLoadingProfiles ? (
            <View style={styles.emptyState} testID="swipe-loading-state">
              <ActivityIndicator accessibilityLabel="Finding profiles" aria-label="Finding profiles" color={colors.primary} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Finding profiles</Text>
              <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>Applying your filters and loading nearby matches.</Text>
            </View>
          ) : hasDatingLoadError ? (
            <View style={[styles.emptyState, isCompactWeb && styles.emptyStateCompact]} testID="swipe-error-state">
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Could not load dating</Text>
              <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>Connection unavailable. Try again.</Text>
              <TouchableOpacity testID="swipe-error-retry" accessibilityRole="button" accessibilityLabel="Retry loading dating" accessibilityState={{ disabled: isRetryingDating, busy: isRetryingDating }} disabled={isRetryingDating} onPress={() => { void retryDatingQueries(); }} style={[styles.adjustButton, { backgroundColor: colors.primary, opacity: isRetryingDating ? 0.55 : 1 }]}>
                <RotateCcw size={16} color={colors.primaryButtonText} />
                <Text style={[styles.adjustButtonText, { color: colors.primaryButtonText }]}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : shouldCompleteProfile ? (
            <View style={[styles.emptyState, isCompactWeb && styles.emptyStateCompact]} testID="swipe-profile-incomplete-state">
              {!isCompactWeb && <View style={[styles.emptyIconWrap, { backgroundColor: colors.warning + "14" }]}><Heart size={36} color={colors.warning} /></View>}
              <Text style={[styles.emptyTitle, isCompactWeb && styles.emptyTitleCompact, { color: colors.foreground }]}>Complete your profile</Text>
              <Text style={[styles.emptySubtitle, isCompactWeb && styles.emptySubtitleCompact, { color: colors.mutedForeground }]}>Finish the required dating fields before using Swipe.</Text>
              <View style={styles.missingFieldWrap}>
                {profileCompletion.missingRequiredFields.slice(0, 5).map((field) => (
                  <View key={field.key} style={[styles.missingFieldPill, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                    <Text style={[styles.missingFieldText, { color: colors.foreground }]}>{field.label}</Text>
                  </View>
                ))}
              </View>
              <TouchableOpacity testID="swipe-complete-profile" accessibilityRole="button" accessibilityLabel="Complete profile" style={[styles.adjustButton, isCompactWeb && styles.adjustButtonCompact, { backgroundColor: colors.primary }]} activeOpacity={0.7} onPress={() => router.push("/edit-profile")}>
                <Heart size={16} color={colors.primaryButtonText} />
                <Text style={[styles.adjustButtonText, isCompactWeb && styles.emptyActionTextCompact, { color: colors.primaryButtonText }]}>Complete Profile</Text>
              </TouchableOpacity>
            </View>
          ) : !hasProfiles ? (
            <View style={[styles.emptyState, isCompactWeb && styles.emptyStateCompact]}>
              {!isCompactWeb && <View style={[styles.emptyIconWrap, { backgroundColor: colors.accent + "14" }]}><Heart size={36} color={colors.accent} /></View>}
              <Text style={[styles.emptyTitle, isCompactWeb && styles.emptyTitleCompact, { color: colors.foreground }]}>No profiles match</Text>
              <Text style={[styles.emptySubtitle, isCompactWeb && styles.emptySubtitleCompact, { color: colors.mutedForeground }]}>Try expanding your age, gender, intent, region, distance, or online filters</Text>
              <View style={isCompactWeb && styles.emptyActionsCompact}>
                {swipeHistory.length > 0 ? (
                  <TouchableOpacity testID="swipe-empty-rewind" accessibilityRole="button" accessibilityLabel="Undo last swipe" style={[styles.emptyRewindButton, isCompactWeb && styles.emptyButtonCompact, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.75} onPress={() => handleAction("rewind")}>
                    <RotateCcw size={16} color={colors.warning} />
                    <Text style={[styles.emptyRewindText, isCompactWeb && styles.emptyActionTextCompact, { color: colors.foreground }]}>Undo last swipe</Text>
                  </TouchableOpacity>
                ) : null}
                {canResetLocalSwipes ? (
                  <TouchableOpacity testID="swipe-empty-reset-local" accessibilityRole="button" accessibilityLabel="Show local dating profiles again" accessibilityState={{ disabled: isResettingSwipes, busy: isResettingSwipes }} aria-disabled={isResettingSwipes} disabled={isResettingSwipes} style={[styles.emptyResetButton, isCompactWeb && styles.emptyButtonCompact, { backgroundColor: colors.card, borderColor: colors.cardBorder }, isResettingSwipes && { opacity: 0.55 }]} activeOpacity={isResettingSwipes ? 1 : 0.75} onPress={resetLocalSwipes}>
                    <RotateCcw size={16} color={colors.primary} />
                    <Text style={[styles.emptyRewindText, isCompactWeb && styles.emptyActionTextCompact, { color: colors.foreground }]}>{isResettingSwipes ? "Resetting..." : "Reset swipes"}</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity testID="swipe-empty-reset-filters" accessibilityRole="button" accessibilityLabel="Reset dating filters" accessibilityState={{ disabled: isResettingFilters, busy: isResettingFilters }} aria-disabled={isResettingFilters} disabled={isResettingFilters} style={[styles.emptyResetButton, isCompactWeb && styles.emptyButtonCompact, { backgroundColor: colors.card, borderColor: colors.cardBorder }, isResettingFilters && { opacity: 0.55 }]} activeOpacity={isResettingFilters ? 1 : 0.75} onPress={resetDatingFilters}>
                  <SlidersHorizontal size={16} color={colors.primary} />
                  <Text style={[styles.emptyRewindText, isCompactWeb && styles.emptyActionTextCompact, { color: colors.foreground }]}>{isResettingFilters ? "Resetting..." : "Reset filters"}</Text>
                </TouchableOpacity>
                <TouchableOpacity testID="swipe-empty-adjust-filters" accessibilityRole="button" accessibilityLabel="Adjust swipe filters" style={[styles.adjustButton, isCompactWeb && styles.adjustButtonCompact, { backgroundColor: colors.primary }]} activeOpacity={0.7} onPress={() => router.push("/swipe-filters")}>
                  <SlidersHorizontal size={16} color={colors.primaryButtonText} /><Text style={[styles.adjustButtonText, isCompactWeb && styles.emptyActionTextCompact, { color: colors.primaryButtonText }]}>Adjust Filters</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <>
              {nextProfile && <Animated.View style={[styles.cardWrapper, actionNotice && { top: noticeHeight + 8 }, { transform: [{ scale: nextCardScale }], opacity: nextCardOpacity }]}><SwipeCard profile={nextProfile} preferredHeight={cardStageHeight} /></Animated.View>}
              {currentProfile && (
                <Animated.View style={[styles.cardWrapper, actionNotice && { top: noticeHeight + 8 }, { transform: [{ translateX: position.x }, { translateY: position.y }, { rotate }] }]} {...panResponder.panHandlers}>
                  <SwipeCard profile={currentProfile} isTop preferredHeight={cardStageHeight} translation={{
                    memberId: authUserId ?? "",
                    eligible: isLiveMode && !currentProfile.isSynthetic,
                    isAccessible: () => swipeAccount.isCurrent() && !isSwiping && !swipePending.current
                      && !isCurrentUserLoading && !isCurrentUserError && isSameLiveUserId(authUserId, liveCurrentUserId)
                      && liveProfilesQuery.isSuccess && !liveProfilesQuery.isFetching
                      && preferencesQuery.isSuccess && !preferencesQuery.isFetching
                      && liveProfilesQuery.data.includes(currentProfile)
                      && filteredProfiles[currentIndex] === currentProfile,
                  }} />
                  <Animated.View style={[styles.stamp, styles.stampLike, { opacity: likeOpacity, borderColor: colors.accent }]}><Text style={[styles.stampLikeText, { color: colors.accent }]}>LIKE</Text></Animated.View>
                  <Animated.View style={[styles.stamp, styles.stampNope, { opacity: nopeOpacity, borderColor: colors.nope }]}><Text style={[styles.stampNopeText, { color: colors.nope }]}>NOPE</Text></Animated.View>
                </Animated.View>
              )}
            </>
          )}
        </View>

        <MatchOverlay visible={showMatch} matchedUser={matchedProfile} onClose={() => setShowMatch(false)} onMessage={() => { setShowMatch(false); if (matchedProfile) openChat({ userId: matchedProfile.id, userName: matchedProfile.name }); }} />

        {hasProfiles && (
          <View style={[styles.actionBar, { paddingBottom: 10 }]} testID="swipe-action-bar">
            <AnimatedActionButton testID="swipe-action-rewind" accessibilityLabel="Rewind last profile" disabled={swipeHistory.length === 0 || isSwiping} onPress={() => handleAction("rewind")} style={[styles.actionRewindStyle, { backgroundColor: colors.card, opacity: swipeHistory.length > 0 && !isSwiping ? 1 : 0.45 }, platformShadow({ color: colors.shadowColor, offsetY: 2, radius: 8, opacity: 0.08, elevation: 2 })]}><RotateCcw size={20} color={colors.warning} /></AnimatedActionButton>
            <AnimatedActionButton testID="swipe-action-nope" accessibilityLabel="Pass profile" disabled={isSwiping} onPress={() => handleAction("nope")} style={[styles.actionNopeStyle, { backgroundColor: colors.card, opacity: isSwiping ? 0.55 : 1 }, platformShadow({ color: colors.shadowColor, offsetY: 3, radius: 10, opacity: 0.12, elevation: 3 })]} large><X size={26} color={colors.nope} /></AnimatedActionButton>
            <AnimatedActionButton testID="swipe-action-superlike" accessibilityLabel={superlikeLimitReached ? "Daily Super Like limit reached" : "Super like profile"} disabled={superlikeLimitReached || isSwiping} onPress={() => handleAction("superlike")} style={[styles.actionSuperlikeStyle, { backgroundColor: colors.card, opacity: superlikeLimitReached || isSwiping ? 0.48 : 1 }, platformShadow({ color: colors.shadowColor, offsetY: 3, radius: 10, opacity: 0.12, elevation: 3 })]} large><Star size={24} color={superlikeLimitReached ? colors.mutedForeground : colors.gold} /></AnimatedActionButton>
            <AnimatedActionButton testID="swipe-action-like" accessibilityLabel={likeLimitReached ? "Daily like limit reached" : "Like profile"} disabled={likeLimitReached || isSwiping} onPress={() => handleAction("like")} style={[styles.actionLikeStyle, { backgroundColor: likeLimitReached || isSwiping ? colors.border : colors.primary, opacity: likeLimitReached || isSwiping ? 0.58 : 1 }, platformShadow({ color: colors.primary, offsetY: 3, radius: 10, opacity: 0.12, elevation: 3 })]} large><Heart size={26} color={likeLimitReached || isSwiping ? colors.mutedForeground : "#FFFFFF"} fill={likeLimitReached || isSwiping ? "transparent" : "#FFFFFF"} /></AnimatedActionButton>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  contentShell: { flex: 1, minHeight: 0 },
  customHeader: { paddingHorizontal: 14, paddingBottom: 6, gap: 3, zIndex: 10 },
  headerTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 48 },
  headerLeft: { flexDirection: "row", alignItems: "center" },
  headerCenter: { flex: 1, minWidth: 0, alignItems: "center", marginHorizontal: 8 },
  headerTitle: { fontSize: 16, lineHeight: 24, fontWeight: "700" as const, textAlign: "center" },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  limitsRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center", columnGap: 14, rowGap: 3 },
  limitItem: { maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 3 },
  limitText: { flexShrink: 1, fontSize: 11, fontWeight: "600" as const },
  liveModePill: { alignSelf: "center", minHeight: 22, borderRadius: 11, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 9, paddingVertical: 3 },
  liveModeDot: { width: 6, height: 6, borderRadius: 3 },
  premiumPill: { minWidth: 48, minHeight: 48, justifyContent: "center", flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 22, paddingHorizontal: 12, paddingVertical: 8 },
  premiumText: { fontSize: 11, fontWeight: "700" as const },
  filterButton: { width: 48, height: 48, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  cardContainer: { flex: 1, alignItems: "center", paddingHorizontal: 6, paddingTop: 1, position: "relative", minHeight: 0 },
  actionNotice: { alignSelf: "center", borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8, marginBottom: 8, zIndex: 20 },
  actionNoticeText: { fontSize: 12, fontWeight: "900" as const },
  cardWrapper: { position: "absolute", width: "100%", alignItems: "center" },
  stamp: { position: "absolute", top: 50, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 3, borderRadius: 12, transform: [{ rotate: "-18deg" }] },
  stampLike: { left: 30 },
  stampLikeText: { fontSize: 30, fontWeight: "900" as const, letterSpacing: 0 },
  stampNope: { right: 30, transform: [{ rotate: "18deg" }] },
  stampNopeText: { fontSize: 30, fontWeight: "900" as const, letterSpacing: 0 },
  actionBar: { flexDirection: "row", justifyContent: "center", alignItems: "center", paddingTop: 6, marginBottom: 0, gap: 10, position: "relative", zIndex: 40, elevation: 8 },
  actionSmall: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  actionLarge: { width: 52, height: 52, borderRadius: 26, justifyContent: "center", alignItems: "center" },
  actionRewindStyle: {},
  actionNopeStyle: {},
  actionSuperlikeStyle: {},
  actionLikeStyle: {},
  emptyState: { alignItems: "center", justifyContent: "center", flex: 1, paddingHorizontal: 32, paddingBottom: 96 },
  emptyStateCompact: { justifyContent: "flex-start", paddingTop: 4, paddingBottom: 78 },
  emptyIconWrap: { width: 80, height: 80, borderRadius: 40, justifyContent: "center", alignItems: "center" },
  emptyTitle: { fontSize: 22, fontWeight: "800" as const, marginTop: 20, letterSpacing: 0 },
  emptyTitleCompact: { fontSize: 18, marginTop: 2 },
  emptySubtitle: { fontSize: 14, textAlign: "center", marginTop: 8, lineHeight: 20 },
  emptySubtitleCompact: { fontSize: 12, marginTop: 3, lineHeight: 16 },
  missingFieldWrap: { marginTop: 16, flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8, maxWidth: 320 },
  missingFieldPill: { minHeight: 34, borderRadius: 17, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, alignItems: "center", justifyContent: "center" },
  missingFieldText: { fontSize: 12, fontWeight: "800" as const },
  emptyActionsCompact: { flexDirection: "row", gap: 8, marginTop: 6, alignSelf: "stretch" },
  emptyRewindButton: { marginTop: 18, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", gap: 8 },
  emptyResetButton: { marginTop: 12, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", gap: 8 },
  emptyButtonCompact: { flex: 1, justifyContent: "center", marginTop: 0, paddingHorizontal: 10, paddingVertical: 6 },
  emptyRewindText: { fontSize: 14, fontWeight: "800" as const },
  emptyActionTextCompact: { fontSize: 12 },
  adjustButton: { marginTop: 24, paddingHorizontal: 28, paddingVertical: 14, borderRadius: 8, flexDirection: "row", alignItems: "center", gap: 8 },
  adjustButtonCompact: { flex: 1, justifyContent: "center", marginTop: 0, paddingHorizontal: 10, paddingVertical: 7 },
  adjustButtonText: { fontSize: 15, fontWeight: "700" as const },
});

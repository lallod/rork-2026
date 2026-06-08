import React, { useState, useRef, useCallback, useEffect, useMemo } from "react";
import {
  View, Text, StyleSheet, TouchableOpacity, Animated, Platform, useWindowDimensions,
} from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, router } from "expo-router";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";
import * as Haptics from "@/lib/ui/haptics";
import {
  MapPin, BadgeCheck, Crown, Heart, Bookmark, ChevronLeft, Grid3x3, MoreHorizontal,
  Sparkles, Briefcase, GraduationCap, Ruler, Cigarette, Wine, Baby, BookHeart,
  Globe, Music, ChefHat, Flame, Church, Users, MessageCircle, Shield, Star,
  Languages, Mountain, Calendar, Flag, HeartHandshake, CircleDot, Brain,
  Lock, Gem, Send, X, LucideIcon,
} from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import type { ThemeColors } from "@/constants/colors";
import { UserProfile } from "@/mocks/users";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { mockPosts } from "@/mocks/posts";
import { PROFILE_ENTRY_SOURCE_LABELS, getProfileEntrySource, type ProfileEntrySource } from "@/constants/profile-source";
import AppBottomNav from "@/components/AppBottomNav";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { fetchLiveMembership } from "@/lib/api/membership";
import { getApiBaseUrl } from "@/lib/api/client";
import { connectLiveProfile, fetchLiveProfile, fetchLiveSocialProfiles, followLiveProfile } from "@/lib/api/profiles";
import { fetchLiveFeedPosts, fetchLiveSavedItems, toggleLiveSavedItem, type LiveSavedItem } from "@/lib/api/social";
import { fetchLiveUserPreferences, updateLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { firstParam } from "@/lib/routing/params";
import { openChat } from "@/lib/routing/chat";
import { getFirstShareTarget } from "@/lib/routing/shareTarget";
import { platformShadow } from "@/lib/ui/shadows";
import { fetchLocalMembership } from "@/lib/membership/localMembership";
import { fetchLocalUserPreferences, updateLocalUserPreferences } from "@/lib/settings/localPreferences";
import { fetchLocalFollowIds, saveLocalFollowState } from "@/lib/social/localFollows";
import { fetchLocalDatingActions, removeLocalDatingAction, saveLocalDatingAction, type LocalDatingAction } from "@/lib/social/localDatingActions";
import { getDailyDatingLimits, hasReachedDailyDatingLimit } from "@/lib/social/datingLimits";
import { fetchLocalSavedItems, toggleLocalSavedItem } from "@/lib/social/localSaved";
import { fetchLocalFeedPosts } from "@/lib/feed/localFeed";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";

const GRID_GAP = 2;
const GRID_COLS = 3;
const PROFILE_POSTS_PAGE_SIZE = 20;
const USE_NATIVE_DRIVER = Platform.OS !== "web";

type TabKey = "about" | "culture" | "dating" | "photos";

const LOOKING_FOR_LABELS: Record<string, string> = {
  serious: 'Serious Relationship',
  casual: 'Something Casual',
  friendship: 'Friendship',
  marriage: 'Marriage',
  open: 'Open to Anything',
};

const RELIGIOUS_LABELS: Record<string, string> = {
  very_religious: 'Very Religious',
  moderate: 'Moderately Religious',
  cultural: 'Culturally Religious',
  secular: 'Secular',
};

const CHILDREN_LABELS: Record<string, string> = {
  yes: 'Want children',
  no: 'Don\'t want children',
  maybe: 'Open to children',
  have_and_want_more: 'Have kids, want more',
  have_and_done: 'Have kids, no more',
};

const TONGUE_LABELS: Record<string, string> = {
  native: 'Native Speaker',
  fluent: 'Fluent',
  conversational: 'Conversational',
  basic: 'Basic',
  learning: 'Learning',
};

const GENERATION_LABELS: Record<string, string> = {
  '1st': '1st Generation Diaspora',
  '2nd': '2nd Generation Diaspora',
  '3rd': '3rd Generation Diaspora',
  homeland: 'Living in Kurdistan',
};

const getProfileLookupIds = (userId?: string) => {
  if (!userId) {
    return [];
  }

  const normalizedNumericId = userId.match(/^u(\d+)$/)?.[1];
  const prefixedId = userId.match(/^\d+$/) ? `u${userId}` : null;
  return [userId, normalizedNumericId, prefixedId].filter(Boolean) as string[];
};

function getProfileBackFallback(entrySource: ProfileEntrySource) {
  if (entrySource === "swipe") return "/swipe";
  if (entrySource === "discover") return "/services";
  if (entrySource === "search") return "/search";
  if (entrySource === "followers" || entrySource === "following") return "/profile";
  if (entrySource === "notification") return "/notifications";
  return "/";
}

function isNotFoundError(error: unknown) {
  return error instanceof Error && /not found|removed/i.test(error.message);
}

function hasText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isSameLocalDay(value: string, now = new Date()) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toDateString() === now.toDateString();
}

function DatingActionButton({
  onPress,
  style,
  children,
  large = false,
  testID,
  accessibilityLabel,
  disabled = false,
}: {
  onPress: () => void;
  style: object;
  children: React.ReactNode;
  large?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  disabled?: boolean;
}) {
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const handlePress = useCallback(() => {
    if (disabled) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Animated.sequence([
      Animated.timing(scaleAnim, { toValue: 0.88, duration: 80, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.spring(scaleAnim, { toValue: 1, speed: 18, bounciness: 10, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
    onPress();
  }, [disabled, onPress, scaleAnim]);

  return (
    <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
      <TouchableOpacity testID={testID} accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled }} aria-disabled={disabled} disabled={disabled} style={[large ? datingStyles.actionLarge : datingStyles.actionSmall, style]} onPress={handlePress} activeOpacity={disabled ? 1 : 0.7}>
        {children}
      </TouchableOpacity>
    </Animated.View>
  );
}

export default function UserProfileScreen() {
  const params = useLocalSearchParams<{ userId?: string | string[]; id?: string | string[]; source?: string | string[] }>();
  const requestedUserId = firstParam(params.userId) ?? firstParam(params.id);
  const userId = requestedUserId ?? "";
  const source = firstParam(params.source);
  const entrySource = getProfileEntrySource(source);
  const isFromSwipe = entrySource === "swipe";
  const profileBackFallback = getProfileBackFallback(entrySource);
  const canUseSwipeActions = isFromSwipe && Boolean(requestedUserId) && requestedUserId !== "me";
  const [activeTab, setActiveTab] = useState<TabKey>("about");
  const [isFollowing, setIsFollowing] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [showProfileOptions, setShowProfileOptions] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [isHiddenFromProfile, setIsHiddenFromProfile] = useState(false);
  const [pendingProfileActions, setPendingProfileActions] = useState<Set<string>>(() => new Set());
  const [isFollowSaving, setIsFollowSaving] = useState(false);
  const [isDatingActionSaving, setIsDatingActionSaving] = useState(false);
  const [liveProfilePosts, setLiveProfilePosts] = useState<Awaited<ReturnType<typeof fetchLiveFeedPosts>>>([]);
  const [isLoadingMoreProfilePosts, setIsLoadingMoreProfilePosts] = useState(false);
  const [hasMoreLiveProfilePosts, setHasMoreLiveProfilePosts] = useState(true);
  const [showStickyHeader, setShowStickyHeader] = useState(false);
  const followScale = useRef(new Animated.Value(1)).current;
  const scrollY = useRef(new Animated.Value(0)).current;
  const fadeIn = useRef(new Animated.Value(Platform.OS === "web" ? 1 : 0)).current;
  const slideUp = useRef(new Animated.Value(Platform.OS === "web" ? 0 : 30)).current;
  const actionBarSlide = useRef(new Animated.Value(100)).current;
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles: mockProfiles, getUserById, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const allProfiles = [currentUser, ...mockProfiles];
  const mobileStageWidth = Math.min(windowWidth, 430);
  const photoSize = (mobileStageWidth - GRID_GAP * (GRID_COLS - 1)) / GRID_COLS;
  const profileLookupIds = getProfileLookupIds(requestedUserId);
  const hasApiBaseUrl = Boolean(getApiBaseUrl());
  const liveProfileId = requestedUserId ? (requestedUserId === "me" ? liveCurrentUserId : toLiveUserId(requestedUserId)) : "";
  const preferencesQueryKey = queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode);
  const localDatingActionsQueryKey = queryKeys.profiles.localDatingActions(liveCurrentUserId);
  const localProfile = profileLookupIds.map((id) => getUserById(id)).find(Boolean)
    ?? allProfiles.find((p) => profileLookupIds.includes(p.id));
  const isRequestedOwnLiveProfile = Boolean(liveProfileId && isSameLiveUserId(liveProfileId, liveCurrentUserId));
  const liveProfileLookupId = requestedUserId && requestedUserId !== "me" ? requestedUserId : liveProfileId;
  const shouldFetchLiveProfile = hasApiBaseUrl
    && Boolean(liveProfileLookupId)
    && (!isRequestedOwnLiveProfile || !isLiveMode || (!isCurrentUserLoading && Boolean(liveCurrentUserId)))
    && (isLiveMode || !localProfile);
  const liveProfileQuery = useQuery({
    queryKey: queryKeys.profiles.detail(liveProfileLookupId),
    queryFn: () => fetchLiveProfile(liveProfileLookupId),
    enabled: shouldFetchLiveProfile,
    staleTime: 30_000,
    retry: false,
  });
  const liveProfile = liveProfileQuery.data;
  const profile = isLiveMode
    ? liveProfile ?? (isRequestedOwnLiveProfile ? currentUser : undefined)
    : liveProfile ?? localProfile;
  const socialProfileId = profile ? toLiveUserId(profile.id) : liveProfileId;
  const followerProfilesQuery = useQuery({
    queryKey: queryKeys.profiles.social(socialProfileId, "followers"),
    queryFn: () => fetchLiveSocialProfiles(socialProfileId, "followers"),
    enabled: isLiveMode && Boolean(profile),
    staleTime: 30_000,
  });
  const followingProfilesQuery = useQuery({
    queryKey: queryKeys.profiles.social(socialProfileId, "following"),
    queryFn: () => fetchLiveSocialProfiles(socialProfileId, "following"),
    enabled: isLiveMode && Boolean(profile),
    staleTime: 30_000,
  });
  const localFollowsQuery = useQuery({
    queryKey: queryKeys.profiles.localFollows(liveCurrentUserId),
    queryFn: () => fetchLocalFollowIds(liveCurrentUserId),
    enabled: !isLiveMode && Boolean(profile),
    refetchOnMount: "always",
  });
  const localDatingActionsQuery = useQuery({
    queryKey: localDatingActionsQueryKey,
    queryFn: () => fetchLocalDatingActions(liveCurrentUserId),
    enabled: Boolean(liveCurrentUserId) && canUseSwipeActions,
    refetchOnMount: "always",
  });
  const profileShareTarget = useMemo(
    () => profile ? getFirstShareTarget(currentUser, mockProfiles, [profile.id]) : null,
    [currentUser, mockProfiles, profile]
  );

  const preferencesQuery = useQuery({
    queryKey: preferencesQueryKey,
    queryFn: () => isLiveMode ? fetchLiveUserPreferences(liveCurrentUserId) : fetchLocalUserPreferences(liveCurrentUserId),
    enabled: Boolean(profile && (!isLiveMode || liveCurrentUserId)),
  });
  const membershipQuery = useQuery({
    queryKey: queryKeys.membership.current(liveCurrentUserId, dataSourceMode),
    queryFn: () => isLiveMode ? fetchLiveMembership(liveCurrentUserId) : fetchLocalMembership(liveCurrentUserId),
    enabled: Boolean(profile && (!isLiveMode || liveCurrentUserId)),
    staleTime: 10_000,
  });
  const savedItemsQueryKey = dataSourceMode === "live" ? queryKeys.saved.live(liveCurrentUserId) : queryKeys.saved.local(liveCurrentUserId);
  const savedItemsQuery = useQuery({
    queryKey: savedItemsQueryKey,
    queryFn: () => dataSourceMode === "live" ? fetchLiveSavedItems(liveCurrentUserId) : fetchLocalSavedItems(liveCurrentUserId),
    enabled: Boolean(profile && liveCurrentUserId),
    staleTime: 30_000,
    refetchOnMount: "always",
  });
  const liveProfilePostsQuery = useQuery({
    queryKey: queryKeys.feed.liveFiltered(JSON.stringify({ authorId: socialProfileId, limit: PROFILE_POSTS_PAGE_SIZE, offset: 0 })),
    queryFn: () => fetchLiveFeedPosts({ authorId: socialProfileId, limit: PROFILE_POSTS_PAGE_SIZE, offset: 0 }),
    enabled: isLiveMode && Boolean(profile && socialProfileId && liveCurrentUserId),
    staleTime: 30_000,
  });
  const localDraftPostsQuery = useQuery({
    queryKey: queryKeys.feed.localDrafts,
    queryFn: fetchLocalFeedPosts,
    enabled: !isLiveMode && Boolean(profile),
    initialData: [],
    refetchOnMount: "always",
  });
  const hasPremiumAccess = Boolean(
    currentUser.premium
    || (membershipQuery.data?.plan !== "free" && (membershipQuery.data?.status === "active" || membershipQuery.data?.status === "restored"))
  );
  const activeDailyLimitMax = useMemo(
    () => getDailyDatingLimits(membershipQuery.data, currentUser.premium),
    [currentUser.premium, membershipQuery.data],
  );
  const dailyDatingCounts = useMemo(() => {
    const todayActions = (localDatingActionsQuery.data ?? []).filter((action) => isSameLocalDay(action.createdAt));
    return {
      likes: todayActions.filter((action) => action.action === "like").length,
      superlikes: todayActions.filter((action) => action.action === "superlike").length,
    };
  }, [localDatingActionsQuery.data]);
  const activeProfileId = profile?.id ?? requestedUserId ?? "";
  const isProfileSaved = Boolean(profile && (savedItemsQuery.data ?? []).some((item: LiveSavedItem) => (
    (item.entityType === "person" || item.entityType === "profile" || item.route === "/user-profile")
    && isSameLiveUserId(item.entityId, profile.id)
  )));

  useEffect(() => {
    setActiveTab("about");
    setIsFollowing(false);
    setActionNotice(null);
    setActivePhotoIdx(0);
    setShowProfileOptions(false);
    setIsBlocked(false);
    setIsHiddenFromProfile(false);
  }, [activeProfileId]);

  useEffect(() => {
    Animated.spring(actionBarSlide, { toValue: isFromSwipe ? 0 : 100, speed: 14, bounciness: 6, useNativeDriver: USE_NATIVE_DRIVER }).start();
  }, [isFromSwipe, actionBarSlide]);

  useEffect(() => {
    if (Platform.OS === "web") {
      return;
    }
    Animated.parallel([
      Animated.timing(fadeIn, { toValue: 1, duration: 500, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(slideUp, { toValue: 0, duration: 500, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
  }, [fadeIn, slideUp]);

  useEffect(() => {
    if (!profile || !preferencesQuery.data) {
      return;
    }

    setIsHiddenFromProfile(Boolean(preferencesQuery.data.hiddenProfileIds?.some((id) => isSameLiveUserId(id, profile.id))));
    setIsBlocked(Boolean(preferencesQuery.data.blockedProfileIds?.some((id) => isSameLiveUserId(id, profile.id))));
  }, [preferencesQuery.data, profile]);

  useEffect(() => {
    if (!isLiveMode || !profile || isSameLiveUserId(profile.id, currentUser.id)) {
      return;
    }

    if (followerProfilesQuery.data) {
      setIsFollowing(followerProfilesQuery.data.some((item) => isSameLiveUserId(item.id, liveCurrentUserId)));
    }
  }, [currentUser.id, followerProfilesQuery.data, isLiveMode, liveCurrentUserId, profile]);

  useEffect(() => {
    if (isLiveMode || !profile || isSameLiveUserId(profile.id, currentUser.id) || !localFollowsQuery.data) {
      return;
    }

    setIsFollowing(localFollowsQuery.data.some((id) => isSameLiveUserId(id, profile.id)));
  }, [currentUser.id, isLiveMode, localFollowsQuery.data, profile]);

  const handleFollow = useCallback(async () => {
    if (!profile) return;
    if (isFollowSaving) return;
    if (isBlocked) {
      setActionNotice("Unblock this user before following");
      return;
    }
    setIsFollowSaving(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Animated.sequence([
      Animated.timing(followScale, { toValue: 0.93, duration: 80, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(followScale, { toValue: 1, duration: 80, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
    const nextFollowing = !isFollowing;
    setIsFollowing(nextFollowing);
    setActionNotice(nextFollowing ? "Follow saved" : "Follow removed");

    if (dataSourceMode === "live") {
      if (!liveCurrentUserId) {
        setIsFollowing(!nextFollowing);
        setActionNotice("Could not save follow. Try again.");
        setIsFollowSaving(false);
        return;
      }
      try {
        await followLiveProfile(profile.id, liveCurrentUserId, nextFollowing);
        void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.social(liveCurrentUserId, "following") });
        void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.social(toLiveUserId(profile.id), "followers") });
      } catch {
        setIsFollowing(!nextFollowing);
        setActionNotice("Could not save follow. Try again.");
      } finally {
        setIsFollowSaving(false);
      }
      return;
    }

    try {
      const nextFollowIds = await saveLocalFollowState(liveCurrentUserId, profile.id, nextFollowing);
      queryClient.setQueryData(queryKeys.profiles.localFollows(liveCurrentUserId), nextFollowIds);
    } catch {
      setIsFollowing(!nextFollowing);
      setActionNotice("Could not save follow");
    } finally {
      setIsFollowSaving(false);
    }
  }, [dataSourceMode, followScale, isBlocked, isFollowSaving, isFollowing, liveCurrentUserId, profile, queryClient]);

  const handleMessageProfile = useCallback(() => {
    if (!profile) return;
    if (isBlocked) {
      setActionNotice("Unblock this user before messaging");
      return;
    }

    openChat({ userId: profile.id, userName: profile.name });
  }, [isBlocked, profile]);

  const handleShareProfile = useCallback(() => {
    if (!profile) return;
    if (isBlocked) {
      setActionNotice("Unblock this user before sharing");
      setShowProfileOptions(false);
      return;
    }
    if (!profileShareTarget) {
      setActionNotice("Find another match before sharing this profile");
      setShowProfileOptions(false);
      return;
    }

    setShowProfileOptions(false);
    openChat({
      userId: profileShareTarget.id,
      userName: profileShareTarget.name,
      sharedProfileId: profile.id,
      sharedProfileName: profile.name,
      sharedProfileImage: profile.avatar,
      draftMessage: `Check out ${profile.name}'s profile.`,
    });
  }, [isBlocked, profile, profileShareTarget]);

  const handleSaveProfile = useCallback(async () => {
    if (pendingProfileActions.has("save")) {
      return;
    }
    if (!profile || isSameLiveUserId(profile.id, currentUser.id) || isSameLiveUserId(profile.id, liveCurrentUserId)) {
      return;
    }

    setPendingProfileActions((previous) => new Set(previous).add("save"));
    setShowProfileOptions(false);
    const nextSaved = !isProfileSaved;
    const previousItems = queryClient.getQueryData<LiveSavedItem[]>(savedItemsQueryKey) ?? [];
    const profileSavedItem: LiveSavedItem = {
      id: `saved-profile-${profile.id}`,
      entityType: "person",
      entityId: profile.id,
      entityTitle: profile.name,
      entityMeta: [profile.location, "Person"].filter(Boolean).join(" · "),
      route: "/user-profile",
      createdAt: new Date().toISOString(),
    };
    const nextItems = nextSaved
      ? [profileSavedItem, ...previousItems.filter((item) => !(
        (item.entityType === "person" || item.entityType === "profile" || item.route === "/user-profile")
        && isSameLiveUserId(item.entityId, profile.id)
      ))]
      : previousItems.filter((item) => !(
        (item.entityType === "person" || item.entityType === "profile" || item.route === "/user-profile")
        && isSameLiveUserId(item.entityId, profile.id)
      ));

    queryClient.setQueryData<LiveSavedItem[]>(savedItemsQueryKey, nextItems);
    setActionNotice(nextSaved ? "Profile saved" : "Profile removed from saved");

    if (dataSourceMode === "live") {
      if (!liveCurrentUserId) {
        queryClient.setQueryData<LiveSavedItem[]>(savedItemsQueryKey, previousItems);
        setActionNotice("Could not update saved profile");
        setPendingProfileActions((previous) => {
          const next = new Set(previous);
          next.delete("save");
          return next;
        });
        return;
      }
      try {
        const syncedSaved = await toggleLiveSavedItem("profile", profile.id, liveCurrentUserId);
        if (syncedSaved !== nextSaved) {
          void queryClient.invalidateQueries({ queryKey: savedItemsQueryKey });
        }
      } catch {
        queryClient.setQueryData<LiveSavedItem[]>(savedItemsQueryKey, previousItems);
        setActionNotice("Could not update saved profile");
      } finally {
        setPendingProfileActions((previous) => {
          const next = new Set(previous);
          next.delete("save");
          return next;
        });
      }
      return;
    }

    try {
      const result = await toggleLocalSavedItem({
        entityType: "profile",
        entityId: profile.id,
        userId: liveCurrentUserId,
        entityTitle: profile.name,
        entityMeta: [profile.location, "Person"].filter(Boolean).join(" · "),
        route: "/user-profile",
      });
      queryClient.setQueryData<LiveSavedItem[]>(savedItemsQueryKey, result.items);
      setActionNotice(result.saved ? "Profile saved" : "Profile removed from saved");
    } catch {
      queryClient.setQueryData<LiveSavedItem[]>(savedItemsQueryKey, previousItems);
      setActionNotice("Could not update saved profile");
    } finally {
      setPendingProfileActions((previous) => {
        const next = new Set(previous);
        next.delete("save");
        return next;
      });
    }
  }, [currentUser.id, dataSourceMode, isProfileSaved, liveCurrentUserId, pendingProfileActions, profile, queryClient, savedItemsQueryKey]);

  const syncProfileListPreference = useCallback((key: "hiddenProfileIds" | "blockedProfileIds", nextEnabled: boolean, actionKey?: string) => {
    const clearPendingAction = () => {
      if (!actionKey) return;
      setPendingProfileActions((previous) => {
        const next = new Set(previous);
        next.delete(actionKey);
        return next;
      });
    };

    if (!profile) {
      clearPendingAction();
      return;
    }

    const previousPreferences = queryClient.getQueryData<LiveUserPreference>(preferencesQueryKey) ?? preferencesQuery.data;
    const current = previousPreferences?.[key] ?? [];
    const profilePreferenceId = toLiveUserId(profile.id);
    const next = nextEnabled
      ? [...current, profilePreferenceId].filter((id, index, all) => all.findIndex((candidate) => isSameLiveUserId(candidate, id)) === index)
      : current.filter((id) => !isSameLiveUserId(id, profile.id));

    queryClient.setQueryData<LiveUserPreference | undefined>(preferencesQueryKey, (previous) => previous ? {
      ...previous,
      [key]: next,
    } : previous);

    const restorePreviousPreference = (message: string) => {
      if (previousPreferences) {
        queryClient.setQueryData(preferencesQueryKey, previousPreferences);
      }
      if (key === "hiddenProfileIds") {
        setIsHiddenFromProfile(!nextEnabled);
      } else {
        setIsBlocked(!nextEnabled);
      }
      setActionNotice(message);
    };

    if (!isLiveMode) {
      void updateLocalUserPreferences({ [key]: next }, liveCurrentUserId)
        .then((preferences) => {
          queryClient.setQueryData(preferencesQueryKey, preferences);
          setActionNotice(nextEnabled ? "Profile action saved" : "Profile action removed");
        })
        .catch(() => restorePreviousPreference("Could not save profile action"))
        .finally(clearPendingAction);
      return;
    }

    void updateLiveUserPreferences({ [key]: next }, liveCurrentUserId)
      .then((preferences) => {
        queryClient.setQueryData(preferencesQueryKey, preferences);
        setActionNotice(nextEnabled ? "Profile action synced" : "Profile action removed");
      })
      .catch(() => restorePreviousPreference("Could not save profile action"))
      .finally(clearPendingAction);
  }, [isLiveMode, liveCurrentUserId, preferencesQuery.data, preferencesQueryKey, profile, queryClient]);

  const handleDatingAction = useCallback(async (action: "pass" | "superlike" | "like") => {
    if (isDatingActionSaving) {
      return;
    }
    if (!canUseSwipeActions) {
      return;
    }
    if (isBlocked && action !== "pass") {
      setActionNotice(action === "like" ? "Unblock this user before liking" : "Unblock this user before sending a Super Like");
      return;
    }
    if (action === "like" && hasReachedDailyDatingLimit(dailyDatingCounts.likes, activeDailyLimitMax.likes)) {
      setActionNotice("Daily like limit reached. Upgrade for more likes.");
      return;
    }
    if (action === "superlike" && hasReachedDailyDatingLimit(dailyDatingCounts.superlikes, activeDailyLimitMax.superlikes)) {
      setActionNotice("Daily Super Like limit reached. Upgrade for more Super Likes.");
      return;
    }
    void Haptics.impactAsync(
      action === "like" ? Haptics.ImpactFeedbackStyle.Medium :
      action === "superlike" ? Haptics.ImpactFeedbackStyle.Heavy :
      Haptics.ImpactFeedbackStyle.Light
    );
    setIsDatingActionSaving(true);

    if (profile && action === "pass") {
      syncProfileListPreference("hiddenProfileIds", true);
    }

    if (profile && dataSourceMode === "live" && (action === "like" || action === "superlike")) {
      try {
        await connectLiveProfile(profile.id, liveCurrentUserId);
        const nextActions = await saveLocalDatingAction(liveCurrentUserId, profile.id, action);
        queryClient.setQueryData<LocalDatingAction[]>(localDatingActionsQueryKey, nextActions);
      } catch {
        void removeLocalDatingAction(liveCurrentUserId, profile.id).then((nextActions) => {
          queryClient.setQueryData<LocalDatingAction[]>(localDatingActionsQueryKey, nextActions);
        }).catch(() => {});
        setActionNotice("Could not save match action");
        setIsDatingActionSaving(false);
        return;
      }
    }

    if (profile && !isLiveMode) {
      try {
        const nextActions = await saveLocalDatingAction(liveCurrentUserId, profile.id, action);
        queryClient.setQueryData<LocalDatingAction[]>(localDatingActionsQueryKey, nextActions);
      } catch {
        setActionNotice("Could not save dating action");
        setIsDatingActionSaving(false);
        return;
      }
    }

    setTimeout(() => {
      setIsDatingActionSaving(false);
      goBackOrReplace(profileBackFallback);
    }, 300);
  }, [activeDailyLimitMax.likes, activeDailyLimitMax.superlikes, canUseSwipeActions, dailyDatingCounts.likes, dailyDatingCounts.superlikes, dataSourceMode, isBlocked, isDatingActionSaving, isLiveMode, liveCurrentUserId, localDatingActionsQueryKey, profile, profileBackFallback, queryClient, syncProfileListPreference]);

  const handleHideProfile = useCallback(() => {
    if (pendingProfileActions.has("hide")) {
      return;
    }
    const nextHidden = !isHiddenFromProfile;
    setPendingProfileActions((previous) => new Set(previous).add("hide"));
    setIsHiddenFromProfile(nextHidden);
    setShowProfileOptions(false);
    setActionNotice(nextHidden ? "Profile hidden" : "Profile visible again");
    syncProfileListPreference("hiddenProfileIds", nextHidden, "hide");
  }, [isHiddenFromProfile, pendingProfileActions, syncProfileListPreference]);

  const handleBlockProfile = useCallback(() => {
    if (pendingProfileActions.has("block")) {
      return;
    }
    const nextBlocked = !isBlocked;
    setPendingProfileActions((previous) => new Set(previous).add("block"));
    setIsBlocked(nextBlocked);
    setShowProfileOptions(false);
    setActionNotice(nextBlocked ? "User blocked" : "User unblocked");
    syncProfileListPreference("blockedProfileIds", nextBlocked, "block");
  }, [isBlocked, pendingProfileActions, syncProfileListPreference]);

  const isOwnProfile = Boolean(
    profile
    && (userId === "me" || isSameLiveUserId(profile.id, currentUser.id) || isSameLiveUserId(profile.id, liveCurrentUserId))
  );
  const showDatingTab = isOwnProfile || isFromSwipe;

  useEffect(() => {
    if (!isLiveMode || !profile) {
      setLiveProfilePosts([]);
      setHasMoreLiveProfilePosts(true);
      return;
    }

    const firstPage = liveProfilePostsQuery.data ?? [];
    setLiveProfilePosts(firstPage);
    setHasMoreLiveProfilePosts(firstPage.length >= PROFILE_POSTS_PAGE_SIZE);
  }, [isLiveMode, liveProfilePostsQuery.data, profile]);

  const loadMoreProfilePosts = useCallback(() => {
    if (!isLiveMode || activeTab !== "photos" || isLoadingMoreProfilePosts || !hasMoreLiveProfilePosts || liveProfilePostsQuery.isLoading || liveProfilePostsQuery.isError || !liveCurrentUserId || !socialProfileId) {
      return;
    }

    setIsLoadingMoreProfilePosts(true);
    void fetchLiveFeedPosts({ authorId: socialProfileId, limit: PROFILE_POSTS_PAGE_SIZE, offset: liveProfilePosts.length })
      .then((nextPosts) => {
        setLiveProfilePosts((previous) => {
          const existingIds = new Set(previous.map((post) => post.id));
          const uniquePosts = nextPosts.filter((post) => !existingIds.has(post.id));
          return [...previous, ...uniquePosts];
        });
        setHasMoreLiveProfilePosts(nextPosts.length >= PROFILE_POSTS_PAGE_SIZE);
      })
      .catch(() => undefined)
      .finally(() => setIsLoadingMoreProfilePosts(false));
  }, [activeTab, hasMoreLiveProfilePosts, isLiveMode, isLoadingMoreProfilePosts, liveCurrentUserId, liveProfilePosts.length, liveProfilePostsQuery.isError, liveProfilePostsQuery.isLoading, socialProfileId]);

  useEffect(() => {
    if (!showDatingTab && activeTab === "dating") {
      setActiveTab("about");
    }
  }, [activeTab, showDatingTab]);

  const handleScroll = useMemo(() => Animated.event(
    [{ nativeEvent: { contentOffset: { y: scrollY } } }],
    {
      useNativeDriver: USE_NATIVE_DRIVER,
      listener: (event: { nativeEvent: { contentOffset: { y: number }; contentSize?: { height: number }; layoutMeasurement?: { height: number } } }) => {
        const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
        const nextVisible = contentOffset.y > 120;
        setShowStickyHeader((current) => current === nextVisible ? current : nextVisible);
        const distanceFromBottom = contentSize && layoutMeasurement ? contentSize.height - (contentOffset.y + layoutMeasurement.height) : Infinity;
        if (distanceFromBottom < 420) {
          loadMoreProfilePosts();
        }
      },
    },
  ), [loadMoreProfilePosts, scrollY]);

  if (usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab={isFromSwipe ? "dating" : "feed"} isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  if (!profile) {
    const profileNotFound = !requestedUserId || isNotFoundError(liveProfileQuery.error);
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.errorState}>
          <Text style={[styles.errorTitle, { color: colors.foreground }]}>
            {liveProfileQuery.isLoading ? "Loading profile..." : profileNotFound ? "Profile not found" : "Could not load profile"}
          </Text>
          <Text style={[styles.errorSubtitle, { color: colors.mutedForeground }]}>
            {profileNotFound ? "This profile may have been removed or is not available." : liveProfileQuery.isError ? "Connection unavailable. Go back and try again." : "This profile may have been removed or is not available."}
          </Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Go back" style={[styles.backBtn, { backgroundColor: colors.primary }]} onPress={() => goBackOrReplace(profileBackFallback)}>
            <Text style={[styles.backBtnText, { color: colors.primaryButtonText }]}>Go Back</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const isAdminUnavailable = !isOwnProfile && (profile.accountStatus === "suspended" || profile.profileVisibility === "none");
  if (isAdminUnavailable) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.errorState}>
          <Text style={[styles.errorTitle, { color: colors.foreground }]}>Profile not available</Text>
          <Text style={[styles.errorSubtitle, { color: colors.mutedForeground }]}>
            This profile may have been hidden, suspended, or removed.
          </Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Go back" style={[styles.backBtn, { backgroundColor: colors.primary }]} onPress={() => goBackOrReplace(profileBackFallback)}>
            <Text style={[styles.backBtnText, { color: colors.primaryButtonText }]}>Go Back</Text>
          </TouchableOpacity>
        </View>
        <AppBottomNav active={isFromSwipe ? "dating" : "feed"} />
      </View>
    );
  }

  const isPremiumLocked = profile.profileVisibility === 'premium' && !hasPremiumAccess && !isOwnProfile;
  const isHidden = profile.profileVisibility === 'none' && !isOwnProfile;
  const profileModeLabel = isFromSwipe ? "Dating profile" : "Community profile";
  const entryLabel = PROFILE_ENTRY_SOURCE_LABELS[entrySource];

  const visibleLiveProfilePosts = liveProfilePosts.filter((post) => isSameLiveUserId(post.authorId, socialProfileId));
  const localProfilePosts = [...(localDraftPostsQuery.data ?? []), ...mockPosts].filter((post) => isSameLiveUserId(post.userId, profile.id));
  const profileFeedPosts = isLiveMode ? visibleLiveProfilePosts : localProfilePosts;
  const profilePostMedia = isLiveMode
    ? visibleLiveProfilePosts.map((post) => post.mediaUrl).filter(hasText)
    : localProfilePosts.map((post) => post.media).filter(hasText);
  const userPhotos = [...profile.photos, ...profilePostMedia];
  const profilePostCount = profileFeedPosts.length;
  const localSocialProfiles = mockProfiles.filter((item) => !isSameLiveUserId(item.id, profile.id) && isPublicProfile(item));
  const liveFollowerProfiles = (followerProfilesQuery.data ?? []).filter(isPublicProfile);
  const liveFollowingProfiles = (followingProfilesQuery.data ?? []).filter(isPublicProfile);
  const followerCount = isLiveMode ? liveFollowerProfiles.length : localSocialProfiles.length;
  const followingCount = isLiveMode ? liveFollowingProfiles.length : Math.min(3, localSocialProfiles.length);

  const headerOpacity = scrollY.interpolate({ inputRange: [0, 200], outputRange: [0, 1], extrapolate: "clamp" });

  const HERO_HEIGHT = 380;

  const visibilityIcon = profile.profileVisibility === 'everyone' ? Globe : profile.profileVisibility === 'premium' ? Crown : Lock;
  const visibilityLabel = profile.profileVisibility === 'everyone' ? 'Public' : profile.profileVisibility === 'premium' ? 'Premium Only' : 'Hidden';

  const tabs: { key: TabKey; label: string; icon: LucideIcon }[] = showDatingTab
    ? [
        { key: "about", label: "About", icon: Users },
        { key: "culture", label: "Kurdish", icon: Flag },
        { key: "dating", label: "Dating", icon: Heart },
        { key: "photos", label: "Photos", icon: Grid3x3 },
      ]
    : [
        { key: "about", label: "About", icon: Users },
        { key: "culture", label: "Kurdish", icon: Flag },
        { key: "photos", label: "Photos", icon: Grid3x3 },
      ];

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />

      <Animated.View style={[styles.stickyHeader, { paddingTop: insets.top + 4, opacity: headerOpacity, backgroundColor: colors.glass, display: showStickyHeader ? "flex" : "none" }]}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Go back" style={styles.headerBackBtn} onPress={() => goBackOrReplace(profileBackFallback)} activeOpacity={0.7}>
          <ChevronLeft size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.stickyHeaderName, { color: colors.foreground }]} numberOfLines={1}>{profile.name}</Text>
        <TouchableOpacity testID={showStickyHeader ? "user-profile-options-button" : undefined} accessibilityRole="button" accessibilityLabel={showStickyHeader ? "Profile options" : undefined} accessibilityState={{ expanded: showProfileOptions }} aria-expanded={showProfileOptions} style={styles.headerMoreBtn} activeOpacity={0.7} onPress={() => setShowProfileOptions((value) => !value)}>
          <MoreHorizontal size={22} color={colors.foreground} />
        </TouchableOpacity>
      </Animated.View>

      {showProfileOptions && (
        <View testID="user-profile-options-menu" style={[styles.profileOptionsMenu, { top: insets.top + 52, backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <TouchableOpacity testID="user-profile-share" accessibilityRole="button" accessibilityLabel="Share profile in chat" style={styles.profileOptionItem} activeOpacity={0.75} onPress={handleShareProfile}>
            <Text style={[styles.profileOptionText, { color: colors.foreground }]}>Share in chat</Text>
          </TouchableOpacity>
          {isOwnProfile ? (
            <TouchableOpacity testID="user-profile-edit-menu" accessibilityRole="button" accessibilityLabel="Edit your profile" style={styles.profileOptionItem} activeOpacity={0.75} onPress={() => {
              setShowProfileOptions(false);
              router.push("/edit-profile");
            }}>
              <Text style={[styles.profileOptionText, { color: colors.foreground }]}>Edit profile</Text>
            </TouchableOpacity>
          ) : (
            <>
              <TouchableOpacity testID="user-profile-save" accessibilityRole="button" accessibilityLabel={isProfileSaved ? "Remove profile from saved" : "Save profile"} accessibilityState={{ disabled: pendingProfileActions.has("save"), busy: pendingProfileActions.has("save") }} aria-disabled={pendingProfileActions.has("save")} disabled={pendingProfileActions.has("save")} style={[styles.profileOptionItem, pendingProfileActions.has("save") && styles.disabledProfileAction]} activeOpacity={pendingProfileActions.has("save") ? 1 : 0.75} onPress={handleSaveProfile}>
                <Bookmark size={15} color={pendingProfileActions.has("save") ? colors.mutedForeground : colors.foreground} fill={isProfileSaved ? colors.foreground : "transparent"} />
                <Text style={[styles.profileOptionText, { color: pendingProfileActions.has("save") ? colors.mutedForeground : colors.foreground }]}>{pendingProfileActions.has("save") ? "Saving..." : isProfileSaved ? "Remove saved" : "Save profile"}</Text>
              </TouchableOpacity>
              <TouchableOpacity testID="user-profile-hide" accessibilityRole="button" accessibilityLabel={isHiddenFromProfile ? "Show profile again" : "Hide this profile"} accessibilityState={{ disabled: pendingProfileActions.has("hide"), busy: pendingProfileActions.has("hide") }} aria-disabled={pendingProfileActions.has("hide")} disabled={pendingProfileActions.has("hide")} style={[styles.profileOptionItem, pendingProfileActions.has("hide") && styles.disabledProfileAction]} activeOpacity={pendingProfileActions.has("hide") ? 1 : 0.75} onPress={handleHideProfile}>
                <Text style={[styles.profileOptionText, { color: pendingProfileActions.has("hide") ? colors.mutedForeground : colors.foreground }]}>{pendingProfileActions.has("hide") ? "Saving..." : isHiddenFromProfile ? "Show profile again" : "Hide this profile"}</Text>
              </TouchableOpacity>
              <TouchableOpacity testID="user-profile-block" accessibilityRole="button" accessibilityLabel={isBlocked ? "Unblock user" : "Block user"} accessibilityState={{ disabled: pendingProfileActions.has("block"), busy: pendingProfileActions.has("block") }} aria-disabled={pendingProfileActions.has("block")} disabled={pendingProfileActions.has("block")} style={[styles.profileOptionItem, pendingProfileActions.has("block") && styles.disabledProfileAction]} activeOpacity={pendingProfileActions.has("block") ? 1 : 0.75} onPress={handleBlockProfile}>
                <Text style={[styles.profileOptionText, { color: pendingProfileActions.has("block") ? colors.mutedForeground : colors.destructive }]}>{pendingProfileActions.has("block") ? "Saving..." : isBlocked ? "Unblock user" : "Block user"}</Text>
              </TouchableOpacity>
              <TouchableOpacity testID="user-profile-report" accessibilityRole="button" accessibilityLabel="Report profile" style={styles.profileOptionItem} activeOpacity={0.75} onPress={() => router.push({ pathname: "/report", params: { targetType: "profile", targetId: profile.id } })}>
                <Text style={[styles.profileOptionText, { color: colors.destructive }]}>Report profile</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      )}

      {(isHiddenFromProfile || isBlocked) && (
        <View style={[styles.profileStateBanner, { backgroundColor: colors.card, borderColor: colors.cardBorder }, platformShadow({ color: "#000000", offsetY: 6, radius: 14, opacity: 0.12, elevation: 8 })]}>
          <Text style={[styles.profileStateText, { color: isBlocked ? colors.destructive : colors.foreground }]}>
            {isBlocked ? "User blocked" : "Profile hidden"}
          </Text>
        </View>
      )}

      <Animated.ScrollView
        style={[styles.profileScroller, canUseSwipeActions && !isOwnProfile && styles.profileScrollerWithActionBar]}
        showsVerticalScrollIndicator={false}
        bounces={false}
        onScroll={handleScroll}
        scrollEventThrottle={16}
      >
        <View style={{ height: HERO_HEIGHT }}>
          <Image
            source={{ uri: profile.photos[activePhotoIdx] || profile.avatar }}
            style={styles.heroImage}
            contentFit="cover"
            transition={Platform.OS === "web" ? 0 : 300}
          />
          {profile.photos.length > 1 && (
            <View style={styles.heroDotsRow}>
              {profile.photos.map((_, idx) => (
                <TouchableOpacity
                  key={idx}
                  testID={`user-profile-photo-dot-${idx}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Show profile photo ${idx + 1}`}
                  accessibilityState={{ selected: idx === activePhotoIdx }}
                  aria-selected={idx === activePhotoIdx}
                  style={styles.heroDotButton}
                  onPress={() => setActivePhotoIdx(idx)}
                  activeOpacity={0.7}
                >
                  <View style={[styles.heroDot, idx === activePhotoIdx && styles.heroDotActive]} />
                </TouchableOpacity>
              ))}
            </View>
          )}
          {profile.photos.length > 1 && (
            <View style={styles.heroTapZones}>
              <TouchableOpacity testID="user-profile-photo-previous" accessibilityRole="button" accessibilityLabel="Show previous profile photo" style={styles.heroTapLeft} activeOpacity={1} onPress={() => setActivePhotoIdx((p) => Math.max(0, p - 1))} />
              <TouchableOpacity testID="user-profile-photo-next" accessibilityRole="button" accessibilityLabel="Show next profile photo" style={styles.heroTapRight} activeOpacity={1} onPress={() => setActivePhotoIdx((p) => Math.min(profile.photos.length - 1, p + 1))} />
            </View>
          )}
          <LinearGradient
            colors={colors.isDark
              ? ["transparent", "rgba(15,15,20,0.5)", "rgba(15,15,20,0.95)"] as const
              : ["transparent", "rgba(251,247,250,0.5)", "rgba(251,247,250,0.98)"] as const
            }
            locations={[0.3, 0.6, 1]}
            style={styles.heroGradient}
          />
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Go back"
            style={[styles.floatingBack, { top: insets.top + 8 }]}
            onPress={() => goBackOrReplace(profileBackFallback)}
            activeOpacity={0.7}
          >
            <ChevronLeft size={22} color="#FFFFFF" />
          </TouchableOpacity>
          <TouchableOpacity
            testID={!showStickyHeader ? "user-profile-hero-options-button" : undefined}
            accessibilityRole="button"
            accessibilityLabel={!showStickyHeader ? "Profile options" : undefined}
            accessibilityState={{ expanded: showProfileOptions }}
            aria-expanded={showProfileOptions}
            style={[styles.floatingMore, { top: insets.top + 8 }]}
            onPress={() => setShowProfileOptions((value) => !value)}
            activeOpacity={0.7}
          >
            <MoreHorizontal size={22} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={styles.heroInfo}>
            <View style={styles.heroModeRow}>
              <View style={[styles.entryBadge, { backgroundColor: isFromSwipe ? colors.accent + "22" : colors.info + "18" }]}>
                <Text style={[styles.entryBadgeText, { color: isFromSwipe ? colors.accent : colors.info }]}>{profileModeLabel}</Text>
              </View>
              {!isOwnProfile && (
                <View style={[styles.entryBadge, { backgroundColor: colors.glassLight }]}> 
                  <Text style={[styles.entryBadgeText, { color: colors.foreground }]}>{entryLabel}</Text>
                </View>
              )}
            </View>
            <View style={styles.heroNameRow}>
              <Text style={[styles.heroName, { color: colors.foreground }]}>{profile.name}, {profile.age}</Text>
              {profile.verified && <BadgeCheck size={20} color={colors.info} />}
              {profile.premium && <Crown size={18} color={colors.gold} />}
            </View>
            <View style={styles.heroDetailRow}>
              <MapPin size={14} color={colors.accent} />
              <Text style={[styles.heroDetailText, { color: colors.textSecondary }]}>{profile.location}</Text>
              {hasText(profile.hometown) ? (
                <>
                  <View style={[styles.detailDot, { backgroundColor: colors.mutedForeground }]} />
                  <Text style={[styles.heroDetailText, { color: colors.textSecondary }]}>From {profile.hometown}</Text>
                </>
              ) : null}
            </View>
            <View style={styles.heroDetailRow}>
              <Briefcase size={14} color={colors.accent} />
              <Text style={[styles.heroDetailText, { color: colors.textSecondary }]}>{profile.occupation}</Text>
              <View style={[styles.detailDot, { backgroundColor: colors.mutedForeground }]} />
              <GraduationCap size={14} color={colors.accent} />
              <Text style={[styles.heroDetailText, { color: colors.textSecondary }]}>{profile.education}</Text>
            </View>
          </View>
        </View>

        <Animated.View style={{ opacity: fadeIn, transform: [{ translateY: slideUp }] }}>
          <View style={styles.statsAndActions}>
            <View style={styles.statsRow}>
              {[
                { num: profilePostCount, label: "posts", mode: "posts" as const },
                { num: followerCount, label: "followers", mode: "followers" as const },
                { num: followingCount, label: "following", mode: "following" as const },
              ].map((s) => (
                <TouchableOpacity
                  key={s.label}
                  testID={`user-profile-stat-${s.label}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${s.num} ${s.label}`}
                  style={styles.statItem}
                  activeOpacity={0.72}
                  onPress={() => {
                    router.push({ pathname: "/social-list", params: { mode: s.mode, userId: profile.id } });
                  }}
                >
                  <Text style={[styles.statNumber, { color: colors.foreground }]}>{s.num}</Text>
                  <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{s.label}</Text>
                </TouchableOpacity>
              ))}
              <View style={styles.statItem}>
                <View style={styles.compatBadge}>
                  <Sparkles size={14} color={colors.accent} />
                  <Text style={[styles.statNumber, { color: colors.accent }]}>{profile.compatibility}%</Text>
                </View>
                <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>match</Text>
              </View>
            </View>

            <View style={styles.actionRow}>
              {!isOwnProfile && !isFromSwipe && (
                <>
                  <Animated.View style={[styles.followBtnWrap, { transform: [{ scale: followScale }] }]}>
                    <TouchableOpacity
                      testID="user-profile-follow"
                      accessibilityRole="button"
                      accessibilityLabel={isBlocked ? "User blocked" : isFollowing ? "Unfollow profile" : "Follow profile"}
                      style={[styles.followBtn, { backgroundColor: colors.primary }, isFollowing && { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.cardBorder }, (isBlocked || isFollowSaving) && styles.disabledProfileAction]}
                      onPress={handleFollow}
                      accessibilityState={{ disabled: isBlocked || isFollowSaving, busy: isFollowSaving }}
                      aria-disabled={isBlocked || isFollowSaving}
                      disabled={isBlocked || isFollowSaving}
                      activeOpacity={isFollowSaving ? 1 : 0.7}
                    >
                      <Text style={[styles.followBtnText, { color: colors.primaryButtonText }, isFollowing && { color: colors.foreground }, isFollowSaving && { color: colors.mutedForeground }]}>
                        {isBlocked ? "Blocked" : isFollowSaving ? "Saving..." : isFollowing ? "Following" : "Follow"}
                      </Text>
                    </TouchableOpacity>
                  </Animated.View>
                  <TouchableOpacity
                    testID="user-profile-message"
                    accessibilityRole="button"
                    accessibilityLabel="Message profile"
                    style={[styles.messageBtn, { backgroundColor: colors.card, borderColor: colors.cardBorder }, isBlocked && styles.disabledProfileAction]}
                    accessibilityState={{ disabled: isBlocked }}
                    aria-disabled={isBlocked}
                    disabled={isBlocked}
                    activeOpacity={0.7}
                    onPress={handleMessageProfile}
                  >
                    <Send size={16} color={colors.primary} />
                    <Text style={[styles.messageBtnText, { color: colors.foreground }]}>{isBlocked ? "Blocked" : "Message"}</Text>
                  </TouchableOpacity>
                </>
              )}
              {!isOwnProfile && isFromSwipe && (
                <View style={styles.swipeSourceBanner}>
                  <Heart size={14} color={colors.accent} />
                  <Text style={[styles.swipeSourceText, { color: colors.textSecondary }]}>Swipe actions available below</Text>
                </View>
              )}
              {isOwnProfile && (
                <TouchableOpacity
                  testID="user-profile-edit-own"
                  accessibilityRole="button"
                  accessibilityLabel="Edit profile"
                  style={[styles.editOwnBtn, { backgroundColor: colors.primary }]}
                  onPress={() => router.push("/edit-profile")}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.editOwnBtnText, { color: colors.primaryButtonText }]}>Edit Profile</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>

          {!isOwnProfile && !isFromSwipe && (
            <View style={[styles.visibilityBanner, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}> 
              <Lock size={15} color={colors.warning} />
              <Text style={[styles.visibilityText, { color: colors.textSecondary }]}>Opened from <Text style={{ color: colors.foreground, fontWeight: "700" as const }}>{entryLabel}</Text>. Dating likes and passes are only unlocked from Swipe.</Text>
            </View>
          )}

          {actionNotice ? (
            <View style={[styles.visibilityBanner, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }]}>
              <Shield size={15} color={colors.accent} />
              <Text style={[styles.visibilityText, { color: colors.textSecondary }]}>{actionNotice}</Text>
            </View>
          ) : null}

          {isOwnProfile && (
            <View style={[styles.visibilityBanner, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              {React.createElement(visibilityIcon, { size: 15, color: colors.accent })}
              <Text style={[styles.visibilityText, { color: colors.textSecondary }]}>
                Full profile visible to: <Text style={{ color: colors.accent, fontWeight: "600" as const }}>{visibilityLabel}</Text>
              </Text>
            </View>
          )}

          {(isPremiumLocked || isHidden) ? (
            <View style={styles.lockedState}>
              <View style={[styles.lockedIcon, { backgroundColor: colors.accent + "14" }]}>
                {isHidden ? <Lock size={32} color={colors.mutedForeground} /> : <Gem size={32} color={colors.gold} />}
              </View>
              <Text style={[styles.lockedTitle, { color: colors.foreground }]}>
                {isHidden ? "Profile Hidden" : "Premium Profile"}
              </Text>
              <Text style={[styles.lockedSub, { color: colors.mutedForeground }]}>
                {isHidden
                  ? "This user has hidden their full profile"
                  : "Upgrade to Premium to see this user's full profile details"}
              </Text>
              {isPremiumLocked && (
                <TouchableOpacity
                  testID="user-profile-upgrade"
                  accessibilityRole="button"
                  accessibilityLabel="Upgrade to premium"
                  style={[styles.upgradeCta, { backgroundColor: colors.primary }]}
                  onPress={() => router.push("/premium")}
                  activeOpacity={0.7}
                >
                  <Crown size={16} color={colors.primaryButtonText} />
                  <Text style={[styles.upgradeCtaText, { color: colors.primaryButtonText }]}>Upgrade to Premium</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            <>
              <View style={[styles.tabBar, { borderBottomColor: colors.border }]}>
                {tabs.map((tab) => (
                  <TouchableOpacity
                    key={tab.key}
                    testID={`user-profile-tab-${tab.key}`}
                    accessibilityRole="tab"
                    accessibilityLabel={`${tab.label} tab`}
                    accessibilityState={{ selected: activeTab === tab.key }}
                    aria-selected={activeTab === tab.key}
                    style={[styles.tabItem, activeTab === tab.key && { borderBottomColor: colors.primary }]}
                    onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setActiveTab(tab.key); }}
                    activeOpacity={0.7}
                  >
                    <tab.icon size={18} color={activeTab === tab.key ? colors.primary : colors.mutedForeground} />
                    <Text style={[styles.tabLabel, { color: activeTab === tab.key ? colors.primary : colors.mutedForeground }]}>{tab.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              {activeTab === "about" && renderAboutTab(profile, colors)}
              {activeTab === "culture" && renderCultureTab(profile, colors)}
              {activeTab === "dating" && renderDatingTab(profile, colors)}
              {activeTab === "photos" && renderPhotosTab(profile, userPhotos, colors, photoSize)}
              {activeTab === "photos" && isLiveMode && userPhotos.length > 0 ? (
                <View style={[styles.photosFooter, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                  <Text style={[styles.photosFooterText, { color: colors.mutedForeground }]}>
                    {isLoadingMoreProfilePosts ? "Loading more photos..." : hasMoreLiveProfilePosts ? "Scroll for more photos" : "All profile photos loaded"}
                  </Text>
                </View>
              ) : null}
            </>
          )}

          <View style={{ height: insets.bottom + (canUseSwipeActions ? 100 : 110) }} />
        </Animated.View>
      </Animated.ScrollView>

      {canUseSwipeActions && !isOwnProfile && (
        <Animated.View style={[datingStyles.actionBarContainer, { paddingBottom: insets.bottom + 8, transform: [{ translateY: actionBarSlide }] }]}>
          {Platform.OS === "web" ? (
            <View style={[datingStyles.actionBarInner, { backgroundColor: colors.glass }]}>
              <DatingActionButton
                onPress={() => handleDatingAction("pass")}
                style={[datingStyles.passBtn, { backgroundColor: colors.card }, platformShadow({ color: colors.shadowColor, offsetY: 2, radius: 8, opacity: 0.1, elevation: 3 }), isDatingActionSaving && styles.disabledProfileAction]}
                testID="user-profile-swipe-pass-web"
                accessibilityLabel="Pass profile"
                disabled={isDatingActionSaving}
              >
                <X size={24} color={colors.nope} />
              </DatingActionButton>
              <DatingActionButton
                onPress={() => handleDatingAction("superlike")}
                style={[datingStyles.superlikeBtn, { backgroundColor: colors.card }, platformShadow({ color: colors.shadowColor, offsetY: 2, radius: 8, opacity: 0.1, elevation: 3 }), (isBlocked || isDatingActionSaving) && styles.disabledProfileAction]}
                testID="user-profile-swipe-superlike-web"
                accessibilityLabel="Super Like profile"
                disabled={isBlocked || isDatingActionSaving}
              >
                <Star size={22} color={colors.gold} />
              </DatingActionButton>
              <DatingActionButton
                onPress={() => handleDatingAction("like")}
                style={[datingStyles.likeBtn, { backgroundColor: colors.primary }, platformShadow({ color: colors.primary, offsetY: 3, radius: 12, opacity: 0.15, elevation: 4 }), (isBlocked || isDatingActionSaving) && styles.disabledProfileAction]}
                testID="user-profile-swipe-like-web"
                accessibilityLabel="Like profile"
                disabled={isBlocked || isDatingActionSaving}
                large
              >
                <Heart size={28} color="#FFFFFF" fill="#FFFFFF" />
              </DatingActionButton>
              <DatingActionButton
                onPress={handleMessageProfile}
                style={[datingStyles.msgBtn, { backgroundColor: colors.card }, platformShadow({ color: colors.shadowColor, offsetY: 2, radius: 8, opacity: 0.1, elevation: 3 }), (isBlocked || isDatingActionSaving) && styles.disabledProfileAction]}
                testID="user-profile-swipe-message-web"
                accessibilityLabel="Message profile"
                disabled={isBlocked || isDatingActionSaving}
              >
                <Send size={20} color={colors.accent} />
              </DatingActionButton>
            </View>
          ) : (
            <BlurView tint={colors.blurTint} intensity={70} style={datingStyles.actionBarInner}>
              <DatingActionButton
                onPress={() => handleDatingAction("pass")}
                style={[datingStyles.passBtn, { backgroundColor: colors.card }, platformShadow({ color: colors.shadowColor, offsetY: 2, radius: 8, opacity: 0.1, elevation: 3 }), isDatingActionSaving && styles.disabledProfileAction]}
                testID="user-profile-swipe-pass-native"
                accessibilityLabel="Pass profile"
                disabled={isDatingActionSaving}
              >
                <X size={24} color={colors.nope} />
              </DatingActionButton>
              <DatingActionButton
                onPress={() => handleDatingAction("superlike")}
                style={[datingStyles.superlikeBtn, { backgroundColor: colors.card }, platformShadow({ color: colors.shadowColor, offsetY: 2, radius: 8, opacity: 0.1, elevation: 3 }), (isBlocked || isDatingActionSaving) && styles.disabledProfileAction]}
                testID="user-profile-swipe-superlike-native"
                accessibilityLabel="Super Like profile"
                disabled={isBlocked || isDatingActionSaving}
              >
                <Star size={22} color={colors.gold} />
              </DatingActionButton>
              <DatingActionButton
                onPress={() => handleDatingAction("like")}
                style={[datingStyles.likeBtn, { backgroundColor: colors.primary }, platformShadow({ color: colors.primary, offsetY: 3, radius: 12, opacity: 0.15, elevation: 4 }), (isBlocked || isDatingActionSaving) && styles.disabledProfileAction]}
                testID="user-profile-swipe-like-native"
                accessibilityLabel="Like profile"
                disabled={isBlocked || isDatingActionSaving}
                large
              >
                <Heart size={28} color="#FFFFFF" fill="#FFFFFF" />
              </DatingActionButton>
              <DatingActionButton
                onPress={handleMessageProfile}
                style={[datingStyles.msgBtn, { backgroundColor: colors.card }, platformShadow({ color: colors.shadowColor, offsetY: 2, radius: 8, opacity: 0.1, elevation: 3 }), (isBlocked || isDatingActionSaving) && styles.disabledProfileAction]}
                testID="user-profile-swipe-message-native"
                accessibilityLabel="Message profile"
                disabled={isBlocked || isDatingActionSaving}
              >
                <Send size={20} color={colors.accent} />
              </DatingActionButton>
            </BlurView>
          )}
        </Animated.View>
      )}
      {!canUseSwipeActions && (
        <AppBottomNav active={isOwnProfile ? "profile" : isFromSwipe ? "dating" : "feed"} />
      )}
    </View>
  );
}

function SectionCard({ title, icon: Icon, children, colors }: { title: string; icon: LucideIcon; children: React.ReactNode; colors: ThemeColors }) {
  return (
    <View style={[sectionStyles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
      <View style={sectionStyles.cardHeader}>
        <View style={[sectionStyles.cardIconWrap, { backgroundColor: colors.accent + "14" }]}>
          <Icon size={16} color={colors.accent} />
        </View>
        <Text style={[sectionStyles.cardTitle, { color: colors.foreground }]}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

function InfoRow({ label, value, icon: Icon, colors }: { label: string; value: string; icon: LucideIcon; colors: ThemeColors }) {
  return (
    <View style={sectionStyles.infoRow}>
      <Icon size={15} color={colors.mutedForeground} />
      <View style={sectionStyles.infoContent}>
        <Text style={[sectionStyles.infoLabel, { color: colors.mutedForeground }]}>{label}</Text>
        <Text style={[sectionStyles.infoValue, { color: colors.foreground }]}>{value}</Text>
      </View>
    </View>
  );
}

function ChipRow({ items, colors, accentColor }: { items: string[]; colors: ThemeColors; accentColor?: string }) {
  const chipColor = accentColor || colors.accent;
  return (
    <View style={sectionStyles.chipRow}>
      {items.map((item) => (
        <View key={item} style={[sectionStyles.chip, { backgroundColor: chipColor + "14", borderColor: chipColor + "26" }]}>
          <Text style={[sectionStyles.chipText, { color: chipColor }]}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

function renderAboutTab(profile: UserProfile, colors: ThemeColors) {
  return (
    <View style={sectionStyles.tabContent}>
      {hasText(profile.aboutMe) ? (
        <SectionCard title="About Me" icon={BookHeart} colors={colors}>
          <Text style={[sectionStyles.aboutText, { color: colors.textSecondary }]}>{profile.aboutMe}</Text>
        </SectionCard>
      ) : null}

      <SectionCard title="Basic Info" icon={Users} colors={colors}>
        <InfoRow label="Location" value={profile.location} icon={MapPin} colors={colors} />
        {hasText(profile.hometown) ? <InfoRow label="Hometown" value={profile.hometown} icon={Mountain} colors={colors} /> : null}
        <InfoRow label="Region" value={profile.region} icon={Flag} colors={colors} />
        <InfoRow label="Occupation" value={profile.occupation} icon={Briefcase} colors={colors} />
        <InfoRow label="Education" value={profile.education} icon={GraduationCap} colors={colors} />
        {hasText(profile.zodiacSign) ? <InfoRow label="Zodiac" value={profile.zodiacSign} icon={Star} colors={colors} /> : null}
        {hasText(profile.personalityType) ? <InfoRow label="Personality" value={profile.personalityType} icon={Brain} colors={colors} /> : null}
      </SectionCard>

      <SectionCard title="Interests" icon={Sparkles} colors={colors}>
        <ChipRow items={profile.interests} colors={colors} />
      </SectionCard>

      <SectionCard title="Bio" icon={MessageCircle} colors={colors}>
        <Text style={[sectionStyles.aboutText, { color: colors.textSecondary }]}>{profile.bio}</Text>
      </SectionCard>
    </View>
  );
}

function renderCultureTab(profile: UserProfile, colors: ThemeColors) {
  const culture = profile.kurdishCulture;
  return (
    <View style={sectionStyles.tabContent}>
      <SectionCard title="Language & Identity" icon={Languages} colors={colors}>
        <InfoRow label="Kurdish Dialect" value={culture.dialect} icon={Globe} colors={colors} />
        <InfoRow label="Kurdish Level" value={TONGUE_LABELS[culture.motherTongueLevel]} icon={Languages} colors={colors} />
        {hasText(culture.tribe) ? <InfoRow label="Tribe" value={culture.tribe} icon={Users} colors={colors} /> : null}
        {hasText(culture.diasporaGeneration) ? (
          <InfoRow label="Generation" value={GENERATION_LABELS[culture.diasporaGeneration]} icon={Flag} colors={colors} />
        ) : null}
        {culture.otherLanguages.length > 0 && (
          <View style={sectionStyles.infoRow}>
            <Globe size={15} color={colors.mutedForeground} />
            <View style={sectionStyles.infoContent}>
              <Text style={[sectionStyles.infoLabel, { color: colors.mutedForeground }]}>Other Languages</Text>
              <ChipRow items={culture.otherLanguages} colors={colors} accentColor={colors.info} />
            </View>
          </View>
        )}
      </SectionCard>

      <SectionCard title="Traditional Dance" icon={Music} colors={colors}>
        <ChipRow items={culture.traditionalDance} colors={colors} accentColor={colors.accent} />
      </SectionCard>

      <SectionCard title="Kurdish Food" icon={ChefHat} colors={colors}>
        <ChipRow items={culture.favoriteKurdishFood} colors={colors} accentColor={colors.warning} />
      </SectionCard>

      <SectionCard title="Kurdish Music" icon={Music} colors={colors}>
        <ChipRow items={culture.favoriteKurdishMusic} colors={colors} accentColor={colors.accent} />
      </SectionCard>

      <SectionCard title="Kurdish Values" icon={HeartHandshake} colors={colors}>
        <ChipRow items={culture.kurdishValues} colors={colors} accentColor={colors.primary} />
      </SectionCard>

      {hasText(culture.newrozCelebration) ? (
        <SectionCard title="Newroz Celebration" icon={Flame} colors={colors}>
          <Text style={[sectionStyles.aboutText, { color: colors.textSecondary }]}>{culture.newrozCelebration}</Text>
        </SectionCard>
      ) : null}

      {culture.kurdishHeroes && culture.kurdishHeroes.length > 0 && (
        <SectionCard title="Kurdish Heroes" icon={Shield} colors={colors}>
          <ChipRow items={culture.kurdishHeroes} colors={colors} accentColor={colors.gold} />
        </SectionCard>
      )}

      {hasText(culture.connectionToHomeland) ? (
        <SectionCard title="Connection to Homeland" icon={Mountain} colors={colors}>
          <Text style={[sectionStyles.aboutText, { color: colors.textSecondary }]}>{culture.connectionToHomeland}</Text>
        </SectionCard>
      ) : null}
    </View>
  );
}

function renderDatingTab(profile: UserProfile, colors: ThemeColors) {
  const dating = profile.dating;
  return (
    <View style={sectionStyles.tabContent}>
      <SectionCard title="Looking For" icon={Heart} colors={colors}>
        <View style={[sectionStyles.lookingForBadge, { backgroundColor: colors.primary + "14" }]}>
          <Heart size={18} color={colors.primary} fill={colors.primary} />
          <Text style={[sectionStyles.lookingForText, { color: colors.primary }]}>
            {LOOKING_FOR_LABELS[dating.lookingFor]}
          </Text>
        </View>
        <InfoRow label="Status" value={dating.relationshipStatus.charAt(0).toUpperCase() + dating.relationshipStatus.slice(1)} icon={CircleDot} colors={colors} />
      </SectionCard>

      <SectionCard title="About Me" icon={Users} colors={colors}>
        {hasText(dating.height) ? <InfoRow label="Height" value={dating.height} icon={Ruler} colors={colors} /> : null}
        {hasText(dating.bodyType) ? <InfoRow label="Body Type" value={dating.bodyType} icon={Users} colors={colors} /> : null}
        <InfoRow label="Smoking" value={dating.smoking.charAt(0).toUpperCase() + dating.smoking.slice(1)} icon={Cigarette} colors={colors} />
        <InfoRow label="Drinking" value={dating.drinking.charAt(0).toUpperCase() + dating.drinking.slice(1)} icon={Wine} colors={colors} />
      </SectionCard>

      <SectionCard title="Faith & Family" icon={Church} colors={colors}>
        <InfoRow label="Religion" value={dating.religion} icon={Church} colors={colors} />
        <InfoRow label="Religious Level" value={RELIGIOUS_LABELS[dating.religiousLevel]} icon={BookHeart} colors={colors} />
        <InfoRow label="Children" value={CHILDREN_LABELS[dating.wantsChildren]} icon={Baby} colors={colors} />
        <InfoRow label="Family Oriented" value={dating.familyOriented ? "Yes" : "No"} icon={Users} colors={colors} />
      </SectionCard>

      <SectionCard title="Love Language" icon={HeartHandshake} colors={colors}>
        <View style={[sectionStyles.lookingForBadge, { backgroundColor: colors.accent + "14" }]}>
          <HeartHandshake size={18} color={colors.accent} />
          <Text style={[sectionStyles.lookingForText, { color: colors.accent }]}>{dating.loveLanguage}</Text>
        </View>
      </SectionCard>

      {hasText(dating.idealDate) ? (
        <SectionCard title="Ideal Date" icon={Calendar} colors={colors}>
          <Text style={[sectionStyles.aboutText, { color: colors.textSecondary }]}>{dating.idealDate}</Text>
        </SectionCard>
      ) : null}

      {dating.greenFlags && dating.greenFlags.length > 0 && (
        <SectionCard title="Green Flags" icon={Sparkles} colors={colors}>
          <ChipRow items={dating.greenFlags} colors={colors} accentColor={colors.success} />
        </SectionCard>
      )}

      {dating.dealbreakers && dating.dealbreakers.length > 0 && (
        <SectionCard title="Dealbreakers" icon={Shield} colors={colors}>
          <ChipRow items={dating.dealbreakers} colors={colors} accentColor={colors.destructive} />
        </SectionCard>
      )}
    </View>
  );
}

function renderPhotosTab(profile: UserProfile, userPhotos: string[], colors: ThemeColors, photoSize: number) {
  return (
    <View style={sectionStyles.photosContainer}>
      {userPhotos.length === 0 ? (
        <View style={sectionStyles.emptyPhotos}>
          <Grid3x3 size={40} color={colors.mutedForeground} />
          <Text style={[sectionStyles.emptyText, { color: colors.foreground }]}>No photos yet</Text>
        </View>
      ) : (
        <View style={sectionStyles.photoGrid}>
          {userPhotos.map((photo, index) => (
            <TouchableOpacity
              key={index}
              testID={`user-profile-grid-photo-${index}`}
              accessibilityRole="button"
              accessibilityLabel={`Open profile photo ${index + 1}`}
              activeOpacity={0.85}
              onPress={() => router.push({
                pathname: "/story-viewer",
                params: {
                  storyId: "profile-photo",
                  photo,
                  userId: profile.id,
                  userName: profile.name,
                  userAvatar: profile.avatar,
                },
              })}
            >
              <Image source={{ uri: photo }} style={[sectionStyles.gridPhoto, { width: photoSize, height: photoSize, backgroundColor: colors.secondary }]} contentFit="cover" transition={Platform.OS === "web" ? 0 : 200} />
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  profileScroller: { flex: 1 },
  profileScrollerWithActionBar: { marginBottom: 94 },
  errorState: { flex: 1, justifyContent: "center", alignItems: "center", gap: 12, paddingHorizontal: 32 },
  errorTitle: { fontSize: 18, fontWeight: "700" as const, textAlign: "center" as const },
  errorSubtitle: { fontSize: 14, lineHeight: 20, textAlign: "center" as const },
  backBtn: { paddingHorizontal: 24, paddingVertical: 12, borderRadius: 24 },
  backBtnText: { fontSize: 14, fontWeight: "700" as const },
  stickyHeader: {
    position: "absolute", top: 0, left: 0, right: 0, zIndex: 20,
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 12, paddingBottom: 10,
  },
  headerBackBtn: { padding: 6 },
  stickyHeaderName: { fontSize: 16, fontWeight: "700" as const, flex: 1, textAlign: "center" as const },
  headerMoreBtn: { padding: 6 },
  profileOptionsMenu: {
    position: "absolute",
    top: 58,
    right: 12,
    zIndex: 30,
    width: 190,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  profileOptionItem: { paddingHorizontal: 14, paddingVertical: 11, flexDirection: "row", alignItems: "center", gap: 8 },
  profileOptionText: { fontSize: 13, fontWeight: "800" as const },
  profileStateBanner: {
    position: "absolute",
    top: 112,
    right: 16,
    zIndex: 29,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  profileStateText: { fontSize: 12, fontWeight: "900" as const },
  heroImage: { width: "100%", height: "100%", position: "absolute" },
  heroGradient: { position: "absolute", bottom: 0, left: 0, right: 0, height: "60%" },
  heroDotsRow: { position: "absolute", top: 0, left: 12, right: 12, flexDirection: "row", gap: 4, zIndex: 6 },
  heroDotButton: { flex: 1, minHeight: 40, justifyContent: "center" },
  heroDot: { flex: 1, height: 3, borderRadius: 1.5, backgroundColor: "rgba(255,255,255,0.35)" },
  heroDotActive: { backgroundColor: "rgba(255,255,255,0.95)" },
  heroTapZones: { position: "absolute", top: 44, left: 0, right: 0, height: "46%", flexDirection: "row", zIndex: 5 },
  heroTapLeft: { flex: 1 },
  heroTapRight: { flex: 1 },
  floatingBack: {
    position: "absolute", left: 12, width: 44, height: 44, borderRadius: 22,
    backgroundColor: "rgba(0,0,0,0.35)", justifyContent: "center", alignItems: "center", zIndex: 10,
  },
  floatingMore: {
    position: "absolute", right: 12, width: 44, height: 44, borderRadius: 22,
    backgroundColor: "rgba(0,0,0,0.35)", justifyContent: "center", alignItems: "center", zIndex: 10,
  },
  heroInfo: { position: "absolute", bottom: 0, left: 0, right: 0, paddingHorizontal: 16, paddingBottom: 16 },
  heroModeRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" },
  entryBadge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  entryBadgeText: { fontSize: 11, fontWeight: "800" as const, letterSpacing: 0.2 },
  heroNameRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 },
  heroName: { fontSize: 26, fontWeight: "800" as const, letterSpacing: 0 },
  heroDetailRow: { flexDirection: "row", alignItems: "center", gap: 5, marginBottom: 4, flexWrap: "wrap" },
  heroDetailText: { fontSize: 13 },
  detailDot: { width: 3, height: 3, borderRadius: 1.5 },
  statsAndActions: { paddingHorizontal: 16, paddingTop: 14 },
  statsRow: { flexDirection: "row", justifyContent: "space-around", paddingBottom: 14 },
  statItem: { minWidth: 64, minHeight: 44, alignItems: "center", justifyContent: "center" },
  statNumber: { fontSize: 17, fontWeight: "700" as const },
  statLabel: { fontSize: 12, marginTop: 2 },
  compatBadge: { flexDirection: "row", alignItems: "center", gap: 4 },
  actionRow: { flexDirection: "row", gap: 8, paddingBottom: 12 },
  followBtnWrap: { flex: 1 },
  followBtn: { borderRadius: 24, paddingVertical: 10, alignItems: "center" },
  followBtnText: { fontSize: 14, fontWeight: "700" as const },
  disabledProfileAction: { opacity: 0.55 },
  messageBtn: {
    flex: 1, borderRadius: 24, paddingVertical: 10, alignItems: "center",
    flexDirection: "row", justifyContent: "center", gap: 6, borderWidth: 1,
  },
  messageBtnText: { fontSize: 14, fontWeight: "600" as const },
  swipeSourceBanner: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 6, paddingVertical: 10, borderRadius: 24,
  },
  swipeSourceText: { fontSize: 13, fontWeight: "500" as const },
  editOwnBtn: { flex: 1, borderRadius: 24, paddingVertical: 10, alignItems: "center" },
  editOwnBtnText: { fontSize: 14, fontWeight: "700" as const },
  visibilityBanner: {
    flexDirection: "row", alignItems: "center", gap: 8,
    marginHorizontal: 16, marginBottom: 12, paddingHorizontal: 14, paddingVertical: 10,
    borderRadius: 14, borderWidth: 1,
  },
  visibilityText: { fontSize: 13 },
  adminAuditBanner: {
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  adminAuditBadge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  adminAuditBadgeText: {
    fontSize: 11,
    fontWeight: "800" as const,
  },
  adminAuditContent: {
    gap: 4,
  },
  adminAuditTitle: {
    fontSize: 14,
    fontWeight: "700" as const,
  },
  adminAuditSubtitle: {
    fontSize: 12,
    lineHeight: 17,
  },
  adminAuditChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 4,
  },
  adminAuditChip: {
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  adminAuditChipText: {
    fontSize: 10,
    fontWeight: "700" as const,
  },
  tabBar: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth, marginHorizontal: 16 },
  tabItem: {
    flex: 1, alignItems: "center", paddingVertical: 12, gap: 4,
    borderBottomWidth: 2, borderBottomColor: "transparent", flexDirection: "row", justifyContent: "center",
  },
  tabLabel: { fontSize: 12, fontWeight: "600" as const },
  photosFooter: { marginHorizontal: 16, marginTop: 12, borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, alignItems: "center" },
  photosFooterText: { fontSize: 12, fontWeight: "800" as const },
  lockedState: { alignItems: "center", paddingVertical: 60, paddingHorizontal: 32, gap: 12 },
  lockedIcon: { width: 72, height: 72, borderRadius: 36, justifyContent: "center", alignItems: "center" },
  lockedTitle: { fontSize: 20, fontWeight: "700" as const },
  lockedSub: { fontSize: 14, textAlign: "center" as const, lineHeight: 20 },
  upgradeCta: {
    flexDirection: "row", alignItems: "center", gap: 8,
    paddingHorizontal: 28, paddingVertical: 14, borderRadius: 26, marginTop: 8,
  },
  upgradeCtaText: { fontSize: 15, fontWeight: "700" as const },
});

const datingStyles = StyleSheet.create({
  actionBarContainer: {
    position: "absolute", bottom: 0, left: 0, right: 0, zIndex: 30,
  },
  actionBarInner: {
    flexDirection: "row", justifyContent: "center", alignItems: "center",
    paddingTop: 14, paddingHorizontal: 24, gap: 16,
    overflow: "hidden",
  },
  actionSmall: {
    width: 48, height: 48, borderRadius: 24, justifyContent: "center", alignItems: "center",
  },
  actionLarge: {
    width: 62, height: 62, borderRadius: 31, justifyContent: "center", alignItems: "center",
  },
  passBtn: {},
  superlikeBtn: {},
  likeBtn: {},
  msgBtn: {},
});

const sectionStyles = StyleSheet.create({
  tabContent: { paddingHorizontal: 16, paddingTop: 14, gap: 12 },
  card: {
    borderRadius: 18, overflow: "hidden", borderWidth: 1, padding: 16,
  },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 14 },
  cardIconWrap: { width: 32, height: 32, borderRadius: 10, justifyContent: "center", alignItems: "center" },
  cardTitle: { fontSize: 16, fontWeight: "700" as const },
  aboutText: { fontSize: 14, lineHeight: 22 },
  infoRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 8 },
  infoContent: { flex: 1 },
  infoLabel: { fontSize: 11, fontWeight: "600" as const, textTransform: "uppercase" as const, letterSpacing: 0.5, marginBottom: 2 },
  infoValue: { fontSize: 14, fontWeight: "500" as const },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  chip: { borderRadius: 16, paddingHorizontal: 12, paddingVertical: 5, borderWidth: 1 },
  chipText: { fontSize: 12, fontWeight: "500" as const },
  lookingForBadge: {
    flexDirection: "row", alignItems: "center", gap: 8,
    borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, marginBottom: 8,
  },
  lookingForText: { fontSize: 15, fontWeight: "700" as const },
  photosContainer: { paddingTop: 4 },
  photoGrid: { flexDirection: "row", flexWrap: "wrap", gap: GRID_GAP },
  gridPhoto: {},
  emptyPhotos: { alignItems: "center", justifyContent: "center", paddingVertical: 60, gap: 8 },
  emptyText: { fontSize: 17, fontWeight: "700" as const },
});

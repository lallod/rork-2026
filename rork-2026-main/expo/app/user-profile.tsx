import React, { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { View, StyleSheet, Animated, Platform, useWindowDimensions } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, router } from "expo-router";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";
import * as Haptics from "@/lib/ui/haptics";
import {
  MapPin, BadgeCheck, Crown, Heart, Bookmark, Grid3x3, MoreHorizontal,
  Sparkles, Briefcase, GraduationCap, Ruler, Cigarette, Wine, Baby, BookHeart,
  Globe, Music, Church, Users, MessageCircle, Shield, Star,
  Languages, Mountain, Calendar, Flag, HeartHandshake, CircleDot, Brain,
  Lock, Gem, Send, X, LucideIcon,
} from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";
import { useLanguage } from "@/contexts/LanguageContext";
import type { ThemeColors } from "@/constants/colors";
import type { UserProfile } from "@/types/domain";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { PROFILE_ENTRY_SOURCE_LABELS, getProfileEntrySource, type ProfileEntrySource } from "@/constants/profile-source";
import AppBottomNav from "@/components/AppBottomNav";
import BackIcon from "@/components/BackIcon";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { fetchLiveMembership } from "@/lib/api/membership";
import { getApiBaseUrl } from "@/lib/api/client";
import { fetchLiveProfile, fetchLiveSocialProfiles, followLiveProfile } from "@/lib/api/profiles";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { fetchLiveDatingActions, fetchLiveFeedPosts, fetchLiveMatches, fetchLiveSavedItems, saveLiveDatingAction, startLiveConversationOrCreateMessageRequest, toggleLiveSavedItem, type LiveSavedItem } from "@/lib/api/social";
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
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { MemberTranslationField } from "@/components/translation/MemberTranslationField";
import { useMessageAction } from "@/lib/messages/useMessageAction";
import { fetchLocalFollowIds, saveLocalFollowState } from "@/lib/social/localFollows";
import { fetchLocalDatingActions, saveLocalDatingAction, type LocalDatingAction } from "@/lib/social/localDatingActions";
import { getDailyDatingLimits, hasActivePaidMembership, hasReachedDailyDatingLimit } from "@/lib/social/datingLimits";
import { useLocalSavedItem } from "@/lib/social/useLocalSavedItem";
import LocalSavedFeedback from "@/components/LocalSavedFeedback";
import { fetchLocalFeedPosts } from "@/lib/feed/localFeed";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { requestProfilePhotoAccess } from "@/lib/supabase/photoPrivacy";
import { fetchSyntheticProfileEngagement, setSyntheticProfileInteraction, type SyntheticProfileEngagement } from "@/lib/api/syntheticInteractions";
import { CHILDREN_LABELS, LOOKING_FOR_LABELS, RELIGIOUS_LABELS, TONGUE_LABELS, formatProfileChoiceList } from "@/lib/profile/profileDisplay";

const GRID_GAP = 2;
const GRID_COLS = 3;
const PROFILE_POSTS_PAGE_SIZE = 20;
const USE_NATIVE_DRIVER = Platform.OS !== "web";

type TabKey = "about" | "culture" | "dating" | "photos";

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
  const reducedMotion = useReducedMotion();
  const handlePress = useCallback(() => {
    if (disabled) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (!reducedMotion) Animated.sequence([
      Animated.timing(scaleAnim, { toValue: 0.88, duration: 80, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.spring(scaleAnim, { toValue: 1, speed: 18, bounciness: 10, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
    onPress();
  }, [disabled, onPress, scaleAnim, reducedMotion]);

  return (
    <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
      <TouchableOpacity testID={testID} accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled }} aria-disabled={disabled} disabled={disabled} style={[large ? datingStyles.actionLarge : datingStyles.actionSmall, style]} onPress={handlePress} activeOpacity={disabled ? 1 : 0.7}>
        {children}
      </TouchableOpacity>
    </Animated.View>
  );
}

export default function UserProfileScreen() {
  const params = useLocalSearchParams<{ userId?: string | string[]; id?: string | string[] }>();
  const { authUserId, dataSourceMode } = useAppAccess();
  const profileScreenKey = JSON.stringify([authUserId, dataSourceMode, firstParam(params.userId) ?? firstParam(params.id)]);
  return <UserProfileContent key={profileScreenKey} />;
}

function UserProfileContent() {
  const reducedMotion = useReducedMotion();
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
  const safetyPending = useRef(false);
  const followPending = useRef(false);
  const [isFollowSaving, setIsFollowSaving] = useState(false);
  const [isDatingActionSaving, setIsDatingActionSaving] = useState(false);
  const [isPhotoAccessSaving, setIsPhotoAccessSaving] = useState(false);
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
  const { t } = useLanguage();
  const { dataSourceMode, authUserId } = useAppAccess();
  const { currentUser, profiles: appProfiles, getUserById, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? ""
    : isLiveMode && isSupabaseAuthEnabled() ? authUserId ?? "" : toLiveUserId(currentUser.id);
  const safetyAccount = useSettingsAccount(isLiveMode ? authUserId ?? "" : liveCurrentUserId, dataSourceMode);
  const { begin: beginMessageAction, busy: isMessageActionPending } = useMessageAction(
    isLiveMode ? authUserId ?? "" : liveCurrentUserId, JSON.stringify([dataSourceMode, liveCurrentUserId, requestedUserId]),
  );
  const allProfiles = [currentUser, ...appProfiles];
  const mobileStageWidth = Math.min(windowWidth, 430);
  const photoSize = (mobileStageWidth - GRID_GAP * (GRID_COLS - 1)) / GRID_COLS;
  const profileLookupIds = getProfileLookupIds(requestedUserId);
  const hasApiBaseUrl = Boolean(getApiBaseUrl());
  const hasLiveProfileBackend = hasApiBaseUrl || isSupabaseAuthEnabled();
  const liveProfileId = requestedUserId ? (requestedUserId === "me" ? liveCurrentUserId : toLiveUserId(requestedUserId)) : "";
  const preferencesQueryKey = queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode);
  const datingActionsQueryKey = isLiveMode
    ? queryKeys.profiles.liveDatingActions(liveCurrentUserId)
    : queryKeys.profiles.localDatingActions(liveCurrentUserId);
  const localProfile = profileLookupIds.map((id) => getUserById(id)).find(Boolean)
    ?? allProfiles.find((p) => profileLookupIds.includes(p.id));
  const isRequestedOwnLiveProfile = Boolean(liveProfileId && isSameLiveUserId(liveProfileId, liveCurrentUserId));
  const liveProfileLookupId = requestedUserId && requestedUserId !== "me" ? requestedUserId : liveProfileId;
  const shouldFetchLiveProfile = hasLiveProfileBackend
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
  const datingActionsQuery = useQuery({
    queryKey: datingActionsQueryKey,
    queryFn: () => isLiveMode ? fetchLiveDatingActions(liveCurrentUserId) : fetchLocalDatingActions(liveCurrentUserId),
    enabled: Boolean(liveCurrentUserId) && canUseSwipeActions,
    refetchOnMount: "always",
  });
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
  const localBookmark = useLocalSavedItem(liveCurrentUserId, "profile", profile?.id ?? "", dataSourceMode !== "live");
  const saveDisabled = dataSourceMode === "live" ? pendingProfileActions.has("save") : localBookmark.blocked;
  const savedItemsQueryKey = queryKeys.saved.live(liveCurrentUserId);
  const savedItemsQuery = useQuery({
    queryKey: savedItemsQueryKey,
    queryFn: () => fetchLiveSavedItems(liveCurrentUserId),
    enabled: dataSourceMode === "live" && Boolean(profile && liveCurrentUserId),
    staleTime: 30_000,
    refetchOnMount: "always",
  });
  const syntheticProfileEngagementQueryKey = useMemo(
    () => ["beta-synthetic-profile-engagement", profile?.id ?? "unknown", liveCurrentUserId] as const,
    [profile?.id, liveCurrentUserId],
  );
  const syntheticProfileEngagementQuery = useQuery({
    queryKey: syntheticProfileEngagementQueryKey,
    queryFn: async () => {
      if (!profile?.id) return null;
      return (await fetchSyntheticProfileEngagement([profile.id], liveCurrentUserId)).get(profile.id) ?? null;
    },
    enabled: isLiveMode && Boolean(profile?.isSynthetic && profile.id && liveCurrentUserId),
    staleTime: 10_000,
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
  const hasPremiumAccess = isLiveMode
    ? hasActivePaidMembership(membershipQuery.data)
    : Boolean(currentUser.premium || hasActivePaidMembership(membershipQuery.data));
  const activeDailyLimitMax = useMemo(
    () => getDailyDatingLimits(membershipQuery.data, !isLiveMode && currentUser.premium),
    [currentUser.premium, isLiveMode, membershipQuery.data],
  );
  const dailyDatingCounts = useMemo(() => {
    const todayActions = (datingActionsQuery.data ?? []).filter((action) => !action.isSynthetic && isSameLocalDay(action.createdAt));
    return {
      likes: todayActions.filter((action) => action.action === "like").length,
      superlikes: todayActions.filter((action) => action.action === "superlike").length,
    };
  }, [datingActionsQuery.data]);
  const activeProfileId = profile?.id ?? requestedUserId ?? "";
  const isProfileSaved = dataSourceMode !== "live" ? localBookmark.saved : Boolean(profile && (
    syntheticProfileEngagementQuery.data?.saved
    || (savedItemsQuery.data ?? []).some((item: LiveSavedItem) => (
      (item.entityType === "person" || item.entityType === "profile" || item.route === "/user-profile")
      && isSameLiveUserId(item.entityId, profile.id)
    ))
  ));
  const liveShareMatchesQuery = useQuery({
    queryKey: queryKeys.messages.matches(liveCurrentUserId),
    queryFn: () => fetchLiveMatches(liveCurrentUserId),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
  });
  const liveFollowerProfiles = (followerProfilesQuery.data ?? []).filter(isPublicProfile);
  const liveFollowingProfiles = (followingProfilesQuery.data ?? []).filter(isPublicProfile);
  const profileShareTarget = profile
    ? getFirstShareTarget(
      currentUser,
      appProfiles,
      [profile.id],
      isLiveMode ? (liveShareMatchesQuery.data ?? []).map((match) => match.id) : undefined,
    )
    : null;

  useEffect(() => {
    setActiveTab("about");
    setIsFollowing(false);
    setActionNotice(null);
    setActivePhotoIdx(0);
    setShowProfileOptions(false);
    setIsBlocked(false);
    setIsHiddenFromProfile(false);
    setIsPhotoAccessSaving(false);
  }, [activeProfileId]);

  useEffect(() => {
    if (reducedMotion) { actionBarSlide.setValue(isFromSwipe ? 0 : 100); return; }
    const animation = Animated.spring(actionBarSlide, { toValue: isFromSwipe ? 0 : 100, speed: 14, bounciness: 6, useNativeDriver: USE_NATIVE_DRIVER });
    animation.start();
    return () => animation.stop();
  }, [isFromSwipe, actionBarSlide, reducedMotion]);

  useEffect(() => {
    if (Platform.OS === "web" || reducedMotion) {
      fadeIn.setValue(1);
      slideUp.setValue(0);
      return;
    }
    const animation = Animated.parallel([
      Animated.timing(fadeIn, { toValue: 1, duration: 500, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(slideUp, { toValue: 0, duration: 500, useNativeDriver: USE_NATIVE_DRIVER }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [fadeIn, slideUp, reducedMotion]);

  useEffect(() => {
    if (!profile || profile.isSynthetic || !preferencesQuery.data) {
      return;
    }

    setIsHiddenFromProfile(Boolean(preferencesQuery.data.hiddenProfileIds?.some((id) => isSameLiveUserId(id, profile.id))));
    setIsBlocked(Boolean(preferencesQuery.data.blockedProfileIds?.some((id) => isSameLiveUserId(id, profile.id))));
  }, [preferencesQuery.data, profile]);

  useEffect(() => {
    if (!profile?.isSynthetic || !syntheticProfileEngagementQuery.data) return;
    setIsFollowing(syntheticProfileEngagementQuery.data.followed);
    setIsHiddenFromProfile(syntheticProfileEngagementQuery.data.hidden);
    setIsBlocked(syntheticProfileEngagementQuery.data.blocked);
  }, [profile?.isSynthetic, syntheticProfileEngagementQuery.data]);

  useEffect(() => {
    if (!isLiveMode || !profile || profile.isSynthetic || isSameLiveUserId(profile.id, currentUser.id) || isSameLiveUserId(profile.id, liveCurrentUserId)) {
      return;
    }

    if (followerProfilesQuery.data) {
      setIsFollowing(followerProfilesQuery.data.some((item) => isSameLiveUserId(item.id, liveCurrentUserId)));
    }
  }, [currentUser.id, followerProfilesQuery.data, isLiveMode, liveCurrentUserId, profile]);

  useEffect(() => {
    if (isLiveMode || !profile || isSameLiveUserId(profile.id, currentUser.id) || isSameLiveUserId(profile.id, liveCurrentUserId) || !localFollowsQuery.data) {
      return;
    }

    setIsFollowing(localFollowsQuery.data.some((id) => isSameLiveUserId(id, profile.id)));
  }, [currentUser.id, isLiveMode, liveCurrentUserId, localFollowsQuery.data, profile]);

  const handleFollow = useCallback(async () => {
    if (!profile) return;
    if (followPending.current || !safetyAccount.isCurrent()) return;
    if (isBlocked) {
      setActionNotice("Unblock this user before following");
      return;
    }
    if (!liveCurrentUserId || isCurrentUserLoading || isCurrentUserError) return;
    followPending.current = true;
    setIsFollowSaving(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (!reducedMotion) Animated.sequence([
      Animated.timing(followScale, { toValue: 0.93, duration: 80, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(followScale, { toValue: 1, duration: 80, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
    const nextFollowing = !isFollowing;
    setIsFollowing(nextFollowing);
    setActionNotice(nextFollowing ? "Follow saved" : "Follow removed");

    if (dataSourceMode === "live") {
      try {
        await followLiveProfile(profile.id, liveCurrentUserId, nextFollowing, safetyAccount.isCurrent);
        if (!safetyAccount.isCurrent()) return;
        if (profile.isSynthetic) {
          void queryClient.invalidateQueries({ queryKey: syntheticProfileEngagementQueryKey });
          setActionNotice(nextFollowing ? "AI test profile followed" : "AI test follow removed");
          return;
        }
        void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.social(liveCurrentUserId, "following") });
        void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.social(toLiveUserId(profile.id), "followers") });
      } catch {
        if (!safetyAccount.isCurrent()) return;
        setIsFollowing(!nextFollowing);
        setActionNotice("Could not save follow. Try again.");
      } finally {
        followPending.current = false;
        if (safetyAccount.isCurrent()) setIsFollowSaving(false);
      }
      return;
    }

    try {
      const nextFollowIds = await saveLocalFollowState(liveCurrentUserId, profile.id, nextFollowing);
      if (!safetyAccount.isCurrent()) return;
      queryClient.setQueryData(queryKeys.profiles.localFollows(liveCurrentUserId), nextFollowIds);
    } catch {
      if (!safetyAccount.isCurrent()) return;
      setIsFollowing(!nextFollowing);
      setActionNotice("Could not save follow");
    } finally {
      followPending.current = false;
      if (safetyAccount.isCurrent()) setIsFollowSaving(false);
    }
  }, [dataSourceMode, followScale, isBlocked, isFollowing, isCurrentUserError, isCurrentUserLoading, liveCurrentUserId, profile, queryClient, safetyAccount, syntheticProfileEngagementQueryKey, reducedMotion]);

  const handleRequestPhotoAccess = useCallback(async () => {
    if (!profile || isPhotoAccessSaving || !profile.canRequestPhotoAccess) return;
    if (!isLiveMode) {
      setActionNotice("Private photo access is available for live member profiles.");
      return;
    }

    setIsPhotoAccessSaving(true);
    try {
      if (profile.isSynthetic) {
        await setSyntheticProfileInteraction(profile.id, "photo_request", true, liveCurrentUserId);
        void queryClient.invalidateQueries({ queryKey: syntheticProfileEngagementQueryKey });
        setActionNotice("AI test photo request saved. No real person receives it.");
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        return;
      }
      await requestProfilePhotoAccess(toLiveUserId(profile.id));
      setActionNotice("Photo access request sent.");
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      setActionNotice(error instanceof Error ? error.message : "Could not request photo access.");
    } finally {
      setIsPhotoAccessSaving(false);
    }
  }, [isLiveMode, isPhotoAccessSaving, liveCurrentUserId, profile, queryClient, syntheticProfileEngagementQueryKey]);

  const handleMessageProfile = useCallback(() => {
    if (!profile) return;
    if (profile.isSynthetic) {
      if (isBlocked) {
        setActionNotice("Unblock this profile before opening the AI test chat");
        return;
      }
      openChat({ userId: profile.id, userName: `${profile.name} · AI test` });
      return;
    }
    if (isBlocked) {
      setActionNotice("Unblock this user before messaging");
      return;
    }
    if (isMessageActionPending) {
      return;
    }
    if (isLiveMode) {
      const attempt = beginMessageAction();
      if (!attempt) return;
      void startLiveConversationOrCreateMessageRequest(profile.id, liveCurrentUserId, attempt.isCurrent)
        .then((result) => {
          if (!attempt.isCurrent()) return;
          if (result.mode === "conversation") {
            openChat({ userId: profile.id, userName: profile.name });
            return;
          }
          setActionNotice(result.request.status === "pending"
            ? "Message request sent. They can accept it from Requests."
            : result.request.status === "accepted"
              ? "Message request accepted. You can start chatting now."
              : "This message request was declined.");
        })
        .catch((error) => {
          if (attempt.isCurrent()) setActionNotice(error instanceof Error ? error.message : "Could not start messaging");
        })
        .finally(attempt.finish);
      return;
    }

    openChat({ userId: profile.id, userName: profile.name });
  }, [beginMessageAction, isBlocked, isLiveMode, isMessageActionPending, liveCurrentUserId, profile]);

  const handlePlanFirstMeet = useCallback(() => {
    if (!profile) return;
    if (profile.isSynthetic) {
      setActionNotice("Meet-up planning is only available with real members.");
      return;
    }
    if (isBlocked) {
      setActionNotice("Unblock this user before planning a meet-up");
      return;
    }
    if (isMessageActionPending) {
      return;
    }

    const draftMessage = t("Would you like to plan a first coffee in a public place this week? We can pick a time, location, and both confirm before meeting.");
    if (isLiveMode) {
      const attempt = beginMessageAction();
      if (!attempt) return;
      void startLiveConversationOrCreateMessageRequest(profile.id, liveCurrentUserId, attempt.isCurrent)
        .then((result) => {
          if (!attempt.isCurrent()) return;
          if (result.mode === "conversation") {
            openChat({ userId: profile.id, userName: profile.name, draftMessage });
            return;
          }
          setActionNotice(result.request.status === "pending"
            ? "Message request sent. You can plan the meet-up after they accept."
            : result.request.status === "accepted"
              ? "Message request accepted. You can plan the meet-up now."
              : "This message request was declined.");
        })
        .catch((error) => {
          if (attempt.isCurrent()) setActionNotice(error instanceof Error ? error.message : "Could not start planning");
        })
        .finally(attempt.finish);
      return;
    }

    openChat({ userId: profile.id, userName: profile.name, draftMessage });
  }, [beginMessageAction, isBlocked, isLiveMode, isMessageActionPending, liveCurrentUserId, profile, t]);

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
    if (dataSourceMode !== "live") {
      setActionNotice(null);
      const result = await localBookmark.toggle({ entityTitle: profile.name, entityMeta: [profile.location, "Person"].filter(Boolean).join(" · "), route: "/user-profile" });
      if (result !== undefined) setActionNotice(result ? "Profile saved" : "Profile removed from saved");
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
        if (profile.isSynthetic) {
          queryClient.setQueryData<SyntheticProfileEngagement | null>(syntheticProfileEngagementQueryKey, (previous) => previous ? {
            ...previous,
            saved: syncedSaved,
          } : previous);
          void queryClient.invalidateQueries({ queryKey: syntheticProfileEngagementQueryKey });
        }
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


  }, [currentUser.id, dataSourceMode, isProfileSaved, liveCurrentUserId, localBookmark, pendingProfileActions, profile, queryClient, savedItemsQueryKey, syntheticProfileEngagementQueryKey]);

  const syncProfileListPreference = useCallback(async (key: "hiddenProfileIds" | "blockedProfileIds", nextEnabled: boolean, actionKey = key === "hiddenProfileIds" ? "hide" : "block") => {
    if (!safetyAccount.isCurrent() || safetyPending.current || !profile || !liveCurrentUserId) return;
    safetyPending.current = true;
    const isHideAction = key === "hiddenProfileIds";
    setPendingProfileActions((previous) => new Set(previous).add(actionKey));
    setShowProfileOptions(false);
    setActionNotice("Saving...");
    try {
      if (profile.isSynthetic && isLiveMode) {
        await setSyntheticProfileInteraction(profile.id, isHideAction ? "hide" : "block", nextEnabled, liveCurrentUserId);
        if (!safetyAccount.isCurrent()) return;
        queryClient.setQueryData<LiveUserPreference>(preferencesQueryKey, (previous) => previous ? {
          ...previous, [key]: nextEnabled
            ? [...new Set([...(previous[key] ?? []), profile.id])]
            : (previous[key] ?? []).filter((id) => !isSameLiveUserId(id, profile.id)),
        } : previous);
        void queryClient.invalidateQueries({ queryKey: preferencesQueryKey }).catch(() => {});
        queryClient.setQueryData<SyntheticProfileEngagement | null>(syntheticProfileEngagementQueryKey, (previous) => previous ? {
          ...previous, [isHideAction ? "hidden" : "blocked"]: nextEnabled,
        } : previous);
        void queryClient.invalidateQueries({ queryKey: syntheticProfileEngagementQueryKey }).catch(() => {});
        void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live }).catch(() => {});
      } else {
        const previousPreferences = queryClient.getQueryData<LiveUserPreference>(preferencesQueryKey)
          ?? await (isLiveMode ? fetchLiveUserPreferences(liveCurrentUserId) : fetchLocalUserPreferences(liveCurrentUserId));
        if (!safetyAccount.isCurrent()) return;
        const current = previousPreferences[key] ?? [];
        const target = toLiveUserId(profile.id);
        const next = nextEnabled
          ? [...current.filter((id) => !isSameLiveUserId(id, target)), target]
          : current.filter((id) => !isSameLiveUserId(id, target));
        const preferences = await (isLiveMode
          ? updateLiveUserPreferences({ [key]: next }, liveCurrentUserId)
          : updateLocalUserPreferences({ [key]: next }, liveCurrentUserId));
        if (!safetyAccount.isCurrent()) return;
        queryClient.setQueryData(preferencesQueryKey, preferences);
      }
      if (isHideAction) setIsHiddenFromProfile(nextEnabled);
      else setIsBlocked(nextEnabled);
      setActionNotice(isHideAction
        ? nextEnabled ? "Profile hidden" : "Profile visible again"
        : nextEnabled ? "User blocked" : "User unblocked");
    } catch {
      if (safetyAccount.isCurrent()) setActionNotice(profile.isSynthetic && isLiveMode
        ? "Could not save AI test profile action" : "Could not save profile action");
    } finally {
      safetyPending.current = false;
      if (safetyAccount.isCurrent()) setPendingProfileActions((previous) => {
        const next = new Set(previous);
        next.delete(actionKey);
        return next;
      });
    }
  }, [isLiveMode, liveCurrentUserId, preferencesQueryKey, profile, queryClient, safetyAccount, syntheticProfileEngagementQueryKey]);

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
      setActionNotice("Daily Super Like limit reached");
      return;
    }
    void Haptics.impactAsync(
      action === "like" ? Haptics.ImpactFeedbackStyle.Medium :
      action === "superlike" ? Haptics.ImpactFeedbackStyle.Heavy :
      Haptics.ImpactFeedbackStyle.Light
    );
    setIsDatingActionSaving(true);

    if (profile && action === "pass") {
      void syncProfileListPreference("hiddenProfileIds", true);
    }

    if (profile && dataSourceMode === "live") {
      try {
        const savedAction = await saveLiveDatingAction(liveCurrentUserId, profile.id, action);
        queryClient.setQueryData<LocalDatingAction[]>(datingActionsQueryKey, (previous = []) => [
          savedAction,
          ...previous.filter((item) => !isSameLiveUserId(item.profileId, profile.id)),
        ]);
        void queryClient.invalidateQueries({ queryKey: queryKeys.messages.matches(liveCurrentUserId) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations(liveCurrentUserId) });
        if (savedAction.matched) {
          setActionNotice("It's a match");
        } else if (profile.isSynthetic) {
          setActionNotice(action === "pass"
            ? "AI test profile passed"
            : "Test swipe saved. AI test profiles do not create real matches.");
        }
      } catch {
        // A failed response does not prove that the server rejected the write.
        void Promise.all([
          queryClient.invalidateQueries({ queryKey: datingActionsQueryKey }),
          queryClient.invalidateQueries({ queryKey: queryKeys.messages.matches(liveCurrentUserId) }),
          queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations(liveCurrentUserId) }),
        ]).catch(() => {});
        setActionNotice("Could not save match action");
        setIsDatingActionSaving(false);
        return;
      }
    }

    if (profile && !isLiveMode) {
      try {
        const nextActions = await saveLocalDatingAction(liveCurrentUserId, profile.id, action);
        queryClient.setQueryData<LocalDatingAction[]>(datingActionsQueryKey, nextActions);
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
  }, [activeDailyLimitMax.likes, activeDailyLimitMax.superlikes, canUseSwipeActions, dailyDatingCounts.likes, dailyDatingCounts.superlikes, dataSourceMode, datingActionsQueryKey, isBlocked, isDatingActionSaving, isLiveMode, liveCurrentUserId, profile, profileBackFallback, queryClient, syncProfileListPreference]);

  const handleHideProfile = useCallback(() => {
    void syncProfileListPreference("hiddenProfileIds", !isHiddenFromProfile, "hide");
  }, [isHiddenFromProfile, syncProfileListPreference]);

  const handleBlockProfile = useCallback(() => {
    void syncProfileListPreference("blockedProfileIds", !isBlocked, "block");
  }, [isBlocked, syncProfileListPreference]);

  const isSafetyActionPending = pendingProfileActions.has("hide") || pendingProfileActions.has("block");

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
  const localProfilePosts = (localDraftPostsQuery.data ?? []).filter((post) => isSameLiveUserId(post.userId, profile.id));
  const profileFeedPosts = isLiveMode ? visibleLiveProfilePosts : localProfilePosts;
  const profilePostMedia = isLiveMode
    ? visibleLiveProfilePosts.map((post) => post.mediaUrl).filter(hasText)
    : localProfilePosts.map((post) => post.media).filter(hasText);
  const userPhotos = [...profile.photos, ...profilePostMedia];
  const profilePostCount = profileFeedPosts.length;
  const localSocialProfiles = appProfiles.filter((item) => !isSameLiveUserId(item.id, profile.id) && isPublicProfile(item));
  const followerCount = profile.isSynthetic
    ? (syntheticProfileEngagementQuery.data?.followerCount ?? 0)
    : isLiveMode ? liveFollowerProfiles.length : localSocialProfiles.length;
  const followingCount = profile.isSynthetic
    ? 0
    : isLiveMode ? liveFollowingProfiles.length : Math.min(3, localSocialProfiles.length);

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
          <BackIcon chevron size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text translate={false} style={[styles.stickyHeaderName, { color: colors.foreground }]} numberOfLines={1}>{profile.name}</Text>
        <TouchableOpacity testID={showStickyHeader ? "user-profile-options-button" : undefined} accessibilityRole="button" accessibilityLabel="Profile options" accessibilityState={{ expanded: showProfileOptions }} aria-expanded={showProfileOptions} style={styles.headerMoreBtn} activeOpacity={0.7} onPress={() => setShowProfileOptions((value) => !value)}>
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
              <TouchableOpacity testID="user-profile-save" accessibilityRole="button" accessibilityLabel={isProfileSaved ? "Remove profile from saved" : "Save profile"} accessibilityState={{ disabled: saveDisabled, busy: dataSourceMode === "live" ? pendingProfileActions.has("save") : localBookmark.isPending || localBookmark.query.isFetching }} aria-disabled={saveDisabled} disabled={saveDisabled} style={[styles.profileOptionItem, saveDisabled && styles.disabledProfileAction]} activeOpacity={saveDisabled ? 1 : 0.75} onPress={handleSaveProfile}>
                <Bookmark size={15} color={pendingProfileActions.has("save") ? colors.mutedForeground : colors.foreground} fill={isProfileSaved ? colors.foreground : "transparent"} />
                <Text style={[styles.profileOptionText, { color: pendingProfileActions.has("save") ? colors.mutedForeground : colors.foreground }]}>{pendingProfileActions.has("save") ? "Saving..." : isProfileSaved ? "Remove saved" : "Save profile"}</Text>
              </TouchableOpacity>
              {dataSourceMode !== "live" && <LocalSavedFeedback readError={localBookmark.query.isError} writeError={localBookmark.error} fetching={localBookmark.query.isFetching} onRetry={() => { void localBookmark.query.refetch(); }} />}
              <TouchableOpacity testID="user-profile-hide" accessibilityRole="button" accessibilityLabel={isHiddenFromProfile ? "Show profile again" : "Hide this profile"} accessibilityState={{ disabled: isSafetyActionPending, busy: isSafetyActionPending }} aria-disabled={isSafetyActionPending} disabled={isSafetyActionPending} style={[styles.profileOptionItem, isSafetyActionPending && styles.disabledProfileAction]} activeOpacity={isSafetyActionPending ? 1 : 0.75} onPress={handleHideProfile}>
                <Text style={[styles.profileOptionText, { color: pendingProfileActions.has("hide") ? colors.mutedForeground : colors.foreground }]}>{pendingProfileActions.has("hide") ? "Saving..." : isHiddenFromProfile ? "Show profile again" : "Hide this profile"}</Text>
              </TouchableOpacity>
              <TouchableOpacity testID="user-profile-block" accessibilityRole="button" accessibilityLabel={isBlocked ? "Unblock user" : "Block user"} accessibilityState={{ disabled: isSafetyActionPending, busy: isSafetyActionPending }} aria-disabled={isSafetyActionPending} disabled={isSafetyActionPending} style={[styles.profileOptionItem, isSafetyActionPending && styles.disabledProfileAction]} activeOpacity={isSafetyActionPending ? 1 : 0.75} onPress={handleBlockProfile}>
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
            accessibilityLabel={`${profile.name} profile photo ${activePhotoIdx + 1}`}
            style={styles.heroImage}
            contentFit="cover"
            transition={Platform.OS === "web" ? 0 : 300}
            blurRadius={profile.photoAccessLevel === "blur" ? 28 : 0}
          />
          {profile.photoAccessLevel === "blur" ? (
            <View style={styles.privatePhotoOverlay}>
              <View style={styles.privatePhotoIcon}>
                <Lock size={22} color="#FFFFFF" />
              </View>
              <Text style={styles.privatePhotoTitle}>Private photos</Text>
              <Text style={styles.privatePhotoBody}>
                {profile.isSynthetic
                  ? syntheticProfileEngagementQuery.data?.photoAccessRequested
                    ? "Your one-way AI test photo request is saved."
                    : "Save a one-way test request for these photos."
                  : profile.canRequestPhotoAccess ? "Ask this member for access." : "Match to view these photos."}
              </Text>
              {profile.canRequestPhotoAccess ? (
                <TouchableOpacity
                  testID="user-profile-request-photo-access"
                  accessibilityRole="button"
                  accessibilityLabel="Request access to private profile photos"
                  accessibilityState={{ disabled: isPhotoAccessSaving || Boolean(profile.isSynthetic && syntheticProfileEngagementQuery.data?.photoAccessRequested), busy: isPhotoAccessSaving }}
                  disabled={isPhotoAccessSaving || Boolean(profile.isSynthetic && syntheticProfileEngagementQuery.data?.photoAccessRequested)}
                  style={styles.privatePhotoButton}
                  onPress={handleRequestPhotoAccess}
                  activeOpacity={0.75}
                >
                  <Lock size={15} color={colors.foreground} />
                  <Text style={styles.privatePhotoButtonText}>{isPhotoAccessSaving ? "Saving..." : profile.isSynthetic && syntheticProfileEngagementQuery.data?.photoAccessRequested ? "Request saved" : "Request access"}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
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
              : ["transparent", "rgba(245,247,242,0.5)", "rgba(245,247,242,0.98)"] as const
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
            <BackIcon chevron size={22} color="#FFFFFF" />
          </TouchableOpacity>
          <TouchableOpacity
            testID={!showStickyHeader ? "user-profile-hero-options-button" : undefined}
            accessibilityRole="button"
            accessibilityLabel="Profile options"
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
              <Text translate={false} style={[styles.heroName, { color: colors.foreground }]} numberOfLines={1}>{profile.name}{profile.age > 0 ? `, ${profile.age}` : ""}</Text>
              {profile.verified && <BadgeCheck size={20} color={colors.info} />}
              {profile.premium && <Crown size={18} color={colors.gold} />}
            </View>
            <View style={styles.heroDetailRow}>
              <MapPin size={14} color={colors.accent} />
              <Text translate={false} style={[styles.heroDetailText, { color: colors.textSecondary }]}>{profile.location}</Text>
              {hasText(profile.hometown) ? (
                <>
                  <View style={[styles.detailDot, { backgroundColor: colors.mutedForeground }]} />
                  <Text style={[styles.heroDetailText, { color: colors.textSecondary }]}>From <Text translate={false}>{profile.hometown}</Text></Text>
                </>
              ) : null}
            </View>
            {(hasText(profile.occupation) || hasText(profile.education)) ? (
              <View style={styles.heroDetailRow}>
                {hasText(profile.occupation) ? (
                  <>
                    <Briefcase size={14} color={colors.accent} />
                    <Text style={[styles.heroDetailText, { color: colors.textSecondary }]}>{formatProfileChoiceList(profile.occupation, t)}</Text>
                  </>
                ) : null}
                {hasText(profile.occupation) && hasText(profile.education) ? <View style={[styles.detailDot, { backgroundColor: colors.mutedForeground }]} /> : null}
                {hasText(profile.education) ? (
                  <>
                    <GraduationCap size={14} color={colors.accent} />
                    <Text style={[styles.heroDetailText, { color: colors.textSecondary }]}>{profile.education}</Text>
                  </>
                ) : null}
              </View>
            ) : null}
          </View>
        </View>

        {profile.isSynthetic ? (
          <View testID="user-profile-synthetic-disclosure" style={[styles.syntheticProfileBanner, { backgroundColor: colors.card, borderColor: colors.warning }]}>
            <Sparkles size={18} color={colors.warning} />
            <View style={styles.syntheticProfileCopy}>
              <Text style={[styles.syntheticProfileTitle, { color: colors.foreground }]}>AI-generated test profile</Text>
              <Text style={[styles.syntheticProfileText, { color: colors.textSecondary }]}>
                {profile.syntheticDisclosure ?? "This beta profile is not a real person."} Follows, saves, safety actions, swipes and one-way test messages are stored as your real activity. It cannot create a real match, meeting, or reply.
              </Text>
            </View>
          </View>
        ) : null}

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
              {profile.compatibility > 0 ? (
                <View style={styles.statItem}>
                  <View style={styles.compatBadge}>
                    <Sparkles size={14} color={colors.accent} />
                    <Text style={[styles.statNumber, { color: colors.accent }]}>{profile.compatibility}%</Text>
                  </View>
                  <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>match</Text>
                </View>
              ) : null}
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
                    style={[styles.messageBtn, { backgroundColor: colors.card, borderColor: colors.cardBorder }, (isBlocked || isMessageActionPending) && styles.disabledProfileAction]}
                    accessibilityState={{ disabled: isBlocked || isMessageActionPending, busy: isMessageActionPending }}
                    aria-disabled={isBlocked || isMessageActionPending}
                    disabled={isBlocked || isMessageActionPending}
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
              <View accessibilityRole="tablist" accessibilityLabel={`${profile.name} profile sections`} style={[styles.tabBar, { borderBottomColor: colors.border }]}>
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

              {activeTab === "about" && renderAboutTab(profile, colors, t, {
                memberId: liveCurrentUserId,
                eligible: isLiveMode && profile === liveProfile && !profile.isSynthetic && !isCurrentUserLoading && !isCurrentUserError,
                isAccessible: () => safetyAccount.isCurrent() && !isBlocked && !isHiddenFromProfile
                  && liveProfileQuery.isSuccess && !liveProfileQuery.isFetching && preferencesQuery.isSuccess && !preferencesQuery.isFetching,
              })}
              {activeTab === "culture" && renderCultureTab(profile, colors, t)}
              {activeTab === "dating" && renderDatingTab(profile, colors, { canPlanMeet: !isOwnProfile && !profile.isSynthetic, isBlocked, isPending: isMessageActionPending, onPlanFirstMeet: handlePlanFirstMeet })}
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
                disabled={isBlocked || isDatingActionSaving || isMessageActionPending}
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
                disabled={isBlocked || isDatingActionSaving || isMessageActionPending}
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

function InfoRow({ label, value, icon: Icon, colors, translateValue = true }: { label: string; value: string; icon: LucideIcon; colors: ThemeColors; translateValue?: boolean }) {
  return (
    <View style={sectionStyles.infoRow}>
      <Icon size={15} color={colors.mutedForeground} />
      <View style={sectionStyles.infoContent}>
        <Text style={[sectionStyles.infoLabel, { color: colors.mutedForeground }]}>{label}</Text>
        <Text translate={translateValue} style={[sectionStyles.infoValue, { color: colors.foreground }]} numberOfLines={2}>{value}</Text>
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

function formatChoice(value?: string) {
  return hasText(value) ? value.charAt(0).toUpperCase() + value.slice(1) : "";
}

function renderAboutTab(profile: UserProfile, colors: ThemeColors, t: (source: string) => string,
  translation: { memberId: string; eligible: boolean; isAccessible: () => boolean }) {
  return (
    <View style={sectionStyles.tabContent}>
      {hasText(profile.aboutMe) ? (
        <SectionCard title="About Me" icon={BookHeart} colors={colors}>
          <MemberTranslationField {...translation} kind="profile" id={profile.id} field="about" original={profile.aboutMe ?? ""}>
            {(text) => <Text translate={false} style={[sectionStyles.aboutText, { color: colors.textSecondary }]} numberOfLines={6}>{text}</Text>}
          </MemberTranslationField>
        </SectionCard>
      ) : null}

      <SectionCard title="Basic Info" icon={Users} colors={colors}>
        {hasText(profile.location) ? <InfoRow translateValue={false} label="Location" value={profile.location} icon={MapPin} colors={colors} /> : null}
        {hasText(profile.hometown) ? <InfoRow translateValue={false} label="Hometown" value={profile.hometown} icon={Mountain} colors={colors} /> : null}
        {hasText(profile.region) ? <InfoRow label="Region" value={profile.region} icon={Flag} colors={colors} /> : null}
        {hasText(profile.occupation) ? <InfoRow label="Occupation" value={formatProfileChoiceList(profile.occupation, t)} icon={Briefcase} colors={colors} /> : null}
        {hasText(profile.education) ? <InfoRow label="Education" value={profile.education} icon={GraduationCap} colors={colors} /> : null}
        {hasText(profile.zodiacSign) ? <InfoRow label="Zodiac" value={profile.zodiacSign} icon={Star} colors={colors} /> : null}
        {hasText(profile.personalityType) ? <InfoRow label="Personality" value={profile.personalityType} icon={Brain} colors={colors} /> : null}
      </SectionCard>

      {profile.interests.length > 0 ? (
        <SectionCard title="Interests" icon={Sparkles} colors={colors}>
          <ChipRow items={profile.interests} colors={colors} />
        </SectionCard>
      ) : null}

      {hasText(profile.bio) ? (
        <SectionCard title="Bio" icon={MessageCircle} colors={colors}>
          <MemberTranslationField {...translation} kind="profile" id={profile.id} field="bio" original={profile.bio}>
            {(text) => <Text translate={false} style={[sectionStyles.aboutText, { color: colors.textSecondary }]} numberOfLines={6}>{text}</Text>}
          </MemberTranslationField>
        </SectionCard>
      ) : null}
    </View>
  );
}

function renderCultureTab(profile: UserProfile, colors: ThemeColors, t: (source: string) => string) {
  const culture = profile.kurdishCulture;
  return (
    <View style={sectionStyles.tabContent}>
      <SectionCard title="Language & Identity" icon={Languages} colors={colors}>
        {hasText(culture.dialect) ? <InfoRow label="Kurdish Dialects" value={formatProfileChoiceList(culture.dialect, t)} icon={Globe} colors={colors} /> : null}
        {hasText(culture.motherTongueLevel) && TONGUE_LABELS[culture.motherTongueLevel] ? <InfoRow label="Kurdish Level" value={TONGUE_LABELS[culture.motherTongueLevel]} icon={Languages} colors={colors} /> : null}
        {hasText(culture.tribe) ? <InfoRow translateValue={false} label="Tribe" value={culture.tribe} icon={Users} colors={colors} /> : null}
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

      {culture.traditionalDance.length > 0 ? (
        <SectionCard title="Traditional Dance" icon={Music} colors={colors}>
          <ChipRow items={culture.traditionalDance} colors={colors} accentColor={colors.accent} />
        </SectionCard>
      ) : null}

      {culture.favoriteKurdishMusic.length > 0 ? (
        <SectionCard title="Kurdish Music" icon={Music} colors={colors}>
          <ChipRow items={culture.favoriteKurdishMusic} colors={colors} accentColor={colors.accent} />
        </SectionCard>
      ) : null}

      {culture.kurdishHeroes && culture.kurdishHeroes.length > 0 && (
        <SectionCard title="Kurdish Heroes" icon={Shield} colors={colors}>
          <ChipRow items={culture.kurdishHeroes} colors={colors} accentColor={colors.gold} />
        </SectionCard>
      )}

      {hasText(culture.connectionToHomeland) ? (
        <SectionCard title="Connection to Homeland" icon={Mountain} colors={colors}>
          <Text translate={false} style={[sectionStyles.aboutText, { color: colors.textSecondary }]}>{culture.connectionToHomeland}</Text>
        </SectionCard>
      ) : null}
    </View>
  );
}

function renderDatingTab(profile: UserProfile, colors: ThemeColors, meetPlan?: { canPlanMeet: boolean; isBlocked: boolean; isPending: boolean; onPlanFirstMeet: () => void }) {
  const dating = profile.dating;
  return (
    <View style={sectionStyles.tabContent}>
      <SectionCard title="Looking For" icon={Heart} colors={colors}>
        {hasText(dating.lookingFor) && LOOKING_FOR_LABELS[dating.lookingFor] ? (
          <View style={[sectionStyles.lookingForBadge, { backgroundColor: colors.primary + "14" }]}>
            <Heart size={18} color={colors.primary} fill={colors.primary} />
            <Text style={[sectionStyles.lookingForText, { color: colors.primary }]}>
              {LOOKING_FOR_LABELS[dating.lookingFor]}
            </Text>
          </View>
        ) : null}
        {hasText(dating.relationshipStatus) ? <InfoRow label="Status" value={formatChoice(dating.relationshipStatus)} icon={CircleDot} colors={colors} /> : null}
      </SectionCard>

      <SectionCard title="About Me" icon={Users} colors={colors}>
        {hasText(dating.height) ? <InfoRow label="Height" value={dating.height} icon={Ruler} colors={colors} /> : null}
        {hasText(dating.bodyType) ? <InfoRow label="Body Type" value={dating.bodyType} icon={Users} colors={colors} /> : null}
        {hasText(dating.smoking) ? <InfoRow label="Smoking" value={formatChoice(dating.smoking)} icon={Cigarette} colors={colors} /> : null}
        {hasText(dating.drinking) ? <InfoRow label="Drinking" value={formatChoice(dating.drinking)} icon={Wine} colors={colors} /> : null}
      </SectionCard>

      <SectionCard title="Faith & Family" icon={Church} colors={colors}>
        {hasText(dating.religion) ? <InfoRow label="Religion" value={dating.religion} icon={Church} colors={colors} /> : null}
        {hasText(dating.religiousLevel) && RELIGIOUS_LABELS[dating.religiousLevel] ? <InfoRow label="Religious Level" value={RELIGIOUS_LABELS[dating.religiousLevel]} icon={BookHeart} colors={colors} /> : null}
        {hasText(dating.wantsChildren) && CHILDREN_LABELS[dating.wantsChildren] ? <InfoRow label="Children" value={CHILDREN_LABELS[dating.wantsChildren]} icon={Baby} colors={colors} /> : null}
        {dating.familyOriented ? <InfoRow label="Family Oriented" value="Yes" icon={Users} colors={colors} /> : null}
      </SectionCard>

      {hasText(dating.loveLanguage) ? (
        <SectionCard title="Love Language" icon={HeartHandshake} colors={colors}>
          <ChipRow items={dating.loveLanguage.split(",").map((item) => item.trim()).filter(Boolean)} colors={colors} accentColor={colors.accent} />
        </SectionCard>
      ) : null}

      {hasText(dating.idealDate) ? (
        <SectionCard title="Ideal Date" icon={Calendar} colors={colors}>
          <Text translate={false} style={[sectionStyles.aboutText, { color: colors.textSecondary }]}>{dating.idealDate}</Text>
        </SectionCard>
      ) : null}

      {meetPlan?.canPlanMeet ? (
        <SectionCard title="First Meet Plan" icon={Shield} colors={colors}>
          <View testID="user-profile-meet-plan" style={sectionStyles.meetPlanBody}>
            <Text style={[sectionStyles.aboutText, { color: colors.textSecondary }]}>
              Suggest a public first plan with clear time, place, and confirmation before meeting.
            </Text>
            <View style={sectionStyles.meetPlanChecklist}>
              <View style={[sectionStyles.meetPlanChip, { backgroundColor: colors.success + "14", borderColor: colors.success + "26" }]}>
                <MapPin size={13} color={colors.success} />
                <Text style={[sectionStyles.meetPlanChipText, { color: colors.success }]}>Public place</Text>
              </View>
              <View style={[sectionStyles.meetPlanChip, { backgroundColor: colors.info + "14", borderColor: colors.info + "26" }]}>
                <Calendar size={13} color={colors.info} />
                <Text style={[sectionStyles.meetPlanChipText, { color: colors.info }]}>Confirm time</Text>
              </View>
              <View style={[sectionStyles.meetPlanChip, { backgroundColor: colors.accent + "14", borderColor: colors.accent + "26" }]}>
                <Shield size={13} color={colors.accent} />
                <Text style={[sectionStyles.meetPlanChipText, { color: colors.accent }]}>Share details</Text>
              </View>
            </View>
            <TouchableOpacity
              testID="user-profile-plan-meet"
              accessibilityRole="button"
              accessibilityLabel="Plan first meet-up"
              accessibilityState={{ disabled: meetPlan.isBlocked || meetPlan.isPending, busy: meetPlan.isPending }}
              aria-disabled={meetPlan.isBlocked || meetPlan.isPending}
              disabled={meetPlan.isBlocked || meetPlan.isPending}
              style={[sectionStyles.meetPlanButton, { backgroundColor: colors.primary }, (meetPlan.isBlocked || meetPlan.isPending) && { opacity: 0.55 }]}
              activeOpacity={meetPlan.isBlocked ? 1 : 0.78}
              onPress={meetPlan.onPlanFirstMeet}
            >
              <Send size={15} color={colors.primaryButtonText} />
              <Text style={[sectionStyles.meetPlanButtonText, { color: colors.primaryButtonText }]}>Plan in chat</Text>
            </TouchableOpacity>
          </View>
        </SectionCard>
      ) : null}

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
              <Image source={{ uri: photo }} accessibilityLabel={`${profile.name} profile photo ${index + 1}`} style={[sectionStyles.gridPhoto, { width: photoSize, height: photoSize, backgroundColor: colors.secondary }]} contentFit="cover" transition={Platform.OS === "web" ? 0 : 200} />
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
  backBtn: { paddingHorizontal: 24, paddingVertical: 14, borderRadius: 8 },
  backBtnText: { fontSize: 14, fontWeight: "700" as const },
  stickyHeader: {
    position: "absolute", top: 0, left: 0, right: 0, zIndex: 20,
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 12, paddingBottom: 10,
  },
  headerBackBtn: { padding: 11 },
  stickyHeaderName: { fontSize: 16, fontWeight: "700" as const, flex: 1, textAlign: "center" as const },
  headerMoreBtn: { padding: 11 },
  profileOptionsMenu: {
    position: "absolute",
    top: 58,
    right: 12,
    zIndex: 30,
    width: 190,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  profileOptionItem: { paddingHorizontal: 14, paddingVertical: 15, flexDirection: "row", alignItems: "center", gap: 8 },
  profileOptionText: { fontSize: 13, fontWeight: "800" as const },
  profileStateBanner: {
    position: "absolute",
    top: 112,
    right: 16,
    zIndex: 29,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  profileStateText: { fontSize: 12, fontWeight: "900" as const },
  heroImage: { width: "100%", height: "100%", position: "absolute" },
  privatePhotoOverlay: { position: "absolute", top: "27%", left: 28, right: 28, zIndex: 8, alignItems: "center" },
  privatePhotoIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: "rgba(16,23,19,0.78)", alignItems: "center", justifyContent: "center", marginBottom: 10 },
  privatePhotoTitle: { color: "#FFFFFF", fontSize: 19, lineHeight: 24, fontWeight: "900", textShadowColor: "rgba(0,0,0,0.45)", textShadowRadius: 6 },
  privatePhotoBody: { color: "rgba(255,255,255,0.9)", fontSize: 14, lineHeight: 20, fontWeight: "600", marginTop: 3, textAlign: "center" },
  privatePhotoButton: { height: 42, borderRadius: 8, marginTop: 14, paddingHorizontal: 17, backgroundColor: "#FFFFFF", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  privatePhotoButtonText: { color: "#202720", fontSize: 14, fontWeight: "900" },
  heroGradient: { position: "absolute", bottom: 0, left: 0, right: 0, height: "60%" },
  heroDotsRow: { position: "absolute", top: 0, left: 12, right: 12, flexDirection: "row", gap: 4, zIndex: 6 },
  heroDotButton: { flex: 1, minHeight: 44, justifyContent: "center" },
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
  entryBadgeText: { fontSize: 11, fontWeight: "800" as const, letterSpacing: 0 },
  heroNameRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 },
  heroName: { fontSize: 26, fontWeight: "800" as const, letterSpacing: 0 },
  heroDetailRow: { flexDirection: "row", alignItems: "center", gap: 5, marginBottom: 4, flexWrap: "wrap" },
  heroDetailText: { fontSize: 13 },
  detailDot: { width: 3, height: 3, borderRadius: 1.5 },
  statsAndActions: { paddingHorizontal: 16, paddingTop: 14 },
  statsRow: { flexDirection: "row", justifyContent: "space-around", paddingBottom: 14 },
  statItem: { flex: 1, minWidth: 0, minHeight: 48, paddingHorizontal: 3, alignItems: "center", justifyContent: "center" },
  statNumber: { fontSize: 17, fontWeight: "700" as const },
  statLabel: { fontSize: 12, lineHeight: 18, marginTop: 2, maxWidth: "100%", textAlign: "center" },
  compatBadge: { flexDirection: "row", alignItems: "center", gap: 4 },
  actionRow: { flexDirection: "row", gap: 8, paddingBottom: 12 },
  followBtnWrap: { flex: 1 },
  followBtn: { borderRadius: 8, paddingVertical: 14, alignItems: "center" },
  followBtnText: { fontSize: 14, fontWeight: "700" as const },
  disabledProfileAction: { opacity: 0.55 },
  messageBtn: {
    flex: 1, borderRadius: 8, paddingVertical: 14, alignItems: "center",
    flexDirection: "row", justifyContent: "center", gap: 6, borderWidth: 1,
  },
  messageBtnText: { fontSize: 14, fontWeight: "600" as const },
  swipeSourceBanner: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 6, paddingVertical: 10, borderRadius: 8,
  },
  swipeSourceText: { fontSize: 13, fontWeight: "500" as const },
  editOwnBtn: { flex: 1, borderRadius: 8, paddingVertical: 14, alignItems: "center" },
  editOwnBtnText: { fontSize: 14, fontWeight: "700" as const },
  visibilityBanner: {
    flexDirection: "row", alignItems: "center", gap: 8,
    marginHorizontal: 16, marginBottom: 12, paddingHorizontal: 14, paddingVertical: 10,
    borderRadius: 8, borderWidth: 1,
  },
  visibilityText: { fontSize: 13 },
  syntheticProfileBanner: {
    flexDirection: "row", alignItems: "flex-start", gap: 10,
    marginHorizontal: 16, marginTop: 12, paddingHorizontal: 14, paddingVertical: 12,
    borderRadius: 6, borderWidth: 1,
  },
  syntheticProfileCopy: { flex: 1, gap: 3 },
  syntheticProfileTitle: { fontSize: 14, fontWeight: "800" as const },
  syntheticProfileText: { fontSize: 12, lineHeight: 17 },
  adminAuditBanner: {
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 8,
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
    flex: 1, alignItems: "center", gap: 4,
    borderBottomWidth: 2, borderBottomColor: "transparent", flexDirection: "row", justifyContent: "center",
    paddingVertical: 14,
  },
  tabLabel: { fontSize: 12, fontWeight: "600" as const },
  photosFooter: { marginHorizontal: 16, marginTop: 12, borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 12, alignItems: "center" },
  photosFooterText: { fontSize: 12, fontWeight: "800" as const },
  lockedState: { alignItems: "center", paddingVertical: 60, paddingHorizontal: 32, gap: 12 },
  lockedIcon: { width: 72, height: 72, borderRadius: 36, justifyContent: "center", alignItems: "center" },
  lockedTitle: { fontSize: 20, fontWeight: "700" as const },
  lockedSub: { fontSize: 14, textAlign: "center" as const, lineHeight: 20 },
  upgradeCta: {
    flexDirection: "row", alignItems: "center", gap: 8,
    paddingHorizontal: 28, paddingVertical: 14, borderRadius: 8, marginTop: 8,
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
    borderRadius: 8, overflow: "hidden", borderWidth: 1, padding: 16,
  },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 14 },
  cardIconWrap: { width: 32, height: 32, borderRadius: 10, justifyContent: "center", alignItems: "center" },
  cardTitle: { fontSize: 16, fontWeight: "700" as const },
  aboutText: { fontSize: 14, lineHeight: 22 },
  infoRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 8 },
  infoContent: { flex: 1 },
  infoLabel: { fontSize: 11, fontWeight: "600" as const, textTransform: "uppercase" as const, letterSpacing: 0, marginBottom: 2 },
  infoValue: { fontSize: 14, fontWeight: "500" as const },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  chip: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1 },
  chipText: { fontSize: 12, fontWeight: "500" as const },
  lookingForBadge: {
    flexDirection: "row", alignItems: "center", gap: 8,
    borderRadius: 8, paddingHorizontal: 16, paddingVertical: 12, marginBottom: 8,
  },
  lookingForText: { fontSize: 15, fontWeight: "700" as const },
  meetPlanBody: { gap: 12 },
  meetPlanChecklist: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  meetPlanChip: { minHeight: 36, borderRadius: 999, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 5 },
  meetPlanChipText: { fontSize: 11, fontWeight: "800" as const },
  meetPlanButton: { minHeight: 44, borderRadius: 8, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7 },
  meetPlanButtonText: { fontSize: 13, fontWeight: "900" as const },
  photosContainer: { paddingTop: 4 },
  photoGrid: { flexDirection: "row", flexWrap: "wrap", gap: GRID_GAP },
  gridPhoto: {},
  emptyPhotos: { alignItems: "center", justifyContent: "center", paddingVertical: 60, gap: 8 },
  emptyText: { fontSize: 17, fontWeight: "700" as const },
});

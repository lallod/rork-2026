import React, { useCallback, useState, useRef, useEffect } from "react";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Platform, Animated, useWindowDimensions,
} from "react-native";
import * as Haptics from "@/lib/ui/haptics";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { Image } from "expo-image";
import { BadgeCheck, Crown, Grid3x3, Bookmark, Heart, Menu, Plus, ChevronDown, UserPlus, ShieldCheck, Settings, Calendar, ChevronRight, CircleAlert, MapPin, Search, GraduationCap, FileText } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { getProfileHealthReport } from "@/constants/profile-health";
import { mockPosts } from "@/mocks/posts";
import { mockQuestions } from "@/mocks/questions";
import { mockEvents } from "@/mocks/events";
import { serviceProviders } from "@/mocks/services";
import AppBrandBadge from "@/components/AppBrandBadge";
import ArtGlowCanvas from "@/components/ArtGlowCanvas";
import GlowingOrb from "@/components/GlowingOrb";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { fetchLiveMembership } from "@/lib/api/membership";
import { fetchLiveFeedPosts, fetchLiveSavedItems, LiveSavedItem } from "@/lib/api/social";
import { fetchLiveSocialProfiles } from "@/lib/api/profiles";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalMembership } from "@/lib/membership/localMembership";
import { fetchLocalSavedItems } from "@/lib/social/localSaved";
import { fetchLocalFeedPosts } from "@/lib/feed/localFeed";
import { fetchLocalPostLikes } from "@/lib/feed/localLikes";
import { fetchLocalFollowIds } from "@/lib/social/localFollows";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { fetchLocalEvents } from "@/lib/events/localEvents";
import { fetchLocalEventAdminState } from "@/lib/events/localEventAdminState";
import { applyLocalEventAdminState, isPublicEventStatus } from "@/lib/events/publicEventVisibility";

const USE_NATIVE_DRIVER = Platform.OS !== "web";
const GRID_GAP = 2;
const GRID_COLS = 3;
const PROFILE_FEED_PAGE_SIZE = 20;

type TabKey = "grid" | "saved" | "liked";

function formatProfileHandle(name: string) {
  return name.trim().replace(/\s+/g, ".").toLowerCase();
}

function getPrefixedEntityLookupIds(input: string, prefix: string) {
  const baseId = input.replace(/-page-\d+$/, "");
  const prefixedId = /^\d+$/.test(baseId) ? `${prefix}${baseId}` : null;
  return Array.from(new Set([input, baseId, prefixedId].filter(Boolean))) as string[];
}

function savedEntityIdMatches(candidateId: string, savedEntityId: string, prefix: string) {
  return getPrefixedEntityLookupIds(savedEntityId, prefix).includes(candidateId);
}

function resolveSavedRouteEntityId(item: LiveSavedItem, isLiveMode: boolean) {
  if (isLiveMode) {
    return item.entityId;
  }

  if (item.entityType === "post" || item.route === "/post-detail") {
    return mockPosts.find((candidate) => savedEntityIdMatches(candidate.id, item.entityId, "p"))?.id ?? item.entityId;
  }
  if (item.entityType === "question" || item.route === "/question-detail") {
    return mockQuestions.find((candidate) => savedEntityIdMatches(candidate.id, item.entityId, "q"))?.id ?? item.entityId;
  }
  if (item.entityType === "event" || item.route === "/event-detail") {
    return mockEvents.find((candidate) => savedEntityIdMatches(candidate.id, item.entityId, "e"))?.id ?? item.entityId;
  }
  if (item.entityType === "service" || item.route === "/service-profile") {
    return serviceProviders.find((candidate) => (
      savedEntityIdMatches(candidate.id, item.entityId, "s")
      || savedEntityIdMatches(candidate.id, item.entityId, "p")
    ))?.id ?? item.entityId;
  }
  return item.entityId;
}

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const { isAdmin, dataSourceMode } = useAppAccess();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const [activeTab, setActiveTab] = useState<TabKey>("grid");
  const [liveLikedPosts, setLiveLikedPosts] = useState<Awaited<ReturnType<typeof fetchLiveFeedPosts>>>([]);
  const [liveOwnPostsSource, setLiveOwnPostsSource] = useState<Awaited<ReturnType<typeof fetchLiveFeedPosts>>>([]);
  const [isLoadingMoreLikedPosts, setIsLoadingMoreLikedPosts] = useState(false);
  const [isLoadingMoreOwnPosts, setIsLoadingMoreOwnPosts] = useState(false);
  const [hasMoreLikedPosts, setHasMoreLikedPosts] = useState(true);
  const [hasMoreOwnPosts, setHasMoreOwnPosts] = useState(true);
  const savedItemsQuery = useQuery({
    queryKey: dataSourceMode === "live" ? queryKeys.saved.live(liveCurrentUserId) : queryKeys.saved.local(liveCurrentUserId),
    queryFn: () => dataSourceMode === "live" ? fetchLiveSavedItems(liveCurrentUserId) : fetchLocalSavedItems(liveCurrentUserId),
    enabled: isLiveMode ? !isCurrentUserLoading && Boolean(liveCurrentUserId) : Boolean(liveCurrentUserId),
    staleTime: 30_000,
    refetchOnMount: "always",
  });
  const followerProfilesQuery = useQuery({
    queryKey: queryKeys.profiles.social(liveCurrentUserId, "followers"),
    queryFn: () => fetchLiveSocialProfiles(liveCurrentUserId, "followers"),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
  });
  const followingProfilesQuery = useQuery({
    queryKey: queryKeys.profiles.social(liveCurrentUserId, "following"),
    queryFn: () => fetchLiveSocialProfiles(liveCurrentUserId, "following"),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
  });
  const likedPostsQuery = useQuery({
    queryKey: [...queryKeys.feed.live, "liked", liveCurrentUserId, PROFILE_FEED_PAGE_SIZE],
    queryFn: () => fetchLiveFeedPosts({ likedOnly: true, limit: PROFILE_FEED_PAGE_SIZE, offset: 0 }),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
  });
  const liveOwnPostsQuery = useQuery({
    queryKey: [...queryKeys.feed.live, "author", liveCurrentUserId, PROFILE_FEED_PAGE_SIZE],
    queryFn: () => fetchLiveFeedPosts({ authorId: liveCurrentUserId, limit: PROFILE_FEED_PAGE_SIZE, offset: 0 }),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
  });
  const localDraftPostsQuery = useQuery({
    queryKey: queryKeys.feed.localDrafts,
    queryFn: fetchLocalFeedPosts,
    enabled: dataSourceMode !== "live",
    initialData: [],
    refetchOnMount: "always",
  });
  const localPostLikesQuery = useQuery({
    queryKey: queryKeys.feed.localLikes(liveCurrentUserId),
    queryFn: () => fetchLocalPostLikes(liveCurrentUserId),
    enabled: dataSourceMode !== "live" && Boolean(liveCurrentUserId),
    initialData: [],
    refetchOnMount: "always",
  });
  const localEventAdminStateQuery = useQuery({
    queryKey: queryKeys.events.localAdminState,
    queryFn: fetchLocalEventAdminState,
    enabled: dataSourceMode !== "live",
    refetchOnMount: "always",
    staleTime: 0,
  });
  const localEventsQuery = useQuery({
    queryKey: queryKeys.events.localDrafts,
    queryFn: fetchLocalEvents,
    enabled: dataSourceMode !== "live",
    initialData: [],
    refetchOnMount: "always",
  });
  const localFollowsQuery = useQuery({
    queryKey: queryKeys.profiles.localFollows(liveCurrentUserId),
    queryFn: () => fetchLocalFollowIds(liveCurrentUserId),
    enabled: dataSourceMode !== "live" && Boolean(liveCurrentUserId),
    initialData: [],
    refetchOnMount: "always",
  });
  const membershipQuery = useQuery({
    queryKey: queryKeys.membership.current(liveCurrentUserId, dataSourceMode),
    queryFn: () => dataSourceMode === "live" ? fetchLiveMembership(liveCurrentUserId) : fetchLocalMembership(liveCurrentUserId),
    enabled: isLiveMode ? !isCurrentUserLoading && Boolean(liveCurrentUserId) : Boolean(liveCurrentUserId),
    staleTime: 10_000,
  });
  const mobileStageWidth = Math.min(windowWidth, 430);
  const photoSize = (mobileStageWidth - GRID_GAP * (GRID_COLS - 1)) / GRID_COLS;
  const savedItems = savedItemsQuery.data ?? [];
  const canShowProfileId = (userId?: string) => {
    if (!userId || isSameLiveUserId(userId, currentUser.id) || isSameLiveUserId(userId, liveCurrentUserId)) {
      return true;
    }

    const profile = profiles.find((item) => isSameLiveUserId(item.id, userId));
    return !profile || isPublicProfile(profile);
  };
  const canShowSavedItem = (item: LiveSavedItem) => {
    if (dataSourceMode === "live") {
      return true;
    }

    if ((item.entityType === "person" || item.entityType === "profile" || item.route === "/user-profile") && !canShowProfileId(item.entityId)) {
      return false;
    }

    if (item.entityType === "post" || item.route === "/post-detail") {
      const post = mockPosts.find((candidate) => savedEntityIdMatches(candidate.id, item.entityId, "p"));
      if (post && !canShowProfileId(post.userId)) {
        return false;
      }
    }

    if (item.entityType === "question" || item.route === "/question-detail") {
      const question = mockQuestions.find((candidate) => savedEntityIdMatches(candidate.id, item.entityId, "q"));
      const isOwnQuestion = question && isSameLiveUserId(question.authorId, currentUser.id);
      if (question && question.status !== "published" && !isOwnQuestion) {
        return false;
      }
      if (question && !canShowProfileId(question.authorId)) {
        return false;
      }
    }

    if (item.entityType === "event" || item.route === "/event-detail") {
      if (localEventAdminStateQuery.isLoading) {
        return false;
      }

      const event = applyLocalEventAdminState([...(localEventsQuery.data ?? []), ...mockEvents], localEventAdminStateQuery.data).find((candidate) => savedEntityIdMatches(candidate.id, item.entityId, "e"));
      if (event && !isPublicEventStatus(event.status)) {
        return false;
      }
    }

    return true;
  };
  const visibleSavedItems = savedItems.filter(canShowSavedItem);
  const isSavedItemsLoading = savedItemsQuery.isLoading || (!isLiveMode && (localEventAdminStateQuery.isLoading || localEventsQuery.isLoading));
  const savedEmptyTitle = isSavedItemsLoading ? "Loading saved items" : "No saved items yet";
  const savedEmptySubtitle = isSavedItemsLoading
    ? "Checking your saved services, events, posts and people."
    : "Save services, events, posts and people to find them here";
  const localSocialProfiles = profiles.filter((profile) => !isSameLiveUserId(profile.id, currentUser.id) && isPublicProfile(profile));
  const liveFollowerProfiles = (followerProfilesQuery.data ?? []).filter(isPublicProfile);
  const liveFollowingProfiles = (followingProfilesQuery.data ?? []).filter(isPublicProfile);
  const followerCount = dataSourceMode === "live" ? liveFollowerProfiles.length : localSocialProfiles.length;
  const followingCount = dataSourceMode === "live" ? liveFollowingProfiles.length : localFollowsQuery.data.filter(canShowProfileId).length;
  const likedPosts = dataSourceMode === "live"
    ? liveLikedPosts
      .filter((post) => post.author ? isPublicProfile(post.author) || canShowProfileId(post.author.id) : canShowProfileId(post.authorId))
      .filter((post) => post.liked)
      .map((post) => ({
        id: post.id,
        userName: post.author?.name ?? "Community member",
        content: post.caption,
        source: "live" as const,
      }))
    : [...(localDraftPostsQuery.data ?? []), ...mockPosts]
      .filter((post) => canShowProfileId(post.userId))
      .filter((post) => {
        const localLike = localPostLikesQuery.data?.find((item) => item.postId === post.id);
        return localLike ? localLike.liked : post.liked;
      })
      .map((post) => ({
        id: post.id,
        userName: post.userName,
        content: post.content,
        source: "mock" as const,
      }));
  const liveOwnPosts = dataSourceMode === "live"
    ? liveOwnPostsSource
      .filter((post) => isSameLiveUserId(post.authorId, liveCurrentUserId))
      .map((post) => ({
        id: post.id,
        media: post.mediaUrl,
        content: post.caption,
      }))
    : [];
  const localOwnPosts = dataSourceMode !== "live"
    ? [...(localDraftPostsQuery.data ?? []), ...mockPosts]
      .filter((post) => isSameLiveUserId(post.userId, currentUser.id))
      .map((post) => ({
        id: post.id,
        media: post.media,
        content: post.content,
      }))
    : [];
  const profileGridPosts = dataSourceMode === "live" ? liveOwnPosts : localOwnPosts;
  const profilePostCount = profileGridPosts.length;
  const healthReport = getProfileHealthReport(currentUser);
  const topIssues = healthReport.issues.slice(0, 3);
  const hasPremiumAccess = Boolean(
    currentUser.premium
    || (membershipQuery.data?.plan !== "free" && (membershipQuery.data?.status === "active" || membershipQuery.data?.status === "restored"))
  );
  const profileHandle = formatProfileHandle(currentUser.name);
  const { colors } = useTheme();
  const headerFade = useRef(new Animated.Value(Platform.OS === "web" ? 1 : 0)).current;
  const contentSlide = useRef(new Animated.Value(Platform.OS === "web" ? 0 : 20)).current;

  useEffect(() => {
    if (!isLiveMode) {
      setLiveLikedPosts([]);
      setLiveOwnPostsSource([]);
      setHasMoreLikedPosts(true);
      setHasMoreOwnPosts(true);
      return;
    }

    const likedFirstPage = likedPostsQuery.data ?? [];
    setLiveLikedPosts(likedFirstPage);
    setHasMoreLikedPosts(likedFirstPage.length >= PROFILE_FEED_PAGE_SIZE);
  }, [isLiveMode, likedPostsQuery.data]);

  useEffect(() => {
    if (!isLiveMode) {
      return;
    }

    const ownFirstPage = liveOwnPostsQuery.data ?? [];
    setLiveOwnPostsSource(ownFirstPage);
    setHasMoreOwnPosts(ownFirstPage.length >= PROFILE_FEED_PAGE_SIZE);
  }, [isLiveMode, liveOwnPostsQuery.data]);

  const loadMoreLikedPosts = useCallback(() => {
    if (!isLiveMode || activeTab !== "liked" || isLoadingMoreLikedPosts || !hasMoreLikedPosts || likedPostsQuery.isLoading || likedPostsQuery.isError || !liveCurrentUserId) {
      return;
    }

    setIsLoadingMoreLikedPosts(true);
    void fetchLiveFeedPosts({ likedOnly: true, limit: PROFILE_FEED_PAGE_SIZE, offset: liveLikedPosts.length })
      .then((nextPosts) => {
        setLiveLikedPosts((previous) => {
          const existingIds = new Set(previous.map((post) => post.id));
          return [...previous, ...nextPosts.filter((post) => !existingIds.has(post.id))];
        });
        setHasMoreLikedPosts(nextPosts.length >= PROFILE_FEED_PAGE_SIZE);
      })
      .catch(() => undefined)
      .finally(() => setIsLoadingMoreLikedPosts(false));
  }, [activeTab, hasMoreLikedPosts, isLiveMode, isLoadingMoreLikedPosts, likedPostsQuery.isError, likedPostsQuery.isLoading, liveCurrentUserId, liveLikedPosts.length]);

  const loadMoreOwnPosts = useCallback(() => {
    if (!isLiveMode || activeTab !== "grid" || isLoadingMoreOwnPosts || !hasMoreOwnPosts || liveOwnPostsQuery.isLoading || liveOwnPostsQuery.isError || !liveCurrentUserId) {
      return;
    }

    setIsLoadingMoreOwnPosts(true);
    void fetchLiveFeedPosts({ authorId: liveCurrentUserId, limit: PROFILE_FEED_PAGE_SIZE, offset: liveOwnPostsSource.length })
      .then((nextPosts) => {
        setLiveOwnPostsSource((previous) => {
          const existingIds = new Set(previous.map((post) => post.id));
          return [...previous, ...nextPosts.filter((post) => !existingIds.has(post.id))];
        });
        setHasMoreOwnPosts(nextPosts.length >= PROFILE_FEED_PAGE_SIZE);
      })
      .catch(() => undefined)
      .finally(() => setIsLoadingMoreOwnPosts(false));
  }, [activeTab, hasMoreOwnPosts, isLiveMode, isLoadingMoreOwnPosts, liveCurrentUserId, liveOwnPostsQuery.isError, liveOwnPostsQuery.isLoading, liveOwnPostsSource.length]);

  const handleProfileScroll = useCallback((event: { nativeEvent: { contentOffset: { y: number }; contentSize: { height: number }; layoutMeasurement: { height: number } } }) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const distanceFromBottom = contentSize.height - (contentOffset.y + layoutMeasurement.height);
    if (distanceFromBottom >= 360) {
      return;
    }

    if (activeTab === "grid") {
      loadMoreOwnPosts();
    } else if (activeTab === "liked") {
      loadMoreLikedPosts();
    }
  }, [activeTab, loadMoreLikedPosts, loadMoreOwnPosts]);

  const openSavedItem = (item: LiveSavedItem) => {
    if (!item.entityId) {
      router.push({ pathname: "/search", params: { query: item.entityTitle ?? item.entityMeta ?? "" } });
      return;
    }
    const routeEntityId = resolveSavedRouteEntityId(item, isLiveMode);

    if (item.entityType === "service" || item.route === "/service-profile") {
      router.push({ pathname: "/service-profile", params: { providerId: routeEntityId } });
      return;
    }

    if (item.entityType === "event" || item.route === "/event-detail") {
      router.push({ pathname: "/event-detail", params: { eventId: routeEntityId } });
      return;
    }

    if (item.entityType === "question") {
      router.push({ pathname: "/question-detail", params: { questionId: routeEntityId } });
      return;
    }

    if (item.entityType === "post" || item.route === "/post-detail") {
      router.push({ pathname: "/post-detail", params: { postId: routeEntityId } });
      return;
    }

    if (item.entityType === "person" || item.entityType === "profile" || item.route === "/user-profile") {
      router.push({ pathname: "/user-profile", params: { userId: item.entityId, source: "saved" } });
      return;
    }

    router.push({ pathname: "/search", params: { query: item.entityTitle ?? item.entityMeta ?? "" } });
  };

  useEffect(() => {
    if (Platform.OS === "web") {
      headerFade.setValue(1);
      contentSlide.setValue(0);
      return;
    }

    Animated.parallel([
      Animated.timing(headerFade, { toValue: 1, duration: 400, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(contentSlide, { toValue: 0, duration: 400, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
  }, [headerFade, contentSlide]);

  if (isLiveMode && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="profile" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  const headerContent = (
    <>
      <View style={styles.headerLeft}>
        <AppBrandBadge />
      </View>
      <View style={styles.headerCenter}>
        <Text style={[styles.username, { color: colors.foreground }]}>{profileHandle}</Text>
        {currentUser.verified && <BadgeCheck size={17} color={colors.info} />}
        {hasPremiumAccess && <Crown size={15} color={colors.gold} />}
        <ChevronDown size={15} color={colors.mutedForeground} />
      </View>
      <View style={styles.headerRight}>
        <TouchableOpacity testID="profile-create-post-button" accessibilityRole="button" style={styles.headerBtn} accessibilityLabel="Create profile post" onPress={() => router.push("/create-post")} activeOpacity={0.7}><Plus size={22} color={colors.foreground} /></TouchableOpacity>
        <TouchableOpacity testID="profile-settings-button" accessibilityRole="button" style={styles.headerBtn} accessibilityLabel="Open profile settings" onPress={() => router.push("/profile/settings")} activeOpacity={0.7}><Menu size={22} color={colors.foreground} /></TouchableOpacity>
      </View>
    </>
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ArtGlowCanvas variant="geometric" intensity="subtle" opacity={0.5} />
      <GlowingOrb size={150} position={{ top: 140, right: -35 }} intensity={0.14} color={colors.primary} pulseSpeed={8500} />
      <GlowingOrb size={100} position={{ top: 500, left: -25 }} intensity={0.12} color={colors.accent} pulseSpeed={9500} />
      {Platform.OS === "web" ? (
        <View style={[styles.header, { paddingTop: insets.top + 6, backgroundColor: colors.glass }]}>{headerContent}</View>
      ) : (
        <BlurView tint={colors.blurTint} intensity={60} style={[styles.header, { paddingTop: insets.top + 6 }]}>{headerContent}</BlurView>
      )}

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent} onScroll={handleProfileScroll} scrollEventThrottle={200}>
        <Animated.View style={[styles.profileInfoSection, { opacity: headerFade, transform: [{ translateY: contentSlide }] }]}>
          <View style={styles.avatarContainer}>
            <View style={[styles.avatarRing, { borderColor: colors.accent }]}>
              <Image source={{ uri: currentUser.avatar }} style={[styles.avatar, { backgroundColor: colors.secondary }]} contentFit="cover" transition={Platform.OS === "web" ? 0 : 200} />
            </View>
            <TouchableOpacity
              testID="profile-add-story"
              accessibilityRole="button"
              accessibilityLabel="Create profile story"
              style={[styles.addStoryBadge, { backgroundColor: colors.primary, borderColor: colors.background }]}
              activeOpacity={0.7}
              onPress={() => router.push({ pathname: "/create-post", params: { mode: "story" } })}
            >
              <Plus size={15} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
          <View style={styles.statsContainer}>
            {[{ num: profilePostCount, label: "posts" }, { num: followerCount, label: "followers" }, { num: followingCount, label: "following" }].map((s) => (
              <TouchableOpacity
                key={s.label}
                testID={`profile-stat-${s.label}`}
                accessibilityRole="button"
                accessibilityLabel={`Open ${s.label}`}
                style={styles.statItem}
                activeOpacity={0.7}
                onPress={() => {
                  router.push({ pathname: "/social-list", params: { mode: s.label } });
                }}
              >
                <Text style={[styles.statNumber, { color: colors.foreground }]}>{s.num}</Text>
                <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{s.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </Animated.View>

        <View style={styles.bioSection}>
          <Text style={[styles.displayName, { color: colors.foreground }]}>{currentUser.name}</Text>
          <Text style={[styles.bioCategory, { color: colors.mutedForeground }]}>{currentUser.occupation}</Text>
          <Text style={[styles.bioText, { color: colors.textSecondary }]}>{currentUser.bio}</Text>
          {currentUser.education ? (
            <View style={styles.bioLocationRow}>
              <GraduationCap size={13} color={colors.accent} />
              <Text style={[styles.bioLocation, { color: colors.mutedForeground }]}>{currentUser.education}</Text>
            </View>
          ) : null}
          <View style={styles.bioLocationRow}>
            <MapPin size={13} color={colors.accent} />
            <Text style={[styles.bioLocation, { color: colors.mutedForeground }]}>{currentUser.location} - From {currentUser.hometown || currentUser.region}</Text>
          </View>
        </View>

        <View style={styles.actionRow}>
          <TouchableOpacity testID="profile-edit-button" accessibilityRole="button" accessibilityLabel="Edit profile" style={[styles.editProfileBtn, { backgroundColor: colors.primary }]} onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push("/edit-profile"); }} activeOpacity={0.7}>
            <Text style={[styles.editProfileText, { color: colors.primaryButtonText }]}>Edit profile</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="profile-premium-button" accessibilityRole="button" accessibilityLabel="Open premium" style={[styles.shareProfileBtn, { backgroundColor: colors.card }]} onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push("/premium"); }} activeOpacity={0.7}>
            <Text style={[styles.shareProfileText, { color: colors.foreground }]}>Premium</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="profile-discover-button" accessibilityRole="button" accessibilityLabel="Open dating discovery" style={[styles.discoverBtn, { backgroundColor: colors.card }]} activeOpacity={0.7} onPress={() => router.push("/swipe")}>
            <UserPlus size={16} color={colors.primary} />
          </TouchableOpacity>
        </View>

        <View style={[styles.healthCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}> 
          <View style={styles.healthHeader}>
            <View style={[styles.healthIconWrap, { backgroundColor: (healthReport.hasIssues ? colors.warning : colors.success) + "18" }]}> 
              {healthReport.hasIssues ? <CircleAlert size={18} color={colors.warning} /> : <ShieldCheck size={18} color={colors.success} />}
            </View>
            <View style={styles.healthContent}>
              <Text style={[styles.healthTitle, { color: colors.foreground }]}>Profile readiness</Text>
              <Text style={[styles.healthSubtitle, { color: colors.mutedForeground }]}>{healthReport.completionScore}% complete - {healthReport.hasIssues ? "finish missing fields before admin review" : "ready for stronger visibility and matching"}</Text>
            </View>
            <TouchableOpacity testID="profile-health-action" accessibilityRole="button" accessibilityLabel={healthReport.hasIssues ? "Edit profile readiness issues" : "Open profile settings from readiness panel"} style={[styles.healthAction, { backgroundColor: colors.secondary }]} activeOpacity={0.7} onPress={() => router.push(healthReport.hasIssues ? "/edit-profile" : "/profile/settings")}>
              <Settings size={15} color={colors.primary} />
            </TouchableOpacity>
          </View>
          <View style={styles.healthStatsRow}>
            <View style={[styles.healthStatCard, { backgroundColor: colors.secondary }]}> 
              <Text style={[styles.healthStatValue, { color: colors.foreground }]}>{healthReport.completionScore}%</Text>
              <Text style={[styles.healthStatLabel, { color: colors.mutedForeground }]}>Completion</Text>
            </View>
            <View style={[styles.healthStatCard, { backgroundColor: colors.secondary }]}> 
              <Text style={[styles.healthStatValue, { color: colors.foreground }]}>{currentUser.photos.length}</Text>
              <Text style={[styles.healthStatLabel, { color: colors.mutedForeground }]}>Profile photos</Text>
            </View>
            <View style={[styles.healthStatCard, { backgroundColor: colors.secondary }]}> 
              <Text style={[styles.healthStatValue, { color: colors.foreground }]}>{topIssues.length}</Text>
              <Text style={[styles.healthStatLabel, { color: colors.mutedForeground }]}>Open priorities</Text>
            </View>
          </View>
          {topIssues.length > 0 ? (
            <View style={styles.issueRow}>
              {topIssues.map((issue) => (
                <View key={issue.key} style={[styles.issueChip, { backgroundColor: (issue.severity === "warning" ? colors.warning : colors.info) + "18" }]}> 
                  <Text style={[styles.issueChipText, { color: issue.severity === "warning" ? colors.warning : colors.info }]}>{issue.label}</Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={[styles.healthSuccessText, { color: colors.success }]}>All essential profile sections are in place.</Text>
          )}
        </View>

        <View style={styles.quickLinkRow}>
          <TouchableOpacity testID="profile-quick-events" accessibilityRole="button" accessibilityLabel="Open events" style={[styles.quickLinkCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.7} onPress={() => router.push("/events")}>
            <Calendar size={16} color={colors.primary} />
            <Text style={[styles.quickLinkText, { color: colors.foreground }]}>Events</Text>
            <ChevronRight size={15} color={colors.mutedForeground} />
          </TouchableOpacity>
        </View>

        {isAdmin && (
          <TouchableOpacity testID="profile-admin-overview-nav" accessibilityRole="button" accessibilityLabel="Open admin dashboard" style={[styles.adminCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.7} onPress={() => router.push("/admin-dashboard")}>
            <View style={[styles.adminIconWrap, { backgroundColor: (dataSourceMode === "live" ? colors.success : colors.warning) + "18" }]}> 
              <ShieldCheck size={17} color={dataSourceMode === "live" ? colors.success : colors.warning} />
            </View>
            <View style={styles.adminCardContent}>
              <Text style={[styles.adminCardTitle, { color: colors.foreground }]}>{dataSourceMode === "live" ? "Admin dashboard is connected" : "Admin dashboard is in review mode"}</Text>
              <Text style={[styles.adminCardSubtitle, { color: colors.mutedForeground }]}>Review roles, events and connection status from one control center.</Text>
            </View>
            <ChevronRight size={16} color={colors.mutedForeground} />
          </TouchableOpacity>
        )}

        <View style={styles.highlightsRow}>
          <TouchableOpacity testID="profile-highlight-new" accessibilityRole="button" accessibilityLabel="Create new highlight post" style={styles.highlightItem} activeOpacity={0.7} onPress={() => router.push("/create-post")}>
            <View style={[styles.highlightCircle, { borderColor: colors.border, backgroundColor: colors.secondary }]}><Plus size={20} color={colors.mutedForeground} /></View>
            <Text style={[styles.highlightLabel, { color: colors.foreground }]}>New</Text>
          </TouchableOpacity>
          {[
            { label: "Design", query: "#Architecture", img: "https://images.unsplash.com/photo-1487958449943-2429e8be8625?w=200&h=200&fit=crop" },
            { label: "Food", query: "#KurdishFood", img: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=200&h=200&fit=crop" },
            { label: "Culture", query: "#Kurdish", img: "https://images.unsplash.com/photo-1570168007204-dfb528c6958f?w=200&h=200&fit=crop" },
            { label: "Modern", query: "#Design", img: "https://images.unsplash.com/photo-1513364776144-60967b0f800f?w=200&h=200&fit=crop" },
          ].map((item) => (
            <TouchableOpacity key={item.label} testID={`profile-highlight-${item.label.toLowerCase()}`} accessibilityRole="button" accessibilityLabel={`Search ${item.label}`} style={styles.highlightItem} activeOpacity={0.7} onPress={() => router.push({ pathname: "/search", params: { query: item.query, filter: "hashtags" } })}>
              <View style={[styles.highlightCircleActive, { borderColor: colors.accent }]}>
                <Image source={{ uri: item.img }} style={styles.highlightImage} contentFit="cover" />
              </View>
              <Text style={[styles.highlightLabel, { color: colors.foreground }]}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={[styles.tabBar, { borderTopColor: colors.border, borderBottomColor: colors.border }]}>
          {([["grid", Grid3x3], ["saved", Bookmark], ["liked", Heart]] as const).map(([key, Icon]) => (
            <TouchableOpacity
              key={key}
              testID={`profile-tab-${key}`}
              accessibilityRole="tab"
              accessibilityLabel={`Open ${key} profile tab`}
              accessibilityState={{ selected: activeTab === key }}
              aria-selected={activeTab === key}
              style={[styles.tabItem, activeTab === key && { borderBottomColor: colors.primary }]}
              onPress={() => setActiveTab(key as TabKey)}
              activeOpacity={0.7}
            >
              <Icon size={21} color={activeTab === key ? colors.primary : colors.mutedForeground} />
            </TouchableOpacity>
          ))}
        </View>

        {activeTab === "grid" && (
          profileGridPosts.length > 0 ? (
            <View style={styles.photoGrid}>
              {profileGridPosts.map((post, index) => (
                <TouchableOpacity
                  key={post.id}
                  testID={`profile-post-${post.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Open profile post ${index + 1}`}
                  activeOpacity={0.85}
                  onPress={() => router.push({ pathname: "/post-detail", params: { postId: post.id, source: "profile-grid" } })}
                >
                  {post.media ? (
                    <Image source={{ uri: post.media }} style={[styles.gridPhoto, { width: photoSize, height: photoSize, backgroundColor: colors.secondary }]} contentFit="cover" transition={Platform.OS === "web" ? 0 : 200} />
                  ) : (
                    <View style={[styles.gridPhoto, styles.textPostTile, { width: photoSize, height: photoSize, backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                      <FileText size={22} color={colors.primary} />
                      <Text style={[styles.textPostPreview, { color: colors.foreground }]} numberOfLines={4}>{post.content}</Text>
                    </View>
                  )}
                </TouchableOpacity>
              ))}
              {dataSourceMode === "live" ? (
                <View style={[styles.profileFeedFooter, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                  <Text style={[styles.profileFeedFooterText, { color: colors.mutedForeground }]}>
                    {isLoadingMoreOwnPosts ? "Loading more posts..." : hasMoreOwnPosts ? "Scroll for more posts" : "All profile posts loaded"}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.emptyTabState}>
              <Grid3x3 size={40} color={colors.mutedForeground} />
              <Text style={[styles.emptyTabTitle, { color: colors.foreground }]}>No posts yet</Text>
              <Text style={[styles.emptyTabSub, { color: colors.mutedForeground }]}>Create your first post to show it on your profile grid</Text>
              <TouchableOpacity testID="profile-empty-create-post" accessibilityRole="button" accessibilityLabel="Create post" style={[styles.emptyAction, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => router.push("/create-post")}>
                <Plus size={15} color={colors.primaryButtonText} />
                <Text style={[styles.emptyActionText, { color: colors.primaryButtonText }]}>Create post</Text>
              </TouchableOpacity>
            </View>
          )
        )}

        {activeTab === "saved" && (
          visibleSavedItems.length > 0 ? (
            <View style={styles.savedList}>
              {visibleSavedItems.map((item) => (
                <TouchableOpacity key={item.id} testID={`profile-saved-item-${item.entityType}-${item.entityId}`} accessibilityRole="button" accessibilityLabel={`Open saved ${item.entityType}: ${item.entityTitle ?? "Saved item"}`} style={[styles.savedRow, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.78} onPress={() => openSavedItem(item)}>
                  <View style={[styles.savedIcon, { backgroundColor: colors.secondary }]}>
                    {item.entityType === "event" ? <Calendar size={17} color={colors.primary} /> : item.entityType === "service" ? <MapPin size={17} color={colors.primary} /> : item.entityType === "person" || item.entityType === "profile" ? <UserPlus size={17} color={colors.primary} /> : <Bookmark size={17} color={colors.primary} />}
                  </View>
                  <View style={styles.savedTextBlock}>
                    <Text style={[styles.savedTitle, { color: colors.foreground }]} numberOfLines={1}>{item.entityTitle ?? "Saved item"}</Text>
                    <Text style={[styles.savedMeta, { color: colors.mutedForeground }]} numberOfLines={1}>{item.entityMeta ?? item.entityType}</Text>
                  </View>
                  <ChevronRight size={16} color={colors.mutedForeground} />
                </TouchableOpacity>
              ))}
            </View>
          ) : (
            <View style={styles.emptyTabState}>
              <Bookmark size={40} color={colors.mutedForeground} />
              <Text style={[styles.emptyTabTitle, { color: colors.foreground }]}>{savedEmptyTitle}</Text>
              <Text style={[styles.emptyTabSub, { color: colors.mutedForeground }]}>{savedEmptySubtitle}</Text>
              {!isSavedItemsLoading && (
                <TouchableOpacity testID="profile-empty-explore" accessibilityRole="button" accessibilityLabel="Explore saved items" style={[styles.emptyAction, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => router.push("/search")}>
                  <Search size={15} color={colors.primaryButtonText} />
                  <Text style={[styles.emptyActionText, { color: colors.primaryButtonText }]}>Explore</Text>
                </TouchableOpacity>
              )}
            </View>
          )
        )}

        {activeTab === "liked" && (
          likedPosts.length > 0 ? (
            <View style={styles.savedList}>
              {likedPosts.map((post) => (
                <TouchableOpacity
                  key={post.id}
                  testID={`profile-liked-post-${post.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Open liked post by ${post.userName}`}
                  style={[styles.savedRow, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
                  activeOpacity={0.78}
                  onPress={() => router.push({
                    pathname: "/post-detail",
                    params: post.source === "mock" ? { postId: post.id, source: "profile-liked" } : { postId: post.id },
                  })}
                >
                  <View style={[styles.savedIcon, { backgroundColor: colors.accent + "14" }]}>
                    <Heart size={17} color={colors.accent} fill={colors.accent} />
                  </View>
                  <View style={styles.savedTextBlock}>
                    <Text style={[styles.savedTitle, { color: colors.foreground }]} numberOfLines={1}>{post.userName}</Text>
                    <Text style={[styles.savedMeta, { color: colors.mutedForeground }]} numberOfLines={1}>{post.content}</Text>
                  </View>
                  <ChevronRight size={16} color={colors.mutedForeground} />
                </TouchableOpacity>
              ))}
              {dataSourceMode === "live" ? (
                <View style={[styles.profileFeedFooter, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                  <Text style={[styles.profileFeedFooterText, { color: colors.mutedForeground }]}>
                    {isLoadingMoreLikedPosts ? "Loading more liked posts..." : hasMoreLikedPosts ? "Scroll for more liked posts" : "All liked posts loaded"}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.emptyTabState}>
              <Heart size={40} color={colors.mutedForeground} />
              <Text style={[styles.emptyTabTitle, { color: colors.foreground }]}>{likedPostsQuery.isLoading ? "Loading liked posts" : "Liked Posts"}</Text>
              <Text style={[styles.emptyTabSub, { color: colors.mutedForeground }]}>Posts you like will appear here</Text>
            </View>
          )
        )}

        <View style={styles.bottomSpacer} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 8, zIndex: 10 },
  headerLeft: { flexDirection: "row", alignItems: "center" },
  headerCenter: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, marginHorizontal: 8 },
  username: { fontSize: 15, fontWeight: "900" as const, letterSpacing: 0 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  scrollContent: { paddingBottom: 136 },
  profileInfoSection: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10 },
  avatarContainer: { position: "relative", marginRight: 22 },
  avatarRing: { width: 84, height: 84, borderRadius: 42, borderWidth: 2.5, padding: 2.5, justifyContent: "center", alignItems: "center" },
  avatar: { width: 74, height: 74, borderRadius: 37 },
  addStoryBadge: { position: "absolute", bottom: -6, right: -6, width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center", borderWidth: 2.5 },
  statsContainer: { flex: 1, flexDirection: "row", justifyContent: "space-around" },
  statItem: { minWidth: 54, minHeight: 44, alignItems: "center", justifyContent: "center" },
  statNumber: { fontSize: 17, fontWeight: "700" as const },
  statLabel: { fontSize: 12, marginTop: 1 },
  bioSection: { paddingHorizontal: 16, paddingBottom: 10 },
  displayName: { fontSize: 14, fontWeight: "700" as const },
  bioCategory: { fontSize: 13, marginTop: 1 },
  bioText: { fontSize: 14, lineHeight: 20, marginTop: 4 },
  bioLocationRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  bioLocation: { fontSize: 13, flex: 1 },
  actionRow: { flexDirection: "row", paddingHorizontal: 16, gap: 6, paddingBottom: 12 },
  editProfileBtn: { flex: 1, minHeight: 44, borderRadius: 22, paddingVertical: 10, alignItems: "center", justifyContent: "center" },
  editProfileText: { fontSize: 14, fontWeight: "600" as const },
  shareProfileBtn: { flex: 1, minHeight: 44, borderRadius: 22, paddingVertical: 10, alignItems: "center", justifyContent: "center" },
  shareProfileText: { fontSize: 14, fontWeight: "600" as const },
  discoverBtn: { minWidth: 44, minHeight: 44, borderRadius: 22, paddingHorizontal: 13, paddingVertical: 10, justifyContent: "center", alignItems: "center" },
  healthCard: { marginHorizontal: 16, marginBottom: 12, borderRadius: 22, borderWidth: 1, padding: 14, gap: 12 },
  healthHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  healthIconWrap: { width: 38, height: 38, borderRadius: 19, justifyContent: "center", alignItems: "center" },
  healthContent: { flex: 1 },
  healthTitle: { fontSize: 15, fontWeight: "800" as const },
  healthSubtitle: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  healthAction: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  healthStatsRow: { flexDirection: "row", gap: 8 },
  healthStatCard: { flex: 1, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 11 },
  healthStatValue: { fontSize: 16, fontWeight: "800" as const },
  healthStatLabel: { fontSize: 11, marginTop: 3, lineHeight: 14 },
  issueRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  issueChip: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5 },
  issueChipText: { fontSize: 10, fontWeight: "700" as const },
  healthSuccessText: { fontSize: 12, fontWeight: "700" as const },
  quickLinkRow: { flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingBottom: 12 },
  quickLinkCard: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 18, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 12 },
  quickLinkText: { flex: 1, fontSize: 13, fontWeight: "700" as const },
  adminCard: { marginHorizontal: 16, marginBottom: 12, borderRadius: 20, borderWidth: 1, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  adminIconWrap: { width: 38, height: 38, borderRadius: 19, justifyContent: "center", alignItems: "center" },
  adminCardContent: { flex: 1 },
  adminCardTitle: { fontSize: 14, fontWeight: "700" as const, marginBottom: 4 },
  adminCardSubtitle: { fontSize: 12, lineHeight: 17 },
  highlightsRow: { flexDirection: "row", paddingHorizontal: 10, gap: 10, paddingBottom: 12 },
  highlightItem: { alignItems: "center", width: 66 },
  highlightCircle: { width: 62, height: 62, borderRadius: 31, borderWidth: 1.5, justifyContent: "center", alignItems: "center" },
  highlightCircleActive: { width: 62, height: 62, borderRadius: 31, borderWidth: 2, padding: 2, overflow: "hidden" },
  highlightImage: { width: "100%", height: "100%", borderRadius: 30 },
  highlightLabel: { fontSize: 11, marginTop: 4, textAlign: "center" as const },
  tabBar: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  tabItem: { flex: 1, alignItems: "center", paddingVertical: 10, borderBottomWidth: 1.5, borderBottomColor: "transparent" },
  photoGrid: { flexDirection: "row", flexWrap: "wrap", gap: GRID_GAP },
  gridPhoto: {},
  textPostTile: { borderWidth: StyleSheet.hairlineWidth, padding: 10, justifyContent: "center", gap: 8 },
  textPostPreview: { fontSize: 11, lineHeight: 15, fontWeight: "800" as const },
  emptyTabState: { alignItems: "center", justifyContent: "center", paddingVertical: 50, gap: 8 },
  emptyTabTitle: { fontSize: 17, fontWeight: "700" as const },
  emptyTabSub: { fontSize: 14 },
  emptyAction: { marginTop: 6, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9, flexDirection: "row", alignItems: "center", gap: 7 },
  emptyActionText: { fontSize: 13, fontWeight: "800" as const },
  savedList: { paddingHorizontal: 14, paddingTop: 12, gap: 8 },
  savedRow: { borderWidth: 1, borderRadius: 18, padding: 12, flexDirection: "row", alignItems: "center", gap: 11 },
  savedIcon: { width: 38, height: 38, borderRadius: 19, justifyContent: "center", alignItems: "center" },
  savedTextBlock: { flex: 1 },
  savedTitle: { fontSize: 14, fontWeight: "800" as const },
  savedMeta: { fontSize: 12, marginTop: 3, textTransform: "capitalize" as const },
  profileFeedFooter: { width: "100%", marginTop: 10, marginHorizontal: 14, borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, alignItems: "center" },
  profileFeedFooterText: { fontSize: 12, fontWeight: "800" as const },
  bottomSpacer: { height: 48 },
});

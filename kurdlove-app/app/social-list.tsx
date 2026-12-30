import PostImage from "@/components/PostImage";
import { useVisiblePosts } from "@/lib/feed/usePostAccess";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedActivityIndicator as ActivityIndicator } from "@/components/LocalizedText";

import { Stack, router, useIsFocused, useLocalSearchParams } from "expo-router";
import { BadgeCheck, Check, FileText, Heart, MessageCircle, Search, UserCheck, UserPlus } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import AppBottomNav from "@/components/AppBottomNav";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import Avatar from "@/components/Avatar";
import { firstParam } from "@/lib/routing/params";
import { openChat } from "@/lib/routing/chat";
import { fetchLiveProfile, fetchLiveSocialProfiles, followLiveProfile } from "@/lib/api/profiles";
import { fetchLiveFeedPosts, fetchLiveMatches, startLiveConversationOrCreateMessageRequest, type LiveFeedPost, type LiveMatchSummary } from "@/lib/api/social";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { fetchLocalFollowIds, saveLocalFollowState } from "@/lib/social/localFollows";
import { fetchLocalFeedPosts } from "@/lib/feed/localFeed";
import type { Post, UserProfile } from "@/types/domain";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { formatAppDate } from "@/lib/i18n";
import { useMessageAction } from "@/lib/messages/useMessageAction";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { MemberTranslationField } from "@/components/translation/MemberTranslationField";
import { useMemberTranslation } from "@/contexts/MemberTranslationContext";
import { fetchLiveUserPreferences } from "@/lib/api/settings";
import { getApiBaseUrl } from "@/lib/api/client";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { isProfileHiddenOrBlocked } from "@/lib/safety/profileVisibility";

type SocialMode = "followers" | "following" | "posts" | "matches";
type RelationshipMode = "followers" | "following";
const SOCIAL_POSTS_PAGE_SIZE = 20;
type SocialListProfile = Pick<UserProfile, "id" | "name" | "avatar" | "verified" | "online" | "occupation" | "location" | "compatibility">;

function normalizeSocialMode(value?: string): SocialMode {
  if (value === "following" || value === "posts" || value === "matches") {
    return value;
  }

  return "followers";
}

function matchSummaryToSocialProfile(match: LiveMatchSummary): SocialListProfile {
  return {
    id: match.id,
    name: match.name,
    avatar: match.avatar,
    verified: match.verified,
    online: match.online,
    occupation: "Match",
    location: "",
    compatibility: match.compatibility,
  };
}

export default function SocialListScreen() {
  const { topInset } = useMobileLayout();
  const params = useLocalSearchParams<{ mode?: string | string[]; type?: string | string[]; userId?: string | string[] }>();
  const requestedMode = (firstParam(params.mode) ?? firstParam(params.type))?.toLowerCase();
  const requestedUserId = firstParam(params.userId);
  const mode = normalizeSocialMode(requestedMode);
  const relationshipMode: RelationshipMode = mode === "following" ? "following" : "followers";
  const { colors } = useTheme();
  const { currentUser, profiles, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const { dataSourceMode, authUserId } = useAppAccess();
  const queryClient = useQueryClient();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const [followingIds, setFollowingIds] = useState<Set<string>>(() => new Set());
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [pendingFollowProfileIds, setPendingFollowProfileIds] = useState<Set<string>>(() => new Set());
  const { begin: beginMessageAction, busy: isMessageActionPending } = useMessageAction(
    isLiveMode ? authUserId ?? "" : liveCurrentUserId, JSON.stringify([dataSourceMode, liveCurrentUserId, requestedUserId, mode]),
  );
  const [livePosts, setLivePosts] = useState<LiveFeedPost[]>([]);
  const [isLoadingMorePosts, setIsLoadingMorePosts] = useState(false);
  const [hasMoreLivePosts, setHasMoreLivePosts] = useState(true);
  const [postsPaginationError, setPostsPaginationError] = useState(false);
  const [loadedPostsScope, setLoadedPostsScope] = useState("");
  const postsFocused = useIsFocused();
  const translationRuntime = useMemberTranslation();
  const translationPreferencesQuery = useQuery({
    queryKey: queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode),
    queryFn: () => fetchLiveUserPreferences(liveCurrentUserId),
    enabled: Boolean(translationRuntime) && isLiveMode && mode === "posts" && postsFocused && !isCurrentUserLoading && !isCurrentUserError
      && isSameLiveUserId(authUserId, liveCurrentUserId) && isSupabaseAuthEnabled() && !getApiBaseUrl(),
    staleTime: 10_000,
    retry: false,
  });
  const paginationAttempt = useRef<object | null>(null);
  const followAccount = useSettingsAccount(liveCurrentUserId, JSON.stringify([authUserId, dataSourceMode, requestedUserId, mode, postsFocused]));
  const followAttempts = useRef(new Map<string, object>());
  const publicProfiles = useMemo(() => profiles.filter(isPublicProfile), [profiles]);
  const localOwnerProfile = useMemo(
    () => requestedUserId
      ? [currentUser, ...profiles].find((profile) => isSameLiveUserId(profile.id, requestedUserId))
      : currentUser,
    [currentUser, profiles, requestedUserId],
  );
  const liveOwnerProfileQuery = useQuery({
    queryKey: queryKeys.profiles.detail(requestedUserId ?? ""),
    queryFn: () => fetchLiveProfile(requestedUserId ?? ""),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(requestedUserId) && !localOwnerProfile,
    staleTime: 30_000,
    retry: false,
  });
  const ownerProfile = liveOwnerProfileQuery.data ?? localOwnerProfile;
  const liveOwnerProfileId = isLiveMode && isCurrentUserLoading ? "" : ownerProfile ? toLiveUserId(ownerProfile.id) : "";
  const socialProfilesQuery = useQuery({
    queryKey: queryKeys.profiles.social(liveOwnerProfileId, relationshipMode),
    queryFn: () => fetchLiveSocialProfiles(liveOwnerProfileId, relationshipMode),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveOwnerProfileId) && (mode === "followers" || mode === "following"),
    staleTime: 30_000,
  });
  const livePostsQuery = useQuery({
    queryKey: [...queryKeys.feed.account(liveCurrentUserId), "owner", liveOwnerProfileId, SOCIAL_POSTS_PAGE_SIZE],
    queryFn: () => fetchLiveFeedPosts({ authorId: liveOwnerProfileId, limit: SOCIAL_POSTS_PAGE_SIZE, offset: 0 }),
    enabled: isLiveMode && !isCurrentUserLoading && mode === "posts" && Boolean(liveCurrentUserId) && Boolean(liveOwnerProfileId),
    staleTime: 30_000,
  });
  const localDraftPostsQuery = useQuery<Post[]>({
    queryKey: queryKeys.feed.localDrafts,
    queryFn: fetchLocalFeedPosts,
    enabled: dataSourceMode !== "live" && mode === "posts",
    initialData: [],
    refetchOnMount: "always",
  });
  const liveFollowingQuery = useQuery({
    queryKey: queryKeys.profiles.social(liveCurrentUserId, "following"),
    queryFn: () => fetchLiveSocialProfiles(liveCurrentUserId, "following"),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
  });
  const postsScope = JSON.stringify([authUserId, dataSourceMode, liveCurrentUserId, liveOwnerProfileId, mode, livePostsQuery.dataUpdatedAt]);
  const postsAccount = useSettingsAccount(liveCurrentUserId, JSON.stringify([postsScope, postsFocused]));
  const liveMatchesQuery = useQuery({
    queryKey: queryKeys.messages.matches(liveCurrentUserId),
    queryFn: () => fetchLiveMatches(liveCurrentUserId),
    enabled: isLiveMode && !isCurrentUserLoading && mode === "matches" && Boolean(liveCurrentUserId),
    staleTime: 30_000,
  });
  const localFollowsQuery = useQuery({
    queryKey: queryKeys.profiles.localFollows(liveCurrentUserId),
    queryFn: () => fetchLocalFollowIds(liveCurrentUserId),
    enabled: dataSourceMode !== "live",
    refetchOnMount: "always",
  });
  const fallbackProfiles = useMemo(
    () => ownerProfile
      ? publicProfiles.filter((profile) => !isSameLiveUserId(profile.id, ownerProfile.id))
      : [],
    [ownerProfile, publicProfiles]
  );
  const localFollowingProfiles = useMemo(
    () => publicProfiles.filter((profile) => followingIds.has(toLiveUserId(profile.id))),
    [followingIds, publicProfiles],
  );
  const fallbackFollowingProfiles = useMemo(() => {
    if (!ownerProfile) {
      return [];
    }

    return isSameLiveUserId(ownerProfile.id, currentUser.id) || isSameLiveUserId(ownerProfile.id, liveCurrentUserId)
      ? localFollowingProfiles
      : publicProfiles.filter((profile) => !isSameLiveUserId(profile.id, ownerProfile.id)).slice(0, 3);
  }, [currentUser.id, liveCurrentUserId, localFollowingProfiles, ownerProfile, publicProfiles]);
  const matchProfiles = useMemo(
    () => ownerProfile
      ? publicProfiles
        .filter((profile) => !isSameLiveUserId(profile.id, ownerProfile.id))
        .sort((left, right) => right.compatibility - left.compatibility)
        .slice(0, 20)
      : [],
    [ownerProfile, publicProfiles],
  );
  const liveOwnerPosts = useMemo(
    () => loadedPostsScope === postsScope ? livePosts.filter((post) => isSameLiveUserId(post.authorId, liveOwnerProfileId)) : [],
    [liveOwnerProfileId, livePosts, loadedPostsScope, postsScope],
  );
  const localOwnerPosts = useMemo(
    () => ownerProfile
      ? (localDraftPostsQuery.data ?? []).filter((post) => isSameLiveUserId(post.userId, ownerProfile.id))
      : [],
    [localDraftPostsQuery.data, ownerProfile],
  );
  const visibleProfiles: SocialListProfile[] = mode === "matches"
    ? dataSourceMode === "live"
      ? (liveMatchesQuery.data ?? []).map(matchSummaryToSocialProfile)
      : matchProfiles
    : dataSourceMode === "live"
      ? socialProfilesQuery.data ?? []
      : mode === "following"
        ? fallbackFollowingProfiles
        : fallbackProfiles;
  const accessibleLivePosts = useVisiblePosts(liveOwnerPosts);
  const visiblePosts = dataSourceMode === "live" ? accessibleLivePosts : localOwnerPosts;
  const isPostTranslationAccessible = (post: Post | LiveFeedPost) => isLiveMode && mode === "posts" && postsFocused
    && postsAccount.isCurrent() && loadedPostsScope === postsScope && !isCurrentUserLoading && !isCurrentUserError
    && isSameLiveUserId(authUserId, liveCurrentUserId) && "caption" in post && !post.isSynthetic
    && livePostsQuery.isSuccess && !livePostsQuery.isFetching && !isLoadingMorePosts && !postsPaginationError
    && translationPreferencesQuery.isSuccess && !translationPreferencesQuery.isFetching
    && isSameLiveUserId(post.authorId, liveOwnerProfileId) && liveOwnerPosts.includes(post)
    && !isProfileHiddenOrBlocked(post.authorId, translationPreferencesQuery.data?.hiddenProfileIds ?? [], translationPreferencesQuery.data?.blockedProfileIds ?? []);
  const isProfilesLoading = dataSourceMode === "live" && (mode === "matches" ? liveMatchesQuery.isLoading : socialProfilesQuery.isLoading);
  const isProfilesError = dataSourceMode === "live" && (mode === "matches" ? liveMatchesQuery.isError : socialProfilesQuery.isError);
  const title = mode === "posts" ? "Posts" : mode === "matches" ? "Matches" : mode === "followers" ? "Followers" : "Following";
  const ownerName = ownerProfile?.name ?? "Profile";

  useEffect(() => {
    paginationAttempt.current = null;
    setIsLoadingMorePosts(false);
    setPostsPaginationError(false);
  }, [postsAccount]);

  useEffect(() => {
    setLoadedPostsScope(postsScope);
    if (dataSourceMode !== "live" || mode !== "posts") {
      setLivePosts([]);
      setHasMoreLivePosts(true);
      return;
    }

    const firstPage = livePostsQuery.data ?? [];
    setLivePosts(firstPage);
    setHasMoreLivePosts(firstPage.length >= SOCIAL_POSTS_PAGE_SIZE);
  }, [dataSourceMode, livePostsQuery.data, mode, postsScope]);

  const loadMoreLivePosts = useCallback((retry = false) => {
    if (dataSourceMode !== "live" || mode !== "posts" || !postsFocused || !postsAccount.isCurrent() || paginationAttempt.current || isLoadingMorePosts || (postsPaginationError && !retry) || !hasMoreLivePosts || livePostsQuery.isLoading || livePostsQuery.isError || !liveCurrentUserId || !liveOwnerProfileId) {
      return;
    }

    const attempt = {};
    paginationAttempt.current = attempt;
    const isCurrent = () => postsAccount.isCurrent() && paginationAttempt.current === attempt;
    setIsLoadingMorePosts(true);
    setPostsPaginationError(false);
    void fetchLiveFeedPosts({ authorId: liveOwnerProfileId, limit: SOCIAL_POSTS_PAGE_SIZE, offset: livePosts.length })
      .then((nextPosts) => {
        if (!isCurrent()) return;
        setLivePosts((previous) => {
          if (!postsAccount.isCurrent()) return previous;
          const existingIds = new Set(previous.map((post) => post.id));
          const uniquePosts = nextPosts.filter((post) => !existingIds.has(post.id));
          return [...previous, ...uniquePosts];
        });
        setHasMoreLivePosts(nextPosts.length >= SOCIAL_POSTS_PAGE_SIZE);
      })
      .catch(() => { if (isCurrent()) setPostsPaginationError(true); })
      .finally(() => {
        if (!isCurrent()) return;
        paginationAttempt.current = null;
        setIsLoadingMorePosts(false);
      });
  }, [dataSourceMode, hasMoreLivePosts, isLoadingMorePosts, liveCurrentUserId, liveOwnerProfileId, livePosts.length, livePostsQuery.isError, livePostsQuery.isLoading, mode, postsAccount, postsFocused, postsPaginationError]);

  const handleContentScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (mode !== "posts") {
      return;
    }

    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const distanceFromBottom = contentSize.height - (contentOffset.y + layoutMeasurement.height);
    if (distanceFromBottom < 280) {
      loadMoreLivePosts();
    }
  }, [loadMoreLivePosts, mode]);

  useEffect(() => {
    followAttempts.current.clear();
    setPendingFollowProfileIds(new Set());
    setFollowingIds(new Set());
    setActionNotice(null);
  }, [followAccount]);

  useEffect(() => {
    if (dataSourceMode === "live" || !localFollowsQuery.data) {
      return;
    }

    setFollowingIds(new Set(localFollowsQuery.data.map(toLiveUserId)));
  }, [dataSourceMode, localFollowsQuery.data, followAccount]);

  useEffect(() => {
    if (dataSourceMode !== "live" || !liveFollowingQuery.data) {
      return;
    }

    setFollowingIds(new Set(liveFollowingQuery.data.map((profile) => toLiveUserId(profile.id))));
  }, [dataSourceMode, liveFollowingQuery.data, followAccount]);

  const setFollowingState = (profileId: string, following: boolean) => {
    const normalizedProfileId = toLiveUserId(profileId);
    setFollowingIds((previous) => {
      if (!followAccount.isCurrent()) return previous;
      const next = new Set(previous);
      if (following) {
        next.add(normalizedProfileId);
      } else {
        next.delete(normalizedProfileId);
      }
      return next;
    });
  };

  const isProfileFollowing = (profileId: string) => followingIds.has(toLiveUserId(profileId));

  const setFollowPending = (profileId: string, isPending: boolean) => {
    const normalizedProfileId = toLiveUserId(profileId);
    setPendingFollowProfileIds((previous) => {
      if (!followAccount.isCurrent()) return previous;
      const next = new Set(previous);
      if (isPending) {
        next.add(normalizedProfileId);
      } else {
        next.delete(normalizedProfileId);
      }
      return next;
    });
  };

  const handleFollowPress = async (profile: SocialListProfile, nextFollowingOverride?: boolean) => {
    const profileId = toLiveUserId(profile.id);
    if (!postsFocused || !followAccount.isCurrent() || followAttempts.current.has(profileId)) return;
    if (!liveCurrentUserId || isCurrentUserLoading || isCurrentUserError) {
      setActionNotice("Wait for your profile to finish loading before following.");
      return;
    }
    if (isSameLiveUserId(profile.id, liveCurrentUserId)) return;
    const attempt = {};
    followAttempts.current.set(profileId, attempt);
    const isCurrent = () => followAccount.isCurrent() && followAttempts.current.get(profileId) === attempt;

    const nextFollowing = nextFollowingOverride ?? !isProfileFollowing(profile.id);
    setFollowPending(profile.id, true);
    setFollowingState(profile.id, nextFollowing);
    setActionNotice(nextFollowing ? `Following ${profile.name}` : `Unfollowed ${profile.name}`);

    try {
      if (dataSourceMode !== "live") {
        const nextFollowIds = await saveLocalFollowState(liveCurrentUserId, profile.id, nextFollowing);
        if (!isCurrent()) return;
        queryClient.setQueryData(queryKeys.profiles.localFollows(liveCurrentUserId), nextFollowIds);
        return;
      }

      const syncedFollowing = await followLiveProfile(profile.id, liveCurrentUserId, nextFollowing, isCurrent);
      if (!isCurrent()) return;
      setFollowingState(profile.id, syncedFollowing);
      setActionNotice(syncedFollowing ? `Following ${profile.name}` : `Unfollowed ${profile.name}`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.social(liveCurrentUserId, "following") });
      void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.social(toLiveUserId(profile.id), "followers") });
      void queryClient.invalidateQueries({ queryKey: queryKeys.feed.account(liveCurrentUserId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.feed.details(liveCurrentUserId) });
    } catch {
      if (!isCurrent()) return;
      setFollowingState(profile.id, !nextFollowing);
      setActionNotice(dataSourceMode === "live" ? "Could not sync follow. Try again." : "Could not save follow.");
    } finally {
      if (isCurrent()) {
        followAttempts.current.delete(profileId);
        setFollowPending(profile.id, false);
      }
    }
  };

  const handleMessagePress = async (profile: SocialListProfile) => {
    if (isMessageActionPending) {
      return;
    }
    if (dataSourceMode !== "live") {
      openChat({ userId: profile.id, userName: profile.name });
      return;
    }
    if (!liveCurrentUserId || isCurrentUserLoading || isCurrentUserError) {
      setActionNotice("Wait for your profile to finish loading before messaging.");
      return;
    }

    const attempt = beginMessageAction();
    if (!attempt) return;
    try {
      const result = await startLiveConversationOrCreateMessageRequest(profile.id, liveCurrentUserId, attempt.isCurrent);
      if (!attempt.isCurrent()) return;
      if (result.mode === "conversation") {
        openChat({ userId: profile.id, userName: profile.name });
        return;
      }
      setActionNotice(result.request.status === "pending"
        ? `Message request sent to ${profile.name}.`
        : result.request.status === "accepted"
          ? `You can message ${profile.name} now.`
          : `${profile.name} declined this message request.`);
    } catch (error) {
      if (attempt.isCurrent()) setActionNotice(error instanceof Error ? error.message : "Could not start messaging.");
    } finally {
      attempt.finish();
    }
  };

  if (usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="profile" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  if (!ownerProfile && isLiveMode && liveOwnerProfileQuery.isLoading) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={[styles.header, { paddingTop: topInset + 16, borderBottomColor: colors.border }]}>
          <TouchableOpacity testID="social-list-loading-back" accessibilityRole="button" accessibilityLabel="Go back" style={[styles.iconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/profile")}>
            <BackIcon size={20} color={colors.foreground} />
          </TouchableOpacity>
          <View style={styles.headerTextBlock}>
            <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Loading profile...</Text>
          </View>
          <View style={styles.iconButtonPlaceholder} />
        </View>
        <View style={[styles.missingState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Loading profile...</Text>
        </View>
        <AppBottomNav active="profile" />
      </View>
    );
  }

  if (!ownerProfile) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={[styles.header, { paddingTop: topInset + 16, borderBottomColor: colors.border }]}>
          <TouchableOpacity testID="social-list-missing-back-icon" accessibilityRole="button" accessibilityLabel="Go back" style={[styles.iconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/profile")}>
            <BackIcon size={20} color={colors.foreground} />
          </TouchableOpacity>
          <View style={styles.headerTextBlock}>
            <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Profile not found</Text>
          </View>
          <View style={styles.iconButtonPlaceholder} />
        </View>
        <View style={[styles.missingState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Profile not found</Text>
          <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>This social list belongs to a profile that may have been removed.</Text>
          <TouchableOpacity testID="social-list-missing-back-profile" accessibilityRole="button" accessibilityLabel="Back to profile" style={[styles.missingButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/profile")}>
            <Text style={[styles.missingButtonText, { color: colors.primaryButtonText }]}>Back to Profile</Text>
          </TouchableOpacity>
        </View>
        <AppBottomNav active="profile" />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: topInset + 16, borderBottomColor: colors.border }]}>
        <TouchableOpacity testID="social-list-back" accessibilityRole="button" accessibilityLabel="Go back" style={[styles.iconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/profile")}>
          <BackIcon size={20} color={colors.foreground} />
        </TouchableOpacity>
        <View style={styles.headerTextBlock}>
          <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{ownerName}</Text>
        </View>
        <TouchableOpacity testID="social-list-search" accessibilityRole="button" accessibilityLabel="Search people" style={[styles.iconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => router.push({ pathname: "/search", params: { filter: "accounts" } })}>
          <Search size={19} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} onScroll={handleContentScroll} scrollEventThrottle={200}>
        {actionNotice ? (
          <View style={[styles.noticeCard, { backgroundColor: colors.primary + "14", borderColor: colors.primary + "33" }]}>
            <Text style={[styles.noticeText, { color: colors.primary }]} numberOfLines={2}>{actionNotice}</Text>
          </View>
        ) : null}

        {mode !== "posts" && isProfilesLoading ? (
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Loading {title.toLowerCase()}...</Text>
          </View>
        ) : null}

        {mode === "posts" && dataSourceMode === "live" && livePostsQuery.isLoading ? (
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Loading posts...</Text>
          </View>
        ) : null}

        {mode !== "posts" && isProfilesError ? (
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Could not load {title.toLowerCase()}</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>Check the connection and try again.</Text>
          </View>
        ) : null}

        {mode === "posts" && dataSourceMode === "live" && livePostsQuery.isError ? (
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Could not load posts</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>Check the connection and try again.</Text>
          </View>
        ) : null}

        {mode === "posts" && !livePostsQuery.isLoading && !livePostsQuery.isError && visiblePosts.length === 0 ? (
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No posts yet</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>Posts from this profile will show here.</Text>
          </View>
        ) : null}

        {mode !== "posts" && !isProfilesLoading && !isProfilesError && visibleProfiles.length === 0 ? (
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No {title.toLowerCase()} yet</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]} numberOfLines={2}>
              {mode === "matches" ? "Compatible profiles will show here." : mode === "followers" ? "People who follow this profile will show here." : "Profiles followed from this account will show here."}
            </Text>
          </View>
        ) : null}

        {mode === "posts" ? visiblePosts.map((post) => (
            <PostRow key={JSON.stringify([postsScope, post.id])} post={post} colors={colors}
              translation={{ memberId: authUserId ?? "", eligible: isLiveMode && "caption" in post && !post.isSynthetic, isAccessible: () => isPostTranslationAccessible(post) }} />
        )) : visibleProfiles.map((profile) => {
          const isFollowPending = pendingFollowProfileIds.has(toLiveUserId(profile.id));
          const isMessagePending = isMessageActionPending;
          return (
          <View key={profile.id} testID={`social-row-${profile.id}`} style={[styles.row, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <TouchableOpacity
              testID={`social-open-${profile.id}`}
              accessibilityRole="button"
              accessibilityLabel={`Open ${profile.name} profile`}
              style={styles.profileOpenButton}
              activeOpacity={0.78}
              onPress={() => router.push({ pathname: "/user-profile", params: { userId: profile.id, source: mode } })}
            >
              <Avatar uri={profile.avatar} name={profile.name} style={[styles.avatar, { backgroundColor: colors.secondary }]} />
              <View style={styles.profileText}>
                <View style={styles.nameRow}>
                  <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={2}>{profile.name}</Text>
                  {profile.verified ? <BadgeCheck size={14} color={colors.info} /> : null}
                </View>
                {(profile.occupation ?? "").trim() || (profile.location ?? "").trim() ? (
                  <Text style={[styles.meta, { color: colors.mutedForeground }]} numberOfLines={2}>
                    {(profile.occupation ?? "").trim() ? profile.occupation : null}
                    {(profile.occupation ?? "").trim() && (profile.location ?? "").trim() ? " - " : null}
                    {(profile.location ?? "").trim() ? profile.location : null}
                  </Text>
                ) : null}
              </View>
            </TouchableOpacity>
            {mode === "followers" ? (
              <View style={styles.followingActions}>
                <TouchableOpacity
                  testID={`social-follow-${profile.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${isProfileFollowing(profile.id) ? "Unfollow" : "Follow"} ${profile.name}`}
                  accessibilityState={{ disabled: isFollowPending, busy: isFollowPending }}
                  aria-disabled={isFollowPending}
                  style={[styles.followButton, { backgroundColor: isProfileFollowing(profile.id) ? colors.success : colors.primary }, isFollowPending && styles.disabledAction]}
                  activeOpacity={isFollowPending ? 1 : 0.75}
                  disabled={isFollowPending}
                  onPress={(event) => {
                    event.stopPropagation();
                    void handleFollowPress(profile);
                  }}
                >
                  {isProfileFollowing(profile.id) ? <Check size={15} color={colors.primaryButtonText} /> : <UserPlus size={15} color={colors.primaryButtonText} />}
                </TouchableOpacity>
                <TouchableOpacity
                  testID={`social-message-${profile.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Message ${profile.name}`}
                  accessibilityState={{ disabled: isMessagePending, busy: isMessagePending }}
                  aria-disabled={isMessagePending}
                  style={[styles.followButton, { backgroundColor: colors.secondary }, isMessagePending && styles.disabledAction]}
                  activeOpacity={isMessagePending ? 1 : 0.75}
                  disabled={isMessagePending}
                  onPress={(event) => {
                    event.stopPropagation();
                    void handleMessagePress(profile);
                  }}
                >
                  <MessageCircle size={15} color={colors.primary} />
                </TouchableOpacity>
              </View>
            ) : mode === "following" ? (
              <View style={styles.followingActions}>
                <TouchableOpacity
                  testID={`social-unfollow-${profile.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Unfollow ${profile.name}`}
                  accessibilityState={{ disabled: isFollowPending, busy: isFollowPending }}
                  aria-disabled={isFollowPending}
                  style={[styles.unfollowButton, { backgroundColor: colors.card, borderColor: colors.cardBorder }, isFollowPending && styles.disabledAction]}
                  activeOpacity={isFollowPending ? 1 : 0.75}
                  disabled={isFollowPending}
                  onPress={(event) => {
                    event.stopPropagation();
                    void handleFollowPress(profile, false);
                  }}
                >
                  {isFollowPending ? <ActivityIndicator color={colors.primary} /> : <UserCheck size={18} color={colors.primary} />}
                </TouchableOpacity>
                <TouchableOpacity testID={`social-following-message-${profile.id}`} accessibilityRole="button" accessibilityLabel={`Message ${profile.name}`} accessibilityState={{ disabled: isMessagePending, busy: isMessagePending }} aria-disabled={isMessagePending} style={[styles.followButton, { backgroundColor: colors.secondary }, isMessagePending && styles.disabledAction]} activeOpacity={isMessagePending ? 1 : 0.75} disabled={isMessagePending} onPress={(event) => { event.stopPropagation(); void handleMessagePress(profile); }}>
                  <MessageCircle size={15} color={colors.primary} />
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.followingActions}>
                {profile.compatibility > 0 ? (
                  <View style={[styles.matchPill, { backgroundColor: colors.accent + "18" }]}>
                    <Heart size={13} color={colors.accent} />
                    <Text style={[styles.matchPillText, { color: colors.accent }]}>{profile.compatibility}%</Text>
                  </View>
                ) : null}
                <TouchableOpacity testID={`social-message-${profile.id}`} accessibilityRole="button" accessibilityLabel={`Message ${profile.name}`} accessibilityState={{ disabled: isMessagePending, busy: isMessagePending }} aria-disabled={isMessagePending} style={[styles.followButton, { backgroundColor: colors.secondary }, isMessagePending && styles.disabledAction]} activeOpacity={isMessagePending ? 1 : 0.75} disabled={isMessagePending} onPress={(event) => { event.stopPropagation(); void handleMessagePress(profile); }}>
                  <MessageCircle size={15} color={colors.primary} />
                </TouchableOpacity>
              </View>
            )}
          </View>
          );
        })}
        {mode === "posts" && dataSourceMode === "live" && visiblePosts.length > 0 ? (
          <View style={[styles.postsFooter, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.postsFooterText, { color: colors.mutedForeground }]}>
              {isLoadingMorePosts ? "Loading more posts..." : postsPaginationError ? "Could not load posts" : hasMoreLivePosts ? "Scroll for more posts" : "All posts loaded"}
            </Text>
            {postsPaginationError ? <TouchableOpacity testID="social-posts-retry" accessibilityRole="button" accessibilityLabel="Retry" style={styles.missingButton} onPress={() => loadMoreLivePosts(true)}>
              <Text style={[styles.missingButtonText, { color: colors.primary }]}>Retry</Text>
            </TouchableOpacity> : null}
          </View>
        ) : null}
      </ScrollView>

      <AppBottomNav active="profile" />
    </View>
  );
}

function PostRow({ post, colors, translation }: {
  post: Post | LiveFeedPost;
  colors: ReturnType<typeof useTheme>["colors"];
  translation: Pick<React.ComponentProps<typeof MemberTranslationField>, "memberId" | "eligible" | "isAccessible">;
}) {
  const isLivePost = "caption" in post;
  const postId = post.id;
  const body = isLivePost ? post.caption : post.content;
  const media = isLivePost ? post.mediaUrl : post.media;
  const likes = post.likes;
  const comments = post.comments;
  const meta = isLivePost
    ? formatAppDate(post.createdAt)
    : post.timeAgo;

  return <MemberTranslationField {...translation} kind="post" id={post.id}
    parentId={isLivePost ? post.authorId : undefined} field="body" original={body}
    eligible={translation.eligible && isLivePost && !post.isSynthetic}>
    {(text) => (
    <TouchableOpacity
      testID={`social-post-${postId}`}
      accessibilityRole="button"
      accessibilityLabel="Open social post"
      style={[styles.postRow, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
      activeOpacity={0.78}
      onPress={() => router.push({ pathname: "/post-detail", params: { postId } })}
    >
      {media ? (
        <PostImage uri={media} style={[styles.postThumb, { backgroundColor: colors.secondary }]} contentFit="cover" />
      ) : (
        <View style={[styles.postThumb, styles.postThumbFallback, { backgroundColor: colors.secondary }]}>
          <FileText size={21} color={colors.primary} />
        </View>
      )}
      <View style={styles.postTextBlock}>
        <Text translate={false} style={[styles.postText, { color: colors.foreground }]} numberOfLines={3}>{text}</Text>
        <View style={styles.postMetaRow}>
          <Text style={[styles.postMeta, { color: colors.mutedForeground }]}>{meta}</Text>
          <View style={styles.postMetric}>
            <Heart size={12} color={colors.accent} />
            <Text style={[styles.postMeta, { color: colors.mutedForeground }]}>{likes}</Text>
          </View>
          <Text style={[styles.postMeta, { color: colors.mutedForeground }]}>{comments} comments</Text>
        </View>
      </View>
    </TouchableOpacity>
    )}
  </MemberTranslationField>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  iconButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  headerTextBlock: { flex: 1 },
  iconButtonPlaceholder: { width: 44, height: 44 },
  title: { fontSize: 20, fontWeight: "800" as const },
  subtitle: { fontSize: 12, marginTop: 2 },
  content: { padding: 14, paddingBottom: 112, gap: 10 },
  noticeCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 10 },
  noticeText: { fontSize: 12, fontWeight: "700" as const },
  emptyState: { borderWidth: 1, borderRadius: 8, padding: 16, gap: 5 },
  missingState: { borderWidth: 1, borderRadius: 8, padding: 18, gap: 8, margin: 16 },
  emptyTitle: { fontSize: 14, fontWeight: "700" as const },
  emptyText: { fontSize: 12, lineHeight: 17 },
  missingButton: { alignSelf: "flex-start", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9, minHeight: 44, marginTop: 4 },
  missingButtonText: { fontSize: 12, fontWeight: "700" as const },
  row: { borderWidth: 1, borderRadius: 8, padding: 11, flexDirection: "row", alignItems: "center", gap: 11 },
  profileOpenButton: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 11 },
  postRow: { borderWidth: 1, borderRadius: 8, padding: 11, flexDirection: "row", alignItems: "center", gap: 11 },
  postThumb: { width: 64, height: 64, borderRadius: 16 },
  postThumbFallback: { alignItems: "center", justifyContent: "center" },
  postTextBlock: { flex: 1, minWidth: 0, gap: 7 },
  postText: { fontSize: 13, lineHeight: 18, fontWeight: "700" as const },
  postMetaRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  postMetric: { flexDirection: "row", alignItems: "center", gap: 3 },
  postMeta: { fontSize: 12, fontWeight: "700" as const },
  postsFooter: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 12, alignItems: "center" },
  postsFooterText: { fontSize: 12, fontWeight: "700" as const },
  avatar: { width: 50, height: 50, borderRadius: 25 },
  profileText: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  name: { fontSize: 15, fontWeight: "700" as const, flexShrink: 1 },
  meta: { fontSize: 12, marginTop: 3 },
  followingActions: { flexDirection: "row", alignItems: "center", gap: 7 },
  matchPill: { minHeight: 44, borderRadius: 22, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", gap: 4 },
  matchPillText: { fontSize: 12, fontWeight: "700" as const },
  followButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  unfollowButton: { width: 44, height: 44, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  disabledAction: { opacity: 0.55 },
});

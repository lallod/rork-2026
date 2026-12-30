import PostImage from "@/components/PostImage";
import { usePostAccessIds, useVisiblePosts } from "@/lib/feed/usePostAccess";
import React, { useCallback, useState, useRef, useEffect } from "react";
import { View, StyleSheet, ScrollView, Platform, Animated, Modal, AppState, useWindowDimensions } from "react-native";
import { useIsFocused } from "expo-router/react-navigation";
import { LocalizedTouchableOpacity as TouchableOpacity, LocalizedText as Text } from "@/components/LocalizedText";
import * as Haptics from "@/lib/ui/haptics";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { Image } from "expo-image";
import { BadgeCheck, Crown, Grid3x3, Bookmark, Heart, Menu, Plus, UserPlus, Calendar, ChevronRight, MapPin, Search, GraduationCap, FileText, BriefcaseBusiness, RefreshCw, AlertCircle, Languages, X } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import Avatar from "@/components/Avatar";
import { fetchLiveMembership } from "@/lib/api/membership";
import { fetchSyntheticUserActivityIds } from "@/lib/api/syntheticInteractions";
import { fetchLiveFeedPosts, fetchLiveOwnPostCount, fetchLiveSavedItems, LiveSavedItem, type LiveFeedPost } from "@/lib/api/social";
import { MemberTranslationField } from "@/components/translation/MemberTranslationField";
import { SyntheticEventTranslation } from "@/components/translation/SyntheticEventTranslation";
import { QuestionTextTranslation } from "@/components/translation/QuestionTextTranslation";
import { useMemberTranslation } from "@/contexts/MemberTranslationContext";
import { memberFieldInput } from "@/lib/translation/memberTranslationField";
import { fetchLiveUserPreferences } from "@/lib/api/settings";
import { getApiBaseUrl } from "@/lib/api/client";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { isProfileHiddenOrBlocked } from "@/lib/safety/profileVisibility";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { fetchLiveSocialProfiles } from "@/lib/api/profiles";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalMembership } from "@/lib/membership/localMembership";
import { fetchLocalSavedItems } from "@/lib/social/localSaved";
import LocalSavedFeedback from "@/components/LocalSavedFeedback";
import { fetchLocalFeedPosts } from "@/lib/feed/localFeed";
import { fetchLocalPostLikes } from "@/lib/feed/localLikes";
import { fetchLocalFollowIds } from "@/lib/social/localFollows";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { fetchLocalEvents } from "@/lib/events/localEvents";
import LocalEventFeedback from "@/components/LocalEventFeedback";
import { fetchLocalEventVisibilityState } from "@/lib/events/localEventVisibilityState";
import { applyLocalEventVisibilityState, isPublicEventStatus } from "@/lib/events/publicEventVisibility";
import { useDirectStory } from "@/lib/stories/useDirectStory";
import StoryRecoveryNotice from "@/components/StoryRecoveryNotice";
import { hasActivePaidMembership } from "@/lib/social/datingLimits";
import { CHILDREN_LABELS, LOOKING_FOR_LABELS, RELIGIOUS_LABELS, TONGUE_LABELS, formatProfileChoiceList } from "@/lib/profile/profileDisplay";

const USE_NATIVE_DRIVER = Platform.OS !== "web";
const GRID_GAP = 2;
const GRID_COLS = 3;
const PROFILE_FEED_PAGE_SIZE = 20;

type TabKey = "grid" | "saved" | "liked";
type ProfilePostPreview = { id: string; content: string; media?: string; userName?: string; sourcePost?: LiveFeedPost };
type PreviewTranslation = { memberId: string; eligible: boolean; isAccessible: () => boolean };

function ProfileGridPost({ post, index, size, translation }: {
  post: ProfilePostPreview; index: number; size: number; translation: PreviewTranslation;
}) {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const runtime = useMemberTranslation();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [mediaAttempt, setMediaAttempt] = useState(0);
  const [failedMediaKey, setFailedMediaKey] = useState<string | null>(null);
  const mediaKey = JSON.stringify([post.media, mediaAttempt]);
  const mediaFailed = failedMediaKey === mediaKey;
  const source = { kind: "post" as const, id: post.id, field: "body", original: post.content,
    parentId: post.sourcePost?.authorId, ...translation };
  const canPreview = !post.media && Boolean(runtime) && isSupabaseAuthEnabled() && !getApiBaseUrl()
    && runtime?.session.getScope()?.memberId === translation.memberId
    && translation.isAccessible() && Boolean(memberFieldInput(source, language));
  useEffect(() => { if (!canPreview) setPreviewOpen(false); }, [canPreview]);
  const openPost = () => router.push({ pathname: "/post-detail", params: { postId: post.id, source: "profile-grid" } });
  return <View style={{ width: size, height: size }}>
    <TouchableOpacity testID={`profile-post-${post.id}`} accessibilityRole="button"
      accessibilityLabel={`Open profile post ${index + 1}`} activeOpacity={0.85} onPress={openPost}>
      {post.media ? mediaFailed ? (
        <View style={[styles.gridMediaFailure, { width: size, height: size, backgroundColor: colors.secondary }]}>
          <AlertCircle size={22} color={colors.mutedForeground} />
          <Text style={[styles.gridMediaFailureText, { color: colors.foreground }]}>Media preview unavailable</Text>
        </View>
      ) : <PostImage key={mediaKey} uri={post.media} style={[styles.gridPhoto, { width: size, height: size, backgroundColor: colors.secondary }]}
        onError={() => setFailedMediaKey(mediaKey)} contentFit="cover" transition={Platform.OS === "web" ? 0 : 200} />
        : <View style={[styles.gridPhoto, styles.textPostTile, canPreview && styles.translatableTile,
          { width: size, height: size, backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          {!canPreview && <FileText size={22} color={colors.primary} />}
          <Text translate={false} style={[styles.textPostPreview, { color: colors.foreground }]} numberOfLines={canPreview ? 2 : 4}>{post.content}</Text>
        </View>}
    </TouchableOpacity>
    {post.media && mediaFailed && <TouchableOpacity testID={`profile-post-retry-${post.id}`} accessibilityRole="button"
      accessibilityLabel="Try again" style={[styles.gridMediaRetry, { backgroundColor: colors.card }]}
      onPress={() => setMediaAttempt(attempt => attempt + 1)}>
      <RefreshCw size={16} color={colors.primary} />
      <Text style={[styles.gridMediaRetryText, { color: colors.primary }]}>Try again</Text>
    </TouchableOpacity>}
    {canPreview && <TouchableOpacity testID={`profile-post-preview-${post.id}`} accessibilityRole="button" accessibilityLabel="Translate text"
      style={styles.gridTranslationAction} onPress={() => setPreviewOpen(true)}><Languages size={18} color={colors.primary} /></TouchableOpacity>}
    <Modal visible={previewOpen && canPreview} transparent animationType="none" onRequestClose={() => setPreviewOpen(false)}>
      <View style={styles.previewBackdrop}>
        <View testID={`profile-post-translation-preview-${post.id}`} accessibilityViewIsModal style={[styles.previewPanel, { backgroundColor: colors.card }]}>
          <View style={styles.previewHeader}>
            <Text accessibilityRole="header" style={[styles.savedTitle, { color: colors.foreground }]}>Post</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={() => setPreviewOpen(false)} style={styles.previewClose}>
              <X size={20} color={colors.foreground} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.previewBody}>
            {previewOpen && canPreview && <MemberTranslationField {...source}>
              {(text) => <Text translate={false} selectable style={[styles.previewText, { color: colors.foreground }]}>{text}</Text>}
            </MemberTranslationField>}
          </ScrollView>
        </View>
      </View>
    </Modal>
  </View>;
}

function ProfileSavedRow({ item, onOpen, translation, isOwnerAccessible }: {
  item: LiveSavedItem; onOpen: () => void; translation: PreviewTranslation; isOwnerAccessible?: (ownerId: string) => boolean;
}) {
  const { colors } = useTheme();
  const source = item.translationSource;
  const syntheticEvent = item.entityType === "event" && item.entityId.startsWith("ai:");
  const question = item.entityType === "question";
  const questionKind = item.entityId.startsWith("ai:") ? "synthetic-question" : "question";
  if (question) return <View style={[styles.savedRow, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
    <View style={[styles.savedIcon, { backgroundColor: colors.secondary }]}><Bookmark size={17} color={colors.primary} /></View>
    <View style={styles.savedTextBlock}>
      <QuestionTextTranslation {...translation} kind={questionKind} id={item.entityId} questionId={item.entityId}
        field="title" original={item.entityTitle ?? ""} previewMode="saved-title" isOwnerAccessible={isOwnerAccessible} compact>
        {title => <TouchableOpacity testID={`profile-saved-item-question-${item.entityId}`} accessibilityRole="button"
          accessibilityLabel={`Open saved question: ${item.entityTitle ?? "Question"}`} style={{ minHeight: 48, justifyContent: "center" }}
          activeOpacity={0.78} onPress={onOpen}>
          <Text translate={false} style={[styles.savedTitle, { color: colors.foreground }]} numberOfLines={1}>{title}</Text>
        </TouchableOpacity>}
      </QuestionTextTranslation>
      {questionKind === "question" && item.entityMetaIsOriginal ? <QuestionTextTranslation {...translation}
        kind="question" id={item.entityId} questionId={item.entityId} field="body" original={item.entityMeta ?? ""}
        previewMode="saved-body" isOwnerAccessible={isOwnerAccessible} compact>
        {body => <Text translate={false} style={[styles.savedMeta, { color: colors.mutedForeground }]} numberOfLines={1}>{body}</Text>}
      </QuestionTextTranslation> : <Text style={[styles.savedMeta, { color: colors.mutedForeground }]} numberOfLines={1}>{item.entityMeta ?? "Q&A"}</Text>}
    </View>
    <ChevronRight size={16} color={colors.mutedForeground} />
  </View>;
  const renderRow = (text?: string) => <TouchableOpacity testID={`profile-saved-item-${item.entityType}-${item.entityId}`} accessibilityRole="button"
    accessibilityLabel={`Open saved ${item.entityType}: ${item.entityTitle ?? "Saved item"}`} style={[styles.savedRow, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
    activeOpacity={0.78} onPress={onOpen}>
    <View style={[styles.savedIcon, { backgroundColor: colors.secondary }]}>
      {item.entityType === "event" ? <Calendar size={17} color={colors.primary} /> : item.entityType === "service" ? <MapPin size={17} color={colors.primary} />
        : item.entityType === "person" || item.entityType === "profile" ? <UserPlus size={17} color={colors.primary} /> : <Bookmark size={17} color={colors.primary} />}
    </View>
    <View style={styles.savedTextBlock}>
      <Text translate={source?.slot !== "title" && !(item.entityTitleIsOriginal ?? Boolean(item.entityTitle))}
        style={[styles.savedTitle, { color: colors.foreground }]} numberOfLines={1}>{source?.slot === "title" || syntheticEvent ? text ?? item.entityTitle : item.entityTitle ?? "Saved item"}</Text>
      <Text translate={source?.slot !== "meta" && !(item.entityMetaIsOriginal ?? Boolean(item.entityMeta && item.entityMeta !== item.entityType))}
        style={[styles.savedMeta, { color: colors.mutedForeground }]} numberOfLines={1}>{source?.slot === "meta" ? text : item.entityMeta ?? item.entityType}</Text>
    </View>
    <ChevronRight size={16} color={colors.mutedForeground} />
  </TouchableOpacity>;
  if (syntheticEvent) return <SyntheticEventTranslation {...translation} id={item.entityId} field="title"
    original={item.entityTitle ?? ""} previewMode="saved" isOwnerAccessible={isOwnerAccessible} compact>{renderRow}</SyntheticEventTranslation>;
  return source ? <MemberTranslationField {...source} {...translation} compact
    displayText={source.slot === "title" ? item.entityTitle : item.entityMeta}>{renderRow}</MemberTranslationField> : renderRow();
}

function ProfileLikedRow({ post, translation }: { post: ProfilePostPreview; translation: PreviewTranslation }) {
  const { colors } = useTheme();
  return <MemberTranslationField kind="post" id={post.id} parentId={post.sourcePost?.authorId} field="body" original={post.content} {...translation} compact>
    {(text) => <TouchableOpacity testID={`profile-liked-post-${post.id}`} accessibilityRole="button" accessibilityLabel={text.trim() ? `Open liked post by ${post.userName}: ${text}` : `Open liked post by ${post.userName}`}
      style={[styles.savedRow, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.78}
      onPress={() => router.push({ pathname: "/post-detail", params: { postId: post.id } })}>
      <View style={[styles.savedIcon, { backgroundColor: colors.accent + "14" }]}><Heart size={17} color={colors.accent} fill={colors.accent} /></View>
      <View style={styles.savedTextBlock}>
        <Text translate={false} style={[styles.savedTitle, { color: colors.foreground }]} numberOfLines={1}>{post.userName}</Text>
        <Text translate={false} style={[styles.savedMeta, { color: colors.mutedForeground }]} numberOfLines={1}>{text}</Text>
      </View>
      <ChevronRight size={16} color={colors.mutedForeground} />
    </TouchableOpacity>}
  </MemberTranslationField>;
}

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
  void isLiveMode;
  return item.entityId;
}

function isCoordinateLocationText(value: string) {
  return /^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(value.trim());
}

function visibleLocationText(value?: string) {
  const text = value?.trim() ?? "";
  return text && !isCoordinateLocationText(text) ? text : "";
}

function listText(value?: string[]) {
  return value?.filter(Boolean).join(", ") ?? "";
}

export default function ProfileScreen() {
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const { dataSourceMode, authUserId } = useAppAccess();
  const { t } = useLanguage();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<TabKey>("grid");
  const profileFocused = useIsFocused();
  const translationRuntime = useMemberTranslation();
  const translationScope = JSON.stringify([authUserId, dataSourceMode, liveCurrentUserId, activeTab, profileFocused]);
  const translationAccount = useSettingsAccount(liveCurrentUserId, translationScope);
  const translationPreferencesQuery = useQuery({
    queryKey: queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode),
    queryFn: () => fetchLiveUserPreferences(liveCurrentUserId),
    enabled: Boolean(translationRuntime) && isLiveMode && profileFocused && !isCurrentUserLoading && !isCurrentUserError
      && isSameLiveUserId(authUserId, liveCurrentUserId) && isSupabaseAuthEnabled() && !getApiBaseUrl(),
    staleTime: 10_000,
    retry: false,
  });
  const { openDirectStoryPicker, isCreatingStory, recovery } = useDirectStory(currentUser, liveCurrentUserId, queryClient);
  const [liveLikedPosts, setLiveLikedPosts] = useState<Awaited<ReturnType<typeof fetchLiveFeedPosts>>>([]);
  const [liveOwnPostsSource, setLiveOwnPostsSource] = useState<Awaited<ReturnType<typeof fetchLiveFeedPosts>>>([]);
  const [isLoadingMoreLikedPosts, setIsLoadingMoreLikedPosts] = useState(false);
  const [likedPaginationError, setLikedPaginationError] = useState(false);
  const [isLoadingMoreOwnPosts, setIsLoadingMoreOwnPosts] = useState(false);
  const [hasMoreLikedPosts, setHasMoreLikedPosts] = useState(true);
  const [hasMoreOwnPosts, setHasMoreOwnPosts] = useState(true);
  const [loadedLikedScope, setLoadedLikedScope] = useState("");
  const [loadedOwnScope, setLoadedOwnScope] = useState("");
  const likedAttempt = useRef<object | null>(null);
  const ownAttempt = useRef<object | null>(null);
  const savedItemsQuery = useQuery({
    queryKey: dataSourceMode === "live" ? queryKeys.saved.live(liveCurrentUserId) : queryKeys.saved.local(liveCurrentUserId),
    queryFn: ({ signal }) => dataSourceMode === "live" ? fetchLiveSavedItems(liveCurrentUserId) : fetchLocalSavedItems(liveCurrentUserId, signal),
    enabled: isLiveMode ? !isCurrentUserLoading && Boolean(liveCurrentUserId) : Boolean(liveCurrentUserId),
    retry: isLiveMode ? 1 : false,
    staleTime: 30_000,
    refetchOnMount: "always",
  });
  const refetchSavedItems = savedItemsQuery.refetch;
  useEffect(() => {
    if (!isLiveMode || !profileFocused || activeTab !== "saved" || isCurrentUserLoading || !liveCurrentUserId) return;
    // Tab screens stay mounted: cache staleness alone never refreshes removed AI items.
    const refresh = () => {
      if (AppState.currentState !== "active"
        || (Platform.OS === "web" && typeof document !== "undefined" && document.visibilityState !== "visible")) return;
      void refetchSavedItems({ cancelRefetch: false });
    };
    refresh();
    const timer = setInterval(refresh, 15_000);
    const subscription = AppState.addEventListener("change", refresh);
    if (Platform.OS === "web" && typeof document !== "undefined") document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      subscription.remove();
      if (Platform.OS === "web" && typeof document !== "undefined") document.removeEventListener("visibilitychange", refresh);
    };
  }, [isLiveMode, profileFocused, activeTab, isCurrentUserLoading, liveCurrentUserId, refetchSavedItems]);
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
    queryKey: [...queryKeys.feed.account(liveCurrentUserId), "liked", liveCurrentUserId, PROFILE_FEED_PAGE_SIZE],
    queryFn: () => fetchLiveFeedPosts({ likedOnly: true, limit: PROFILE_FEED_PAGE_SIZE, offset: 0 }),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
  });
  const likedSyntheticReadRequired = isLiveMode && isSupabaseAuthEnabled() && liveLikedPosts.some(post => post.isSynthetic);
  const likedSyntheticIdsQuery = useQuery({
    queryKey: [...queryKeys.feed.account(liveCurrentUserId), "liked-synthetic-ids"],
    queryFn: () => fetchSyntheticUserActivityIds("like", liveCurrentUserId, "post"),
    enabled: likedSyntheticReadRequired && profileFocused && activeTab === "liked" && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    retry: 1,
    staleTime: 15_000,
  });
  const refetchLikedSyntheticIds = likedSyntheticIdsQuery.refetch;
  useEffect(() => {
    if (!likedSyntheticReadRequired || !profileFocused || activeTab !== "liked" || isCurrentUserLoading || !liveCurrentUserId) return;
    // Revalidate AI visibility without replacing the expanded, paginated post list.
    const refresh = () => {
      if (AppState.currentState !== "active"
        || (Platform.OS === "web" && typeof document !== "undefined" && document.visibilityState !== "visible")) return;
      void refetchLikedSyntheticIds({ cancelRefetch: false });
    };
    refresh();
    const timer = setInterval(refresh, 15_000);
    const subscription = AppState.addEventListener("change", refresh);
    if (Platform.OS === "web" && typeof document !== "undefined") document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      subscription.remove();
      if (Platform.OS === "web" && typeof document !== "undefined") document.removeEventListener("visibilitychange", refresh);
    };
  }, [likedSyntheticReadRequired, profileFocused, activeTab, isCurrentUserLoading, liveCurrentUserId, refetchLikedSyntheticIds]);
  const liveOwnPostCountQuery = useQuery({
    queryKey: [...queryKeys.feed.account(liveCurrentUserId), "own-count"],
    queryFn: () => fetchLiveOwnPostCount(liveCurrentUserId),
    enabled: isLiveMode && isSupabaseAuthEnabled() && !isCurrentUserLoading && Boolean(liveCurrentUserId)
      && isSameLiveUserId(authUserId, liveCurrentUserId),
    staleTime: 30_000,
  });
  const liveOwnPostsQuery = useQuery({
    queryKey: [...queryKeys.feed.account(liveCurrentUserId), "author", liveCurrentUserId, PROFILE_FEED_PAGE_SIZE],
    queryFn: () => fetchLiveFeedPosts({ authorId: liveCurrentUserId, limit: PROFILE_FEED_PAGE_SIZE, offset: 0 }),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
  });
  const likedScope = JSON.stringify([authUserId, dataSourceMode, liveCurrentUserId, likedPostsQuery.dataUpdatedAt]);
  const ownScope = JSON.stringify([authUserId, dataSourceMode, liveCurrentUserId, liveOwnPostsQuery.dataUpdatedAt]);
  const ownGridReadState = !isLiveMode ? "ready" : liveOwnPostsQuery.isError ? "error"
    : liveOwnPostsQuery.isPending || loadedOwnScope !== ownScope ? "loading" : "ready";
  const savedReadState = !isLiveMode ? "ready" : savedItemsQuery.isError ? "error"
    : savedItemsQuery.isPending ? "loading" : "ready";
  const likedReadState = !isLiveMode ? "ready" : likedPostsQuery.isError || (likedSyntheticReadRequired && likedSyntheticIdsQuery.isError) ? "error"
    : likedPostsQuery.isPending || loadedLikedScope !== likedScope || (likedSyntheticReadRequired && likedSyntheticIdsQuery.isPending) ? "loading" : "ready";
  const likedAccount = useSettingsAccount(liveCurrentUserId, JSON.stringify([likedScope, activeTab, profileFocused]));
  const ownAccount = useSettingsAccount(liveCurrentUserId, JSON.stringify([ownScope, activeTab, profileFocused]));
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
    retry: false,
    refetchOnMount: "always",
  });
  const localEventVisibilityStateQuery = useQuery({
    queryKey: queryKeys.events.localVisibilityState,
    queryFn: fetchLocalEventVisibilityState,
    enabled: dataSourceMode !== "live",
    refetchOnMount: "always",
    staleTime: 0,
  });
  const localEventsQuery = useQuery({
    queryKey: queryKeys.events.localDrafts,
    queryFn: fetchLocalEvents,
    enabled: dataSourceMode !== "live",
    retry: false,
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
  // Fractional widths can overflow Yoga's row after float conversion and wrap column three.
  const photoSize = Math.floor((mobileStageWidth - GRID_GAP * (GRID_COLS - 1)) / GRID_COLS);
  const savedItems = savedItemsQuery.data ?? [];
  const savedPostAccess = usePostAccessIds(isLiveMode && isSupabaseAuthEnabled()
    ? savedItems.filter(item => item.entityType === "post" && !item.entityId.startsWith("ai:")).map(item => item.entityId)
    : []);
  const localEventReadBlocked = !isLiveMode && (!localEventsQuery.isSuccess || !localEventVisibilityStateQuery.isSuccess);
  const localEventReadError = !isLiveMode && (localEventsQuery.isError || localEventVisibilityStateQuery.isError);
  const canShowProfileId = (userId?: string) => {
    if (!userId || isSameLiveUserId(userId, currentUser.id) || isSameLiveUserId(userId, liveCurrentUserId)) {
      return true;
    }

    const profile = profiles.find((item) => isSameLiveUserId(item.id, userId));
    return Boolean(profile && isPublicProfile(profile));
  };
  const canShowSavedItem = (item: LiveSavedItem) => {
    if (dataSourceMode === "live") {
      return !isSupabaseAuthEnabled() || item.entityType !== "post" || item.entityId.startsWith("ai:")
        || savedPostAccess.allowed(item.entityId);
    }

    if ((item.entityType === "person" || item.entityType === "profile" || item.route === "/user-profile") && !canShowProfileId(item.entityId)) {
      return false;
    }

    if (item.entityType === "event" || item.route === "/event-detail") {
      if (localEventReadBlocked) {
        return false;
      }

      const event = applyLocalEventVisibilityState(localEventsQuery.data ?? [], localEventVisibilityStateQuery.data).find((candidate) => savedEntityIdMatches(candidate.id, item.entityId, "e"));
      if (!event || !isPublicEventStatus(event.status)) {
        return false;
      }
    }

    return true;
  };
  const visibleSavedItems = savedItems.filter(canShowSavedItem);
  const isSavedItemsLoading = savedItemsQuery.isLoading || (!isLiveMode && (localEventVisibilityStateQuery.isLoading || localEventsQuery.isLoading));
  const savedEmptyTitle = isSavedItemsLoading ? "Loading saved items" : "No saved items yet";
  const savedEmptySubtitle = isSavedItemsLoading
    ? "Checking your saved services, events, posts and people."
    : "Save services, events, posts and people to find them here";
  const localSocialProfiles = profiles.filter((profile) => !isSameLiveUserId(profile.id, currentUser.id) && !isSameLiveUserId(profile.id, liveCurrentUserId) && isPublicProfile(profile));
  const liveFollowerProfiles = (followerProfilesQuery.data ?? []).filter(isPublicProfile);
  const liveFollowingProfiles = (followingProfilesQuery.data ?? []).filter(isPublicProfile);
  const followerCount = dataSourceMode === "live" ? liveFollowerProfiles.length : localSocialProfiles.length;
  const followingCount = dataSourceMode === "live" ? liveFollowingProfiles.length : localFollowsQuery.data.filter(canShowProfileId).length;
  const accessibleLikedPosts = useVisiblePosts(loadedLikedScope === likedScope ? liveLikedPosts : []);
  const accessibleOwnPosts = useVisiblePosts(loadedOwnScope === ownScope ? liveOwnPostsSource : []);
  const likedPosts: ProfilePostPreview[] = dataSourceMode === "live"
    ? accessibleLikedPosts
      .filter((post) => post.liked && (!post.isSynthetic || !isSupabaseAuthEnabled()
        || (likedSyntheticIdsQuery.isSuccess && likedSyntheticIdsQuery.data?.includes(post.id))))
      .map((post) => ({
        id: post.id,
        userName: post.author?.name ?? "Community member",
        content: post.caption,
        sourcePost: post,
      }))
    : (localDraftPostsQuery.data ?? [])
      .filter((post) => canShowProfileId(post.userId))
      .filter((post) => {
        const localLike = localPostLikesQuery.data?.find((item) => item.postId === post.id);
        return localLike ? localLike.liked : post.liked;
      })
      .map((post) => ({
        id: post.id,
        userName: post.userName,
        content: post.content,
      }));
  const liveOwnPosts: ProfilePostPreview[] = dataSourceMode === "live"
    ? accessibleOwnPosts
      .filter((post) => isSameLiveUserId(post.authorId, liveCurrentUserId))
      .map((post) => ({
        id: post.id,
        media: post.mediaUrl,
        content: post.caption,
        sourcePost: post,
      }))
    : [];
  const localOwnPosts: ProfilePostPreview[] = dataSourceMode !== "live"
    ? (localDraftPostsQuery.data ?? [])
      .filter((post) => isSameLiveUserId(post.userId, currentUser.id) || isSameLiveUserId(post.userId, liveCurrentUserId))
      .map((post) => ({
        id: post.id,
        media: post.media,
        content: post.content,
      }))
    : [];
  const profileGridPosts = dataSourceMode === "live" ? liveOwnPosts : localOwnPosts;
  const canTranslateOwner = (ownerId: string) => isLiveMode && profileFocused && translationAccount.isCurrent()
    && !isCurrentUserLoading && !isCurrentUserError && isSameLiveUserId(authUserId, liveCurrentUserId)
    && translationPreferencesQuery.isSuccess && !translationPreferencesQuery.isFetching
    && Boolean(ownerId) && !isProfileHiddenOrBlocked(ownerId, translationPreferencesQuery.data?.hiddenProfileIds ?? [], translationPreferencesQuery.data?.blockedProfileIds ?? []);
  const isPostTranslationAccessible = (post: ProfilePostPreview, tab: "grid" | "liked") => {
    const source = post.sourcePost;
    if (!source || source.isSynthetic || activeTab !== tab || !canTranslateOwner(source.authorId)
      || source.id !== post.id || source.caption !== post.content) return false;
    return tab === "grid"
      ? ownAccount.isCurrent() && loadedOwnScope === ownScope && liveOwnPostsQuery.isSuccess && !liveOwnPostsQuery.isFetching
        && !isLoadingMoreOwnPosts && liveOwnPostsSource.includes(source) && isSameLiveUserId(source.authorId, liveCurrentUserId)
      : likedAccount.isCurrent() && loadedLikedScope === likedScope && likedPostsQuery.isSuccess && !likedPostsQuery.isFetching
        && !isLoadingMoreLikedPosts && Boolean(source.liked) && liveLikedPosts.includes(source);
  };
  const isSavedTranslationAccessible = (item: LiveSavedItem) => {
    const source = item.translationSource;
    if (item.entityType === "question" || item.entityType === "event" && item.entityId.startsWith("ai:")) return isLiveMode && profileFocused
      && translationAccount.isCurrent() && !isCurrentUserLoading && !isCurrentUserError
      && isSameLiveUserId(authUserId, liveCurrentUserId) && translationPreferencesQuery.isSuccess && !translationPreferencesQuery.isFetching
      && activeTab === "saved" && savedItemsQuery.isSuccess && !savedItemsQuery.isFetching && visibleSavedItems.includes(item);
    return Boolean(source && activeTab === "saved" && source.memberId === authUserId && canTranslateOwner(source.ownerId)
      && savedItemsQuery.isSuccess && !savedItemsQuery.isFetching && visibleSavedItems.includes(item));
  };
  const profilePostCount = dataSourceMode === "live" && isSupabaseAuthEnabled()
    ? liveOwnPostCountQuery.isSuccess ? liveOwnPostCountQuery.data : "—"
    : profileGridPosts.length;
  const currentLocationText = visibleLocationText(currentUser.location);
  const originText = [currentUser.hometown, currentUser.region].filter(Boolean).join(", ");
  const hasPremiumAccess = dataSourceMode === "live"
    ? hasActivePaidMembership(membershipQuery.data)
    : Boolean(currentUser.premium || hasActivePaidMembership(membershipQuery.data));
  const profileHandle = formatProfileHandle(currentUser.name);
  const aboutRows = [
    ["Age", currentUser.age ? `${currentUser.age}` : ""],
    ["Lives in", currentLocationText, "original"],
    ["From", originText, "original"],
    ["Short bio", currentUser.bio, "original"],
    ["About me", currentUser.aboutMe ?? "", "original"],
    ["Occupation", formatProfileChoiceList(currentUser.occupation, t)],
    ["Education", currentUser.education],
    ["Interests", listText(currentUser.interests.map((item) => t(item)))],
  ].filter(([, value]) => Boolean(value));
  const kurdishRows = [
    ["Region / origin", currentUser.region],
    ["Hometown", currentUser.hometown ?? "", "original"],
    ["Dialects", formatProfileChoiceList(currentUser.kurdishCulture.dialect, t)],
    ["Tribe / family", currentUser.kurdishCulture.tribe ?? "", "original"],
    ["Dances", listText(currentUser.kurdishCulture.traditionalDance.map((item) => t(item)))],
    ["Music", listText(currentUser.kurdishCulture.favoriteKurdishMusic.map((item) => t(item)))],
    ["Mother tongue", TONGUE_LABELS[currentUser.kurdishCulture.motherTongueLevel] ?? currentUser.kurdishCulture.motherTongueLevel],
    ["Other languages", listText(currentUser.kurdishCulture.otherLanguages.map((item) => t(item)))],
    ["Homeland connection", currentUser.kurdishCulture.connectionToHomeland ?? "", "original"],
  ].filter(([, value]) => Boolean(value));
  const datingRows = [
    ["Looking for", LOOKING_FOR_LABELS[currentUser.dating.lookingFor] ?? currentUser.dating.lookingFor],
    ["Relationship status", currentUser.dating.relationshipStatus],
    ["Height", currentUser.dating.height ?? ""],
    ["Body type", currentUser.dating.bodyType ?? ""],
    ["Religion", currentUser.dating.religion],
    ["Religious level", RELIGIOUS_LABELS[currentUser.dating.religiousLevel] ?? currentUser.dating.religiousLevel],
    ["Wants children", CHILDREN_LABELS[currentUser.dating.wantsChildren] ?? currentUser.dating.wantsChildren],
    ["Family oriented", currentUser.dating.familyOriented ? "Yes" : ""],
    ["Love language", currentUser.dating.loveLanguage.split(",").map((item) => t(item.trim())).filter(Boolean).join(", ")],
    ["Ideal date", currentUser.dating.idealDate ?? "", "original"],
  ].filter(([, value]) => Boolean(value));
  const profilePhotos = currentUser.photos.filter(Boolean);
  const { colors } = useTheme();
  const headerFade = useRef(new Animated.Value(Platform.OS === "web" ? 1 : 0)).current;
  const contentSlide = useRef(new Animated.Value(Platform.OS === "web" ? 0 : 20)).current;

  useEffect(() => {
    likedAttempt.current = null;
    setIsLoadingMoreLikedPosts(false);
  }, [likedAccount]);
  useEffect(() => {
    ownAttempt.current = null;
    setIsLoadingMoreOwnPosts(false);
  }, [ownAccount]);

  useEffect(() => {
    setLoadedLikedScope(likedScope);
    const likedFirstPage = isLiveMode ? likedPostsQuery.data ?? [] : [];
    setLiveLikedPosts(likedFirstPage);
    setHasMoreLikedPosts(likedFirstPage.length >= PROFILE_FEED_PAGE_SIZE);
    setLikedPaginationError(false);
  }, [isLiveMode, likedPostsQuery.data, likedScope]);

  useEffect(() => {
    setLoadedOwnScope(ownScope);
    const ownFirstPage = isLiveMode ? liveOwnPostsQuery.data ?? [] : [];
    setLiveOwnPostsSource(ownFirstPage);
    setHasMoreOwnPosts(ownFirstPage.length >= PROFILE_FEED_PAGE_SIZE);
  }, [isLiveMode, liveOwnPostsQuery.data, ownScope]);

  const loadMoreLikedPosts = useCallback((retry = false) => {
    if (!isLiveMode || activeTab !== "liked" || !profileFocused || !likedAccount.isCurrent() || likedAttempt.current
      || loadedLikedScope !== likedScope || isLoadingMoreLikedPosts || (likedPaginationError && !retry) || !hasMoreLikedPosts || likedPostsQuery.isFetching || likedPostsQuery.isLoading || likedPostsQuery.isError || !liveCurrentUserId) {
      return;
    }

    const attempt = {};
    likedAttempt.current = attempt;
    const isCurrent = () => likedAccount.isCurrent() && likedAttempt.current === attempt;
    setIsLoadingMoreLikedPosts(true);
    setLikedPaginationError(false);
    // Refresh the expanded prefix: a removed/new like can shift every later
    // visible offset, so appending from a cached count can skip a valid post.
    const requestedCount = liveLikedPosts.length + PROFILE_FEED_PAGE_SIZE;
    void fetchLiveFeedPosts({ likedOnly: true, limit: requestedCount, offset: 0 })
      .then((nextPosts) => {
        if (!isCurrent()) return;
        setLiveLikedPosts((previous) => {
          if (!likedAccount.isCurrent()) return previous;
          return [...new Map(nextPosts.map((post) => [post.id, post])).values()];
        });
        setHasMoreLikedPosts(nextPosts.length >= requestedCount);
      })
      .catch(() => { if (isCurrent()) setLikedPaginationError(true); })
      .finally(() => {
        if (!isCurrent()) return;
        likedAttempt.current = null;
        setIsLoadingMoreLikedPosts(false);
      });
  }, [activeTab, hasMoreLikedPosts, isLiveMode, isLoadingMoreLikedPosts, likedAccount, likedPostsQuery.isError, likedPostsQuery.isFetching,
    likedPostsQuery.isLoading, likedScope, liveCurrentUserId, liveLikedPosts.length, loadedLikedScope, profileFocused, likedPaginationError]);

  const loadMoreOwnPosts = useCallback(() => {
    if (!isLiveMode || activeTab !== "grid" || !profileFocused || !ownAccount.isCurrent() || ownAttempt.current
      || loadedOwnScope !== ownScope || isLoadingMoreOwnPosts || !hasMoreOwnPosts || liveOwnPostsQuery.isFetching || liveOwnPostsQuery.isLoading || liveOwnPostsQuery.isError || !liveCurrentUserId) {
      return;
    }

    const attempt = {};
    ownAttempt.current = attempt;
    const isCurrent = () => ownAccount.isCurrent() && ownAttempt.current === attempt;
    setIsLoadingMoreOwnPosts(true);
    void fetchLiveFeedPosts({ authorId: liveCurrentUserId, limit: PROFILE_FEED_PAGE_SIZE, offset: liveOwnPostsSource.length })
      .then((nextPosts) => {
        if (!isCurrent()) return;
        setLiveOwnPostsSource((previous) => {
          if (!ownAccount.isCurrent()) return previous;
          const existingIds = new Set(previous.map((post) => post.id));
          return [...previous, ...nextPosts.filter((post) => !existingIds.has(post.id))];
        });
        setHasMoreOwnPosts(nextPosts.length >= PROFILE_FEED_PAGE_SIZE);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!isCurrent()) return;
        ownAttempt.current = null;
        setIsLoadingMoreOwnPosts(false);
      });
  }, [activeTab, hasMoreOwnPosts, isLiveMode, isLoadingMoreOwnPosts, liveCurrentUserId, liveOwnPostsQuery.isError, liveOwnPostsQuery.isFetching,
    liveOwnPostsQuery.isLoading, liveOwnPostsSource.length, loadedOwnScope, ownAccount, ownScope, profileFocused]);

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
    if (!canShowSavedItem(item)) return;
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
    if (Platform.OS === "web" || reducedMotion) {
      headerFade.setValue(1);
      contentSlide.setValue(0);
      return;
    }

    const animation = Animated.parallel([
      Animated.timing(headerFade, { toValue: 1, duration: 400, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(contentSlide, { toValue: 0, duration: 400, useNativeDriver: USE_NATIVE_DRIVER }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [headerFade, contentSlide, reducedMotion]);

  if (isLiveMode && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="profile" isError={isCurrentUserError} errorMessage={errorMessage} showBottomNav={false} />;
  }

  const headerContent = (
    <>
      <View style={styles.headerLeft}>
        <AppBrandBadge compact={windowWidth < 480} />
      </View>
      <View style={styles.headerCenter}>
        <Text numberOfLines={1} style={[styles.username, { color: colors.foreground }]}>{profileHandle}</Text>
        {currentUser.verified && <BadgeCheck size={17} color={colors.info} />}
        {hasPremiumAccess && <Crown size={15} color={colors.gold} />}
      </View>
      <View style={styles.headerRight}>
        <TouchableOpacity testID="profile-create-post-button" accessibilityRole="button" style={styles.headerBtn} accessibilityLabel="Create profile post" onPress={() => router.push("/create-post")} activeOpacity={0.7}><Plus size={22} color={colors.foreground} /></TouchableOpacity>
        <TouchableOpacity testID="profile-settings-button" accessibilityRole="button" style={styles.headerBtn} accessibilityLabel="Open profile settings" onPress={() => router.push("/profile/settings")} activeOpacity={0.7}><Menu size={22} color={colors.foreground} /></TouchableOpacity>
      </View>
    </>
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {Platform.OS === "web" ? (
        <View style={[styles.header, { paddingTop: insets.top + 6, backgroundColor: colors.glass }]}>{headerContent}</View>
      ) : (
        <BlurView tint={colors.blurTint} intensity={60} style={[styles.header, { paddingTop: insets.top + 6 }]}>{headerContent}</BlurView>
      )}

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent} onScroll={handleProfileScroll} scrollEventThrottle={200}>
        <Animated.View style={[styles.profileInfoSection, { opacity: headerFade, transform: [{ translateY: contentSlide }] }]}>
          <View style={styles.avatarContainer}>
            <View style={[styles.avatarRing, { borderColor: colors.accent }]}>
              <Avatar uri={currentUser.avatar} name={currentUser.name} style={[styles.avatar, { backgroundColor: colors.secondary }]} transition={Platform.OS === "web" ? 0 : 200}
                cachePolicy={Platform.OS === "android" ? "memory" : undefined} />
            </View>
            <TouchableOpacity
              testID="profile-add-story"
              accessibilityRole="button"
              accessibilityLabel="Create profile story"
              accessibilityState={{ busy: isCreatingStory, disabled: isCreatingStory }}
              style={[styles.addStoryBadge, { backgroundColor: colors.primary, borderColor: colors.background }]}
              activeOpacity={isCreatingStory ? 1 : 0.7}
              disabled={isCreatingStory}
              onPress={openDirectStoryPicker}
            >
              <Plus size={15} color={colors.primaryButtonText} />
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
          <Text translate={false} style={[styles.displayName, { color: colors.foreground }]}>{currentUser.name}</Text>
          <Text style={[styles.bioCategory, { color: colors.mutedForeground }]}>{formatProfileChoiceList(currentUser.occupation, t)}</Text>
          <Text translate={false} style={[styles.bioText, { color: colors.textSecondary }]}>{currentUser.bio}</Text>
          {currentUser.education ? (
            <View style={styles.bioLocationRow}>
              <GraduationCap size={13} color={colors.accent} />
              <Text style={[styles.bioLocation, { color: colors.mutedForeground }]}>{currentUser.education}</Text>
            </View>
          ) : null}
          {currentLocationText ? (
            <View style={styles.bioLocationRow}>
              <MapPin size={13} color={colors.accent} />
              <Text style={[styles.bioLocation, { color: colors.mutedForeground }]}>Lives in {currentLocationText}</Text>
            </View>
          ) : null}
          {originText ? (
            <View style={styles.bioLocationRow}>
              <MapPin size={13} color={colors.accent} />
              <Text style={[styles.bioLocation, { color: colors.mutedForeground }]}>From {originText}</Text>
            </View>
          ) : null}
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

        <View style={styles.quickLinkRow}>
          <TouchableOpacity testID="profile-quick-events" accessibilityRole="button" accessibilityLabel="Open events" style={[styles.quickLinkCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.7} onPress={() => router.push("/events")}>
            <Calendar size={16} color={colors.primary} />
            <Text style={[styles.quickLinkText, { color: colors.foreground }]}>Events</Text>
            <ChevronRight size={15} color={colors.mutedForeground} />
          </TouchableOpacity>
          <TouchableOpacity testID="profile-quick-my-services" accessibilityRole="button" accessibilityLabel="Manage my services" style={[styles.quickLinkCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.7} onPress={() => router.push("/my-services")}>
            <BriefcaseBusiness size={16} color={colors.primary} />
            <Text style={[styles.quickLinkText, { color: colors.foreground }]}>My services</Text>
            <ChevronRight size={15} color={colors.mutedForeground} />
          </TouchableOpacity>
        </View>

        <View style={styles.highlightsRow}>
          <TouchableOpacity testID="profile-highlight-new" accessibilityRole="button" accessibilityLabel="Create new story" accessibilityState={{ busy: isCreatingStory, disabled: isCreatingStory }} style={styles.highlightItem} activeOpacity={isCreatingStory ? 1 : 0.7} disabled={isCreatingStory} onPress={openDirectStoryPicker}>
            <View style={[styles.highlightCircle, { borderColor: colors.border, backgroundColor: colors.secondary }]}><Plus size={20} color={colors.mutedForeground} /></View>
            <Text style={[styles.highlightLabel, { color: colors.foreground }]}>{isCreatingStory ? "Saving" : "New"}</Text>
          </TouchableOpacity>
        </View>

        <StoryRecoveryNotice {...recovery} />
        <View style={styles.profileDetails}>
          {[
            { title: "About", rows: aboutRows },
            { title: "Kurdish", rows: kurdishRows },
            { title: "Dating", rows: datingRows },
          ].map((section) => (
            <View key={section.title} style={[styles.detailCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <Text style={[styles.detailTitle, { color: colors.foreground }]}>{section.title}</Text>
              {section.rows.length > 0 ? section.rows.map(([label, value, textKind]) => (
                <View key={`${section.title}-${label}`} style={styles.detailRow}>
                  <Text style={[styles.detailLabel, { color: colors.mutedForeground }]}>{label}</Text>
                  <Text translate={textKind !== "original"} style={[styles.detailValue, { color: colors.foreground }]}>{value}</Text>
                </View>
              )) : (
                <Text style={[styles.detailEmpty, { color: colors.mutedForeground }]}>No {section.title.toLowerCase()} details saved yet.</Text>
              )}
            </View>
          ))}

          <View style={[styles.detailCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.detailTitle, { color: colors.foreground }]}>Photos</Text>
            {profilePhotos.length > 0 ? (
              <View style={styles.profilePhotoList}>
                {profilePhotos.map((photo, index) => (
                  <Image key={`${photo}-${index}`} source={{ uri: photo }} style={[styles.profilePhotoItem, { backgroundColor: colors.secondary }]} contentFit="cover" transition={Platform.OS === "web" ? 0 : 200} />
                ))}
              </View>
            ) : (
              <Text style={[styles.detailEmpty, { color: colors.mutedForeground }]}>No profile photos saved yet.</Text>
            )}
          </View>
        </View>

        <View accessibilityRole="tablist" accessibilityLabel={t("Profile content")} style={[styles.tabBar, { borderTopColor: colors.border, borderBottomColor: colors.border }]}>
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
          ownGridReadState !== "ready" ? (
            <View style={styles.emptyTabState}>
              {ownGridReadState === "error" && <AlertCircle size={32} color={colors.destructive} />}
              <Text testID="profile-grid-read-status" accessibilityRole={ownGridReadState === "error" ? "alert" : undefined}
                style={[styles.emptyTabTitle, { color: colors.foreground }]}>
                {ownGridReadState === "error" ? "Could not load posts" : "Loading posts..."}
              </Text>
              {ownGridReadState === "error" && <TouchableOpacity testID="profile-grid-read-retry" accessibilityRole="button"
                accessibilityLabel="Retry loading posts" disabled={liveOwnPostsQuery.isFetching || liveOwnPostCountQuery.isFetching}
                accessibilityState={{ disabled: liveOwnPostsQuery.isFetching || liveOwnPostCountQuery.isFetching, busy: liveOwnPostsQuery.isFetching || liveOwnPostCountQuery.isFetching }}
                style={[styles.emptyAction, { backgroundColor: colors.primary }]}
                onPress={() => { void liveOwnPostsQuery.refetch(); void liveOwnPostCountQuery.refetch(); }}>
                <RefreshCw size={18} color={colors.primaryButtonText} />
                <Text style={[styles.emptyActionText, { color: colors.primaryButtonText }]}>Try again</Text>
              </TouchableOpacity>}
            </View>
          ) : profileGridPosts.length > 0 ? (
            <View style={styles.photoGrid}>
              {profileGridPosts.map((post, index) => (
                <ProfileGridPost key={JSON.stringify([translationScope, ownScope, post.id])} post={post} index={index} size={photoSize}
                  translation={{ memberId: authUserId ?? "", eligible: isLiveMode && Boolean(post.sourcePost) && !post.sourcePost?.isSynthetic,
                    isAccessible: () => isPostTranslationAccessible(post, "grid") }} />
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

        {activeTab === "saved" && !isLiveMode && <LocalSavedFeedback readError={savedItemsQuery.isError} fetching={savedItemsQuery.isFetching} onRetry={() => { void savedItemsQuery.refetch(); }} />}
        {activeTab === "saved" && <LocalEventFeedback readError={localEventReadError} fetching={localEventsQuery.isFetching || localEventVisibilityStateQuery.isFetching} onRetry={() => { void localEventsQuery.refetch(); void localEventVisibilityStateQuery.refetch(); }} />}
        {activeTab === "saved" && (
          savedReadState !== "ready" ? (
            <View style={styles.emptyTabState}>
              {savedReadState === "error" ? <AlertCircle size={32} color={colors.destructive} /> : <Bookmark size={40} color={colors.mutedForeground} />}
              <Text testID="profile-saved-read-status" accessibilityRole={savedReadState === "error" ? "alert" : undefined}
                style={[styles.emptyTabTitle, { color: colors.foreground, textAlign: "center" }]}>
                {savedReadState === "error" ? "Could not load" : "Loading saved items"}
              </Text>
              {savedReadState === "error" && <TouchableOpacity testID="profile-saved-read-retry" accessibilityRole="button"
                accessibilityLabel="Retry loading saved items" disabled={savedItemsQuery.isFetching}
                accessibilityState={{ disabled: savedItemsQuery.isFetching, busy: savedItemsQuery.isFetching }}
                style={[styles.emptyAction, { backgroundColor: colors.primary }]} onPress={() => { void savedItemsQuery.refetch(); }}>
                <RefreshCw size={18} color={colors.primaryButtonText} />
                <Text style={[styles.emptyActionText, { color: colors.primaryButtonText }]}>Try again</Text>
              </TouchableOpacity>}
            </View>
          ) : !isLiveMode && (savedItemsQuery.isError || localEventReadError) && visibleSavedItems.length === 0 ? null : visibleSavedItems.length > 0 ? (
            <View style={styles.savedList}>
              {visibleSavedItems.map((item) => (
                <ProfileSavedRow key={JSON.stringify([translationScope, item.id, item.translationSource?.id, item.translationSource?.parentId, item.translationSource?.ownerId])} item={item} onOpen={() => openSavedItem(item)}
                  isOwnerAccessible={canTranslateOwner}
                  translation={{ memberId: authUserId ?? "", eligible: isLiveMode && (Boolean(item.translationSource) || item.entityType === "question" || item.entityType === "event" && item.entityId.startsWith("ai:")), isAccessible: () => isSavedTranslationAccessible(item) }} />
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
          likedReadState !== "ready" ? (
            <View style={styles.emptyTabState}>
              {likedReadState === "error" ? <AlertCircle size={32} color={colors.destructive} /> : <Heart size={40} color={colors.mutedForeground} />}
              <Text testID="profile-liked-read-status" accessibilityRole={likedReadState === "error" ? "alert" : undefined}
                style={[styles.emptyTabTitle, { color: colors.foreground, textAlign: "center" }]}>
                {likedReadState === "error" ? "Could not load posts" : "Loading liked posts"}
              </Text>
              {likedReadState === "error" && <TouchableOpacity testID="profile-liked-read-retry" accessibilityRole="button"
                accessibilityLabel="Retry loading posts" disabled={likedPostsQuery.isFetching || (likedSyntheticReadRequired && likedSyntheticIdsQuery.isFetching)}
                accessibilityState={{ disabled: likedPostsQuery.isFetching || (likedSyntheticReadRequired && likedSyntheticIdsQuery.isFetching), busy: likedPostsQuery.isFetching || (likedSyntheticReadRequired && likedSyntheticIdsQuery.isFetching) }}
                style={[styles.emptyAction, { backgroundColor: colors.primary }]} onPress={() => {
                  if (likedPostsQuery.isError) void likedPostsQuery.refetch();
                  if (likedSyntheticReadRequired) void likedSyntheticIdsQuery.refetch();
                }}>
                <RefreshCw size={18} color={colors.primaryButtonText} />
                <Text style={[styles.emptyActionText, { color: colors.primaryButtonText }]}>Try again</Text>
              </TouchableOpacity>}
            </View>
          ) : !isLiveMode && (localPostLikesQuery.isError || localPostLikesQuery.isPending) ? (
            <View style={[styles.emptyTabState, styles.localLikesState]} testID="profile-local-likes-state">
              {localPostLikesQuery.isError ? <AlertCircle size={32} color={colors.destructive} /> : <Heart size={32} color={colors.mutedForeground} />}
              <Text testID="profile-local-likes-message" accessibilityRole={localPostLikesQuery.isError ? "alert" : undefined} style={[styles.emptyTabTitle, styles.localLikesMessage, { color: colors.foreground }]}>{localPostLikesQuery.isError ? "Could not load your reactions on this device." : "Loading liked posts"}</Text>
              {localPostLikesQuery.isError && (
                <TouchableOpacity testID="profile-local-likes-retry" accessibilityRole="button" accessibilityLabel="Retry loading reactions" disabled={localPostLikesQuery.isFetching} accessibilityState={{ disabled: localPostLikesQuery.isFetching, busy: localPostLikesQuery.isFetching }} style={styles.localLikesRetry} onPress={() => { void localPostLikesQuery.refetch(); }}>
                  <RefreshCw size={20} color={colors.primary} />
                </TouchableOpacity>
              )}
            </View>
          ) : likedPosts.length > 0 || (isLiveMode && (hasMoreLikedPosts || likedPaginationError || isLoadingMoreLikedPosts)) ? (
            <View style={styles.savedList}>
              {likedPosts.map((post) => (
                <ProfileLikedRow key={JSON.stringify([translationScope, likedScope, post.id])} post={post}
                  translation={{ memberId: authUserId ?? "", eligible: isLiveMode && Boolean(post.sourcePost) && !post.sourcePost?.isSynthetic,
                    isAccessible: () => isPostTranslationAccessible(post, "liked") }} />
              ))}
              {dataSourceMode === "live" ? (
                <View style={[styles.profileFeedFooter, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                  <Text testID="profile-liked-page-status" accessibilityRole={likedPaginationError ? "alert" : undefined}
                    style={[styles.profileFeedFooterText, { color: colors.mutedForeground }]}>
                    {isLoadingMoreLikedPosts ? "Loading more liked posts..." : likedPaginationError ? "Could not load posts" : hasMoreLikedPosts ? (likedPosts.length === 0 ? "Continue loading liked posts" : "Scroll for more liked posts") : "All liked posts loaded"}
                  </Text>
                  {likedPosts.length === 0 && hasMoreLikedPosts && !likedPaginationError && <TouchableOpacity testID="profile-liked-page-continue" accessibilityRole="button"
                    accessibilityLabel="Load more liked posts" disabled={isLoadingMoreLikedPosts || likedPostsQuery.isFetching}
                    accessibilityState={{ disabled: isLoadingMoreLikedPosts || likedPostsQuery.isFetching, busy: isLoadingMoreLikedPosts || likedPostsQuery.isFetching }}
                    style={[styles.emptyAction, { backgroundColor: colors.primary }]} onPress={() => loadMoreLikedPosts()}>
                    <RefreshCw size={16} color={colors.primaryButtonText} />
                    <Text style={[styles.emptyActionText, { color: colors.primaryButtonText }]}>Load more</Text>
                  </TouchableOpacity>}
                  {likedPaginationError && <TouchableOpacity testID="profile-liked-page-retry" accessibilityRole="button"
                    accessibilityLabel="Retry loading posts" disabled={isLoadingMoreLikedPosts}
                    accessibilityState={{ disabled: isLoadingMoreLikedPosts, busy: isLoadingMoreLikedPosts }}
                    style={[styles.emptyAction, { backgroundColor: colors.primary }]} onPress={() => loadMoreLikedPosts(true)}>
                    <RefreshCw size={16} color={colors.primaryButtonText} />
                    <Text style={[styles.emptyActionText, { color: colors.primaryButtonText }]}>Try again</Text>
                  </TouchableOpacity>}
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
  localLikesState: { paddingHorizontal: 16 },
  localLikesMessage: { textAlign: "center", maxWidth: "100%" },
  localLikesRetry: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  screen: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 8, zIndex: 10 },
  headerLeft: { flexDirection: "row", alignItems: "center", flexShrink: 0 },
  headerCenter: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, marginHorizontal: 8 },
  username: { flexShrink: 1, fontSize: 15, fontWeight: "700" as const, letterSpacing: 0 },
  headerRight: { flexDirection: "row", alignItems: "center", flexShrink: 0 },
  headerBtn: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  scrollContent: { paddingBottom: 136 },
  profileInfoSection: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10 },
  avatarContainer: { position: "relative", marginEnd: 16 },
  avatarRing: { width: 84, height: 84, borderRadius: 42, borderWidth: 2.5, padding: 2.5, justifyContent: "center", alignItems: "center" },
  avatar: { width: 74, height: 74, borderRadius: 37 },
  addStoryBadge: { position: "absolute", bottom: -6, right: -6, width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center", borderWidth: 2.5 },
  statsContainer: { flex: 1, flexDirection: "row", justifyContent: "space-around" },
  statItem: { flex: 1, minWidth: 0, minHeight: 48, alignItems: "center", justifyContent: "center" },
  statNumber: { fontSize: 17, fontWeight: "700" as const },
  statLabel: { maxWidth: "100%", textAlign: "center", fontSize: 12, marginTop: 1 },
  bioSection: { paddingHorizontal: 16, paddingBottom: 10 },
  displayName: { fontSize: 14, fontWeight: "700" as const },
  bioCategory: { fontSize: 13, marginTop: 1 },
  bioText: { fontSize: 14, lineHeight: 20, marginTop: 4 },
  bioLocationRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  bioLocation: { fontSize: 13, flex: 1 },
  actionRow: { flexDirection: "row", paddingHorizontal: 16, gap: 6, paddingBottom: 12 },
  editProfileBtn: { flex: 1, minWidth: 0, minHeight: 44, borderRadius: 999, paddingVertical: 10, paddingHorizontal: 10, alignItems: "center", justifyContent: "center" },
  editProfileText: { maxWidth: "100%", textAlign: "center", fontSize: 14, fontWeight: "600" as const },
  shareProfileBtn: { flex: 1, minWidth: 0, minHeight: 44, borderRadius: 999, paddingVertical: 10, paddingHorizontal: 10, alignItems: "center", justifyContent: "center" },
  shareProfileText: { maxWidth: "100%", textAlign: "center", fontSize: 14, fontWeight: "600" as const },
  discoverBtn: { minWidth: 44, minHeight: 44, borderRadius: 22, paddingHorizontal: 13, paddingVertical: 10, justifyContent: "center", alignItems: "center" },
  quickLinkRow: { flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingBottom: 12 },
  quickLinkCard: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 20, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 12 },
  quickLinkText: { flex: 1, fontSize: 13, fontWeight: "700" as const },
  highlightsRow: { flexDirection: "row", paddingHorizontal: 10, gap: 10, paddingBottom: 12 },
  highlightItem: { alignItems: "center", width: 66 },
  highlightCircle: { width: 62, height: 62, borderRadius: 31, borderWidth: 1.5, justifyContent: "center", alignItems: "center" },
  highlightCircleActive: { width: 62, height: 62, borderRadius: 31, borderWidth: 2, padding: 2, overflow: "hidden" },
  highlightImage: { width: "100%", height: "100%", borderRadius: 24 },
  highlightLabel: { fontSize: 12, marginTop: 4, textAlign: "center" as const },
  profileDetails: { paddingHorizontal: 14, gap: 10, paddingBottom: 14 },
  detailCard: { borderWidth: 1, borderRadius: 20, padding: 14, gap: 10 },
  detailTitle: { fontSize: 17, fontWeight: "700" as const },
  detailRow: { gap: 3 },
  detailLabel: { fontSize: 12, fontWeight: "700" as const, textTransform: "uppercase" as const, letterSpacing: 0 },
  detailValue: { fontSize: 14, lineHeight: 20, fontWeight: "600" as const },
  detailEmpty: { fontSize: 13, lineHeight: 19, fontWeight: "600" as const },
  profilePhotoList: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  profilePhotoItem: { width: 96, height: 126, borderRadius: 8 },
  tabBar: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  tabItem: { flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center", paddingVertical: 10, borderBottomWidth: 1.5, borderBottomColor: "transparent" },
  photoGrid: { flexDirection: "row", flexWrap: "wrap", gap: GRID_GAP },
  gridPhoto: {},
  gridMediaFailure: { alignItems: "center", justifyContent: "center", paddingHorizontal: 6, paddingBottom: 48, gap: 4 },
  gridMediaFailureText: { fontSize: 12, textAlign: "center", flexShrink: 1 },
  gridMediaRetry: { position: "absolute", bottom: 0, start: 0, end: 0, minHeight: 44, paddingHorizontal: 4, paddingVertical: 6, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
  gridMediaRetryText: { fontSize: 12, textAlign: "center", flexShrink: 1 },
  textPostTile: { borderWidth: StyleSheet.hairlineWidth, padding: 10, justifyContent: "center", gap: 8 },
  textPostPreview: { fontSize: 12, lineHeight: 17, fontWeight: "700" as const },
  translatableTile: { paddingBottom: 48, gap: 0 },
  gridTranslationAction: { position: "absolute", bottom: 0, end: 0, width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  previewBackdrop: { flex: 1, padding: 16, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" },
  previewPanel: { width: "100%", maxWidth: 430, maxHeight: "80%", borderRadius: 8, overflow: "hidden" },
  previewHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingStart: 16 },
  previewClose: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  previewBody: { padding: 16, paddingTop: 4 },
  previewText: { fontSize: 16, lineHeight: 24, writingDirection: "auto" },
  emptyTabState: { alignItems: "center", justifyContent: "center", paddingVertical: 50, paddingHorizontal: 20, gap: 8 },
  emptyTabTitle: { fontSize: 17, fontWeight: "700" as const },
  emptyTabSub: { width: "100%", fontSize: 14, textAlign: "center" },
  emptyAction: { minHeight: 48, marginTop: 6, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9, flexDirection: "row", alignItems: "center", gap: 7 },
  emptyActionText: { fontSize: 13, fontWeight: "700" as const },
  savedList: { paddingHorizontal: 14, paddingTop: 12, gap: 8 },
  savedRow: { borderWidth: 1, borderRadius: 8, padding: 12, flexDirection: "row", alignItems: "center", gap: 11 },
  savedIcon: { width: 38, height: 38, borderRadius: 19, justifyContent: "center", alignItems: "center" },
  savedTextBlock: { flex: 1, minWidth: 0 },
  savedTitle: { fontSize: 14, fontWeight: "700" as const },
  savedMeta: { fontSize: 12, marginTop: 3, textTransform: "capitalize" as const },
  profileFeedFooter: { width: "100%", marginTop: 10, borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 12, alignItems: "center" },
  profileFeedFooterText: { fontSize: 12, fontWeight: "700" as const },
  bottomSpacer: { height: 48 },
});

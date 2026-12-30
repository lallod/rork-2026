import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { View, StyleSheet, Animated, KeyboardAvoidingView, Platform, useWindowDimensions } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedTextInput as TextInput } from "@/components/LocalizedText";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useFocusEffect, useIsFocused, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { X, Flag, Heart, Send, Trash2, RefreshCw } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "@/lib/ui/haptics";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";
import { queryKeys } from "@/lib/api/queryKeys";
import { deleteLiveStory, fetchLiveStories, fetchLiveStory, fetchLiveStoryLike, markLiveStoryViewed, setLiveStoryLike, type LiveMessage } from "@/lib/api/social";
import { isSyntheticActivityId } from "@/lib/api/syntheticActivity";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { useMessageForeground } from "@/lib/messages/useMessageForeground";
import { cachePagedMessage } from "@/lib/messages/messagePages";
import { useChatDraft } from "@/lib/messages/useChatDraft";
import { recoverStoryReply, sendStoryReply, storyReplyDraftScope } from "@/lib/messages/storyReplies";
import { useUnsavedChanges } from "@/lib/ui/useUnsavedChanges";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { firstParam } from "@/lib/routing/params";
import type { ChatMessage, Story } from "@/types/domain";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalStories, fetchLocalStory, removeLocalStory } from "@/lib/feed/localFeed";
import { fetchLocalStoryLike, saveLocalStoryLike } from "@/lib/feed/localStoryLikes";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import Avatar from "@/components/Avatar";
import { confirmAppAction, showAppAlert } from "@/lib/ui/alerts";
import { StoryCaptionTranslation } from "@/components/translation/StoryCaptionTranslation";
import { isStoryExpired } from "@/lib/stories/storyExpiry";
import { useStoryExpiryClock } from "@/lib/stories/useStoryExpiryClock";

const USE_NATIVE_DRIVER = Platform.OS !== "web";
const STORY_DURATION = 5000;

function getStoryRouteParam(paramsValue: string | string[] | undefined, key: string) {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    return new URLSearchParams(window.location.search).get(key) ?? firstParam(paramsValue);
  }

  return firstParam(paramsValue);
}

function formatStoryTime(value?: string) {
  const createdAt = value ? new Date(value).getTime() : Number.NaN;
  if (!Number.isFinite(createdAt)) return "Just now";

  const elapsedMs = Math.max(0, Date.now() - createdAt);
  const minutes = Math.floor(elapsedMs / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export default function StoryViewerScreen() {
  const params = useLocalSearchParams<{ storyId?: string | string[]; photo?: string | string[]; userId?: string | string[] }>();
  const { authUserId, dataSourceMode } = useAppAccess();
  const storyScreenKey = JSON.stringify([authUserId, dataSourceMode, firstParam(params.storyId), firstParam(params.photo), firstParam(params.userId)]);
  return <StoryViewerContent key={storyScreenKey} />;
}

function StoryViewerContent() {
  const { t } = useLanguage();
  const reducedMotion = useReducedMotion();
  const params = useLocalSearchParams<{
    storyId?: string | string[];
    photo?: string | string[];
    userId?: string | string[];
    userName?: string | string[];
    userAvatar?: string | string[];
    storyCaption?: string | string[];
    storyImageUrl?: string | string[];
    storyUserId?: string | string[];
    storyUserName?: string | string[];
    storyUserAvatar?: string | string[];
  }>();
  const storyId = getStoryRouteParam(params.storyId, "storyId");
  const photo = getStoryRouteParam(params.photo, "photo");
  const profilePhotoUserId = getStoryRouteParam(params.userId, "userId");
  const profilePhotoUserName = getStoryRouteParam(params.userName, "userName");
  const profilePhotoUserAvatar = getStoryRouteParam(params.userAvatar, "userAvatar");
  const routeStoryCaption = getStoryRouteParam(params.storyCaption, "storyCaption");
  const routeStoryImageUrl = getStoryRouteParam(params.storyImageUrl, "storyImageUrl");
  const routeStoryUserId = getStoryRouteParam(params.storyUserId, "storyUserId");
  const routeStoryUserName = getStoryRouteParam(params.storyUserName, "storyUserName");
  const routeStoryUserAvatar = getStoryRouteParam(params.storyUserAvatar, "storyUserAvatar");
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const queryClient = useQueryClient();
  const { authUserId, dataSourceMode } = useAppAccess();
  const { currentUser, profiles, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isSupabaseAuthEnabled()
    ? toLiveUserId(authUserId ?? "")
    : isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const { colors } = useTheme();
  const profilePhoto = photo;
  const isProfilePhotoStory = storyId === "profile-photo" && Boolean(profilePhoto);
  const fallbackStoryUserId = !storyId && profilePhotoUserId ? profilePhotoUserId : null;
  const routeStory = useMemo<Story | null>(() => {
    if (!storyId || isProfilePhotoStory || (!routeStoryCaption && !routeStoryImageUrl && !routeStoryUserId)) {
      return null;
    }

    return {
      id: storyId,
      userId: routeStoryUserId ?? currentUser.id,
      userName: routeStoryUserName ?? "Your Story",
      userAvatar: routeStoryUserAvatar ?? currentUser.avatar,
      seen: false,
      hasNew: true,
      isOwn: (routeStoryUserId ?? currentUser.id) === currentUser.id,
      imageUrl: routeStoryImageUrl,
      caption: routeStoryCaption,
    };
  }, [currentUser.avatar, currentUser.id, isProfilePhotoStory, routeStoryCaption, routeStoryImageUrl, routeStoryUserAvatar, routeStoryUserId, routeStoryUserName, storyId]);
  const localStoriesQuery = useQuery<Story[]>({
    queryKey: queryKeys.stories.localDrafts,
    queryFn: fetchLocalStories,
    enabled: !isLiveMode,
    initialData: () => queryClient.getQueryData<Story[]>(queryKeys.stories.localDrafts) ?? [],
    refetchOnMount: "always",
    staleTime: 0,
  });
  const localStoryDetailQuery = useQuery<Story | null>({
    queryKey: queryKeys.stories.localDetail(storyId ?? "unknown"),
    queryFn: () => fetchLocalStory(storyId ?? ""),
    enabled: !isLiveMode && !isProfilePhotoStory && Boolean(storyId),
    initialData: () => {
      if (!storyId || isProfilePhotoStory) return null;
      return routeStory
        ?? queryClient.getQueryData<Story>(queryKeys.stories.localDetail(storyId))
        ?? queryClient.getQueryData<Story[]>(queryKeys.stories.localDrafts)?.find((story) => story.id === storyId)
        ?? null;
    },
    refetchOnMount: "always",
    staleTime: 0,
  });
  const liveStoriesQuery = useQuery<Story[]>({
    queryKey: queryKeys.stories.live,
    queryFn: fetchLiveStories,
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    initialData: () => queryClient.getQueryData<Story[]>(queryKeys.stories.live) ?? [],
    refetchOnMount: "always",
    staleTime: 30_000,
  });
  const liveStoryDetailQuery = useQuery<Story | null>({
    queryKey: queryKeys.stories.detail(storyId ?? "unknown"),
    queryFn: () => fetchLiveStory(storyId ?? ""),
    enabled: isLiveMode && !isProfilePhotoStory && Boolean(storyId) && !isCurrentUserLoading,
    initialData: () => {
      if (!storyId || isProfilePhotoStory) return null;
      return routeStory
        ?? queryClient.getQueryData<Story>(queryKeys.stories.detail(storyId))
        ?? queryClient.getQueryData<Story[]>(queryKeys.stories.live)?.find((story) => story.id === storyId)
        ?? null;
    },
    refetchOnMount: "always",
    staleTime: 0,
  });
  const storyNow = useStoryExpiryClock([
    ...(liveStoriesQuery.data ?? []),
    ...(liveStoryDetailQuery.data ? [liveStoryDetailQuery.data] : []),
  ], isLiveMode && !isProfilePhotoStory);
  const canShowStory = useCallback((story: Pick<Story, "userId" | "isOwn"> & Partial<Story>) => {
    if (isLiveMode && story.id && isStoryExpired({ ...story, id: story.id }, storyNow)) return false;
    if (story.isOwn || isSameLiveUserId(story.userId, currentUser.id) || isSameLiveUserId(story.userId, liveCurrentUserId)) {
      return true;
    }

    if (isLiveMode) {
      return true;
    }

    const profile = profiles.find((item) => isSameLiveUserId(item.id, story.userId));
    return Boolean(profile && isPublicProfile(profile));
  }, [currentUser.id, isLiveMode, liveCurrentUserId, profiles, storyNow]);
  const stories = useMemo(() => {
    const sourceStories = isLiveMode ? liveStoriesQuery.data ?? [] : localStoriesQuery.data ?? [];
    const requestedStory = isLiveMode
      ? liveStoryDetailQuery.data ?? routeStory
      : routeStory ?? localStoryDetailQuery.data;
    const mergedStories = requestedStory
      ? [requestedStory, ...sourceStories.filter((story) => story.id !== requestedStory.id)]
      : sourceStories;

    return mergedStories.filter(canShowStory);
  }, [canShowStory, isLiveMode, liveStoriesQuery.data, liveStoryDetailQuery.data, localStoriesQuery.data, localStoryDetailQuery.data, routeStory]);
  const requestedStoryId = storyId ?? stories.find((s) => fallbackStoryUserId && isSameLiveUserId(s.userId, fallbackStoryUserId))?.id;
  const initialIndex = stories.findIndex((s) => s.id === requestedStoryId);
  const isProfilePhotoUnavailable = isProfilePhotoStory
    && Boolean(profilePhotoUserId)
    && !canShowStory({ userId: profilePhotoUserId ?? "", isOwn: false });
  const isWaitingForRequestedStory = !isProfilePhotoStory
    && Boolean(storyId || fallbackStoryUserId)
    && initialIndex < 0
    && (isLiveMode ? liveStoriesQuery.isFetching || liveStoryDetailQuery.isFetching : localStoriesQuery.isFetching || localStoryDetailQuery.isFetching);
  const hasMissingStory = (!isProfilePhotoStory && (!requestedStoryId || (initialIndex < 0 && !isWaitingForRequestedStory))) || isProfilePhotoUnavailable;
  const [currentStoryIdx, setCurrentStoryIdx] = useState(Math.max(0, initialIndex));
  const [hasNavigatedWithinStory, setHasNavigatedWithinStory] = useState(false);
  const [isReplyInputFocused, setIsReplyInputFocused] = useState(false);
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [sentReply, setSentReply] = useState<string | null>(null);
  const [liked, setLiked] = useState(false);
  const [isLiking, setIsLiking] = useState(false);
  const [translationPausedStoryId, setTranslationPausedStoryId] = useState<string | null>(null);
  const [isHoldingStory, setIsHoldingStory] = useState(false);
  const heldStoryPress = useRef(false);
  const progressStoryId = useRef<string | undefined>(undefined);
  const progressAnim = useRef(new Animated.Value(0)).current;
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const heartScale = useRef(new Animated.Value(1)).current;
  const replyInputRef = useRef<React.ElementRef<typeof TextInput>>(null);
  const sentReplyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncedStoryIdRef = useRef<string | undefined>(undefined);

  const displayedStoryIdx = !isProfilePhotoStory && !hasNavigatedWithinStory && initialIndex >= 0
    ? initialIndex
    : currentStoryIdx;
  const currentStory = useMemo(() => isProfilePhotoStory
    ? ({
      id: "profile-photo",
      userId: profilePhotoUserId,
      userName: profilePhotoUserName ?? "Profile photo",
      userAvatar: profilePhotoUserAvatar ?? profilePhoto ?? "",
    })
    : stories[displayedStoryIdx], [displayedStoryIdx, isProfilePhotoStory, profilePhoto, profilePhotoUserAvatar, profilePhotoUserId, profilePhotoUserName, stories]);
  const localStoryImage = !isProfilePhotoStory && currentStory && "imageUrl" in currentStory ? currentStory.imageUrl : undefined;
  const storyImage = isProfilePhotoStory ? profilePhoto : localStoryImage;
  const storyCaption = !isProfilePhotoStory && currentStory && "caption" in currentStory ? currentStory.caption : undefined;
  const storyTime = !isProfilePhotoStory && currentStory && "createdAt" in currentStory
    ? formatStoryTime(currentStory.createdAt)
    : isProfilePhotoStory ? "Profile photo" : "Just now";
  const storyNameIsLabel = isProfilePhotoStory ? !profilePhotoUserName : Boolean(currentStory && "isOwn" in currentStory && currentStory.isOwn);
  const storyDisplayName = isProfilePhotoStory ? currentStory?.userName : storyNameIsLabel ? "Your Story" : currentStory?.userName;
  const currentStoryUserId = isProfilePhotoStory
    ? profilePhotoUserId
    : currentStory && "userId" in currentStory
      ? currentStory.userId
      : undefined;
  const liveStoryUserId = currentStoryUserId ? toLiveUserId(currentStoryUserId) : null;
  const hasReplyRecipient = Boolean(currentStoryUserId && liveStoryUserId && liveCurrentUserId && liveStoryUserId !== liveCurrentUserId);
  const isReplyFocused = useIsFocused();
  const replyForeground = useMessageForeground();
  const replyAccount = useSettingsAccount(liveCurrentUserId, JSON.stringify([dataSourceMode, currentStory?.id, liveStoryUserId, isReplyFocused]));
  const replyPending = useRef<typeof replyAccount | null>(null);
  const isReplyCurrent = useCallback(() => replyAccount.isCurrent() && isReplyFocused && replyForeground.isCurrent(), [isReplyFocused, replyAccount, replyForeground]);
  const replyScope = hasReplyRecipient && liveStoryUserId && currentStory?.id && !hasMissingStory
    ? storyReplyDraftScope(isLiveMode ? "live" : "local", liveCurrentUserId, liveStoryUserId, currentStory.id) : null;
  const replyDraft = useChatDraft(replyScope, "");
  const { text: replyText, setText: setReplyText } = replyDraft;
  const [replyRecoveryRevision, setReplyRecoveryRevision] = useState(0);
  const [replyRecovery, setReplyRecovery] = useState<{ account: typeof replyAccount; foreground: typeof replyForeground; error: string | null } | null>(null);
  const currentReplyRecovery = replyRecovery?.account === replyAccount && replyRecovery.foreground === replyForeground ? replyRecovery : null;
  const replyStorageError = replyDraft.error ?? currentReplyRecovery?.error;
  const isReplyReady = replyDraft.ready && Boolean(currentReplyRecovery) && !replyStorageError;
  const replyNavigation = useUnsavedChanges(Boolean(replyDraft.error), replyDraft.saving, replyAccount.isCurrent, { kind: "draft", scope: replyScope });
  const replyLeave = useRef(replyNavigation.requestLeave);
  replyLeave.current = replyNavigation.requestLeave;
  useEffect(() => { setIsSendingReply(false); }, [replyAccount]);
  useEffect(() => {
    if (!replyScope || !liveStoryUserId || !replyDraft.ready || !isReplyCurrent() || replyPending.current === replyAccount) return;
    let active = true;
    setReplyRecovery(null);
    const isCurrent = () => active && isReplyCurrent();
    void recoverStoryReply({ mode: isLiveMode ? "live" : "local", owner: liveCurrentUserId, recipient: liveStoryUserId, scope: replyScope, isCurrent })
      .then(() => { if (isCurrent()) setReplyRecovery({ account: replyAccount, foreground: replyForeground, error: null }); })
      .catch((error: unknown) => {
        if (isCurrent()) setReplyRecovery({ account: replyAccount, foreground: replyForeground,
          error: error instanceof Error ? error.message : "Saved messages could not be read. Nothing was deleted." });
      });
    return () => { active = false; };
  }, [isLiveMode, isReplyCurrent, liveCurrentUserId, liveStoryUserId, replyAccount, replyDraft.ready, replyForeground, replyRecoveryRevision, replyScope]);
  const retryReplyStorage = () => {
    if (!isReplyCurrent() || isSendingReply) return;
    replyDraft.retry();
    setReplyRecoveryRevision(value => value + 1);
  };
  const replyPlaceholder = hasReplyRecipient
    ? `Reply to ${currentStory?.userName ?? "story"}...`
    : "Replies unavailable for this story";
  const storyLikeId = isProfilePhotoStory ? `profile-photo:${profilePhotoUserId ?? "unknown"}:${profilePhoto ?? ""}` : currentStory?.id ?? "";
  const storyInteractionAccount = useSettingsAccount(liveCurrentUserId, JSON.stringify([dataSourceMode, storyLikeId]));
  const likePending = useRef<typeof storyInteractionAccount | null>(null);
  const isCurrentUserStory = Boolean(currentStoryUserId && (isSameLiveUserId(currentStoryUserId, currentUser.id) || isSameLiveUserId(currentStoryUserId, liveCurrentUserId)));
  const canDeleteLocalStory = !isLiveMode && !isProfilePhotoStory && isCurrentUserStory && Boolean(currentStory?.id) && currentStory?.id !== "s0";
  const canDeleteLiveStory = isLiveMode && !isProfilePhotoStory && isCurrentUserStory && Boolean(currentStory?.id);
  const canDeleteCurrentStory = isLiveMode ? canDeleteLiveStory : canDeleteLocalStory;
  const storyLikeQuery = useQuery<boolean>({
    queryKey: isLiveMode && !isProfilePhotoStory ? queryKeys.stories.liveLike(liveCurrentUserId, storyLikeId) : queryKeys.stories.localLike(liveCurrentUserId, storyLikeId),
    queryFn: async ({ signal }) => {
      if (!storyInteractionAccount.isCurrent() || signal.aborted) throw new Error("Could not load story like");
      const result = isLiveMode && !isProfilePhotoStory ? await fetchLiveStoryLike(storyLikeId, liveCurrentUserId) : await fetchLocalStoryLike(liveCurrentUserId, storyLikeId);
      if (!storyInteractionAccount.isCurrent() || signal.aborted) throw new Error("Could not load story like");
      return result;
    },
    enabled: Boolean(storyLikeId) && Boolean(liveCurrentUserId) && !hasMissingStory && (!isLiveMode || !isCurrentUserLoading),
    refetchOnMount: "always",
    staleTime: Infinity,
    retry: false,
  });
  const storyLikeReadBlocked = !storyLikeQuery.isSuccess || typeof storyLikeQuery.data !== "boolean" || !liveCurrentUserId;
  const handleRetryStoryLike = () => {
    if (!storyInteractionAccount.isCurrent() || !liveCurrentUserId || storyLikeQuery.isFetching || isLiking) return;
    void storyLikeQuery.refetch().catch(() => {});
  };

  const clearSentReplyTimeout = useCallback(() => {
    if (sentReplyTimeoutRef.current) {
      clearTimeout(sentReplyTimeoutRef.current);
      sentReplyTimeoutRef.current = null;
    }
  }, []);

  const showSentReply = useCallback((message: string) => {
    clearSentReplyTimeout();
    setSentReply(message);
    sentReplyTimeoutRef.current = setTimeout(() => {
      setSentReply(null);
      sentReplyTimeoutRef.current = null;
    }, 1800);
  }, [clearSentReplyTimeout]);

  useEffect(() => () => {
    clearSentReplyTimeout();
  }, [clearSentReplyTimeout]);

  const goNext = useCallback(() => {
    replyLeave.current(() => {
      if (isProfilePhotoStory) {
        goBackOrReplace("/");
        return;
      }
      setHasNavigatedWithinStory(true);
      if (displayedStoryIdx < stories.length - 1) setCurrentStoryIdx(displayedStoryIdx + 1);
      else goBackOrReplace("/");
    });
  }, [displayedStoryIdx, isProfilePhotoStory, stories.length]);

  const startProgress = useCallback((from = 0) => {
    progressAnim.setValue(from);
    animRef.current = Animated.timing(progressAnim, { toValue: 1, duration: STORY_DURATION * (1 - from), useNativeDriver: false });
    animRef.current.start(({ finished }) => { if (finished) goNext(); });
  }, [goNext, progressAnim]);

  const goPrev = useCallback(() => {
    replyLeave.current(() => {
      if (!isProfilePhotoStory && displayedStoryIdx > 0) {
        setHasNavigatedWithinStory(true);
        setCurrentStoryIdx(displayedStoryIdx - 1);
      }
    });
  }, [displayedStoryIdx, isProfilePhotoStory]);

  const shouldPauseProgress = isHoldingStory || !isReplyFocused || hasMissingStory || translationPausedStoryId === currentStory?.id || !replyForeground.active || isWaitingForRequestedStory || isReplyInputFocused || replyText.trim().length > 0
    || (hasReplyRecipient && !isReplyReady) || isSendingReply || storyLikeQuery.isError || storyLikeQuery.isFetching || isLiking;

  useFocusEffect(
    useCallback(() => {
      setHasNavigatedWithinStory(false);
      if (!isProfilePhotoStory && requestedStoryId && initialIndex >= 0) {
        setCurrentStoryIdx(initialIndex);
        syncedStoryIdRef.current = requestedStoryId;
      }
    }, [initialIndex, isProfilePhotoStory, requestedStoryId])
  );
  const isSyntheticStory = isSyntheticActivityId(currentStory?.id);

  useEffect(() => {
    setHasNavigatedWithinStory(false);
    if (!isProfilePhotoStory && requestedStoryId && initialIndex >= 0 && syncedStoryIdRef.current !== requestedStoryId) {
      setCurrentStoryIdx(initialIndex);
      syncedStoryIdRef.current = requestedStoryId;
    }
  }, [initialIndex, isProfilePhotoStory, requestedStoryId]);

  useEffect(() => {
    let cancelled = false;
    animRef.current?.stop();
    progressAnim.stopAnimation((value) => {
      if (cancelled) return;
      const changedStory = progressStoryId.current !== currentStory?.id;
      progressStoryId.current = currentStory?.id;
      if (changedStory) progressAnim.setValue(0);
      if (!shouldPauseProgress) startProgress(changedStory ? 0 : value);
    });

    return () => {
      cancelled = true;
      animRef.current?.stop();
    };
  }, [currentStory?.id, progressAnim, shouldPauseProgress, startProgress]);

  useEffect(() => {
    setIsSendingReply(false);
    setTranslationPausedStoryId(null);
    clearSentReplyTimeout();
    setSentReply(null);
    setIsReplyInputFocused(false);
    replyInputRef.current?.blur();
    setLiked(false);
    setIsLiking(false);
  }, [clearSentReplyTimeout, dataSourceMode, liveCurrentUserId, storyLikeId]);

  useEffect(() => {
    if (likePending.current !== storyInteractionAccount && !storyLikeReadBlocked && typeof storyLikeQuery.data === "boolean") {
      setLiked(storyLikeQuery.data);
    }
  }, [storyLikeQuery.data, storyLikeId, storyLikeReadBlocked, storyInteractionAccount]);

  useEffect(() => {
    if (!isLiveMode || isProfilePhotoStory || hasMissingStory || !currentStory?.id || isCurrentUserStory || !liveCurrentUserId) {
      return;
    }

    const storyToMark = currentStory.id;
    let active = true;
    void markLiveStoryViewed(storyToMark, liveCurrentUserId)
      .then(() => {
        if (!active || !storyInteractionAccount.isCurrent()) return;
        queryClient.setQueryData<Story[]>(queryKeys.stories.live, (previous = []) =>
          previous.map((story) => story.id === storyToMark ? { ...story, seen: true, hasNew: false } : story),
        );
        queryClient.setQueryData<Story | null>(queryKeys.stories.detail(storyToMark), (previous) =>
          previous ? { ...previous, seen: true, hasNew: false } : previous,
        );
      })
      .catch(() => {
        // Viewing should never interrupt the story itself; the next refresh will retry status.
      });
    return () => { active = false; };
  }, [currentStory?.id, hasMissingStory, isCurrentUserStory, isLiveMode, isProfilePhotoStory, liveCurrentUserId, queryClient, storyInteractionAccount]);

  const handleStoryPressIn = useCallback(() => {
    heldStoryPress.current = false;
    animRef.current?.stop();
    setIsHoldingStory(true);
  }, []);
  const handleStoryPressOut = useCallback(() => setIsHoldingStory(false), []);
  const handleStoryLongPress = useCallback(() => { heldStoryPress.current = true; }, []);
  const handleTap = useCallback((side: "left" | "right") => {
    if (heldStoryPress.current) return;
    animRef.current?.stop();
    if (side === "right") goNext(); else goPrev();
  }, [goNext, goPrev]);
  const handleLike = useCallback(async () => {
    if (!storyInteractionAccount.isCurrent() || likePending.current === storyInteractionAccount || !storyLikeId || !liveCurrentUserId) return;
    if (storyLikeReadBlocked || storyLikeQuery.isError || typeof storyLikeQuery.data !== "boolean") {
      showSentReply("Could not save story like");
      return;
    }
    likePending.current = storyInteractionAccount;
    setIsLiking(true);
    const nextLiked = !liked;
    const queryKey = isLiveMode && !isProfilePhotoStory ? queryKeys.stories.liveLike(liveCurrentUserId, storyLikeId) : queryKeys.stories.localLike(liveCurrentUserId, storyLikeId);
    try {
      await queryClient.cancelQueries({ queryKey });
      if (!storyInteractionAccount.isCurrent()) return;
      if (isLiveMode && !isProfilePhotoStory) {
        const confirmed = await setLiveStoryLike(storyLikeId, nextLiked, liveCurrentUserId);
        if (confirmed !== nextLiked) throw new Error("Could not save story like");
      } else {
        const saved = await saveLocalStoryLike(liveCurrentUserId, storyLikeId, nextLiked);
        if (saved.userId !== liveCurrentUserId || saved.storyId !== storyLikeId || saved.liked !== nextLiked) throw new Error("Could not save story like");
      }
      if (!storyInteractionAccount.isCurrent()) return;
      // Cache maintenance must not turn a confirmed write into a failed-save message.
      try { await queryClient.cancelQueries({ queryKey }); } catch { /* Keep the confirmed result. */ }
      if (!storyInteractionAccount.isCurrent()) return;
      try { queryClient.setQueryData<boolean>(queryKey, nextLiked); } catch { /* Retry reads independently. */ }
      setLiked(nextLiked);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      if (!reducedMotion) Animated.sequence([
        Animated.timing(heartScale, { toValue: 1.4, duration: 100, useNativeDriver: USE_NATIVE_DRIVER }),
        Animated.spring(heartScale, { toValue: 1, speed: 15, bounciness: 10, useNativeDriver: USE_NATIVE_DRIVER }),
      ]).start();
    } catch {
      if (storyInteractionAccount.isCurrent()) showSentReply("Could not save story like");
    } finally {
      if (likePending.current === storyInteractionAccount) likePending.current = null;
      if (storyInteractionAccount.isCurrent()) setIsLiking(false);
    }
  }, [heartScale, isLiveMode, isProfilePhotoStory, liked, liveCurrentUserId, queryClient, showSentReply, storyLikeId, storyInteractionAccount, storyLikeQuery.data, storyLikeQuery.isError, storyLikeReadBlocked, reducedMotion]);
  const handleReply = useCallback(async () => {
    if (!isReplyCurrent() || !isReplyReady || replyPending.current === replyAccount || isSendingReply || !replyText.trim()) return;
    if (!hasReplyRecipient || !liveStoryUserId || !replyScope || !currentStory?.id) {
      showSentReply("Replies unavailable for this story");
      return;
    }
    const text = replyText.trim();
    replyPending.current = replyAccount;
    setIsSendingReply(true);
    try {
      const result = await sendStoryReply({ mode: isLiveMode ? "live" : "local", owner: liveCurrentUserId,
        recipient: liveStoryUserId, scope: replyScope, text, storyId: currentStory.id, synthetic: isSyntheticStory,
        capture: () => replyDraft.captureSend(text), isAccountCurrent: replyAccount.isCurrent, isCurrent: isReplyCurrent });
      if (!result || !isReplyCurrent()) return;
      try {
        void queryClient.invalidateQueries({ queryKey: ["message-conversations", dataSourceMode === "live" ? "live" : "local", liveCurrentUserId] }).catch(() => undefined);
      } catch { /* Inbox refresh cannot undo a durably confirmed reply. */ }
      if (dataSourceMode === "live") {
        const sentMessage = result.live;
        try {
          if (sentMessage) queryClient.setQueryData<LiveMessage[]>(
            queryKeys.messages.thread(liveCurrentUserId, liveStoryUserId),
            (previous = []) => previous.some(item => item.id === sentMessage.id) ? previous : [...previous, sentMessage],
          );
          else void queryClient.invalidateQueries({ queryKey: queryKeys.messages.thread(liveCurrentUserId, liveStoryUserId) }).catch(() => {});
          if (sentMessage) cachePagedMessage(queryClient, liveCurrentUserId, liveStoryUserId, sentMessage);
        } catch { /* A cache refresh cannot undo a durably confirmed reply. */ }
        showSentReply(isSyntheticStory ? "Reply saved in AI test chat" : "Reply sent");
      } else {
        const nextMessages = result.local ?? [];
        try {
          queryClient.setQueryData<ChatMessage[]>(queryKeys.messages.localThread(liveCurrentUserId, liveStoryUserId),
            (previous = []) => [...nextMessages, ...previous.filter(item => !nextMessages.some(saved => saved.id === item.id))]);
        } catch { /* The stored thread is read again when chat opens. */ }
        showSentReply("Reply sent to chat");
      }
      setIsReplyInputFocused(false);
      replyInputRef.current?.blur();
    } catch (error) {
      if (isReplyCurrent()) showSentReply(dataSourceMode === "live"
        ? error instanceof Error ? error.message : "Could not send reply"
        : "Could not save reply");
    } finally {
      if (replyPending.current === replyAccount) replyPending.current = null;
      if (replyAccount.isCurrent()) {
        setIsSendingReply(false);
        setReplyRecoveryRevision(value => value + 1);
      }
    }
  }, [currentStory?.id, dataSourceMode, hasReplyRecipient, isLiveMode, isReplyCurrent, isReplyReady, isSendingReply, isSyntheticStory, liveCurrentUserId, liveStoryUserId, queryClient, replyAccount, replyDraft, replyScope, replyText, showSentReply]);

  const handleDeleteStory = useCallback(() => {
    if (!currentStory?.id) {
      return;
    }

    if (isLiveMode && !canDeleteLiveStory) {
      showAppAlert(t("Story cannot be deleted"), t("Only your own stories can be removed."), t("OK"));
      return;
    }

    if (!isLiveMode && !canDeleteLocalStory) {
      showAppAlert(t("Story cannot be deleted"), t("This story is not available for local removal."), t("OK"));
      return;
    }

    const storyToDelete = currentStory;
    confirmAppAction(t("Delete story?"), t(isLiveMode ? "This removes your story from the live feed." : "This removes your local story from the feed preview."), t("Delete"), () => {
      const deleteStory = isLiveMode
        ? deleteLiveStory(storyToDelete.id).then(() => [])
        : removeLocalStory(storyToDelete.id, liveCurrentUserId);
      void deleteStory
        .then((nextStories) => {
          if (isLiveMode) {
            queryClient.setQueryData<Story | null>(queryKeys.stories.detail(storyToDelete.id), null);
            void queryClient.invalidateQueries({ queryKey: queryKeys.stories.live });
          } else {
            queryClient.setQueryData<Story[]>(queryKeys.stories.localDrafts, nextStories);
            queryClient.setQueryData<Story | null>(queryKeys.stories.localDetail(storyToDelete.id), null);
          }
          showAppAlert(t("Story deleted"), t(isLiveMode ? "Your story was removed." : "Your local story was removed."), t("OK"));
          goBackOrReplace("/");
        })
        .catch(() => showAppAlert(t("Could not delete story"), t("Try again from the story viewer."), t("OK")));
    }, t("Cancel"));
  }, [canDeleteLiveStory, canDeleteLocalStory, currentStory, isLiveMode, liveCurrentUserId, queryClient, t]);

  if (usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  if (isWaitingForRequestedStory) {
    return (
      <View style={styles.screen}><Stack.Screen options={{ headerShown: false }} />
        <View style={styles.errorState}>
          <Text style={styles.errorTitle}>Loading story...</Text>
        </View>
      </View>
    );
  }

  if (!currentStory || hasMissingStory) {
    return (
      <View style={styles.screen}><Stack.Screen options={{ headerShown: false }} />
        <View style={styles.errorState}>
          <Text style={styles.errorTitle}>Story not found</Text>
          <Text style={styles.errorText}>This story may have expired or is no longer available.</Text>
          <TouchableOpacity
            testID="story-missing-back"
            accessibilityRole="button"
            accessibilityLabel="Back to feed"
            onPress={() => goBackOrReplace("/")}
            style={[styles.closeBtn, { backgroundColor: colors.primary }]}
          >
            <Text style={styles.closeBtnText}>Back to feed</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}><Stack.Screen options={{ headerShown: false }} />
      {storyImage ? (
        <Image source={{ uri: storyImage }} style={[styles.storyImage, { width: windowWidth, height: windowHeight }]} contentFit="cover" transition={Platform.OS === "web" ? 0 : 200} />
      ) : (
        <View style={[styles.storyImage, styles.emptyStoryBackdrop, { width: windowWidth, height: windowHeight }]} />
      )}
      <LinearGradient colors={["rgba(16,23,19,0.76)", "transparent", "transparent", "rgba(16,23,19,0.68)"]} locations={[0, 0.2, 0.8, 1]} style={styles.overlay} />
      <View style={styles.tapZones}>
        <TouchableOpacity testID="story-previous" accessibilityRole="button" accessibilityLabel="Previous story" style={styles.tapLeft} activeOpacity={1} onPressIn={handleStoryPressIn} onPressOut={handleStoryPressOut} onLongPress={handleStoryLongPress} onPress={() => handleTap("left")} />
        <TouchableOpacity testID="story-next" accessibilityRole="button" accessibilityLabel="Next story" style={styles.tapRight} activeOpacity={1} onPressIn={handleStoryPressIn} onPressOut={handleStoryPressOut} onLongPress={handleStoryLongPress} onPress={() => handleTap("right")} />
      </View>
      <View style={[styles.topSection, { top: Math.max(insets.top + 8, 20) }]}>
        <View style={styles.progressRow}>
          {(isProfilePhotoStory ? [currentStory] : stories).map((_, idx) => (
            <View key={idx} style={styles.progressTrack}>
              <View style={[styles.progressFill, idx < displayedStoryIdx && styles.progressDone, idx > displayedStoryIdx && styles.progressEmpty]} />
              {idx === displayedStoryIdx && <Animated.View style={[styles.progressFillAnimated, { width: progressAnim.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) }]} />}
            </View>
          ))}
        </View>
        <View style={styles.userRow}>
          <Avatar uri={currentStory.userAvatar} name={currentStory.userName} style={[styles.userAvatar, { borderColor: colors.primary }]} />
          <View style={styles.userInfo}>
            <Text translate={storyNameIsLabel} style={styles.userName}>{storyDisplayName}</Text>
            <Text style={styles.storyTime}>{storyTime}</Text>
          </View>
          {isCurrentUserStory && !isProfilePhotoStory ? (
            <TouchableOpacity
              testID="story-delete-button"
              accessibilityRole="button"
              style={[styles.closeButton, !canDeleteCurrentStory && styles.ownerActionDisabled]}
              accessibilityLabel={canDeleteCurrentStory ? "Delete story" : "Story deletion unavailable"}
              accessibilityState={{ disabled: !canDeleteCurrentStory }}
              aria-disabled={!canDeleteCurrentStory}
              onPress={handleDeleteStory}
              activeOpacity={canDeleteCurrentStory ? 0.7 : 1}
            >
              <Trash2 size={20} color="#F5F7F2" />
            </TouchableOpacity>
          ) : !isProfilePhotoStory && currentStory?.id ? (
            <TouchableOpacity
              testID="story-report-button"
              accessibilityRole="button"
              style={styles.closeButton}
              accessibilityLabel="Report story"
              onPress={() => {
                animRef.current?.stop();
                router.push({ pathname: "/report", params: { targetType: "story", targetId: currentStory.id } });
              }}
              activeOpacity={0.7}
            >
              <Flag size={20} color="#F5F7F2" />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity testID="story-close-button" accessibilityRole="button" style={styles.closeButton} accessibilityLabel="Close story" onPress={() => replyLeave.current(() => goBackOrReplace("/"))} activeOpacity={0.7}><X size={22} color="#F5F7F2" /></TouchableOpacity>
        </View>
      </View>
      <KeyboardAvoidingView testID="story-keyboard-frame" behavior={Platform.OS === "web" ? undefined : "padding"} style={styles.composerFrame} pointerEvents="box-none">
        <View style={styles.composerSpace} pointerEvents="box-none">
      <View style={[styles.bottomSection, { bottom: Math.max(insets.bottom + 8, 20) }]}>
        {isSyntheticStory ? (
          <View testID="story-ai-test-disclosure" style={styles.syntheticStoryNotice}>
            <Text style={styles.syntheticStoryNoticeText}>AI test story. Replies are saved in a one-way test chat; no real person receives or answers them.</Text>
          </View>
        ) : null}
        {storyCaption ? (
          <View style={styles.captionCard}>
            <StoryCaptionTranslation id={currentStory.id} ownerId={currentStoryUserId ?? ""} memberId={liveCurrentUserId}
              caption={storyCaption} eligible={isLiveMode && !isProfilePhotoStory && !isCurrentUserLoading && !isCurrentUserError}
              isAccessible={() => isReplyCurrent() && !hasMissingStory && !isWaitingForRequestedStory
                && !liveStoriesQuery.isError && !liveStoriesQuery.isFetching
                && (currentStory.id !== storyId || (!liveStoryDetailQuery.isError && !liveStoryDetailQuery.isFetching))}
              onAction={() => { animRef.current?.stop(); setTranslationPausedStoryId(currentStory.id); }}>
              {text => <Text translate={false} style={styles.captionText} numberOfLines={4}>{text}</Text>}
            </StoryCaptionTranslation>
          </View>
        ) : null}
        {sentReply && (
          <View testID="story-reply-status" style={styles.sentReplyToast}>
            <Text translate={false} style={styles.sentReplyText}>{sentReply}</Text>
          </View>
        )}
        {storyLikeQuery.isError ? (
          <View testID="story-like-load-error" style={styles.likeLoadError}>
            <Text accessibilityRole="alert" style={[styles.sentReplyText, { flex: 1, minWidth: 0, paddingVertical: 8 }]}>Could not load story like</Text>
            <TouchableOpacity testID="story-like-retry" accessibilityRole="button" accessibilityLabel="Retry loading reactions"
              accessibilityState={{ disabled: storyLikeQuery.isFetching || isLiking, busy: storyLikeQuery.isFetching }}
              disabled={storyLikeQuery.isFetching || isLiking} onPress={handleRetryStoryLike} style={styles.likeRetry}>
              <RefreshCw size={18} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        ) : null}
        {replyStorageError ? (
          <View testID="story-reply-storage-error" style={styles.likeLoadError}>
            <Text accessibilityRole="alert" style={[styles.sentReplyText, { flex: 1, minWidth: 0, paddingVertical: 8 }]}>{replyStorageError}</Text>
            <TouchableOpacity testID="story-reply-storage-retry" accessibilityRole="button" accessibilityLabel="Retry"
              disabled={isSendingReply || replyDraft.saving} accessibilityState={{ disabled: isSendingReply || replyDraft.saving }}
              onPress={retryReplyStorage} style={styles.likeRetry}><RefreshCw size={18} color="#FFFFFF" /></TouchableOpacity>
          </View>
        ) : null}
        <View style={styles.replyRow}>
          <View style={[styles.replyInputWrap, { borderColor: colors.isDark ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.2)' }]}>
            {hasReplyRecipient ? <TextInput
              ref={replyInputRef}
              testID="story-reply-input"
              accessibilityLabel="Story reply"
              accessibilityHint={isSyntheticStory ? "Reply in AI test chat..." : replyPlaceholder}
              style={[styles.replyInput, !replyDraft.ready && styles.replyActionDisabled, WEB_TEXT_INPUT_RESET]}
              placeholder="Reply"
              placeholderTextColor="rgba(255,255,255,0.4)"
              value={replyText}
              onChangeText={setReplyText}
              accessibilityState={{ disabled: !hasReplyRecipient || !replyDraft.ready }}
              aria-disabled={!hasReplyRecipient || !replyDraft.ready}
              editable={hasReplyRecipient && replyDraft.ready}
              maxLength={4000}
              onFocus={() => setIsReplyInputFocused(true)}
              onBlur={() => setIsReplyInputFocused(false)}
              returnKeyType="send"
              onSubmitEditing={handleReply}
            /> : <Text testID="story-reply-unavailable" style={styles.replyUnavailable}>{replyPlaceholder}</Text>}
          </View>
          <Animated.View style={{ transform: [{ scale: heartScale }] }}>
            <TouchableOpacity testID="story-like-button" accessibilityRole="button" accessibilityState={{ disabled: isLiking || storyLikeReadBlocked, busy: isLiking || storyLikeQuery.isFetching, selected: storyLikeReadBlocked ? undefined : liked }} disabled={isLiking || storyLikeReadBlocked} style={[styles.replyAction, storyLikeReadBlocked && styles.replyActionDisabled]} activeOpacity={0.7} accessibilityLabel={liked ? "Unlike story" : "Like story"} onPress={handleLike}>
              <Heart size={22} color={liked ? colors.primary : "#F5F7F2"} fill={liked ? colors.primary : "none"} />
            </TouchableOpacity>
          </Animated.View>
          <TouchableOpacity
            testID="story-send-reply"
            accessibilityRole="button"
            style={[styles.replyAction, (!hasReplyRecipient || !isReplyReady || !replyText.trim() || isSendingReply) && styles.replyActionDisabled]}
            activeOpacity={isSendingReply ? 1 : 0.7}
            accessibilityLabel="Send story reply"
            accessibilityState={{ disabled: !hasReplyRecipient || !isReplyReady || !replyText.trim() || isSendingReply, busy: isSendingReply }}
            aria-disabled={!hasReplyRecipient || !isReplyReady || !replyText.trim() || isSendingReply}
            disabled={!hasReplyRecipient || !isReplyReady || !replyText.trim() || isSendingReply}
            onPress={handleReply}
          >
            <Send size={22} color={hasReplyRecipient && isReplyReady && replyText.trim() && !isSendingReply ? colors.primary : "#F5F7F2"} />
          </TouchableOpacity>
        </View>
      </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#000" },
  storyImage: { position: "absolute", backgroundColor: "#101713" },
  emptyStoryBackdrop: { backgroundColor: "#101713" },
  overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  tapZones: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, flexDirection: "row" },
  tapLeft: { flex: 1 }, tapRight: { flex: 2 },
  topSection: { position: "absolute", top: 54, left: 12, right: 12, zIndex: 10 },
  progressRow: { flexDirection: "row", gap: 3, marginBottom: 12 },
  progressTrack: { flex: 1, height: 2.5, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.25)", overflow: "hidden" },
  progressFill: { position: "absolute", top: 0, left: 0, bottom: 0 },
  progressDone: { right: 0, backgroundColor: "#F5F7F2" },
  progressEmpty: { width: 0 },
  progressFillAnimated: { position: "absolute", top: 0, left: 0, bottom: 0, backgroundColor: "#F5F7F2", borderRadius: 2 },
  userRow: { flexDirection: "row", alignItems: "center" },
  userAvatar: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, backgroundColor: "#101713" },
  userInfo: { flex: 1, marginLeft: 10 },
  userName: { color: "#F5F7F2", fontSize: 15, fontWeight: "700" as const },
  storyTime: { color: "rgba(255,255,255,0.6)", fontSize: 12 },
  closeButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(16,23,19,0.62)", justifyContent: "center", alignItems: "center" },
  ownerActionDisabled: { opacity: 0.45 },
  composerFrame: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 10 },
  composerSpace: { flex: 1 },
  bottomSection: { position: "absolute", bottom: 40, left: 12, right: 12, zIndex: 10 },
  captionCard: { backgroundColor: "rgba(0,0,0,0.36)", borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 12 },
  captionText: { color: "#FFFFFF", fontSize: 15, lineHeight: 21, fontWeight: "700" as const },
  syntheticStoryNotice: { backgroundColor: "rgba(0,0,0,0.58)", borderRadius: 8, borderWidth: 1, borderColor: "rgba(255,255,255,0.28)", paddingHorizontal: 12, paddingVertical: 9, marginBottom: 8 },
  syntheticStoryNoticeText: { color: "#FFFFFF", fontSize: 12, lineHeight: 16, fontWeight: "700" as const },
  sentReplyToast: { alignSelf: "center", backgroundColor: "rgba(255,255,255,0.18)", borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7, marginBottom: 10 },
  sentReplyText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" as const },
  replyRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  likeLoadError: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, marginBottom: 8, borderRadius: 8, backgroundColor: "rgba(0,0,0,0.72)" },
  likeRetry: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  replyInputWrap: { flex: 1, backgroundColor: "rgba(255,255,255,0.12)", borderRadius: 8, borderWidth: 1, overflow: "hidden" },
  replyInput: { minHeight: 44, color: "#F5F7F2", fontSize: 14, paddingHorizontal: 18, paddingVertical: Platform.OS === "ios" ? 12 : 10 },
  replyUnavailable: { minHeight: 44, color: "rgba(255,255,255,0.6)", fontSize: 14, lineHeight: 20, paddingHorizontal: 18, paddingVertical: 10 },
  replyAction: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  replyActionDisabled: { opacity: 0.55 },
  errorState: { flex: 1, justifyContent: "center", alignItems: "center", gap: 16 },
  errorTitle: { color: "#F5F7F2", fontSize: 20, fontWeight: "800" as const },
  errorText: { color: "rgba(245,247,242,0.78)", fontSize: 14, lineHeight: 20, textAlign: "center" as const, paddingHorizontal: 32 },
  closeBtn: { minHeight: 44, paddingHorizontal: 24, paddingVertical: 10, borderRadius: 999, justifyContent: "center" },
  closeBtnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" as const },
});


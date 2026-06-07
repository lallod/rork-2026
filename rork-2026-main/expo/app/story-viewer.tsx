import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Animated, TextInput, Platform, useWindowDimensions } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { X, Heart, Send } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "@/lib/ui/haptics";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useTheme } from "@/contexts/ThemeContext";
import { queryKeys } from "@/lib/api/queryKeys";
import { sendLiveMessage, type LiveMessage } from "@/lib/api/social";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { firstParam } from "@/lib/routing/params";
import type { ChatMessage } from "@/mocks/chatMessages";
import { mockStories, type Story } from "@/mocks/stories";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalStories, fetchLocalStory } from "@/lib/feed/localFeed";
import { fetchLocalStoryLike, saveLocalStoryLike } from "@/lib/feed/localStoryLikes";
import { appendLocalChatMessage } from "@/lib/messages/localThreads";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";

const USE_NATIVE_DRIVER = Platform.OS !== "web";
const STORY_IMAGES = [
  "https://images.unsplash.com/photo-1570168007204-dfb528c6958f?w=800&h=1200&fit=crop",
  "https://images.unsplash.com/photo-1533174072545-7a4b6ad7a6c3?w=800&h=1200&fit=crop",
  "https://images.unsplash.com/photo-1487958449943-2429e8be8625?w=800&h=1200&fit=crop",
  "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=800&h=1200&fit=crop",
  "https://images.unsplash.com/photo-1513364776144-60967b0f800f?w=800&h=1200&fit=crop",
];
const STORY_DURATION = 5000;

function getStoryRouteParam(paramsValue: string | string[] | undefined, key: string) {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    return new URLSearchParams(window.location.search).get(key) ?? firstParam(paramsValue);
  }

  return firstParam(paramsValue);
}

export default function StoryViewerScreen() {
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
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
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
  const canShowStory = useCallback((story: Pick<Story, "userId" | "isOwn">) => {
    if (story.isOwn || isSameLiveUserId(story.userId, currentUser.id)) {
      return true;
    }

    const profile = profiles.find((item) => isSameLiveUserId(item.id, story.userId));
    return !profile || isPublicProfile(profile);
  }, [currentUser.id, profiles]);
  const stories = useMemo(() => {
    const localStories = localStoriesQuery.data ?? [];
    const requestedLocalStory = routeStory ?? localStoryDetailQuery.data;
    const mergedLocalStories = requestedLocalStory
      ? [requestedLocalStory, ...localStories.filter((story) => story.id !== requestedLocalStory.id)]
      : localStories;

    return [
      ...mergedLocalStories.filter(canShowStory),
      ...(isLiveMode ? [] : mockStories.filter((s) => !s.isOwn).filter(canShowStory)),
    ];
  }, [canShowStory, isLiveMode, localStoriesQuery.data, localStoryDetailQuery.data, routeStory]);
  const requestedStoryId = storyId ?? stories.find((s) => fallbackStoryUserId && isSameLiveUserId(s.userId, fallbackStoryUserId))?.id;
  const initialIndex = stories.findIndex((s) => s.id === requestedStoryId);
  const isProfilePhotoUnavailable = isProfilePhotoStory
    && Boolean(profilePhotoUserId)
    && !canShowStory({ userId: profilePhotoUserId ?? "", isOwn: false });
  const isWaitingForRequestedStory = !isProfilePhotoStory
    && Boolean(storyId || fallbackStoryUserId)
    && initialIndex < 0
    && (localStoriesQuery.isFetching || localStoryDetailQuery.isFetching);
  const hasMissingStory = (!isProfilePhotoStory && (!requestedStoryId || (initialIndex < 0 && !isWaitingForRequestedStory))) || isProfilePhotoUnavailable;
  const [currentStoryIdx, setCurrentStoryIdx] = useState(Math.max(0, initialIndex));
  const [hasNavigatedWithinStory, setHasNavigatedWithinStory] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [isReplyInputFocused, setIsReplyInputFocused] = useState(false);
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [sentReply, setSentReply] = useState<string | null>(null);
  const [liked, setLiked] = useState(false);
  const progressAnim = useRef(new Animated.Value(0)).current;
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const heartScale = useRef(new Animated.Value(1)).current;
  const replyInputRef = useRef<TextInput>(null);
  const sentReplyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncedStoryIdRef = useRef<string | undefined>(undefined);

  const displayedStoryIdx = !isProfilePhotoStory && !hasNavigatedWithinStory && initialIndex >= 0
    ? initialIndex
    : currentStoryIdx;
  const currentStory = isProfilePhotoStory
    ? {
      id: "profile-photo",
      userId: profilePhotoUserId,
      userName: profilePhotoUserName ?? "Profile photo",
      userAvatar: profilePhotoUserAvatar ?? profilePhoto ?? STORY_IMAGES[0],
    }
    : stories[displayedStoryIdx];
  const localStoryImage = !isProfilePhotoStory && currentStory && "imageUrl" in currentStory ? currentStory.imageUrl : undefined;
  const storyImage = isProfilePhotoStory ? profilePhoto ?? STORY_IMAGES[0] : localStoryImage ?? STORY_IMAGES[displayedStoryIdx % STORY_IMAGES.length];
  const storyCaption = !isProfilePhotoStory && currentStory && "caption" in currentStory ? currentStory.caption : undefined;
  const currentStoryUserId = isProfilePhotoStory
    ? profilePhotoUserId
    : currentStory && "userId" in currentStory
      ? currentStory.userId
      : undefined;
  const liveStoryUserId = currentStoryUserId ? toLiveUserId(currentStoryUserId) : null;
  const hasReplyRecipient = Boolean(currentStoryUserId && liveStoryUserId && liveCurrentUserId && liveStoryUserId !== liveCurrentUserId);
  const replyPlaceholder = hasReplyRecipient
    ? `Reply to ${currentStory?.userName ?? "story"}...`
    : "Replies unavailable for this story";
  const storyLikeId = isProfilePhotoStory ? `profile-photo:${profilePhotoUserId ?? "unknown"}:${profilePhoto ?? ""}` : currentStory?.id ?? "";
  const storyLikeQuery = useQuery<boolean>({
    queryKey: queryKeys.stories.localLike(liveCurrentUserId, storyLikeId),
    queryFn: () => fetchLocalStoryLike(liveCurrentUserId, storyLikeId),
    enabled: Boolean(storyLikeId) && !hasMissingStory && (!isLiveMode || (!isCurrentUserLoading && Boolean(liveCurrentUserId))),
    refetchOnMount: "always",
    staleTime: Infinity,
  });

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
    if (isProfilePhotoStory) {
      goBackOrReplace("/");
      return;
    }
    setHasNavigatedWithinStory(true);
    if (displayedStoryIdx < stories.length - 1) setCurrentStoryIdx(displayedStoryIdx + 1);
    else goBackOrReplace("/");
  }, [displayedStoryIdx, isProfilePhotoStory, stories.length]);

  const startProgress = useCallback(() => {
    progressAnim.setValue(0);
    animRef.current = Animated.timing(progressAnim, { toValue: 1, duration: STORY_DURATION, useNativeDriver: false });
    animRef.current.start(({ finished }) => { if (finished) goNext(); });
  }, [goNext, progressAnim]);

  const goPrev = useCallback(() => {
    if (!isProfilePhotoStory && displayedStoryIdx > 0) {
      setHasNavigatedWithinStory(true);
      setCurrentStoryIdx(displayedStoryIdx - 1);
    }
  }, [displayedStoryIdx, isProfilePhotoStory]);

  const shouldPauseProgress = isWaitingForRequestedStory || isReplyInputFocused || replyText.trim().length > 0;

  useFocusEffect(
    useCallback(() => {
      setHasNavigatedWithinStory(false);
      if (!isProfilePhotoStory && requestedStoryId && initialIndex >= 0) {
        setCurrentStoryIdx(initialIndex);
        syncedStoryIdRef.current = requestedStoryId;
      }
    }, [initialIndex, isProfilePhotoStory, requestedStoryId])
  );

  useEffect(() => {
    setHasNavigatedWithinStory(false);
    if (!isProfilePhotoStory && requestedStoryId && initialIndex >= 0 && syncedStoryIdRef.current !== requestedStoryId) {
      setCurrentStoryIdx(initialIndex);
      syncedStoryIdRef.current = requestedStoryId;
    }
  }, [initialIndex, isProfilePhotoStory, requestedStoryId]);

  useEffect(() => {
    animRef.current?.stop();
    if (!shouldPauseProgress) {
      startProgress();
    }

    return () => {
      animRef.current?.stop();
    };
  }, [displayedStoryIdx, shouldPauseProgress, startProgress]);

  useEffect(() => {
    setReplyText("");
    setIsSendingReply(false);
    clearSentReplyTimeout();
    setSentReply(null);
    setIsReplyInputFocused(false);
    replyInputRef.current?.blur();
    setLiked(false);
  }, [clearSentReplyTimeout, storyLikeId]);

  useEffect(() => {
    if (typeof storyLikeQuery.data === "boolean") {
      setLiked(storyLikeQuery.data);
    }
  }, [storyLikeQuery.data, storyLikeId]);

  const handleTap = useCallback((side: "left" | "right") => { animRef.current?.stop(); if (side === "right") goNext(); else goPrev(); }, [goNext, goPrev]);
  const handleLike = useCallback(() => {
    if (!storyLikeId) {
      setLiked((prev) => !prev);
      return;
    }

    setLiked((previousLiked) => {
      const nextLiked = !previousLiked;
      const queryKey = queryKeys.stories.localLike(liveCurrentUserId, storyLikeId);

      queryClient.setQueryData<boolean>(queryKey, nextLiked);
      void saveLocalStoryLike(liveCurrentUserId, storyLikeId, nextLiked).catch(() => {
        queryClient.setQueryData<boolean>(queryKey, previousLiked);
        setLiked(previousLiked);
        showSentReply("Could not save story like");
      });

      return nextLiked;
    });
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Animated.sequence([
      Animated.timing(heartScale, { toValue: 1.4, duration: 100, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.spring(heartScale, { toValue: 1, speed: 15, bounciness: 10, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
  }, [heartScale, liveCurrentUserId, queryClient, showSentReply, storyLikeId]);
  const handleReply = useCallback(async () => {
    if (isSendingReply) return;
    if (!replyText.trim()) return;

    const text = replyText.trim();
    setIsSendingReply(true);
    if (!hasReplyRecipient || !liveStoryUserId) {
      showSentReply("Replies unavailable for this story");
      setReplyText("");
      setIsSendingReply(false);
      setIsReplyInputFocused(false);
      replyInputRef.current?.blur();
      return;
    }

    if (dataSourceMode === "live") {
      try {
        const sentMessage = await sendLiveMessage({
          recipientId: liveStoryUserId,
          text,
        });

        queryClient.setQueryData<LiveMessage[]>(
          queryKeys.messages.thread(liveCurrentUserId, liveStoryUserId),
          (previous = []) => [...previous, sentMessage],
        );

        showSentReply("Reply sent");
        setReplyText("");
      } catch (error) {
        showSentReply(error instanceof Error ? error.message : "Could not send reply");
      } finally {
        setIsSendingReply(false);
      }

      setIsReplyInputFocused(false);
      replyInputRef.current?.blur();
      return;
    }

    {
      const localMessage: ChatMessage = {
        id: `local-story-reply-${Date.now()}`,
        senderId: "me",
        text,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        read: true,
        type: "text",
      };
      try {
        const nextMessages = await appendLocalChatMessage(liveCurrentUserId, liveStoryUserId, localMessage);
        queryClient.setQueryData<ChatMessage[]>(queryKeys.messages.localThread(liveCurrentUserId, liveStoryUserId), nextMessages);
        showSentReply("Reply sent to chat");
        setReplyText("");
      } catch {
        showSentReply("Could not save reply");
      } finally {
        setIsSendingReply(false);
      }
      setIsReplyInputFocused(false);
      replyInputRef.current?.blur();
      return;
    }
  }, [dataSourceMode, hasReplyRecipient, isSendingReply, liveCurrentUserId, liveStoryUserId, queryClient, replyText, showSentReply]);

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
      <Image source={{ uri: storyImage }} style={[styles.storyImage, { width: windowWidth, height: windowHeight }]} contentFit="cover" transition={Platform.OS === "web" ? 0 : 200} />
      <LinearGradient colors={[colors.isDark ? "rgba(15,15,20,0.75)" : "rgba(47,29,46,0.7)", "transparent", "transparent", colors.isDark ? "rgba(15,15,20,0.65)" : "rgba(47,29,46,0.6)"]} locations={[0, 0.2, 0.8, 1]} style={styles.overlay} />
      <View style={styles.tapZones}>
        <TouchableOpacity testID="story-previous" accessibilityRole="button" accessibilityLabel="Previous story" style={styles.tapLeft} activeOpacity={1} onPress={() => handleTap("left")} />
        <TouchableOpacity testID="story-next" accessibilityRole="button" accessibilityLabel="Next story" style={styles.tapRight} activeOpacity={1} onPress={() => handleTap("right")} />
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
          <Image source={{ uri: currentStory.userAvatar }} style={[styles.userAvatar, { borderColor: colors.primary }]} contentFit="cover" />
          <View style={styles.userInfo}>
            <Text style={styles.userName}>{currentStory.userName}</Text>
            <Text style={styles.storyTime}>2h ago</Text>
          </View>
          <TouchableOpacity testID="story-close-button" accessibilityRole="button" style={styles.closeButton} accessibilityLabel="Close story" onPress={() => goBackOrReplace("/")} activeOpacity={0.7}><X size={22} color="#F0EDE8" /></TouchableOpacity>
        </View>
      </View>
      <View style={[styles.bottomSection, { bottom: Math.max(insets.bottom + 8, 20) }]}>
        {storyCaption ? (
          <View style={styles.captionCard}>
            <Text style={styles.captionText}>{storyCaption}</Text>
          </View>
        ) : null}
        {sentReply && (
          <View testID="story-reply-status" style={styles.sentReplyToast}>
            <Text style={styles.sentReplyText}>{sentReply}</Text>
          </View>
        )}
        <View style={styles.replyRow}>
          <View style={[styles.replyInputWrap, { borderColor: colors.isDark ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.2)' }]}>
            <TextInput
              ref={replyInputRef}
              testID="story-reply-input"
              accessibilityLabel="Story reply"
              style={[styles.replyInput, isSendingReply && styles.replyActionDisabled, WEB_TEXT_INPUT_RESET]}
              placeholder={replyPlaceholder}
              placeholderTextColor="rgba(255,255,255,0.4)"
              value={replyText}
              onChangeText={isSendingReply ? () => {} : setReplyText}
              accessibilityState={{ disabled: !hasReplyRecipient || isSendingReply, busy: isSendingReply }}
              aria-disabled={!hasReplyRecipient || isSendingReply}
              editable={hasReplyRecipient && !isSendingReply}
              maxLength={4000}
              onFocus={() => setIsReplyInputFocused(true)}
              onBlur={() => setIsReplyInputFocused(false)}
              returnKeyType="send"
              onSubmitEditing={handleReply}
            />
          </View>
          <Animated.View style={{ transform: [{ scale: heartScale }] }}>
            <TouchableOpacity testID="story-like-button" accessibilityRole="button" style={styles.replyAction} activeOpacity={0.7} accessibilityLabel={liked ? "Unlike story" : "Like story"} onPress={handleLike}>
              <Heart size={22} color={liked ? colors.primary : "#F0EDE8"} fill={liked ? colors.primary : "none"} />
            </TouchableOpacity>
          </Animated.View>
          <TouchableOpacity
            testID="story-send-reply"
            accessibilityRole="button"
            style={[styles.replyAction, (!hasReplyRecipient || !replyText.trim() || isSendingReply) && styles.replyActionDisabled]}
            activeOpacity={isSendingReply ? 1 : 0.7}
            accessibilityLabel="Send story reply"
            accessibilityState={{ disabled: !hasReplyRecipient || !replyText.trim() || isSendingReply, busy: isSendingReply }}
            aria-disabled={!hasReplyRecipient || !replyText.trim() || isSendingReply}
            disabled={!hasReplyRecipient || !replyText.trim() || isSendingReply}
            onPress={handleReply}
          >
            <Send size={22} color={hasReplyRecipient && replyText.trim() && !isSendingReply ? colors.primary : "#F0EDE8"} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#000" },
  storyImage: { position: "absolute", backgroundColor: "#1A1A22" },
  overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  tapZones: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, flexDirection: "row" },
  tapLeft: { flex: 1 }, tapRight: { flex: 2 },
  topSection: { position: "absolute", top: 54, left: 12, right: 12, zIndex: 10 },
  progressRow: { flexDirection: "row", gap: 3, marginBottom: 12 },
  progressTrack: { flex: 1, height: 2.5, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.25)", overflow: "hidden" },
  progressFill: { position: "absolute", top: 0, left: 0, bottom: 0 },
  progressDone: { right: 0, backgroundColor: "#F0EDE8" },
  progressEmpty: { width: 0 },
  progressFillAnimated: { position: "absolute", top: 0, left: 0, bottom: 0, backgroundColor: "#F0EDE8", borderRadius: 2 },
  userRow: { flexDirection: "row", alignItems: "center" },
  userAvatar: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, backgroundColor: "#1A1A22" },
  userInfo: { flex: 1, marginLeft: 10 },
  userName: { color: "#F0EDE8", fontSize: 15, fontWeight: "700" as const },
  storyTime: { color: "rgba(255,255,255,0.6)", fontSize: 11 },
  closeButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(23,15,33,0.5)", justifyContent: "center", alignItems: "center" },
  bottomSection: { position: "absolute", bottom: 40, left: 12, right: 12, zIndex: 10 },
  captionCard: { backgroundColor: "rgba(0,0,0,0.36)", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 12 },
  captionText: { color: "#FFFFFF", fontSize: 15, lineHeight: 21, fontWeight: "700" as const },
  sentReplyToast: { alignSelf: "center", backgroundColor: "rgba(255,255,255,0.18)", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, marginBottom: 10 },
  sentReplyText: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" as const },
  replyRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  replyInputWrap: { flex: 1, backgroundColor: "rgba(255,255,255,0.12)", borderRadius: 24, borderWidth: 1, overflow: "hidden" },
  replyInput: { minHeight: 44, color: "#F0EDE8", fontSize: 14, paddingHorizontal: 18, paddingVertical: Platform.OS === "ios" ? 12 : 10 },
  replyAction: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  replyActionDisabled: { opacity: 0.55 },
  errorState: { flex: 1, justifyContent: "center", alignItems: "center", gap: 16 },
  errorTitle: { color: "#F0EDE8", fontSize: 20, fontWeight: "900" as const },
  errorText: { color: "rgba(240,237,232,0.78)", fontSize: 14, lineHeight: 20, textAlign: "center" as const, paddingHorizontal: 32 },
  closeBtn: { minHeight: 44, paddingHorizontal: 24, paddingVertical: 10, borderRadius: 22, justifyContent: "center" },
  closeBtnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" as const },
});

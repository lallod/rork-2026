import React, { useState, useRef, useCallback, useEffect, useMemo } from "react";
import {
  View, Text, StyleSheet, FlatList, TextInput, TouchableOpacity, KeyboardAvoidingView, Platform, Animated, ScrollView, useWindowDimensions, Linking,
} from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import { Send, Mic, ImagePlus, Smile, Phone, Video, MoreVertical, Shield, Languages, CheckCheck, Check, Sparkles, Gift, MapPin, PhoneOff, UserRound, Flag, Ban, ChevronRight, Calendar, Star, BadgeCheck } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { mockChatMessages, ChatMessage } from "@/mocks/chatMessages";
import { mockConversations } from "@/mocks/conversations";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { fetchLiveMessages, sendLiveMessage, type LiveMessage } from "@/lib/api/social";
import { getApiBaseUrl } from "@/lib/api/client";
import { fetchLiveProfile } from "@/lib/api/profiles";
import { fetchLiveServiceProvider, fetchLiveServiceProviders, fetchLiveServiceReviews } from "@/lib/api/services";
import { fetchLiveEvents } from "@/lib/api/events";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toDisplayUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLiveUserPreferences, updateLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { firstParam } from "@/lib/routing/params";
import { platformShadow } from "@/lib/ui/shadows";
import { LONG_LIST_PERFORMANCE_PROPS } from "@/lib/ui/listPerformance";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { appendLocalChatMessage, fetchLocalChatMessages } from "@/lib/messages/localThreads";
import { fetchLocalUserPreferences, updateLocalUserPreferences } from "@/lib/settings/localPreferences";
import { fetchLocalServiceProviders } from "@/lib/services/localServices";
import { fetchLocalServiceReviews } from "@/lib/services/localServiceReviews";
import { filterPublicServiceProviders } from "@/lib/services/publicServiceVisibility";
import { fetchLocalServiceAdminState } from "@/lib/services/localServiceAdminState";
import { applyLocalServiceAdminStateToProviders } from "@/lib/services/publicServiceAdminState";
import { fetchLocalEvents } from "@/lib/events/localEvents";
import { fetchLocalEventAdminState } from "@/lib/events/localEventAdminState";
import { getPublicEvents } from "@/lib/events/publicEventVisibility";
import { serviceProviders, type ServiceProvider } from "@/mocks/services";
import { mockEvents, type Event } from "@/mocks/events";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { uploadAudioReference, uploadImageReference } from "@/lib/media/uploadMedia";
import { pickImageUris } from "@/lib/media/imagePicker";

const QUICK_REPLIES = ["Hey! How are you? \u{1F60A}", "What are your plans this weekend?", "Tell me about yourself!", "That's awesome! \u{1F525}", "Would love to chat more!"];
const SERVICE_QUICK_REPLIES = ["Can you send more details?", "What times are available this week?", "Can you share price options?", "Where are you located?"];
const SHARED_INTERESTS = ["Photography", "Kurdish Music", "Travel"];
const USE_NATIVE_DRIVER = Platform.OS !== "web";
const ONE_TIME_CHAT_PARAM_KEYS = [
  "draftMessage",
  "sharedServiceId",
  "sharedServiceName",
  "sharedServiceImage",
  "sharedEventId",
  "sharedEventName",
  "sharedEventImage",
  "sharedProfileId",
  "sharedProfileName",
  "sharedProfileImage",
  "sharedPostId",
  "sharedPostName",
  "sharedPostImage",
];
type SharedChatContext = Pick<ChatMessage, "sharedServiceId" | "sharedServiceName" | "sharedServiceImage" | "sharedEventId" | "sharedEventName" | "sharedEventImage" | "sharedProfileId" | "sharedProfileName" | "sharedProfileImage" | "sharedPostId" | "sharedPostName" | "sharedPostImage">;

function normalizeTestIdValue(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function isLocalServiceProviderId(value?: string) {
  return Boolean(value?.startsWith("local-service-"));
}

function calculateDisplayedServiceRating(baseRating: number, baseReviewCount: number, feedback: { rating: number }[]) {
  const totalReviewCount = baseReviewCount + feedback.length;
  if (totalReviewCount === 0) {
    return { rating: 0, reviews: 0 };
  }

  const feedbackTotal = feedback.reduce((sum, review) => sum + review.rating, 0);
  return {
    rating: ((baseRating * baseReviewCount) + feedbackTotal) / totalReviewCount,
    reviews: totalReviewCount,
  };
}

function formatServiceIntroRating(rating: number, reviews: number) {
  return reviews > 0 ? `${rating.toFixed(1).replace(/\.0$/, "")} (${reviews})` : "New";
}

function formatVoiceDuration(milliseconds?: number) {
  const totalSeconds = Math.max(1, Math.round((milliseconds ?? 0) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function QuickReplySuggestions({
  onSelect,
  replies = QUICK_REPLIES,
  label = "Suggested",
}: {
  onSelect: (text: string) => void;
  replies?: string[];
  label?: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.quickReplySection, { borderTopColor: colors.border, backgroundColor: colors.secondary }]}>
      <View style={styles.quickReplyHeader}>
        <Sparkles size={12} color={colors.accent} />
        <Text style={[styles.quickReplyLabel, { color: colors.mutedForeground }]}>{label}</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickReplyScroll}>
        {replies.map((reply) => (
          <TouchableOpacity key={reply} testID={`chat-quick-reply-${normalizeTestIdValue(reply)}`} accessibilityRole="button" accessibilityLabel={`Use quick reply ${reply}`} style={[styles.quickReplyChip, { backgroundColor: colors.card }]} onPress={() => onSelect(reply)} activeOpacity={0.7}>
            <Text style={[styles.quickReplyText, { color: colors.textSecondary }]}>{reply}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

function TypingIndicator() {
  const { colors } = useTheme();
  const dot1 = useRef(new Animated.Value(0)).current;
  const dot2 = useRef(new Animated.Value(0)).current;
  const dot3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animate = (dot: Animated.Value, delay: number) => Animated.loop(Animated.sequence([Animated.delay(delay), Animated.timing(dot, { toValue: 1, duration: 300, useNativeDriver: USE_NATIVE_DRIVER }), Animated.timing(dot, { toValue: 0, duration: 300, useNativeDriver: USE_NATIVE_DRIVER }), Animated.delay(600 - delay)]));
    const a1 = animate(dot1, 0); const a2 = animate(dot2, 200); const a3 = animate(dot3, 400);
    a1.start(); a2.start(); a3.start();
    return () => { a1.stop(); a2.stop(); a3.stop(); };
  }, [dot1, dot2, dot3]);

  const translateY = (dot: Animated.Value) => dot.interpolate({ inputRange: [0, 1], outputRange: [0, -4] });

  return (
    <View testID="chat-typing-indicator" style={styles.typingRow}>
      <View style={[styles.typingBubble, { backgroundColor: colors.card }]}>
        {[dot1, dot2, dot3].map((d, i) => (
          <Animated.View key={i} style={[styles.typingDot, { backgroundColor: colors.mutedForeground, transform: [{ translateY: translateY(d) }] }]} />
        ))}
      </View>
    </View>
  );
}

function MatchBanner({ name, avatar }: { name: string; avatar: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.matchBanner}>
      <View style={styles.matchBannerContent}>
        <Image source={{ uri: avatar }} style={[styles.matchBannerAvatar, { backgroundColor: colors.secondary, borderColor: colors.accent }]} contentFit="cover" />
        <View style={styles.matchBannerText}>
          <Text style={[styles.matchBannerTitle, { color: colors.foreground }]}>You matched with {name}!</Text>
          <Text style={[styles.matchBannerSub, { color: colors.mutedForeground }]}>Say hi and start the conversation</Text>
        </View>
      </View>
      <View style={[styles.matchBannerDivider, { backgroundColor: colors.border }]} />
    </View>
  );
}

function SharedContextBanner({
  name,
  image,
  label,
  meta,
  icon: Icon,
  testID,
  onOpen,
}: {
  name: string;
  image?: string;
  label: string;
  meta: string;
  icon: typeof Sparkles;
  testID: string;
  onOpen?: () => void;
}) {
  const { colors } = useTheme();
  const Card = onOpen ? TouchableOpacity : View;
  return (
    <Card
      testID={testID}
      accessibilityRole={onOpen ? "button" : undefined}
      accessibilityLabel={onOpen ? `Open ${label.toLowerCase()} ${name}` : `${label} ${name}`}
      activeOpacity={onOpen ? 0.75 : undefined}
      onPress={onOpen}
      style={[styles.sharedServiceCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
    >
      {image ? <Image source={{ uri: image }} style={[styles.sharedServiceImage, { backgroundColor: colors.secondary }]} contentFit="cover" /> : null}
      <View style={styles.sharedServiceCopy}>
        <View style={styles.sharedServiceLabelRow}>
          <Icon size={12} color={colors.accent} />
          <Text style={[styles.sharedServiceLabel, { color: colors.accent }]}>{label}</Text>
        </View>
        <Text style={[styles.sharedServiceName, { color: colors.foreground }]} numberOfLines={1}>{name}</Text>
        <View style={styles.sharedServiceMeta}>
          <MapPin size={11} color={colors.mutedForeground} />
          <Text style={[styles.sharedServiceMetaText, { color: colors.mutedForeground }]}>{meta}</Text>
        </View>
      </View>
      {onOpen ? <ChevronRight size={17} color={colors.mutedForeground} /> : null}
    </Card>
  );
}

function ServiceConversationIntro({
  provider,
  displayRating,
  displayReviews,
  onViewProfile,
  onPrompt,
  promptsDisabled = false,
}: {
  provider: ServiceProvider;
  displayRating: number;
  displayReviews: number;
  onViewProfile: () => void;
  onPrompt: (text: string) => void;
  promptsDisabled?: boolean;
}) {
  const { colors } = useTheme();
  const ratingLabel = formatServiceIntroRating(displayRating, displayReviews);
  const firstService = provider.servicesOffered[0];
  const promptText = firstService
    ? `Hi ${provider.businessName}, I want to ask about ${firstService.name}${firstService.price ? ` (${firstService.price})` : ""}.`
    : `Hi ${provider.businessName}, I want to ask about your services.`;

  return (
    <View testID="chat-service-intro" style={[styles.serviceIntroCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
      <Image source={{ uri: provider.coverImage }} style={[styles.serviceIntroCover, { backgroundColor: colors.secondary }]} contentFit="cover" />
      <View style={styles.serviceIntroBody}>
        <View style={styles.serviceIntroHeader}>
          <Image source={{ uri: provider.profileImage }} style={[styles.serviceIntroLogo, { backgroundColor: colors.secondary, borderColor: colors.card }]} contentFit="cover" />
          <View style={styles.serviceIntroTitleWrap}>
            <View style={styles.serviceIntroNameRow}>
              <Text style={[styles.serviceIntroName, { color: colors.foreground }]} numberOfLines={1}>{provider.businessName}</Text>
              {provider.verified ? <BadgeCheck size={15} color={colors.info} /> : null}
            </View>
            <Text style={[styles.serviceIntroSub, { color: colors.mutedForeground }]} numberOfLines={1}>{provider.subcategories.slice(0, 2).join(" / ") || "Service provider"}</Text>
          </View>
        </View>

        <View style={styles.serviceIntroMetaRow}>
          <View style={[styles.serviceIntroMetaPill, { backgroundColor: colors.secondary }]}>
            <MapPin size={12} color={colors.accent} />
            <Text style={[styles.serviceIntroMetaText, { color: colors.textSecondary }]}>{provider.location}</Text>
          </View>
          <View style={[styles.serviceIntroMetaPill, { backgroundColor: colors.secondary }]}>
            <Star size={12} color={displayReviews > 0 ? colors.warning : colors.mutedForeground} fill={displayReviews > 0 ? colors.warning : "transparent"} />
            <Text style={[styles.serviceIntroMetaText, { color: colors.textSecondary }]}>{ratingLabel}</Text>
          </View>
        </View>

        <Text style={[styles.serviceIntroText, { color: colors.mutedForeground }]}>
          Ask about services, prices and availability directly in chat.
        </Text>

        <View style={styles.serviceIntroActions}>
          <TouchableOpacity testID="chat-service-intro-view-profile" accessibilityRole="button" accessibilityLabel="View service profile" style={[styles.serviceIntroSecondaryButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={onViewProfile}>
            <Text style={[styles.serviceIntroSecondaryText, { color: colors.foreground }]}>View profile</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="chat-service-intro-ask"
            accessibilityRole="button"
            accessibilityLabel="Write a service question"
            accessibilityState={{ disabled: promptsDisabled }}
            aria-disabled={promptsDisabled}
            disabled={promptsDisabled}
            style={[styles.serviceIntroPrimaryButton, { backgroundColor: colors.primary }, promptsDisabled && styles.disabledControl]}
            activeOpacity={0.75}
            onPress={() => onPrompt(promptText)}
          >
            <Send size={14} color={colors.primaryButtonText} />
            <Text style={[styles.serviceIntroPrimaryText, { color: colors.primaryButtonText }]}>Ask now</Text>
          </TouchableOpacity>
        </View>

        {provider.servicesOffered.length > 0 ? (
          <View style={styles.serviceIntroServices}>
            {provider.servicesOffered.slice(0, 2).map((service) => (
              <TouchableOpacity
                key={`${provider.id}-${service.name}`}
                testID={`chat-service-intro-service-${normalizeTestIdValue(service.name)}`}
                accessibilityRole="button"
                accessibilityLabel={`Ask about ${service.name}`}
                accessibilityState={{ disabled: promptsDisabled }}
                aria-disabled={promptsDisabled}
                disabled={promptsDisabled}
                style={[styles.serviceIntroServiceRow, { backgroundColor: colors.secondary }, promptsDisabled && styles.disabledControl]}
                activeOpacity={0.75}
                onPress={() => onPrompt(`Hi ${provider.businessName}, I want to ask about ${service.name}${service.price ? ` (${service.price})` : ""}.`)}
              >
                <View style={styles.serviceIntroServiceText}>
                  <Text style={[styles.serviceIntroServiceName, { color: colors.foreground }]} numberOfLines={1}>{service.name}</Text>
                  <Text style={[styles.serviceIntroServicePrice, { color: colors.mutedForeground }]}>{[service.price, service.duration].filter(Boolean).join(" / ")}</Text>
                </View>
                <ChevronRight size={16} color={colors.mutedForeground} />
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

export default function ChatScreen() {
  const params = useLocalSearchParams<{ userId?: string | string[]; recipientId?: string | string[]; userName?: string | string[]; name?: string | string[]; displayName?: string | string[]; recipientName?: string | string[]; providerId?: string | string[]; sharedServiceId?: string | string[]; sharedServiceName?: string | string[]; sharedServiceImage?: string | string[]; sharedEventId?: string | string[]; sharedEventName?: string | string[]; sharedEventImage?: string | string[]; sharedProfileId?: string | string[]; sharedProfileName?: string | string[]; sharedProfileImage?: string | string[]; sharedPostId?: string | string[]; sharedPostName?: string | string[]; sharedPostImage?: string | string[]; draftMessage?: string | string[] }>();
  const { height: windowHeight } = useWindowDimensions();
  const initialDraft = firstParam(params.draftMessage);
  const providerContextId = firstParam(params.providerId);
  const sharedName = firstParam(params.sharedServiceName);
  const sharedId = firstParam(params.sharedServiceId);
  const sharedImage = firstParam(params.sharedServiceImage);
  const sharedEventName = firstParam(params.sharedEventName);
  const sharedEventId = firstParam(params.sharedEventId);
  const sharedEventImage = firstParam(params.sharedEventImage);
  const sharedProfileId = firstParam(params.sharedProfileId);
  const sharedProfileName = firstParam(params.sharedProfileName);
  const sharedProfileImage = firstParam(params.sharedProfileImage);
  const sharedPostId = firstParam(params.sharedPostId);
  const sharedPostName = firstParam(params.sharedPostName);
  const sharedPostImage = firstParam(params.sharedPostImage);
  const rawUserId = firstParam(params.userId) ?? firstParam(params.recipientId);
  const rawUserName = firstParam(params.userName) ?? firstParam(params.name) ?? firstParam(params.displayName) ?? firstParam(params.recipientName);
  const [inputText, setInputText] = useState(initialDraft ?? "");
  const [hasConsumedComposerContext, setHasConsumedComposerContext] = useState(false);
  const [chatNotice, setChatNotice] = useState<string | null>(null);
  const [showTranslations, setShowTranslations] = useState(false);
  const [activeCall, setActiveCall] = useState<"voice" | "video" | null>(null);
  const [showChatActions, setShowChatActions] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [isBlockActionPending, setIsBlockActionPending] = useState(false);
  const [isSendingMessage, setIsSendingMessage] = useState(false);
  const [isImageUploading, setIsImageUploading] = useState(false);
  const [isPreparingVoice, setIsPreparingVoice] = useState(false);
  const [isVoiceUploading, setIsVoiceUploading] = useState(false);
  const flatListRef = useRef<FlatList>(null);
  const sendScale = useRef(new Animated.Value(1)).current;
  const chatNoticeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const audioRecorderState = useAudioRecorderState(audioRecorder);
  const scrollToLatestMessage = useCallback((animated = true) => {
    [50, 220, 520].forEach((delay) => {
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated }), delay);
    });
  }, []);
  const { colors } = useTheme();
  const { currentUser, getUserById, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const { dataSourceMode } = useAppAccess();
  const isLiveMode = dataSourceMode === "live";
  const hasApiBaseUrl = Boolean(getApiBaseUrl());
  const queryClient = useQueryClient();
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const canShowProfileId = useCallback((userId?: string) => {
    if (!userId || isSameLiveUserId(userId, currentUser.id) || (liveCurrentUserId && isSameLiveUserId(userId, liveCurrentUserId))) {
      return true;
    }

    const candidate = profiles.find((item) => isSameLiveUserId(item.id, userId));
    return !candidate || isPublicProfile(candidate);
  }, [currentUser.id, liveCurrentUserId, profiles]);

  const legacyNamedProfile = useMemo(() => {
    if (!rawUserName) return undefined;
    const lookupName = rawUserName.trim().toLowerCase();

    return profiles.find((item) => {
      if (!canShowProfileId(item.id)) return false;
      const fullName = item.name.trim().toLowerCase();
      const firstName = fullName.split(/\s+/)[0];
      return fullName === lookupName || firstName === lookupName;
    });
  }, [canShowProfileId, profiles, rawUserName]);
  const resolvedUserId = legacyNamedProfile && (!rawUserId || !isSameLiveUserId(rawUserId, legacyNamedProfile.id)) ? legacyNamedProfile.id : rawUserId;
  const resolvedUserName = rawUserName ?? legacyNamedProfile?.name;
  const hasRecipient = Boolean(resolvedUserId);
  const rawProfile = resolvedUserId ? getUserById(resolvedUserId) : undefined;
  const liveProfileLookupQuery = useQuery({
    queryKey: queryKeys.profiles.detail(resolvedUserId ?? "unknown"),
    queryFn: () => fetchLiveProfile(resolvedUserId ?? ""),
    enabled: isLiveMode && hasApiBaseUrl && Boolean(resolvedUserId && !rawProfile),
    staleTime: 30_000,
    retry: 1,
  });
  const lookedUpProfile = liveProfileLookupQuery.data;
  const candidateProfile = rawProfile ?? lookedUpProfile;
  const profile = candidateProfile && canShowProfileId(candidateProfile.id) ? candidateProfile : undefined;
  const serviceProvidersQuery = useQuery<ServiceProvider[]>({
    queryKey: dataSourceMode === "live" ? queryKeys.services.providers : queryKeys.services.localDrafts,
    queryFn: () => dataSourceMode === "live" ? fetchLiveServiceProviders({ limit: 100 }) : fetchLocalServiceProviders(),
    enabled: Boolean(providerContextId || sharedId || (resolvedUserId && !profile)),
    staleTime: 30_000,
    refetchOnMount: "always",
  });
  const localServiceAdminStateQuery = useQuery({
    queryKey: queryKeys.services.localAdminState,
    queryFn: fetchLocalServiceAdminState,
    enabled: dataSourceMode !== "live" && Boolean(providerContextId || sharedId || (resolvedUserId && !profile)),
    refetchOnMount: "always",
    staleTime: 0,
  });
  const baseServiceProviderSource = useMemo(
    () => dataSourceMode === "live"
      ? (serviceProvidersQuery.data ?? [])
      : applyLocalServiceAdminStateToProviders(
        [...(serviceProvidersQuery.data ?? []), ...serviceProviders],
        localServiceAdminStateQuery.data,
      ),
    [dataSourceMode, localServiceAdminStateQuery.data, serviceProvidersQuery.data],
  );
  const missingServiceContextId = useMemo(() => {
    const candidates = [providerContextId, sharedId].filter((value): value is string => Boolean(value));
    return candidates.find((candidate) => !isLocalServiceProviderId(candidate) && !baseServiceProviderSource.some((provider) => provider.id === candidate));
  }, [baseServiceProviderSource, providerContextId, sharedId]);
  const liveServiceProviderQuery = useQuery({
    queryKey: queryKeys.services.provider(missingServiceContextId ?? "unknown"),
    queryFn: () => fetchLiveServiceProvider(missingServiceContextId ?? ""),
    enabled: Boolean(missingServiceContextId && hasApiBaseUrl),
    staleTime: 30_000,
    retry: 1,
  });
  const serviceProviderSource = useMemo(() => {
    const liveProvider = liveServiceProviderQuery.data;
    const mergedProviders = liveProvider?.id
      ? [
        liveProvider,
        ...baseServiceProviderSource.filter((provider) => provider.id !== liveProvider.id),
      ]
      : baseServiceProviderSource;

    return filterPublicServiceProviders(mergedProviders, profiles, currentUser.id);
  }, [baseServiceProviderSource, currentUser.id, liveServiceProviderQuery.data, profiles]);

  const serviceRecipient = useMemo(() => {
    if (!resolvedUserId && !sharedId && !providerContextId) return undefined;
    const targetUserId = resolvedUserId ?? "";
    return serviceProviderSource.find((provider) => (
      (providerContextId && provider.id === providerContextId)
      || (sharedId && provider.id === sharedId)
      || provider.id === targetUserId
      || (provider.ownerId && isSameLiveUserId(provider.ownerId, targetUserId))
      || (resolvedUserName && provider.businessName === resolvedUserName)
    ));
  }, [providerContextId, resolvedUserId, resolvedUserName, serviceProviderSource, sharedId]);
  const sharedServiceProvider = useMemo(() => {
    if (!sharedId) return undefined;
    return serviceProviderSource.find((provider) => provider.id === sharedId);
  }, [serviceProviderSource, sharedId]);
  const sharedEventsQuery = useQuery<Event[]>({
    queryKey: dataSourceMode === "live" ? queryKeys.events.live : queryKeys.events.localDrafts,
    queryFn: () => dataSourceMode === "live" ? fetchLiveEvents({ limit: 100 }) : fetchLocalEvents(),
    enabled: dataSourceMode !== "live" || Boolean(sharedEventId && !sharedEventName),
    staleTime: 30_000,
    refetchOnMount: "always",
  });
  const localEventAdminStateQuery = useQuery({
    queryKey: queryKeys.events.localAdminState,
    queryFn: fetchLocalEventAdminState,
    enabled: dataSourceMode !== "live",
    refetchOnMount: "always",
    staleTime: 0,
  });
  const sharedEventSource = useMemo(
    () => dataSourceMode === "live"
      ? (sharedEventsQuery.data ?? [])
      : localEventAdminStateQuery.isLoading
        ? []
      : getPublicEvents([...(sharedEventsQuery.data ?? []), ...mockEvents], localEventAdminStateQuery.data),
    [dataSourceMode, localEventAdminStateQuery.data, localEventAdminStateQuery.isLoading, sharedEventsQuery.data]
  );
  const sharedEvent = useMemo(() => {
    if (!sharedEventId) return undefined;
    return sharedEventSource.find((event) => event.id === sharedEventId);
  }, [sharedEventId, sharedEventSource]);
  const sharedProfile = useMemo(() => {
    if (!sharedProfileId || !canShowProfileId(sharedProfileId)) return undefined;
    return profiles.find((candidate) => isSameLiveUserId(candidate.id, sharedProfileId));
  }, [canShowProfileId, profiles, sharedProfileId]);
  const localServiceReviewsQuery = useQuery({
    queryKey: ["service-provider-reviews", "local", serviceRecipient?.id ?? "unknown"] as const,
    queryFn: () => fetchLocalServiceReviews(serviceRecipient?.id ?? ""),
    enabled: dataSourceMode !== "live" && Boolean(serviceRecipient?.id),
    refetchOnMount: "always",
  });
  const liveServiceReviewsQuery = useQuery({
    queryKey: queryKeys.services.reviews(serviceRecipient?.id ?? "unknown"),
    queryFn: () => fetchLiveServiceReviews(serviceRecipient?.id ?? ""),
    enabled: dataSourceMode === "live" && hasApiBaseUrl && Boolean(serviceRecipient?.id),
    staleTime: 30_000,
    retry: 1,
  });
  const serviceIntroMetrics = useMemo(() => {
    if (!serviceRecipient) {
      return { rating: 0, reviews: 0 };
    }

    const reviewFeedback = dataSourceMode === "live"
      ? (liveServiceReviewsQuery.data ?? [])
      : (localServiceReviewsQuery.data ?? []);
    return calculateDisplayedServiceRating(serviceRecipient.rating, serviceRecipient.reviews, reviewFeedback);
  }, [dataSourceMode, liveServiceReviewsQuery.data, localServiceReviewsQuery.data, serviceRecipient]);
  const resolvedSharedServiceName = sharedName ?? sharedServiceProvider?.businessName;
  const resolvedSharedServiceImage = sharedImage ?? sharedServiceProvider?.coverImage ?? sharedServiceProvider?.profileImage;
  const canShowSharedEvent = !sharedEventId || dataSourceMode === "live" || Boolean(sharedEvent);
  const resolvedSharedEventName = canShowSharedEvent ? sharedEventName ?? sharedEvent?.title : undefined;
  const resolvedSharedEventImage = canShowSharedEvent ? sharedEventImage ?? sharedEvent?.cover : undefined;
  const canShowSharedProfile = !sharedProfileId || canShowProfileId(sharedProfileId);
  const resolvedSharedProfileName = canShowSharedProfile ? sharedProfileName ?? sharedProfile?.name : undefined;
  const resolvedSharedProfileImage = canShowSharedProfile ? sharedProfileImage ?? sharedProfile?.avatar : undefined;
  const resolvedSharedPostName = sharedPostName ?? (sharedPostId ? "Shared post" : undefined);
  const resolvedSharedPostImage = sharedPostImage;
  const outboundSharedContext = useMemo<SharedChatContext>(() => ({
    sharedServiceId: hasConsumedComposerContext ? undefined : sharedId,
    sharedServiceName: hasConsumedComposerContext ? undefined : resolvedSharedServiceName,
    sharedServiceImage: hasConsumedComposerContext ? undefined : resolvedSharedServiceImage,
    sharedEventId: hasConsumedComposerContext || !canShowSharedEvent ? undefined : sharedEventId,
    sharedEventName: hasConsumedComposerContext ? undefined : resolvedSharedEventName,
    sharedEventImage: hasConsumedComposerContext ? undefined : resolvedSharedEventImage,
    sharedProfileId: hasConsumedComposerContext || !canShowSharedProfile ? undefined : sharedProfileId,
    sharedProfileName: hasConsumedComposerContext ? undefined : resolvedSharedProfileName,
    sharedProfileImage: hasConsumedComposerContext ? undefined : resolvedSharedProfileImage,
    sharedPostId: hasConsumedComposerContext ? undefined : sharedPostId,
    sharedPostName: hasConsumedComposerContext ? undefined : resolvedSharedPostName,
    sharedPostImage: hasConsumedComposerContext ? undefined : resolvedSharedPostImage,
  }), [canShowSharedEvent, canShowSharedProfile, hasConsumedComposerContext, resolvedSharedEventImage, resolvedSharedEventName, resolvedSharedPostImage, resolvedSharedPostName, resolvedSharedProfileImage, resolvedSharedProfileName, resolvedSharedServiceImage, resolvedSharedServiceName, sharedEventId, sharedId, sharedPostId, sharedProfileId]);
  const shouldShowOneTimeSharedContext = !hasConsumedComposerContext;
  const hasOneTimeComposerContext = Boolean(
    initialDraft
    || sharedId
    || sharedName
    || sharedImage
    || sharedEventId
    || sharedEventName
    || sharedEventImage
    || sharedProfileId
    || sharedProfileName
    || sharedProfileImage
    || sharedPostId
    || sharedPostName
    || sharedPostImage,
  );
  const clearSentComposerContext = useCallback(() => {
    if (!hasOneTimeComposerContext) {
      return;
    }

    setHasConsumedComposerContext(true);
    if (Platform.OS === "web" && typeof window !== "undefined") {
      const nextParams = new URLSearchParams(window.location.search);
      ONE_TIME_CHAT_PARAM_KEYS.forEach((key) => nextParams.delete(key));
      const nextSearch = nextParams.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", nextUrl);
      return;
    }

    const cleanedParams: Record<string, string> = {};
    if (rawUserId) cleanedParams.userId = rawUserId;
    if (rawUserName) cleanedParams.userName = rawUserName;
    if (providerContextId) cleanedParams.providerId = providerContextId;
    router.replace({ pathname: "/messages/chat", params: cleanedParams } as never);
  }, [hasOneTimeComposerContext, providerContextId, rawUserId, rawUserName]);
  const serviceContextLookupPending = Boolean((providerContextId || sharedId) && !serviceRecipient && (serviceProvidersQuery.isLoading || liveServiceProviderQuery.isLoading));
  const recipientLookupPending = serviceContextLookupPending || Boolean(hasRecipient && !profile && !serviceRecipient && (serviceProvidersQuery.isLoading || liveProfileLookupQuery.isLoading));
  const hasResolvedRecipient = Boolean(hasRecipient && (profile || serviceRecipient));
  const isServiceConversation = hasResolvedRecipient && (Boolean(providerContextId && serviceRecipient) || Boolean(serviceRecipient && !profile));
  const rawLiveRecipientId = profile?.id ? toLiveUserId(profile.id) : resolvedUserId ? toLiveUserId(resolvedUserId) : "";
  const liveRecipientId = isServiceConversation && serviceRecipient?.ownerId ? toLiveUserId(serviceRecipient.ownerId) : rawLiveRecipientId;
  const localThreadRecipientId = isServiceConversation && serviceRecipient?.id ? `service:${serviceRecipient.id}:${liveRecipientId}` : liveRecipientId;
  const displayName = (isServiceConversation ? serviceRecipient?.businessName : profile?.name) ?? resolvedUserName ?? serviceRecipient?.businessName ?? "Chat";
  const avatarUri = (isServiceConversation ? serviceRecipient?.profileImage : profile?.avatar) ?? serviceRecipient?.profileImage ?? "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&h=200&fit=crop&crop=face";
  const isOnline = isServiceConversation ? false : profile?.online ?? false;
  const localFallbackMessages = useMemo(() => profile && !isServiceConversation ? mockChatMessages : [], [isServiceConversation, profile]);
  const preferencesQueryKey = queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode);
  const showChatNotice = useCallback((message: string) => {
    if (chatNoticeTimeoutRef.current) {
      clearTimeout(chatNoticeTimeoutRef.current);
    }
    setChatNotice(message);
    chatNoticeTimeoutRef.current = setTimeout(() => {
      setChatNotice(null);
      chatNoticeTimeoutRef.current = null;
    }, 1800);
  }, []);
  const liveMessagesQuery = useQuery({
    queryKey: queryKeys.messages.thread(liveCurrentUserId, liveRecipientId),
    queryFn: () => fetchLiveMessages(liveRecipientId, liveCurrentUserId),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId) && hasResolvedRecipient,
  });
  useEffect(() => {
    if (!isLiveMode || !liveMessagesQuery.data) {
      return;
    }

    void queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations(liveCurrentUserId) });
  }, [isLiveMode, liveCurrentUserId, liveMessagesQuery.data, queryClient]);
  const localMessagesQuery = useQuery<ChatMessage[]>({
    queryKey: queryKeys.messages.localThread(liveCurrentUserId, localThreadRecipientId),
    queryFn: () => fetchLocalChatMessages(liveCurrentUserId, localThreadRecipientId, localFallbackMessages),
    enabled: dataSourceMode !== "live" && hasResolvedRecipient,
    refetchOnMount: "always",
  });
  const preferencesQuery = useQuery({
    queryKey: preferencesQueryKey,
    queryFn: () => dataSourceMode === "live" ? fetchLiveUserPreferences(liveCurrentUserId) : fetchLocalUserPreferences(liveCurrentUserId),
    enabled: isLiveMode ? !isCurrentUserLoading && Boolean(liveCurrentUserId) && hasResolvedRecipient : hasResolvedRecipient,
    staleTime: 10_000,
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
    },
    onError: () => showChatNotice("Could not sync block setting"),
  });
  const messages = useMemo(() => {
    if (!hasResolvedRecipient) {
      return [];
    }

    if (dataSourceMode === "live") {
      return (liveMessagesQuery.data ?? []).map((message) => mapLiveMessageToChat(message, liveCurrentUserId));
    }

    return localMessagesQuery.data ?? localFallbackMessages;
  }, [dataSourceMode, hasResolvedRecipient, liveCurrentUserId, liveMessagesQuery.data, localFallbackMessages, localMessagesQuery.data]);
  const showFullServiceIntro = Boolean(isServiceConversation && serviceRecipient && messages.length === 0);
  const showCompactServiceContext = Boolean(isServiceConversation && serviceRecipient && messages.length > 0 && !resolvedSharedServiceName);
  const mockConversationIsTyping = useMemo(() => {
    if (isLiveMode || isServiceConversation || !resolvedUserId) {
      return false;
    }

    return mockConversations.some((conversation) => (
      conversation.isTyping && isSameLiveUserId(conversation.userId, resolvedUserId)
    ));
  }, [isLiveMode, isServiceConversation, resolvedUserId]);
  const showTypingIndicator = Boolean(profile) && messages.length > 0 && mockConversationIsTyping;
  const useCompactCallLayout = windowHeight < 380;
  const useCompactComposerLayout = Platform.OS === "web" && windowHeight < 700;
  const canStartChatCall = hasResolvedRecipient && !isBlocked;
  const canAddCallRequest = Boolean(activeCall) && hasResolvedRecipient && !isBlocked && !isSendingMessage;

  const startCall = useCallback((type: "voice" | "video") => {
    if (!hasResolvedRecipient) {
      showChatNotice("Choose a valid conversation before starting a call");
      return;
    }
    if (isBlocked) {
      showChatNotice("Unblock this user before starting a call");
      return;
    }

    setActiveCall(type);
  }, [hasResolvedRecipient, isBlocked, showChatNotice]);

  const endCall = useCallback(() => {
    setActiveCall(null);
  }, []);

  const addCallRequestToComposer = useCallback(() => {
    if (!activeCall) return;
    if (!hasResolvedRecipient) {
      showChatNotice("Choose a valid conversation before adding a call request");
      return;
    }
    if (isBlocked) {
      showChatNotice("Unblock this user before adding a call request");
      return;
    }
    if (isSendingMessage) {
      return;
    }
    const callLabel = activeCall === "video" ? "video call" : "voice call";
    const requestText = `Can we start a ${callLabel}?`;
    setInputText((currentText) => {
      const trimmedText = currentText.trim();
      if (!trimmedText) {
        return requestText;
      }
      if (trimmedText.includes(requestText)) {
        return currentText;
      }
      return `${trimmedText}\n${requestText}`;
    });
    setActiveCall(null);
    showChatNotice(`${activeCall === "video" ? "Video" : "Voice"} call request added to composer`);
  }, [activeCall, hasResolvedRecipient, isBlocked, isSendingMessage, showChatNotice]);

  useEffect(() => {
    if (!resolvedUserId || !preferencesQuery.data) {
      return;
    }

    setIsBlocked((preferencesQuery.data.blockedProfileIds ?? []).some((id) => isSameLiveUserId(id, resolvedUserId)));
  }, [preferencesQuery.data, resolvedUserId]);

  useEffect(() => {
    setInputText(initialDraft ?? "");
    setHasConsumedComposerContext(false);
    setChatNotice(null);
    setShowTranslations(false);
    setActiveCall(null);
    setShowChatActions(false);
    if (!resolvedUserId) {
      setIsBlocked(false);
    }
  }, [initialDraft, providerContextId, resolvedUserId, sharedId, sharedEventId, sharedProfileId, sharedPostId]);

  useEffect(() => () => {
    if (chatNoticeTimeoutRef.current) {
      clearTimeout(chatNoticeTimeoutRef.current);
    }
  }, []);

  const handleSend = useCallback(async () => {
    if (isSendingMessage) return;
    if (!inputText.trim()) return;
    if (!hasResolvedRecipient) {
      showChatNotice("Choose a valid conversation before sending a message");
      return;
    }
    if (isBlocked) {
      showChatNotice("Unblock this user before sending a message");
      return;
    }
    if (isLiveMode && !liveCurrentUserId) {
      showChatNotice("Wait for your profile to finish loading before sending.");
      return;
    }

    const draftText = inputText.trim();
    setIsSendingMessage(true);
    Animated.sequence([
      Animated.timing(sendScale, { toValue: 0.8, duration: 60, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(sendScale, { toValue: 1, duration: 60, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
    if (isLiveMode) {
      try {
        const sentMessage = await sendLiveMessage({
          recipientId: liveRecipientId,
          text: draftText,
          ...outboundSharedContext,
        });
        queryClient.setQueryData<LiveMessage[]>(queryKeys.messages.thread(liveCurrentUserId, liveRecipientId), (previous = []) => [...previous, sentMessage]);
      } catch (error) {
        showChatNotice(error instanceof Error ? error.message : "Message failed. Draft is still here.");
        setIsSendingMessage(false);
        return;
      }
    } else {
      const localMessage = createLocalMessage(draftText, "text", outboundSharedContext);
      const localThreadKey = queryKeys.messages.localThread(liveCurrentUserId, localThreadRecipientId);
      const previousMessages = queryClient.getQueryData<ChatMessage[]>(localThreadKey) ?? localFallbackMessages;
      queryClient.setQueryData<ChatMessage[]>(localThreadKey, (previous = localFallbackMessages) => [...previous, localMessage]);
      try {
        await appendLocalChatMessage(liveCurrentUserId, localThreadRecipientId, localMessage, localFallbackMessages);
      } catch {
        queryClient.setQueryData<ChatMessage[]>(localThreadKey, previousMessages);
        showChatNotice("Could not save message. Draft is still here.");
        setIsSendingMessage(false);
        return;
      }
    }

    setInputText("");
    clearSentComposerContext();
    scrollToLatestMessage();
    setIsSendingMessage(false);
  }, [clearSentComposerContext, hasResolvedRecipient, inputText, isBlocked, isLiveMode, isSendingMessage, liveCurrentUserId, liveRecipientId, localFallbackMessages, localThreadRecipientId, outboundSharedContext, queryClient, scrollToLatestMessage, sendScale, showChatNotice]);

  const appendDraftAttachment = useCallback(async (type: "image" | "voice", text: string, mediaUri?: string) => {
    if (!hasResolvedRecipient) {
      showChatNotice("Choose a valid conversation before sending a message");
      return false;
    }
    if (isBlocked) {
      showChatNotice("Unblock this user before sending a message");
      return false;
    }
    if (isLiveMode && !liveCurrentUserId) {
      showChatNotice("Wait for your profile to finish loading before sending.");
      return false;
    }

    if (isLiveMode) {
      try {
        const sentMessage = await sendLiveMessage({
          recipientId: liveRecipientId,
          text,
          ...outboundSharedContext,
          type,
          mediaUri,
        });
        queryClient.setQueryData<LiveMessage[]>(queryKeys.messages.thread(liveCurrentUserId, liveRecipientId), (previous = []) => [...previous, sentMessage]);
      } catch (error) {
        showChatNotice(error instanceof Error ? error.message : type === "image" ? "Image attachment failed" : "Voice message failed");
        return false;
      }
    } else {
      const localMessage = createLocalMessage(text, type, outboundSharedContext, mediaUri);
      const localThreadKey = queryKeys.messages.localThread(liveCurrentUserId, localThreadRecipientId);
      const previousMessages = queryClient.getQueryData<ChatMessage[]>(localThreadKey) ?? localFallbackMessages;
      queryClient.setQueryData<ChatMessage[]>(localThreadKey, (previous = localFallbackMessages) => [...previous, localMessage]);
      try {
        await appendLocalChatMessage(liveCurrentUserId, localThreadRecipientId, localMessage, localFallbackMessages);
      } catch {
        queryClient.setQueryData<ChatMessage[]>(localThreadKey, previousMessages);
        showChatNotice(type === "image" ? "Could not save image" : "Could not save voice message");
        return false;
      }
    }
    scrollToLatestMessage();
    return true;
  }, [hasResolvedRecipient, isBlocked, isLiveMode, liveCurrentUserId, liveRecipientId, localFallbackMessages, localThreadRecipientId, outboundSharedContext, queryClient, scrollToLatestMessage, showChatNotice]);

  const handleImageAttachment = useCallback(async () => {
    if (isImageUploading) {
      return;
    }
    if (!hasResolvedRecipient) {
      showChatNotice("Choose a valid conversation before sending a message");
      return;
    }
    if (isBlocked) {
      showChatNotice("Unblock this user before sending a message");
      return;
    }

    setIsImageUploading(true);
    try {
      const pickedUris = await pickImageUris({
        quality: 0.82,
        errorMessage: "Could not open your photo library. Try again or paste an image URL where available.",
        errorTitle: "Could not attach image",
        permissionMessage: "Allow photo access to attach an image to this conversation.",
        selectionLimit: 1,
      });
      if (!pickedUris[0]) {
        showChatNotice("No image selected");
        return;
      }
      const selectedUri = pickedUris[0];
      const messageMediaUri = isLiveMode ? await uploadImageReference(selectedUri) : selectedUri;
      const didAttach = await appendDraftAttachment("image", "Shared an image", messageMediaUri);
      if (didAttach) {
        showChatNotice("Image attached to conversation");
      }
    } catch (error) {
      showChatNotice(error instanceof Error ? error.message : "Image attachment failed");
    } finally {
      setIsImageUploading(false);
    }
  }, [appendDraftAttachment, hasResolvedRecipient, isBlocked, isImageUploading, isLiveMode, showChatNotice]);

  const handleVoiceAttachment = useCallback(async () => {
    if (!hasResolvedRecipient) {
      showChatNotice("Choose a valid conversation before sending a message");
      return;
    }
    if (isBlocked) {
      showChatNotice("Unblock this user before sending a message");
      return;
    }
    if (isVoiceUploading || isPreparingVoice) {
      return;
    }

    if (audioRecorderState.isRecording) {
      setIsVoiceUploading(true);
      try {
        const durationLabel = formatVoiceDuration(audioRecorderState.durationMillis);
        await audioRecorder.stop();
        if (!audioRecorder.uri) {
          showChatNotice("Voice recording could not be saved");
          return;
        }

        const mediaUri = isLiveMode ? await uploadAudioReference(audioRecorder.uri) : audioRecorder.uri;
        const didAttach = await appendDraftAttachment("voice", `Voice message - ${durationLabel}`, mediaUri);
        if (didAttach) {
          showChatNotice("Voice message sent");
        }
      } catch (error) {
        showChatNotice(error instanceof Error ? error.message : "Voice recording failed");
      } finally {
        setIsVoiceUploading(false);
      }
      return;
    }

    setIsPreparingVoice(true);
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        showChatNotice("Microphone permission is required for voice messages");
        return;
      }

      await setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: true,
      });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      showChatNotice("Recording voice note. Tap again to send.");
    } catch (error) {
      showChatNotice(error instanceof Error ? error.message : "Could not start voice recording");
    } finally {
      setIsPreparingVoice(false);
    }
  }, [appendDraftAttachment, audioRecorder, audioRecorderState.durationMillis, audioRecorderState.isRecording, hasResolvedRecipient, isBlocked, isLiveMode, isPreparingVoice, isVoiceUploading, showChatNotice]);

  const renderMessage = useCallback(({ item, index }: { item: ChatMessage; index: number }) => {
    const isMe = item.senderId === "me";
    const prevMsg = index > 0 ? messages[index - 1] : null;
    const showDate = !prevMsg || prevMsg.timestamp !== item.timestamp;
    const isConsecutive = prevMsg && prevMsg.senderId === item.senderId && !showDate;
    const messageSharedService = item.sharedServiceId ? serviceProviderSource.find((provider) => provider.id === item.sharedServiceId) : undefined;
    const messageSharedEvent = item.sharedEventId ? sharedEventSource.find((event) => event.id === item.sharedEventId) : undefined;
    const canShowMessageSharedEvent = !item.sharedEventId || dataSourceMode === "live" || Boolean(messageSharedEvent);
    const canShowMessageSharedProfile = item.sharedProfileId ? canShowProfileId(item.sharedProfileId) : false;
    const messageSharedProfile = canShowMessageSharedProfile && item.sharedProfileId ? profiles.find((candidate) => isSameLiveUserId(candidate.id, item.sharedProfileId)) : undefined;
    const sharedPreview = item.sharedPostId
      ? {
        kind: "post" as const,
        label: "Shared post",
        name: item.sharedPostName ?? "Shared post",
        image: item.sharedPostImage,
        icon: ImagePlus,
        onPress: () => router.push({ pathname: "/post-detail", params: { postId: item.sharedPostId } }),
      }
      : item.sharedProfileId && canShowMessageSharedProfile
      ? {
        kind: "profile" as const,
        label: "Shared profile",
        name: item.sharedProfileName ?? messageSharedProfile?.name ?? "Shared profile",
        image: item.sharedProfileImage ?? messageSharedProfile?.avatar,
        icon: UserRound,
        onPress: () => router.push({ pathname: "/user-profile", params: { userId: item.sharedProfileId, source: "chat-message" } }),
      }
      : item.sharedServiceId
        ? {
          kind: "service" as const,
          label: "Shared service",
          name: item.sharedServiceName ?? messageSharedService?.businessName ?? "Shared service",
          image: item.sharedServiceImage ?? messageSharedService?.coverImage ?? messageSharedService?.profileImage,
          icon: Sparkles,
          onPress: () => router.push({ pathname: "/service-profile", params: { providerId: item.sharedServiceId } }),
        }
        : item.sharedEventId && canShowMessageSharedEvent
          ? {
            kind: "event" as const,
            label: "Shared event",
            name: item.sharedEventName ?? messageSharedEvent?.title ?? "Shared event",
            image: item.sharedEventImage ?? messageSharedEvent?.cover,
            icon: Calendar,
            onPress: () => router.push({ pathname: "/event-detail", params: { eventId: item.sharedEventId } }),
          }
          : null;

    return (
      <View>
        {showDate && index === 0 && (
          <View style={styles.dateSeparator}>
            <View style={[styles.dateLine, { backgroundColor: colors.border }]} />
            <View style={[styles.datePill, { backgroundColor: colors.card }]}>
              <Text style={[styles.dateText, { color: colors.mutedForeground }]}>Today</Text>
            </View>
            <View style={[styles.dateLine, { backgroundColor: colors.border }]} />
          </View>
        )}
        <View style={[styles.messageBubbleRow, isMe ? styles.messageBubbleRowMe : styles.messageBubbleRowOther, isConsecutive ? styles.consecutiveMsg : undefined]}>
          {!isMe && !isConsecutive && <Image source={{ uri: avatarUri }} style={[styles.bubbleAvatar, { backgroundColor: colors.secondary }]} contentFit="cover" />}
          {!isMe && isConsecutive && <View style={styles.bubbleAvatarPlaceholder} />}
          <View style={[styles.bubble, isMe ? [styles.bubbleMe, { backgroundColor: colors.primary }] : [styles.bubbleOther, { backgroundColor: colors.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.cardBorder }], isConsecutive && isMe && styles.bubbleMeConsecutive, isConsecutive && !isMe && styles.bubbleOtherConsecutive]}>
            {sharedPreview ? (
              <TouchableOpacity
                testID={`chat-message-shared-${sharedPreview.kind}-${item.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Open ${sharedPreview.label.toLowerCase()} ${sharedPreview.name}`}
                activeOpacity={0.75}
                onPress={sharedPreview.onPress}
                style={[styles.messageSharedPreview, { backgroundColor: isMe ? "rgba(255,255,255,0.14)" : colors.secondary }]}
              >
                <View style={[styles.messageSharedThumb, { backgroundColor: isMe ? "rgba(255,255,255,0.16)" : colors.background }]}>
                  {sharedPreview.image ? (
                    <Image source={{ uri: sharedPreview.image }} style={styles.messageSharedImage} contentFit="cover" />
                  ) : (
                    <sharedPreview.icon size={15} color={isMe ? colors.primaryButtonText : colors.primary} />
                  )}
                </View>
                <View style={styles.messageSharedCopy}>
                  <Text style={[styles.messageSharedLabel, { color: isMe ? "rgba(255,255,255,0.72)" : colors.accent }]}>{sharedPreview.label}</Text>
                  <Text style={[styles.messageSharedName, { color: isMe ? colors.primaryButtonText : colors.foreground }]} numberOfLines={1}>{sharedPreview.name}</Text>
                </View>
                <ChevronRight size={14} color={isMe ? "rgba(255,255,255,0.7)" : colors.mutedForeground} />
              </TouchableOpacity>
            ) : null}
            {item.type === "image" ? (
              <View style={styles.attachmentBlock}>
                {item.mediaUri ? (
                  <Image source={{ uri: item.mediaUri }} style={styles.imageAttachment} contentFit="cover" />
                ) : (
                  <View style={[styles.imageAttachmentPlaceholder, { backgroundColor: isMe ? "rgba(255,255,255,0.14)" : colors.secondary }]}>
                    <ImagePlus size={22} color={isMe ? colors.primaryButtonText : colors.primary} />
                  </View>
                )}
                <Text style={[styles.attachmentCaption, isMe ? { color: colors.primaryButtonText } : { color: colors.foreground }]}>{item.text}</Text>
              </View>
            ) : item.type === "voice" ? (
              <TouchableOpacity
                testID={`chat-voice-message-${item.id}`}
                accessibilityRole={item.mediaUri ? "button" : "text"}
                accessibilityLabel={item.mediaUri ? "Open voice message" : "Voice message unavailable"}
                accessibilityState={{ disabled: !item.mediaUri }}
                aria-disabled={!item.mediaUri}
                disabled={!item.mediaUri}
                activeOpacity={0.75}
                onPress={() => {
                  if (!item.mediaUri) return;
                  void Linking.openURL(item.mediaUri).catch(() => showChatNotice("Could not open voice message"));
                }}
                style={[styles.voiceAttachment, { backgroundColor: isMe ? "rgba(255,255,255,0.14)" : colors.secondary }]}
              >
                <Mic size={16} color={isMe ? colors.primaryButtonText : colors.primary} />
                <View style={styles.voiceBars}>
                  {[0, 1, 2, 3, 4].map((bar) => (
                    <View key={bar} style={[styles.voiceBar, { height: 8 + (bar % 3) * 5, backgroundColor: isMe ? colors.primaryButtonText : colors.primary }]} />
                  ))}
                </View>
                <Text style={[styles.voiceLabel, isMe ? { color: colors.primaryButtonText } : { color: colors.foreground }]}>{item.text}</Text>
              </TouchableOpacity>
            ) : (
              <Text style={[styles.bubbleText, isMe ? { color: colors.primaryButtonText } : { color: colors.foreground }]}>{item.text}</Text>
            )}
            {showTranslations && !isMe ? (
              <View style={[styles.translationBox, isMe ? styles.translationBoxMe : { backgroundColor: colors.secondary }]}>
                <Languages size={11} color={isMe ? colors.primaryButtonText : colors.accent} />
                <Text style={[styles.translationText, isMe ? { color: colors.primaryButtonText } : { color: colors.textSecondary }]}>
                  {translateChatMessage(item.text)}
                </Text>
              </View>
            ) : null}
            <View style={styles.bubbleMeta}>
              <Text style={[styles.bubbleTime, isMe ? { color: colors.isDark ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.6)' } : { color: colors.mutedForeground }]}>{item.timestamp}</Text>
              {isMe && (item.read ? <CheckCheck size={12} color={colors.isDark ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.7)'} /> : <Check size={12} color={colors.isDark ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.45)'} />)}
            </View>
          </View>
        </View>
      </View>
    );
  }, [avatarUri, canShowProfileId, colors, dataSourceMode, messages, profiles, serviceProviderSource, sharedEventSource, showChatNotice, showTranslations]);

  if (isLiveMode && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="chat" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  if (!hasRecipient || recipientLookupPending || !hasResolvedRecipient) {
    const emptyTitle = recipientLookupPending
      ? "Opening conversation"
      : hasRecipient
        ? "Conversation not found"
        : "Choose a conversation";
    const emptyMessage = recipientLookupPending
      ? "Checking whether this chat belongs to a member, provider, or event organizer."
      : hasRecipient
        ? "This chat target could not be found. Open an existing conversation or contact the provider/profile again."
        : "Open a match, provider, event organizer, or message request before sending a chat message.";

    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen
          options={{
            title: "Chat",
            headerTitle: "Chat",
            headerLeft: () => null,
            headerRight: () => null,
            headerStyle: { backgroundColor: colors.background },
            headerTintColor: colors.foreground,
            headerShadowVisible: false,
          }}
        />
        <View style={styles.emptyChatState}>
          <View style={[styles.emptyChatIcon, { backgroundColor: colors.secondary }]}>
            <UserRound size={30} color={colors.primary} />
          </View>
          <Text style={[styles.emptyChatTitle, { color: colors.foreground }]}>{emptyTitle}</Text>
          <Text style={[styles.emptyChatText, { color: colors.mutedForeground }]}>{emptyMessage}</Text>
          <TouchableOpacity testID="chat-empty-open-messages" accessibilityRole="button" accessibilityLabel="Open messages" style={[styles.emptyChatButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => router.replace("/messages")}>
            <Text style={[styles.emptyChatButtonText, { color: colors.primaryButtonText }]}>Open Messages</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        title: "",
        headerLeft: () => (
          <View style={styles.headerLeft}>
            <View style={styles.headerUserInfo}>
              <View style={styles.headerAvatarWrap}>
                <Image source={{ uri: avatarUri }} style={[styles.headerAvatar, { backgroundColor: colors.secondary }]} contentFit="cover" />
                {isOnline && <View style={[styles.headerOnlineDot, { backgroundColor: colors.onlineGreen, borderColor: colors.background }]} />}
              </View>
              <View>
                <Text style={[styles.headerName, { color: colors.foreground }]}>{displayName}</Text>
                <Text style={[styles.headerStatus, { color: colors.mutedForeground }, isOnline && { color: colors.onlineGreen }]}>{isOnline ? "Online now" : "Last seen recently"}</Text>
              </View>
            </View>
          </View>
        ),
        headerRight: () => (
          <View style={styles.headerActions}>
            <TouchableOpacity
              testID="chat-start-voice-call"
              accessibilityRole="button"
              style={[styles.headerActionBtn, { backgroundColor: colors.secondary }, !canStartChatCall && styles.disabledControl]}
              activeOpacity={0.7}
              accessibilityLabel={canStartChatCall ? "Request voice call" : "Voice call unavailable while blocked"}
              accessibilityState={{ disabled: !canStartChatCall }}
              aria-disabled={!canStartChatCall}
              disabled={!canStartChatCall}
              onPress={() => startCall("voice")}
            >
              <Phone size={17} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity
              testID="chat-start-video-call"
              accessibilityRole="button"
              style={[styles.headerActionBtn, { backgroundColor: colors.secondary }, !canStartChatCall && styles.disabledControl]}
              activeOpacity={0.7}
              accessibilityLabel={canStartChatCall ? "Request video call" : "Video call unavailable while blocked"}
              accessibilityState={{ disabled: !canStartChatCall }}
              aria-disabled={!canStartChatCall}
              disabled={!canStartChatCall}
              onPress={() => startCall("video")}
            >
              <Video size={17} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity testID="chat-open-actions" accessibilityRole="button" accessibilityLabel="Open chat options" accessibilityState={{ expanded: showChatActions }} aria-expanded={showChatActions} style={[styles.headerActionBtn, { backgroundColor: colors.secondary }]} activeOpacity={0.7} onPress={() => setShowChatActions((value) => !value)}>
              <MoreVertical size={17} color={colors.primary} />
            </TouchableOpacity>
          </View>
        ),
        headerStyle: { backgroundColor: colors.background },
        headerShadowVisible: false,
        headerBackTitle: " ",
      }} />

      {showChatActions ? (
        <View testID="chat-actions-menu" style={[styles.chatActionsMenu, useCompactComposerLayout && styles.chatActionsMenuCompact, { backgroundColor: colors.card, borderColor: colors.cardBorder }, platformShadow({ color: "#000000", offsetY: 6, radius: 12, opacity: 0.13, elevation: 8 })]}>
          <TouchableOpacity testID="chat-action-view-profile" accessibilityRole="button" accessibilityLabel={isServiceConversation ? "View service profile" : "View profile"} style={styles.chatActionRow} activeOpacity={0.75} onPress={() => {
            setShowChatActions(false);
            if (isServiceConversation && serviceRecipient) {
              router.push({ pathname: "/service-profile", params: { providerId: serviceRecipient.id } });
              return;
            }
            if (resolvedUserId) {
              router.push({ pathname: "/user-profile", params: { userId: resolvedUserId } });
            }
          }}>
            <UserRound size={16} color={colors.primary} />
            <Text style={[styles.chatActionText, { color: colors.foreground }]}>{isServiceConversation ? "View service profile" : "View profile"}</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="chat-action-report" accessibilityRole="button" accessibilityLabel={isServiceConversation ? "Report provider" : "Report conversation"} style={styles.chatActionRow} activeOpacity={0.75} onPress={() => {
            setShowChatActions(false);
            if (isServiceConversation && serviceRecipient) {
              router.push({ pathname: "/report", params: { targetType: "service", targetId: serviceRecipient.id } });
              return;
            }
            if (resolvedUserId) {
              router.push({ pathname: "/report", params: { targetType: "profile", targetId: resolvedUserId } });
            }
          }}>
            <Flag size={16} color={colors.warning} />
            <Text style={[styles.chatActionText, { color: colors.foreground }]}>{isServiceConversation ? "Report provider" : "Report conversation"}</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="chat-action-block" accessibilityRole="button" accessibilityLabel={isBlocked ? (isServiceConversation ? "Unblock provider" : "Unblock user") : (isServiceConversation ? "Block provider" : "Block user")} accessibilityState={{ disabled: isBlockActionPending, busy: isBlockActionPending }} aria-disabled={isBlockActionPending} disabled={isBlockActionPending} style={[styles.chatActionRow, isBlockActionPending && styles.disabledControl]} activeOpacity={isBlockActionPending ? 1 : 0.75} onPress={() => {
            if (isBlockActionPending) {
              return;
            }
            const nextBlocked = !isBlocked;
            const previousBlocked = isBlocked;
            setIsBlockActionPending(true);
            setIsBlocked(nextBlocked);
            setShowChatActions(false);
            showChatNotice(nextBlocked ? "User blocked" : "User unblocked");
            if (nextBlocked) {
              endCall();
            }
            if (dataSourceMode === "live" && resolvedUserId) {
              const currentBlockedIds = preferencesQuery.data?.blockedProfileIds ?? [];
              const targetBlockedId = toLiveUserId(resolvedUserId);
              const nextBlockedIds = nextBlocked
                ? [...currentBlockedIds, targetBlockedId].filter((id, index, all) => all.findIndex((candidate) => isSameLiveUserId(candidate, id)) === index)
                : currentBlockedIds.filter((id) => !isSameLiveUserId(id, targetBlockedId));
              preferencesMutation.mutate(
                { blockedProfileIds: nextBlockedIds },
                {
                  onError: () => {
                    setIsBlocked(previousBlocked);
                    showChatNotice("Could not save block setting");
                  },
                  onSettled: () => {
                    setIsBlockActionPending(false);
                  },
                },
              );
            } else if (resolvedUserId) {
              const currentBlockedIds = preferencesQuery.data?.blockedProfileIds ?? [];
              const targetBlockedId = toLiveUserId(resolvedUserId);
              const nextBlockedIds = nextBlocked
                ? [...currentBlockedIds, targetBlockedId].filter((id, index, all) => all.findIndex((candidate) => isSameLiveUserId(candidate, id)) === index)
                : currentBlockedIds.filter((id) => !isSameLiveUserId(id, targetBlockedId));
              void updateLocalUserPreferences({ blockedProfileIds: nextBlockedIds }, liveCurrentUserId)
                .then((preferences) => {
                  queryClient.setQueryData(preferencesQueryKey, preferences);
                })
                .catch(() => {
                  setIsBlocked(previousBlocked);
                  showChatNotice("Could not save block setting");
                })
                .finally(() => {
                  setIsBlockActionPending(false);
                });
            } else {
              setIsBlockActionPending(false);
            }
          }}>
            <Ban size={16} color={colors.destructive} />
            <Text style={[styles.chatActionText, { color: colors.destructive }]}>{isBlockActionPending ? "Saving..." : isBlocked ? (isServiceConversation ? "Unblock provider" : "Unblock user") : (isServiceConversation ? "Block provider" : "Block user")}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {activeCall ? (
        <View style={[styles.callOverlay, useCompactCallLayout && styles.callOverlayCompact, { backgroundColor: colors.background }]}>
          <View style={[styles.callAvatarRing, useCompactCallLayout && styles.callAvatarRingCompact, { borderColor: colors.primary }]}>
            <Image source={{ uri: avatarUri }} style={[styles.callAvatar, useCompactCallLayout && styles.callAvatarCompact]} contentFit="cover" />
          </View>
          <Text style={[styles.callName, useCompactCallLayout && styles.callNameCompact, { color: colors.foreground }]}>{displayName}</Text>
          <Text style={[styles.callStatus, useCompactCallLayout && styles.callStatusCompact, { color: colors.mutedForeground }]}>
            {activeCall === "video"
              ? "Add a video-call request to chat. The receiver can answer in messages."
              : "Add a voice-call request to chat. The receiver can answer in messages."}
          </Text>
          <View style={[styles.callControls, useCompactCallLayout && styles.callControlsCompact]}>
            <TouchableOpacity
              testID="chat-call-add-request"
              accessibilityRole="button"
              style={[styles.callRequestButton, useCompactCallLayout && styles.callRequestButtonCompact, { backgroundColor: colors.primary }, !canAddCallRequest && styles.disabledControl]}
              activeOpacity={canAddCallRequest ? 0.75 : 1}
              accessibilityLabel={`Add ${activeCall === "video" ? "video" : "voice"} call request to message composer`}
              accessibilityState={{ disabled: !canAddCallRequest, busy: isSendingMessage }}
              aria-disabled={!canAddCallRequest}
              disabled={!canAddCallRequest}
              onPress={addCallRequestToComposer}
            >
              <Send size={18} color={colors.primaryButtonText} />
              <Text style={[styles.callRequestButtonText, { color: colors.primaryButtonText }]}>Add request</Text>
            </TouchableOpacity>
            <TouchableOpacity testID="chat-end-call" accessibilityRole="button" style={[styles.callEndButton, useCompactCallLayout && styles.callEndButtonCompact, { backgroundColor: colors.destructive }]} activeOpacity={0.75} accessibilityLabel="Cancel call request" onPress={endCall}>
              <PhoneOff size={22} color={colors.primaryButtonText} />
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      <View style={[styles.safetyBanner, { backgroundColor: colors.info + "0D" }]}>
        <Shield size={13} color={colors.info} />
        <Text style={[styles.safetyText, { color: colors.info }]}>Never share personal info early. Report anything suspicious.</Text>
        <TouchableOpacity
          testID="chat-toggle-translations"
          accessibilityRole="switch"
          style={[styles.translateBtn, { backgroundColor: showTranslations ? colors.accent : colors.accent + "14" }]}
          activeOpacity={0.7}
          accessibilityLabel={showTranslations ? "Hide chat translations" : "Show chat translations"}
          accessibilityState={{ checked: showTranslations }}
          aria-checked={showTranslations}
          onPress={() => {
            setShowTranslations((value) => !value);
            showChatNotice(showTranslations ? "Translations hidden" : "Translations shown");
          }}
        >
          <Languages size={14} color={showTranslations ? colors.primaryButtonText : colors.accent} />
        </TouchableOpacity>
      </View>

      {shouldShowOneTimeSharedContext && resolvedSharedServiceName ? (
        <SharedContextBanner
          name={resolvedSharedServiceName}
          image={resolvedSharedServiceImage}
          label="Shared service"
          meta="Tap to view service profile"
          icon={Sparkles}
          testID="chat-shared-service-open"
          onOpen={sharedId ? () => router.push({ pathname: "/service-profile", params: { providerId: sharedId } }) : undefined}
        />
      ) : null}
      {showCompactServiceContext && serviceRecipient ? (
        <SharedContextBanner
          name={serviceRecipient.businessName}
          image={serviceRecipient.coverImage}
          label="Service chat"
          meta={`${serviceRecipient.location} - tap to view profile`}
          icon={Sparkles}
          testID="chat-service-context-open"
          onOpen={() => router.push({ pathname: "/service-profile", params: { providerId: serviceRecipient.id } })}
        />
      ) : null}
      {shouldShowOneTimeSharedContext && resolvedSharedEventName ? (
        <SharedContextBanner
          name={resolvedSharedEventName}
          image={resolvedSharedEventImage}
          label="Shared event"
          meta="Tap to view event details"
          icon={Calendar}
          testID="chat-shared-event-open"
          onOpen={sharedEventId ? () => router.push({ pathname: "/event-detail", params: { eventId: sharedEventId } }) : undefined}
        />
      ) : null}
      {shouldShowOneTimeSharedContext && resolvedSharedProfileName ? (
        <SharedContextBanner
          name={resolvedSharedProfileName}
          image={resolvedSharedProfileImage}
          label="Shared profile"
          meta="Tap to view profile"
          icon={UserRound}
          testID="chat-shared-profile-open"
          onOpen={sharedProfileId ? () => router.push({ pathname: "/user-profile", params: { userId: sharedProfileId, source: "chat-share" } }) : undefined}
        />
      ) : null}
      {shouldShowOneTimeSharedContext && resolvedSharedPostName ? (
        <SharedContextBanner
          name={resolvedSharedPostName}
          image={resolvedSharedPostImage}
          label="Shared post"
          meta="Tap to view post"
          icon={ImagePlus}
          testID="chat-shared-post-open"
          onOpen={sharedPostId ? () => router.push({ pathname: "/post-detail", params: { postId: sharedPostId } }) : undefined}
        />
      ) : null}
      {chatNotice && (
        <View testID="chat-notice" style={[styles.chatNotice, { backgroundColor: colors.primary }]}>
          <Text style={[styles.chatNoticeText, { color: colors.primaryButtonText }]}>{chatNotice}</Text>
        </View>
      )}
      {isBlocked ? (
        <View testID="chat-blocked-banner" style={[styles.blockedBanner, { backgroundColor: colors.destructive + "12", borderColor: colors.destructive + "33" }]}>
          <Ban size={13} color={colors.destructive} />
          <Text style={[styles.blockedBannerText, { color: colors.destructive }]}>You blocked this user. Unblock from chat options to send messages.</Text>
        </View>
      ) : null}

      {profile && !isServiceConversation && (
        <View style={[styles.sharedInterestsBar, { borderBottomColor: colors.border }]}>
          <Text style={[styles.sharedLabel, { color: colors.mutedForeground }]}>You both like:</Text>
          {SHARED_INTERESTS.map((interest) => (
            <View key={interest} style={[styles.sharedChip, { backgroundColor: colors.accent + "14" }]}>
              <Text style={[styles.sharedChipText, { color: colors.accent }]}>{interest}</Text>
            </View>
          ))}
        </View>
      )}

      <KeyboardAvoidingView style={styles.chatArea} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={100}>
        <FlatList {...LONG_LIST_PERFORMANCE_PROPS} ref={flatListRef} data={messages} renderItem={renderMessage} keyExtractor={(item) => item.id} contentContainerStyle={styles.messagesList} showsVerticalScrollIndicator={false} inverted={false}
          ListHeaderComponent={profile && !isServiceConversation
            ? <MatchBanner name={displayName} avatar={avatarUri} />
            : showFullServiceIntro && serviceRecipient
              ? (
                <ServiceConversationIntro
                  provider={serviceRecipient}
                  displayRating={serviceIntroMetrics.rating}
                  displayReviews={serviceIntroMetrics.reviews}
                  onViewProfile={() => router.push({ pathname: "/service-profile", params: { providerId: serviceRecipient.id } })}
                  onPrompt={(text) => setInputText(text)}
                  promptsDisabled={isBlocked}
                />
              )
              : null}
          ListFooterComponent={showTypingIndicator ? <TypingIndicator /> : null}
        />

        {!inputText.trim() && messages.length > 0 && !isBlocked && (
          <QuickReplySuggestions
            onSelect={(text: string) => setInputText(text)}
            replies={isServiceConversation ? SERVICE_QUICK_REPLIES : QUICK_REPLIES}
            label={isServiceConversation ? "Service questions" : "Suggested"}
          />
        )}

        <View style={[styles.composerContainer, useCompactComposerLayout && styles.composerContainerCompact, { borderTopColor: colors.border, backgroundColor: colors.secondary }]}>
          <View style={styles.composerRow}>
            <TouchableOpacity testID="chat-attach-image" accessibilityRole="button" style={[styles.composerIcon, (isBlocked || isImageUploading) && styles.disabledControl]} activeOpacity={0.6} accessibilityLabel="Attach image" accessibilityState={{ disabled: isBlocked || isImageUploading, busy: isImageUploading }} aria-disabled={isBlocked || isImageUploading} disabled={isBlocked || isImageUploading} onPress={handleImageAttachment}><ImagePlus size={21} color={colors.mutedForeground} /></TouchableOpacity>
            <TouchableOpacity testID="chat-insert-gift" accessibilityRole="button" style={[styles.composerIcon, isBlocked && styles.disabledControl]} activeOpacity={0.6} accessibilityLabel="Insert gift message" accessibilityState={{ disabled: isBlocked }} aria-disabled={isBlocked} disabled={isBlocked} onPress={() => setInputText((text: string) => `${text.trim()}${text.trim() ? " " : ""}I found something you might like.`)}><Gift size={19} color={colors.warning} /></TouchableOpacity>
            <View style={[styles.inputWrapper, { backgroundColor: colors.card }]}>
              <TextInput testID="chat-message-input" accessibilityLabel="Message text" accessibilityState={{ disabled: isBlocked }} aria-disabled={isBlocked} style={[styles.textInput, { color: colors.foreground }, isBlocked && styles.disabledControl, WEB_TEXT_INPUT_RESET]} placeholder={isBlocked ? "Unblock this user to send messages" : "Type a message..."} placeholderTextColor={colors.mutedForeground} value={inputText} onChangeText={setInputText} editable={!isBlocked} multiline maxLength={4000} />
              <TouchableOpacity testID="chat-insert-smile" accessibilityRole="button" activeOpacity={0.6} accessibilityLabel="Insert smile" accessibilityState={{ disabled: isBlocked }} aria-disabled={isBlocked} disabled={isBlocked} style={[styles.inlineComposerIcon, isBlocked && styles.disabledControl]} onPress={() => setInputText((text: string) => `${text}${text ? " " : ""}:)`)}><Smile size={19} color={colors.mutedForeground} /></TouchableOpacity>
            </View>
            {inputText.trim() ? (
              <Animated.View style={{ transform: [{ scale: sendScale }] }}>
                <TouchableOpacity testID="chat-send-message" accessibilityRole="button" style={[styles.sendButton, { backgroundColor: colors.primary }, (isBlocked || isSendingMessage) && styles.disabledControl]} onPress={handleSend} activeOpacity={0.7} accessibilityLabel="Send message" accessibilityState={{ disabled: isBlocked || isSendingMessage, busy: isSendingMessage }} aria-disabled={isBlocked || isSendingMessage} disabled={isBlocked || isSendingMessage}>
                  <Send size={17} color={colors.primaryButtonText} />
                </TouchableOpacity>
              </Animated.View>
            ) : (
              <TouchableOpacity
                testID="chat-record-voice"
                accessibilityRole="button"
                style={[styles.micButton, { backgroundColor: audioRecorderState.isRecording ? colors.primary : colors.card }, (isBlocked || isVoiceUploading || isPreparingVoice) && styles.disabledControl]}
                activeOpacity={0.7}
                accessibilityLabel={audioRecorderState.isRecording ? "Stop and send voice note" : isPreparingVoice ? "Preparing voice note" : "Record voice note"}
                accessibilityState={{ disabled: isBlocked || isVoiceUploading || isPreparingVoice, selected: audioRecorderState.isRecording, busy: isVoiceUploading || isPreparingVoice }}
                aria-disabled={isBlocked || isVoiceUploading || isPreparingVoice}
                aria-selected={audioRecorderState.isRecording}
                disabled={isBlocked || isVoiceUploading || isPreparingVoice}
                onPress={handleVoiceAttachment}
              >
                <Mic size={19} color={audioRecorderState.isRecording ? colors.primaryButtonText : colors.primary} />
              </TouchableOpacity>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  emptyChatState: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 12 },
  emptyChatIcon: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  emptyChatTitle: { fontSize: 20, fontWeight: "900" as const, textAlign: "center" as const },
  emptyChatText: { fontSize: 14, lineHeight: 20, textAlign: "center" as const },
  emptyChatButton: { minHeight: 44, borderRadius: 22, paddingHorizontal: 20, paddingVertical: 12, marginTop: 4, justifyContent: "center" },
  emptyChatButtonText: { fontSize: 14, fontWeight: "900" as const },
  headerLeft: { flexDirection: "row", alignItems: "center" },
  headerUserInfo: { flexDirection: "row", alignItems: "center", gap: 10 },
  headerAvatarWrap: { position: "relative" },
  headerAvatar: { width: 36, height: 36, borderRadius: 18 },
  headerOnlineDot: { position: "absolute", bottom: 0, right: 0, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  headerName: { fontSize: 15, fontWeight: "700" as const },
  headerStatus: { fontSize: 11, fontWeight: "500" as const },
  headerActions: { flexDirection: "row", gap: 4 },
  headerActionBtn: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  chatActionsMenu: { position: "absolute", top: Platform.OS === "web" ? 58 : 92, right: 12, zIndex: 35, elevation: 35, borderRadius: 18, borderWidth: 1, paddingVertical: 7, minWidth: 212 },
  chatActionsMenuCompact: { top: -18 },
  chatActionRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  chatActionText: { fontSize: 13, fontWeight: "800" as const },
  callOverlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 45, elevation: 45, alignItems: "center", justifyContent: "center", padding: 24 },
  callOverlayCompact: { bottom: 86, paddingHorizontal: 16, paddingVertical: 10 },
  callAvatarRing: { width: 122, height: 122, borderRadius: 61, borderWidth: 3, padding: 4, marginBottom: 16 },
  callAvatarRingCompact: { display: "none" },
  callAvatar: { width: "100%", height: "100%", borderRadius: 57 },
  callAvatarCompact: { borderRadius: 25 },
  callName: { fontSize: 24, fontWeight: "900" as const, textAlign: "center" },
  callNameCompact: { fontSize: 18 },
  callStatus: { fontSize: 14, fontWeight: "700" as const, marginTop: 7, textAlign: "center" },
  callStatusCompact: { fontSize: 12, marginTop: 2 },
  callControls: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 28 },
  callControlsCompact: { gap: 10, marginTop: 10 },
  callRequestButton: { minHeight: 52, borderRadius: 26, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  callRequestButtonCompact: { minHeight: 46, borderRadius: 23, paddingHorizontal: 14 },
  callRequestButtonText: { fontSize: 14, fontWeight: "900" as const },
  callEndButton: { width: 58, height: 58, borderRadius: 29, alignItems: "center", justifyContent: "center" },
  callEndButtonCompact: { width: 46, height: 46, borderRadius: 23 },
  safetyBanner: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 16, marginTop: 2, marginBottom: 4, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  safetyText: { fontSize: 11, flex: 1, fontWeight: "500" as const },
  translateBtn: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  chatNotice: { alignSelf: "center", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, marginBottom: 5 },
  chatNoticeText: { fontSize: 12, fontWeight: "900" as const },
  blockedBanner: { flexDirection: "row", alignItems: "center", gap: 7, marginHorizontal: 16, marginBottom: 8, borderRadius: 14, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 9 },
  blockedBannerText: { flex: 1, fontSize: 12, lineHeight: 16, fontWeight: "800" as const },
  chatArea: { flex: 1 },
  messagesList: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 8 },
  dateSeparator: { flexDirection: "row", alignItems: "center", marginVertical: 14, paddingHorizontal: 8 },
  dateLine: { flex: 1, height: StyleSheet.hairlineWidth },
  datePill: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4 },
  dateText: { fontSize: 11, fontWeight: "600" as const },
  matchBanner: { alignItems: "center", paddingVertical: 14 },
  matchBannerContent: { alignItems: "center", gap: 8 },
  matchBannerAvatar: { width: 60, height: 60, borderRadius: 30, borderWidth: 2.5 },
  matchBannerText: { alignItems: "center" },
  matchBannerTitle: { fontSize: 14, fontWeight: "700" as const },
  matchBannerSub: { fontSize: 12, marginTop: 2 },
  matchBannerDivider: { width: 40, height: 2, borderRadius: 1, marginTop: 12 },
  messageBubbleRow: { flexDirection: "row", marginBottom: 6, maxWidth: "82%" },
  consecutiveMsg: { marginBottom: 2 },
  messageBubbleRowMe: { alignSelf: "flex-end" },
  messageBubbleRowOther: { alignSelf: "flex-start" },
  bubbleAvatar: { width: 28, height: 28, borderRadius: 14, marginRight: 8, marginTop: 2 },
  bubbleAvatarPlaceholder: { width: 28, marginRight: 8 },
  bubble: { borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9, maxWidth: "100%", minWidth: 0, flexShrink: 1 },
  bubbleMe: { borderBottomRightRadius: 6 },
  bubbleMeConsecutive: { borderTopRightRadius: 6 },
  bubbleOther: { borderBottomLeftRadius: 6 },
  bubbleOtherConsecutive: { borderTopLeftRadius: 6 },
  bubbleText: { fontSize: 14, lineHeight: 20, flexShrink: 1, flexWrap: "wrap" },
  messageSharedPreview: { minWidth: 210, maxWidth: 250, borderRadius: 15, padding: 8, flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 7 },
  messageSharedThumb: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  messageSharedImage: { width: "100%", height: "100%" },
  messageSharedCopy: { flex: 1, minWidth: 0 },
  messageSharedLabel: { fontSize: 10, fontWeight: "900" as const, textTransform: "uppercase" as const },
  messageSharedName: { marginTop: 2, fontSize: 12, fontWeight: "900" as const },
  attachmentBlock: { gap: 8, maxWidth: "100%" },
  imageAttachment: { width: 206, height: 152, borderRadius: 14 },
  imageAttachmentPlaceholder: { width: 206, height: 132, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  attachmentCaption: { fontSize: 13, lineHeight: 18, fontWeight: "700" as const },
  voiceAttachment: { minWidth: 210, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 10 },
  voiceBars: { flexDirection: "row", alignItems: "center", gap: 3 },
  voiceBar: { width: 3, borderRadius: 2, opacity: 0.82 },
  voiceLabel: { flex: 1, fontSize: 12, fontWeight: "800" as const },
  translationBox: { marginTop: 8, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 7, flexDirection: "row", alignItems: "flex-start", gap: 6 },
  translationBoxMe: { backgroundColor: "rgba(255,255,255,0.16)" },
  translationText: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: "600" as const },
  bubbleMeta: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", marginTop: 3, gap: 4 },
  bubbleTime: { fontSize: 10 },
  bubbleTimeMe: { color: "rgba(255,255,255,0.6)" },
  typingRow: { flexDirection: "row", alignSelf: "flex-start", marginTop: 4, marginLeft: 36 },
  typingBubble: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 10 },
  typingDot: { width: 7, height: 7, borderRadius: 3.5 },
  sharedInterestsBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 6, gap: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  sharedLabel: { fontSize: 11, fontWeight: "500" as const },
  sharedChip: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3 },
  sharedChipText: { fontSize: 10, fontWeight: "600" as const },
  sharedServiceCard: { marginHorizontal: 16, marginTop: 4, marginBottom: 8, borderRadius: 18, borderWidth: 1, padding: 10, flexDirection: "row", gap: 10 },
  sharedServiceImage: { width: 58, height: 58, borderRadius: 14 },
  sharedServiceCopy: { flex: 1, justifyContent: "center" },
  sharedServiceLabelRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  sharedServiceLabel: { fontSize: 11, fontWeight: "800" as const },
  sharedServiceName: { fontSize: 14, fontWeight: "900" as const, marginTop: 3 },
  sharedServiceMeta: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  sharedServiceMetaText: { fontSize: 11, fontWeight: "600" as const },
  serviceIntroCard: { marginVertical: 6, borderRadius: 20, borderWidth: 1, overflow: "hidden" },
  serviceIntroCover: { width: "100%", height: 94 },
  serviceIntroBody: { padding: 12, gap: 9 },
  serviceIntroHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  serviceIntroLogo: { width: 42, height: 42, borderRadius: 21, borderWidth: 2 },
  serviceIntroTitleWrap: { flex: 1 },
  serviceIntroNameRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  serviceIntroName: { flex: 1, fontSize: 16, fontWeight: "900" as const },
  serviceIntroSub: { marginTop: 2, fontSize: 12, fontWeight: "600" as const },
  serviceIntroMetaRow: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  serviceIntroMetaPill: { minHeight: 40, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 7, flexDirection: "row", alignItems: "center", gap: 5 },
  serviceIntroMetaText: { fontSize: 11, fontWeight: "800" as const },
  serviceIntroText: { fontSize: 13, lineHeight: 18, fontWeight: "600" as const },
  serviceIntroServices: { gap: 7 },
  serviceIntroServiceRow: { minHeight: 42, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 8 },
  serviceIntroServiceText: { flex: 1 },
  serviceIntroServiceName: { fontSize: 13, fontWeight: "900" as const },
  serviceIntroServicePrice: { marginTop: 2, fontSize: 11, fontWeight: "700" as const },
  serviceIntroActions: { flexDirection: "row", gap: 8 },
  serviceIntroSecondaryButton: { flex: 1, minHeight: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  serviceIntroSecondaryText: { fontSize: 13, fontWeight: "900" as const },
  serviceIntroPrimaryButton: { flex: 1, minHeight: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6, paddingHorizontal: 12 },
  serviceIntroPrimaryText: { fontSize: 13, fontWeight: "900" as const },
  quickReplySection: { paddingBottom: 6, borderTopWidth: StyleSheet.hairlineWidth },
  quickReplyHeader: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6 },
  quickReplyLabel: { fontSize: 11, fontWeight: "600" as const },
  quickReplyScroll: { paddingHorizontal: 12, gap: 6, paddingBottom: 4 },
  quickReplyChip: { minHeight: 40, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, justifyContent: "center" },
  quickReplyText: { fontSize: 12, fontWeight: "500" as const },
  composerContainer: { position: "relative", zIndex: 25, elevation: 25, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 70, borderTopWidth: StyleSheet.hairlineWidth },
  composerContainerCompact: { position: "absolute", left: 0, right: 0, bottom: 70, marginBottom: 0 },
  composerRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  composerIcon: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  inlineComposerIcon: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  inputWrapper: { flex: 1, flexDirection: "row", alignItems: "flex-end", borderRadius: 24, paddingHorizontal: 16, paddingVertical: 10, gap: 8, minHeight: 44 },
  textInput: { minHeight: 44, flex: 1, fontSize: 14, maxHeight: 100, paddingTop: 0, paddingBottom: 0 },
  sendButton: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  micButton: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  disabledControl: { opacity: 0.45 },
});

function formatMessageTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function mapLiveMessageToChat(message: LiveMessage, currentUserId: string): ChatMessage {
  return {
    id: message.id,
    senderId: isSameLiveUserId(message.senderId, currentUserId) ? "me" : toDisplayUserId(message.senderId),
    text: message.text,
    timestamp: formatMessageTime(message.createdAt),
    read: message.read,
    type: message.type,
    mediaUri: message.mediaUri,
    sharedServiceId: message.sharedServiceId,
    sharedServiceName: message.sharedServiceName,
    sharedServiceImage: message.sharedServiceImage,
    sharedEventId: message.sharedEventId,
    sharedEventName: message.sharedEventName,
    sharedEventImage: message.sharedEventImage,
    sharedProfileId: message.sharedProfileId,
    sharedProfileName: message.sharedProfileName,
    sharedProfileImage: message.sharedProfileImage,
    sharedPostId: message.sharedPostId,
    sharedPostName: message.sharedPostName,
    sharedPostImage: message.sharedPostImage,
  };
}

function translateChatMessage(text: string) {
  const exactTranslations: Record<string, string> = {
    "Hey! I saw you like architecture too. What do you think about the new Kurdish cultural center designs?": "Hei. Jeg s\u00E5 at du ogs\u00E5 liker arkitektur. Hva synes du om de nye kurdiske kultursenter-designene?",
    "Exactly! The way they used geometric patterns from traditional Kurdish rugs as structural elements is genius.": "Nettopp. M\u00E5ten de bruker geometriske m\u00F8nstre fra tradisjonelle kurdiske tepper som strukturelle elementer er genial.",
    "No way! I'm so jealous. I've only seen photos. Did you take any pictures?": "Seri\u00F8st? Jeg er misunnelig. Jeg har bare sett bilder. Tok du noen bilder?",
    "That sounds amazing! When should we meet? Maybe we could visit the architecture exhibit at the gallery this weekend?": "Det h\u00F8res fantastisk ut. N\u00E5r skal vi m\u00F8tes? Kanskje vi kan bes\u00F8ke arkitekturutstillingen p\u00E5 galleriet denne helgen?",
    "Hey! How are you? \uD83D\uDE0A": "Hei. Hvordan har du det?",
    "What are your plans this weekend?": "Hva er planene dine denne helgen?",
    "Tell me about yourself!": "Fortell meg om deg selv.",
    "That's awesome! \uD83D\uDD25": "Det er kjempebra.",
    "Would love to chat more!": "Jeg vil gjerne chatte mer.",
  };

  return exactTranslations[text] ?? text;
}
function createLocalMessage(
  text: string,
  type: ChatMessage["type"] = "text",
  shared?: SharedChatContext,
  mediaUri?: string,
): ChatMessage {
  return {
    id: `local-${Date.now()}`,
    senderId: "me",
    text,
    timestamp: formatMessageTime(new Date().toISOString()),
    read: false,
    type,
    mediaUri,
    sharedServiceId: shared?.sharedServiceId,
    sharedServiceName: shared?.sharedServiceName,
    sharedServiceImage: shared?.sharedServiceImage,
    sharedEventId: shared?.sharedEventId,
    sharedEventName: shared?.sharedEventName,
    sharedEventImage: shared?.sharedEventImage,
    sharedProfileId: shared?.sharedProfileId,
    sharedProfileName: shared?.sharedProfileName,
    sharedProfileImage: shared?.sharedProfileImage,
    sharedPostId: shared?.sharedPostId,
    sharedPostName: shared?.sharedPostName,
    sharedPostImage: shared?.sharedPostImage,
  };
}

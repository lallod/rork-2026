import React, { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { View, StyleSheet, FlatList, Platform, Animated, ScrollView, useWindowDimensions, Linking, TouchableOpacity as NativeTouchableOpacity } from "react-native";
import KeyboardAvoidingFrame from "@/components/KeyboardAvoidingFrame";
import LocalEventFeedback from "@/components/LocalEventFeedback";
import LocalMessageRecovery from "@/components/LocalMessageRecovery";
import UncertainMessageReview from "@/components/UncertainMessageReview";
import ChatDraftRecovery from "@/components/ChatDraftRecovery";
import ChatDraftRepair from "@/components/ChatDraftRepair";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedTextInput as TextInput } from "@/components/LocalizedText";

import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useIsFocused, useLocalSearchParams } from "expo-router";
import LocalEventCoverPreview from "@/components/LocalEventCoverPreview";
import * as Crypto from "expo-crypto";
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import { X, Plus, CircleAlert, Send, Mic, ImagePlus, Smile, Phone, Video, MoreVertical, Shield, CheckCheck, Check, Sparkles, MapPin, PhoneOff, UserRound, Flag, Ban, HeartOff, ChevronRight, ArrowLeft, ArrowRight, Calendar, Star, BadgeCheck, RefreshCw } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import type { ChatMessage, Event, ServiceProvider } from "@/types/domain";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { MemberTranslationField } from "@/components/translation/MemberTranslationField";
import { ServiceDurationText } from "@/components/translation/ServiceDurationText";
import { SharedMemberTranslation } from "@/components/translation/SharedMemberTranslation";
import { attachmentSystemLabel } from "@/lib/messages/attachmentLabel";
import { withMessageAccount } from "@/lib/messages/messageAccount";
import { fetchChatMatch, fetchEndedChatMatch } from "@/lib/messages/chatMatch";
import { unmatchChat } from "@/lib/messages/unmatchChat";
import { confirmAppAction } from "@/lib/ui/alerts";
import { useMessageForeground } from "@/lib/messages/useMessageForeground";
import { createVoiceRecordingSession } from "@/lib/messages/voiceRecordingSession";
import { createLocalSendAttempts } from "@/lib/messages/localSendAttempts";
import { useChatDraft } from "@/lib/messages/useChatDraft";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { markLiveConversationMessagesRead, sendLiveMessage, type LiveMessage } from "@/lib/api/social";
import { cachePagedMessage, cachePagedReadReceipts, fetchMessageHistoryPage, flattenMessagePages, messageDayStarts, messagePagesKey, messageHeadKey, messageHistoryRefreshInterval, refreshMessageHistoryHead } from "@/lib/messages/messagePages";
import type { MessageHistoryCursor } from "@/lib/messages/messageHistory";
import { getApiBaseUrl } from "@/lib/api/client";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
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
import Avatar from "@/components/Avatar";
import { appendLocalChatMessage, fetchLocalChatMessages, markLocalChatMessagesRead } from "@/lib/messages/localThreads";
import { formatAppDate } from "@/lib/i18n";
import { formatStoredMessageTime, isSameMessageMinute } from "@/lib/messages/messageTime";
import { useMessageTimeZone } from "@/lib/messages/useMessageTimeZone";
import { clearPendingLiveMessage, confirmPendingLiveMessage, loadPendingLiveMessages, preparePendingLiveMessage } from "@/lib/messages/messageOutbox";
import { finalizeChatDraft, listOtherChatDrafts, validateChatDraftResume, validateChatDraftRecoveryTarget, type ChatDraftRecoveryTarget, type SavedChatDraft, type ChatDraftRepairChoice } from "@/lib/messages/chatDraft";
import { chatDraftRoute } from "@/lib/messages/chatDraftRoute";
import { chatDraftScope } from "@/lib/messages/chatDraftProject";
import { chatComposerContextKey } from "@/lib/messages/chatComposerContext";
import { fetchLocalUserPreferences, updateLocalUserPreferences } from "@/lib/settings/localPreferences";
import { fetchLocalServiceProviders } from "@/lib/services/localServices";
import { fetchLocalServiceReviews } from "@/lib/services/localServiceReviews";
import { filterPublicServiceProviders } from "@/lib/services/publicServiceVisibility";
import { fetchLocalServiceReviewState } from "@/lib/services/localServiceReviewState";
import { applyLocalServiceReviewStateToProviders } from "@/lib/services/publicServiceReviewState";
import { fetchLocalEvents } from "@/lib/events/localEvents";
import { fetchLocalEventVisibilityState } from "@/lib/events/localEventVisibilityState";
import { getPublicEvents } from "@/lib/events/publicEventVisibility";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { isProfileHiddenOrBlocked } from "@/lib/safety/profileVisibility";
import { uploadAudioReference, uploadImageReference } from "@/lib/media/uploadMedia";
import { pickImageUris } from "@/lib/media/imagePicker";
import { createPickedImageLease } from "@/lib/media/pickedImageLease";
import { createMediaActivity } from "@/lib/media/mediaActivity";
import { createPendingMessageAudio, createPendingMessageImage } from "@/lib/supabase/messageMedia";
import { fetchSyntheticProfileEngagement, setSyntheticProfileInteraction, type SyntheticProfileEngagement } from "@/lib/api/syntheticInteractions";

const QUICK_REPLIES = ["Hey! How are you? \u{1F60A}", "What are your plans this weekend?", "Tell me about yourself!", "That's awesome! \u{1F525}", "Would love to chat more!"];
const SERVICE_QUICK_REPLIES = ["Can you send more details?", "What times are available this week?", "Can you share price options?", "Where are you located?"];
const USE_NATIVE_DRIVER = Platform.OS !== "web";
type DraftAttachmentMetadata = {
  mediaAssetId?: string;
  mediaStoragePath?: string;
};
type SharedChatContext = Pick<ChatMessage, "sharedServiceId" | "sharedServiceName" | "sharedServiceImage" | "sharedEventId" | "sharedEventName" | "sharedEventImage" | "sharedProfileId" | "sharedProfileName" | "sharedProfileImage" | "sharedPostId" | "sharedPostName" | "sharedPostImage">;

function normalizeTestIdValue(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function localizeKnownSystemDraft(value: string, t: (source: string, params?: Record<string, string | number>) => string) {
  return value.split("\n").map((line) => {
    const direct = t(line);
    if (direct !== line) return direct;

    const localizedDetailsPrefix = t("Details:");
    for (const prefix of ["Details:", localizedDetailsPrefix]) {
      if (line.startsWith(prefix)) {
        const details = line.slice(prefix.length).trim();
        return `${localizedDetailsPrefix} ${t(details)}`.trimEnd();
      }
    }

    return line;
  }).join("\n");
}

function appendLiveMessageOnce(previous: LiveMessage[], message: LiveMessage) {
  return previous.some((entry) => entry.id === message.id) ? previous : [...previous, message];
}

function isLocalServiceProviderId(value?: string) {
  return Boolean(value?.startsWith("local-service-"));
}

function calculateDisplayedServiceRating(baseRating: number, baseReviewCount: number, feedback: { rating: number }[], usesLiveApi: boolean) {
  const totalReviewCount = usesLiveApi
    ? Math.max(baseReviewCount, feedback.length)
    : baseReviewCount + feedback.length;
  if (totalReviewCount === 0) {
    return { rating: 0, reviews: 0 };
  }

  const feedbackTotal = feedback.reduce((sum, review) => sum + review.rating, 0);
  return {
    rating: usesLiveApi
      ? (feedback.length > 0 ? feedbackTotal / feedback.length : baseRating)
      : ((baseRating * baseReviewCount) + feedbackTotal) / totalReviewCount,
    reviews: totalReviewCount,
  };
}

function formatServiceIntroRating(rating: number, reviews: number) {
  return reviews > 0 ? `${rating.toFixed(1).replace(/\.0$/, "")} (${reviews})` : "New";
}

function serviceConversationPrompt(provider: ServiceProvider, service: ServiceProvider["servicesOffered"][number] | undefined,
  t: (source: string, params?: Record<string, string | number>) => string) {
  return service
    ? t("Hi {{provider}}, I want to ask about {{service}}.", {
      provider: provider.businessName, service: `${service.name}${service.price ? ` (${service.price})` : ""}`,
    })
    : t("Hi {{provider}}, I want to ask about your services.", { provider: provider.businessName });
}

function sharedPostBannerLabel(name: string, t: (source: string, params?: Record<string, string | number>) => string) {
  // PostCard shares an attribution, not the post body. Keep its member name out of dictionary lookup.
  const attribution = /^(.+)'s post$/.exec(name);
  return attribution ? t("{{name}}'s post", { name: attribution[1] }) : name === "Shared post" ? t(name) : name;
}

function formatVoiceDuration(milliseconds?: number) {
  const totalSeconds = Math.max(1, Math.round((milliseconds ?? 0) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

type ChatTextAccess = { memberId: string; eligible: boolean; isAccessible: () => boolean };
type ChatSharePreview = {
  kind: string; id: string; label: string; name: string; nameIsOriginal: boolean;
  image?: string; icon: typeof ImagePlus; onPress: () => void;
};

function ChatSharedPreview({ itemId, conversationId, preview, isMe, translation, isOwnerAccessible }: {
  itemId: string; conversationId?: string; preview: ChatSharePreview; isMe: boolean;
  translation: ChatTextAccess; isOwnerAccessible: (id: string) => boolean;
}) {
  const { colors } = useTheme();
  return <SharedMemberTranslation {...translation} kind={preview.kind} id={preview.id}
    scopeId={JSON.stringify([conversationId, itemId])} original={preview.name} isOwnerAccessible={isOwnerAccessible}
    eligible={translation.eligible && preview.nameIsOriginal}
    actionColor={isMe ? colors.primaryButtonText : undefined}>
    {(text) => <TouchableOpacity testID={`chat-message-shared-${preview.kind}-${itemId}`} accessibilityRole="button"
      accessibilityLabel={`Open ${preview.label.toLowerCase()} ${text}`} activeOpacity={0.75} onPress={preview.onPress}
      style={[styles.messageSharedPreview, { backgroundColor: isMe ? "rgba(255,255,255,0.14)" : colors.secondary }]}>
      <View style={[styles.messageSharedThumb, { backgroundColor: isMe ? "rgba(255,255,255,0.16)" : colors.background }]}>
        {preview.image ? <LocalEventCoverPreview uri={preview.image} style={styles.messageSharedImage} />
          : <preview.icon size={15} color={isMe ? colors.primaryButtonText : colors.primary} />}
      </View>
      <View style={styles.messageSharedCopy}>
        <Text style={[styles.messageSharedLabel, { color: isMe ? "rgba(255,255,255,0.72)" : colors.accent }]}>{preview.label}</Text>
        <Text translate={!preview.nameIsOriginal} style={[styles.messageSharedName, { color: isMe ? colors.primaryButtonText : colors.foreground }]} numberOfLines={2}>{text}</Text>
      </View>
      <ChevronRight size={14} color={isMe ? "rgba(255,255,255,0.7)" : colors.mutedForeground} />
    </TouchableOpacity>}
  </SharedMemberTranslation>;
}

function ChatAttachment({ item, isMe, translation, onOpenVoice }: {
  item: ChatMessage; isMe: boolean; translation: ChatTextAccess; onOpenVoice: (uri: string) => void;
}) {
  const { colors } = useTheme(), { t } = useLanguage();
  const label = attachmentSystemLabel(item.type, item.text, t);
  const renderBody = (render: (text: string) => React.ReactNode) => label !== null ? render(label)
    : <MemberTranslationField {...translation} kind="message" id={item.id} parentId={item.conversationId}
      field="body" original={item.text} compact actionColor={isMe ? colors.primaryButtonText : undefined}>
      {render}
    </MemberTranslationField>;
  if (item.type === "image") return <View style={styles.attachmentBlock}>
    {item.mediaUri ? <LocalEventCoverPreview uri={item.mediaUri} style={styles.imageAttachment} />
      : <View style={[styles.imageAttachmentPlaceholder, { backgroundColor: isMe ? "rgba(255,255,255,0.14)" : colors.secondary }]}>
        <ImagePlus size={22} color={isMe ? colors.primaryButtonText : colors.primary} />
      </View>}
    {renderBody(text => <Text translate={false} style={[styles.attachmentCaption, { color: isMe ? colors.primaryButtonText : colors.foreground }]}>{text}</Text>)}
  </View>;
  return renderBody(text => <TouchableOpacity testID={`chat-voice-message-${item.id}`}
    accessibilityRole={item.mediaUri ? "button" : "text"} accessibilityLabel={item.mediaUri ? "Open voice message" : "Voice message unavailable"}
    accessibilityState={{ disabled: !item.mediaUri }} aria-disabled={!item.mediaUri} disabled={!item.mediaUri}
    activeOpacity={0.75} onPress={() => { if (item.mediaUri) onOpenVoice(item.mediaUri); }}
    style={[styles.voiceAttachment, { backgroundColor: isMe ? "rgba(255,255,255,0.14)" : colors.secondary }]}>
    <Mic size={16} color={isMe ? colors.primaryButtonText : colors.primary} />
    <View style={styles.voiceBars}>{[0, 1, 2, 3, 4].map(bar => <View key={bar} style={[styles.voiceBar,
      { height: 8 + (bar % 3) * 5, backgroundColor: isMe ? colors.primaryButtonText : colors.primary }]} />)}</View>
    <Text translate={false} style={[styles.voiceLabel, { color: isMe ? colors.primaryButtonText : colors.foreground }]}>{text}</Text>
  </TouchableOpacity>);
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
    <View testID="chat-quick-replies" style={[styles.quickReplySection, { borderTopColor: colors.border, backgroundColor: colors.secondary }]}>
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
  const reducedMotion = useReducedMotion();
  const { colors } = useTheme();
  const dot1 = useRef(new Animated.Value(0)).current;
  const dot2 = useRef(new Animated.Value(0)).current;
  const dot3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reducedMotion) { dot1.setValue(0); dot2.setValue(0); dot3.setValue(0); return; }
    const animate = (dot: Animated.Value, delay: number) => Animated.loop(Animated.sequence([Animated.delay(delay), Animated.timing(dot, { toValue: 1, duration: 300, useNativeDriver: USE_NATIVE_DRIVER }), Animated.timing(dot, { toValue: 0, duration: 300, useNativeDriver: USE_NATIVE_DRIVER }), Animated.delay(600 - delay)]));
    const a1 = animate(dot1, 0); const a2 = animate(dot2, 200); const a3 = animate(dot3, 400);
    a1.start(); a2.start(); a3.start();
    return () => { a1.stop(); a2.stop(); a3.stop(); };
  }, [dot1, dot2, dot3, reducedMotion]);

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
  const { isRTL } = useLanguage();
  return (
    <View testID="chat-match-introduction" style={styles.matchBanner}>
      <View style={[styles.matchBannerContent, { direction: isRTL ? "rtl" : "ltr" }]}>
        <Avatar uri={avatar} name={name} style={[styles.matchBannerAvatar, { backgroundColor: colors.secondary, borderColor: colors.accent }]} />
        <View style={styles.matchBannerText}>
          <Text style={[styles.matchBannerTitle, { color: colors.foreground }]}>You matched with <Text translate={false}>{name}</Text>!</Text>
          <Text style={[styles.matchBannerSub, { color: colors.mutedForeground }]}>Say hi and start the conversation</Text>
        </View>
      </View>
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
  translation,
}: {
  name: string;
  image?: string;
  label: string;
  meta: string;
  icon: typeof Sparkles;
  testID: string;
  onOpen?: () => void;
  translation?: ChatTextAccess & { kind: "event"; id: string; scopeId: string; isOwnerAccessible: (id: string) => boolean };
}) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  // The accessible name is already translated; do not translate the member title again.
  const Card = onOpen ? NativeTouchableOpacity : View;
  const renderCard = (displayName: string) => (
    <Card
      testID={testID}
      accessibilityRole={onOpen ? "button" : undefined}
      accessibilityLabel={onOpen ? t("{{name}}. Open {{label}}", { name: displayName, label: t(label) }) : `${t(label)} ${displayName}`}
      activeOpacity={onOpen ? 0.75 : undefined}
      onPress={onOpen}
      style={[styles.sharedServiceCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
    >
      {image ? <LocalEventCoverPreview uri={image} style={[styles.sharedServiceImage, { backgroundColor: colors.secondary }]} /> : null}
      <View style={styles.sharedServiceCopy}>
        <View style={styles.sharedServiceLabelRow}>
          <Icon size={12} color={colors.accent} />
          <Text style={[styles.sharedServiceLabel, { color: colors.accent }]}>{label}</Text>
        </View>
        <Text translate={false} style={[styles.sharedServiceName, { color: colors.foreground }]} numberOfLines={2}>{displayName}</Text>
        <View style={styles.sharedServiceMeta}>
          <MapPin size={11} color={colors.mutedForeground} />
          <Text style={[styles.sharedServiceMetaText, { color: colors.mutedForeground }]}>{meta}</Text>
        </View>
      </View>
      {onOpen ? <ChevronRight size={17} color={colors.mutedForeground} /> : null}
    </Card>
  );
  return <View style={styles.sharedServiceFrame}>
    {translation ? <SharedMemberTranslation {...translation} original={name} previewMode="exact">{renderCard}</SharedMemberTranslation>
      : renderCard(name)}
  </View>;
}

function ServiceConversationIntro({
  provider,
  displayRating,
  displayReviews,
  onViewProfile,
  onPrompt,
  promptsDisabled = false,
  translation,
}: {
  provider: ServiceProvider;
  displayRating: number;
  displayReviews: number;
  onViewProfile: () => void;
  onPrompt: (text: string) => void;
  promptsDisabled?: boolean;
  translation: ChatTextAccess;
}) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const ratingLabel = formatServiceIntroRating(displayRating, displayReviews);
  const firstService = provider.servicesOffered[0];
  const promptText = serviceConversationPrompt(provider, firstService, t);

  return (
    <View testID="chat-service-intro" style={[styles.serviceIntroCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
      <Avatar uri={provider.coverImage} name={provider.businessName} style={[styles.serviceIntroCover, { backgroundColor: colors.secondary }]} />
      <View style={styles.serviceIntroBody}>
        <View style={styles.serviceIntroHeader}>
          <Avatar uri={provider.profileImage} name={provider.businessName} style={[styles.serviceIntroLogo, { backgroundColor: colors.secondary, borderColor: colors.card }]} />
          <View style={styles.serviceIntroTitleWrap}>
            <View style={styles.serviceIntroNameRow}>
              <Text translate={false} style={[styles.serviceIntroName, { color: colors.foreground }]} numberOfLines={1}>{provider.businessName}</Text>
              {provider.verified ? <BadgeCheck size={15} color={colors.info} /> : null}
            </View>
            <Text style={[styles.serviceIntroSub, { color: colors.mutedForeground }]} numberOfLines={1}>{provider.subcategories.length > 0 ? provider.subcategories.slice(0, 2).map((value) => t(value)).join(" / ") : t("Service provider")}</Text>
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
            {provider.servicesOffered.slice(0, 2).map((service, index) => (
              <View key={JSON.stringify([translation.memberId, provider.id, provider.ownerId, service.translationSource?.id ?? index])}>
              <MemberTranslationField
                {...translation} kind={service.translationSource?.kind ?? "service-offering"} id={service.translationSource?.id ?? ""}
                parentId={provider.id} field={service.translationSource?.field ?? "name"} original={service.name}
                eligible={translation.eligible && service.translationSource?.providerId === provider.id} compact>
              {(text) => (
              <TouchableOpacity
                testID={`chat-service-intro-service-${normalizeTestIdValue(service.name)}`}
                accessibilityRole="button"
                accessibilityLabel={`Ask about ${text}`}
                accessibilityState={{ disabled: promptsDisabled }}
                aria-disabled={promptsDisabled}
                disabled={promptsDisabled}
                style={[styles.serviceIntroServiceRow, { backgroundColor: colors.secondary }, promptsDisabled && styles.disabledControl]}
                activeOpacity={0.75}
                onPress={() => onPrompt(serviceConversationPrompt(provider, service, t))}
              >
                <View style={styles.serviceIntroServiceText}>
                  <Text translate={false} style={[styles.serviceIntroServiceName, { color: colors.foreground }]} numberOfLines={2}>{text}</Text>
                  <Text translate={false} style={[styles.serviceIntroServicePrice, { color: colors.mutedForeground }]}>
                    {service.price}
                  </Text>
                </View>
                <ChevronRight size={16} color={colors.mutedForeground} />
              </TouchableOpacity>
              )}
              </MemberTranslationField>
              <ServiceDurationText service={service} providerId={provider.id} translation={translation}>
                {(text) => <Text translate={false} style={[styles.serviceIntroServicePrice, { color: colors.mutedForeground }]}>{text}</Text>}
              </ServiceDurationText>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

export default function ChatScreen() {
  const params = useLocalSearchParams<{ userId?: string | string[]; recipientId?: string | string[]; providerId?: string | string[]; shareIntentId?: string | string[]; draftMessage?: string | string[]; sharedServiceId?: string | string[]; sharedEventId?: string | string[]; sharedProfileId?: string | string[]; sharedPostId?: string | string[] }>();
  const { authUserId, dataSourceMode } = useAppAccess();
  const chatScreenKey = JSON.stringify([authUserId, dataSourceMode, firstParam(params.userId) ?? firstParam(params.recipientId), firstParam(params.providerId), firstParam(params.shareIntentId), firstParam(params.draftMessage), firstParam(params.sharedServiceId), firstParam(params.sharedEventId), firstParam(params.sharedProfileId), firstParam(params.sharedPostId)]);
  return <ChatContent key={chatScreenKey} />;
}

function ChatContent() {
  const reducedMotion = useReducedMotion();
  const params = useLocalSearchParams<{ userId?: string | string[]; recipientId?: string | string[]; userName?: string | string[]; name?: string | string[]; displayName?: string | string[]; recipientName?: string | string[]; providerId?: string | string[]; sharedServiceId?: string | string[]; sharedServiceName?: string | string[]; sharedServiceImage?: string | string[]; sharedEventId?: string | string[]; sharedEventName?: string | string[]; sharedEventImage?: string | string[]; sharedProfileId?: string | string[]; sharedProfileName?: string | string[]; sharedProfileImage?: string | string[]; sharedPostId?: string | string[]; sharedPostName?: string | string[]; sharedPostImage?: string | string[]; draftMessage?: string | string[]; shareIntentId?: string | string[] }>();
  const { height: windowHeight, width: windowWidth, fontScale } = useWindowDimensions();
  const { keyboardVisible } = useMobileLayout();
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
  const composerContextKey = chatComposerContextKey([initialDraft, rawUserId, providerContextId, sharedId, sharedEventId, sharedProfileId, sharedPostId], firstParam(params.shareIntentId));
  const composerSeedRef = useRef({ context: composerContextKey, text: initialDraft ?? "" });
  const localSendAttempts = useRef(createLocalSendAttempts());
  const [sessionContextConsumed, setHasConsumedComposerContext] = useState(false);
  const [dismissedEventContext, setDismissedEventContext] = useState<string>();
  const [chatNotice, setChatNotice] = useState<string | null>(null);
  const [chatNoticeTone, setChatNoticeTone] = useState<"error" | "success" | "info">("info");
  const [showComposerTools, setShowComposerTools] = useState(false);
  const [recoveringLocalMessage, setRecoveringLocalMessage] = useState(false);
  const [openingSavedDraft, setOpeningSavedDraft] = useState(false);
  const [activeCall, setActiveCall] = useState<"voice" | "video" | null>(null);
  const [showChatActions, setShowChatActions] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [isBlockActionPending, setIsBlockActionPending] = useState(false);
  const blockPending = useRef(false);
  const unmatchPending = useRef(false);
  const [isUnmatchPending, setIsUnmatchPending] = useState(false);
  const [isSendingMessage, setIsSendingMessage] = useState(false);
  const [isImageUploading, setIsImageUploading] = useState(false);
  const imagePending = useRef(false);
  const isFocused = useIsFocused();
  const messageForeground = useMessageForeground();
  const latestMessageForeground = useRef(messageForeground);
  latestMessageForeground.current = messageForeground;
  const [messageRecoveryRevision, setMessageRecoveryRevision] = useState(0);
  const [isPreparingVoice, setIsPreparingVoice] = useState(false);
  const voicePending = useRef(false);
  const sendPending = useRef(false);
  const [isVoiceUploading, setIsVoiceUploading] = useState(false);
  const flatListRef = useRef<FlatList>(null);
  const historyPagePending = useRef(false);
  const [dismissedHistoryError, setDismissedHistoryError] = useState(0);
  const sendScale = useRef(new Animated.Value(1)).current;
  const chatNoticeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryingOutboxRef = useRef(false);
  const voiceSessionRef = useRef<ReturnType<typeof createVoiceRecordingSession> | null>(null);
  const handleRecordingStatus = useCallback((status: Parameters<ReturnType<typeof createVoiceRecordingSession>["handleStatus"]>[0]) => {
    voiceSessionRef.current?.handleStatus(status);
  }, []);
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY, handleRecordingStatus);
  const audioRecorderState = useAudioRecorderState(audioRecorder);
  const scrollToLatestMessage = useCallback((animated = true) => {
    [50, 220, 520].forEach((delay) => {
      setTimeout(() => flatListRef.current?.scrollToOffset({ offset: 0, animated }), delay);
    });
  }, []);
  const { colors } = useTheme();
  const { t, isRTL, language } = useLanguage();
  const timeZone = useMessageTimeZone(isFocused);
  const { currentUser, getUserById, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const { dataSourceMode, authUserId } = useAppAccess();
  const isLiveMode = dataSourceMode === "live";
  const hasApiBaseUrl = Boolean(getApiBaseUrl());
  const hasLiveBackend = hasApiBaseUrl || isSupabaseAuthEnabled();
  const queryClient = useQueryClient();
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? ""
    : isLiveMode && isSupabaseAuthEnabled() ? authUserId ?? "" : toLiveUserId(currentUser.id);
  const safetyAccount = useSettingsAccount(isLiveMode ? authUserId ?? "" : liveCurrentUserId, dataSourceMode);
  const preferencesQueryKey = queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode);
  const preferencesQuery = useQuery({
    queryKey: preferencesQueryKey,
    queryFn: () => dataSourceMode === "live" ? fetchLiveUserPreferences(liveCurrentUserId) : fetchLocalUserPreferences(liveCurrentUserId),
    enabled: isLiveMode ? !isCurrentUserLoading && Boolean(liveCurrentUserId) : Boolean(liveCurrentUserId),
    staleTime: 10_000,
  });
  const hiddenProfileIds = useMemo(() => preferencesQuery.data?.hiddenProfileIds ?? [], [preferencesQuery.data?.hiddenProfileIds]);
  const blockedProfileIds = useMemo(() => preferencesQuery.data?.blockedProfileIds ?? [], [preferencesQuery.data?.blockedProfileIds]);
  const canShowProfileId = useCallback((userId?: string) => {
    if (!userId || isSameLiveUserId(userId, currentUser.id) || (liveCurrentUserId && isSameLiveUserId(userId, liveCurrentUserId))) {
      return true;
    }

    if (isProfileHiddenOrBlocked(userId, hiddenProfileIds, blockedProfileIds)) {
      return false;
    }

    if (isLiveMode) {
      return true;
    }

    const candidate = profiles.find((item) => isSameLiveUserId(item.id, userId));
    return Boolean(candidate && isPublicProfile(candidate));
  }, [blockedProfileIds, currentUser.id, hiddenProfileIds, isLiveMode, liveCurrentUserId, profiles]);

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
  const resolvedUserId = rawUserId || legacyNamedProfile?.id;
  const resolvedUserName = rawUserName ?? legacyNamedProfile?.name;
  const hasRecipient = Boolean(resolvedUserId);
  const rawProfile = resolvedUserId ? getUserById(resolvedUserId) : undefined;
  const liveProfileLookupQuery = useQuery({
    queryKey: queryKeys.profiles.detail(resolvedUserId ?? "unknown"),
    queryFn: () => fetchLiveProfile(resolvedUserId ?? ""),
    enabled: isLiveMode && hasLiveBackend && Boolean(resolvedUserId && !rawProfile),
    staleTime: 30_000,
    retry: 1,
  });
  const lookedUpProfile = liveProfileLookupQuery.data;
  const candidateProfile = rawProfile ?? lookedUpProfile;
  const profile = candidateProfile && canShowProfileId(candidateProfile.id) ? candidateProfile : undefined;
  const sharedInterests = useMemo(() => {
    if (!profile) return [];
    const ownInterests = new Map((currentUser.interests ?? []).map((interest) => [interest.trim().toLowerCase(), interest]));
    return (profile.interests ?? [])
      .map((interest) => ownInterests.get(interest.trim().toLowerCase()))
      .filter((interest): interest is string => Boolean(interest))
      .slice(0, 3);
  }, [currentUser.interests, profile]);
  const serviceProvidersQuery = useQuery<ServiceProvider[]>({
    queryKey: dataSourceMode === "live" ? queryKeys.services.providers : queryKeys.services.localDrafts,
    queryFn: () => dataSourceMode === "live" ? fetchLiveServiceProviders({ limit: 100 }) : fetchLocalServiceProviders(),
    enabled: Boolean(providerContextId || sharedId || (resolvedUserId && !profile)),
    staleTime: 30_000,
    refetchOnMount: "always",
  });
  const localServiceReviewStateQuery = useQuery({
    queryKey: queryKeys.services.localReviewState,
    queryFn: fetchLocalServiceReviewState,
    enabled: dataSourceMode !== "live" && Boolean(providerContextId || sharedId || (resolvedUserId && !profile)),
    refetchOnMount: "always",
    staleTime: 0,
  });
  const baseServiceProviderSource = useMemo(
    () => dataSourceMode === "live"
      ? (serviceProvidersQuery.data ?? [])
      : applyLocalServiceReviewStateToProviders(
        serviceProvidersQuery.data ?? [],
        localServiceReviewStateQuery.data,
      ),
    [dataSourceMode, localServiceReviewStateQuery.data, serviceProvidersQuery.data],
  );
  const missingServiceContextId = useMemo(() => {
    const candidates = [providerContextId, sharedId].filter((value): value is string => Boolean(value));
    return candidates.find((candidate) => !isLocalServiceProviderId(candidate) && !baseServiceProviderSource.some((provider) => provider.id === candidate));
  }, [baseServiceProviderSource, providerContextId, sharedId]);
  const liveServiceProviderQuery = useQuery({
    queryKey: queryKeys.services.provider(missingServiceContextId ?? "unknown"),
    queryFn: () => fetchLiveServiceProvider(missingServiceContextId ?? ""),
    enabled: Boolean(missingServiceContextId && hasLiveBackend),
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

    return filterPublicServiceProviders(mergedProviders, profiles, [currentUser.id, liveCurrentUserId]);
  }, [baseServiceProviderSource, currentUser.id, liveCurrentUserId, liveServiceProviderQuery.data, profiles]);

  const serviceRecipient = useMemo(() => {
    if (!resolvedUserId) return undefined;
    const matchesRecipient = (provider: ServiceProvider) => provider.id === resolvedUserId
      || Boolean(provider.ownerId && isSameLiveUserId(provider.ownerId, resolvedUserId));

    // An explicit service must not fall back to another listing or owner.
    if (providerContextId) {
      return serviceProviderSource.find((provider) => provider.id === providerContextId && matchesRecipient(provider));
    }
    if (profile) return undefined;
    const sharedProvider = sharedId
      ? serviceProviderSource.find((provider) => provider.id === sharedId && matchesRecipient(provider))
      : undefined;
    if (sharedProvider) return sharedProvider;
    const directProvider = serviceProviderSource.find((provider) => provider.id === resolvedUserId);
    if (directProvider) return directProvider;
    const ownedProviders = serviceProviderSource.filter(matchesRecipient);
    return ownedProviders.length === 1 ? ownedProviders[0] : undefined;
  }, [profile, providerContextId, resolvedUserId, serviceProviderSource, sharedId]);
  const sharedServiceProvider = useMemo(() => {
    if (!sharedId) return undefined;
    return serviceProviderSource.find((provider) => provider.id === sharedId);
  }, [serviceProviderSource, sharedId]);
  const sharedEventsQuery = useQuery<Event[]>({
    queryKey: dataSourceMode === "live" ? queryKeys.events.liveFiltered("shared-events", liveCurrentUserId) : queryKeys.events.localDrafts,
    queryFn: () => dataSourceMode === "live" ? fetchLiveEvents({ limit: 100 }, liveCurrentUserId) : fetchLocalEvents(),
    retry: dataSourceMode === "live" ? undefined : false,
    enabled: dataSourceMode !== "live" || Boolean(!isCurrentUserLoading && liveCurrentUserId && sharedEventId && !sharedEventName),
    staleTime: 30_000,
    refetchOnMount: "always",
  });
  const localEventVisibilityStateQuery = useQuery({
    queryKey: queryKeys.events.localVisibilityState,
    queryFn: fetchLocalEventVisibilityState,
    enabled: dataSourceMode !== "live",
    refetchOnMount: "always",
    staleTime: 0,
  });
  const localEventReadBlocked = dataSourceMode !== "live" && (!sharedEventsQuery.isSuccess || !localEventVisibilityStateQuery.isSuccess);
  const localEventReadError = dataSourceMode !== "live" && (sharedEventsQuery.isError || localEventVisibilityStateQuery.isError);
  const sharedEventSource = useMemo(
    () => dataSourceMode === "live"
      ? (sharedEventsQuery.data ?? [])
      : localEventReadBlocked
        ? []
      : getPublicEvents(sharedEventsQuery.data ?? [], localEventVisibilityStateQuery.data),
    [dataSourceMode, localEventVisibilityStateQuery.data, localEventReadBlocked, sharedEventsQuery.data]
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
    enabled: dataSourceMode === "live" && hasLiveBackend && Boolean(serviceRecipient?.id),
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
    return calculateDisplayedServiceRating(serviceRecipient.rating, serviceRecipient.reviews, reviewFeedback, dataSourceMode === "live");
  }, [dataSourceMode, liveServiceReviewsQuery.data, localServiceReviewsQuery.data, serviceRecipient]);
  const resolvedSharedServiceName = sharedName ?? sharedServiceProvider?.businessName;
  const resolvedSharedServiceImage = sharedImage ?? sharedServiceProvider?.coverImage ?? sharedServiceProvider?.profileImage;
  const serviceContextLookupPending = Boolean((providerContextId || sharedId) && !serviceRecipient && (serviceProvidersQuery.isLoading || liveServiceProviderQuery.isLoading));
  const recipientLookupPending = serviceContextLookupPending || Boolean(hasRecipient && !profile && !serviceRecipient && (serviceProvidersQuery.isLoading || liveProfileLookupQuery.isLoading));
  const hasResolvedRecipient = Boolean(hasRecipient && (providerContextId ? serviceRecipient : profile || serviceRecipient));
  const isServiceConversation = hasResolvedRecipient && (Boolean(providerContextId && serviceRecipient) || Boolean(serviceRecipient && !profile));
  const isSyntheticConversation = Boolean(profile?.isSynthetic || serviceRecipient?.isSynthetic);
  const syntheticProfileId = profile?.isSynthetic
    ? profile.id
    : serviceRecipient?.isSynthetic ? serviceRecipient.ownerId : undefined;
  const rawLiveRecipientId = profile?.id ? toLiveUserId(profile.id) : resolvedUserId ? toLiveUserId(resolvedUserId) : "";
  const liveRecipientId = isServiceConversation && serviceRecipient?.ownerId ? toLiveUserId(serviceRecipient.ownerId) : rawLiveRecipientId;
  const isKnownBlockedRecipient = Boolean(liveRecipientId && blockedProfileIds.some((id) => isSameLiveUserId(id, liveRecipientId)));
  const localThreadRecipientId = isServiceConversation && serviceRecipient?.id ? `service:${serviceRecipient.id}:${liveRecipientId}` : liveRecipientId;
  const draftScope = liveCurrentUserId && hasResolvedRecipient
    ? chatDraftScope(dataSourceMode, liveCurrentUserId, localThreadRecipientId, composerContextKey) : null;
  const composerDraft = useChatDraft(draftScope, initialDraft ?? "");
  const { text: inputText, setText: setInputText, syncSeed: syncDraftSeed, ready: isComposerReady, captureSend: captureDraftSend, captureContextSend, canResetContext: canResetDraftContext } = composerDraft;
  const hasConsumedComposerContext = sessionContextConsumed || composerDraft.contextConsumed;
  const otherDraftsQuery = useQuery({
    queryKey: ["chat-other-drafts", draftScope],
    queryFn: () => listOtherChatDrafts(draftScope!),
    enabled: Boolean(draftScope) && isFocused,
    retry: false,
    refetchOnMount: "always",
    gcTime: 0,
  });
  const resumableDrafts = (otherDraftsQuery.isError ? [] : otherDraftsQuery.data?.drafts ?? [])
    .filter(draft => chatDraftRoute(draft.scope, Platform.OS) !== null);
  const recoveryTargets = (otherDraftsQuery.isError ? [] : otherDraftsQuery.data?.targets ?? [])
    .filter(target => chatDraftRoute(target.scope, Platform.OS) !== null);
  const unreadableOtherDrafts = otherDraftsQuery.isError || Boolean(otherDraftsQuery.data?.unreadable)
    || resumableDrafts.length !== (otherDraftsQuery.data?.drafts.length ?? 0)
    || recoveryTargets.length !== (otherDraftsQuery.data?.targets.length ?? 0);
  const eventContextKey = JSON.stringify([sharedEventId, sharedEventName, sharedEventImage]);
  const eventContextDismissed = dismissedEventContext === eventContextKey;
  const canShowSharedEvent = !eventContextDismissed && (dataSourceMode === "live" || Boolean(sharedEvent));
  const resolvedSharedEventName = canShowSharedEvent ? dataSourceMode === "live" ? sharedEventName ?? sharedEvent?.title : sharedEvent?.title : undefined;
  const resolvedSharedEventImage = canShowSharedEvent ? dataSourceMode === "live" ? sharedEventImage ?? sharedEvent?.cover : sharedEvent?.cover : undefined;
  const localEventShareBlocked = dataSourceMode !== "live" && !hasConsumedComposerContext && !eventContextDismissed
    && Boolean(sharedEventId || sharedEventName || sharedEventImage) && (localEventReadBlocked || !sharedEvent);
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
  const shouldShowOneTimeSharedContext = isComposerReady && !hasConsumedComposerContext;
  // Pickers can finish after the shared event or its visibility has changed.
  const eventSendScopeRef = useRef({ blocked: localEventShareBlocked, context: outboundSharedContext });
  eventSendScopeRef.current = { blocked: localEventShareBlocked, context: outboundSharedContext };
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
  const clearSentComposerContext = useCallback((_preserveDraft = false) => {
    if (!hasOneTimeComposerContext) {
      return;
    }

    setHasConsumedComposerContext(true);
    // Keep the draft address stable. Rewriting it here orphaned later typing on reload.
    // Persisted contextConsumed suppresses the old attachment without moving the draft.
  }, [hasOneTimeComposerContext]);
  // A -> B -> A creates a new lifetime; an earlier picker must never revive.
  const attachmentScope = useSettingsAccount(JSON.stringify([
    liveCurrentUserId, liveRecipientId, localThreadRecipientId, hasResolvedRecipient,
    isSyntheticConversation, isBlocked, isKnownBlockedRecipient, isFocused,
  ]), dataSourceMode);
  const needsEndedMatchCheck = isLiveMode && isSupabaseAuthEnabled() && Boolean(liveCurrentUserId && liveRecipientId)
    && hasResolvedRecipient && !isSyntheticConversation && !isBlocked && !isKnownBlockedRecipient;
  const endedChatMatchQuery = useQuery({
    // A previous foreground check cannot authorize a resumed conversation.
    queryKey: [...queryKeys.messages.chatMatch(liveCurrentUserId, liveRecipientId), "ended", messageForeground.revision],
    queryFn: ({ signal }) => fetchEndedChatMatch(liveCurrentUserId, liveRecipientId,
      () => !signal.aborted && safetyAccount.isCurrent() && attachmentScope.isCurrent() && messageForeground.isCurrent()),
    enabled: needsEndedMatchCheck && !isCurrentUserLoading && isFocused && messageForeground.active,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
    refetchInterval: query => isFocused && messageForeground.active && query.state.status !== "error" ? 5_000 : false,
  });
  const endedChatBlocked = needsEndedMatchCheck && (!messageForeground.active || !endedChatMatchQuery.isSuccess || endedChatMatchQuery.data === true);
  const endedChatBlockedRef = useRef(endedChatBlocked);
  endedChatBlockedRef.current = endedChatBlocked;
  const isAttachmentCurrent = useCallback(() => safetyAccount.isCurrent() && attachmentScope.isCurrent()
    && isFocused && hasResolvedRecipient && Boolean(liveCurrentUserId)
    && !isBlocked && !isKnownBlockedRecipient && !blockPending.current && !unmatchPending.current && !endedChatBlockedRef.current,
  [attachmentScope, hasResolvedRecipient, isBlocked, isFocused, isKnownBlockedRecipient, liveCurrentUserId, safetyAccount]);
  const isMessageCurrent = useCallback(() => isAttachmentCurrent() && messageForeground.isCurrent(), [isAttachmentCurrent, messageForeground]);
  const chatContextTranslation = {
    memberId: liveCurrentUserId,
    eligible: isLiveMode && !isSyntheticConversation && isSameLiveUserId(authUserId, liveCurrentUserId),
    isAccessible: () => isMessageCurrent() && !isCurrentUserLoading && !isCurrentUserError
      && preferencesQuery.isSuccess && !preferencesQuery.isFetching,
  };
  const serviceIntroTranslation = {
    ...chatContextTranslation,
    eligible: Boolean(chatContextTranslation.eligible && isServiceConversation && serviceRecipient && !serviceRecipient.isSynthetic
      && serviceRecipient.verified && serviceRecipient.listingStatus === "active"
      && serviceRecipient.translationSource?.id === serviceRecipient.id
      && serviceRecipient.translationSource.ownerId === serviceRecipient.ownerId
      && isSameLiveUserId(serviceRecipient.ownerId, liveRecipientId)),
    isAccessible: () => chatContextTranslation.isAccessible() && Boolean(serviceRecipient)
      && (serviceRecipient === liveServiceProviderQuery.data
        ? liveServiceProviderQuery.isSuccess && !liveServiceProviderQuery.isFetching
        : serviceProvidersQuery.isSuccess && !serviceProvidersQuery.isFetching && Boolean(serviceProvidersQuery.data?.includes(serviceRecipient!)))
      && !isProfileHiddenOrBlocked(serviceRecipient?.ownerId, hiddenProfileIds, blockedProfileIds),
  };
  const resumeInterruptedMessages = useCallback(() => {
    // Return can happen while an old request still holds the send/retry lock.
    if (isAttachmentCurrent() && !messageForeground.isCurrent() && latestMessageForeground.current.isCurrent()) {
      setMessageRecoveryRevision(value => value + 1);
    }
  }, [isAttachmentCurrent, messageForeground]);
  const showChatNotice = useCallback((message: string, tone: "error" | "success" | "info" = "error") => {
    if (chatNoticeTimeoutRef.current) {
      clearTimeout(chatNoticeTimeoutRef.current);
    }
    const isTransportError = /network(?: request)? (?:failed|error)|networkerror|fetch failed|failed to fetch|java\.net\.|statement timeout|request timed out/i.test(message);
    setChatNotice(tone === "error" && isTransportError ? "Please check your connection and try again." : message);
    setChatNoticeTone(tone);
    chatNoticeTimeoutRef.current = tone === "error" ? null : setTimeout(() => {
      setChatNotice(null);
      chatNoticeTimeoutRef.current = null;
    }, 1800);
  }, []);
  const openSavedDraft = useCallback(async (candidate: SavedChatDraft | ChatDraftRecoveryTarget) => {
    if (!draftScope || !isAttachmentCurrent() || sendPending.current || imagePending.current
      || isVoiceUploading || isPreparingVoice || audioRecorderState.isRecording || recoveringLocalMessage || openingSavedDraft) return;
    const route = chatDraftRoute(candidate.scope, Platform.OS);
    if (!route) return;
    sendPending.current = true;
    setOpeningSavedDraft(true);
    try {
      if (!await composerDraft.beforeLeave() || !isAttachmentCurrent()) return;
      if ("kind" in candidate) await validateChatDraftRecoveryTarget(draftScope, candidate);
      else await validateChatDraftResume(draftScope, candidate);
      if (!isAttachmentCurrent() || !await composerDraft.beforeLeave() || !isAttachmentCurrent()) return;
      // Preserve the original intent. openChat creates a new share and is not a resume operation.
      router.replace(route as never);
    } catch {
      if (isAttachmentCurrent()) {
        showChatNotice("Could not open this draft. Your drafts have been kept. Reload and try again.");
        void otherDraftsQuery.refetch();
      }
    } finally {
      sendPending.current = false;
      if (safetyAccount.isCurrent()) setOpeningSavedDraft(false);
    }
  }, [audioRecorderState.isRecording, composerDraft, draftScope, isAttachmentCurrent, isPreparingVoice, isVoiceUploading, openingSavedDraft, otherDraftsQuery, recoveringLocalMessage, safetyAccount, showChatNotice]);
  const repairChatDraft = useCallback(async (id: string, choice: ChatDraftRepairChoice) => {
    if (!isAttachmentCurrent() || sendPending.current || retryingOutboxRef.current || imagePending.current || voicePending.current
      || isVoiceUploading || isPreparingVoice || audioRecorderState.isRecording || openingSavedDraft || recoveringLocalMessage) return false;
    sendPending.current = true;
    try {
      return await composerDraft.applyRepair(id, choice, () => isAttachmentCurrent() && !imagePending.current && !voicePending.current);
    } finally { sendPending.current = false; }
  }, [audioRecorderState.isRecording, composerDraft, isAttachmentCurrent, isPreparingVoice, isVoiceUploading, openingSavedDraft, recoveringLocalMessage]);
  const voiceSession = useMemo(() => createVoiceRecordingSession(audioRecorder, {
    requestPermission: () => AudioModule.requestRecordingPermissionsAsync(), setMode: setAudioModeAsync,
  }, attachmentScope.isCurrent), [audioRecorder, attachmentScope]);
  useEffect(() => {
    voiceSessionRef.current = voiceSession;
    return () => {
      if (voiceSessionRef.current === voiceSession) voiceSessionRef.current = null;
      void voiceSession.cancel().catch(() => undefined);
    };
  }, [voiceSession]);
  const displayName = (isServiceConversation ? serviceRecipient?.businessName : profile?.name) ?? resolvedUserName ?? serviceRecipient?.businessName ?? t("Chat");
  const avatarUri = (isServiceConversation ? serviceRecipient?.profileImage : profile?.avatar) ?? serviceRecipient?.profileImage ?? "";
  const isOnline = isServiceConversation ? false : profile?.online ?? false;
  const headerStatusText = isSyntheticConversation ? "One-way AI test chat" : isOnline ? "Online now" : null;
  const localFallbackMessages = useMemo((): ChatMessage[] => [], []);
  const fullHistoryRefreshStartedAt = useRef(0);
  const liveMessagePagesQuery = useInfiniteQuery({
    queryKey: messagePagesKey(liveCurrentUserId, liveRecipientId, isSyntheticConversation),
    queryFn: async ({ pageParam, signal }) => {
      const page = await fetchMessageHistoryPage(liveCurrentUserId, liveRecipientId, isSyntheticConversation,
        isSupabaseAuthEnabled(), pageParam, () => !signal.aborted && isMessageCurrent());
      if (!pageParam && !signal.aborted && isMessageCurrent()) fullHistoryRefreshStartedAt.current = page.fetchedAt ?? 0;
      return page;
    },
    initialPageParam: undefined as MessageHistoryCursor | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId) && hasResolvedRecipient && isFocused && messageForeground.active && !endedChatBlocked,
    retry: false,
    refetchInterval: (query) => isFocused && messageForeground.active && query.state.status !== "error"
      && queryClient.getQueryState(messageHeadKey(liveCurrentUserId, liveRecipientId, isSyntheticConversation))?.status !== "error"
      ? messageHistoryRefreshInterval(query.state.data?.pages.length ?? 0, fullHistoryRefreshStartedAt.current) : false,
  });
  const liveMessageHeadQuery = useQuery({
    queryKey: messageHeadKey(liveCurrentUserId, liveRecipientId, isSyntheticConversation),
    queryFn: ({ signal }) => refreshMessageHistoryHead(queryClient, liveCurrentUserId, liveRecipientId,
      () => !signal.aborted && isMessageCurrent(), isSyntheticConversation, isSupabaseAuthEnabled()),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId) && hasResolvedRecipient
      && isFocused && messageForeground.active && !endedChatBlocked
      && liveMessagePagesQuery.isSuccess && !liveMessagePagesQuery.isFetching
      && (liveMessagePagesQuery.data?.pages.length ?? 0) > 1,
    retry: false,
    refetchInterval: (query) => isFocused && messageForeground.active && query.state.status !== "error" ? 5_000 : false,
  });
  const liveHistoryMessages = useMemo(() => flattenMessagePages(liveMessagePagesQuery.data), [liveMessagePagesQuery.data]);
  const liveMessagesQuery = { ...liveMessagePagesQuery, data: liveHistoryMessages,
    error: liveMessagePagesQuery.error ?? liveMessageHeadQuery.error,
    isError: (liveMessagePagesQuery.isError && !liveMessagePagesQuery.isFetchNextPageError) || liveMessageHeadQuery.isError,
    isFetching: liveMessagePagesQuery.isFetching || liveMessageHeadQuery.isFetching,
    refetch: async () => {
      const result = await liveMessagePagesQuery.refetch();
      if (!result.isError && isMessageCurrent()) void queryClient.resetQueries({ queryKey: messageHeadKey(liveCurrentUserId, liveRecipientId, isSyntheticConversation), exact: true });
      return result;
    } };
  const canCheckChatMatch = isLiveMode && isSupabaseAuthEnabled() && Boolean(liveCurrentUserId && profile)
    && hasResolvedRecipient && !isServiceConversation && !isSyntheticConversation && !isBlocked && !isKnownBlockedRecipient
    && isFocused && messageForeground.active && liveMessagePagesQuery.isSuccess
    && !liveMessagesQuery.isError && liveMessagePagesQuery.hasNextPage === false;
  const canManageChatMatch = isLiveMode && isSupabaseAuthEnabled() && Boolean(liveCurrentUserId && profile)
    && hasResolvedRecipient && !isServiceConversation && !isSyntheticConversation && !isBlocked && !isKnownBlockedRecipient
    && isFocused && messageForeground.active;
  const chatMatchQuery = useQuery({
    queryKey: queryKeys.messages.chatMatch(liveCurrentUserId, liveRecipientId),
    queryFn: ({ signal }) => fetchChatMatch(liveCurrentUserId, liveRecipientId, () => !signal.aborted && isMessageCurrent()),
    enabled: canCheckChatMatch || (canManageChatMatch && showChatActions),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
    refetchInterval: canCheckChatMatch ? 30_000 : false,
  });
  const showMatchIntroduction = canCheckChatMatch && chatMatchQuery.isSuccess && chatMatchQuery.data === true;
  const showUnmatchAction = canManageChatMatch && chatMatchQuery.isSuccess && chatMatchQuery.data === true;
  const unmatchBusy = isUnmatchPending || isBlockActionPending || isSendingMessage || isImageUploading
    || isVoiceUploading || isPreparingVoice || audioRecorderState.isRecording || recoveringLocalMessage || openingSavedDraft;
  const unmatchReady = useRef(false);
  unmatchReady.current = showUnmatchAction && !unmatchBusy;
  const handleUnmatch = useCallback(() => {
    const canStart = () => unmatchReady.current && isMessageCurrent() && !unmatchPending.current
      && !sendPending.current && !retryingOutboxRef.current && !imagePending.current && !voicePending.current;
    if (!canStart()) return;
    confirmAppAction(t("Unmatch with {{name}}?", { name: displayName }),
      t("This ends your dating match. It does not block this person or delete your account."), t("Unmatch"), () => {
        if (!canStart()) return;
        unmatchPending.current = true;
        setIsUnmatchPending(true);
        const isCurrent = () => safetyAccount.isCurrent() && attachmentScope.isCurrent() && messageForeground.isCurrent();
        void (async () => {
          let confirmed = false;
          try {
            await unmatchChat(liveCurrentUserId, liveRecipientId, isCurrent);
            if (!isCurrent()) return;
            confirmed = true;
            const keys = [messagePagesKey(liveCurrentUserId, liveRecipientId, false),
              messageHeadKey(liveCurrentUserId, liveRecipientId, false), queryKeys.messages.thread(liveCurrentUserId, liveRecipientId),
              queryKeys.messages.matches(liveCurrentUserId), queryKeys.messages.conversations(liveCurrentUserId),
              queryKeys.profiles.detail(liveRecipientId)];
            for (const queryKey of keys) {
              await queryClient.cancelQueries({ queryKey, exact: true }).catch(() => undefined);
              if (!isCurrent()) return;
              queryClient.removeQueries({ queryKey, exact: true });
            }
            queryClient.setQueryData(queryKeys.messages.chatMatch(liveCurrentUserId, liveRecipientId), false);
            setActiveCall(null);
            setShowChatActions(false);
            router.replace("/messages");
          } catch {
            if (isCurrent()) {
              showChatNotice("Could not confirm unmatch. Refresh the conversation before trying again.");
              void queryClient.invalidateQueries({ queryKey: queryKeys.messages.chatMatch(liveCurrentUserId, liveRecipientId), exact: true });
            }
          } finally {
            if (!confirmed) {
              unmatchPending.current = false;
              if (safetyAccount.isCurrent()) setIsUnmatchPending(false);
            }
          }
        })();
      }, t("Cancel"));
  }, [attachmentScope, displayName, isMessageCurrent, liveCurrentUserId, liveRecipientId, messageForeground, queryClient, safetyAccount, showChatNotice, t]);
  const showOlderHistoryError = isLiveMode && !liveMessagesQuery.isError && liveMessagePagesQuery.isFetchNextPageError
    && dismissedHistoryError !== liveMessagePagesQuery.errorUpdatedAt;
  const loadOlderMessages = useCallback(async () => {
    if (!isMessageCurrent() || historyPagePending.current || liveMessagePagesQuery.isFetching || !liveMessagePagesQuery.hasNextPage) return;
    historyPagePending.current = true;
    try {
      await liveMessagePagesQuery.fetchNextPage({ cancelRefetch: false });
    } catch { /* The query keeps loaded pages and exposes an explicit retry. */ }
    finally { historyPagePending.current = false; }
  }, [isMessageCurrent, liveMessagePagesQuery]);
  const syntheticProfileEngagementQueryKey = useMemo(
    () => ["beta-synthetic-profile-engagement", syntheticProfileId ?? "unknown", liveCurrentUserId] as const,
    [syntheticProfileId, liveCurrentUserId],
  );
  const syntheticProfileEngagementQuery = useQuery({
    queryKey: syntheticProfileEngagementQueryKey,
    queryFn: async () => {
      if (!syntheticProfileId) return null;
      return (await fetchSyntheticProfileEngagement([syntheticProfileId], liveCurrentUserId)).get(syntheticProfileId) ?? null;
    },
    enabled: isLiveMode && Boolean(isSyntheticConversation && syntheticProfileId && liveCurrentUserId),
    staleTime: 10_000,
  });
  const retryPendingLiveMessage = useCallback(async () => {
    if (!isMessageCurrent() || !isLiveMode || !liveCurrentUserId || !liveRecipientId || !hasResolvedRecipient || retryingOutboxRef.current || sendPending.current || imagePending.current || voicePending.current) {
      return;
    }

    retryingOutboxRef.current = true;
    try {
      const pendingMessages = await loadPendingLiveMessages(liveCurrentUserId, liveRecipientId);
      if (!isMessageCurrent() || pendingMessages.length === 0) return;
      let sentCount = 0;
      for (const pending of pendingMessages) {
        if (!isMessageCurrent()) return;
        const sentMessage = pending.confirmed ? null : await sendLiveMessage({
          ...pending.payload,
          clientMessageId: pending.clientMessageId,
        }, liveCurrentUserId, isAttachmentCurrent, isMessageCurrent);
        if (!isAttachmentCurrent()) return;
        await confirmPendingLiveMessage(liveCurrentUserId, liveRecipientId, pending.clientMessageId);
        if (!isMessageCurrent()) return;
        if (pending.draft) await finalizeChatDraft(pending.draft);
        if (!isMessageCurrent()) return;
        await clearPendingLiveMessage(liveCurrentUserId, liveRecipientId, pending.clientMessageId);
        if (!isMessageCurrent()) return;
        if (sentMessage) queryClient.setQueryData<LiveMessage[]>(
          queryKeys.messages.thread(liveCurrentUserId, liveRecipientId),
          (previous = []) => appendLiveMessageOnce(previous, sentMessage),
        );
        if (sentMessage) sentCount += 1;
        if (sentMessage) cachePagedMessage(queryClient, liveCurrentUserId, liveRecipientId, sentMessage);
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages.thread(liveCurrentUserId, liveRecipientId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations(liveCurrentUserId) });
      if (sentCount) showChatNotice(sentCount === 1 ? "Pending message sent" : `${sentCount} pending messages sent`, "success");
    } catch (error) {
      if (isMessageCurrent() && error && typeof error === "object" && "message" in error
        && (error.message === "Saved messages could not be read. Nothing was deleted."
          || error.message === "Saved draft could not be read. Nothing was deleted."
          || error.message === "Some older messages need review before retrying. Your saved messages were kept."
          || error.message === "This saved attempt was stopped. Delivery is unknown. Write a different message to avoid sending it twice."
          || error.message === "AI test chat needs a server update before sending. Your draft was kept."
          || error.message === "This message attempt already belongs to different content"
          || error.message === "This message is no longer available. Your draft was kept."
          || error.message === "Older saved messages could not be linked to this server. They were kept and will not be sent automatically.")) {
        showChatNotice(error.message);
      }
      // Keep pending data on both transport failures and unreadable local state.
    } finally {
      retryingOutboxRef.current = false;
      resumeInterruptedMessages();
    }
  }, [hasResolvedRecipient, isAttachmentCurrent, isMessageCurrent, isLiveMode, liveCurrentUserId, liveRecipientId, queryClient, resumeInterruptedMessages, showChatNotice]);
  useEffect(() => {
    if (endedChatBlocked) return;
    void retryPendingLiveMessage();

    if (Platform.OS === "web" && typeof window !== "undefined") {
      const handleOnline = () => void retryPendingLiveMessage();
      window.addEventListener("online", handleOnline);
      return () => window.removeEventListener("online", handleOnline);
    }
  }, [endedChatBlocked, messageRecoveryRevision, retryPendingLiveMessage]);
  const localRecoveryQueryKey = useMemo(() => ["local-send-recovery", liveCurrentUserId, localThreadRecipientId] as const, [liveCurrentUserId, localThreadRecipientId]);
  const localRecoveryQuery = useQuery({
    queryKey: localRecoveryQueryKey,
    queryFn: () => localSendAttempts.current.loadUnbound(liveCurrentUserId, localThreadRecipientId),
    enabled: !isLiveMode && hasResolvedRecipient && Boolean(liveCurrentUserId),
    retry: false,
    refetchOnMount: "always",
  });
  const recoverConfirmedLocalMessages = useCallback(async () => {
    if (isLiveMode || !isComposerReady || !isMessageCurrent() || retryingOutboxRef.current || sendPending.current) return;
    retryingOutboxRef.current = true;
    try {
      await localSendAttempts.current.recoverConfirmed(liveCurrentUserId, localThreadRecipientId, finalizeChatDraft, isMessageCurrent);
      if (isMessageCurrent()) void queryClient.invalidateQueries({ queryKey: localRecoveryQueryKey });
    } catch (error) {
      if (isMessageCurrent()) showChatNotice(error instanceof Error ? error.message : "Could not save message. Draft is still here.");
    } finally { retryingOutboxRef.current = false; resumeInterruptedMessages(); }
  }, [isMessageCurrent, isComposerReady, isLiveMode, liveCurrentUserId, localThreadRecipientId, localRecoveryQueryKey, queryClient, resumeInterruptedMessages, showChatNotice]);
  useEffect(() => {
    void recoverConfirmedLocalMessages();
  }, [messageRecoveryRevision, recoverConfirmedLocalMessages]);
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
    retry: false,
    refetchOnMount: "always",
  });
  const historyQuery = isLiveMode ? liveMessagesQuery : localMessagesQuery;
  const mergeLocalReadErrors = !isLiveMode && historyQuery.isError && localRecoveryQuery.isError;
  const historyReadErrorText = isLiveMode ? liveMessagesQuery.error?.message === "This chat needs a server update to load its full history."
    ? "This chat needs a server update to load its full history."
    : "Could not load messages. Try again." : "Saved messages could not be read. Nothing was deleted.";
  const repeatedChatNotice = chatNoticeTone === "error" && Boolean(chatNotice) && (
    (historyQuery.isError && chatNotice === historyReadErrorText)
    || (!isLiveMode && localRecoveryQuery.isError && chatNotice === "Saved messages could not be read. Nothing was deleted.")
    || chatNotice === composerDraft.error
  );
  useEffect(() => {
    // A persistent retry surface owns this error; do not replay a stale toast after recovery.
    if (repeatedChatNotice) setChatNotice(null);
  }, [repeatedChatNotice]);
  const retryHistoryRead = useCallback(() => {
    void historyQuery.refetch();
    if (mergeLocalReadErrors) void localRecoveryQuery.refetch();
  }, [historyQuery, localRecoveryQuery, mergeLocalReadErrors]);
  const retrySavedLocalMessage = useCallback(async () => {
    const message = localRecoveryQuery.data?.[0];
    if (isLiveMode || !message || localRecoveryQuery.isError || !isMessageCurrent() || sendPending.current || retryingOutboxRef.current) return;
    sendPending.current = true;
    setRecoveringLocalMessage(true);
    try {
      const recovered = await localSendAttempts.current.retryUnbound(liveCurrentUserId, localThreadRecipientId, message, async saved => {
        if (!isMessageCurrent()) throw new Error("This account is unavailable.");
        // Check the saved event, not the unrelated event currently in the composer.
        if (saved.sharedEventId) {
          const events = await fetchLocalEvents();
          const visibility = await fetchLocalEventVisibilityState();
          if (!isMessageCurrent()) throw new Error("This account is unavailable.");
          if (!getPublicEvents(events, visibility).some(event => event.id === saved.sharedEventId)) {
            throw new Error("This saved event is unavailable. Your saved message has been kept.");
          }
        }
        await appendLocalChatMessage(liveCurrentUserId, localThreadRecipientId, saved, localFallbackMessages);
      }, isMessageCurrent);
      if (!isMessageCurrent()) return;
      if (recovered) showChatNotice("Saved message recovered. Your current draft is unchanged.", "success");
    } catch (error) {
      if (isMessageCurrent()) showChatNotice(error instanceof Error ? error.message : "Could not save message. Draft is still here.");
    } finally {
      sendPending.current = false;
      if (safetyAccount.isCurrent()) setRecoveringLocalMessage(false);
      resumeInterruptedMessages();
      if (isMessageCurrent()) {
        void queryClient.invalidateQueries({ queryKey: localRecoveryQueryKey });
        void queryClient.invalidateQueries({ queryKey: queryKeys.messages.localThread(liveCurrentUserId, localThreadRecipientId) });
        try {
          void queryClient.invalidateQueries({ queryKey: ["message-conversations", "local", liveCurrentUserId] }).catch(() => undefined);
        } catch { /* The stored thread remains authoritative. */ }
      }
    }
  }, [isMessageCurrent, isLiveMode, liveCurrentUserId, localFallbackMessages, localRecoveryQuery.data, localRecoveryQuery.isError, localRecoveryQueryKey, localThreadRecipientId, queryClient, resumeInterruptedMessages, safetyAccount, showChatNotice]);
  const messages = useMemo(() => {
    if (!hasResolvedRecipient || historyQuery.isError) {
      return [];
    }

    if (dataSourceMode === "live") {
      return (liveMessagesQuery.data ?? []).map((message) => mapLiveMessageToChat(message, liveCurrentUserId));
    }

    return localMessagesQuery.data ?? localFallbackMessages;
  }, [dataSourceMode, hasResolvedRecipient, historyQuery.isError, liveCurrentUserId, liveMessagesQuery.data, localFallbackMessages, localMessagesQuery.data]);
  const newestFirstMessages = useMemo(() => messages.slice().reverse(), [messages]);
  const liveDayStarts = useMemo(() => messageDayStarts(liveHistoryMessages, Boolean(liveMessagePagesQuery.hasNextPage), timeZone),
    [liveHistoryMessages, liveMessagePagesQuery.hasNextPage, timeZone]);
  const activeConversationId = useMemo(
    () => isSupabaseAuthEnabled() ? messages.find((message) => message.conversationId)?.conversationId : liveRecipientId,
    [liveRecipientId, messages],
  );
  const unreadLocalMessageIdsKey = useMemo(() => {
    if (isLiveMode || !localMessagesQuery.isSuccess || localMessagesQuery.isError) return "";
    const ids = messages.filter(message => !message.read && message.senderId !== "me" && !isSameLiveUserId(message.senderId, liveCurrentUserId)).map(message => message.id).sort();
    return ids.length ? JSON.stringify(ids) : "";
  }, [isLiveMode, liveCurrentUserId, localMessagesQuery.isError, localMessagesQuery.isSuccess, messages]);
  useEffect(() => {
    if (isLiveMode || !isFocused || !messageForeground.isCurrent() || !liveCurrentUserId || !unreadLocalMessageIdsKey) return;
    let current = true;
    const isCurrent = () => current && safetyAccount.isCurrent() && messageForeground.isCurrent();
    const unreadIds: string[] = JSON.parse(unreadLocalMessageIdsKey);
    void markLocalChatMessagesRead(liveCurrentUserId, localThreadRecipientId, unreadIds, isCurrent).then(confirmedIds => {
      if (!isCurrent()) return;
      const confirmed = new Set(confirmedIds.filter(id => unreadIds.includes(id)));
      if (!confirmed.size) return;
      queryClient.setQueryData<ChatMessage[]>(queryKeys.messages.localThread(liveCurrentUserId, localThreadRecipientId), previous => previous?.map(message => confirmed.has(message.id) ? { ...message, read: true } : message));
      if (!isCurrent()) return;
      void queryClient.invalidateQueries({ queryKey: ["message-conversations", "local", liveCurrentUserId] });
    }).catch(() => undefined);
    return () => { current = false; };
  }, [isFocused, isLiveMode, liveCurrentUserId, localThreadRecipientId, messageForeground, queryClient, safetyAccount, unreadLocalMessageIdsKey]);
  const unreadLiveMessageIdsKey = useMemo(() => {
    if (!isLiveMode || !activeConversationId) {
      return "";
    }

    const ids = messages
      .filter((message) => (!isSupabaseAuthEnabled() || message.conversationId === activeConversationId) && message.senderId !== "me" && !isSameLiveUserId(message.senderId, liveCurrentUserId) && !message.read)
      .map((message) => message.id)
      .sort().slice(0, 200);
    return ids.length ? JSON.stringify(ids) : "";
  }, [activeConversationId, isLiveMode, liveCurrentUserId, messages]);
  useEffect(() => {
    if (!isLiveMode || !isFocused || !messageForeground.isCurrent() || !liveCurrentUserId || !activeConversationId || !unreadLiveMessageIdsKey) {
      return;
    }

    let current = true;
    const isCurrent = () => current && safetyAccount.isCurrent() && messageForeground.isCurrent();
    const unreadMessageIds: string[] = JSON.parse(unreadLiveMessageIdsKey);
    void markLiveConversationMessagesRead(activeConversationId, liveCurrentUserId, unreadMessageIds, isCurrent)
      .then((confirmedIds) => {
        if (!isCurrent() || !confirmedIds.length) return;
        const unreadMessageIdSet = new Set(confirmedIds.filter(id => unreadMessageIds.includes(id)));
        if (!unreadMessageIdSet.size) return;
        queryClient.setQueryData<LiveMessage[]>(queryKeys.messages.thread(liveCurrentUserId, liveRecipientId), (previous = []) => previous.map((message) => (
          (!isSupabaseAuthEnabled() || message.conversationId === activeConversationId) && unreadMessageIdSet.has(message.id) ? { ...message, read: true } : message
        )));
        cachePagedReadReceipts(queryClient, liveCurrentUserId, liveRecipientId, unreadMessageIdSet, isSupabaseAuthEnabled() ? activeConversationId : undefined);
        if (!isCurrent()) return;
        void queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations(liveCurrentUserId) });
      })
      .catch(() => null);
    return () => { current = false; };
  }, [activeConversationId, isFocused, isLiveMode, liveCurrentUserId, liveRecipientId, messageForeground, queryClient, safetyAccount, unreadLiveMessageIdsKey]);
  const showFullServiceIntro = Boolean(isServiceConversation && serviceRecipient && messages.length === 0);
  const showCompactServiceContext = Boolean(isServiceConversation && serviceRecipient && messages.length > 0 && !resolvedSharedServiceName);
  const canUseQuickReplySuggestions = !isLiveMode || isServiceConversation;
  const showQuickReplySuggestions = windowHeight >= 500 && !inputText.trim() && messages.length > 0 && !isBlocked && canUseQuickReplySuggestions;
  const showTypingIndicator = false;
  const useCompactCallLayout = windowHeight < 380;
  const useCompactComposerLayout = Platform.OS === "web" && windowHeight < 700;
  const useNarrowComposer = windowWidth < 480 || windowHeight < 500 || fontScale > 1.2;
  useEffect(() => {
    if (!isFocused || !messageForeground.active || isBlocked || !useNarrowComposer) setShowComposerTools(false);
  }, [isBlocked, isFocused, messageForeground.active, useNarrowComposer]);
  const canStartChatCall = hasResolvedRecipient && !isBlocked && !isSyntheticConversation && !isUnmatchPending;
  const canAddCallRequest = Boolean(activeCall) && hasResolvedRecipient && !isBlocked && !isSyntheticConversation && !isSendingMessage;

  const startCall = useCallback((type: "voice" | "video") => {
    if (!hasResolvedRecipient) {
      showChatNotice("Choose a valid conversation before starting a call");
      return;
    }
    if (isBlocked) {
      showChatNotice("Unblock this user before starting a call");
      return;
    }
    if (isSyntheticConversation) {
      showChatNotice("Calls are unavailable in a one-way AI test chat");
      return;
    }

    setActiveCall(type);
  }, [hasResolvedRecipient, isBlocked, isSyntheticConversation, showChatNotice]);

  const endCall = useCallback(() => {
    setActiveCall(null);
  }, []);

  const handleBlockAction = useCallback(async () => {
    if (!safetyAccount.isCurrent() || blockPending.current || unmatchPending.current || (!hasResolvedRecipient && !isKnownBlockedRecipient) || !liveRecipientId || !liveCurrentUserId) return;
    blockPending.current = true;
    const nextBlocked = !(isBlocked || isKnownBlockedRecipient);
    setIsBlockActionPending(true);
    setShowChatActions(false);
    showChatNotice("Saving...", "info");
    try {
      if (isLiveMode && isSyntheticConversation && syntheticProfileId) {
        await setSyntheticProfileInteraction(syntheticProfileId, "block", nextBlocked, liveCurrentUserId);
        if (!safetyAccount.isCurrent()) return;
        queryClient.setQueryData<LiveUserPreference>(preferencesQueryKey, (previous) => previous ? {
          ...previous, blockedProfileIds: nextBlocked
            ? [...new Set([...(previous.blockedProfileIds ?? []), syntheticProfileId])]
            : (previous.blockedProfileIds ?? []).filter((id) => !isSameLiveUserId(id, syntheticProfileId)),
        } : previous);
        void queryClient.invalidateQueries({ queryKey: preferencesQueryKey }).catch(() => {});
        queryClient.setQueryData<SyntheticProfileEngagement | null>(syntheticProfileEngagementQueryKey, (previous) => previous ? { ...previous, blocked: nextBlocked } : previous);
        void queryClient.invalidateQueries({ queryKey: syntheticProfileEngagementQueryKey }).catch(() => {});
        void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live }).catch(() => {});
      } else {
        const preferences = queryClient.getQueryData<LiveUserPreference>(preferencesQueryKey)
          ?? await (isLiveMode ? fetchLiveUserPreferences(liveCurrentUserId) : fetchLocalUserPreferences(liveCurrentUserId));
        if (!safetyAccount.isCurrent()) return;
        const remaining = (preferences.blockedProfileIds ?? []).filter((id) => !isSameLiveUserId(id, liveRecipientId));
        const blockedProfileIds = nextBlocked ? [...remaining, liveRecipientId] : remaining;
        const saved = await (isLiveMode
          ? updateLiveUserPreferences({ blockedProfileIds }, liveCurrentUserId)
          : updateLocalUserPreferences({ blockedProfileIds }, liveCurrentUserId));
        if (!safetyAccount.isCurrent()) return;
        queryClient.setQueryData(preferencesQueryKey, saved);
      }
      setIsBlocked(nextBlocked);
      if (nextBlocked) endCall();
      showChatNotice(nextBlocked ? "User blocked" : "User unblocked", "success");
    } catch {
      if (safetyAccount.isCurrent()) showChatNotice("Could not save block setting");
    } finally {
      blockPending.current = false;
      if (safetyAccount.isCurrent()) setIsBlockActionPending(false);
    }
  }, [endCall, hasResolvedRecipient, isBlocked, isKnownBlockedRecipient, isLiveMode, isSyntheticConversation, liveCurrentUserId, liveRecipientId, preferencesQueryKey, queryClient, safetyAccount, showChatNotice, syntheticProfileEngagementQueryKey, syntheticProfileId]);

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
    showChatNotice(`${activeCall === "video" ? "Video" : "Voice"} call request added to composer`, "info");
  }, [activeCall, hasResolvedRecipient, isBlocked, isSendingMessage, setInputText, showChatNotice]);

  useEffect(() => {
    if (!liveRecipientId || isSyntheticConversation || !preferencesQuery.data) {
      return;
    }

    setIsBlocked((preferencesQuery.data.blockedProfileIds ?? []).some((id) => isSameLiveUserId(id, liveRecipientId)));
  }, [isSyntheticConversation, preferencesQuery.data, liveRecipientId]);

  useEffect(() => {
    if (!isSyntheticConversation || !syntheticProfileEngagementQuery.data) return;
    setIsBlocked(syntheticProfileEngagementQuery.data.blocked);
  }, [isSyntheticConversation, syntheticProfileEngagementQuery.data]);

  const syncComposerSeed = useCallback(() => {
    const previous = composerSeedRef.current;
    const contextChanged = previous.context !== composerContextKey;
    const nextText = localizeKnownSystemDraft(initialDraft ?? "", t);
    composerSeedRef.current = { context: composerContextKey, text: nextText };
    // Locale/profile refreshes may update untouched prompts, never user-written text.
    if (!hasConsumedComposerContext || contextChanged) syncDraftSeed(nextText);
    if (contextChanged) {
      setHasConsumedComposerContext(false);
      setChatNotice(null);
      setActiveCall(null);
      setShowChatActions(false);
    }
  }, [composerContextKey, hasConsumedComposerContext, initialDraft, syncDraftSeed, t]);
  useEffect(syncComposerSeed, [syncComposerSeed]);

  useEffect(() => () => {
    if (chatNoticeTimeoutRef.current) {
      clearTimeout(chatNoticeTimeoutRef.current);
    }
  }, []);

  const handleSend = useCallback(async () => {
    if (sendPending.current || retryingOutboxRef.current || isSendingMessage || !isComposerReady || !isMessageCurrent()) return;
    if (!inputText.trim()) return;
    if (!isLiveMode && (eventSendScopeRef.current.blocked || eventSendScopeRef.current.context !== outboundSharedContext)) {
      showChatNotice("Shared event unavailable. Retry or remove it before sending.");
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
    if (isLiveMode && !liveCurrentUserId) {
      showChatNotice("Wait for your profile to finish loading before sending.");
      return;
    }

    const draftText = inputText.trim();
    const finishDraft = captureDraftSend(draftText);
    if (!finishDraft) return;
    let canResetContext = false;
    sendPending.current = true;
    setIsSendingMessage(true);
    try {
      if (!reducedMotion) Animated.sequence([
        Animated.timing(sendScale, { toValue: 0.8, duration: 60, useNativeDriver: USE_NATIVE_DRIVER }),
        Animated.timing(sendScale, { toValue: 1, duration: 60, useNativeDriver: USE_NATIVE_DRIVER }),
      ]).start();
      if (isLiveMode) {
        try {
          const draftBinding = await finishDraft.persist();
          if (!isMessageCurrent()) return;
          const pending = await preparePendingLiveMessage(liveCurrentUserId, {
            recipientId: liveRecipientId,
            recipientIsSynthetic: isSyntheticConversation,
            text: draftText,
            ...outboundSharedContext,
          }, draftBinding);
          if (!isMessageCurrent()) return;
          const sentMessage = pending.confirmed ? null : await sendLiveMessage({
            ...pending.payload,
            clientMessageId: pending.clientMessageId,
          }, liveCurrentUserId, isAttachmentCurrent, isMessageCurrent);
          if (!isAttachmentCurrent()) return;
          await confirmPendingLiveMessage(liveCurrentUserId, liveRecipientId, pending.clientMessageId);
          if (!isMessageCurrent()) return;
          canResetContext = await finishDraft();
          if (!isMessageCurrent()) return;
          await clearPendingLiveMessage(liveCurrentUserId, liveRecipientId, pending.clientMessageId);
          if (!isMessageCurrent()) return;
          if (sentMessage) queryClient.setQueryData<LiveMessage[]>(
            queryKeys.messages.thread(liveCurrentUserId, liveRecipientId),
            (previous = []) => appendLiveMessageOnce(previous, sentMessage),
          );
          else void queryClient.invalidateQueries({ queryKey: queryKeys.messages.thread(liveCurrentUserId, liveRecipientId) });
          if (sentMessage) cachePagedMessage(queryClient, liveCurrentUserId, liveRecipientId, sentMessage);
        } catch (error) {
          if (isMessageCurrent()) showChatNotice(error instanceof Error ? error.message : "Message failed. Draft is still here.");
          return;
        }
      } else {
        let localMessage: ChatMessage;
        try {
          const draftBinding = await finishDraft.persist();
          if (!isMessageCurrent()) return;
          localMessage = await localSendAttempts.current.prepare(liveCurrentUserId, localThreadRecipientId, createLocalMessage(draftText, "text", outboundSharedContext), draftBinding);
        } catch (error) {
          if (isMessageCurrent()) showChatNotice(error instanceof Error ? error.message : "Could not save message. Draft is still here.");
          return;
        }
        if (!isMessageCurrent()) return;
        const localThreadKey = queryKeys.messages.localThread(liveCurrentUserId, localThreadRecipientId);
        queryClient.setQueryData<ChatMessage[]>(localThreadKey, (previous = localFallbackMessages) => previous.some(item => item.id === localMessage.id) ? previous : [...previous, localMessage]);
        let messageStored = false;
        try {
          await appendLocalChatMessage(liveCurrentUserId, localThreadRecipientId, localMessage, localFallbackMessages);
          messageStored = true;
          if (!isAttachmentCurrent()) return;
          try {
            void queryClient.invalidateQueries({ queryKey: ["message-conversations", "local", liveCurrentUserId] }).catch(() => undefined);
          } catch { /* A cache failure cannot undo a stored message. */ }
          await localSendAttempts.current.confirm(liveCurrentUserId, localThreadRecipientId, localMessage.id);
          if (!isMessageCurrent()) return;
          canResetContext = await finishDraft();
          if (!isMessageCurrent()) return;
          await localSendAttempts.current.complete(liveCurrentUserId, localThreadRecipientId, localMessage.id);
        } catch (error) {
          if (!isAttachmentCurrent()) return;
          if (!messageStored) queryClient.setQueryData<ChatMessage[]>(localThreadKey, (current = []) => current.filter((item) => item !== localMessage));
          if (!isMessageCurrent()) return;
          showChatNotice(messageStored && error instanceof Error ? error.message : "Could not save message. Draft is still here.");
          return;
        }
      }

      if (!isMessageCurrent()) return;
      clearSentComposerContext(!canResetContext || !canResetDraftContext());
      scrollToLatestMessage();
    } finally {
      sendPending.current = false;
      if (safetyAccount.isCurrent()) setIsSendingMessage(false);
      resumeInterruptedMessages();
    }
  }, [canResetDraftContext, captureDraftSend, clearSentComposerContext, hasResolvedRecipient, inputText, isAttachmentCurrent, isMessageCurrent, isBlocked, isComposerReady, isLiveMode, isSendingMessage, isSyntheticConversation, liveCurrentUserId, liveRecipientId, localFallbackMessages, localThreadRecipientId, outboundSharedContext, queryClient, resumeInterruptedMessages, safetyAccount, scrollToLatestMessage, sendScale, showChatNotice, reducedMotion]);

  const appendDraftAttachment = useCallback(async (type: "image" | "voice", text: string, mediaUri?: string, mediaMetadata: DraftAttachmentMetadata = {}, isOperationCurrent: () => boolean = isMessageCurrent) => {
    const isCurrent = () => isAttachmentCurrent() && isOperationCurrent();
    if (!isCurrent() || sendPending.current || retryingOutboxRef.current || !isComposerReady) return false;
    if (!isLiveMode && (eventSendScopeRef.current.blocked || eventSendScopeRef.current.context !== outboundSharedContext)) {
      showChatNotice("Shared event unavailable. Retry or remove it before sending.");
      return false;
    }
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

    const needsContextReceipt = hasOneTimeComposerContext && !hasConsumedComposerContext;
    const finishContext = needsContextReceipt ? captureContextSend() : null;
    if (needsContextReceipt && !finishContext) return false;
    sendPending.current = true;
    try {
      const contextBinding = finishContext ? await finishContext.persist() : undefined;
      if (!isCurrent() || eventSendScopeRef.current.context !== outboundSharedContext) return false;
      if (isLiveMode) {
        try {
          const pending = await preparePendingLiveMessage(liveCurrentUserId, {
            recipientId: liveRecipientId,
            recipientIsSynthetic: isSyntheticConversation,
            text,
            ...outboundSharedContext,
            type,
            mediaUri,
            mediaAssetId: mediaMetadata.mediaAssetId,
            mediaStoragePath: mediaMetadata.mediaStoragePath,
          }, contextBinding);
          if (!isCurrent()) return false;
          const sentMessage = pending.confirmed ? null : await sendLiveMessage({
            ...pending.payload,
            clientMessageId: pending.clientMessageId,
          }, liveCurrentUserId, isAttachmentCurrent, isCurrent);
          if (!isAttachmentCurrent()) return false;
          await confirmPendingLiveMessage(liveCurrentUserId, liveRecipientId, pending.clientMessageId);
          if (!isCurrent()) return false;
          if (finishContext) await finishContext();
          if (!isCurrent()) return false;
          await clearPendingLiveMessage(liveCurrentUserId, liveRecipientId, pending.clientMessageId);
          if (!isCurrent()) return false;
          try {
            if (sentMessage) queryClient.setQueryData<LiveMessage[]>(
              queryKeys.messages.thread(liveCurrentUserId, liveRecipientId),
              (previous = []) => appendLiveMessageOnce(previous, sentMessage),
            );
            else void queryClient.invalidateQueries({ queryKey: queryKeys.messages.thread(liveCurrentUserId, liveRecipientId) }).catch(() => undefined);
            if (sentMessage) cachePagedMessage(queryClient, liveCurrentUserId, liveRecipientId, sentMessage);
          } catch { /* Delivery is already durable; a cache failure cannot undo it. */ }
        } catch (error) {
          if (isCurrent()) showChatNotice(error instanceof Error ? error.message : type === "image" ? "Image attachment failed" : "Voice message failed");
          return false;
        }
      } else {
        let localMessage: ChatMessage;
        try {
          localMessage = await localSendAttempts.current.prepare(liveCurrentUserId, localThreadRecipientId, createLocalMessage(text, type, outboundSharedContext, mediaUri), contextBinding);
        } catch (error) {
          if (isCurrent()) showChatNotice(error instanceof Error ? error.message : type === "image" ? "Could not save image" : "Could not save voice message");
          return false;
        }
        if (!isCurrent()) return false;
        const localThreadKey = queryKeys.messages.localThread(liveCurrentUserId, localThreadRecipientId);
        try {
          queryClient.setQueryData<ChatMessage[]>(localThreadKey, (previous = localFallbackMessages) => previous.some(item => item.id === localMessage.id) ? previous : [...previous, localMessage]);
        } catch { /* Local history remains the authoritative result. */ }
        let messageStored = false;
        try {
          await appendLocalChatMessage(liveCurrentUserId, localThreadRecipientId, localMessage, localFallbackMessages);
          messageStored = true;
          if (!isAttachmentCurrent()) return false;
          try {
            void queryClient.invalidateQueries({ queryKey: ["message-conversations", "local", liveCurrentUserId] }).catch(() => undefined);
          } catch { /* A cache failure cannot undo a stored attachment. */ }
          await localSendAttempts.current.confirm(liveCurrentUserId, localThreadRecipientId, localMessage.id);
          if (!isCurrent()) return false;
          if (finishContext) await finishContext();
          if (!isCurrent()) return false;
          await localSendAttempts.current.complete(liveCurrentUserId, localThreadRecipientId, localMessage.id);
        } catch {
          if (!messageStored && isAttachmentCurrent()) {
            try { queryClient.setQueryData<ChatMessage[]>(localThreadKey, (current = []) => current.filter((item) => item !== localMessage)); }
            catch { /* The persisted attempt remains available for recovery. */ }
          }
          if (!isCurrent()) return false;
          showChatNotice(type === "image" ? "Could not save image" : "Could not save voice message");
          return false;
        }
      }
      if (!isCurrent()) return false;
      if (finishContext) clearSentComposerContext(true);
      scrollToLatestMessage();
      return true;
    } catch (error) {
      if (isCurrent()) showChatNotice(error instanceof Error ? error.message : "Message failed. Draft is still here.");
      return false;
    } finally {
      sendPending.current = false;
      if (isAttachmentCurrent() && latestMessageForeground.current.isCurrent() && !isOperationCurrent()) {
        setMessageRecoveryRevision(value => value + 1);
      }
    }
  }, [captureContextSend, clearSentComposerContext, hasConsumedComposerContext, hasOneTimeComposerContext, hasResolvedRecipient, isAttachmentCurrent, isMessageCurrent, isBlocked, isComposerReady, isLiveMode, isSyntheticConversation, liveCurrentUserId, liveRecipientId, localFallbackMessages, localThreadRecipientId, outboundSharedContext, queryClient, scrollToLatestMessage, showChatNotice]);

  const handleImageAttachment = useCallback(async () => {
    if (imagePending.current || isImageUploading || sendPending.current || retryingOutboxRef.current || !isAttachmentCurrent() || !latestMessageForeground.current.isCurrent()) {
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

    imagePending.current = true;
    setIsImageUploading(true);
    const activity = createMediaActivity(isAttachmentCurrent);
    const isImageCurrent = () => isAttachmentCurrent() && activity.isCurrent();
    const imageLease = createPickedImageLease();
    try {
      const pickedUris = await pickImageUris({
        isCurrent: isAttachmentCurrent,
        activity,
        lease: imageLease,
        quality: 0.82,
        errorMessage: "Could not open your photo library. Try again or paste an image URL where available.",
        errorTitle: "Could not attach image",
        permissionMessage: "Allow photo access to attach an image to this conversation.",
        selectionLimit: 1,
      });
      if (!isImageCurrent()) return;
      if (!pickedUris[0]) {
        showChatNotice("No image selected", "info");
        return;
      }
      const selectedUri = pickedUris[0];
      let messageMediaUri = selectedUri;
      let messageMediaMetadata: DraftAttachmentMetadata = {};
      if (isLiveMode) {
        if (isSupabaseAuthEnabled()) {
          const pendingImage = createPendingMessageImage(liveCurrentUserId);
          messageMediaMetadata = {
            mediaAssetId: pendingImage.id,
            mediaStoragePath: pendingImage.path,
          };
        } else {
          messageMediaUri = await withMessageAccount(liveCurrentUserId, isImageCurrent,
            account => uploadImageReference(selectedUri, account));
        }
      }
      if (!isImageCurrent()) return;
      // Local history/outbox may commit even when its write response is lost.
      if (messageMediaUri === selectedUri) imageLease.preserve(selectedUri);
      const didAttach = await appendDraftAttachment("image", "Shared an image", messageMediaUri, messageMediaMetadata, isImageCurrent);
      if (isImageCurrent() && didAttach) {
        showChatNotice("Image attached to conversation", "success");
      }
    } catch (error) {
      if (isImageCurrent()) showChatNotice(error instanceof Error ? error.message : "Image attachment failed");
    } finally {
      imageLease.release();
      activity.dispose();
      imagePending.current = false;
      if (safetyAccount.isCurrent()) setIsImageUploading(false);
      resumeInterruptedMessages();
    }
  }, [appendDraftAttachment, hasResolvedRecipient, isAttachmentCurrent, isBlocked, isImageUploading, isLiveMode, liveCurrentUserId, resumeInterruptedMessages, safetyAccount, showChatNotice]);

  const handleVoiceAttachment = useCallback(async () => {
    const foreground = latestMessageForeground.current;
    if (voicePending.current || sendPending.current || retryingOutboxRef.current || imagePending.current || !isAttachmentCurrent() || !foreground.isCurrent()) return;
    const isVoiceCurrent = () => isAttachmentCurrent() && foreground.isCurrent();
    voicePending.current = true;
    const finishing = voiceSession.isRecording;
    if (finishing) setIsVoiceUploading(true);
    else setIsPreparingVoice(true);
    try {
      if (!finishing) {
        const result = await voiceSession.start(isAttachmentCurrent);
        if (!isAttachmentCurrent() || !latestMessageForeground.current.isCurrent()) return;
        if (result === "denied") showChatNotice("Microphone permission is required for voice messages");
        if (result === "recording") showChatNotice("Recording voice note. Tap again to send.", "info");
        return;
      }
      const durationLabel = formatVoiceDuration(audioRecorderState.durationMillis);
      const recordedUri = await voiceSession.finish(isVoiceCurrent);
      if (!isVoiceCurrent()) return;
      if (!recordedUri) {
        showChatNotice("Voice recording could not be saved");
        return;
      }
      let mediaUri = recordedUri;
      let mediaMetadata: DraftAttachmentMetadata = {};
      if (isLiveMode) {
        if (isSupabaseAuthEnabled()) {
          const pendingAudio = createPendingMessageAudio(liveCurrentUserId, recordedUri);
          mediaMetadata = { mediaAssetId: pendingAudio.id, mediaStoragePath: pendingAudio.path };
        } else {
          mediaUri = await withMessageAccount(liveCurrentUserId, isVoiceCurrent,
            account => uploadAudioReference(recordedUri, account));
        }
      }
      if (!isVoiceCurrent()) return;
      const didAttach = await appendDraftAttachment("voice", `Voice message - ${durationLabel}`, mediaUri, mediaMetadata, isVoiceCurrent);
      if (isVoiceCurrent() && didAttach) showChatNotice("Voice message sent", "success");
    } catch (error) {
      if ((finishing ? isVoiceCurrent() : isAttachmentCurrent() && latestMessageForeground.current.isCurrent())) showChatNotice(error instanceof Error ? error.message
        : finishing ? "Voice recording failed" : "Could not start voice recording");
    } finally {
      voicePending.current = false;
      if (safetyAccount.isCurrent()) {
        setIsVoiceUploading(false);
        setIsPreparingVoice(false);
      }
      resumeInterruptedMessages();
    }
  }, [appendDraftAttachment, audioRecorderState.durationMillis, isAttachmentCurrent, isLiveMode, liveCurrentUserId, resumeInterruptedMessages, safetyAccount, showChatNotice, voiceSession]);

  const renderMessage = useCallback(({ item, index }: { item: ChatMessage; index: number }) => {
    const isMe = item.senderId === "me";
    const prevMsg = index > 0 ? messages[index - 1] : null;
    const dayStart = liveDayStarts.get(item.id);
    const showDate = !prevMsg || !isSameMessageMinute(prevMsg.timestamp, item.timestamp);
    const isConsecutive = prevMsg && prevMsg.senderId === item.senderId && !showDate && !dayStart;
    const messageSharedService = item.sharedServiceId ? serviceProviderSource.find((provider) => provider.id === item.sharedServiceId) : undefined;
    const messageSharedEvent = item.sharedEventId ? sharedEventSource.find((event) => event.id === item.sharedEventId) : undefined;
    const canShowMessageSharedEvent = !item.sharedEventId || dataSourceMode === "live" || Boolean(messageSharedEvent);
    const canShowMessageSharedProfile = item.sharedProfileId ? canShowProfileId(item.sharedProfileId) : false;
    const messageSharedProfile = canShowMessageSharedProfile && item.sharedProfileId ? profiles.find((candidate) => isSameLiveUserId(candidate.id, item.sharedProfileId)) : undefined;
    const sharedPreview = item.sharedPostId
      ? {
        kind: "post" as const,
        id: item.sharedPostId,
        label: "Shared post",
        name: item.sharedPostName ?? "Shared post",
        nameIsOriginal: item.sharedPostName !== undefined,
        image: item.sharedPostImage,
        icon: ImagePlus,
        onPress: () => router.push({ pathname: "/post-detail", params: { postId: item.sharedPostId } }),
      }
      : item.sharedProfileId && canShowMessageSharedProfile
      ? {
        kind: "profile" as const,
        id: item.sharedProfileId,
        label: "Shared profile",
        name: item.sharedProfileName ?? messageSharedProfile?.name ?? "Shared profile",
        nameIsOriginal: (item.sharedProfileName ?? messageSharedProfile?.name) !== undefined,
        image: item.sharedProfileImage ?? messageSharedProfile?.avatar,
        icon: UserRound,
        onPress: () => router.push({ pathname: "/user-profile", params: { userId: item.sharedProfileId, source: "chat-message" } }),
      }
      : item.sharedServiceId
        ? {
          kind: "service" as const,
          id: item.sharedServiceId,
          label: "Shared service",
          name: item.sharedServiceName ?? messageSharedService?.businessName ?? "Shared service",
          nameIsOriginal: (item.sharedServiceName ?? messageSharedService?.businessName) !== undefined,
          image: item.sharedServiceImage ?? messageSharedService?.coverImage ?? messageSharedService?.profileImage,
          icon: Sparkles,
          onPress: () => router.push({ pathname: "/service-profile", params: { providerId: item.sharedServiceId } }),
        }
        : item.sharedEventId && canShowMessageSharedEvent
          ? {
            kind: "event" as const,
            id: item.sharedEventId,
            label: "Shared event",
            name: dataSourceMode === "live" ? item.sharedEventName ?? messageSharedEvent?.title ?? "Shared event" : messageSharedEvent?.title ?? "Shared event",
            nameIsOriginal: (dataSourceMode === "live" ? item.sharedEventName ?? messageSharedEvent?.title : messageSharedEvent?.title) !== undefined,
            image: dataSourceMode === "live" ? item.sharedEventImage ?? messageSharedEvent?.cover : messageSharedEvent?.cover,
            icon: Calendar,
            onPress: () => router.push({ pathname: "/event-detail", params: { eventId: item.sharedEventId } }),
          }
          : null;
    const extraTextTranslation = {
      memberId: liveCurrentUserId,
      eligible: isLiveMode && !isSyntheticConversation && Boolean(activeConversationId) && item.conversationId === activeConversationId
        && liveHistoryMessages.some(message => message.id === item.id && message.conversationId === item.conversationId
          && message.text === item.text && message.type === item.type
          && message.sharedPostId === item.sharedPostId && message.sharedEventId === item.sharedEventId),
      isAccessible: () => isMessageCurrent() && liveMessagesQuery.isSuccess && !liveMessagesQuery.isError && !liveMessagesQuery.isFetching
        && preferencesQuery.isSuccess && !preferencesQuery.isFetching,
    };

    return (
      <View>
        {dayStart && (
          <View style={styles.dateSeparator}>
            <View style={[styles.dateLine, { backgroundColor: colors.border }]} />
            <View style={[styles.datePill, { backgroundColor: colors.card }]}>
              <Text testID={`chat-message-day-${item.id}`} style={[styles.dateText, { color: colors.mutedForeground }]}>{formatAppDate(dayStart, { day: "2-digit", month: "2-digit", year: "numeric", timeZone }, language)}</Text>
            </View>
            <View style={[styles.dateLine, { backgroundColor: colors.border }]} />
          </View>
        )}
        <View style={[styles.messageBubbleRow, isMe ? styles.messageBubbleRowMe : styles.messageBubbleRowOther, isConsecutive ? styles.consecutiveMsg : undefined]}>
          {!isMe && !isConsecutive && <Avatar uri={avatarUri} name={displayName} style={[styles.bubbleAvatar, { backgroundColor: colors.secondary }]} />}
          {!isMe && isConsecutive && <View style={styles.bubbleAvatarPlaceholder} />}
          <View style={[styles.bubble, isMe ? [styles.bubbleMe, { backgroundColor: colors.primary }] : [styles.bubbleOther, { backgroundColor: colors.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.cardBorder }], isConsecutive && isMe && styles.bubbleMeConsecutive, isConsecutive && !isMe && styles.bubbleOtherConsecutive]}>
            {sharedPreview ? <ChatSharedPreview itemId={item.id} conversationId={item.conversationId}
              preview={sharedPreview} isMe={isMe} translation={extraTextTranslation}
              isOwnerAccessible={ownerId => !isProfileHiddenOrBlocked(ownerId, hiddenProfileIds, blockedProfileIds)} /> : null}
            {item.type === "image" || item.type === "voice" ? <ChatAttachment item={item} isMe={isMe} translation={extraTextTranslation}
              onOpenVoice={uri => { void Linking.openURL(uri).catch(() => showChatNotice("Could not open voice message")); }} /> : (
              <MemberTranslationField kind="message" id={item.id} parentId={item.conversationId} field="body"
                memberId={liveCurrentUserId} original={item.text}
                eligible={isLiveMode && !isSyntheticConversation && item.type === "text" && Boolean(activeConversationId) && item.conversationId === activeConversationId}
                isAccessible={() => isMessageCurrent() && !liveMessagesQuery.isError && !liveMessagesQuery.isFetching}
                actionColor={isMe ? colors.primaryButtonText : undefined}>
                {(text) => <Text translate={false} testID={`chat-message-text-${item.id}`} style={[styles.bubbleText, isMe ? { color: colors.primaryButtonText } : { color: colors.foreground }]}>{text}</Text>}
              </MemberTranslationField>
            )}
            <View style={styles.bubbleMeta}>
              <Text testID={`chat-message-time-${item.id}`} style={[styles.bubbleTime, { color: isMe ? colors.primaryButtonText : colors.mutedForeground }]}>{formatStoredMessageTime(item.timestamp, language, timeZone)}</Text>
              {isMe && (item.read ? <CheckCheck size={12} color={colors.primaryButtonText} /> : <Check size={12} color={colors.primaryButtonText} />)}
              {!isMe ? (
                <TouchableOpacity
                  testID={`chat-message-report-${item.id}`}
                  accessibilityRole="button"
                  accessibilityLabel="Report this message"
                  style={styles.messageReportButton}
                  activeOpacity={0.7}
                  onPress={() => router.push({
                    pathname: "/report",
                    params: {
                      targetType: "message",
                      targetId: item.id,
                      conversationId: item.conversationId ?? activeConversationId ?? resolvedUserId ?? liveRecipientId,
                    },
                  })}
                >
                  <Flag size={12} color={colors.destructive} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        </View>
      </View>
    );
  }, [activeConversationId, avatarUri, canShowProfileId, colors, dataSourceMode, displayName, language, liveDayStarts, liveRecipientId, messages, profiles, resolvedUserId, serviceProviderSource, sharedEventSource, showChatNotice, timeZone, isLiveMode, isSyntheticConversation, liveCurrentUserId, isMessageCurrent, liveMessagesQuery.isError, liveMessagesQuery.isFetching, liveMessagesQuery.isSuccess, liveHistoryMessages, preferencesQuery.isSuccess, preferencesQuery.isFetching, hiddenProfileIds, blockedProfileIds]);

  const smileButton = <TouchableOpacity testID="chat-insert-smile" accessibilityRole="button" activeOpacity={0.6}
    accessibilityLabel="Insert smile" accessibilityState={{ disabled: isBlocked }} aria-disabled={isBlocked} disabled={isBlocked}
    style={[styles.inlineComposerIcon, isBlocked && styles.disabledControl]}
    onPress={() => { setInputText((text: string) => `${text}${text ? " " : ""}:)`); setShowComposerTools(false); }}>
    <Smile size={19} color={colors.mutedForeground} />
  </TouchableOpacity>;
  const composerTools = <View testID="chat-composer-tools" style={[styles.composerTools, { direction: isRTL ? "rtl" : "ltr" }]}>
    <TouchableOpacity testID="chat-attach-image" accessibilityRole="button"
      style={[styles.composerIcon, (isBlocked || isImageUploading || localEventShareBlocked) && styles.disabledControl]}
      activeOpacity={0.6} accessibilityLabel="Attach image"
      accessibilityState={{ disabled: isBlocked || isImageUploading || localEventShareBlocked, busy: isImageUploading }}
      aria-disabled={isBlocked || isImageUploading || localEventShareBlocked} disabled={isBlocked || isImageUploading || localEventShareBlocked}
      onPress={() => { setShowComposerTools(false); void handleImageAttachment(); }}>
      <ImagePlus size={21} color={colors.mutedForeground} />
    </TouchableOpacity>
    {useNarrowComposer && smileButton}
  </View>;
  const chatNoticeView = chatNotice && !repeatedChatNotice ? (
    <View testID="chat-notice" style={[styles.chatNotice, { backgroundColor: chatNoticeTone === "error" ? colors.destructive + "12" : colors.secondary,
      borderColor: chatNoticeTone === "error" ? colors.destructive + "44" : colors.border, direction: isRTL ? "rtl" : "ltr" }]}>
      {chatNoticeTone === "error" && <CircleAlert size={18} color={colors.destructive} />}
      <Text accessibilityRole={chatNoticeTone === "error" ? "alert" : undefined} accessibilityLiveRegion="polite"
        style={[styles.chatNoticeText, { color: chatNoticeTone === "error" ? colors.destructive : colors.foreground }]}>{chatNotice}</Text>
      <TouchableOpacity testID="chat-notice-dismiss" accessibilityRole="button" accessibilityLabel="Dismiss alert"
        onPress={() => setChatNotice(null)} style={styles.composerIcon}>
        <X size={18} color={colors.mutedForeground} />
      </TouchableOpacity>
    </View>
  ) : null;
  const historyReadErrorView = historyQuery.isError ? (
    <View testID="chat-history-read-error" style={[styles.historyError,
      { borderColor: colors.border, backgroundColor: colors.destructive + "08", direction: isRTL ? "rtl" : "ltr" }]}>
      <CircleAlert size={18} color={colors.destructive} />
      <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.historyErrorText, { color: colors.destructive }]}>
        {historyReadErrorText}
      </Text>
      <TouchableOpacity testID="chat-history-retry" accessibilityRole="button" accessibilityLabel="Retry"
        accessibilityState={{ disabled: historyQuery.isFetching || (mergeLocalReadErrors && localRecoveryQuery.isFetching), busy: historyQuery.isFetching || (mergeLocalReadErrors && localRecoveryQuery.isFetching) }}
        disabled={historyQuery.isFetching || (mergeLocalReadErrors && localRecoveryQuery.isFetching)} onPress={retryHistoryRead} style={styles.composerIcon}>
        <RefreshCw size={18} color={colors.foreground} />
      </TouchableOpacity>
    </View>
  ) : null;

  if (isLiveMode && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="chat" isError={isCurrentUserError} errorMessage={errorMessage} showBottomNav={false} />;
  }

  if (!hasRecipient || recipientLookupPending || !hasResolvedRecipient || endedChatBlocked) {
    const endedChatConfirmed = endedChatBlocked && endedChatMatchQuery.isSuccess && endedChatMatchQuery.data === true;
    const emptyTitle = endedChatConfirmed ? "Match ended" : endedChatBlocked ? "Opening conversation" : isKnownBlockedRecipient ? "User blocked" : recipientLookupPending
      ? "Opening conversation"
      : hasRecipient
        ? "Conversation not found"
        : "Choose a conversation";
    const emptyMessage = endedChatConfirmed ? "This conversation is no longer available." : endedChatBlocked
      ? endedChatMatchQuery.isError ? "Could not check conversation access. Try again." : "Checking conversation access."
      : isKnownBlockedRecipient ? "Unblock this user to send messages" : recipientLookupPending
      ? "Checking whether this chat belongs to a member, provider, or event organizer."
      : hasRecipient
        ? "This chat target could not be found. Open an existing conversation or contact the provider/profile again."
        : "Open a match, provider, event organizer, or message request before sending a chat message.";

    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen
          options={{
            title: t("Chat"),
            headerTitle: t("Chat"),
            headerLeft: () => null,
            headerRight: () => null,
            headerStyle: { backgroundColor: colors.background },
            headerTintColor: colors.foreground,
            headerShadowVisible: false,
          }}
        />
        <View testID={endedChatBlocked ? "chat-ended-match-state" : isKnownBlockedRecipient ? "chat-blocked-banner" : undefined} style={styles.emptyChatState}>
          <View style={[styles.emptyChatIcon, { backgroundColor: colors.secondary }]}>
            <UserRound size={30} color={colors.primary} />
          </View>
          <Text style={[styles.emptyChatTitle, { color: colors.foreground }]}>{emptyTitle}</Text>
          <Text style={[styles.emptyChatText, { color: colors.mutedForeground }]}>{emptyMessage}</Text>
          {chatNotice && <Text style={[styles.emptyChatText, { color: colors.foreground }]}>{chatNotice}</Text>}
          {endedChatBlocked && endedChatMatchQuery.isError && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Retry" disabled={endedChatMatchQuery.isFetching}
              accessibilityState={{ disabled: endedChatMatchQuery.isFetching, busy: endedChatMatchQuery.isFetching }}
              style={[styles.emptyChatButton, { backgroundColor: colors.primary }]} onPress={() => { void endedChatMatchQuery.refetch(); }}>
              <Text style={[styles.emptyChatButtonText, { color: colors.primaryButtonText }]}>Retry</Text>
            </TouchableOpacity>
          )}
          {isKnownBlockedRecipient && (
            <TouchableOpacity testID="chat-action-block" accessibilityRole="button" accessibilityLabel="Unblock user" accessibilityState={{ disabled: isBlockActionPending, busy: isBlockActionPending }} disabled={isBlockActionPending} style={[styles.emptyChatButton, { backgroundColor: colors.primary }, isBlockActionPending && styles.disabledControl]} onPress={handleBlockAction}>
              <Text style={[styles.emptyChatButtonText, { color: colors.primaryButtonText }]}>{isBlockActionPending ? "Saving..." : "Unblock user"}</Text>
            </TouchableOpacity>
          )}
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
        headerTitle: () => null,
        headerLeft: () => (
          <View style={[styles.headerLeft, { width: Math.min(360, windowWidth - 176) }]}>
            <TouchableOpacity testID="chat-back" accessibilityRole="button" accessibilityLabel="Open messages" style={styles.headerBack} onPress={() => router.dismissTo("/messages")} activeOpacity={0.7}>
              {isRTL ? <ArrowRight size={22} color={colors.foreground} /> : <ArrowLeft size={22} color={colors.foreground} />}
            </TouchableOpacity>
            <View style={styles.headerUserInfo}>
              {windowWidth >= 390 && fontScale <= 1.2 ? <View style={styles.headerAvatarWrap}>
                <Avatar uri={avatarUri} name={displayName} style={[styles.headerAvatar, { backgroundColor: colors.secondary }]} />
                {isOnline && <View style={[styles.headerOnlineDot, { backgroundColor: colors.onlineGreen, borderColor: colors.background }]} />}
              </View> : null}
              <View style={styles.headerIdentity}>
                <Text translate={false} numberOfLines={1} style={[styles.headerName, { color: colors.foreground }]}>{displayName}</Text>
                {headerStatusText && <Text numberOfLines={1} style={[styles.headerStatus, { color: colors.mutedForeground }, isOnline && { color: colors.onlineGreen }]}>{headerStatusText}</Text>}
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
              accessibilityLabel={isUnmatchPending ? t("Saving...") : canStartChatCall ? "Request voice call" : isSyntheticConversation ? "Voice call unavailable in AI test chat" : "Voice call unavailable while blocked"}
              accessibilityState={{ disabled: !canStartChatCall, busy: isUnmatchPending }}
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
              accessibilityLabel={isUnmatchPending ? t("Saving...") : canStartChatCall ? "Request video call" : isSyntheticConversation ? "Video call unavailable in AI test chat" : "Video call unavailable while blocked"}
              accessibilityState={{ disabled: !canStartChatCall, busy: isUnmatchPending }}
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
            if (isSyntheticConversation && syntheticProfileId) {
              router.push({ pathname: "/report", params: { targetType: "profile", targetId: syntheticProfileId } });
              return;
            }
            if (activeConversationId) {
              router.push({ pathname: "/report", params: { targetType: "conversation", targetId: activeConversationId } });
              return;
            }
            if (resolvedUserId) {
              router.push({ pathname: "/report", params: { targetType: "profile", targetId: resolvedUserId } });
            }
          }}>
            <Flag size={16} color={colors.warning} />
            <Text style={[styles.chatActionText, { color: colors.foreground }]}>{isServiceConversation ? "Report provider" : "Report conversation"}</Text>
          </TouchableOpacity>
          {showUnmatchAction ? (
            <TouchableOpacity testID="chat-action-unmatch" accessibilityRole="button" accessibilityLabel="Unmatch"
              accessibilityState={{ disabled: unmatchBusy, busy: isUnmatchPending }} aria-disabled={unmatchBusy} disabled={unmatchBusy}
              style={[styles.chatActionRow, unmatchBusy && styles.disabledControl]} activeOpacity={0.75} onPress={handleUnmatch}>
              <HeartOff size={16} color={colors.destructive} />
              <Text style={[styles.chatActionText, { color: colors.destructive }]}>{isUnmatchPending ? "Saving..." : "Unmatch"}</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity testID="chat-action-block" accessibilityRole="button" accessibilityLabel={isBlocked ? (isServiceConversation ? "Unblock provider" : "Unblock user") : (isServiceConversation ? "Block provider" : "Block user")} accessibilityState={{ disabled: isBlockActionPending || isUnmatchPending, busy: isBlockActionPending }} aria-disabled={isBlockActionPending || isUnmatchPending} disabled={isBlockActionPending || isUnmatchPending} style={[styles.chatActionRow, (isBlockActionPending || isUnmatchPending) && styles.disabledControl]} activeOpacity={isBlockActionPending ? 1 : 0.75} onPress={handleBlockAction}>
            <Ban size={16} color={colors.destructive} />
            <Text style={[styles.chatActionText, { color: colors.destructive }]}>{isBlockActionPending ? "Saving..." : isBlocked ? (isServiceConversation ? "Unblock provider" : "Unblock user") : (isServiceConversation ? "Block provider" : "Block user")}</Text>
          </TouchableOpacity>
          <ChatDraftRepair available
            disabled={!isComposerReady || !isAttachmentCurrent() || isSendingMessage || isImageUploading || isVoiceUploading || isPreparingVoice || audioRecorderState.isRecording || openingSavedDraft || recoveringLocalMessage}
            inspect={() => composerDraft.inspectRepair(isAttachmentCurrent)} apply={repairChatDraft}
            recovery={{ load: () => composerDraft.loadRecoveryCopies(isAttachmentCurrent), inspect: copy => composerDraft.inspectRecoveryCopy(copy, isAttachmentCurrent),
              remove: copy => composerDraft.deleteRecoveryCopy(copy, isAttachmentCurrent),
              exportText: copy => composerDraft.exportRecoveryCopy(copy, isAttachmentCurrent, t("Export text")) }} />
        </View>
      ) : null}

      {activeCall ? (
        <View style={[styles.callOverlay, useCompactCallLayout && styles.callOverlayCompact, { backgroundColor: colors.background }]}>
          <View style={[styles.callAvatarRing, useCompactCallLayout && styles.callAvatarRingCompact, { borderColor: colors.primary }]}>
            <Avatar uri={avatarUri} name={displayName} style={[styles.callAvatar, useCompactCallLayout && styles.callAvatarCompact]} />
          </View>
          <Text translate={false} style={[styles.callName, useCompactCallLayout && styles.callNameCompact, { color: colors.foreground }]}>{displayName}</Text>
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

      <KeyboardAvoidingFrame style={styles.chatArea} behavior={Platform.OS === "android" ? "height" : undefined}>
      <ScrollView testID="chat-context-panel" style={[styles.chatContext, (keyboardVisible || windowHeight < 500) && styles.chatContextCompact]}
        nestedScrollEnabled keyboardShouldPersistTaps="handled">
      <View style={[styles.safetyBanner, { backgroundColor: colors.info + "0D" }]}>
        <Shield size={13} color={colors.info} />
        <Text style={[styles.safetyText, { color: colors.info }]}>Never share personal info early. Report anything suspicious.</Text>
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
      <LocalEventFeedback
        readError={localEventReadError && (localEventShareBlocked || messages.some((message) => Boolean(message.sharedEventId)))}
        fetching={sharedEventsQuery.isFetching || localEventVisibilityStateQuery.isFetching}
        onRetry={() => { void sharedEventsQuery.refetch(); void localEventVisibilityStateQuery.refetch(); }}
      />
      {localEventShareBlocked ? (
        <View style={styles.blockedBanner}>
          <Text accessibilityRole="alert" style={[styles.blockedBannerText, { color: colors.textSecondary }]}>Shared event unavailable. Retry or remove it before sending.</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Remove shared event" testID="chat-remove-shared-event"
            style={styles.composerIcon} onPress={() => setDismissedEventContext(eventContextKey)}>
            <X size={20} color={colors.primary} />
          </TouchableOpacity>
        </View>
      ) : null}
      {shouldShowOneTimeSharedContext && resolvedSharedEventName ? (
        <SharedContextBanner
          name={resolvedSharedEventName}
          image={resolvedSharedEventImage}
          label="Shared event"
          meta="Tap to view event details"
          icon={Calendar}
          testID="chat-shared-event-open"
          translation={{ ...chatContextTranslation, kind: "event", id: sharedEventId ?? "",
            scopeId: JSON.stringify([composerContextKey, liveRecipientId]),
            isAccessible: () => chatContextTranslation.isAccessible() && shouldShowOneTimeSharedContext && canShowSharedEvent,
            isOwnerAccessible: (id) => !isProfileHiddenOrBlocked(id, hiddenProfileIds, blockedProfileIds) }}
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
          name={sharedPostBannerLabel(resolvedSharedPostName, t)}
          image={resolvedSharedPostImage}
          label="Shared post"
          meta="Tap to view post"
          icon={ImagePlus}
          testID="chat-shared-post-open"
          onOpen={sharedPostId ? () => router.push({ pathname: "/post-detail", params: { postId: sharedPostId } }) : undefined}
        />
      ) : null}
      {isSyntheticConversation ? (
        <View testID="chat-ai-test-disclosure" style={[styles.syntheticChatBanner, { backgroundColor: colors.warning + "12", borderColor: colors.warning + "44" }]}>
          <Sparkles size={14} color={colors.warning} />
          <Text style={[styles.syntheticChatBannerText, { color: colors.textSecondary }]}>AI test chat. Your messages and attachments are saved for testing; no real person receives or replies to them.</Text>
        </View>
      ) : null}
      {windowHeight >= 500 && chatNoticeView}
      {isBlocked ? (
        <View testID="chat-blocked-banner" style={[styles.blockedBanner, { backgroundColor: colors.destructive + "12", borderColor: colors.destructive + "33" }]}>
          <Ban size={13} color={colors.destructive} />
          <Text style={[styles.blockedBannerText, { color: colors.destructive }]}>You blocked this user. Unblock from chat options to send messages.</Text>
        </View>
      ) : null}

      {windowHeight >= 500 && profile && !isServiceConversation && sharedInterests.length > 0 && (
        <View style={[styles.sharedInterestsBar, { borderBottomColor: colors.border }]}>
          <Text style={[styles.sharedLabel, { color: colors.mutedForeground }]}>You both like:</Text>
          {sharedInterests.map((interest) => (
            <View key={interest} style={[styles.sharedChip, { backgroundColor: colors.accent + "14" }]}>
              <Text style={[styles.sharedChipText, { color: colors.accent }]}>{interest}</Text>
            </View>
          ))}
        </View>
      )}

      </ScrollView>
        {windowHeight >= 500 && historyReadErrorView}
        <View testID="chat-history-viewport" style={styles.historyViewport}>
        <FlatList {...LONG_LIST_PERFORMANCE_PROPS} ref={flatListRef} data={newestFirstMessages}
          renderItem={({ item, index }) => renderMessage({ item, index: messages.length - 1 - index })}
          keyExtractor={(item) => item.id} contentContainerStyle={styles.messagesList} showsVerticalScrollIndicator={false} inverted
          maintainVisibleContentPosition={Platform.OS === "web" ? undefined : { minIndexForVisible: 1, autoscrollToTopThreshold: 48 }}
          ListFooterComponent={<View>
            {isLiveMode && !liveMessagesQuery.isError && liveMessagePagesQuery.hasNextPage && <View style={styles.olderHistory}>
              <TouchableOpacity testID="chat-load-older" accessibilityRole="button" accessibilityLabel="Load older messages"
                accessibilityState={{ disabled: liveMessagePagesQuery.isFetching, busy: liveMessagePagesQuery.isFetchingNextPage }}
                disabled={liveMessagePagesQuery.isFetching} onPress={() => { void loadOlderMessages(); }} style={styles.olderHistoryButton}>
                <RefreshCw size={16} color={colors.primary} />
                <Text style={{ color: colors.primary, fontSize: 13 }}>{liveMessagePagesQuery.isFetchingNextPage ? "Loading..." : "Load older messages"}</Text>
              </TouchableOpacity>
            </View>}
            {historyQuery.isError ? null : showMatchIntroduction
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
                  translation={serviceIntroTranslation}
                />
              )
              : null}
          </View>}
          ListHeaderComponent={showTypingIndicator ? <TypingIndicator /> : null}
        />
        {showOlderHistoryError && <View testID="chat-older-history-error" style={[styles.olderHistoryError,
          { backgroundColor: colors.card, borderColor: colors.border, direction: isRTL ? "rtl" : "ltr" }]}>
          <Text accessibilityLiveRegion="polite" style={[styles.historyErrorText, { color: colors.destructive }]}>Could not load older messages. Try again.</Text>
          <TouchableOpacity testID="chat-older-history-retry" accessibilityRole="button" accessibilityLabel="Retry"
            accessibilityState={{ disabled: liveMessagePagesQuery.isFetching, busy: liveMessagePagesQuery.isFetchingNextPage }}
            disabled={liveMessagePagesQuery.isFetching} onPress={() => { void loadOlderMessages(); }} style={styles.historyNoticeButton}>
            <RefreshCw size={18} color={colors.foreground} />
          </TouchableOpacity>
          <TouchableOpacity testID="chat-older-history-dismiss" accessibilityRole="button" accessibilityLabel="Dismiss alert"
            onPress={() => setDismissedHistoryError(liveMessagePagesQuery.errorUpdatedAt)} style={styles.historyNoticeButton}>
            <X size={18} color={colors.mutedForeground} />
          </TouchableOpacity>
        </View>}
        </View>

        {showQuickReplySuggestions && (
          <QuickReplySuggestions
            onSelect={(text: string) => setInputText(text)}
            replies={isServiceConversation ? SERVICE_QUICK_REPLIES : QUICK_REPLIES}
            label={isServiceConversation ? "Service questions" : "Suggested"}
          />
        )}

        <View testID="chat-composer" style={[styles.composerContainer, { borderTopColor: colors.border, backgroundColor: colors.secondary }]}>
          <ScrollView testID="chat-composer-recovery" style={styles.composerRecovery} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          {windowHeight < 500 && historyReadErrorView}
          {windowHeight < 500 && chatNoticeView}
          {isLiveMode && !isSupabaseAuthEnabled() && <UncertainMessageReview
            key={JSON.stringify([liveCurrentUserId, liveRecipientId, isFocused, messageForeground.active, hasResolvedRecipient, isBlocked])}
            ownerId={liveCurrentUserId} recipientId={liveRecipientId}
            active={hasResolvedRecipient && isFocused && messageForeground.active && !isBlocked}
            revision={messageRecoveryRevision} isCurrent={isMessageCurrent} />}
          <ChatDraftRecovery drafts={resumableDrafts} targets={recoveryTargets} failed={unreadableOtherDrafts}
            busy={openingSavedDraft || otherDraftsQuery.isFetching}
            disabled={!isComposerReady || !isAttachmentCurrent() || isSendingMessage || isImageUploading || isVoiceUploading || isPreparingVoice || audioRecorderState.isRecording || recoveringLocalMessage}
            onReload={() => { void otherDraftsQuery.refetch(); }} onOpen={candidate => { void openSavedDraft(candidate); }} />
          {!isLiveMode && !mergeLocalReadErrors && <LocalMessageRecovery message={localRecoveryQuery.isError ? undefined : localRecoveryQuery.data?.[0]}
            count={localRecoveryQuery.data?.length ?? 0} failed={localRecoveryQuery.isError}
            busy={recoveringLocalMessage || localRecoveryQuery.isFetching || isSendingMessage}
            disabled={isBlocked || !isComposerReady || !isAttachmentCurrent()}
            onReload={() => { void localRecoveryQuery.refetch(); }} onRecover={() => { void retrySavedLocalMessage(); }} />}
          {composerDraft.error && <View style={styles.draftError}>
            <Text style={{ flex: 1, color: colors.destructive, fontSize: 12 }}>{composerDraft.error}</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Retry" onPress={composerDraft.retry} style={styles.composerIcon}>
              <RefreshCw size={18} color={colors.foreground} />
            </TouchableOpacity>
          </View>}
          <ChatDraftRepair available={composerDraft.canRepair}
            disabled={!isAttachmentCurrent() || isSendingMessage || isImageUploading || isVoiceUploading || isPreparingVoice || audioRecorderState.isRecording || openingSavedDraft || recoveringLocalMessage}
            inspect={() => composerDraft.inspectRepair(isAttachmentCurrent)} apply={repairChatDraft} />
          </ScrollView>
          {useNarrowComposer && showComposerTools && composerTools}
          <View style={[styles.composerRow, { direction: isRTL ? "rtl" : "ltr" }]}>
            {useNarrowComposer ? <TouchableOpacity testID="chat-composer-tools-toggle" accessibilityRole="button"
              accessibilityLabel={showComposerTools ? "Close" : "Message tools"}
              accessibilityState={{ expanded: showComposerTools, disabled: isBlocked }} aria-expanded={showComposerTools} aria-disabled={isBlocked} disabled={isBlocked}
              style={[styles.composerIcon, isBlocked && styles.disabledControl]} onPress={() => setShowComposerTools(value => !value)}>
              {showComposerTools ? <X size={22} color={colors.foreground} /> : <Plus size={22} color={colors.foreground} />}
            </TouchableOpacity> : composerTools}
            <View style={[styles.inputWrapper, { backgroundColor: colors.card }]}>
              <TextInput testID="chat-message-input" accessibilityLabel="Message text" accessibilityState={{ disabled: isBlocked || !isComposerReady }} aria-disabled={isBlocked || !isComposerReady} style={[styles.textInput, windowHeight < 500 && styles.textInputCompact, { color: colors.foreground }, isBlocked && styles.disabledControl, WEB_TEXT_INPUT_RESET]} placeholder={isBlocked ? "Unblock this user to send messages" : "Type a message..."} placeholderTextColor={colors.mutedForeground} value={inputText} onChangeText={setInputText} editable={!isBlocked && isComposerReady} multiline maxLength={4000} />
              {!useNarrowComposer && smileButton}
            </View>
            {inputText.trim() ? (
              <Animated.View style={{ transform: [{ scale: sendScale }] }}>
                <TouchableOpacity testID="chat-send-message" accessibilityRole="button" style={[styles.sendButton, { backgroundColor: colors.primary }, (isBlocked || !isComposerReady || isSendingMessage || localEventShareBlocked) && styles.disabledControl]} onPress={handleSend} activeOpacity={0.7} accessibilityLabel="Send message" accessibilityState={{ disabled: isBlocked || !isComposerReady || isSendingMessage || localEventShareBlocked, busy: isSendingMessage }} aria-disabled={isBlocked || !isComposerReady || isSendingMessage || localEventShareBlocked} disabled={isBlocked || !isComposerReady || isSendingMessage || localEventShareBlocked}>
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
      </KeyboardAvoidingFrame>
    </View>
  );
}

const styles = StyleSheet.create({
  historyError: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1 },
  historyErrorText: { flex: 1, minWidth: 0, fontSize: 13, lineHeight: 20 },
  olderHistory: { alignItems: "center", paddingVertical: 8, gap: 4 },
  olderHistoryButton: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 16 },
  screen: { flex: 1 },
  emptyChatState: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 12 },
  emptyChatIcon: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  emptyChatTitle: { fontSize: 20, fontWeight: "900" as const, textAlign: "center" as const },
  emptyChatText: { fontSize: 14, lineHeight: 20, textAlign: "center" as const },
  emptyChatButton: { minHeight: 44, borderRadius: 8, paddingHorizontal: 20, paddingVertical: 12, marginTop: 4, justifyContent: "center" },
  emptyChatButtonText: { fontSize: 14, fontWeight: "900" as const },
  headerLeft: { flexDirection: "row", alignItems: "center", minWidth: 0 },
  headerBack: { width: 48, height: 48, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  headerUserInfo: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 6 },
  headerIdentity: { flex: 1, minWidth: 0 },
  headerAvatarWrap: { position: "relative" },
  headerAvatar: { width: 36, height: 36, borderRadius: 18 },
  headerOnlineDot: { position: "absolute", bottom: 0, right: 0, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  headerName: { fontSize: 15, fontWeight: "700" as const },
  headerStatus: { fontSize: 11, fontWeight: "500" as const },
  headerActions: { flexDirection: "row", flexShrink: 0 },
  headerActionBtn: { width: 48, height: 48, borderRadius: 24, justifyContent: "center", alignItems: "center" },
  chatActionsMenu: { position: "absolute", top: Platform.OS === "web" ? 58 : 92, right: 12, zIndex: 35, elevation: 35, borderRadius: 8, borderWidth: 1, paddingVertical: 7, minWidth: 212 },
  chatActionsMenuCompact: { top: -18 },
  chatActionRow: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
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
  callRequestButton: { minHeight: 52, borderRadius: 8, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  callRequestButtonCompact: { minHeight: 46, borderRadius: 8, paddingHorizontal: 14 },
  callRequestButtonText: { fontSize: 14, fontWeight: "900" as const },
  callEndButton: { width: 58, height: 58, borderRadius: 29, alignItems: "center", justifyContent: "center" },
  callEndButtonCompact: { width: 46, height: 46, borderRadius: 23 },
  safetyBanner: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 16, marginTop: 2, marginBottom: 4, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  safetyText: { fontSize: 11, flex: 1, fontWeight: "500" as const },
  chatNotice: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingStart: 12, paddingEnd: 4, marginHorizontal: 12, marginBottom: 5 },
  chatNoticeText: { flex: 1, minWidth: 0, fontSize: 13, lineHeight: 20 },
  blockedBanner: { flexDirection: "row", alignItems: "center", gap: 7, marginHorizontal: 16, marginBottom: 8, borderRadius: 8, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 9 },
  blockedBannerText: { flex: 1, fontSize: 12, lineHeight: 16, fontWeight: "800" as const },
  syntheticChatBanner: { flexDirection: "row", alignItems: "flex-start", gap: 8, marginHorizontal: 16, marginBottom: 8, borderRadius: 8, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  syntheticChatBannerText: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: "700" as const },
  chatArea: { flex: 1, minHeight: 0 },
  chatContext: { flexGrow: 0, flexShrink: 1, maxHeight: "60%" },
  chatContextCompact: { maxHeight: "35%" },
  messagesList: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 8 },
  dateSeparator: { flexDirection: "row", alignItems: "center", marginVertical: 14, paddingHorizontal: 8 },
  dateLine: { flex: 1, height: StyleSheet.hairlineWidth },
  datePill: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4 },
  dateText: { fontSize: 11, fontWeight: "600" as const },
  matchBanner: { paddingVertical: 12 },
  matchBannerContent: { flexDirection: "row", alignItems: "center", gap: 10 },
  matchBannerAvatar: { width: 40, height: 40, borderRadius: 20, borderWidth: 1 },
  matchBannerText: { flex: 1, minWidth: 0 },
  matchBannerTitle: { fontSize: 14, lineHeight: 20, fontWeight: "700" as const },
  matchBannerSub: { fontSize: 12, lineHeight: 18, marginTop: 2 },
  historyViewport: { flex: 1, minHeight: 0 },
  olderHistoryError: { position: "absolute", top: 6, left: 12, right: 12, borderWidth: 1, borderRadius: 8,
    flexDirection: "row", alignItems: "center", paddingStart: 12, paddingEnd: 4, paddingVertical: 4, gap: 4 },
  historyNoticeButton: { width: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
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
  messageSharedPreview: { minWidth: 0, maxWidth: 250, minHeight: 48, flexShrink: 1, borderRadius: 8, padding: 8, flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 7 },
  messageSharedThumb: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  messageSharedImage: { width: "100%", height: "100%" },
  messageSharedCopy: { flex: 1, minWidth: 0 },
  messageSharedLabel: { fontSize: 10, fontWeight: "900" as const, textTransform: "uppercase" as const },
  messageSharedName: { marginTop: 2, fontSize: 12, fontWeight: "900" as const },
  attachmentBlock: { gap: 8, maxWidth: "100%" },
  imageAttachment: { width: 206, height: 152, borderRadius: 14 },
  imageAttachmentPlaceholder: { width: 206, height: 132, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  attachmentCaption: { fontSize: 13, lineHeight: 18, fontWeight: "700" as const },
  voiceAttachment: { width: 240, minWidth: 0, maxWidth: "100%", minHeight: 48, flexShrink: 1, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 10 },
  voiceBars: { flexDirection: "row", alignItems: "center", gap: 3 },
  voiceBar: { width: 3, borderRadius: 2, opacity: 0.82 },
  voiceLabel: { flex: 1, minWidth: 0, fontSize: 12, fontWeight: "800" as const },
  bubbleMeta: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", marginTop: 3, gap: 4 },
  bubbleTime: { fontSize: 10 },
  bubbleTimeMe: { color: "rgba(255,255,255,0.6)" },
  messageReportButton: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", marginRight: -6 },
  typingRow: { flexDirection: "row", alignSelf: "flex-start", marginTop: 4, marginLeft: 36 },
  typingBubble: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 10 },
  typingDot: { width: 7, height: 7, borderRadius: 3.5 },
  sharedInterestsBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 6, gap: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  sharedLabel: { fontSize: 11, fontWeight: "500" as const },
  sharedChip: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3 },
  sharedChipText: { fontSize: 10, fontWeight: "600" as const },
  sharedServiceFrame: { marginHorizontal: 16, marginTop: 4, marginBottom: 8 },
  sharedServiceCard: { minWidth: 0, borderRadius: 8, borderWidth: 1, padding: 10, flexDirection: "row", gap: 10, alignItems: "center" },
  sharedServiceImage: { width: 58, height: 58, borderRadius: 14 },
  sharedServiceCopy: { flex: 1, minWidth: 0, justifyContent: "center" },
  sharedServiceLabelRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  sharedServiceLabel: { fontSize: 11, fontWeight: "800" as const },
  sharedServiceName: { fontSize: 14, fontWeight: "900" as const, marginTop: 3 },
  sharedServiceMeta: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  sharedServiceMetaText: { flexShrink: 1, fontSize: 11, fontWeight: "600" as const },
  serviceIntroCard: { marginVertical: 6, borderRadius: 8, borderWidth: 1, overflow: "hidden" },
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
  serviceIntroServiceRow: { minHeight: 44, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 8 },
  serviceIntroServiceText: { flex: 1, minWidth: 0 },
  serviceIntroServiceName: { fontSize: 13, fontWeight: "900" as const },
  serviceIntroServicePrice: { marginTop: 2, fontSize: 11, fontWeight: "700" as const },
  serviceIntroActions: { flexDirection: "row", gap: 8 },
  serviceIntroSecondaryButton: { flex: 1, minHeight: 44, borderRadius: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  serviceIntroSecondaryText: { fontSize: 13, fontWeight: "900" as const },
  serviceIntroPrimaryButton: { flex: 1, minHeight: 44, borderRadius: 8, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6, paddingHorizontal: 12 },
  serviceIntroPrimaryText: { fontSize: 13, fontWeight: "900" as const },
  quickReplySection: { paddingBottom: 6, borderTopWidth: StyleSheet.hairlineWidth },
  quickReplyHeader: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6 },
  quickReplyLabel: { fontSize: 11, fontWeight: "600" as const },
  quickReplyScroll: { paddingHorizontal: 12, gap: 6, paddingBottom: 4 },
  quickReplyChip: { minHeight: 44, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, justifyContent: "center" },
  quickReplyText: { fontSize: 12, fontWeight: "500" as const },
  draftError: { flexDirection: "row", alignItems: "center", gap: 8, paddingBottom: 4 },
  composerContainer: { position: "relative", zIndex: 25, elevation: 25, flexShrink: 1, maxHeight: "100%", paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
  composerRecovery: { flexGrow: 0, flexShrink: 1, maxHeight: 220 },
  composerRow: { flexDirection: "row", alignItems: "flex-end", flexShrink: 0, gap: 8 },
  composerTools: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 },
  composerIcon: { width: 48, height: 48, flexShrink: 0, borderRadius: 24, justifyContent: "center", alignItems: "center" },
  inlineComposerIcon: { width: 48, height: 48, flexShrink: 0, borderRadius: 24, justifyContent: "center", alignItems: "center" },
  inputWrapper: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", borderRadius: 8, paddingHorizontal: 10, gap: 8, minHeight: 48 },
  textInput: { minHeight: 48, minWidth: 0, flex: 1, fontSize: 16, maxHeight: 112, paddingTop: 12, paddingBottom: 12 },
  textInputCompact: { maxHeight: 48, paddingTop: 8, paddingBottom: 8 },
  sendButton: { width: 48, height: 48, borderRadius: 24, justifyContent: "center", alignItems: "center" },
  micButton: { width: 48, height: 48, borderRadius: 24, justifyContent: "center", alignItems: "center" },
  disabledControl: { opacity: 0.45 },
});

function canonicalMessageTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toISOString();
}

function mapLiveMessageToChat(message: LiveMessage, currentUserId: string): ChatMessage {
  return {
    id: message.id,
    conversationId: message.conversationId,
    senderId: isSameLiveUserId(message.senderId, currentUserId) ? "me" : toDisplayUserId(message.senderId),
    text: message.text,
    timestamp: canonicalMessageTime(message.createdAt),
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

function createLocalMessage(
  text: string,
  type: ChatMessage["type"] = "text",
  shared?: SharedChatContext,
  mediaUri?: string,
): ChatMessage {
  return {
    id: `local-${Crypto.randomUUID()}`,
    senderId: "me",
    text,
    timestamp: new Date().toISOString(),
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

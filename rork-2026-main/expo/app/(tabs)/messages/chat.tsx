import React, { useState, useRef, useCallback, useEffect, useMemo } from "react";
import {
  View, Text, StyleSheet, FlatList, TextInput, TouchableOpacity, KeyboardAvoidingView, Platform, Animated, ScrollView, useWindowDimensions,
} from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { Send, Mic, MicOff, ImagePlus, Smile, Phone, Video, VideoOff, MoreVertical, Shield, Languages, CheckCheck, Check, Sparkles, Gift, MapPin, PhoneOff, UserRound, Flag, Ban, ChevronRight, Calendar } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { mockChatMessages, ChatMessage } from "@/mocks/chatMessages";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { fetchLiveMessages, sendLiveMessage, type LiveMessage } from "@/lib/api/social";
import { fetchLiveServiceProviders } from "@/lib/api/services";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toDisplayUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLiveUserPreferences, updateLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { firstParam } from "@/lib/routing/params";
import { platformShadow } from "@/lib/ui/shadows";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { appendLocalChatMessage, fetchLocalChatMessages } from "@/lib/messages/localThreads";
import { fetchLocalUserPreferences, updateLocalUserPreferences } from "@/lib/settings/localPreferences";
import { fetchLocalServiceProviders } from "@/lib/services/localServices";
import { serviceProviders, type ServiceProvider } from "@/mocks/services";

const QUICK_REPLIES = ["Hey! How are you? \u{1F60A}", "What are your plans this weekend?", "Tell me about yourself!", "That's awesome! \u{1F525}", "Would love to chat more!"];
const SHARED_INTERESTS = ["Photography", "Kurdish Music", "Travel"];
const USE_NATIVE_DRIVER = Platform.OS !== "web";

function QuickReplySuggestions({ onSelect }: { onSelect: (text: string) => void }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.quickReplySection, { borderTopColor: colors.border, backgroundColor: colors.secondary }]}>
      <View style={styles.quickReplyHeader}>
        <Sparkles size={12} color={colors.accent} />
        <Text style={[styles.quickReplyLabel, { color: colors.mutedForeground }]}>Suggested</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickReplyScroll}>
        {QUICK_REPLIES.map((reply) => (
          <TouchableOpacity key={reply} style={[styles.quickReplyChip, { backgroundColor: colors.card }]} onPress={() => onSelect(reply)} activeOpacity={0.7}>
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
    <View style={styles.typingRow}>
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

export default function ChatScreen() {
  const params = useLocalSearchParams<{ userId?: string | string[]; userName?: string | string[]; providerId?: string | string[]; sharedServiceId?: string | string[]; sharedServiceName?: string | string[]; sharedServiceImage?: string | string[]; sharedEventId?: string | string[]; sharedEventName?: string | string[]; sharedEventImage?: string | string[]; draftMessage?: string | string[] }>();
  const { height: windowHeight } = useWindowDimensions();
  const initialDraft = firstParam(params.draftMessage);
  const providerContextId = firstParam(params.providerId);
  const sharedName = firstParam(params.sharedServiceName);
  const sharedId = firstParam(params.sharedServiceId);
  const sharedImage = firstParam(params.sharedServiceImage);
  const sharedEventName = firstParam(params.sharedEventName);
  const sharedEventId = firstParam(params.sharedEventId);
  const sharedEventImage = firstParam(params.sharedEventImage);
  const resolvedUserId = firstParam(params.userId);
  const resolvedUserName = firstParam(params.userName);
  const [inputText, setInputText] = useState(initialDraft ?? "");
  const [chatNotice, setChatNotice] = useState<string | null>(null);
  const [showTranslations, setShowTranslations] = useState(false);
  const [activeCall, setActiveCall] = useState<"voice" | "video" | null>(null);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [showChatActions, setShowChatActions] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [isTyping] = useState(true);
  const flatListRef = useRef<FlatList>(null);
  const sendScale = useRef(new Animated.Value(1)).current;
  const chatNoticeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { colors } = useTheme();
  const { currentUser, getUserById } = useAppData();
  const { dataSourceMode } = useAppAccess();
  const queryClient = useQueryClient();

  const hasRecipient = Boolean(resolvedUserId);
  const liveRecipientId = resolvedUserId ? toLiveUserId(resolvedUserId) : "";
  const profile = resolvedUserId ? getUserById(resolvedUserId) : undefined;
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const serviceProvidersQuery = useQuery<ServiceProvider[]>({
    queryKey: dataSourceMode === "live" ? queryKeys.services.providers : queryKeys.services.localDrafts,
    queryFn: () => dataSourceMode === "live" ? fetchLiveServiceProviders() : fetchLocalServiceProviders(),
    enabled: Boolean(providerContextId || sharedId || (resolvedUserId && !profile)),
    staleTime: 30_000,
    refetchOnMount: "always",
  });
  const serviceProviderSource = useMemo(
    () => dataSourceMode === "live"
      ? (serviceProvidersQuery.data ?? [])
      : [...(serviceProvidersQuery.data ?? []), ...serviceProviders],
    [dataSourceMode, serviceProvidersQuery.data],
  );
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
  const isServiceConversation = Boolean(providerContextId && serviceRecipient) || Boolean(serviceRecipient && !profile);
  const displayName = resolvedUserName ?? (isServiceConversation ? serviceRecipient?.businessName : profile?.name) ?? serviceRecipient?.businessName ?? "Chat";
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
    enabled: dataSourceMode === "live" && Boolean(resolvedUserId),
  });
  const localMessagesQuery = useQuery<ChatMessage[]>({
    queryKey: queryKeys.messages.localThread(liveCurrentUserId, liveRecipientId),
    queryFn: () => fetchLocalChatMessages(liveCurrentUserId, liveRecipientId, localFallbackMessages),
    enabled: dataSourceMode !== "live" && hasRecipient,
    refetchOnMount: "always",
  });
  const preferencesQuery = useQuery({
    queryKey: preferencesQueryKey,
    queryFn: () => dataSourceMode === "live" ? fetchLiveUserPreferences(liveCurrentUserId) : fetchLocalUserPreferences(liveCurrentUserId),
    enabled: Boolean(resolvedUserId),
    staleTime: 10_000,
  });
  const preferencesMutation = useMutation({
    mutationFn: (updates: Partial<LiveUserPreference>) => updateLiveUserPreferences(updates, liveCurrentUserId),
    onSuccess: (preferences) => {
      queryClient.setQueryData(preferencesQueryKey, preferences);
    },
    onError: () => showChatNotice("Could not sync block setting"),
  });
  const messages = useMemo(() => {
    if (!hasRecipient) {
      return [];
    }

    if (dataSourceMode === "live") {
      return (liveMessagesQuery.data ?? []).map((message) => mapLiveMessageToChat(message, liveCurrentUserId));
    }

    return localMessagesQuery.data ?? localFallbackMessages;
  }, [dataSourceMode, hasRecipient, liveCurrentUserId, liveMessagesQuery.data, localFallbackMessages, localMessagesQuery.data]);
  const showTypingIndicator = Boolean(profile) && messages.length > 0 && isTyping;
  const useCompactCallLayout = windowHeight < 380;
  const useCompactComposerLayout = Platform.OS === "web" && windowHeight < 700;

  const startCall = useCallback((type: "voice" | "video") => {
    setIsMicMuted(false);
    setIsCameraOff(false);
    setActiveCall(type);
  }, []);

  const endCall = useCallback(() => {
    setActiveCall(null);
    setIsMicMuted(false);
    setIsCameraOff(false);
  }, []);

  useEffect(() => {
    if (!resolvedUserId || !preferencesQuery.data) {
      return;
    }

    setIsBlocked((preferencesQuery.data.blockedProfileIds ?? []).some((id) => isSameLiveUserId(id, resolvedUserId)));
  }, [preferencesQuery.data, resolvedUserId]);

  useEffect(() => {
    setInputText(initialDraft ?? "");
    setChatNotice(null);
    setShowTranslations(false);
    setActiveCall(null);
    setIsMicMuted(false);
    setIsCameraOff(false);
    setShowChatActions(false);
    setIsBlocked(false);
  }, [initialDraft, providerContextId, resolvedUserId, sharedId, sharedEventId]);

  useEffect(() => () => {
    if (chatNoticeTimeoutRef.current) {
      clearTimeout(chatNoticeTimeoutRef.current);
    }
  }, []);

  const handleSend = useCallback(async () => {
    if (!inputText.trim()) return;
    if (!hasRecipient) {
      showChatNotice("Choose a person before sending a message");
      return;
    }
    if (isBlocked) {
      showChatNotice("Unblock this user before sending a message");
      return;
    }

    const draftText = inputText.trim();
    Animated.sequence([
      Animated.timing(sendScale, { toValue: 0.8, duration: 60, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(sendScale, { toValue: 1, duration: 60, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
    if (dataSourceMode === "live") {
      try {
        const sentMessage = await sendLiveMessage({
          recipientId: liveRecipientId,
          text: draftText,
          sharedServiceId: sharedId,
          sharedEventId,
          senderId: liveCurrentUserId,
        });
        queryClient.setQueryData<LiveMessage[]>(queryKeys.messages.thread(liveCurrentUserId, liveRecipientId), (previous = []) => [...previous, sentMessage]);
      } catch (error) {
        showChatNotice(error instanceof Error ? error.message : "Live message failed. Draft is still here.");
        return;
      }
    } else {
      const localMessage = createLocalMessage(draftText, "text", { sharedServiceId: sharedId, sharedEventId });
      const localThreadKey = queryKeys.messages.localThread(liveCurrentUserId, liveRecipientId);
      const previousMessages = queryClient.getQueryData<ChatMessage[]>(localThreadKey) ?? localFallbackMessages;
      queryClient.setQueryData<ChatMessage[]>(localThreadKey, (previous = localFallbackMessages) => [...previous, localMessage]);
      try {
        await appendLocalChatMessage(liveCurrentUserId, liveRecipientId, localMessage, localFallbackMessages);
      } catch {
        queryClient.setQueryData<ChatMessage[]>(localThreadKey, previousMessages);
        showChatNotice("Could not save message locally. Draft is still here.");
        return;
      }
    }

    setInputText("");
    setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 50);
  }, [dataSourceMode, hasRecipient, inputText, isBlocked, liveCurrentUserId, liveRecipientId, localFallbackMessages, queryClient, sendScale, sharedEventId, sharedId, showChatNotice]);

  const appendDraftAttachment = useCallback(async (type: "image" | "voice", text: string, mediaUri?: string) => {
    if (!hasRecipient) {
      showChatNotice("Choose a person before sending a message");
      return false;
    }
    if (isBlocked) {
      showChatNotice("Unblock this user before sending a message");
      return false;
    }

    if (dataSourceMode === "live") {
      try {
        const sentMessage = await sendLiveMessage({
          recipientId: liveRecipientId,
          text,
          sharedServiceId: sharedId,
          sharedEventId,
          senderId: liveCurrentUserId,
          type,
          mediaUri,
        });
        queryClient.setQueryData<LiveMessage[]>(queryKeys.messages.thread(liveCurrentUserId, liveRecipientId), (previous = []) => [...previous, sentMessage]);
      } catch (error) {
        showChatNotice(error instanceof Error ? error.message : type === "image" ? "Image attachment failed" : "Voice message failed");
        return false;
      }
    } else {
      const localMessage = createLocalMessage(text, type, { sharedServiceId: sharedId, sharedEventId }, mediaUri);
      const localThreadKey = queryKeys.messages.localThread(liveCurrentUserId, liveRecipientId);
      const previousMessages = queryClient.getQueryData<ChatMessage[]>(localThreadKey) ?? localFallbackMessages;
      queryClient.setQueryData<ChatMessage[]>(localThreadKey, (previous = localFallbackMessages) => [...previous, localMessage]);
      try {
        await appendLocalChatMessage(liveCurrentUserId, liveRecipientId, localMessage, localFallbackMessages);
      } catch {
        queryClient.setQueryData<ChatMessage[]>(localThreadKey, previousMessages);
        showChatNotice(type === "image" ? "Could not save image locally" : "Could not save voice message locally");
        return false;
      }
    }
    setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 50);
    return true;
  }, [dataSourceMode, hasRecipient, isBlocked, liveCurrentUserId, liveRecipientId, localFallbackMessages, queryClient, sharedEventId, sharedId, showChatNotice]);

  const handleImageAttachment = useCallback(async () => {
    if (!hasRecipient) {
      showChatNotice("Choose a person before sending a message");
      return;
    }
    if (isBlocked) {
      showChatNotice("Unblock this user before sending a message");
      return;
    }

    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.82,
        allowsEditing: false,
      });
      if (result.canceled || !result.assets[0]?.uri) {
        showChatNotice("No image selected");
        return;
      }
      const didAttach = await appendDraftAttachment("image", "Shared an image", result.assets[0].uri);
      if (didAttach) {
        showChatNotice("Image attached to conversation");
      }
    } catch {
      const didAttach = await appendDraftAttachment("image", "Shared an image");
      if (didAttach) {
        showChatNotice("Image attachment added");
      }
    }
  }, [appendDraftAttachment, hasRecipient, isBlocked, showChatNotice]);

  const handleVoiceAttachment = useCallback(async () => {
    const didAttach = await appendDraftAttachment("voice", "Voice message - 0:12");
    if (didAttach) {
      showChatNotice("Voice message added");
    }
  }, [appendDraftAttachment, showChatNotice]);

  const renderMessage = useCallback(({ item, index }: { item: ChatMessage; index: number }) => {
    const isMe = item.senderId === "me";
    const prevMsg = index > 0 ? messages[index - 1] : null;
    const showDate = !prevMsg || prevMsg.timestamp !== item.timestamp;
    const isConsecutive = prevMsg && prevMsg.senderId === item.senderId && !showDate;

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
              <View style={[styles.voiceAttachment, { backgroundColor: isMe ? "rgba(255,255,255,0.14)" : colors.secondary }]}>
                <Mic size={16} color={isMe ? colors.primaryButtonText : colors.primary} />
                <View style={styles.voiceBars}>
                  {[0, 1, 2, 3, 4].map((bar) => (
                    <View key={bar} style={[styles.voiceBar, { height: 8 + (bar % 3) * 5, backgroundColor: isMe ? colors.primaryButtonText : colors.primary }]} />
                  ))}
                </View>
                <Text style={[styles.voiceLabel, isMe ? { color: colors.primaryButtonText } : { color: colors.foreground }]}>{item.text}</Text>
              </View>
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
  }, [avatarUri, messages, colors, showTranslations]);

  if (!hasRecipient) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen
          options={{
            title: "Chat",
            headerStyle: { backgroundColor: colors.background },
            headerTintColor: colors.foreground,
            headerShadowVisible: false,
          }}
        />
        <View style={styles.emptyChatState}>
          <View style={[styles.emptyChatIcon, { backgroundColor: colors.secondary }]}>
            <UserRound size={30} color={colors.primary} />
          </View>
          <Text style={[styles.emptyChatTitle, { color: colors.foreground }]}>Choose a conversation</Text>
          <Text style={[styles.emptyChatText, { color: colors.mutedForeground }]}>
            Open a match, provider, event organizer, or message request before sending a chat message.
          </Text>
          <TouchableOpacity testID="chat-empty-open-messages" style={[styles.emptyChatButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => router.replace("/messages")}>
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
            <TouchableOpacity testID="chat-start-voice-call" style={[styles.headerActionBtn, { backgroundColor: colors.secondary }]} activeOpacity={0.7} accessibilityLabel="Start voice call" onPress={() => startCall("voice")}>
              <Phone size={17} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity testID="chat-start-video-call" style={[styles.headerActionBtn, { backgroundColor: colors.secondary }]} activeOpacity={0.7} accessibilityLabel="Start video call" onPress={() => startCall("video")}>
              <Video size={17} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity testID="chat-open-actions" style={[styles.headerActionBtn, { backgroundColor: colors.secondary }]} activeOpacity={0.7} accessibilityLabel="Open chat options" onPress={() => setShowChatActions((value) => !value)}>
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
          <TouchableOpacity testID="chat-action-view-profile" style={styles.chatActionRow} activeOpacity={0.75} onPress={() => {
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
          <TouchableOpacity testID="chat-action-report" style={styles.chatActionRow} activeOpacity={0.75} onPress={() => {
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
          <TouchableOpacity testID="chat-action-block" style={styles.chatActionRow} activeOpacity={0.75} onPress={() => {
            const nextBlocked = !isBlocked;
            const previousBlocked = isBlocked;
            setIsBlocked(nextBlocked);
            setShowChatActions(false);
            showChatNotice(nextBlocked ? "User blocked" : "User unblocked");
            if (dataSourceMode === "live" && resolvedUserId) {
              const currentBlockedIds = preferencesQuery.data?.blockedProfileIds ?? [];
              const targetBlockedId = toLiveUserId(resolvedUserId);
              const nextBlockedIds = nextBlocked
                ? [...currentBlockedIds, targetBlockedId].filter((id, index, all) => all.findIndex((candidate) => isSameLiveUserId(candidate, id)) === index)
                : currentBlockedIds.filter((id) => !isSameLiveUserId(id, targetBlockedId));
              preferencesMutation.mutate(
                { blockedProfileIds: nextBlockedIds },
                { onError: () => setIsBlocked(previousBlocked) },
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
                  showChatNotice("Could not save block setting locally");
                });
            }
          }}>
            <Ban size={16} color={colors.destructive} />
            <Text style={[styles.chatActionText, { color: colors.destructive }]}>{isBlocked ? (isServiceConversation ? "Unblock provider" : "Unblock user") : (isServiceConversation ? "Block provider" : "Block user")}</Text>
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
              ? isCameraOff
                ? "Video call connecting with camera off"
                : "Video call connecting..."
              : isMicMuted
                ? "Voice call connecting while muted"
                : "Voice call connecting..."}
          </Text>
          <View style={[styles.callControls, useCompactCallLayout && styles.callControlsCompact]}>
            <TouchableOpacity
              testID="chat-call-toggle-mic"
              style={[styles.callControlButton, useCompactCallLayout && styles.callControlButtonCompact, { backgroundColor: isMicMuted ? colors.destructive : colors.secondary }]}
              activeOpacity={0.75}
              accessibilityLabel={isMicMuted ? "Unmute microphone" : "Mute microphone"}
              onPress={() => {
                setIsMicMuted((value) => {
                  const nextValue = !value;
                  showChatNotice(nextValue ? "Microphone muted" : "Microphone on");
                  return nextValue;
                });
              }}
            >
              {isMicMuted ? <MicOff size={20} color={colors.primaryButtonText} /> : <Mic size={20} color={colors.primary} />}
            </TouchableOpacity>
            {activeCall === "video" ? (
              <TouchableOpacity
                testID="chat-call-toggle-camera"
                style={[styles.callControlButton, useCompactCallLayout && styles.callControlButtonCompact, { backgroundColor: isCameraOff ? colors.destructive : colors.secondary }]}
                activeOpacity={0.75}
                accessibilityLabel={isCameraOff ? "Turn camera on" : "Turn camera off"}
                onPress={() => {
                  setIsCameraOff((value) => {
                    const nextValue = !value;
                    showChatNotice(nextValue ? "Camera off" : "Camera on");
                    return nextValue;
                  });
                }}
              >
                {isCameraOff ? <VideoOff size={20} color={colors.primaryButtonText} /> : <Video size={20} color={colors.primary} />}
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity testID="chat-end-call" style={[styles.callEndButton, useCompactCallLayout && styles.callEndButtonCompact, { backgroundColor: colors.destructive }]} activeOpacity={0.75} accessibilityLabel="End call" onPress={endCall}>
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
          style={[styles.translateBtn, { backgroundColor: showTranslations ? colors.accent : colors.accent + "14" }]}
          activeOpacity={0.7}
          accessibilityLabel={showTranslations ? "Hide chat translations" : "Show chat translations"}
          onPress={() => {
            setShowTranslations((value) => !value);
            showChatNotice(showTranslations ? "Translations hidden" : "Translations shown");
          }}
        >
          <Languages size={14} color={showTranslations ? colors.primaryButtonText : colors.accent} />
        </TouchableOpacity>
      </View>

      {sharedName ? (
        <SharedContextBanner
          name={sharedName}
          image={sharedImage}
          label="Shared service"
          meta="Tap to view service profile"
          icon={Sparkles}
          testID="chat-shared-service-open"
          onOpen={sharedId ? () => router.push({ pathname: "/service-profile", params: { providerId: sharedId } }) : undefined}
        />
      ) : null}
      {sharedEventName ? (
        <SharedContextBanner
          name={sharedEventName}
          image={sharedEventImage}
          label="Shared event"
          meta="Tap to view event details"
          icon={Calendar}
          testID="chat-shared-event-open"
          onOpen={sharedEventId ? () => router.push({ pathname: "/event-detail", params: { eventId: sharedEventId } }) : undefined}
        />
      ) : null}
      {chatNotice && (
        <View style={[styles.chatNotice, { backgroundColor: colors.primary }]}>
          <Text style={[styles.chatNoticeText, { color: colors.primaryButtonText }]}>{chatNotice}</Text>
        </View>
      )}
      {isBlocked ? (
        <View testID="chat-blocked-banner" style={[styles.blockedBanner, { backgroundColor: colors.destructive + "12", borderColor: colors.destructive + "33" }]}>
          <Ban size={13} color={colors.destructive} />
          <Text style={[styles.blockedBannerText, { color: colors.destructive }]}>You blocked this user. Unblock from chat options to send messages.</Text>
        </View>
      ) : null}

      {profile && (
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
        <FlatList ref={flatListRef} data={messages} renderItem={renderMessage} keyExtractor={(item) => item.id} contentContainerStyle={styles.messagesList} showsVerticalScrollIndicator={false} inverted={false}
          ListHeaderComponent={profile ? <MatchBanner name={displayName} avatar={avatarUri} /> : null}
          ListFooterComponent={showTypingIndicator ? <TypingIndicator /> : null}
        />

        {!inputText.trim() && messages.length > 0 && messages.length < 6 && <QuickReplySuggestions onSelect={(text: string) => setInputText(text)} />}

        <View style={[styles.composerContainer, useCompactComposerLayout && styles.composerContainerCompact, { borderTopColor: colors.border, backgroundColor: colors.secondary }]}>
          <View style={styles.composerRow}>
            <TouchableOpacity testID="chat-attach-image" style={[styles.composerIcon, isBlocked && styles.disabledControl]} activeOpacity={0.6} accessibilityLabel="Attach image" disabled={isBlocked} onPress={handleImageAttachment}><ImagePlus size={21} color={colors.mutedForeground} /></TouchableOpacity>
            <TouchableOpacity testID="chat-insert-gift" style={[styles.composerIcon, isBlocked && styles.disabledControl]} activeOpacity={0.6} accessibilityLabel="Insert gift message" disabled={isBlocked} onPress={() => setInputText((text: string) => text || "I found something you might like.")}><Gift size={19} color={colors.warning} /></TouchableOpacity>
            <View style={[styles.inputWrapper, { backgroundColor: colors.card }]}>
              <TextInput testID="chat-message-input" style={[styles.textInput, { color: colors.foreground }, isBlocked && styles.disabledControl, WEB_TEXT_INPUT_RESET]} placeholder={isBlocked ? "Unblock this user to send messages" : "Type a message..."} placeholderTextColor={colors.mutedForeground} value={inputText} onChangeText={setInputText} editable={!isBlocked} multiline maxLength={2000} />
              <TouchableOpacity testID="chat-insert-smile" activeOpacity={0.6} accessibilityLabel="Insert smile" disabled={isBlocked} style={isBlocked && styles.disabledControl} onPress={() => setInputText((text: string) => `${text}${text ? " " : ""}:)`)}><Smile size={19} color={colors.mutedForeground} /></TouchableOpacity>
            </View>
            {inputText.trim() ? (
              <Animated.View style={{ transform: [{ scale: sendScale }] }}>
                <TouchableOpacity testID="chat-send-message" style={[styles.sendButton, { backgroundColor: colors.primary }, isBlocked && styles.disabledControl]} onPress={handleSend} activeOpacity={0.7} accessibilityLabel="Send message" disabled={isBlocked}>
                  <Send size={17} color={colors.primaryButtonText} />
                </TouchableOpacity>
              </Animated.View>
            ) : (
              <TouchableOpacity testID="chat-record-voice" style={[styles.micButton, { backgroundColor: colors.card }, isBlocked && styles.disabledControl]} activeOpacity={0.7} accessibilityLabel="Record voice message" disabled={isBlocked} onPress={handleVoiceAttachment}>
                <Mic size={19} color={colors.primary} />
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
  emptyChatButton: { borderRadius: 22, paddingHorizontal: 20, paddingVertical: 12, marginTop: 4 },
  emptyChatButtonText: { fontSize: 14, fontWeight: "900" as const },
  headerLeft: { flexDirection: "row", alignItems: "center" },
  headerUserInfo: { flexDirection: "row", alignItems: "center", gap: 10 },
  headerAvatarWrap: { position: "relative" },
  headerAvatar: { width: 36, height: 36, borderRadius: 18 },
  headerOnlineDot: { position: "absolute", bottom: 0, right: 0, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  headerName: { fontSize: 15, fontWeight: "700" as const },
  headerStatus: { fontSize: 11, fontWeight: "500" as const },
  headerActions: { flexDirection: "row", gap: 4 },
  headerActionBtn: { width: 32, height: 32, borderRadius: 16, justifyContent: "center", alignItems: "center" },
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
  callControlButton: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  callControlButtonCompact: { width: 42, height: 42, borderRadius: 21 },
  callEndButton: { width: 58, height: 58, borderRadius: 29, alignItems: "center", justifyContent: "center" },
  callEndButtonCompact: { width: 46, height: 46, borderRadius: 23 },
  safetyBanner: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 16, marginTop: 2, marginBottom: 4, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  safetyText: { fontSize: 11, flex: 1, fontWeight: "500" as const },
  translateBtn: { width: 28, height: 28, borderRadius: 14, justifyContent: "center", alignItems: "center" },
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
  bubble: { borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9, maxWidth: "100%" },
  bubbleMe: { borderBottomRightRadius: 6 },
  bubbleMeConsecutive: { borderTopRightRadius: 6 },
  bubbleOther: { borderBottomLeftRadius: 6 },
  bubbleOtherConsecutive: { borderTopLeftRadius: 6 },
  bubbleText: { fontSize: 14, lineHeight: 20 },
  attachmentBlock: { gap: 8 },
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
  quickReplySection: { paddingBottom: 6, borderTopWidth: StyleSheet.hairlineWidth },
  quickReplyHeader: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6 },
  quickReplyLabel: { fontSize: 11, fontWeight: "600" as const },
  quickReplyScroll: { paddingHorizontal: 12, gap: 6, paddingBottom: 4 },
  quickReplyChip: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 },
  quickReplyText: { fontSize: 12, fontWeight: "500" as const },
  composerContainer: { position: "relative", zIndex: 25, elevation: 25, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 70, borderTopWidth: StyleSheet.hairlineWidth },
  composerContainerCompact: { position: "absolute", left: 0, right: 0, bottom: 70, marginBottom: 0 },
  composerRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  composerIcon: { width: 38, height: 38, justifyContent: "center", alignItems: "center" },
  inputWrapper: { flex: 1, flexDirection: "row", alignItems: "flex-end", borderRadius: 24, paddingHorizontal: 16, paddingVertical: 10, gap: 8, minHeight: 44 },
  textInput: { flex: 1, fontSize: 14, maxHeight: 100, paddingTop: 0, paddingBottom: 0 },
  sendButton: { width: 38, height: 38, borderRadius: 19, justifyContent: "center", alignItems: "center" },
  micButton: { width: 38, height: 38, borderRadius: 19, justifyContent: "center", alignItems: "center" },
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
    sharedEventId: message.sharedEventId,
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
  shared?: Pick<ChatMessage, "sharedServiceId" | "sharedEventId">,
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
    sharedEventId: shared?.sharedEventId,
  };
}

import React, { useState, useCallback, useMemo } from "react";
import {
  View, Text, StyleSheet, FlatList, TextInput, TouchableOpacity, ScrollView, Platform, RefreshControl,
} from "react-native";
import { router } from "expo-router";
import { Search, PenSquare, MessageCircle, Sparkles, X } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { Image } from "expo-image";
import { useTheme } from "@/contexts/ThemeContext";
import { mockConversations, Conversation } from "@/mocks/conversations";
import ConversationItem from "@/components/ConversationItem";
import { useAppData } from "@/contexts/AppDataContext";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { fetchLiveConversations, fetchLiveMessageRequests } from "@/lib/api/social";
import { queryKeys } from "@/lib/api/queryKeys";
import { useQuery } from "@tanstack/react-query";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { openChat } from "@/lib/routing/chat";
import { LONG_LIST_PERFORMANCE_PROPS } from "@/lib/ui/listPerformance";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalMessageRequests } from "@/lib/messages/localRequests";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { fetchLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLocalUserPreferences } from "@/lib/settings/localPreferences";

export default function MessagesScreen() {
  const [searchQuery, setSearchQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const { dataSourceMode } = useAppAccess();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const messageRequestsQuery = useQuery({
    queryKey: queryKeys.messages.requests(liveCurrentUserId),
    queryFn: () => fetchLiveMessageRequests(liveCurrentUserId),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
  });
  const localMessageRequestsQuery = useQuery({
    queryKey: queryKeys.messages.localRequests(liveCurrentUserId),
    queryFn: () => fetchLocalMessageRequests(liveCurrentUserId),
    enabled: dataSourceMode !== "live",
    refetchOnMount: "always",
  });
  const preferencesQuery = useQuery<LiveUserPreference>({
    queryKey: queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode),
    queryFn: () => isLiveMode ? fetchLiveUserPreferences(liveCurrentUserId) : fetchLocalUserPreferences(liveCurrentUserId),
    enabled: !isLiveMode || (!isCurrentUserLoading && Boolean(liveCurrentUserId)),
    staleTime: 10_000,
  });
  const hiddenProfileIds = useMemo(() => preferencesQuery.data?.hiddenProfileIds ?? [], [preferencesQuery.data?.hiddenProfileIds]);
  const blockedProfileIds = useMemo(() => preferencesQuery.data?.blockedProfileIds ?? [], [preferencesQuery.data?.blockedProfileIds]);
  const isVisibleChatProfile = useCallback((profileId: string) => (
    !hiddenProfileIds.some((id) => isSameLiveUserId(id, profileId))
    && !blockedProfileIds.some((id) => isSameLiveUserId(id, profileId))
  ), [blockedProfileIds, hiddenProfileIds]);
  const liveConversationsQuery = useQuery({
    queryKey: queryKeys.messages.conversations(liveCurrentUserId),
    queryFn: () => fetchLiveConversations(liveCurrentUserId),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 10_000,
  });
  const requestCount = useMemo(() => {
    const canShowRequester = (requesterId: string) => {
      if (isSameLiveUserId(requesterId, currentUser.id) || isSameLiveUserId(requesterId, liveCurrentUserId)) {
        return true;
      }

      const profile = profiles.find((item) => isSameLiveUserId(item.id, requesterId));
      return isVisibleChatProfile(requesterId) && (!profile || isPublicProfile(profile));
    };

    if (dataSourceMode === "live") {
      return (messageRequestsQuery.data ?? []).filter((request) => canShowRequester(request.userId)).length;
    }

    return (localMessageRequestsQuery.data ?? []).filter((request) => canShowRequester(request.requesterId)).length;
  }, [currentUser.id, dataSourceMode, isVisibleChatProfile, liveCurrentUserId, localMessageRequestsQuery.data, messageRequestsQuery.data, profiles]);
  const chatProfiles = useMemo(
    () => profiles.filter((profile) => !isSameLiveUserId(profile.id, currentUser.id) && isVisibleChatProfile(profile.id) && isPublicProfile(profile)),
    [currentUser.id, isVisibleChatProfile, profiles]
  );

  const newMatches = useMemo(
    () => chatProfiles.slice(0, 5).map((profile) => ({
      id: profile.id,
      name: profile.name.split(" ")[0] ?? profile.name,
      avatar: profile.avatar,
      online: profile.online,
      isNew: true,
      compatibility: profile.compatibility,
    })),
    [chatProfiles]
  );

  const conversations = useMemo(
    () => dataSourceMode === "live" ? (liveConversationsQuery.data ?? []) : mockConversations,
    [dataSourceMode, liveConversationsQuery.data],
  );
  const visibleConversations = useMemo(
    () => conversations.filter((conversation) => {
      const profile = profiles.find((item) => isSameLiveUserId(item.id, conversation.userId));
      return isVisibleChatProfile(conversation.userId) && (!profile || isPublicProfile(profile));
    }),
    [conversations, isVisibleChatProfile, profiles],
  );
  const filteredConversations = searchQuery
    ? visibleConversations.filter((c) => c.userName.toLowerCase().includes(searchQuery.toLowerCase()))
    : visibleConversations;
  const normalizedSearchQuery = searchQuery.trim();
  const emptyTitle = liveConversationsQuery.isLoading
    ? "Loading conversations..."
    : liveConversationsQuery.isError
      ? "Could not load conversations"
      : normalizedSearchQuery
        ? "No matching conversations"
        : "No conversations yet";
  const emptySubtitle = liveConversationsQuery.isLoading || liveConversationsQuery.isError
    ? null
    : normalizedSearchQuery
      ? `No chats match "${normalizedSearchQuery}".`
      : "Match with someone to start chatting";

  const renderItem = useCallback(({ item, index }: { item: Conversation; index: number }) => (
    <ConversationItem conversation={item} index={index} onPress={() => openChat({ userId: item.userId, userName: item.userName })} />
  ), []);

  const keyExtractor = useCallback((item: Conversation) => item.id, []);
  const renderSeparator = useCallback(() => <View style={[styles.separator, { backgroundColor: colors.border }]} />, [colors]);
  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    if (isLiveMode) {
      void Promise.all([liveConversationsQuery.refetch(), messageRequestsQuery.refetch()]).finally(() => setRefreshing(false));
      return;
    }

    void localMessageRequestsQuery.refetch().finally(() => setRefreshing(false));
  }, [isLiveMode, liveConversationsQuery, localMessageRequestsQuery, messageRequestsQuery]);

  const ListHeader = useCallback(() => (
    <View>
      <View style={styles.matchesSection}>
        <View style={styles.matchesHeader}>
          <Sparkles size={14} color={colors.accent} />
          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>New Matches</Text>
          <View style={[styles.matchCountPill, { backgroundColor: colors.accent + "18" }]}>
            <Text style={[styles.matchCountText, { color: colors.accent }]}>{newMatches.length}</Text>
          </View>
        </View>
        {newMatches.length > 0 ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.matchesScroll}>
          {newMatches.map((match) => (
            <TouchableOpacity
              key={match.id}
              testID={`message-new-match-${match.id}`}
              accessibilityRole="button"
              accessibilityLabel={`Open chat with ${match.name}`}
              style={styles.matchItem}
              activeOpacity={0.7}
              onPress={() => openChat({ userId: match.id, userName: match.name })}
            >
              <View style={[styles.matchCardInner, { backgroundColor: colors.card }]}>
                <View style={[styles.matchRing, { borderColor: colors.accent }]}>
                  <Image source={{ uri: match.avatar }} style={[styles.matchAvatar, { backgroundColor: colors.secondary }]} contentFit="cover" transition={Platform.OS === "web" ? 0 : 200} />
                  {match.online && <View style={[styles.matchOnlineDot, { backgroundColor: colors.onlineGreen, borderColor: colors.card }]} />}
                </View>
                <Text style={[styles.matchName, { color: colors.foreground }]} numberOfLines={1}>{match.name}</Text>
                <Text style={[styles.matchCompat, { color: colors.accent }]}>{match.compatibility}%</Text>
              </View>
              {match.isNew && <View style={[styles.newDot, { backgroundColor: colors.accent, borderColor: colors.background }]} />}
            </TouchableOpacity>
          ))}
        </ScrollView> : <Text style={[styles.emptyMatchesText, { color: colors.mutedForeground }]}>New matches will appear here.</Text>}
      </View>
      <View style={styles.conversationsHeader}>
        <Text style={[styles.conversationsLabel, { color: colors.foreground }]}>Messages</Text>
        <TouchableOpacity testID="messages-requests-link" accessibilityRole="button" accessibilityLabel="Open message requests" style={styles.requestsLinkButton} activeOpacity={0.7} onPress={() => router.push("/message-requests")}><Text style={[styles.requestsLink, { color: colors.accent }]}>Requests ({requestCount})</Text></TouchableOpacity>
      </View>
    </View>
  ), [colors, newMatches, requestCount]);

  if (isLiveMode && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="chat" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  function HeaderContent() {
    return (
      <>
        <View style={styles.headerLeft}>
          <AppBrandBadge />
        </View>
        <View style={styles.headerCenter}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Messages</Text>
          <Text style={[styles.headerSubtitle, { color: colors.mutedForeground }]}>Chats and matches</Text>
        </View>
        <TouchableOpacity
          testID="messages-new-chat"
          accessibilityRole="button"
          accessibilityLabel="Start a new chat"
          style={[styles.newChatButton, { backgroundColor: colors.secondary }]}
          activeOpacity={0.7}
          onPress={() => router.push({ pathname: "/search", params: { filter: "accounts" } })}
        >
          <PenSquare size={17} color={colors.primary} />
        </TouchableOpacity>
      </>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {Platform.OS === "web" ? (
        <View style={[styles.customHeader, { paddingTop: insets.top + 4, backgroundColor: colors.glass }]}>
          <HeaderContent />
        </View>
      ) : (
        <BlurView tint={colors.blurTint} intensity={60} style={[styles.customHeader, { paddingTop: insets.top + 4 }]}>
          <HeaderContent />
        </BlurView>
      )}
      <View style={styles.searchContainer}>
        <View style={[styles.searchBar, { backgroundColor: colors.card }]}>
          <Search size={17} color={colors.mutedForeground} />
            <TextInput testID="messages-search-input" accessibilityLabel="Search conversations" style={[styles.searchInput, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]} placeholder="Search conversations..." placeholderTextColor={colors.mutedForeground} value={searchQuery} onChangeText={setSearchQuery} maxLength={120} />
          {searchQuery.length > 0 && <TouchableOpacity testID="messages-clear-search" accessibilityRole="button" accessibilityLabel="Clear message search" onPress={() => setSearchQuery("")} activeOpacity={0.6}><X size={16} color={colors.mutedForeground} /></TouchableOpacity>}
        </View>
      </View>
      <FlatList {...LONG_LIST_PERFORMANCE_PROPS} data={filteredConversations} renderItem={renderItem} keyExtractor={keyExtractor} ItemSeparatorComponent={renderSeparator} ListHeaderComponent={ListHeader} showsVerticalScrollIndicator={false} contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.accent} colors={[colors.accent]} progressBackgroundColor={colors.card} />}
        ListEmptyComponent={<View style={styles.emptyState}><MessageCircle size={40} color={colors.border} /><Text style={[styles.emptyTitle, { color: colors.foreground }]}>{emptyTitle}</Text>{emptySubtitle ? <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>{emptySubtitle}</Text> : null}</View>}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  customHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 6, zIndex: 10 },
  headerContent: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  headerLeft: { flexDirection: "row", alignItems: "center" },
  headerCenter: { flex: 1, alignItems: "center", marginHorizontal: 12 },
  headerTitle: { fontSize: 17, fontWeight: "900" as const },
  headerSubtitle: { fontSize: 11, fontWeight: "700" as const, marginTop: 1 },
  newChatButton: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  searchContainer: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 6 },
  searchBar: { flexDirection: "row", alignItems: "center", borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10, gap: 8 },
  searchInput: { flex: 1, fontSize: 14, minHeight: 40 },
  matchesSection: { paddingTop: 6, paddingBottom: 10 },
  matchesHeader: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16, marginBottom: 10 },
  sectionLabel: { fontSize: 14, fontWeight: "700" as const, flex: 1 },
  matchCountPill: { borderRadius: 10, minWidth: 22, height: 22, justifyContent: "center", alignItems: "center", paddingHorizontal: 6 },
  matchCountText: { fontSize: 11, fontWeight: "700" as const },
  matchesScroll: { paddingHorizontal: 16, gap: 10 },
  emptyMatchesText: { paddingHorizontal: 16, paddingBottom: 4, fontSize: 12, fontWeight: "700" as const },
  matchItem: { alignItems: "center", position: "relative" },
  matchCardInner: { alignItems: "center", borderRadius: 18, paddingVertical: 10, paddingHorizontal: 12, minWidth: 76 },
  matchRing: { width: 52, height: 52, borderRadius: 26, borderWidth: 2, justifyContent: "center", alignItems: "center", padding: 2 },
  matchAvatar: { width: 42, height: 42, borderRadius: 21 },
  matchOnlineDot: { position: "absolute", bottom: 0, right: 0, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  matchName: { fontSize: 11, marginTop: 6, fontWeight: "600" as const, maxWidth: 60, textAlign: "center" as const },
  matchCompat: { fontSize: 10, fontWeight: "700" as const, marginTop: 2 },
  newDot: { position: "absolute", top: 4, right: 4, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  conversationsHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6 },
  conversationsLabel: { fontSize: 14, fontWeight: "700" as const },
  requestsLinkButton: { minHeight: 40, justifyContent: "center", paddingHorizontal: 6 },
  requestsLink: { fontSize: 13, fontWeight: "600" as const },
  list: { paddingBottom: 100 },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 80 },
  emptyState: { alignItems: "center", paddingTop: 60, paddingHorizontal: 32 },
  emptyTitle: { fontSize: 18, fontWeight: "700" as const, marginTop: 16 },
  emptySubtitle: { fontSize: 14, textAlign: "center" as const, marginTop: 6 },
});

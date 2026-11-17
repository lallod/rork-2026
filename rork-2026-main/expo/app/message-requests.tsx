import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";
import { Stack } from "expo-router";
import { Check, MessageCircle, RefreshCw, Shield, X } from "lucide-react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import AppBottomNav from "@/components/AppBottomNav";
import HeaderBackButton from "@/components/HeaderBackButton";
import Avatar from "@/components/Avatar";
import { fetchLiveMessageRequests, updateLiveMessageRequest, type LiveMessageRequest } from "@/lib/api/social";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { openChat } from "@/lib/routing/chat";
import { fetchLocalMessageRequests, LocalMessageRequestError, resolveLocalMessageRequest, type LocalMessageRequest } from "@/lib/messages/localRequests";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { fetchLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLocalUserPreferences } from "@/lib/settings/localPreferences";
import { isProfileHiddenOrBlocked } from "@/lib/safety/profileVisibility";
import { useMessageAction } from "@/lib/messages/useMessageAction";

type VisibleMessageRequest = LocalMessageRequest;

export default function MessageRequestsScreen() {
  const { colors } = useTheme();
  const { dataSourceMode, authUserId } = useAppAccess();
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [pendingRequestId, setPendingRequestId] = useState<string | null>(null);
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const { begin: beginMessageAction, busy: isRequestActionPending } = useMessageAction(
    isLiveMode ? authUserId ?? "" : liveCurrentUserId, JSON.stringify([dataSourceMode, liveCurrentUserId]),
  );
  const localMessageRequestsKey = queryKeys.messages.localRequests(liveCurrentUserId);
  const localRequestsQuery = useQuery({
    queryKey: localMessageRequestsKey,
    queryFn: () => fetchLocalMessageRequests(liveCurrentUserId),
    enabled: !isLiveMode,
    retry: false,
    refetchOnMount: "always",
  });
  const liveRequestsQuery = useQuery({
    queryKey: queryKeys.messages.requests(liveCurrentUserId),
    queryFn: () => fetchLiveMessageRequests(liveCurrentUserId),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
  });
  const activeRequestsQuery = isLiveMode ? liveRequestsQuery : localRequestsQuery;
  const preferencesQuery = useQuery<LiveUserPreference>({
    queryKey: queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode),
    queryFn: () => isLiveMode ? fetchLiveUserPreferences(liveCurrentUserId) : fetchLocalUserPreferences(liveCurrentUserId),
    enabled: !isLiveMode || (!isCurrentUserLoading && Boolean(liveCurrentUserId)),
    staleTime: 10_000,
  });
  const hiddenProfileIds = useMemo(() => preferencesQuery.data?.hiddenProfileIds ?? [], [preferencesQuery.data?.hiddenProfileIds]);
  const blockedProfileIds = useMemo(() => preferencesQuery.data?.blockedProfileIds ?? [], [preferencesQuery.data?.blockedProfileIds]);
  const visibleRequests = useMemo<VisibleMessageRequest[]>(() => {
    const canShowRequester = (requesterId: string) => {
      if (isSameLiveUserId(requesterId, currentUser.id) || isSameLiveUserId(requesterId, liveCurrentUserId)) {
        return true;
      }

      if (isLiveMode) {
        return !isProfileHiddenOrBlocked(requesterId, hiddenProfileIds, blockedProfileIds);
      }

      const profile = profiles.find((item) => isSameLiveUserId(item.id, requesterId));
      return !isProfileHiddenOrBlocked(requesterId, hiddenProfileIds, blockedProfileIds)
        && Boolean(profile && isPublicProfile(profile));
    };

    if (isLiveMode) {
      if (!liveRequestsQuery.data) {
        return [];
      }

      return liveRequestsQuery.data
        .filter((request) => canShowRequester(request.userId))
        .map((request) => ({
          id: request.id,
          requesterId: request.userId,
          name: request.name,
          avatar: request.avatar,
          message: request.status === "accepted" ? "Request accepted. Finish opening your conversation." : request.message,
          time: formatRequestTime(request.createdAt),
          pendingAction: request.status === "accepted" ? "accept" as const : undefined,
        }));
    }

    return (localRequestsQuery.data ?? []).filter((request) => canShowRequester(request.requesterId));
  }, [blockedProfileIds, currentUser.id, hiddenProfileIds, isLiveMode, liveCurrentUserId, liveRequestsQuery.data, localRequestsQuery.data, profiles]);

  const removeRequest = async (request: VisibleMessageRequest, action: "accept" | "decline"): Promise<void> => {
    const attempt = beginMessageAction();
    if (!attempt) return;
    setActionNotice(null);
    setPendingRequestId(request.id);
    if (isLiveMode) {
      try {
        const updatedRequest = await updateLiveMessageRequest(request.id, action, liveCurrentUserId, request.requesterId, attempt.isCurrent);
        if (!attempt.isCurrent()) return;
        queryClient.setQueryData<LiveMessageRequest[]>(queryKeys.messages.requests(liveCurrentUserId), (previous = []) => previous.filter((item) => item.id !== request.id));
        if (action === "accept") {
          void queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations(liveCurrentUserId) });
          void queryClient.invalidateQueries({ queryKey: queryKeys.messages.thread(liveCurrentUserId, updatedRequest.userId) });
          openChat({ userId: updatedRequest.userId, userName: updatedRequest.name });
        }
      } catch {
        if (attempt.isCurrent()) {
          setActionNotice("Could not finish this request. It may already be saved. Try again.");
          void queryClient.invalidateQueries({ queryKey: queryKeys.messages.requests(liveCurrentUserId) });
          void queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations(liveCurrentUserId) });
        }
      } finally {
        if (attempt.isCurrent()) setPendingRequestId(null);
        attempt.finish();
      }
      return;
    }

    try {
      const nextRequests = await resolveLocalMessageRequest(liveCurrentUserId, request, action, attempt.isCurrent);
      if (!attempt.isCurrent()) return;
      queryClient.setQueryData<LocalMessageRequest[]>(localMessageRequestsKey, nextRequests);
      if (action === "accept") {
        const requesterId = toLiveUserId(request.requesterId);
        void queryClient.invalidateQueries({ queryKey: queryKeys.messages.localThread(liveCurrentUserId, requesterId) });
        void queryClient.invalidateQueries({ queryKey: ["message-conversations", "local", liveCurrentUserId] });
        openChat({ userId: request.requesterId, userName: request.name });
      }
    } catch (error) {
      if (attempt.isCurrent()) {
        setActionNotice(error instanceof LocalMessageRequestError ? error.message : "Could not finish this request. It may already be saved. Try again.");
        void queryClient.invalidateQueries({ queryKey: localMessageRequestsKey });
      }
    } finally {
      if (attempt.isCurrent()) setPendingRequestId(null);
      attempt.finish();
    }
  };

  if (isLiveMode && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="chat" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: "Message Requests", headerShown: true, headerLeft: () => <HeaderBackButton fallback="/messages" /> }} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Shield size={18} color={colors.primary} />
          <View style={styles.infoCopy}>
            <Text style={[styles.infoTitle, { color: colors.foreground }]}>Review before chatting</Text>
            <Text style={[styles.infoText, { color: colors.mutedForeground }]}>Accept requests you want in your inbox. Declined requests are removed from pending requests.</Text>
          </View>
        </View>

        {actionNotice ? (
          <View accessibilityLiveRegion="polite" style={[styles.noticeCard, { backgroundColor: colors.destructive + "12", borderColor: colors.destructive + "33" }]}>
            <Text style={[styles.noticeText, { color: colors.destructive }]}>{actionNotice}</Text>
          </View>
        ) : null}

        {activeRequestsQuery.isLoading ? (
          <View style={[styles.noticeCard, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }]}>
            <Text style={[styles.noticeText, { color: colors.mutedForeground }]}>Loading message requests...</Text>
          </View>
        ) : null}

        {activeRequestsQuery.isError ? (
          <View testID="message-requests-read-error" accessibilityLiveRegion="polite" style={[styles.noticeCard, { backgroundColor: colors.destructive + "12", borderColor: colors.destructive + "33" }]}>
            <Text style={[styles.noticeText, { color: colors.destructive }]}>{isLiveMode ? "Could not load message requests." : "Saved message requests could not be read. Nothing was deleted."}</Text>
            <TouchableOpacity testID="message-requests-retry" accessibilityRole="button" accessibilityLabel="Try again" disabled={activeRequestsQuery.isFetching} accessibilityState={{ disabled: activeRequestsQuery.isFetching, busy: activeRequestsQuery.isFetching }} style={styles.retryButton} onPress={() => { void activeRequestsQuery.refetch(); }}>
              <RefreshCw size={16} color={colors.destructive} />
              <Text style={[styles.noticeText, { color: colors.destructive }]}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {(activeRequestsQuery.isError ? [] : visibleRequests).map((request) => {
          const isCurrentRequestPending = isRequestActionPending && pendingRequestId === request.id;
          const declineDisabled = isRequestActionPending || request.pendingAction === "accept";
          const acceptDisabled = isRequestActionPending || !request.requesterId || request.pendingAction === "decline";
          return (
          <View key={request.id} testID={`message-request-card-${request.id}`} style={[styles.requestCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Avatar uri={request.avatar} name={request.name} style={[styles.avatar, { backgroundColor: colors.secondary }]} />
            <View style={styles.requestBody}>
              <View style={styles.requestTop}>
                <Text translate={false} style={[styles.name, { color: colors.foreground }]}>{request.name}</Text>
                <Text style={[styles.time, { color: colors.mutedForeground }]}>{request.time}</Text>
              </View>
              <Text translate={false} style={[styles.message, { color: colors.textSecondary }]} numberOfLines={2}>{request.message}</Text>
              <View style={styles.actionsRow}>
                <TouchableOpacity
                  testID={`message-request-decline-${request.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Decline request from ${request.name}`}
                  accessibilityState={{ disabled: declineDisabled, busy: isCurrentRequestPending }}
                  aria-disabled={declineDisabled}
                  style={[styles.secondaryButton, { backgroundColor: colors.secondary }, declineDisabled && styles.disabledButton]}
                  activeOpacity={0.75}
                  disabled={declineDisabled}
                  onPress={() => { void removeRequest(request, "decline"); }}
                >
                  <X size={15} color={colors.mutedForeground} />
                  <Text style={[styles.secondaryText, { color: colors.mutedForeground }]}>{isCurrentRequestPending ? "Updating..." : request.pendingAction === "decline" ? "Finish declining" : "Decline"}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID={`message-request-accept-${request.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Accept request from ${request.name}`}
                  accessibilityState={{ disabled: acceptDisabled, busy: isCurrentRequestPending }}
                  aria-disabled={acceptDisabled}
                  style={[styles.primaryButton, { backgroundColor: colors.primary }, acceptDisabled && styles.disabledButton]}
                  activeOpacity={0.75}
                  disabled={acceptDisabled}
                  onPress={() => { void removeRequest(request, "accept"); }}
                >
                  <Check size={15} color={colors.primaryButtonText} />
                  <Text style={[styles.primaryText, { color: colors.primaryButtonText }]}>{isCurrentRequestPending ? "Opening..." : request.pendingAction === "accept" ? "Finish accepting" : "Accept"}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
          );
        })}

        {visibleRequests.length === 0 && !activeRequestsQuery.isLoading && !activeRequestsQuery.isError && (
          <View testID="message-requests-empty" style={styles.emptyState}>
            <MessageCircle size={34} color={colors.border} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No pending requests</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>New requests will appear here.</Text>
          </View>
        )}
      </ScrollView>
      <AppBottomNav active="chat" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 112, gap: 12 },
  infoCard: { flexDirection: "row", gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 13 },
  infoCopy: { flex: 1 },
  infoTitle: { fontSize: 14, fontWeight: "900" as const },
  infoText: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  noticeCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10 },
  noticeText: { fontSize: 12, fontWeight: "900" as const },
  retryButton: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" },
  requestCard: { flexDirection: "row", gap: 11, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 12 },
  avatar: { width: 48, height: 48, borderRadius: 18 },
  requestBody: { flex: 1 },
  requestTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  name: { fontSize: 14, fontWeight: "900" as const, maxWidth: "70%" },
  time: { fontSize: 11, fontWeight: "700" as const },
  message: { fontSize: 13, lineHeight: 18, marginTop: 5 },
  actionsRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  secondaryButton: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 8, paddingVertical: 9 },
  primaryButton: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 8, paddingVertical: 9 },
  disabledButton: { opacity: 0.55 },
  secondaryText: { fontSize: 12, fontWeight: "900" as const },
  primaryText: { fontSize: 12, fontWeight: "900" as const },
  emptyState: { alignItems: "center", paddingTop: 70, gap: 7 },
  emptyTitle: { fontSize: 16, fontWeight: "900" as const },
  emptyText: { fontSize: 13 },
});

function formatRequestTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "New";
  }

  const diffMs = Date.now() - date.getTime();
  const diffMinutes = Math.max(1, Math.round(diffMs / 60_000));
  if (diffMinutes < 60) {
    return `${diffMinutes}m ago`;
  }

  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours}h ago`;
  }

  return `${Math.round(diffHours / 24)}d ago`;
}

import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Stack } from "expo-router";
import { Image } from "expo-image";
import { Check, MessageCircle, Shield, X } from "lucide-react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import AppBottomNav from "@/components/AppBottomNav";
import { fetchLiveMessageRequests, updateLiveMessageRequest, type LiveMessageRequest } from "@/lib/api/social";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { openChat } from "@/lib/routing/chat";
import { type MockMessageRequest } from "@/mocks/messageRequests";
import { fetchLocalMessageRequests, saveLocalMessageRequests } from "@/lib/messages/localRequests";
import { appendLocalChatMessage } from "@/lib/messages/localThreads";
import type { ChatMessage } from "@/mocks/chatMessages";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";

type VisibleMessageRequest = MockMessageRequest & { requesterId: string };

export default function MessageRequestsScreen() {
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [pendingRequestId, setPendingRequestId] = useState<string | null>(null);
  const isRequestActionPending = pendingRequestId !== null;
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const localMessageRequestsKey = queryKeys.messages.localRequests(liveCurrentUserId);
  const localRequestsQuery = useQuery({
    queryKey: localMessageRequestsKey,
    queryFn: () => fetchLocalMessageRequests(liveCurrentUserId),
    enabled: !isLiveMode,
    refetchOnMount: "always",
  });
  const liveRequestsQuery = useQuery({
    queryKey: queryKeys.messages.requests(liveCurrentUserId),
    queryFn: () => fetchLiveMessageRequests(liveCurrentUserId),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
  });
  const visibleRequests = useMemo<VisibleMessageRequest[]>(() => {
    const canShowRequester = (requesterId: string) => {
      if (isSameLiveUserId(requesterId, currentUser.id) || isSameLiveUserId(requesterId, liveCurrentUserId)) {
        return true;
      }

      const profile = profiles.find((item) => isSameLiveUserId(item.id, requesterId));
      return !profile || isPublicProfile(profile);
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
          message: request.message,
          time: formatRequestTime(request.createdAt),
        }));
    }

    return (localRequestsQuery.data ?? []).filter((request) => canShowRequester(request.requesterId));
  }, [currentUser.id, isLiveMode, liveCurrentUserId, liveRequestsQuery.data, localRequestsQuery.data, profiles]);

  const requestActionMutation = useMutation({
    mutationFn: ({ requestId, action }: { requestId: string; action: "accept" | "decline" }) => {
      if (!liveCurrentUserId) {
        throw new Error("Missing current user");
      }

      return updateLiveMessageRequest(requestId, action, liveCurrentUserId);
    },
    onSuccess: (updatedRequest, variables) => {
      queryClient.setQueryData<LiveMessageRequest[]>(queryKeys.messages.requests(liveCurrentUserId), (previous = []) => previous.filter((item) => item.id !== variables.requestId));
      if (variables.action === "accept") {
        const requesterId = toLiveUserId(updatedRequest.userId);
        void queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations(liveCurrentUserId) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.messages.thread(liveCurrentUserId, requesterId) });
      }
    },
  });

  const removeRequest = async (request: VisibleMessageRequest, action: "accept" | "decline"): Promise<VisibleMessageRequest | null> => {
    if (pendingRequestId === request.id) {
      return null;
    }

    setActionNotice(null);
    setPendingRequestId(request.id);
    if (isLiveMode) {
      try {
        const updatedRequest = await requestActionMutation.mutateAsync({ requestId: request.id, action });
        return {
          id: updatedRequest.id,
          requesterId: updatedRequest.userId,
          name: updatedRequest.name,
          avatar: updatedRequest.avatar,
          message: updatedRequest.message,
          time: formatRequestTime(updatedRequest.createdAt),
        };
      } catch {
        setActionNotice("Could not update this request. Try again.");
        return null;
      } finally {
        setPendingRequestId(null);
      }
    }

    const previousRequests = queryClient.getQueryData<MockMessageRequest[]>(localMessageRequestsKey) ?? localRequestsQuery.data ?? [];
    const nextRequests = previousRequests.filter((item) => item.id !== request.id);
    queryClient.setQueryData<MockMessageRequest[]>(localMessageRequestsKey, nextRequests);
    try {
      if (action === "accept") {
        const requesterId = toLiveUserId(request.requesterId);
        const messages = await appendLocalChatMessage(
          liveCurrentUserId,
          requesterId,
          createLocalRequestMessage(request),
          [],
        );
        queryClient.setQueryData<ChatMessage[]>(queryKeys.messages.localThread(liveCurrentUserId, requesterId), messages);
      }
      await saveLocalMessageRequests(liveCurrentUserId, nextRequests);
      return request;
    } catch {
      queryClient.setQueryData<MockMessageRequest[]>(localMessageRequestsKey, previousRequests);
      setActionNotice("Could not update this request. Try again.");
      return null;
    } finally {
      setPendingRequestId(null);
    }
  };

  if (isLiveMode && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="chat" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: "Message Requests", headerShown: true }} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Shield size={18} color={colors.primary} />
          <View style={styles.infoCopy}>
            <Text style={[styles.infoTitle, { color: colors.foreground }]}>Review before chatting</Text>
            <Text style={[styles.infoText, { color: colors.mutedForeground }]}>Accept requests you want in your inbox. Declined requests are removed from pending requests.</Text>
          </View>
        </View>

        {actionNotice ? (
          <View style={[styles.noticeCard, { backgroundColor: colors.primary + "14", borderColor: colors.primary + "33" }]}>
            <Text style={[styles.noticeText, { color: colors.primary }]}>{actionNotice}</Text>
          </View>
        ) : null}

        {isLiveMode && liveRequestsQuery.isLoading ? (
          <View style={[styles.noticeCard, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }]}>
            <Text style={[styles.noticeText, { color: colors.mutedForeground }]}>Loading message requests...</Text>
          </View>
        ) : null}

        {isLiveMode && liveRequestsQuery.isError ? (
          <View style={[styles.noticeCard, { backgroundColor: colors.destructive + "12", borderColor: colors.destructive + "33" }]}>
            <Text style={[styles.noticeText, { color: colors.destructive }]}>Could not load message requests.</Text>
          </View>
        ) : null}

        {visibleRequests.map((request) => {
          const isCurrentRequestPending = pendingRequestId === request.id;
          return (
          <View key={request.id} testID={`message-request-card-${request.id}`} style={[styles.requestCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Image source={{ uri: request.avatar }} style={[styles.avatar, { backgroundColor: colors.secondary }]} contentFit="cover" />
            <View style={styles.requestBody}>
              <View style={styles.requestTop}>
                <Text style={[styles.name, { color: colors.foreground }]}>{request.name}</Text>
                <Text style={[styles.time, { color: colors.mutedForeground }]}>{request.time}</Text>
              </View>
              <Text style={[styles.message, { color: colors.textSecondary }]}>{request.message}</Text>
              <View style={styles.actionsRow}>
                <TouchableOpacity
                  testID={`message-request-decline-${request.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Decline request from ${request.name}`}
                  accessibilityState={{ disabled: isRequestActionPending, busy: isCurrentRequestPending }}
                  aria-disabled={isRequestActionPending}
                  style={[styles.secondaryButton, { backgroundColor: colors.secondary }, isRequestActionPending && styles.disabledButton]}
                  activeOpacity={0.75}
                  disabled={isRequestActionPending}
                  onPress={() => { void removeRequest(request, "decline"); }}
                >
                  <X size={15} color={colors.mutedForeground} />
                  <Text style={[styles.secondaryText, { color: colors.mutedForeground }]}>{isCurrentRequestPending ? "Updating..." : "Decline"}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID={`message-request-accept-${request.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Accept request from ${request.name}`}
                  accessibilityState={{ disabled: isRequestActionPending || !request.requesterId, busy: isCurrentRequestPending }}
                  aria-disabled={isRequestActionPending || !request.requesterId}
                  style={[styles.primaryButton, { backgroundColor: colors.primary }, isRequestActionPending && styles.disabledButton]}
                  activeOpacity={0.75}
                  disabled={isRequestActionPending || !request.requesterId}
                  onPress={async () => {
                    const updatedRequest = await removeRequest(request, "accept");
                    if (updatedRequest?.requesterId) {
                      openChat({ userId: updatedRequest.requesterId, userName: updatedRequest.name });
                    }
                  }}
                >
                  <Check size={15} color={colors.primaryButtonText} />
                  <Text style={[styles.primaryText, { color: colors.primaryButtonText }]}>{isCurrentRequestPending ? "Opening..." : "Accept"}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
          );
        })}

        {visibleRequests.length === 0 && !(isLiveMode && (liveRequestsQuery.isLoading || liveRequestsQuery.isError)) && (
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

function createLocalRequestMessage(request: MockMessageRequest): ChatMessage {
  return {
    id: `accepted-${request.id}`,
    senderId: toLiveUserId(request.requesterId),
    text: request.message,
    timestamp: formatAcceptedRequestTime(new Date()),
    read: false,
    type: "text",
  };
}

function formatAcceptedRequestTime(date: Date) {
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 112, gap: 12 },
  infoCard: { flexDirection: "row", gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 13 },
  infoCopy: { flex: 1 },
  infoTitle: { fontSize: 14, fontWeight: "900" as const },
  infoText: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  noticeCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10 },
  noticeText: { fontSize: 12, fontWeight: "900" as const },
  requestCard: { flexDirection: "row", gap: 11, borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 12 },
  avatar: { width: 48, height: 48, borderRadius: 18 },
  requestBody: { flex: 1 },
  requestTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  name: { fontSize: 14, fontWeight: "900" as const },
  time: { fontSize: 11, fontWeight: "700" as const },
  message: { fontSize: 13, lineHeight: 18, marginTop: 5 },
  actionsRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  secondaryButton: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 15, paddingVertical: 9 },
  primaryButton: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 15, paddingVertical: 9 },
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

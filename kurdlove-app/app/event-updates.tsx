import React, { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, RefreshCw, Send } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";
import { LocalizedActivityIndicator as ActivityIndicator, LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import { isEventHostId } from "@/lib/api/eventHosting";
import { fetchEventUpdates, sendEventUpdate, EventUpdateRejectedError, type EventUpdateCursor, type EventUpdateRequest } from "@/lib/api/eventUpdates";
import { publicationAttemptId } from "@/lib/api/publicationAttempt";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { formatAppDate } from "@/lib/i18n";

export default function EventUpdatesScreen() {
  const params = useLocalSearchParams<{ eventId?: string | string[] }>();
  const eventId = isEventHostId(params.eventId) ? params.eventId : "";
  const { authUserId, dataSourceMode } = useAppAccess();
  const { currentUser, isCurrentUserLoading, isCurrentUserError } = useAppData();
  const { colors } = useTheme(), { isRTL, language } = useLanguage(), { topInset, bottomInset } = useMobileLayout();
  const focused = useIsFocused(), userId = authUserId ?? "", client = useQueryClient();
  const enabled = Boolean(eventId && userId && focused && dataSourceMode === "live" && isSupabaseAuthEnabled()
    && !isCurrentUserLoading && !isCurrentUserError && toLiveUserId(currentUser.id) === userId);
  const account = useSettingsAccount(userId, JSON.stringify([eventId, userId, dataSourceMode, enabled]));
  const operation = useRef<typeof account | null>(null), attempts = useRef(new Map<string, string>());
  const [draft, setDraft] = useState({ owner: account, value: "" });
  const [pending, setPending] = useState<{ owner: typeof account; request: EventUpdateRequest } | null>(null);
  const [feedback, setFeedback] = useState<{ owner: typeof account; failed: boolean; count: number | null } | null>(null);
  const [, render] = useState(0);
  const value = draft.owner === account ? draft.value : "", retry = pending?.owner === account ? pending.request : null;
  const notice = feedback?.owner === account ? feedback : null, busy = operation.current === account;
  const query = useInfiniteQuery({ queryKey: queryKeys.events.updates(userId, eventId),
    queryFn: ({ pageParam }) => fetchEventUpdates(eventId, userId, pageParam), initialPageParam: null as EventUpdateCursor | null,
    getNextPageParam: page => page.nextCursor ?? undefined, enabled, retry: false, staleTime: 0, gcTime: 0,
    refetchOnMount: "always", refetchOnWindowFocus: true });
  const first = query.data?.pages[0];
  const ready = enabled && account.isCurrent() && query.isSuccess && (!query.isFetching || query.isFetchingNextPage)
    && first?.eventId === eventId && first.viewerId === userId;
  const host = first?.ownerId === userId;
  const seen = new Set<string>();
  const items = ready ? (query.data?.pages ?? []).flatMap(page => page.items).filter(item => {
    if (seen.has(item.updateId)) return false;
    seen.add(item.updateId); return true;
  }) : [];
  const refresh = async () => {
    if (!enabled || operation.current === account || !account.isCurrent()) return;
    await query.refetch({ cancelRefetch: false });
  };
  const send = async () => {
    if (!ready || !host || (!first.canSend && !retry) || operation.current === account || query.isFetching || !account.isCurrent()) return;
    const message = retry?.message ?? value.trim();
    if (!message || [...message].length > 1000) return;
    const signature = JSON.stringify([userId, eventId, message]);
    const request = retry ?? { id: publicationAttemptId(attempts.current, signature), message };
    operation.current = account; setPending({ owner: account, request }); setFeedback(null); render(n => n + 1);
    try {
      const receipt = await sendEventUpdate(eventId, userId, request);
      if (!account.isCurrent()) return;
      setPending(null); setDraft({ owner: account, value: "" });
      attempts.current.delete(signature);
      setFeedback({ owner: account, failed: false, count: receipt.recipientCount });
      await client.invalidateQueries({ queryKey: queryKeys.notifications.live(userId), refetchType: "none" });
      if (account.isCurrent()) await query.refetch({ cancelRefetch: false });
    } catch (error) {
      if (account.isCurrent()) {
        if (error instanceof EventUpdateRejectedError) setPending(null);
        setFeedback({ owner: account, failed: true, count: null });
      }
    } finally {
      if (operation.current === account) operation.current = null;
      if (account.isCurrent()) render(n => n + 1);
    }
  };
  const sendDisabled = busy || query.isFetching || (!first?.canSend && !retry) || !value.trim();
  return <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={[styles.screen, { backgroundColor: colors.background }]}>
    <Stack.Screen options={{ headerShown: false }} />
    <View style={[styles.header, isRTL && styles.reverse, { paddingTop: topInset + 8, borderColor: colors.border }]}>
      <TouchableOpacity testID="event-updates-back" accessibilityRole="button" accessibilityLabel="Back" style={styles.icon} onPress={() => goBackOrReplace("/my-events")}><BackIcon size={22} color={colors.foreground} /></TouchableOpacity>
      <Text style={[styles.title, styles.flex, { color: colors.foreground }]}>Event updates</Text>
      {enabled ? <TouchableOpacity testID="event-updates-refresh" accessibilityRole="button" accessibilityLabel="Refresh" accessibilityState={{ disabled: busy || query.isFetching }} disabled={busy || query.isFetching} style={styles.icon} onPress={() => { void refresh(); }}><RefreshCw size={20} color={colors.primary} /></TouchableOpacity> : null}
    </View>
    {notice ? <View style={[styles.feedback, { borderColor: notice.failed ? colors.destructive : colors.primary }]}>
      <Text accessibilityLiveRegion="polite" style={[styles.body, { color: notice.failed ? colors.destructive : colors.foreground }]}>{notice.failed ? retry ? "Delivery could not be confirmed. Retry the same update." : "Event update was not sent. Refresh and try again." : "Delivered in the app"}</Text>
      {notice.count !== null ? <Text testID="event-update-delivered" style={[styles.label, { color: colors.primary }]}>{notice.count}</Text> : null}
    </View> : null}
    {ready ? <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: bottomInset + 24 }]}>
      <Text translate={false} style={[styles.title, { color: colors.foreground }]}>{first.title}</Text>
      {host ? <View style={styles.form}>
        <View style={[styles.row, isRTL && styles.reverse]}><Text style={[styles.body, { color: colors.mutedForeground }]}>Eligible attendees</Text><Text testID="event-update-recipient-count" style={[styles.label, { color: colors.foreground }]}>{first.eligibleCount}</Text></View>
        <TextInput testID="event-update-message" accessibilityLabel="Organizer update" placeholder="Organizer update" multiline maxLength={1000} editable={!busy && !retry}
          value={value} onChangeText={next => { if (account.isCurrent() && !operation.current && !retry) setDraft({ owner: account, value: next }); }}
          style={[styles.input, { borderColor: colors.border, color: colors.foreground, textAlign: isRTL ? "right" : "left", writingDirection: isRTL ? "rtl" : "ltr" }]} />
        <Text translate={false} style={[styles.counter, { color: colors.mutedForeground }]}>{value.length} / 1000</Text>
        <TouchableOpacity testID="event-update-send" accessibilityRole="button" accessibilityLabel={retry ? "Retry update" : "Send event update"} accessibilityState={{ disabled: sendDisabled, busy }} disabled={sendDisabled} onPress={() => { void send(); }} style={[styles.action, isRTL && styles.reverse, { backgroundColor: colors.primary, opacity: sendDisabled ? 0.5 : 1 }]}>
          {busy ? <ActivityIndicator accessibilityLabel="Sending..." color={colors.primaryButtonText} /> : <Send size={18} color={colors.primaryButtonText} />}<Text style={[styles.label, { color: colors.primaryButtonText }]}>{busy ? "Sending..." : retry ? "Retry update" : "Send event update"}</Text>
        </TouchableOpacity>
        {!first.canSend && !retry ? <Text style={[styles.body, { color: colors.mutedForeground }]}>{first.eligibleCount ? "Sending is currently unavailable. Refresh to check again." : "No eligible attendees"}</Text> : null}
      </View> : null}
      <Text style={[styles.label, { color: colors.foreground }]}>{host ? "Sent updates" : "Organizer updates"}</Text>
      {items.length === 0 ? <View style={styles.empty}><Bell size={24} color={colors.mutedForeground} /><Text style={[styles.body, { color: colors.mutedForeground }]}>No event updates yet</Text></View> : items.map(item => <View key={item.id} testID={`event-update-${item.updateId}`} style={[styles.item, { borderColor: colors.border }]}>
        <Text translate={false} style={[styles.body, { color: colors.foreground }]}>{item.message}</Text>
        <Text translate={false} style={[styles.counter, { color: colors.mutedForeground }]}>{formatAppDate(item.createdAt, { dateStyle: "medium", timeStyle: "short" }, language)}</Text>
        {item.recipientCount !== null ? <View style={[styles.row, isRTL && styles.reverse]}><Text style={[styles.body, { color: colors.mutedForeground }]}>Delivered in the app</Text><Text style={[styles.label, { color: colors.foreground }]}>{item.recipientCount}</Text></View> : null}
      </View>)}
      {query.hasNextPage ? <TouchableOpacity testID="event-updates-more" accessibilityRole="button" accessibilityLabel="Load more" accessibilityState={{ disabled: busy || query.isFetching }} disabled={busy || query.isFetching} onPress={() => { if (account.isCurrent()) void query.fetchNextPage({ cancelRefetch: false }); }} style={[styles.action, { borderColor: colors.border, borderWidth: 1 }]}><Text style={[styles.label, { color: colors.primary }]}>{query.isFetchingNextPage ? "Loading..." : "Load more"}</Text></TouchableOpacity> : null}
    </ScrollView> : <View style={styles.empty}>
      {enabled && query.isFetching || isCurrentUserLoading ? <ActivityIndicator accessibilityLabel="Loading event updates" color={colors.primary} /> : <><Text style={[styles.body, { color: colors.foreground }]}>Event updates are unavailable.</Text>{enabled ? <TouchableOpacity testID="event-updates-retry" accessibilityRole="button" accessibilityLabel="Try again" onPress={() => { void refresh(); }} style={[styles.action, { borderColor: colors.border, borderWidth: 1 }]}><RefreshCw size={18} color={colors.primary} /><Text style={{ color: colors.primary }}>Try again</Text></TouchableOpacity> : null}</>}
    </View>}
  </KeyboardAvoidingView>;
}
const styles = StyleSheet.create({
  screen: { flex: 1 }, header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" }, title: { fontSize: 18, lineHeight: 26, fontWeight: "700" }, flex: { flex: 1, minWidth: 0 },
  content: { padding: 20, gap: 16, maxWidth: 640, width: "100%", alignSelf: "center" }, body: { fontSize: 14, lineHeight: 22 }, label: { fontSize: 15, lineHeight: 23, fontWeight: "600" },
  reverse: { flexDirection: "row-reverse" }, row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }, form: { gap: 10 }, input: { minHeight: 120, maxHeight: 220, padding: 12, borderWidth: 1, borderRadius: 16, fontSize: 16, lineHeight: 24, textAlignVertical: "top" },
  counter: { fontSize: 12, lineHeight: 18 }, item: { paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  action: { minHeight: 48, padding: 12, borderRadius: 999, flexDirection: "row", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "center" },
  empty: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24, gap: 16 }, feedback: { borderBottomWidth: 1, padding: 16, gap: 4 },
});

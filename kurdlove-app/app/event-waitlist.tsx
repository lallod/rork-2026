import React, { useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ListOrdered, LogOut, Plus, RefreshCw, X } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";
import { LocalizedActivityIndicator as ActivityIndicator, LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import { isEventHostId } from "@/lib/api/eventHosting";
import { fetchEventWaitlist, setEventWaitlist, EventWaitlistConflictError, type WaitlistAction, type WaitlistTarget, type WaitlistCursor } from "@/lib/api/eventWaitlist";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { formatAppDate } from "@/lib/i18n";

export default function EventWaitlistScreen() {
  const params = useLocalSearchParams<{ eventId?: string | string[] }>();
  const eventId = isEventHostId(params.eventId) ? params.eventId : "";
  const { authUserId, dataSourceMode } = useAppAccess();
  const { currentUser, isCurrentUserLoading, isCurrentUserError } = useAppData();
  const { colors } = useTheme(), { isRTL, language, t } = useLanguage(), { topInset, bottomInset } = useMobileLayout();
  const focused = useIsFocused(), userId = authUserId ?? "", client = useQueryClient();
  const enabled = Boolean(eventId && userId && focused && dataSourceMode === "live" && isSupabaseAuthEnabled()
    && !isCurrentUserLoading && !isCurrentUserError && toLiveUserId(currentUser.id) === userId);
  const account = useSettingsAccount(userId, JSON.stringify([eventId, userId, dataSourceMode, enabled]));
  const operation = useRef<{ account: typeof account; userId: string } | null>(null);
  const [feedback, setFeedback] = useState<{ account: typeof account; message: string; error: boolean } | null>(null);
  const [, render] = useState(0);
  const query = useInfiniteQuery({ queryKey: queryKeys.events.waitlist(userId, eventId),
    queryFn: ({ pageParam }) => fetchEventWaitlist(eventId, userId, pageParam),
    initialPageParam: null as WaitlistCursor | null, getNextPageParam: page => page.nextCursor ?? undefined,
    enabled, retry: false, staleTime: 0, gcTime: 0, refetchOnMount: "always", refetchOnWindowFocus: true });
  const first = query.data?.pages[0];
  const ready = enabled && account.isCurrent() && query.isSuccess && (!query.isFetching || query.isFetchingNextPage)
    && first?.eventId === eventId && first.viewerId === userId;
  const busy = operation.current?.account === account, notice = feedback?.account === account ? feedback : null;
  const host = first?.ownerId === userId;
  const seen = new Set<string>();
  const guests = ready ? (query.data?.pages ?? []).flatMap(page => page.guests).filter(guest => {
    if (seen.has(guest.userId)) return false;
    seen.add(guest.userId); return true;
  }) : [];
  const refresh = async () => {
    if (!enabled || operation.current?.account === account || !account.isCurrent()) return;
    setFeedback(null); await query.refetch({ cancelRefetch: false });
  };
  const change = async (target: WaitlistTarget, action: WaitlistAction) => {
    if (!ready || query.isFetching || operation.current?.account === account || notice?.error || !account.isCurrent()) return;
    const guest = guests.find(item => item.userId === target.userId);
    if (action === "join" && (!first.canJoin || target.userId !== userId)) return;
    if (action === "leave" && (first.own?.status !== "waitlisted" || target.userId !== userId)) return;
    if ((action === "admit" || action === "remove") && (!host || !guest || first.status !== "approved")) return;
    if (action === "admit" && (!first.open || !guest?.available || first.headId !== target.userId
      || (first.capacity !== null && first.going >= first.capacity))) return;
    const current = { account, userId: target.userId };
    operation.current = current; setFeedback(null); render(value => value + 1);
    try {
      await setEventWaitlist(eventId, userId, target, action);
      if (!account.isCurrent()) return;
      setFeedback({ account, error: false, message: action === "join" ? "You joined the waitlist" : action === "leave" ? "You left the waitlist" : action === "admit" ? "Guest added to attendees" : "Guest removed from waitlist" });
      await client.invalidateQueries({ queryKey: queryKeys.events.account(userId), refetchType: "none" });
      if (account.isCurrent()) await query.refetch({ cancelRefetch: false });
    } catch (error) {
      if (account.isCurrent()) setFeedback({ account, error: true, message: error instanceof EventWaitlistConflictError
        ? "Waitlist changed. Refresh and try again." : "Waitlist change could not be confirmed. Refresh before trying again." });
    } finally {
      if (operation.current === current) operation.current = null;
      if (account.isCurrent()) render(value => value + 1);
    }
  };
  const disabled = busy || query.isFetching || Boolean(notice?.error);
  return <View style={[styles.screen, { backgroundColor: colors.background }]}>
    <Stack.Screen options={{ headerShown: false }} />
    <View style={[styles.header, isRTL && styles.reverse, { paddingTop: topInset + 8, borderColor: colors.border }]}>
      <TouchableOpacity testID="event-waitlist-back" accessibilityRole="button" accessibilityLabel="Back" style={styles.icon} onPress={() => goBackOrReplace("/my-events")}><BackIcon size={22} color={colors.foreground} /></TouchableOpacity>
      <Text style={[styles.title, styles.flex, { color: colors.foreground }]}>Event waitlist</Text>
      {enabled ? <TouchableOpacity testID="event-waitlist-refresh" accessibilityRole="button" accessibilityLabel="Refresh" accessibilityState={{ disabled: busy || query.isFetching, busy: query.isFetching }} disabled={busy || query.isFetching} style={styles.icon} onPress={() => { void refresh(); }}><RefreshCw size={20} color={colors.primary} /></TouchableOpacity> : null}
    </View>
    {notice ? <View style={[styles.feedback, { borderColor: notice.error ? colors.destructive : colors.primary }]}><Text accessibilityLiveRegion="polite" style={[styles.body, { color: notice.error ? colors.destructive : colors.foreground }]}>{notice.message}</Text></View> : null}
    {ready ? <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomInset + 24 }]}>
      <Text translate={false} style={[styles.title, { color: colors.foreground }]}>{first.title}</Text>
      <View style={[styles.stats, isRTL && styles.reverse]}>
        <View style={styles.flex}><Text style={[styles.number, { color: colors.foreground }]}>{first.going}</Text><Text style={[styles.body, { color: colors.mutedForeground }]}>Going</Text></View>
        <View style={styles.flex}><Text testID="waitlist-count" style={[styles.number, { color: colors.primary }]}>{first.waiting}</Text><Text style={[styles.body, { color: colors.mutedForeground }]}>Waitlist</Text></View>
        <View style={styles.flex}><Text style={[styles.number, { color: colors.foreground }]}>{first.capacity === null ? "Unlimited" : Math.max(0, first.capacity - first.going)}</Text><Text style={[styles.body, { color: colors.mutedForeground }]}>Open spots</Text></View>
      </View>
      {!first.open ? <Text style={[styles.body, { color: colors.mutedForeground }]}>New waitlist places are closed.</Text> : null}
      {!host ? <>
        <Text style={[styles.label, { color: colors.foreground }]}>{first.own?.status === "waitlisted" ? "You are on the waitlist" : first.own?.status === "going" ? "Going" : "You are not on the waitlist"}</Text>
        {first.position !== null ? <View style={[styles.stats, isRTL && styles.reverse]}><Text style={[styles.body, { color: colors.mutedForeground }]}>Your position</Text><Text testID="waitlist-position" style={[styles.label, { color: colors.foreground }]}>{first.position}</Text></View> : null}
        {first.canJoin || first.own?.status === "waitlisted" ? <TouchableOpacity testID={first.own?.status === "waitlisted" ? "waitlist-leave" : "waitlist-join"} accessibilityRole="button" accessibilityLabel={first.own?.status === "waitlisted" ? "Leave waitlist" : "Join waitlist"} accessibilityState={{ disabled, busy }} disabled={disabled} onPress={() => { void change(first.own ?? { userId, createdAt: null, revision: 0 }, first.own?.status === "waitlisted" ? "leave" : "join"); }} style={[styles.action, isRTL && styles.reverse, { borderColor: colors.border, opacity: disabled ? 0.5 : 1 }]}>
          {busy ? <ActivityIndicator accessibilityLabel="Saving..." color={colors.primary} /> : first.own?.status === "waitlisted" ? <LogOut size={18} color={colors.primary} /> : <Plus size={18} color={colors.primary} />}
          <Text style={[styles.label, { color: colors.primary }]}>{busy ? "Saving..." : first.own?.status === "waitlisted" ? "Leave waitlist" : "Join waitlist"}</Text>
        </TouchableOpacity> : first.open && first.own?.status !== "going" ? <Text style={[styles.body, { color: colors.mutedForeground }]}>Places are available. RSVP from the event page.</Text> : null}
      </> : guests.length === 0 ? <View style={styles.empty}><ListOrdered size={26} color={colors.mutedForeground} /><Text style={[styles.body, { color: colors.mutedForeground }]}>No one is waiting</Text></View> : guests.map(guest => {
        const pending = busy && operation.current?.userId === guest.userId;
        const cannotAdmit = disabled || !first.open || !guest.available || first.headId !== guest.userId || (first.capacity !== null && first.going >= first.capacity);
        const cannotRemove = disabled || first.status !== "approved";
        return <View key={guest.userId} testID={`waitlist-guest-${guest.userId}`} style={[styles.guest, { borderColor: colors.border }]}>
          <Text translate={false} style={[styles.label, { color: colors.foreground }]}>{guest.name?.trim() || t("Member")}</Text>
          <Text translate={false} style={[styles.body, { color: colors.mutedForeground }]}>{formatAppDate(guest.joinedAt, { dateStyle: "medium", timeStyle: "short" }, language)}</Text>
          <TouchableOpacity testID={`waitlist-admit-${guest.userId}`} accessibilityRole="button" accessibilityLabel="Admit next guest" accessibilityState={{ disabled: cannotAdmit, busy: pending }} disabled={cannotAdmit} onPress={() => { void change(guest, "admit"); }} style={[styles.action, isRTL && styles.reverse, { borderColor: colors.border, opacity: cannotAdmit ? 0.5 : 1 }]}>
            {pending ? <ActivityIndicator accessibilityLabel="Saving..." color={colors.primary} /> : <Check size={18} color={colors.primary} />}<Text style={[styles.label, { color: colors.primary }]}>{pending ? "Saving..." : "Admit next guest"}</Text>
          </TouchableOpacity>
          <TouchableOpacity testID={`waitlist-remove-${guest.userId}`} accessibilityRole="button" accessibilityLabel="Remove from waitlist" accessibilityState={{ disabled: cannotRemove, busy: pending }} disabled={cannotRemove} onPress={() => { void change(guest, "remove"); }} style={[styles.action, isRTL && styles.reverse, { borderColor: colors.border, opacity: cannotRemove ? 0.5 : 1 }]}><X size={18} color={colors.destructive} /><Text style={[styles.label, { color: colors.destructive }]}>Remove from waitlist</Text></TouchableOpacity>
        </View>;
      })}
      {host && query.hasNextPage ? <TouchableOpacity testID="event-waitlist-more" accessibilityRole="button" accessibilityLabel="Load more" accessibilityState={{ disabled: busy || query.isFetching, busy: query.isFetchingNextPage }} disabled={busy || query.isFetching} onPress={() => { if (account.isCurrent()) void query.fetchNextPage({ cancelRefetch: false }); }} style={[styles.action, { borderColor: colors.border }]}><Text style={[styles.label, { color: colors.primary }]}>{query.isFetchingNextPage ? "Loading..." : "Load more"}</Text></TouchableOpacity> : null}
    </ScrollView> : <View style={styles.empty}>
      {enabled && query.isFetching || isCurrentUserLoading ? <ActivityIndicator accessibilityLabel="Loading waitlist" color={colors.primary} /> : <><Text style={[styles.body, { color: colors.foreground }]}>Waitlist is unavailable.</Text>{enabled ? <TouchableOpacity testID="event-waitlist-retry" accessibilityRole="button" accessibilityLabel="Try again" onPress={() => { void refresh(); }} style={[styles.action, { borderColor: colors.border }]}><RefreshCw size={18} color={colors.primary} /><Text style={{ color: colors.primary }}>Try again</Text></TouchableOpacity> : null}</>}
    </View>}
  </View>;
}
const styles = StyleSheet.create({
  screen: { flex: 1 }, header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" }, title: { fontSize: 18, lineHeight: 26, fontWeight: "700" }, flex: { flex: 1, minWidth: 0 },
  content: { padding: 20, gap: 16, maxWidth: 640, width: "100%", alignSelf: "center" }, body: { fontSize: 14, lineHeight: 22 }, label: { fontSize: 15, lineHeight: 23, fontWeight: "600" },
  stats: { flexDirection: "row", gap: 12, paddingVertical: 12 }, number: { fontSize: 18, lineHeight: 26, fontWeight: "700" }, reverse: { flexDirection: "row-reverse" },
  guest: { paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 }, action: { minHeight: 48, padding: 12, borderWidth: 1, borderRadius: 999, flexDirection: "row", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "center" },
  empty: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24, gap: 16 }, feedback: { borderBottomWidth: 1, padding: 16 },
});

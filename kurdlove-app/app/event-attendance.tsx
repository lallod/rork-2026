import React, { useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Check, RefreshCw, Undo2, Users } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";
import { LocalizedActivityIndicator as ActivityIndicator, LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import { fetchEventHostAttendance, isEventHostId, setEventGuestCheckin, EventAttendanceConflictError, type EventGuest } from "@/lib/api/eventHosting";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { formatAppDate } from "@/lib/i18n";

export default function EventAttendanceScreen() {
  const params = useLocalSearchParams<{ eventId?: string | string[] }>();
  const eventId = isEventHostId(params.eventId) ? params.eventId : "";
  const { authUserId, dataSourceMode } = useAppAccess();
  const { currentUser, isCurrentUserLoading, isCurrentUserError } = useAppData();
  const { colors } = useTheme();
  const { isRTL, language, t } = useLanguage();
  const { topInset, bottomInset } = useMobileLayout();
  const focused = useIsFocused(), userId = authUserId ?? "";
  const enabled = Boolean(eventId && userId && focused && dataSourceMode === "live" && isSupabaseAuthEnabled()
    && !isCurrentUserLoading && !isCurrentUserError && toLiveUserId(currentUser.id) === userId);
  const scope = JSON.stringify([eventId, userId, dataSourceMode, enabled]);
  const account = useSettingsAccount(userId, scope);
  const operation = useRef<{ account: typeof account; userId: string } | null>(null);
  const [feedback, setFeedback] = useState<{ account: typeof account; message: string; error: boolean } | null>(null);
  const [, render] = useState(0);
  const query = useInfiniteQuery({
    queryKey: queryKeys.events.host(userId, eventId), queryFn: ({ pageParam }) => fetchEventHostAttendance(eventId, userId, pageParam),
    initialPageParam: null as string | null, getNextPageParam: page => page.nextCursor ?? undefined,
    enabled, retry: false, staleTime: 0, gcTime: 0, refetchOnMount: "always", refetchOnWindowFocus: true,
  });
  const first = query.data?.pages[0];
  const ready = enabled && account.isCurrent() && query.isSuccess && (!query.isFetching || query.isFetchingNextPage)
    && first?.eventId === eventId && first.ownerId === userId;
  const busy = operation.current?.account === account;
  const notice = feedback?.account === account ? feedback : null;
  const seen = new Set<string>();
  const guests = ready ? (query.data?.pages ?? []).flatMap(page => page.guests).filter(guest => {
    if (seen.has(guest.userId)) return false;
    seen.add(guest.userId); return true;
  }) : [];
  const refresh = async () => {
    if (!enabled || operation.current?.account === account || !account.isCurrent()) return;
    setFeedback(null);
    await query.refetch({ cancelRefetch: false });
  };
  const change = async (guest: EventGuest) => {
    if (!ready || query.isFetching || operation.current?.account === account || notice?.error || first.status !== "approved" || !guest.available || !account.isCurrent()) return;
    const current = { account, userId: guest.userId };
    operation.current = current; setFeedback(null); render(value => value + 1);
    try {
      await setEventGuestCheckin(eventId, userId, guest, guest.checkedInAt === null);
      if (!account.isCurrent()) return;
      setFeedback({ account, error: false, message: guest.checkedInAt === null ? "Guest checked in" : "Check-in removed" });
      await query.refetch({ cancelRefetch: false });
    } catch (error) {
      if (account.isCurrent()) setFeedback({ account, error: true, message: error instanceof EventAttendanceConflictError
        ? "Attendance changed. Refresh and try again." : "Check-in could not be confirmed. Refresh attendance before trying again." });
    } finally {
      if (operation.current === current) operation.current = null;
      if (account.isCurrent()) render(value => value + 1);
    }
  };
  return <View style={[styles.screen, { backgroundColor: colors.background }]}>
    <Stack.Screen options={{ headerShown: false }} />
    <View style={[styles.header, isRTL && styles.reverse, { paddingTop: topInset + 8, borderColor: colors.border }]}>
      <TouchableOpacity testID="event-attendance-back" accessibilityRole="button" accessibilityLabel="Back" style={styles.icon} onPress={() => goBackOrReplace("/my-events")}><BackIcon size={22} color={colors.foreground} /></TouchableOpacity>
      <Text style={[styles.title, styles.flex, { color: colors.foreground }]}>Event attendance</Text>
      {enabled ? <TouchableOpacity testID="event-attendance-refresh" accessibilityRole="button" accessibilityLabel="Refresh" accessibilityState={{ disabled: busy || query.isFetching, busy: query.isFetching }} disabled={busy || query.isFetching} style={styles.icon} onPress={() => { void refresh(); }}><RefreshCw size={20} color={colors.primary} /></TouchableOpacity> : null}
    </View>
    {notice ? <View style={[styles.feedback, { borderColor: notice.error ? colors.destructive : colors.primary }]}><Text accessibilityLiveRegion="polite" style={[styles.body, { color: notice.error ? colors.destructive : colors.foreground }]}>{notice.message}</Text></View> : null}
    {ready ? <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomInset + 24 }]}>
      <Text translate={false} style={[styles.title, { color: colors.foreground }]}>{first.title}</Text>
      <View style={[styles.stats, isRTL && styles.reverse]}>
        <View style={styles.flex}><Text style={[styles.number, { color: colors.foreground }]}>{first.going}</Text><Text style={[styles.body, { color: colors.mutedForeground }]}>Going</Text></View>
        <View style={styles.flex}><Text testID="attendance-checked-count" style={[styles.number, { color: colors.primary }]}>{first.checkedIn}</Text><Text style={[styles.body, { color: colors.mutedForeground }]}>Checked in</Text></View>
        <View style={styles.flex}><Text style={[styles.number, { color: colors.foreground }]}>{first.capacity === null ? "Unlimited" : Math.max(0, first.capacity - first.going)}</Text><Text style={[styles.body, { color: colors.mutedForeground }]}>Open spots</Text></View>
      </View>
      {first.status === "pending" ? <Text style={[styles.body, { color: colors.mutedForeground }]}>Check-in is available after the event is approved.</Text> : null}
      {guests.length === 0 ? <View style={styles.empty}><Users size={26} color={colors.mutedForeground} /><Text style={[styles.body, { color: colors.mutedForeground }]}>No guests yet</Text></View> : guests.map(guest => {
        const pending = busy && operation.current?.userId === guest.userId;
        const disabled = busy || query.isFetching || Boolean(notice?.error) || !guest.available || first.status !== "approved";
        const checked = guest.checkedInAt !== null;
        return <View key={guest.userId} testID={`attendance-guest-${guest.userId}`} style={[styles.guest, { borderColor: colors.border }]}>
          <Text translate={false} style={[styles.label, { color: colors.foreground }]}>{guest.name?.trim() || t("Member")}</Text>
          {checked ? <Text translate={false} style={[styles.body, { color: colors.mutedForeground }]}>{formatAppDate(guest.checkedInAt!, { dateStyle: "medium", timeStyle: "short" }, language)}</Text> : null}
          <TouchableOpacity testID={`attendance-checkin-${guest.userId}`} accessibilityRole="button" accessibilityLabel={checked ? "Undo check-in" : "Check in event guest"} accessibilityState={{ disabled, busy: pending }} disabled={disabled} onPress={() => { void change(guest); }} style={[styles.action, isRTL && styles.reverse, { borderColor: colors.border, opacity: disabled ? 0.5 : 1 }]}>
            {pending ? <ActivityIndicator accessibilityLabel="Saving..." color={colors.primary} /> : checked ? <Undo2 size={18} color={colors.primary} /> : <Check size={18} color={colors.primary} />}
            <Text style={[styles.label, { color: colors.primary }]}>{pending ? "Saving..." : checked ? "Undo check-in" : "Check in"}</Text>
          </TouchableOpacity>
        </View>;
      })}
      {query.hasNextPage ? <TouchableOpacity testID="event-attendance-more" accessibilityRole="button" accessibilityLabel="Load more" accessibilityState={{ disabled: busy || query.isFetching, busy: query.isFetchingNextPage }} disabled={busy || query.isFetching} onPress={() => { if (account.isCurrent()) void query.fetchNextPage({ cancelRefetch: false }); }} style={[styles.action, { borderColor: colors.border }]}><Text style={[styles.label, { color: colors.primary }]}>{query.isFetchingNextPage ? "Loading..." : "Load more"}</Text></TouchableOpacity> : null}
    </ScrollView> : <View style={styles.empty}>
      {enabled && query.isFetching || isCurrentUserLoading ? <ActivityIndicator accessibilityLabel="Loading attendance" color={colors.primary} /> : <>
        <Text style={[styles.body, { color: colors.foreground }]}>Attendance is unavailable.</Text>
        {enabled ? <TouchableOpacity testID="event-attendance-retry" accessibilityRole="button" accessibilityLabel="Try again" onPress={() => { void refresh(); }} style={[styles.action, { borderColor: colors.border }]}><RefreshCw size={18} color={colors.primary} /><Text style={{ color: colors.primary }}>Try again</Text></TouchableOpacity> : null}
      </>}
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

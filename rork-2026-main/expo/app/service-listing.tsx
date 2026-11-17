import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, RefreshCw } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";
import { LocalizedActivityIndicator as ActivityIndicator, LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { fetchOwnedServiceListings, type OwnedServiceListingState } from "@/lib/api/serviceListing";
import { serviceListingStatusAt, serviceListingStatusLabel } from "@/lib/services/listingState";
import { useListingClock } from "@/lib/services/useListingClock";
import { formatAppDate } from "@/lib/i18n";

const validId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const periodLabels = { day: "Day", week: "Week", month: "Month", year: "Year" };

function ListingDetails({ data, now }: { data: OwnedServiceListingState; now: number }) {
  const { colors } = useTheme();
  const { language, isRTL, t } = useLanguage();
  const { bottomInset } = useMobileLayout();
  const date = (value: string | null) => value ? formatAppDate(value, { dateStyle: "medium", timeStyle: "short" }, language) : t("Not recorded");
  return <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomInset + 24 }]}>
    <Text translate={false} style={[styles.name, { color: colors.foreground }]}>{data.name}</Text>
    {data.moderationStatus !== "approved" ? <Text style={[styles.body, { color: colors.mutedForeground }]}>{data.moderationStatus === "pending" ? "Pending review" : "Not active"}</Text> : null}
    <View style={[styles.notice, isRTL && styles.reverse, { borderColor: colors.border }]}>
      <CalendarClock size={22} color={colors.primary} />
      <View style={styles.flex}>
        <Text style={[styles.label, { color: colors.foreground }]}>Renewal unavailable</Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>Service listing payments and renewals are not available yet. No payment or extension has been made.</Text>
      </View>
    </View>
    <Text style={[styles.label, { color: colors.foreground }]}>Listing history</Text>
    {data.listings.length === 0 ? <Text style={[styles.body, { color: colors.mutedForeground }]}>No listing periods</Text> : data.listings.map(listing => <View key={listing.id} testID={`service-listing-period-${listing.id}`} style={[styles.period, { borderColor: colors.border }]}>
      <View style={[styles.row, isRTL && styles.reverse]}>
        <Text style={[styles.label, styles.flex, { color: colors.foreground }]}>{periodLabels[listing.listing_period]}</Text>
        <Text style={[styles.body, styles.status, { color: colors.primary, textAlign: isRTL ? "left" : "right" }]}>{serviceListingStatusLabel(serviceListingStatusAt(listing, now))}</Text>
      </View>
      <View style={[styles.row, isRTL && styles.reverse]}><Text style={[styles.body, { color: colors.mutedForeground }]}>Starts</Text><Text translate={false} style={[styles.body, styles.date, { color: colors.foreground, textAlign: isRTL ? "left" : "right" }]}>{date(listing.starts_at)}</Text></View>
      <View style={[styles.row, isRTL && styles.reverse]}><Text style={[styles.body, { color: colors.mutedForeground }]}>Ends</Text><Text translate={false} style={[styles.body, styles.date, { color: colors.foreground, textAlign: isRTL ? "left" : "right" }]}>{date(listing.expires_at)}</Text></View>
    </View>)}
  </ScrollView>;
}

export default function ServiceListingScreen() {
  const params = useLocalSearchParams<{ providerId?: string | string[] }>();
  const providerId = validId(params.providerId) ? params.providerId : "";
  const { authUserId, dataSourceMode } = useAppAccess();
  const { currentUser, isCurrentUserLoading, isCurrentUserError } = useAppData();
  const focused = useIsFocused();
  const { colors } = useTheme();
  const { isRTL } = useLanguage();
  const { topInset, bottomInset } = useMobileLayout();
  const userId = authUserId ?? "";
  const enabled = Boolean(providerId && userId && focused && dataSourceMode === "live" && isSupabaseAuthEnabled() && !isCurrentUserLoading && !isCurrentUserError && toLiveUserId(currentUser.id) === userId);
  const now = useListingClock(enabled);
  const query = useQuery({ queryKey: queryKeys.services.listing(userId, providerId), queryFn: () => fetchOwnedServiceListings(providerId, userId), enabled, retry: false, staleTime: 0, gcTime: 0, refetchOnMount: "always", refetchOnWindowFocus: true });
  const ready = enabled && query.isSuccess && !query.isFetching && query.data.id === providerId && query.data.ownerId === userId;
  return <View style={[styles.screen, { backgroundColor: colors.background, paddingBottom: ready ? 0 : bottomInset }]}>
    <Stack.Screen options={{ headerShown: false }} />
    <View style={[styles.header, isRTL && styles.reverse, { paddingTop: topInset + 8, borderColor: colors.border }]}>
      <TouchableOpacity testID="service-listing-back" accessibilityRole="button" accessibilityLabel="Back" style={styles.icon} onPress={() => goBackOrReplace("/my-services")}><BackIcon size={22} color={colors.foreground} /></TouchableOpacity>
      <Text style={[styles.title, { color: colors.foreground }]}>Listing and renewal</Text>
      {enabled ? <TouchableOpacity testID="service-listing-refresh" accessibilityRole="button" accessibilityLabel="Refresh" accessibilityState={{ disabled: query.isFetching, busy: query.isFetching }} disabled={query.isFetching} style={styles.icon} onPress={() => { if (focused) void query.refetch({ cancelRefetch: false }); }}><RefreshCw size={20} color={colors.primary} /></TouchableOpacity> : null}
    </View>
    {ready ? <ListingDetails data={query.data} now={now} /> : <View style={styles.state}>
      {enabled && query.isFetching || isCurrentUserLoading ? <ActivityIndicator accessibilityLabel="Loading service listings" color={colors.primary} /> : <>
        <Text style={[styles.body, { color: colors.foreground }]}>Listing details are unavailable.</Text>
        {enabled ? <TouchableOpacity testID="service-listing-retry" accessibilityRole="button" accessibilityLabel="Try again" style={[styles.action, { backgroundColor: colors.secondary }]} onPress={() => { if (focused) void query.refetch({ cancelRefetch: false }); }}><RefreshCw size={18} color={colors.primary} /><Text style={{ color: colors.primary }}>Try again</Text></TouchableOpacity> : null}
      </>}
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" }, title: { flex: 1, fontSize: 18, lineHeight: 26, fontWeight: "700" },
  content: { padding: 20, gap: 12, maxWidth: 640, width: "100%", alignSelf: "center" }, name: { fontSize: 18, lineHeight: 26, fontWeight: "600" },
  label: { fontSize: 15, lineHeight: 23, fontWeight: "600" }, body: { fontSize: 14, lineHeight: 22 }, flex: { flex: 1, minWidth: 0 },
  notice: { flexDirection: "row", gap: 12, paddingVertical: 16, marginBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  period: { gap: 8, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth }, row: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  status: { flexShrink: 1, maxWidth: "65%", textAlign: "right" }, date: { flex: 1, textAlign: "right" },
  reverse: { flexDirection: "row-reverse" },
  state: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 24, gap: 16 }, action: { minHeight: 48, padding: 12, borderRadius: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
});

import React, { useMemo } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from "react-native";
import { Stack, router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { ShieldCheck, Database, Sparkles, Calendar, ChevronRight, UserCog, Languages, CircleAlert, CheckCircle2, Settings, RefreshCcw, BadgeAlert, Globe2, ShieldAlert, Hash } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { ADMIN_PREVIEW_UNLOCK_ENABLED, ROLE_LABELS, DATA_SOURCE_LABELS } from "@/constants/access-control";
import { mockEvents, type Event } from "@/mocks/events";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import { fetchLiveEvents } from "@/lib/api/events";
import { fetchLiveModerationItems } from "@/lib/api/admin";
import { queryKeys } from "@/lib/api/queryKeys";
import { fetchLocalModerationItems } from "@/lib/moderation/localModeration";
import { fetchLocalEvents } from "@/lib/events/localEvents";

function uniqueEvents(events: Event[]) {
  const seen = new Set<string>();
  return events.filter((event) => {
    if (seen.has(event.id)) {
      return false;
    }
    seen.add(event.id);
    return true;
  });
}

export default function AdminDashboardScreen() {
  const { colors } = useTheme();
  const { isAdmin, isSuperAdmin, role, dataSourceMode, setRole } = useAppAccess();
  const { profiles, usingLiveData, isLoading, isError, errorMessage } = useAppData();
  const isLiveMode = dataSourceMode === "live";
  const liveEventsQuery = useQuery({
    queryKey: queryKeys.events.live,
    queryFn: () => fetchLiveEvents({ limit: 100 }),
    enabled: isLiveMode && isAdmin,
    staleTime: 30_000,
    retry: 1,
  });
  const liveModerationQuery = useQuery({
    queryKey: queryKeys.admin.moderation,
    queryFn: fetchLiveModerationItems,
    enabled: isLiveMode && isAdmin,
    staleTime: 20_000,
    retry: 1,
  });
  const localModerationQuery = useQuery({
    queryKey: queryKeys.admin.moderationLocal,
    queryFn: fetchLocalModerationItems,
    enabled: !isLiveMode && isAdmin,
    refetchOnMount: "always",
  });
  const localEventsQuery = useQuery({
    queryKey: queryKeys.events.localDrafts,
    queryFn: fetchLocalEvents,
    enabled: !isLiveMode && isAdmin,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const events = useMemo(() => {
    if (isLiveMode) return liveEventsQuery.data ?? [];
    return uniqueEvents([...(localEventsQuery.data ?? []), ...mockEvents]);
  }, [isLiveMode, liveEventsQuery.data, localEventsQuery.data]);
  const moderationItems = useMemo(() => isLiveMode ? (liveModerationQuery.data ?? []) : (localModerationQuery.data ?? []), [isLiveMode, liveModerationQuery.data, localModerationQuery.data]);

  const rsvpEvents = useMemo(() => events.filter((event) => event.isRsvp).length, [events]);
  const paidEvents = useMemo(() => events.filter((event) => event.price !== "Free").length, [events]);
  const profilesMissingBio = useMemo(() => profiles.filter((profile) => !profile.bio?.trim()).length, [profiles]);
  const profilesMissingJob = useMemo(() => profiles.filter((profile) => !profile.occupation?.trim()).length, [profiles]);
  const openModerationCount = useMemo(() => moderationItems.filter((m) => m.status === "open").length, [moderationItems]);
  const inReviewCount = useMemo(() => moderationItems.filter((m) => m.status === "in_review").length, [moderationItems]);
  const canEnableAdminPreview = ADMIN_PREVIEW_UNLOCK_ENABLED && dataSourceMode !== "live";
  const enableAdminPreview = () => {
    setRole("super_admin");
  };

  const connectionItems = useMemo(() => {
    return [
      {
        id: "events",
        title: "Events publishing",
        description: dataSourceMode === "live" ? "RSVP and attendee limits are ready for connected checks." : "Review events are visible in admin review.",
        statusLabel: dataSourceMode === "live" ? "Ready" : "Review ready",
        tone: dataSourceMode === "live" ? colors.success : colors.warning,
        icon: Calendar,
        route: "/admin/events",
        testID: "admin-audit-events",
      },
      {
        id: "profiles",
        title: "Profile completeness",
        description: `${profilesMissingBio + profilesMissingJob} profile fields are still incomplete across the audited community set.`,
        statusLabel: profilesMissingBio + profilesMissingJob === 0 ? "Healthy" : "Needs review",
        tone: profilesMissingBio + profilesMissingJob === 0 ? colors.success : colors.info,
        icon: BadgeAlert,
        route: "/admin/users",
        testID: "admin-audit-profiles",
      },
      {
        id: "moderation",
        title: "Moderation queue",
        description: openModerationCount === 0 ? "No open reports right now. Inbox is calm." : `${openModerationCount} open - ${inReviewCount} in review`,
        statusLabel: openModerationCount > 0 ? `${openModerationCount} open` : "Clear",
        tone: openModerationCount > 0 ? colors.destructive : colors.success,
        icon: ShieldAlert,
        route: "/admin/moderation",
        testID: "admin-audit-moderation",
      },
      {
        id: "language",
        title: "Language settings",
        description: "Open the user-facing language controls used by settings and future recommendation logic.",
        statusLabel: "Ready",
        tone: colors.accent,
        icon: Globe2,
        route: "/settings-detail?section=language",
        testID: "admin-audit-language",
      },
    ];
  }, [colors.accent, colors.destructive, colors.info, colors.success, colors.warning, dataSourceMode, profilesMissingBio, profilesMissingJob, openModerationCount, inReviewCount]);

  if (!isAdmin) {
    return (
      <View style={[styles.screen, styles.centered, { backgroundColor: colors.background }]} testID="admin-dashboard-locked-view">
        <Stack.Screen
          options={{
            headerShown: true,
            title: "Admin Dashboard",
            headerStyle: { backgroundColor: colors.background },
            headerTintColor: colors.foreground,
            headerShadowVisible: false,
            headerTitleStyle: { fontWeight: "700" as const, fontSize: 17 },
          }}
        />
        <View style={[styles.lockedCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}> 
          <CircleAlert size={24} color={colors.warning} />
          <Text style={[styles.lockedTitle, { color: colors.foreground }]}>Admin access required</Text>
          <Text style={[styles.lockedSubtitle, { color: colors.mutedForeground }]}>Ask a super admin to unlock dashboard tools on mobile.</Text>
          {canEnableAdminPreview ? (
            <TouchableOpacity testID="admin-dashboard-preview-unlock" accessibilityRole="button" accessibilityLabel="Unlock admin tools" style={[styles.previewButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={enableAdminPreview}>
              <ShieldCheck size={16} color={colors.primaryButtonText} />
              <Text style={[styles.previewButtonText, { color: colors.primaryButtonText }]}>Unlock admin tools</Text>
            </TouchableOpacity>
          ) : null}
          {canEnableAdminPreview ? (
            <Text style={[styles.previewNote, { color: colors.mutedForeground }]}>Admin access is restricted and must be assigned by a super admin.</Text>
          ) : null}
        </View>
        <AppBottomNav active="profile" />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}> 
      <Stack.Screen
        options={{
          headerShown: true,
          title: "Admin Dashboard",
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.foreground,
          headerShadowVisible: false,
          headerTitleStyle: { fontWeight: "700" as const, fontSize: 17 },
          headerRight: () => (
            <TouchableOpacity
              testID="admin-dashboard-settings-nav"
              accessibilityRole="button"
              accessibilityLabel="Open admin settings"
              style={[styles.headerAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
              activeOpacity={0.7}
              onPress={() => router.push("/profile/settings")}
            >
              <Settings size={15} color={colors.primary} />
              <Text style={[styles.headerActionText, { color: colors.foreground }]}>Settings</Text>
            </TouchableOpacity>
          ),
        }}
      />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <View style={styles.brandRow}>
          <AppBrandBadge />
        </View>
        <View style={[styles.heroCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}> 
          <View style={[styles.heroBadge, { backgroundColor: (dataSourceMode === "live" ? colors.success : colors.warning) + "18" }]}> 
            {dataSourceMode === "live" ? <ShieldCheck size={15} color={colors.success} /> : <Sparkles size={15} color={colors.warning} />}
            <Text style={[styles.heroBadgeText, { color: dataSourceMode === "live" ? colors.success : colors.warning }]}>{DATA_SOURCE_LABELS[dataSourceMode]}</Text>
          </View>
          <Text style={[styles.heroTitle, { color: colors.foreground }]}>Mobile-first admin control center</Text>
          <Text style={[styles.heroSubtitle, { color: colors.mutedForeground }]}>Continue the plan with services, listing periods, events, role control and launch readiness.</Text>
          <View style={styles.heroStatsRow}>
            <View style={[styles.heroStat, { backgroundColor: colors.secondary }]}> 
              <Text style={[styles.heroStatValue, { color: colors.foreground }]}>{ROLE_LABELS[role]}</Text>
              <Text style={[styles.heroStatLabel, { color: colors.mutedForeground }]}>Current role</Text>
            </View>
            <View style={[styles.heroStat, { backgroundColor: colors.secondary }]}> 
              <Text style={[styles.heroStatValue, { color: colors.foreground }]}>{events.length + profiles.length + moderationItems.length}</Text>
              <Text style={[styles.heroStatLabel, { color: colors.mutedForeground }]}>Records in audit</Text>
            </View>
          </View>

          <View style={styles.heroQuickActions}>
            <TouchableOpacity
              testID="admin-dashboard-quick-services"
              accessibilityRole="button"
              accessibilityLabel="Open admin services"
              style={[styles.heroActionButton, { backgroundColor: colors.secondary }]}
              activeOpacity={0.7}
              onPress={() => router.push("/admin/services")}
            >
              <Hash size={16} color={colors.primary} />
              <Text style={[styles.heroActionText, { color: colors.foreground }]}>Services</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="admin-dashboard-quick-events"
              accessibilityRole="button"
              accessibilityLabel="Open admin events shortcut"
              style={[styles.heroActionButton, { backgroundColor: colors.secondary }]}
              activeOpacity={0.7}
              onPress={() => router.push("/admin/events")}
            >
              <Calendar size={16} color={colors.primary} />
              <Text style={[styles.heroActionText, { color: colors.foreground }]}>Events</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="admin-dashboard-quick-settings"
              accessibilityRole="button"
              accessibilityLabel="Open settings"
              style={[styles.heroActionButton, { backgroundColor: colors.secondary }]}
              activeOpacity={0.7}
              onPress={() => router.push("/profile/settings")}
            >
              <Settings size={16} color={colors.primary} />
              <Text style={[styles.heroActionText, { color: colors.foreground }]}>Settings</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>Readiness status</Text>
          <View style={[styles.healthCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}> 
            <View style={styles.healthRow}>
              <View style={[styles.healthIconWrap, { backgroundColor: (usingLiveData ? colors.success : colors.warning) + "18" }]}> 
                {isLoading ? <RefreshCcw size={16} color={colors.info} /> : usingLiveData ? <Database size={16} color={colors.success} /> : <Sparkles size={16} color={colors.warning} />}
              </View>
              <View style={styles.healthContent}>
                <Text style={[styles.healthTitle, { color: colors.foreground }]}>{isLoading ? "Checking connection" : usingLiveData ? "Connected mode enabled" : "Review mode enabled"}</Text>
                <Text style={[styles.healthSubtitle, { color: colors.mutedForeground }]}>{isError ? (errorMessage ?? "Could not validate the current connection.") : usingLiveData ? "Profile checks are active for this review." : "Safe review mode is active for this session."}</Text>
              </View>
            </View>
            {isError && (
              <View style={[styles.errorBox, { backgroundColor: colors.destructive + "12", borderColor: colors.destructive + "33" }]}> 
                <CircleAlert size={15} color={colors.destructive} />
                <Text style={[styles.errorText, { color: colors.destructive }]}>{errorMessage ?? "Unknown connection error"}</Text>
              </View>
            )}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>Ready now</Text>
          <TouchableOpacity testID="admin-dashboard-events-nav" accessibilityRole="button" accessibilityLabel="Open event publishing review" style={[styles.panelCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.7} onPress={() => router.push("/admin/events")}>
            <View style={[styles.panelIcon, { backgroundColor: colors.warning + "18" }]}>
              <Calendar size={18} color={colors.warning} />
            </View>
            <View style={styles.panelContent}>
              <Text style={[styles.panelTitle, { color: colors.foreground }]}>Events</Text>
              <Text style={[styles.panelSubtitle, { color: colors.mutedForeground }]}>{rsvpEvents} RSVP - {paidEvents} paid - publishing, capacity and admin alerts</Text>
            </View>
            <ChevronRight size={18} color={colors.mutedForeground} />
          </TouchableOpacity>

          <TouchableOpacity testID="admin-dashboard-users-nav" accessibilityRole="button" accessibilityLabel="Open admin users" style={[styles.panelCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.7} onPress={() => router.push("/admin/users")}>
            <View style={[styles.panelIcon, { backgroundColor: colors.primary + "18" }]}>
              <UserCog size={18} color={colors.primary} />
            </View>
            <View style={styles.panelContent}>
              <Text style={[styles.panelTitle, { color: colors.foreground }]}>Users</Text>
              <Text style={[styles.panelSubtitle, { color: colors.mutedForeground }]}>{profilesMissingBio + profilesMissingJob} fields incomplete - review verification, roles and visibility</Text>
            </View>
            <ChevronRight size={18} color={colors.mutedForeground} />
          </TouchableOpacity>

          <TouchableOpacity testID="admin-dashboard-moderation-nav" accessibilityRole="button" accessibilityLabel="Open admin moderation" style={[styles.panelCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.7} onPress={() => router.push("/admin/moderation")}>
            <View style={[styles.panelIcon, { backgroundColor: (openModerationCount > 0 ? colors.destructive : colors.success) + "18" }]}>
              <ShieldAlert size={18} color={openModerationCount > 0 ? colors.destructive : colors.success} />
            </View>
            <View style={styles.panelContent}>
              <Text style={[styles.panelTitle, { color: colors.foreground }]}>Moderation</Text>
              <Text style={[styles.panelSubtitle, { color: colors.mutedForeground }]}>{openModerationCount} open - {inReviewCount} in review - review reports and resolve</Text>
            </View>
            {openModerationCount > 0 && (
              <View style={[styles.badge, { backgroundColor: colors.destructive }]}>
                <Text style={[styles.badgeText, { color: colors.primaryButtonText }]}>{openModerationCount}</Text>
              </View>
            )}
            <ChevronRight size={18} color={colors.mutedForeground} />
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>Admin audit lanes</Text>
          <View style={styles.auditList}>
            {connectionItems.map((item) => {
              const IconComponent = item.icon;
              return (
                <TouchableOpacity
                  key={item.id}
                  testID={item.testID}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${item.title}`}
                  style={[styles.auditCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
                  activeOpacity={0.7}
                  onPress={() => router.push(item.route as never)}
                >
                  <View style={[styles.auditIcon, { backgroundColor: item.tone + "18" }]}> 
                    <IconComponent size={17} color={item.tone} />
                  </View>
                  <View style={styles.auditContent}>
                    <View style={styles.auditHeaderRow}>
                      <Text style={[styles.auditTitle, { color: colors.foreground }]}>{item.title}</Text>
                      <View style={[styles.auditStatusPill, { backgroundColor: item.tone + "18" }]}> 
                        <Text style={[styles.auditStatusText, { color: item.tone }]}>{item.statusLabel}</Text>
                      </View>
                    </View>
                    <Text style={[styles.auditSubtitle, { color: colors.mutedForeground }]}>{item.description}</Text>
                  </View>
                  <ChevronRight size={18} color={colors.mutedForeground} />
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>Planning lanes</Text>
          <View style={[styles.planCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}> 
            <View style={styles.planRow}>
              <View style={[styles.planIcon, { backgroundColor: colors.primary + "18" }]}>
                <UserCog size={16} color={colors.primary} />
              </View>
              <View style={styles.planContent}>
                <Text style={[styles.planTitle, { color: colors.foreground }]}>Role model</Text>
                <Text style={[styles.planSubtitle, { color: colors.mutedForeground }]}>Member, editor, admin and super admin are in place for future permissions.</Text>
              </View>
              <CheckCircle2 size={18} color={colors.success} />
            </View>
            <View style={[styles.planDivider, { backgroundColor: colors.border }]} />
            <View style={styles.planRow}>
              <View style={[styles.planIcon, { backgroundColor: colors.accent + "18" }]}>
                <Database size={16} color={colors.accent} />
              </View>
              <View style={styles.planContent}>
                <Text style={[styles.planTitle, { color: colors.foreground }]}>Review mode switch</Text>
                <Text style={[styles.planSubtitle, { color: colors.mutedForeground }]}>Admins can switch review mode and verify what is ready before launch.</Text>
              </View>
              <CheckCircle2 size={18} color={colors.success} />
            </View>
            <View style={[styles.planDivider, { backgroundColor: colors.border }]} />
            <TouchableOpacity
              testID="admin-dashboard-language-plan-nav"
              accessibilityRole="button"
              accessibilityLabel="Open language settings"
              style={styles.planRow}
              activeOpacity={0.75}
              onPress={() => router.push({ pathname: "/settings-detail", params: { section: "language" } } as never)}
            >
              <View style={[styles.planIcon, { backgroundColor: colors.info + "18" }]}>
                <Languages size={16} color={colors.info} />
              </View>
              <View style={styles.planContent}>
                <Text style={[styles.planTitle, { color: colors.foreground }]}>Multi-language prep</Text>
                <Text style={[styles.planSubtitle, { color: colors.mutedForeground }]}>Dashboard copy and admin structure are ready to expand into more languages later.</Text>
              </View>
              <ChevronRight size={18} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>
        </View>

        {isSuperAdmin && (
          <TouchableOpacity testID="admin-dashboard-permissions-nav" accessibilityRole="button" accessibilityLabel="Manage mode and permissions" style={[styles.footerCard, { backgroundColor: colors.primary }]} activeOpacity={0.7} onPress={() => router.push("/profile/settings")}>
            <Text style={[styles.footerTitle, { color: colors.primaryButtonText }]}>Manage mode and permissions</Text>
            <Text style={[styles.footerSubtitle, { color: colors.primaryButtonText }]}>Open settings to manage review mode and admin roles.</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
      <AppBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  centered: { justifyContent: "center", padding: 20 },
  content: { padding: 16, paddingBottom: 120, gap: 16 },
  brandRow: { alignItems: "center", marginBottom: -4 },
  headerAction: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 18, paddingHorizontal: 10, paddingVertical: 7, borderWidth: 1 },
  headerActionText: { fontSize: 12, fontWeight: "700" as const },
  heroCard: { borderRadius: 24, borderWidth: 1, padding: 18 },
  heroBadge: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 12 },
  heroBadgeText: { fontSize: 12, fontWeight: "700" as const },
  heroTitle: { fontSize: 24, fontWeight: "800" as const, letterSpacing: 0, marginBottom: 8 },
  heroSubtitle: { fontSize: 14, lineHeight: 20, marginBottom: 14 },
  heroStatsRow: { flexDirection: "row", gap: 10 },
  heroStat: { flex: 1, borderRadius: 18, padding: 12 },
  heroStatValue: { fontSize: 15, fontWeight: "800" as const, marginBottom: 4 },
  heroStatLabel: { fontSize: 12 },
  heroQuickActions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 },
  heroActionButton: { flexDirection: "row", alignItems: "center", gap: 7, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10 },
  heroActionText: { fontSize: 13, fontWeight: "700" as const },
  section: { gap: 10 },
  sectionTitle: { fontSize: 13, fontWeight: "700" as const, textTransform: "uppercase" as const, letterSpacing: 0.6 },
  panelCard: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 20, borderWidth: 1, padding: 14 },
  panelIcon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  panelContent: { flex: 1 },
  panelTitle: { fontSize: 15, fontWeight: "700" as const, marginBottom: 4 },
  panelSubtitle: { fontSize: 12, lineHeight: 18 },
  healthCard: { borderRadius: 20, borderWidth: 1, padding: 14, gap: 12 },
  healthRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  healthIconWrap: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  healthContent: { flex: 1 },
  healthTitle: { fontSize: 15, fontWeight: "700" as const, marginBottom: 4 },
  healthSubtitle: { fontSize: 12, lineHeight: 18 },
  errorBox: { flexDirection: "row", alignItems: "flex-start", gap: 8, borderRadius: 14, borderWidth: 1, padding: 10 },
  errorText: { flex: 1, fontSize: 12, lineHeight: 17 },
  auditList: { gap: 10 },
  auditCard: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 20, borderWidth: 1, padding: 14 },
  auditIcon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  auditContent: { flex: 1 },
  auditHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 4 },
  auditTitle: { flex: 1, fontSize: 14, fontWeight: "700" as const },
  auditSubtitle: { fontSize: 12, lineHeight: 18 },
  auditStatusPill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 },
  auditStatusText: { fontSize: 11, fontWeight: "700" as const },
  planCard: { borderRadius: 20, borderWidth: 1, padding: 14 },
  planRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 },
  planIcon: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  planContent: { flex: 1 },
  planTitle: { fontSize: 14, fontWeight: "700" as const, marginBottom: 3 },
  planSubtitle: { fontSize: 12, lineHeight: 18 },
  planDivider: { height: StyleSheet.hairlineWidth, marginVertical: 10 },
  footerCard: { borderRadius: 22, padding: 16 },
  footerTitle: { fontSize: 15, fontWeight: "800" as const, marginBottom: 4 },
  footerSubtitle: { fontSize: 12, lineHeight: 18, opacity: 0.86 },
  lockedCard: { borderRadius: 22, borderWidth: 1, padding: 20, alignItems: "center" },
  lockedTitle: { fontSize: 18, fontWeight: "800" as const, marginTop: 12, marginBottom: 6 },
  lockedSubtitle: { fontSize: 13, lineHeight: 19, textAlign: "center" },
  previewButton: { marginTop: 14, minHeight: 42, borderRadius: 21, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  previewButtonText: { fontSize: 13, fontWeight: "900" as const },
  previewNote: { fontSize: 11, lineHeight: 16, textAlign: "center" as const, marginTop: 9 },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: "center", justifyContent: "center" },
  badgeText: { fontSize: 11, fontWeight: "800" as const },
});

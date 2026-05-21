import React, { useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, Platform } from "react-native";
import * as Haptics from "expo-haptics";
import { useQueryClient } from "@tanstack/react-query";
import { ShieldCheck, BadgeCheck, Crown, Eye, EyeOff, Filter, UserCog, AlertTriangle } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AdminLockedView from "@/components/AdminLockedView";
import type { UserProfile } from "@/mocks/users";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import { updateLiveUserStatus } from "@/lib/api/admin";
import { queryKeys } from "@/lib/api/queryKeys";

type UserFilter = "all" | "verified" | "premium" | "incomplete" | "hidden";

function getCompletion(profile: UserProfile): number {
  let score = 0;
  if (profile.bio?.trim()) score += 25;
  if (profile.occupation?.trim()) score += 20;
  if (profile.education?.trim()) score += 15;
  if ((profile.photos?.length ?? 0) >= 2) score += 20;
  if (profile.interests?.length >= 3) score += 20;
  return Math.min(100, score);
}

export default function AdminUsersScreen() {
  const { colors } = useTheme();
  const { isAdmin, dataSourceMode, hasLoadedStoredAccess } = useAppAccess();
  const { allProfiles, isLoading } = useAppData();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<UserFilter>("all");
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [localStatus, setLocalStatus] = useState<Record<string, string>>({});

  const enriched = useMemo(() => {
    return allProfiles.map((p) => ({ profile: p, completion: getCompletion(p) }));
  }, [allProfiles]);

  const filtered = useMemo(() => {
    return enriched.filter(({ profile, completion }) => {
      if (filter === "verified") return profile.verified;
      if (filter === "premium") return profile.premium;
      if (filter === "incomplete") return completion < 60;
      if (filter === "hidden") return profile.profileVisibility === "none";
      return true;
    });
  }, [enriched, filter]);

  const verifiedCount = useMemo(() => allProfiles.filter((p) => p.verified).length, [allProfiles]);
  const premiumCount = useMemo(() => allProfiles.filter((p) => p.premium).length, [allProfiles]);

  const triggerHaptic = () => {
    if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const handleAction = (userId: string, action: "verify" | "role" | "suspend") => {
    triggerHaptic();
    const label = action === "verify" ? "Verification marked" : action === "role" ? "Role changed" : "Suspension marked";
    const previousStatus = localStatus[userId];
    setLocalStatus((prev) => ({ ...prev, [userId]: label }));
    setActionNotice(`${label} for user ${userId}`);
    if (dataSourceMode === "live") {
      void updateLiveUserStatus(userId, action).then((updatedUser) => {
        queryClient.setQueryData<UserProfile[]>(queryKeys.profiles.live, (previous = []) => previous.map((profile) => profile.id === updatedUser.id ? updatedUser : profile));
        queryClient.setQueryData<UserProfile>(queryKeys.profiles.currentUser, (previous) => previous?.id === updatedUser.id ? updatedUser : previous);
        void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live });
        void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.currentUser });
      }).catch(() => {
        setLocalStatus((prev) => {
          const next = { ...prev };
          if (previousStatus) {
            next[userId] = previousStatus;
          } else {
            delete next[userId];
          }
          return next;
        });
        setActionNotice(`Live update failed for user ${userId}`);
      });
    }
  };

  const filters: { id: UserFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "verified", label: "Verified" },
    { id: "premium", label: "Premium" },
    { id: "incomplete", label: "Incomplete" },
    { id: "hidden", label: "Hidden" },
  ];

  if (!hasLoadedStoredAccess) return <AdminLockedView loading title="Checking admin access" subtitle="Loading saved access before opening admin tools." />;
  if (!isAdmin) return <AdminLockedView />;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
        <View style={styles.brandRow}>
          <AppBrandBadge />
        </View>
      <View style={styles.statsRow}>
        <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.statValue, { color: colors.foreground }]}>{allProfiles.length}</Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Profiles</Text>
        </View>
        <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.statValue, { color: colors.foreground }]}>{verifiedCount}</Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Verified</Text>
        </View>
        <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.statValue, { color: colors.foreground }]}>{premiumCount}</Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Premium</Text>
        </View>
      </View>

      <View style={styles.filterRow}>
        <Filter size={14} color={colors.mutedForeground} />
        {filters.map((f) => {
          const active = filter === f.id;
          return (
            <TouchableOpacity
              key={f.id}
              testID={`admin-users-filter-${f.id}`}
              onPress={() => { triggerHaptic(); setFilter(f.id); }}
              style={[styles.filterChip, { backgroundColor: active ? colors.primary : colors.card, borderColor: active ? colors.primary : colors.cardBorder }]}
              activeOpacity={0.7}
            >
              <Text style={[styles.filterChipText, { color: active ? colors.primaryButtonText : colors.foreground }]}>{f.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {isLoading && (
        <View style={[styles.loadingCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>Loading live profiles...</Text>
        </View>
      )}

      {actionNotice && (
        <View style={[styles.noticeCard, { backgroundColor: colors.primary + "14", borderColor: colors.primary + "33" }]}>
          <Text style={[styles.noticeText, { color: colors.primary }]}>{actionNotice}</Text>
        </View>
      )}

      <View style={styles.list}>
        {filtered.map(({ profile, completion }) => {
          const completionColor = completion >= 80 ? colors.success : completion >= 50 ? colors.warning : colors.destructive;
          return (
            <View key={profile.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} testID={`admin-user-${profile.id}`}>
              <View style={styles.cardHeader}>
                <Image source={{ uri: profile.avatar }} style={styles.avatar} />
                <View style={styles.cardHeaderContent}>
                  <View style={styles.titleRow}>
                    <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>{profile.name}</Text>
                    {profile.verified && <BadgeCheck size={14} color={colors.info} />}
                    {profile.premium && <Crown size={14} color={colors.accent} />}
                  </View>
                  <Text style={[styles.meta, { color: colors.mutedForeground }]} numberOfLines={1}>{profile.age} - {profile.location}</Text>
                  {profile.occupation ? <Text style={[styles.meta, { color: colors.mutedForeground }]} numberOfLines={1}>{profile.occupation}</Text> : null}
                </View>
                <View style={[styles.visibilityPill, { backgroundColor: profile.profileVisibility === "none" ? colors.destructive + "18" : colors.success + "18" }]}>
                  {profile.profileVisibility === "none" ? <EyeOff size={11} color={colors.destructive} /> : <Eye size={11} color={colors.success} />}
                  <Text style={[styles.pillText, { color: profile.profileVisibility === "none" ? colors.destructive : colors.success }]}>{profile.profileVisibility}</Text>
                </View>
              </View>

              <View style={styles.completionRow}>
                <Text style={[styles.completionLabel, { color: colors.mutedForeground }]}>Profile completion</Text>
                <View style={[styles.completionBar, { backgroundColor: colors.secondary }]}>
                  <View style={[styles.completionFill, { width: `${completion}%`, backgroundColor: completionColor }]} />
                </View>
                <Text style={[styles.completionPct, { color: completionColor }]}>{completion}%</Text>
              </View>

              {completion < 60 && (
                <View style={[styles.warnRow, { backgroundColor: colors.warning + "14" }]}>
                  <AlertTriangle size={12} color={colors.warning} />
                  <Text style={[styles.warnText, { color: colors.warning }]}>Profile needs review before launch</Text>
                </View>
              )}

              {localStatus[profile.id] && (
                <View style={[styles.warnRow, { backgroundColor: colors.info + "14" }]}>
                  <ShieldCheck size={12} color={colors.info} />
                  <Text style={[styles.warnText, { color: colors.info }]}>{localStatus[profile.id]}</Text>
                </View>
              )}

              <View style={styles.actionRow}>
                <TouchableOpacity testID={`admin-user-verify-${profile.id}`} style={[styles.actionBtn, { backgroundColor: colors.secondary }]} activeOpacity={0.7} onPress={() => handleAction(profile.id, "verify")}>
                  <ShieldCheck size={13} color={colors.foreground} />
                  <Text style={[styles.actionText, { color: colors.foreground }]}>Verify</Text>
                </TouchableOpacity>
                <TouchableOpacity testID={`admin-user-role-${profile.id}`} style={[styles.actionBtn, { backgroundColor: colors.secondary }]} activeOpacity={0.7} onPress={() => handleAction(profile.id, "role")}>
                  <UserCog size={13} color={colors.foreground} />
                  <Text style={[styles.actionText, { color: colors.foreground }]}>Role</Text>
                </TouchableOpacity>
                <TouchableOpacity testID={`admin-user-suspend-${profile.id}`} style={[styles.actionBtn, { backgroundColor: colors.destructive + "14" }]} activeOpacity={0.7} onPress={() => handleAction(profile.id, "suspend")}>
                  <EyeOff size={13} color={colors.destructive} />
                  <Text style={[styles.actionText, { color: colors.destructive }]}>Suspend</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })}
        {filtered.length === 0 && !isLoading && (
          <View style={[styles.empty, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No users in this filter</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>Switch filter to see more profiles.</Text>
          </View>
        )}
      </View>
      </ScrollView>
      <AppBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 120, gap: 14 },
  brandRow: { alignItems: "center", marginBottom: -2 },
  statsRow: { flexDirection: "row", gap: 10 },
  statCard: { flex: 1, borderRadius: 18, borderWidth: 1, padding: 12 },
  statValue: { fontSize: 18, fontWeight: "800" as const, marginBottom: 4 },
  statLabel: { fontSize: 11, fontWeight: "600" as const },
  filterRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  filterChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1 },
  filterChipText: { fontSize: 12, fontWeight: "700" as const },
  loadingCard: { borderRadius: 16, borderWidth: 1, padding: 14, alignItems: "center" },
  loadingText: { fontSize: 12 },
  noticeCard: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  noticeText: { fontSize: 12, fontWeight: "800" as const },
  list: { gap: 12 },
  card: { borderRadius: 20, borderWidth: 1, padding: 14, gap: 10 },
  cardHeader: { flexDirection: "row", gap: 12, alignItems: "center" },
  avatar: { width: 46, height: 46, borderRadius: 23 },
  cardHeaderContent: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 3 },
  name: { fontSize: 15, fontWeight: "700" as const, flexShrink: 1 },
  meta: { fontSize: 12 },
  visibilityPill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  pillText: { fontSize: 10, fontWeight: "700" as const, textTransform: "capitalize" as const },
  completionRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  completionLabel: { fontSize: 11, fontWeight: "600" as const, flex: 1 },
  completionBar: { width: 100, height: 6, borderRadius: 3, overflow: "hidden" },
  completionFill: { height: "100%", borderRadius: 3 },
  completionPct: { fontSize: 11, fontWeight: "700" as const, minWidth: 32, textAlign: "right" },
  warnRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 10 },
  warnText: { fontSize: 11, fontWeight: "700" as const },
  actionRow: { flexDirection: "row", gap: 8 },
  actionBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingVertical: 9, borderRadius: 12 },
  actionText: { fontSize: 12, fontWeight: "700" as const },
  empty: { borderRadius: 18, borderWidth: 1, padding: 18, alignItems: "center" },
  emptyTitle: { fontSize: 14, fontWeight: "700" as const, marginBottom: 4 },
  emptySubtitle: { fontSize: 12, lineHeight: 17, textAlign: "center" },
});

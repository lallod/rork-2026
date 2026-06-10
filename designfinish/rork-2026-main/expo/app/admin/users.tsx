import React, { useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, Platform } from "react-native";
import * as Haptics from "@/lib/ui/haptics";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck, BadgeCheck, Crown, Eye, EyeOff, Filter, UserCog, AlertTriangle, RotateCcw } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AdminLockedView from "@/components/AdminLockedView";
import type { UserProfile } from "@/mocks/users";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import { updateLiveUserStatus } from "@/lib/api/admin";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId } from "@/lib/api/userIds";
import {
  fetchLocalAdminProfileState,
  mergeLocalAdminProfileState,
  saveLocalAdminProfileState,
  updateLocalAdminProfileState,
  type LocalAdminProfileState,
} from "@/lib/profiles/localAdminProfileState";

type UserFilter = "all" | "verified" | "premium" | "incomplete" | "hidden";
type UserRole = NonNullable<UserProfile["role"]>;
type LocalProfileOverrides = Record<string, Partial<UserProfile>>;

const roleOrder: UserRole[] = ["member", "business", "organization", "admin"];

function getNextRole(role: UserProfile["role"]): UserRole {
  const currentIndex = roleOrder.indexOf(role ?? "member");
  return roleOrder[(currentIndex + 1) % roleOrder.length];
}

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
  const { allProfiles, currentUser, isLoading } = useAppData();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<UserFilter>("all");
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [localStatus, setLocalStatus] = useState<Record<string, string>>({});
  const [profileOverrides, setProfileOverrides] = useState<LocalProfileOverrides>({});
  const [pendingActionKeys, setPendingActionKeys] = useState<Set<string>>(() => new Set());
  const [isResettingDemoOverrides, setIsResettingDemoOverrides] = useState(false);
  const isLiveMode = dataSourceMode === "live";

  const localAdminProfileStateQuery = useQuery({
    queryKey: queryKeys.profiles.localAdminState,
    queryFn: fetchLocalAdminProfileState,
    enabled: !isLiveMode && isAdmin,
    staleTime: 0,
    refetchOnMount: "always",
  });

  const effectiveProfileOverrides = useMemo(() => (
    mergeLocalAdminProfileState(localAdminProfileStateQuery.data ?? {}, profileOverrides)
  ), [localAdminProfileStateQuery.data, profileOverrides]);

  const effectiveProfiles = useMemo(() => {
    return allProfiles.map((profile) => ({ ...profile, ...(effectiveProfileOverrides[profile.id] ?? {}) }));
  }, [allProfiles, effectiveProfileOverrides]);

  const enriched = useMemo(() => {
    return effectiveProfiles.map((p) => ({ profile: p, completion: getCompletion(p) }));
  }, [effectiveProfiles]);

  const filtered = useMemo(() => {
    return enriched.filter(({ profile, completion }) => {
      if (filter === "verified") return profile.verified;
      if (filter === "premium") return profile.premium;
      if (filter === "incomplete") return completion < 60;
      if (filter === "hidden") return profile.profileVisibility === "none";
      return true;
    });
  }, [enriched, filter]);

  const verifiedCount = useMemo(() => effectiveProfiles.filter((p) => p.verified).length, [effectiveProfiles]);
  const premiumCount = useMemo(() => effectiveProfiles.filter((p) => p.premium).length, [effectiveProfiles]);

  const triggerHaptic = () => {
    if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const handleAction = (userId: string, action: "verify" | "role" | "suspend") => {
    const actionKey = `${userId}:${action}`;
    if (pendingActionKeys.has(actionKey)) return;
    setPendingActionKeys((previous) => new Set(previous).add(actionKey));
    triggerHaptic();
    if (action !== "verify" && isSameLiveUserId(userId, currentUser.id)) {
      setPendingActionKeys((previous) => {
        const next = new Set(previous);
        next.delete(actionKey);
        return next;
      });
      setActionNotice("You cannot change your own role or suspension status");
      return;
    }

    const currentProfile = effectiveProfiles.find((profile) => profile.id === userId);
    const nextRole = action === "role" ? getNextRole(currentProfile?.role) : undefined;
    const isCurrentlySuspended = currentProfile?.accountStatus === "suspended" || currentProfile?.profileVisibility === "none";
    const optimisticUpdate: Partial<UserProfile> = action === "verify"
      ? { verified: true }
      : action === "role"
        ? { role: nextRole }
        : {
          accountStatus: isCurrentlySuspended ? "active" : "suspended",
          profileVisibility: isCurrentlySuspended ? "everyone" : "none",
          online: isCurrentlySuspended ? currentProfile?.online ?? false : false,
        };
    const label = action === "verify"
      ? "Verification approved"
      : action === "role"
        ? `Role changed to ${nextRole}`
        : isCurrentlySuspended
          ? "Suspension removed"
          : "User suspended";
    const previousStatus = localStatus[userId];
    const previousOverride = profileOverrides[userId];
    setProfileOverrides((prev) => ({ ...prev, [userId]: { ...(prev[userId] ?? {}), ...optimisticUpdate } }));
    setLocalStatus((prev) => ({ ...prev, [userId]: label }));
    setActionNotice(`${label} for user ${userId}`);
    if (isLiveMode) {
      void updateLiveUserStatus(userId, action).then((updatedUser) => {
        setProfileOverrides((prev) => ({ ...prev, [updatedUser.id]: updatedUser }));
        queryClient.setQueryData<UserProfile[]>(queryKeys.profiles.live, (previous = []) => previous.map((profile) => profile.id === updatedUser.id ? updatedUser : profile));
        queryClient.setQueryData<UserProfile>(queryKeys.profiles.currentUser, (previous) => previous?.id === updatedUser.id ? updatedUser : previous);
        void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live });
        void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.currentUser });
      }).catch(() => {
        setProfileOverrides((prev) => {
          const next = { ...prev };
          if (previousOverride) {
            next[userId] = previousOverride;
          } else {
            delete next[userId];
          }
          return next;
        });
        setLocalStatus((prev) => {
          const next = { ...prev };
          if (previousStatus) {
            next[userId] = previousStatus;
          } else {
            delete next[userId];
          }
          return next;
        });
        setActionNotice(`Update failed for user ${userId}`);
      }).finally(() => {
        setPendingActionKeys((previous) => {
          const next = new Set(previous);
          next.delete(actionKey);
          return next;
        });
      });
      return;
    }

    void updateLocalAdminProfileState(userId, optimisticUpdate).then((nextProfileState) => {
      queryClient.setQueryData<LocalAdminProfileState>(queryKeys.profiles.localAdminState, nextProfileState);
      setActionNotice(`${label} saved for user ${userId}`);
    }).catch(() => {
      setProfileOverrides((prev) => {
        const next = { ...prev };
        if (previousOverride) {
          next[userId] = previousOverride;
        } else {
          delete next[userId];
        }
        return next;
      });
      setLocalStatus((prev) => {
        const next = { ...prev };
        if (previousStatus) {
          next[userId] = previousStatus;
        } else {
          delete next[userId];
        }
        return next;
      });
      setActionNotice(`Local update failed for user ${userId}`);
    }).finally(() => {
      setPendingActionKeys((previous) => {
        const next = new Set(previous);
        next.delete(actionKey);
        return next;
      });
    });
  };

  const resetLocalDemoUserOverrides = () => {
    if (isLiveMode || isResettingDemoOverrides) {
      return;
    }

    setIsResettingDemoOverrides(true);
    triggerHaptic();
    const previousProfileOverrides = profileOverrides;
    const previousLocalStatus = localStatus;
    const previousAdminState = localAdminProfileStateQuery.data ?? {};
    setProfileOverrides({});
    setLocalStatus({});
    queryClient.setQueryData<LocalAdminProfileState>(queryKeys.profiles.localAdminState, {});
    setActionNotice("Demo user overrides reset");
    void saveLocalAdminProfileState({}).catch(() => {
      setProfileOverrides(previousProfileOverrides);
      setLocalStatus(previousLocalStatus);
      queryClient.setQueryData<LocalAdminProfileState>(queryKeys.profiles.localAdminState, previousAdminState);
      setActionNotice("Could not reset demo user overrides");
    }).finally(() => setIsResettingDemoOverrides(false));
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
              accessibilityRole="radio"
              accessibilityLabel={`Filter admin users by ${f.label}`}
              accessibilityState={{ checked: active }}
              aria-checked={active}
              onPress={() => { triggerHaptic(); setFilter(f.id); }}
              style={[styles.filterChip, { backgroundColor: active ? colors.primary : colors.card, borderColor: active ? colors.primary : colors.cardBorder }]}
              activeOpacity={0.7}
            >
              <Text style={[styles.filterChipText, { color: active ? colors.primaryButtonText : colors.foreground }]}>{f.label}</Text>
            </TouchableOpacity>
          );
        })}
        {!isLiveMode ? (
          <TouchableOpacity
            testID="admin-users-reset-demo-overrides"
            accessibilityRole="button"
            accessibilityLabel="Reset demo user overrides"
            accessibilityState={{ disabled: isResettingDemoOverrides, busy: isResettingDemoOverrides }}
            aria-disabled={isResettingDemoOverrides}
            disabled={isResettingDemoOverrides}
            onPress={resetLocalDemoUserOverrides}
            style={[styles.resetButton, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }, isResettingDemoOverrides && styles.disabledActionBtn]}
            activeOpacity={isResettingDemoOverrides ? 1 : 0.7}
          >
            <RotateCcw size={13} color={colors.primary} />
            <Text style={[styles.resetButtonText, { color: isResettingDemoOverrides ? colors.mutedForeground : colors.primary }]}>{isResettingDemoOverrides ? "Resetting..." : "Reset demo"}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {isLoading && (
        <View style={[styles.loadingCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>Loading profiles...</Text>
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
          const isCurrentUser = isSameLiveUserId(profile.id, currentUser.id);
          const canChangeAccess = !isCurrentUser;
          const displayedRole = profile.role && profile.role !== "member" ? profile.role : null;
          const isVerifyPending = pendingActionKeys.has(`${profile.id}:verify`);
          const isRolePending = pendingActionKeys.has(`${profile.id}:role`);
          const isSuspendPending = pendingActionKeys.has(`${profile.id}:suspend`);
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
                <View style={styles.statusPillStack}>
                  {displayedRole ? (
                    <View style={[styles.visibilityPill, { backgroundColor: colors.info + "14" }]}>
                      <UserCog size={11} color={colors.info} />
                      <Text style={[styles.pillText, { color: colors.info }]}>{displayedRole}</Text>
                    </View>
                  ) : null}
                  <View style={[styles.visibilityPill, { backgroundColor: profile.profileVisibility === "none" ? colors.destructive + "18" : colors.success + "18" }]}>
                    {profile.profileVisibility === "none" ? <EyeOff size={11} color={colors.destructive} /> : <Eye size={11} color={colors.success} />}
                    <Text style={[styles.pillText, { color: profile.profileVisibility === "none" ? colors.destructive : colors.success }]}>{profile.accountStatus === "suspended" ? "suspended" : profile.profileVisibility}</Text>
                  </View>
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
                <TouchableOpacity
                  testID={`admin-user-verify-${profile.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={profile.verified ? `${profile.name} is verified` : `Verify ${profile.name}`}
                  style={[styles.actionBtn, { backgroundColor: profile.verified ? colors.success + "14" : colors.secondary }, (profile.verified || isVerifyPending) && styles.disabledActionBtn]}
                  activeOpacity={profile.verified || isVerifyPending ? 1 : 0.7}
                  disabled={profile.verified || isVerifyPending}
                  accessibilityState={{ disabled: profile.verified || isVerifyPending, busy: isVerifyPending }}
                  aria-disabled={profile.verified || isVerifyPending}
                  onPress={() => handleAction(profile.id, "verify")}
                >
                  <ShieldCheck size={13} color={profile.verified ? colors.success : isVerifyPending ? colors.mutedForeground : colors.foreground} />
                  <Text style={[styles.actionText, { color: profile.verified ? colors.success : isVerifyPending ? colors.mutedForeground : colors.foreground }]}>{isVerifyPending ? "Saving..." : profile.verified ? "Verified" : "Verify"}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID={`admin-user-role-${profile.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Change ${profile.name} role`}
                  style={[styles.actionBtn, { backgroundColor: colors.secondary }, (!canChangeAccess || isRolePending) && styles.disabledActionBtn]}
                  activeOpacity={!canChangeAccess || isRolePending ? 1 : 0.7}
                  disabled={!canChangeAccess || isRolePending}
                  accessibilityState={{ disabled: !canChangeAccess || isRolePending, busy: isRolePending }}
                  aria-disabled={!canChangeAccess || isRolePending}
                  onPress={() => handleAction(profile.id, "role")}
                >
                  <UserCog size={13} color={canChangeAccess && !isRolePending ? colors.foreground : colors.mutedForeground} />
                  <Text style={[styles.actionText, { color: canChangeAccess && !isRolePending ? colors.foreground : colors.mutedForeground }]}>{isRolePending ? "Saving..." : "Role"}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID={`admin-user-suspend-${profile.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${profile.accountStatus === "suspended" || profile.profileVisibility === "none" ? "Unsuspend" : "Suspend"} ${profile.name}`}
                  style={[styles.actionBtn, { backgroundColor: colors.destructive + "14" }, (!canChangeAccess || isSuspendPending) && styles.disabledActionBtn]}
                  activeOpacity={!canChangeAccess || isSuspendPending ? 1 : 0.7}
                  disabled={!canChangeAccess || isSuspendPending}
                  accessibilityState={{ disabled: !canChangeAccess || isSuspendPending, busy: isSuspendPending }}
                  aria-disabled={!canChangeAccess || isSuspendPending}
                  onPress={() => handleAction(profile.id, "suspend")}
                >
                  {profile.accountStatus === "suspended" || profile.profileVisibility === "none" ? <Eye size={13} color={canChangeAccess && !isSuspendPending ? colors.destructive : colors.mutedForeground} /> : <EyeOff size={13} color={canChangeAccess && !isSuspendPending ? colors.destructive : colors.mutedForeground} />}
                  <Text style={[styles.actionText, { color: canChangeAccess && !isSuspendPending ? colors.destructive : colors.mutedForeground }]}>{isSuspendPending ? "Saving..." : profile.accountStatus === "suspended" || profile.profileVisibility === "none" ? "Unsuspend" : "Suspend"}</Text>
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
  filterChip: { minHeight: 36, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, justifyContent: "center" },
  filterChipText: { fontSize: 12, fontWeight: "700" as const },
  resetButton: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1 },
  resetButtonText: { fontSize: 12, fontWeight: "800" as const },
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
  statusPillStack: { alignItems: "flex-end", gap: 5 },
  pillText: { fontSize: 10, fontWeight: "700" as const, textTransform: "capitalize" as const },
  completionRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  completionLabel: { fontSize: 11, fontWeight: "600" as const, flex: 1 },
  completionBar: { width: 100, height: 6, borderRadius: 3, overflow: "hidden" },
  completionFill: { height: "100%", borderRadius: 3 },
  completionPct: { fontSize: 11, fontWeight: "700" as const, minWidth: 32, textAlign: "right" },
  warnRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 10 },
  warnText: { fontSize: 11, fontWeight: "700" as const },
  actionRow: { flexDirection: "row", gap: 8 },
  actionBtn: { flex: 1, minHeight: 38, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingVertical: 9, borderRadius: 12 },
  disabledActionBtn: { opacity: 0.72 },
  actionText: { fontSize: 12, fontWeight: "700" as const },
  empty: { borderRadius: 18, borderWidth: 1, padding: 18, alignItems: "center" },
  emptyTitle: { fontSize: 14, fontWeight: "700" as const, marginBottom: 4 },
  emptySubtitle: { fontSize: 12, lineHeight: 17, textAlign: "center" },
});

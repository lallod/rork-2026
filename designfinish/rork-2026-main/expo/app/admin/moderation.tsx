import React, { useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Platform } from "react-native";
import * as Haptics from "@/lib/ui/haptics";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert, ShieldCheck, X, Clock, Filter, User, FileText, Calendar, MessageCircle, HelpCircle } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { ModerationCategory, ModerationItem, ModerationStatus } from "@/mocks/moderation";
import AdminLockedView from "@/components/AdminLockedView";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import { fetchLiveModerationItems, updateLiveModerationItem } from "@/lib/api/admin";
import { queryKeys } from "@/lib/api/queryKeys";
import { fetchLocalModerationItems, fetchLocalModerationItemsForWrite, saveLocalModerationItems } from "@/lib/moderation/localModeration";

type StatusFilter = ModerationStatus | "all";

const categoryIcon: Record<ModerationCategory, typeof User> = {
  profile: User,
  post: FileText,
  question: HelpCircle,
  event: Calendar,
  message: MessageCircle,
  service: FileText,
};

export default function AdminModerationScreen() {
  const { colors } = useTheme();
  const { isAdmin, dataSourceMode, hasLoadedStoredAccess } = useAppAccess();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<StatusFilter>("open");
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [pendingActionIds, setPendingActionIds] = useState<Set<string>>(() => new Set());
  const isLiveMode = dataSourceMode === "live";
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
  const items = useMemo(() => isLiveMode ? (liveModerationQuery.data ?? []) : (localModerationQuery.data ?? []), [isLiveMode, liveModerationQuery.data, localModerationQuery.data]);

  const filtered = useMemo(() => {
    return items.filter((m) => filter === "all" ? true : m.status === filter);
  }, [items, filter]);

  const openCount = useMemo(() => items.filter((m) => m.status === "open").length, [items]);
  const reviewCount = useMemo(() => items.filter((m) => m.status === "in_review").length, [items]);
  const resolvedCount = useMemo(() => items.filter((m) => m.status === "resolved").length, [items]);
  const dismissedCount = useMemo(() => items.filter((m) => m.status === "dismissed").length, [items]);

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    if (Platform.OS !== "web") void Haptics.impactAsync(style);
  };

  const handleResolve = async (id: string, action: "resolve" | "dismiss") => {
    if (pendingActionIds.has(id)) return;
    setPendingActionIds((previous) => new Set(previous).add(id));
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    const previousItems = items;
    const nextLocalItems = items.map((m) => m.id === id ? { ...m, status: action === "resolve" ? "resolved" as const : "dismissed" as const } : m);
    if (!isLiveMode) {
      queryClient.setQueryData(queryKeys.admin.moderationLocal, nextLocalItems);
      try {
        const persistedItems = await fetchLocalModerationItemsForWrite().catch(() => previousItems);
        const hasPersistedItem = persistedItems.some((m) => m.id === id);
        const nextPersistedItems = hasPersistedItem
          ? persistedItems.map((m) => m.id === id ? { ...m, status: action === "resolve" ? "resolved" as const : "dismissed" as const } : m)
          : nextLocalItems;
        await saveLocalModerationItems(nextPersistedItems);
      } catch {
        queryClient.setQueryData(queryKeys.admin.moderationLocal, previousItems);
        setActionNotice(`Could not save moderation update for ${id}`);
        setPendingActionIds((previous) => {
          const next = new Set(previous);
          next.delete(id);
          return next;
        });
        return;
      }
    }
    setActionNotice(action === "resolve" ? `Resolved moderation item ${id}` : `Dismissed moderation item ${id}`);
    if (isLiveMode) {
      queryClient.setQueryData<ModerationItem[]>(queryKeys.admin.moderation, (prev = []) => prev.map((m) => m.id === id ? { ...m, status: action === "resolve" ? "resolved" : "dismissed" } : m));
      void updateLiveModerationItem(id, action).then(() => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.admin.moderation });
      }).catch(() => {
        queryClient.setQueryData(queryKeys.admin.moderation, previousItems);
        setActionNotice(`Moderation update failed for ${id}`);
      }).finally(() => {
        setPendingActionIds((previous) => {
          const next = new Set(previous);
          next.delete(id);
          return next;
        });
      });
      return;
    }

    setPendingActionIds((previous) => {
      const next = new Set(previous);
      next.delete(id);
      return next;
    });
  };

  const filters: { id: StatusFilter; label: string }[] = [
    { id: "open", label: `Open - ${openCount}` },
    { id: "in_review", label: `In review - ${reviewCount}` },
    { id: "resolved", label: `Resolved - ${resolvedCount}` },
    { id: "dismissed", label: `Dismissed - ${dismissedCount}` },
    { id: "all", label: "All" },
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
        <View style={[styles.statCard, { backgroundColor: colors.destructive + "12", borderColor: colors.destructive + "33" }]}>
          <Text style={[styles.statValue, { color: colors.destructive }]}>{openCount}</Text>
          <Text style={[styles.statLabel, { color: colors.destructive }]}>Open</Text>
        </View>
        <View style={[styles.statCard, { backgroundColor: colors.warning + "12", borderColor: colors.warning + "33" }]}>
          <Text style={[styles.statValue, { color: colors.warning }]}>{reviewCount}</Text>
          <Text style={[styles.statLabel, { color: colors.warning }]}>In review</Text>
        </View>
        <View style={[styles.statCard, { backgroundColor: colors.success + "12", borderColor: colors.success + "33" }]}>
          <Text style={[styles.statValue, { color: colors.success }]}>{resolvedCount}</Text>
          <Text style={[styles.statLabel, { color: colors.success }]}>Resolved</Text>
        </View>
      </View>

      <View style={styles.filterRow}>
        <Filter size={14} color={colors.mutedForeground} />
        {filters.map((f) => {
          const active = filter === f.id;
          return (
            <TouchableOpacity
              key={f.id}
              testID={`admin-mod-filter-${f.id}`}
              accessibilityRole="radio"
              accessibilityLabel={`Filter moderation reports by ${f.label}`}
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
      </View>

      {actionNotice && (
        <View style={[styles.noticeCard, { backgroundColor: colors.primary + "14", borderColor: colors.primary + "33" }]}>
          <Text style={[styles.noticeText, { color: colors.primary }]}>{actionNotice}</Text>
        </View>
      )}

      {isLiveMode && liveModerationQuery.isLoading && (
        <View style={[styles.noticeCard, { backgroundColor: colors.info + "12", borderColor: colors.info + "33" }]}>
          <Text style={[styles.noticeText, { color: colors.info }]}>Loading reports...</Text>
        </View>
      )}

      <View style={styles.list}>
        {filtered.map((item) => {
          const Icon = categoryIcon[item.category];
          const severityColor = item.severity === "high" ? colors.destructive : item.severity === "medium" ? colors.warning : colors.info;
          const statusColor = item.status === "open" ? colors.destructive : item.status === "in_review" ? colors.warning : item.status === "resolved" ? colors.success : colors.mutedForeground;
          const isActionPending = pendingActionIds.has(item.id);
          return (
            <View key={item.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} testID={`admin-mod-${item.id}`}>
              <View style={styles.cardHeader}>
                <View style={[styles.iconWrap, { backgroundColor: severityColor + "18" }]}>
                  <Icon size={16} color={severityColor} />
                </View>
                <View style={styles.cardHeaderContent}>
                  <View style={styles.titleRow}>
                    <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1}>{item.title}</Text>
                    <View style={[styles.statusPill, { backgroundColor: statusColor + "18" }]}>
                      <Text style={[styles.statusText, { color: statusColor }]}>{item.status.replace("_", " ")}</Text>
                    </View>
                  </View>
                  <Text style={[styles.target, { color: colors.mutedForeground }]} numberOfLines={1}>{item.target} - {item.category}</Text>
                </View>
              </View>

              <Text style={[styles.reason, { color: colors.foreground }]}>{item.reason}</Text>

              <View style={styles.metaRow}>
                <View style={styles.metaItem}>
                  <Clock size={11} color={colors.mutedForeground} />
                  <Text style={[styles.metaText, { color: colors.mutedForeground }]}>{item.reportedAt}</Text>
                </View>
                <View style={styles.metaItem}>
                  <ShieldAlert size={11} color={severityColor} />
                  <Text style={[styles.metaText, { color: severityColor }]}>{item.severity}</Text>
                </View>
                <View style={styles.metaItem}>
                  <Text style={[styles.metaText, { color: colors.mutedForeground }]}>by {item.reportedBy}</Text>
                </View>
              </View>

              {item.status !== "resolved" && item.status !== "dismissed" && (
                <View style={styles.actionRow}>
                  <TouchableOpacity testID={`admin-mod-resolve-${item.id}`} accessibilityRole="button" accessibilityLabel={`Resolve report ${item.title}`} accessibilityState={{ disabled: isActionPending, busy: isActionPending }} aria-disabled={isActionPending} disabled={isActionPending} style={[styles.actionBtn, { backgroundColor: colors.success }, isActionPending && styles.disabledAction]} activeOpacity={isActionPending ? 1 : 0.7} onPress={() => { void handleResolve(item.id, "resolve"); }}>
                    <ShieldCheck size={13} color={colors.primaryButtonText} />
                    <Text style={[styles.actionText, { color: colors.primaryButtonText }]}>{isActionPending ? "Saving..." : "Resolve"}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity testID={`admin-mod-dismiss-${item.id}`} accessibilityRole="button" accessibilityLabel={`Dismiss report ${item.title}`} accessibilityState={{ disabled: isActionPending, busy: isActionPending }} aria-disabled={isActionPending} disabled={isActionPending} style={[styles.actionBtn, { backgroundColor: colors.secondary }, isActionPending && styles.disabledAction]} activeOpacity={isActionPending ? 1 : 0.7} onPress={() => { void handleResolve(item.id, "dismiss"); }}>
                    <X size={13} color={colors.foreground} />
                    <Text style={[styles.actionText, { color: colors.foreground }]}>{isActionPending ? "Saving..." : "Dismiss"}</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
        })}

        {filtered.length === 0 && (
          <View style={[styles.empty, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <ShieldCheck size={28} color={colors.success} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{liveModerationQuery.isLoading ? "Loading reports..." : liveModerationQuery.isError ? "Could not load reports" : "Inbox is clear"}</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>{liveModerationQuery.isError ? "Connection unavailable. Try again in a moment." : "No items in this state."}</Text>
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
  statValue: { fontSize: 20, fontWeight: "800" as const, marginBottom: 4 },
  statLabel: { fontSize: 11, fontWeight: "700" as const },
  filterRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  filterChip: { minHeight: 36, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, justifyContent: "center" },
  filterChipText: { fontSize: 12, fontWeight: "700" as const },
  noticeCard: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  noticeText: { fontSize: 12, fontWeight: "800" as const },
  list: { gap: 12 },
  card: { borderRadius: 20, borderWidth: 1, padding: 14, gap: 10 },
  cardHeader: { flexDirection: "row", gap: 12, alignItems: "center" },
  iconWrap: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  cardHeaderContent: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  title: { flex: 1, fontSize: 14, fontWeight: "700" as const },
  statusPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  statusText: { fontSize: 10, fontWeight: "700" as const, textTransform: "uppercase" as const, letterSpacing: 0.4 },
  target: { fontSize: 12 },
  reason: { fontSize: 13, lineHeight: 18 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 12, flexWrap: "wrap" },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: { fontSize: 11, fontWeight: "600" as const },
  actionRow: { flexDirection: "row", gap: 8 },
  actionBtn: { flex: 1, minHeight: 38, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingVertical: 9, borderRadius: 12 },
  disabledAction: { opacity: 0.55 },
  actionText: { fontSize: 12, fontWeight: "700" as const },
  empty: { borderRadius: 18, borderWidth: 1, padding: 24, alignItems: "center", gap: 8 },
  emptyTitle: { fontSize: 15, fontWeight: "800" as const },
  emptySubtitle: { fontSize: 12, lineHeight: 17, textAlign: "center" },
});

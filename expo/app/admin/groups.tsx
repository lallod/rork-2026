import React, { useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, Platform } from "react-native";
import * as Haptics from "expo-haptics";
import { Lock, Globe2, Users, MessageSquare, ShieldCheck, Pin, Trash2, Filter } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { mockGroups } from "@/mocks/groups";
import AdminLockedView from "@/components/AdminLockedView";

type GroupFilter = "all" | "private" | "public" | "joined";

export default function AdminGroupsScreen() {
  const { colors } = useTheme();
  const { isAdmin, dataSourceMode } = useAppAccess();
  const [filter, setFilter] = useState<GroupFilter>("all");

  const filtered = useMemo(() => {
    return mockGroups.filter((g) => {
      if (filter === "private") return g.isPrivate;
      if (filter === "public") return !g.isPrivate;
      if (filter === "joined") return g.isJoined;
      return true;
    });
  }, [filter]);

  const totalMembers = useMemo(() => mockGroups.reduce((acc, g) => acc + g.members, 0), []);
  const totalPosts = useMemo(() => mockGroups.reduce((acc, g) => acc + g.posts, 0), []);

  const triggerHaptic = () => {
    if (Platform.OS !== "web") {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  };

  const handleAction = (groupId: string, action: string) => {
    triggerHaptic();
    console.log("[AdminGroups] action", { groupId, action, dataSourceMode });
  };

  const filters: { id: GroupFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "public", label: "Public" },
    { id: "private", label: "Private" },
    { id: "joined", label: "Joined" },
  ];

  if (!isAdmin) return <AdminLockedView />;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={styles.content}>
      <View style={[styles.statsRow]}>
        <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.statValue, { color: colors.foreground }]}>{mockGroups.length}</Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Groups</Text>
        </View>
        <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.statValue, { color: colors.foreground }]}>{totalMembers.toLocaleString()}</Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Members</Text>
        </View>
        <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.statValue, { color: colors.foreground }]}>{totalPosts.toLocaleString()}</Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Posts</Text>
        </View>
      </View>

      <View style={styles.filterRow}>
        <Filter size={14} color={colors.mutedForeground} />
        {filters.map((f) => {
          const active = filter === f.id;
          return (
            <TouchableOpacity
              key={f.id}
              testID={`admin-groups-filter-${f.id}`}
              onPress={() => {
                triggerHaptic();
                setFilter(f.id);
              }}
              style={[styles.filterChip, { backgroundColor: active ? colors.primary : colors.card, borderColor: active ? colors.primary : colors.cardBorder }]}
              activeOpacity={0.7}
            >
              <Text style={[styles.filterChipText, { color: active ? colors.primaryButtonText : colors.foreground }]}>{f.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.list}>
        {filtered.map((group) => (
          <View key={group.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} testID={`admin-group-${group.id}`}>
            <View style={styles.cardHeader}>
              <Image source={{ uri: group.avatar }} style={styles.avatar} />
              <View style={styles.cardHeaderContent}>
                <View style={styles.cardTitleRow}>
                  <Text style={[styles.cardTitle, { color: colors.foreground }]} numberOfLines={1}>{group.name}</Text>
                  <View style={[styles.statusPill, { backgroundColor: (group.isPrivate ? colors.warning : colors.success) + "18" }]}>
                    {group.isPrivate ? <Lock size={11} color={colors.warning} /> : <Globe2 size={11} color={colors.success} />}
                    <Text style={[styles.statusPillText, { color: group.isPrivate ? colors.warning : colors.success }]}>{group.isPrivate ? "Private" : "Public"}</Text>
                  </View>
                </View>
                <Text style={[styles.cardCategory, { color: colors.mutedForeground }]}>{group.category}</Text>
              </View>
            </View>

            <Text style={[styles.cardDescription, { color: colors.mutedForeground }]} numberOfLines={2}>{group.description}</Text>

            <View style={styles.metricsRow}>
              <View style={styles.metric}>
                <Users size={13} color={colors.mutedForeground} />
                <Text style={[styles.metricText, { color: colors.foreground }]}>{group.members.toLocaleString()}</Text>
              </View>
              <View style={styles.metric}>
                <MessageSquare size={13} color={colors.mutedForeground} />
                <Text style={[styles.metricText, { color: colors.foreground }]}>{group.posts}</Text>
              </View>
              {group.isJoined && (
                <View style={[styles.joinedPill, { backgroundColor: colors.info + "18" }]}>
                  <ShieldCheck size={11} color={colors.info} />
                  <Text style={[styles.joinedPillText, { color: colors.info }]}>Member</Text>
                </View>
              )}
            </View>

            <View style={styles.actionRow}>
              <TouchableOpacity testID={`admin-group-pin-${group.id}`} style={[styles.actionBtn, { backgroundColor: colors.secondary }]} activeOpacity={0.7} onPress={() => handleAction(group.id, "pin")}>
                <Pin size={13} color={colors.foreground} />
                <Text style={[styles.actionText, { color: colors.foreground }]}>Pin</Text>
              </TouchableOpacity>
              <TouchableOpacity testID={`admin-group-moderate-${group.id}`} style={[styles.actionBtn, { backgroundColor: colors.secondary }]} activeOpacity={0.7} onPress={() => handleAction(group.id, "moderate")}>
                <ShieldCheck size={13} color={colors.foreground} />
                <Text style={[styles.actionText, { color: colors.foreground }]}>Moderate</Text>
              </TouchableOpacity>
              <TouchableOpacity testID={`admin-group-archive-${group.id}`} style={[styles.actionBtnDanger, { backgroundColor: colors.destructive + "14" }]} activeOpacity={0.7} onPress={() => handleAction(group.id, "archive")}>
                <Trash2 size={13} color={colors.destructive} />
                <Text style={[styles.actionText, { color: colors.destructive }]}>Archive</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}

        {filtered.length === 0 && (
          <View style={[styles.empty, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No groups in this filter</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>Switch filter or wait for more community activity.</Text>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32, gap: 14 },
  statsRow: { flexDirection: "row", gap: 10 },
  statCard: { flex: 1, borderRadius: 18, borderWidth: 1, padding: 12 },
  statValue: { fontSize: 18, fontWeight: "800" as const, marginBottom: 4 },
  statLabel: { fontSize: 11, fontWeight: "600" as const },
  filterRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  filterChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1 },
  filterChipText: { fontSize: 12, fontWeight: "700" as const },
  list: { gap: 12 },
  card: { borderRadius: 20, borderWidth: 1, padding: 14, gap: 12 },
  cardHeader: { flexDirection: "row", gap: 12, alignItems: "center" },
  avatar: { width: 46, height: 46, borderRadius: 14 },
  cardHeaderContent: { flex: 1 },
  cardTitleRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  cardTitle: { flex: 1, fontSize: 15, fontWeight: "700" as const },
  cardCategory: { fontSize: 12 },
  cardDescription: { fontSize: 13, lineHeight: 18 },
  statusPill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  statusPillText: { fontSize: 11, fontWeight: "700" as const },
  metricsRow: { flexDirection: "row", alignItems: "center", gap: 14, flexWrap: "wrap" },
  metric: { flexDirection: "row", alignItems: "center", gap: 5 },
  metricText: { fontSize: 12, fontWeight: "700" as const },
  joinedPill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  joinedPillText: { fontSize: 11, fontWeight: "700" as const },
  actionRow: { flexDirection: "row", gap: 8 },
  actionBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingVertical: 9, borderRadius: 12 },
  actionBtnDanger: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingVertical: 9, borderRadius: 12 },
  actionText: { fontSize: 12, fontWeight: "700" as const },
  empty: { borderRadius: 18, borderWidth: 1, padding: 18, alignItems: "center" },
  emptyTitle: { fontSize: 14, fontWeight: "700" as const, marginBottom: 4 },
  emptySubtitle: { fontSize: 12, lineHeight: 17, textAlign: "center" },
});

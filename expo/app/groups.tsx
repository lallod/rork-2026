import React, { useState, useCallback } from "react";
import { View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput } from "react-native";
import { Stack, router } from "expo-router";
import { Image } from "expo-image";
import { Search, Users, Lock, Calendar, ArrowRight, Database, ShieldCheck, Sparkles } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { mockGroups, Group } from "@/mocks/groups";

const CATEGORIES = ["All", "Art & Culture", "Technology", "Food", "Education", "Dating", "Events"];

export default function GroupsScreen() {
  const { colors } = useTheme();
  const { isAdmin, dataSourceMode } = useAppAccess();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [groups, setGroups] = useState<Group[]>(mockGroups);

  const filteredGroups = groups.filter((g) => {
    const matchesSearch = g.name.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = selectedCategory === "All" || g.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  const toggleJoin = useCallback((groupId: string) => {
    setGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, isJoined: !g.isJoined } : g)));
  }, []);

  const renderGroup = useCallback(({ item }: { item: Group }) => (
    <TouchableOpacity style={[styles.groupCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.7}>
      <Image source={{ uri: item.cover }} style={[styles.groupCover, { backgroundColor: colors.secondary }]} contentFit="cover" transition={200} />
      <View style={styles.groupBody}>
        <View style={styles.groupHeaderRow}>
          <Image source={{ uri: item.avatar }} style={[styles.groupAvatar, { borderColor: colors.card, backgroundColor: colors.secondary }]} contentFit="cover" />
          <View style={styles.groupInfo}>
            <View style={styles.groupNameRow}>
              <Text style={[styles.groupName, { color: colors.foreground }]} numberOfLines={1}>{item.name}</Text>
              {item.isPrivate && <Lock size={12} color={colors.mutedForeground} />}
            </View>
            <View style={styles.groupMeta}>
              <Users size={11} color={colors.mutedForeground} />
              <Text style={[styles.groupMetaText, { color: colors.mutedForeground }]}>{item.members.toLocaleString()} members</Text>
              <View style={[styles.metaDot, { backgroundColor: colors.mutedForeground }]} />
              <Text style={[styles.groupMetaText, { color: colors.mutedForeground }]}>{item.posts} posts</Text>
            </View>
          </View>
        </View>
        <Text style={[styles.groupDesc, { color: colors.textSecondary }]} numberOfLines={2}>{item.description}</Text>
        <View style={styles.groupFooter}>
          <View style={[styles.categoryPill, { backgroundColor: colors.mutedForeground + "1F" }]}>
            <Text style={[styles.categoryText, { color: colors.mutedForeground }]}>{item.category}</Text>
          </View>
          <TouchableOpacity style={[styles.joinBtn, { backgroundColor: colors.primary }, item.isJoined && { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.border }]} onPress={() => toggleJoin(item.id)} activeOpacity={0.7}>
            <Text style={[styles.joinBtnText, { color: colors.primaryButtonText }, item.isJoined && { color: colors.mutedForeground }]}>{item.isJoined ? "Joined" : "Join"}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </TouchableOpacity>
  ), [toggleJoin, colors]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: true, title: "Groups", headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground, headerShadowVisible: false, headerTitleStyle: { fontWeight: "700" as const, fontSize: 17 }, headerRight: () => (
        <TouchableOpacity testID="groups-header-events-nav" style={[styles.headerAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.7} onPress={() => router.push("/events")}>
          <Calendar size={15} color={colors.primary} />
          <Text style={[styles.headerActionText, { color: colors.foreground }]}>Events</Text>
        </TouchableOpacity>
      ) }} />
      <View style={styles.searchContainer}>
        <View style={[styles.searchBar, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Search size={18} color={colors.mutedForeground} />
          <TextInput style={[styles.searchInput, { color: colors.foreground }]} placeholder="Search groups..." placeholderTextColor={colors.mutedForeground} value={searchQuery} onChangeText={setSearchQuery} />
        </View>
      </View>
      <FlatList data={filteredGroups} keyExtractor={(item) => item.id} renderItem={renderGroup} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View>
            <View style={styles.topNavWrap}>
              <TouchableOpacity testID="groups-nav-groups" style={[styles.topNavButton, { backgroundColor: colors.primary + "18", borderColor: colors.primary }]} activeOpacity={0.7}>
                <Users size={15} color={colors.primary} />
                <Text style={[styles.topNavButtonText, { color: colors.primary }]}>Groups</Text>
              </TouchableOpacity>
              <TouchableOpacity testID="groups-nav-events" style={[styles.topNavButton, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.7} onPress={() => router.push("/events")}>
                <Calendar size={15} color={colors.mutedForeground} />
                <Text style={[styles.topNavButtonText, { color: colors.foreground }]}>Events</Text>
                <ArrowRight size={14} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>

            {isAdmin && (
              <TouchableOpacity testID="groups-admin-status" style={[styles.statusCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.7} onPress={() => router.push("/admin-dashboard")}>
                <View style={[styles.statusIconWrap, { backgroundColor: (dataSourceMode === "live" ? colors.success : colors.warning) + "18" }]}>
                  {dataSourceMode === "live" ? <ShieldCheck size={16} color={colors.success} /> : <Sparkles size={16} color={colors.warning} />}
                </View>
                <View style={styles.statusContent}>
                  <Text style={[styles.statusTitle, { color: colors.foreground }]}>{dataSourceMode === "live" ? "Groups are ready for live DB mapping" : "Groups still run on demo data"}</Text>
                  <Text style={[styles.statusSubtitle, { color: colors.mutedForeground }]}>Open admin dashboard to map live group membership, moderation and creation flow.</Text>
                </View>
                <Database size={16} color={dataSourceMode === "live" ? colors.success : colors.warning} />
              </TouchableOpacity>
            )}

            <View style={styles.categoriesScroll}>
              {CATEGORIES.map((cat) => (
                <TouchableOpacity key={cat} style={[styles.catChip, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selectedCategory === cat && { backgroundColor: colors.primary + "1F", borderColor: colors.primary }]} onPress={() => setSelectedCategory(cat)} activeOpacity={0.7}>
                  <Text style={[styles.catChipText, { color: colors.mutedForeground }, selectedCategory === cat && { color: colors.primary }]}>{cat}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyState}><Users size={40} color={colors.border} /><Text style={[styles.emptyTitle, { color: colors.foreground }]}>No groups found</Text><Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>Try a different search or category</Text></View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  searchContainer: { paddingHorizontal: 16, paddingBottom: 6 },
  headerAction: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 7, borderWidth: 1 },
  headerActionText: { fontSize: 12, fontWeight: "700" as const },
  topNavWrap: { flexDirection: "row", paddingHorizontal: 16, gap: 10, marginBottom: 12 },
  topNavButton: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1 },
  topNavButtonText: { fontSize: 13, fontWeight: "700" as const },
  statusCard: { marginHorizontal: 16, marginBottom: 12, borderRadius: 18, borderWidth: 1, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  statusIconWrap: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  statusContent: { flex: 1 },
  statusTitle: { fontSize: 14, fontWeight: "700" as const, marginBottom: 3 },
  statusSubtitle: { fontSize: 12, lineHeight: 17 },
  searchBar: { flexDirection: "row", alignItems: "center", borderRadius: 24, paddingHorizontal: 14, paddingVertical: 10, gap: 8, borderWidth: StyleSheet.hairlineWidth },
  searchInput: { flex: 1, fontSize: 14 },
  categoriesScroll: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 16, gap: 6, marginBottom: 12 },
  catChip: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 7, borderWidth: 1 },
  catChipText: { fontSize: 12, fontWeight: "600" as const },
  list: { paddingBottom: 24 },
  groupCard: { marginHorizontal: 16, marginBottom: 14, borderRadius: 16, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth },
  groupCover: { width: "100%", height: 110 },
  groupBody: { padding: 12 },
  groupHeaderRow: { flexDirection: "row", alignItems: "center", marginTop: -36, marginBottom: 10 },
  groupAvatar: { width: 52, height: 52, borderRadius: 14, borderWidth: 3 },
  groupInfo: { flex: 1, marginLeft: 10, marginTop: 20 },
  groupNameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  groupName: { fontSize: 16, fontWeight: "700" as const, flex: 1 },
  groupMeta: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 3 },
  groupMetaText: { fontSize: 11 },
  metaDot: { width: 3, height: 3, borderRadius: 2 },
  groupDesc: { fontSize: 13, lineHeight: 19, marginBottom: 10 },
  groupFooter: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  categoryPill: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  categoryText: { fontSize: 11, fontWeight: "600" as const },
  joinBtn: { borderRadius: 18, paddingHorizontal: 20, paddingVertical: 8 },
  joinBtnText: { fontSize: 13, fontWeight: "700" as const },
  emptyState: { alignItems: "center", paddingTop: 60, paddingHorizontal: 32 },
  emptyTitle: { fontSize: 18, fontWeight: "700" as const, marginTop: 16 },
  emptySubtitle: { fontSize: 14, textAlign: "center", marginTop: 6 },
});

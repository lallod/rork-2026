import React, { useCallback } from "react";
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, ScrollView, Platform, RefreshControl,
} from "react-native";
import { router } from "expo-router";
import { Search, Bell, MessageCircle, Sparkles } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { Image } from "expo-image";
import { useTheme } from "@/contexts/ThemeContext";
import { mockConversations, Conversation } from "@/mocks/conversations";
import ConversationItem from "@/components/ConversationItem";
import { useAppData } from "@/contexts/AppDataContext";

export default function MessagesScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { profiles } = useAppData();

  const newMatches = profiles.slice(0, 5).map((profile) => ({
    id: profile.id,
    name: profile.name.split(" ")[0] ?? profile.name,
    avatar: profile.avatar,
    online: profile.online,
    isNew: true,
    compatibility: profile.compatibility,
  }));

  const renderItem = useCallback(({ item, index }: { item: Conversation; index: number }) => (
    <ConversationItem conversation={item} index={index} onPress={() => router.push({ pathname: "/messages/chat", params: { userId: item.userId, userName: item.userName } })} />
  ), []);

  const keyExtractor = useCallback((item: Conversation) => item.id, []);
  const renderSeparator = useCallback(() => <View style={[styles.separator, { backgroundColor: colors.border }]} />, [colors]);

  const ListHeader = useCallback(() => (
    <View>
      <View style={styles.matchesSection}>
        <View style={styles.matchesHeader}>
          <Sparkles size={14} color={colors.accent} />
          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>New Matches</Text>
          <View style={[styles.matchCountPill, { backgroundColor: colors.accent + "18" }]}>
            <Text style={[styles.matchCountText, { color: colors.accent }]}>{newMatches.length}</Text>
          </View>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.matchesScroll}>
          {newMatches.map((match) => (
            <TouchableOpacity key={match.id} style={styles.matchItem} activeOpacity={0.7} onPress={() => router.push({ pathname: "/messages/chat", params: { userId: match.id, userName: match.name } })}>
              <View style={[styles.matchCardInner, { backgroundColor: colors.card }]}>
                <View style={[styles.matchRing, { borderColor: colors.accent }]}>
                  <Image source={{ uri: match.avatar }} style={[styles.matchAvatar, { backgroundColor: colors.secondary }]} contentFit="cover" transition={200} />
                  {match.online && <View style={[styles.matchOnlineDot, { backgroundColor: colors.onlineGreen, borderColor: colors.card }]} />}
                </View>
                <Text style={[styles.matchName, { color: colors.foreground }]} numberOfLines={1}>{match.name}</Text>
                <Text style={[styles.matchCompat, { color: colors.accent }]}>{match.compatibility}%</Text>
              </View>
              {match.isNew && <View style={[styles.newDot, { backgroundColor: colors.accent, borderColor: colors.background }]} />}
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>
      <View style={styles.conversationsHeader}>
        <Text style={[styles.conversationsLabel, { color: colors.foreground }]}>Messages</Text>
        <TouchableOpacity activeOpacity={0.7}><Text style={[styles.requestsLink, { color: colors.accent }]}>Requests (2)</Text></TouchableOpacity>
      </View>
    </View>
  ), [colors, newMatches]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {Platform.OS === "web" ? (
        <View style={[styles.customHeader, { paddingTop: 0, backgroundColor: colors.glass }]}>
          <View style={styles.headerLeft}>
            <Text style={[styles.logoText, { color: colors.primary }]}>Kurd</Text>
            <Text style={[styles.logoAccent, { color: colors.accent }]}>Love</Text>
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity style={[styles.searchButton, { backgroundColor: colors.secondary }]} activeOpacity={0.7} onPress={() => router.push("/search")}>
              <Search size={18} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity style={[styles.searchButton, { backgroundColor: colors.secondary }]} activeOpacity={0.7} onPress={() => router.push("/notifications")}>
              <Bell size={18} color={colors.primary} />
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <BlurView tint={colors.blurTint} intensity={60} style={[styles.customHeader, { paddingTop: 0 }]}>
          <View style={styles.headerLeft}>
            <Text style={[styles.logoText, { color: colors.primary }]}>Kurd</Text>
            <Text style={[styles.logoAccent, { color: colors.accent }]}>Love</Text>
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity style={[styles.searchButton, { backgroundColor: colors.secondary }]} activeOpacity={0.7} onPress={() => router.push("/search")}>
              <Search size={18} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity style={[styles.searchButton, { backgroundColor: colors.secondary }]} activeOpacity={0.7} onPress={() => router.push("/notifications")}>
              <Bell size={18} color={colors.primary} />
            </TouchableOpacity>
          </View>
        </BlurView>
      )}
      <FlatList data={mockConversations} renderItem={renderItem} keyExtractor={keyExtractor} ItemSeparatorComponent={renderSeparator} ListHeaderComponent={ListHeader} showsVerticalScrollIndicator={false} contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => console.log("Refresh messages")} tintColor={colors.accent} colors={[colors.accent]} progressBackgroundColor={colors.card} />}
        ListEmptyComponent={<View style={styles.emptyState}><MessageCircle size={40} color={colors.border} /><Text style={[styles.emptyTitle, { color: colors.foreground }]}>No conversations yet</Text><Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>Match with someone to start chatting</Text></View>}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  customHeader: { paddingHorizontal: 16, paddingTop: 0, paddingBottom: 0, marginTop: -32, zIndex: 10 },
  headerLeft: { flexDirection: "row", alignItems: "center" },
  logoText: { fontSize: 24, fontWeight: "800" as const, letterSpacing: -0.8 },
  logoAccent: { fontSize: 24, fontWeight: "800" as const, letterSpacing: -0.8, marginLeft: 1 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  searchButton: { width: 36, height: 36, borderRadius: 18, justifyContent: "center", alignItems: "center" },
  matchesSection: { paddingTop: 4, paddingBottom: 6 },
  matchesHeader: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16, marginBottom: 10 },
  sectionLabel: { fontSize: 14, fontWeight: "700" as const, flex: 1 },
  matchCountPill: { borderRadius: 10, minWidth: 22, height: 22, justifyContent: "center", alignItems: "center", paddingHorizontal: 6 },
  matchCountText: { fontSize: 11, fontWeight: "700" as const },
  matchesScroll: { paddingHorizontal: 16, gap: 10 },
  matchItem: { alignItems: "center", position: "relative" },
  matchCardInner: { alignItems: "center", borderRadius: 18, paddingVertical: 10, paddingHorizontal: 12, minWidth: 76 },
  matchRing: { width: 52, height: 52, borderRadius: 26, borderWidth: 2, justifyContent: "center", alignItems: "center", padding: 2 },
  matchAvatar: { width: 42, height: 42, borderRadius: 21 },
  matchOnlineDot: { position: "absolute", bottom: 0, right: 0, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  matchName: { fontSize: 11, marginTop: 6, fontWeight: "600" as const, maxWidth: 60, textAlign: "center" as const },
  matchCompat: { fontSize: 10, fontWeight: "700" as const, marginTop: 2 },
  newDot: { position: "absolute", top: 4, right: 4, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  conversationsHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingTop: 6, paddingBottom: 4 },
  conversationsLabel: { fontSize: 14, fontWeight: "700" as const },
  requestsLink: { fontSize: 13, fontWeight: "600" as const },
  list: { paddingBottom: 28 },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 80 },
  emptyState: { alignItems: "center", paddingTop: 36, paddingHorizontal: 32 },
  emptyTitle: { fontSize: 18, fontWeight: "700" as const, marginTop: 16 },
  emptySubtitle: { fontSize: 14, textAlign: "center" as const, marginTop: 6 },
});

import React, { useCallback, useState } from "react";
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, ScrollView, RefreshControl,
} from "react-native";
import AuthGate from "@/components/AuthGate";
import KurdLoveHeader from "@/components/KurdLoveHeader";
import { router } from "expo-router";
import { Sparkles } from "lucide-react-native";
import { Image } from "expo-image";
import { useTheme } from "@/contexts/ThemeContext";
import { mockConversations, Conversation } from "@/mocks/conversations";
import ConversationItem from "@/components/ConversationItem";
import { useAppData } from "@/contexts/AppDataContext";

export default function MessagesScreen() {
  const { colors } = useTheme();
  const { profiles } = useAppData();
  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set());

  const handleDelete = useCallback((id: string) => {
    setDeletedIds((prev) => new Set([...prev, id]));
  }, []);

  const handleReport = useCallback((_id: string) => {}, []);
  const handleBlock = useCallback((_id: string) => {}, []);

  const newMatches = profiles.slice(0, 4);
  const matchConversations = mockConversations.filter((c) => c.category === "match" && !deletedIds.has(c.id));
  const marketplaceConversations = mockConversations.filter((c) => c.category === "marketplace" && !deletedIds.has(c.id));

  const renderConversation = useCallback(
    (item: Conversation, index: number) => (
      <ConversationItem
        key={item.id}
        conversation={item}
        index={index}
        onPress={() => router.push({ pathname: "/messages/chat", params: { userId: item.userId, userName: item.userName } })}
        onDelete={handleDelete}
        onReport={handleReport}
        onBlock={handleBlock}
      />
    ),
    [handleDelete, handleReport, handleBlock]
  );

  const ListHeader = useCallback(
    () => (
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
              <TouchableOpacity
                key={match.id}
                style={styles.matchItem}
                activeOpacity={0.7}
                onPress={() => router.push({ pathname: "/messages/chat", params: { userId: match.id, userName: match.name } })}
              >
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

        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Match Messages</Text>
        </View>
        {matchConversations.length === 0 ? (
          <Text style={[styles.emptySection, { color: colors.mutedForeground }]}>No match messages yet</Text>
        ) : (
          matchConversations.map((item, index) => renderConversation(item, index))
        )}

        <View style={[styles.sectionHeader, styles.sectionHeaderTop]}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Marketplace</Text>
        </View>
        {marketplaceConversations.length === 0 ? (
          <Text style={[styles.emptySection, { color: colors.mutedForeground }]}>No marketplace messages</Text>
        ) : (
          marketplaceConversations.map((item, index) => renderConversation(item, index + matchConversations.length))
        )}
      </View>
    ),
    [colors, newMatches, matchConversations, marketplaceConversations, renderConversation]
  );

  return (
    <AuthGate message="Sign in to view your messages">
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <KurdLoveHeader />
        <FlatList
          data={[]}
          renderItem={() => null}
          ListHeaderComponent={ListHeader}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={false}
              onRefresh={() => {}}
              tintColor={colors.accent}
              colors={[colors.accent]}
              progressBackgroundColor={colors.card}
            />
          }
        />
      </View>
    </AuthGate>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  matchesSection: { paddingTop: 4, paddingBottom: 6 },
  matchesHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  sectionLabel: { fontSize: 14, fontWeight: "700" as const, flex: 1 },
  matchCountPill: {
    borderRadius: 10,
    minWidth: 22,
    height: 22,
    justifyContent: "center",
    alignItems: "center",
  },
  matchCountText: { fontSize: 11, fontWeight: "700" as const },
  matchesScroll: { paddingHorizontal: 12, paddingBottom: 14, gap: 10 },
  matchItem: { width: 74, alignItems: "center", position: "relative" },
  matchCardInner: { width: 74, alignItems: "center", borderRadius: 18, paddingVertical: 10, paddingHorizontal: 8, gap: 6 },
  matchRing: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, padding: 2, justifyContent: "center", alignItems: "center", position: "relative" },
  matchAvatar: { width: "100%", height: "100%", borderRadius: 22 },
  matchOnlineDot: { position: "absolute", bottom: 0, right: 0, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  matchName: { fontSize: 11, fontWeight: "700" as const, textAlign: "center" },
  matchCompat: { fontSize: 10, fontWeight: "700" as const },
  newDot: { position: "absolute", top: -1, right: -1, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  sectionHeader: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8 },
  sectionHeaderTop: { paddingTop: 18 },
  sectionTitle: { fontSize: 16, fontWeight: "800" as const },
  emptySection: { paddingHorizontal: 16, paddingBottom: 6, fontSize: 13 },
  list: { paddingBottom: 20 },
});

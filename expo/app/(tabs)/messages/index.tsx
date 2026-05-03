import React, { useCallback, useState } from "react";
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, ScrollView, Platform, RefreshControl,
} from "react-native";
import { router } from "expo-router";
import { Sparkles, MessageCircleMore } from "lucide-react-native";
import { BlurView } from "expo-blur";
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

  const handleReport = useCallback((_id: string) => {
    // server call would go here
  }, []);

  const handleBlock = useCallback((_id: string) => {
    // server call would go here
  }, []);

  const newMatches = profiles.slice(0, 5).map((profile) => ({
    id: profile.id,
    name: profile.name.split(" ")[0] ?? profile.name,
    avatar: profile.avatar,
    online: profile.online,
    isNew: true,
    compatibility: profile.compatibility,
  }));

  const matchConversations = mockConversations.filter(
    (c) => c.category === "match" && !deletedIds.has(c.id)
  );
  const marketplaceConversations = mockConversations.filter(
    (c) => c.category === "marketplace" && !deletedIds.has(c.id)
  );

  const renderConversation = useCallback(
    (item: Conversation, index: number) => (
      <ConversationItem
        key={item.id}
        conversation={item}
        index={index}
        onPress={() =>
          router.push({
            pathname: "/messages/chat",
            params: { userId: item.userId, userName: item.userName },
          })
        }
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
        {/* New Matches row */}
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
                onPress={() =>
                  router.push({
                    pathname: "/messages/chat",
                    params: { userId: match.id, userName: match.name },
                  })
                }
              >
                <View style={[styles.matchCardInner, { backgroundColor: colors.card }]}>
                  <View style={[styles.matchRing, { borderColor: colors.accent }]}>
                    <Image
                      source={{ uri: match.avatar }}
                      style={[styles.matchAvatar, { backgroundColor: colors.secondary }]}
                      contentFit="cover"
                      transition={200}
                    />
                    {match.online && (
                      <View style={[styles.matchOnlineDot, { backgroundColor: colors.onlineGreen, borderColor: colors.card }]} />
                    )}
                  </View>
                  <Text style={[styles.matchName, { color: colors.foreground }]} numberOfLines={1}>
                    {match.name}
                  </Text>
                  <Text style={[styles.matchCompat, { color: colors.accent }]}>{match.compatibility}%</Text>
                </View>
                {match.isNew && (
                  <View style={[styles.newDot, { backgroundColor: colors.accent, borderColor: colors.background }]} />
                )}
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* Match Messages section */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Match Messages</Text>
        </View>
        {matchConversations.length === 0 ? (
          <Text style={[styles.emptySection, { color: colors.mutedForeground }]}>No match messages yet</Text>
        ) : (
          matchConversations.map((item, index) => renderConversation(item, index))
        )}

        {/* Marketplace section */}
        <View style={[styles.sectionHeader, styles.sectionHeaderTop]}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Marketplace</Text>
        </View>
        {marketplaceConversations.length === 0 ? (
          <Text style={[styles.emptySection, { color: colors.mutedForeground }]}>No marketplace messages</Text>
        ) : (
          marketplaceConversations.map((item, index) =>
            renderConversation(item, index + matchConversations.length)
          )
        )}
      </View>
    ),
    [colors, newMatches, matchConversations, marketplaceConversations, renderConversation]
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {Platform.OS === "web" ? (
        <View style={[styles.customHeader, { backgroundColor: colors.glass }]}>
          <View style={styles.headerLeft}>
            <View style={[styles.logoIcon, { backgroundColor: colors.primary + "22", borderColor: colors.primary + "30" }]}>
              <MessageCircleMore size={16} color={colors.primary} />
            </View>
            <Text style={[styles.logoText, { color: colors.primary }]}>Kurd</Text>
            <Text style={[styles.logoAccent, { color: colors.accent }]}>Love</Text>
          </View>
        </View>
      ) : (
        <BlurView tint={colors.blurTint} intensity={60} style={styles.customHeader}>
          <View style={styles.headerLeft}>
            <View style={[styles.logoIcon, { backgroundColor: colors.primary + "22", borderColor: colors.primary + "30" }]}>
              <MessageCircleMore size={16} color={colors.primary} />
            </View>
            <Text style={[styles.logoText, { color: colors.primary }]}>Kurd</Text>
            <Text style={[styles.logoAccent, { color: colors.accent }]}>Love</Text>
          </View>
        </BlurView>
      )}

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
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  customHeader: {
    paddingHorizontal: 16,
    paddingTop: 0,
    paddingBottom: 0,
    marginTop: -32,
    zIndex: 10,
  },
  headerLeft: { flexDirection: "row", alignItems: "center" },
  logoIcon: { width: 30, height: 30, borderRadius: 15, justifyContent: "center", alignItems: "center", marginRight: 9, borderWidth: StyleSheet.hairlineWidth },
  logoText: { fontSize: 25, fontWeight: "800" as const, letterSpacing: -1 },
  logoAccent: { fontSize: 25, fontWeight: "800" as const, letterSpacing: -1, marginLeft: 2 },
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
    paddingHorizontal: 6,
  },
  matchCountText: { fontSize: 11, fontWeight: "700" as const },
  matchesScroll: { paddingHorizontal: 16, gap: 10 },
  matchItem: { alignItems: "center", position: "relative" },
  matchCardInner: {
    alignItems: "center",
    borderRadius: 18,
    paddingVertical: 10,
    paddingHorizontal: 12,
    minWidth: 76,
  },
  matchRing: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 2,
    justifyContent: "center",
    alignItems: "center",
    padding: 2,
  },
  matchAvatar: { width: 42, height: 42, borderRadius: 21 },
  matchOnlineDot: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  matchName: {
    fontSize: 11,
    marginTop: 6,
    fontWeight: "600" as const,
    maxWidth: 60,
    textAlign: "center" as const,
  },
  matchCompat: { fontSize: 10, fontWeight: "700" as const, marginTop: 2 },
  newDot: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 4,
  },
  sectionHeaderTop: { marginTop: 8 },
  sectionTitle: { fontSize: 14, fontWeight: "700" as const },
  emptySection: {
    fontSize: 13,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  list: { paddingBottom: 28 },
});

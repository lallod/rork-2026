import React, { useCallback } from "react";
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, ScrollView, Platform, RefreshControl,
} from "react-native";
import { router } from "expo-router";
import { MessageCircle, Sparkles } from "lucide-react-native";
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

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {Platform.OS === "web" ? (
        <View style={[styles.customHeader, { paddingTop: insets.top + 2, backgroundColor: colors.glass }]}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Messages</Text>
        </View>
      ) : (
        <BlurView tint={colors.blurTint} intensity={60} style={[styles.customHeader, { paddingTop: insets.top + 2 }]}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Messages</Text>
        </BlurView>
      )}
      <FlatList data={mockConversations} renderItem={renderItem} keyExtractor={keyExtractor} ItemSeparatorComponent={renderSeparator} showsVerticalScrollIndicator={false} contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => console.log("Refresh messages")} tintColor={colors.accent} colors={[colors.accent]} progressBackgroundColor={colors.card} />}
        ListEmptyComponent={<View style={styles.emptyState}><MessageCircle size={40} color={colors.border} /><Text style={[styles.emptyTitle, { color: colors.foreground }]}>No conversations yet</Text><Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>Match with someone to start chatting</Text></View>}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  customHeader: { paddingHorizontal: 16, paddingBottom: 6, zIndex: 10 },
  headerTitle: { fontSize: 18, fontWeight: "800" as const },
  list: { paddingBottom: 28, paddingTop: 2 },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 80 },
  emptyState: { alignItems: "center", paddingTop: 36, paddingHorizontal: 32 },
  emptyTitle: { fontSize: 18, fontWeight: "700" as const, marginTop: 16 },
  emptySubtitle: { fontSize: 14, textAlign: "center" as const, marginTop: 6 },
});

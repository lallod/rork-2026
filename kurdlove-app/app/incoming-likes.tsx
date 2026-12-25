import React, { useCallback, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Stack, router, useFocusEffect } from "expo-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import { BadgeCheck, ChevronRight, Heart, Star, UserRound } from "lucide-react-native";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity, LocalizedActivityIndicator as ActivityIndicator } from "@/components/LocalizedText";
import HeaderBackButton from "@/components/HeaderBackButton";
import AppBottomNav from "@/components/AppBottomNav";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import { fetchIncomingLikes, type IncomingLikeCursor } from "@/lib/api/incomingLikes";
import { queryKeys } from "@/lib/api/queryKeys";

export default function IncomingLikesScreen() {
  const { authUserId, dataSourceMode } = useAppAccess();
  return <IncomingLikesContent key={JSON.stringify([authUserId, dataSourceMode])} />;
}

function IncomingLikesContent() {
  const { colors } = useTheme();
  const { t, isRTL } = useLanguage();
  const { bottomNavHeight } = useMobileLayout();
  const { authUserId, dataSourceMode, hasLiveAuthSession } = useAppAccess();
  const { currentUser, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const [focused, setFocused] = useState(false);
  const live = dataSourceMode === "live";
  const ready = live && hasLiveAuthSession && Boolean(authUserId) && authUserId === currentUser.id
    && !isCurrentUserLoading && !isCurrentUserError;
  const likes = useInfiniteQuery({
    queryKey: queryKeys.profiles.incomingLikes(authUserId ?? ""),
    queryFn: ({ pageParam }) => fetchIncomingLikes(authUserId ?? "", pageParam),
    initialPageParam: null as IncomingLikeCursor | null,
    getNextPageParam: page => page.nextCursor,
    enabled: ready && focused,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: "always",
    refetchInterval: focused ? 30_000 : false,
  });
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));

  if (live && !ready) {
    return <LiveCurrentUserState activeTab="dating" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  const seen = new Set<string>();
  const items = ready && focused && !likes.isError
    ? (likes.data?.pages.flatMap(page => page.items) ?? []).filter(item => {
      if (seen.has(item.profileId)) return false;
      seen.add(item.profileId);
      return true;
    }) : [];
  const empty = !live ? "Sign in to see who likes you"
    : likes.isError ? "Could not load incoming likes"
    : likes.isPending ? "Loading likes..." : "No new likes yet";

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        title: t("See Who Likes You"),
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.foreground,
        headerShadowVisible: false,
        headerLeft: () => <HeaderBackButton fallback="/swipe" />,
      }} />
      <FlatList
        testID="incoming-likes-list"
        style={{ marginBottom: bottomNavHeight }}
        contentContainerStyle={items.length ? styles.list : styles.emptyList}
        data={items}
        keyExtractor={item => item.profileId}
        refreshing={ready && likes.isRefetching}
        onRefresh={ready ? () => { void likes.refetch(); } : undefined}
        ListEmptyComponent={
          <View style={styles.empty}>
            {ready && likes.isPending ? <ActivityIndicator /> : <Heart size={30} color={colors.primary} />}
            <Text accessibilityRole="header" style={[styles.emptyTitle, { color: colors.foreground }]}>{empty}</Text>
            {likes.isError && ready ? (
              <TouchableOpacity testID="incoming-likes-retry" accessibilityRole="button" onPress={() => { void likes.refetch(); }} style={styles.button}>
                <Text style={{ color: colors.primary }}>Try again</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            testID={`incoming-like-${item.profileId}`}
            accessibilityRole="button"
            accessibilityLabel={`${t("View profile")}: ${item.name}, ${item.age}`}
            style={[styles.row, { borderBottomColor: colors.border }]}
            onPress={() => router.push({ pathname: "/user-profile", params: { userId: item.profileId, source: "swipe" } })}
          >
            {item.avatar
              ? <Image source={{ uri: item.avatar }} style={[styles.avatar, { backgroundColor: colors.secondary }]} contentFit="cover" />
              : <View style={[styles.avatar, styles.placeholder, { backgroundColor: colors.secondary }]}><UserRound color={colors.mutedForeground} size={24} /></View>}
            <View style={styles.copy}>
              <View style={styles.nameRow}>
                <Text translate={false} numberOfLines={2} style={[styles.name, { color: colors.foreground }]}>{item.name}, {item.age}</Text>
                {item.verified ? <BadgeCheck size={16} color={colors.primary} accessibilityLabel={t("Verified")} /> : null}
              </View>
              <View style={styles.nameRow}>
                {item.action === "superlike" ? <Star size={13} color={colors.superlike} /> : <Heart size={13} color={colors.primary} />}
                <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{item.action === "superlike" ? "Super liked you" : "Liked you"}</Text>
              </View>
            </View>
            <ChevronRight size={18} color={colors.mutedForeground} style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined} />
          </TouchableOpacity>
        )}
        ListFooterComponent={items.length && likes.hasNextPage ? (
          <TouchableOpacity testID="incoming-likes-more" accessibilityRole="button" accessibilityState={{ disabled: likes.isFetching, busy: likes.isFetchingNextPage }}
            disabled={likes.isFetching} onPress={() => { void likes.fetchNextPage(); }} style={styles.button}>
            <Text style={{ color: colors.primary }}>{likes.isFetchingNextPage ? "Loading..." : "Load more"}</Text>
          </TouchableOpacity>
        ) : undefined}
      />
      <AppBottomNav active="dating" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  list: { paddingHorizontal: 16, paddingBottom: 20 },
  emptyList: { flexGrow: 1, justifyContent: "center", padding: 24 },
  empty: { alignItems: "center", gap: 14 },
  emptyTitle: { fontSize: 16, fontWeight: "600", textAlign: "center" },
  row: { minHeight: 88, paddingVertical: 14, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  avatar: { width: 56, height: 56, borderRadius: 28 },
  placeholder: { alignItems: "center", justifyContent: "center" },
  copy: { flex: 1, minWidth: 0, gap: 5 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { flexShrink: 1, fontSize: 15, fontWeight: "600" },
  subtitle: { flexShrink: 1, fontSize: 13 },
  button: { minHeight: 48, padding: 14, alignItems: "center", justifyContent: "center" },
});

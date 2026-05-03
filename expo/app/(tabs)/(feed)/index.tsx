import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
  Platform,
  ActivityIndicator,
} from "react-native";
import { router } from "expo-router";
import { Search, PenSquare, Flame, Compass, Calendar, Store, Sparkles, AlertCircle, RefreshCcw } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { useTheme } from "@/contexts/ThemeContext";
import { mockStories } from "@/mocks/stories";
import StoryCircle from "@/components/StoryCircle";
import { Image } from "expo-image";
import { useAppData } from "@/contexts/AppDataContext";
import { ThemeColors } from "@/constants/colors";
import { FeedContentType, FeedItem, FeedContext, getRankedFeedItems } from "@/lib/feedRanking";

function StoriesRow() {
  return (
    <View style={s.storiesContainer}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.storiesScroll}>
        {mockStories.map((story) => (
          <StoryCircle
            key={story.id}
            story={story}
            onPress={() => {
              if (story.isOwn) {
                console.log("Open story creator");
              } else {
                router.push({ pathname: "/story-viewer", params: { storyId: story.id } });
              }
            }}
          />
        ))}
      </ScrollView>
    </View>
  );
}

function ComposerShortcut({ colors }: { colors: ThemeColors }) {
  const { currentUser } = useAppData();
  return (
    <TouchableOpacity style={[s.composer, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]} activeOpacity={0.7} onPress={() => router.push("/create-post")}>
      <Image source={{ uri: currentUser.avatar }} style={[s.composerAvatar, { backgroundColor: colors.secondary }]} contentFit="cover" />
      <Text style={[s.composerPlaceholder, { color: colors.mutedForeground }]}>What{"'"}s on your mind?</Text>
      <View style={[s.composerButton, { backgroundColor: colors.primary }]}>
        <PenSquare size={16} color={colors.primaryButtonText} />
      </View>
    </TouchableOpacity>
  );
}

function GlassHeader({ paddingTop, colors }: { paddingTop: number; colors: ThemeColors }) {
  const content = (
    <>
      <View style={s.headerLeft}>
        <Text style={[s.logoText, { color: colors.primary }]}>Kurd</Text>
        <Text style={[s.logoAccent, { color: colors.accent }]}>Love</Text>
      </View>
      <View style={s.headerCenter}>
        <View style={[s.feedTabsWrap, { backgroundColor: colors.secondary }]}>
          <TouchableOpacity style={[s.feedTabActive, { backgroundColor: colors.primary }]} activeOpacity={0.7}>
            <Text style={[s.feedTabTextActive, { color: colors.primaryButtonText }]}>Feed</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.feedTab} activeOpacity={0.7} onPress={() => router.push("/(tabs)/(feed)/discover")}>
            <Compass size={13} color={colors.mutedForeground} />
            <Text style={[s.feedTabText, { color: colors.mutedForeground }]}>Discover</Text>
          </TouchableOpacity>
        </View>
      </View>
      <TouchableOpacity style={[s.searchButton, { backgroundColor: colors.secondary }]} activeOpacity={0.7}>
        <Search size={18} color={colors.primary} />
      </TouchableOpacity>
    </>
  );

  if (Platform.OS === "web") {
    return <View style={[s.customHeader, { paddingTop: paddingTop - 32, backgroundColor: colors.glass }]}>{content}</View>;
  }

  return <BlurView tint={colors.blurTint} intensity={60} style={[s.customHeader, { paddingTop: paddingTop - 32 }]}>{content}</BlurView>;
}

function FeedCard({ item, colors }: { item: FeedItem; colors: ThemeColors }) {
  const badgeLabel =
    item.type === "post"
      ? item.premiumBoost
        ? "Premium post"
        : item.relationship === "local"
          ? "Local"
          : item.relationship === "mutual"
            ? "Mutuals"
            : "Interest"
      : item.type === "event"
        ? "Event"
        : item.type === "marketplace"
          ? "Marketplace"
          : item.type === "trending"
            ? "Trending"
            : "Premium";

  const badgeColor =
    item.type === "event" ? colors.warning : item.type === "marketplace" ? colors.info : item.type === "trending" ? colors.accent : item.premiumBoost ? colors.primary : colors.mutedForeground;

  return (
    <View style={[s.feedCard, { backgroundColor: colors.card, borderColor: colors.cardBorder, shadowColor: colors.shadowColor }]}>
      <View style={s.feedCardTop}>
        <View style={s.authorRow}>
          <Image source={{ uri: item.author.avatar }} style={[s.authorAvatar, { backgroundColor: colors.secondary }]} contentFit="cover" />
          <View style={s.authorMeta}>
            <View style={s.authorTitleRow}>
              <Text style={[s.authorName, { color: colors.foreground }]}>{item.author.name}</Text>
              {item.author.verified && <Sparkles size={13} color={colors.info} />}
              {item.author.premium && <Sparkles size={13} color={colors.primary} />}
            </View>
            <Text style={[s.authorSub, { color: colors.mutedForeground }]} numberOfLines={1}>{item.location} · {item.createdAt}</Text>
          </View>
        </View>
        <View style={[s.typeBadge, { backgroundColor: badgeColor + "18" }]}>
          <Text style={[s.typeBadgeText, { color: badgeColor }]}>{badgeLabel}</Text>
        </View>
      </View>

      {item.title ? <Text style={[s.cardTitle, { color: colors.foreground }]} numberOfLines={2}>{item.title}</Text> : null}
      {item.text ? <Text style={[s.cardText, { color: colors.foreground }]} numberOfLines={4}>{item.text}</Text> : null}

      {(item.hashtags.length > 0 || item.languageTags.length > 0) && (
        <View style={s.tagRow}>
          {item.hashtags.slice(0, 3).map((tag) => (
            <Text key={tag} style={[s.tag, { color: colors.primary }]}>
              #{tag}
            </Text>
          ))}
          {item.languageTags.slice(0, 2).map((tag) => (
            <Text key={tag} style={[s.langTag, { color: colors.mutedForeground }]}>
              {tag}
            </Text>
          ))}
        </View>
      )}

      {item.image && <Image source={{ uri: item.image }} style={[s.cardMedia, { backgroundColor: colors.secondary }]} contentFit="cover" transition={250} />}

      <View style={[s.metaRow, { borderTopColor: colors.border }]}>
        <Text style={[s.metaText, { color: colors.mutedForeground }]}>{item.likes} likes</Text>
        <Text style={[s.metaText, { color: colors.mutedForeground }]}>{item.comments} comments</Text>
        <Text style={[s.metaText, { color: colors.mutedForeground }]}>{item.saves} saves</Text>
        <Text style={[s.metaText, { color: colors.mutedForeground }]}>{item.views} views</Text>
      </View>
    </View>
  );
}

function LoadingState({ colors }: { colors: ThemeColors }) {
  return (
    <View style={s.stateWrap}>
      <ActivityIndicator color={colors.primary} />
      <Text style={[s.stateTitle, { color: colors.foreground }]}>Loading your feed</Text>
      <Text style={[s.stateSub, { color: colors.mutedForeground }]}>Ranking posts, events, marketplace and premium content.</Text>
    </View>
  );
}

function EmptyState({ colors }: { colors: ThemeColors }) {
  return (
    <View style={s.stateWrap}>
      <Flame size={38} color={colors.border} />
      <Text style={[s.stateTitle, { color: colors.foreground }]}>No content yet</Text>
      <Text style={[s.stateSub, { color: colors.mutedForeground }]}>Try refreshing or check back soon.</Text>
    </View>
  );
}

function ErrorState({ colors, onRetry }: { colors: ThemeColors; onRetry: () => void }) {
  return (
    <View style={s.stateWrap}>
      <AlertCircle size={38} color={colors.destructive} />
      <Text style={[s.stateTitle, { color: colors.foreground }]}>Something went wrong</Text>
      <Text style={[s.stateSub, { color: colors.mutedForeground }]}>The feed couldn’t load right now.</Text>
      <TouchableOpacity style={[s.retryBtn, { backgroundColor: colors.primary }]} activeOpacity={0.7} onPress={onRetry}>
        <RefreshCcw size={14} color={colors.primaryButtonText} />
        <Text style={[s.retryText, { color: colors.primaryButtonText }]}>Retry</Text>
      </TouchableOpacity>
    </View>
  );
}

export default function FeedScreen() {
  const [refreshing, setRefreshing] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [items, setItems] = useState<FeedItem[]>([]);
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { currentUser } = useAppData();

  const context = useMemo<FeedContext>(() => ({
    country: currentUser.country || "Iraq",
    city: currentUser.city || "Erbil",
    interests: ["music", "culture", "architecture", "food", "heritage", "design"],
    languageTags: ["kurdish", "sorani", "kurmanji", "hawrami"],
    hashtagSignals: ["Kurdistan", "Erbil", "Newroz", "KurdishMusic", "KurdishFood", "Architecture"],
  }), [currentUser.city, currentUser.country]);

  const loadFeed = useCallback((nextPage: number, append: boolean) => {
    try {
      const nextItems = getRankedFeedItems(nextPage, context);
      setItems((prev) => (append ? [...prev, ...nextItems] : nextItems));
      setError(false);
    } catch (e) {
      setError(true);
    }
  }, [context]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadFeed(1, false);
      setLoading(false);
    }, 250);
    return () => clearTimeout(t);
  }, [loadFeed]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setPage(1);
    loadFeed(1, false);
    setTimeout(() => setRefreshing(false), 700);
  }, [loadFeed]);

  const loadMore = useCallback(() => {
    if (loading || error) return;
    const nextPage = page + 1;
    setPage(nextPage);
    loadFeed(nextPage, true);
  }, [error, loadFeed, loading, page]);

  return (
    <View style={[s.screen, { backgroundColor: colors.background }]}>
      <GlassHeader paddingTop={insets.top} colors={colors} />
      {loading ? (
        <LoadingState colors={colors} />
      ) : error ? (
        <ErrorState colors={colors} onRetry={() => {
          setLoading(true);
          setError(false);
          setPage(1);
          loadFeed(1, false);
          setLoading(false);
        }} />
      ) : (
        <FlatList
          data={items}
          renderItem={({ item }) => <FeedCard item={item} colors={colors} />}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={<><StoriesRow /><ComposerShortcut colors={colors} /></>}
          ListEmptyComponent={<EmptyState colors={colors} />}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={s.feedList}
          onEndReachedThreshold={0.65}
          onEndReached={loadMore}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.accent}
              colors={[colors.accent]}
              progressBackgroundColor={colors.card}
            />
          }
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={7}
          removeClippedSubviews={false}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1 },
  customHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingBottom: 2,
    zIndex: 10,
  },
  headerLeft: { flexDirection: "row", alignItems: "center" },
  headerCenter: { flex: 1, alignItems: "center", marginHorizontal: 6 },
  feedTabsWrap: {
    flexDirection: "row",
    borderRadius: 18,
    padding: 2,
  },
  feedTab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
  },
  feedTabActive: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
  },
  feedTabText: { fontSize: 12, fontWeight: "600" as const },
  feedTabTextActive: { fontSize: 12, fontWeight: "700" as const },
  logoText: { fontSize: 22, fontWeight: "800" as const, letterSpacing: -0.5 },
  logoAccent: { fontSize: 22, fontWeight: "800" as const, letterSpacing: -0.5 },
  searchButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: "center",
    alignItems: "center",
  },
  storiesContainer: { paddingTop: 8, paddingBottom: 0 },
  storiesScroll: { paddingHorizontal: 12, paddingTop: 0, marginTop: 0 },
  composer: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 12,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 8,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  composerAvatar: { width: 30, height: 30, borderRadius: 15 },
  composerPlaceholder: { flex: 1, fontSize: 13, marginLeft: 8 },
  composerButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    justifyContent: "center",
    alignItems: "center",
  },
  feedList: { paddingBottom: 28 },
  feedCard: {
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 2,
  },
  feedCardTop: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8, flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 },
  authorRow: { flexDirection: "row", alignItems: "center", flex: 1, gap: 10 },
  authorAvatar: { width: 38, height: 38, borderRadius: 19 },
  authorMeta: { flex: 1 },
  authorTitleRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  authorName: { fontSize: 14, fontWeight: "700" as const },
  authorSub: { fontSize: 11, marginTop: 1 },
  typeBadge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  typeBadgeText: { fontSize: 10, fontWeight: "800" as const, letterSpacing: 0.2 },
  cardTitle: { fontSize: 16, fontWeight: "800" as const, lineHeight: 21, paddingHorizontal: 14 },
  cardText: { fontSize: 14, lineHeight: 20, paddingHorizontal: 14, marginTop: 6 },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 14, paddingTop: 8 },
  tag: { fontSize: 11, fontWeight: "700" as const },
  langTag: { fontSize: 10, fontWeight: "700" as const, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, overflow: "hidden" },
  cardMedia: { width: "100%", height: 210, marginTop: 12 },
  metaRow: { flexDirection: "row", flexWrap: "wrap", gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  metaText: { fontSize: 11, fontWeight: "600" as const },
  stateWrap: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24, gap: 8 },
  stateTitle: { fontSize: 17, fontWeight: "800" as const, marginTop: 8 },
  stateSub: { fontSize: 13, textAlign: "center", lineHeight: 18 },
  retryBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 14, marginTop: 8 },
  retryText: { fontSize: 13, fontWeight: "800" as const },
});

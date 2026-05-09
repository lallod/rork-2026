import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { Calendar, Hash, MapPin, Search, Sparkles, User, X } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { mockPosts } from "@/mocks/posts";
import { currentUser, mockProfiles } from "@/mocks/users";
import { serviceProviders } from "@/mocks/services";
import { mockEvents } from "@/mocks/events";
import AppBottomNav from "@/components/AppBottomNav";

type SearchFilter = "top" | "accounts" | "hashtags" | "services" | "events";

type ResultItem = {
  id: string;
  type: "person" | "post" | "service" | "event";
  title: string;
  subtitle: string;
  image?: string;
  route: () => void;
};

const FILTERS: { key: SearchFilter; label: string }[] = [
  { key: "top", label: "Top" },
  { key: "accounts", label: "Accounts" },
  { key: "hashtags", label: "Hashtags" },
  { key: "services", label: "Services" },
  { key: "events", label: "Events" },
];

const suggestedTags = ["Kurdistan", "Newroz", "Erbil", "KurdishMusic", "Beauty", "Barber", "Events", "Oslo"];

function normalize(value: string) {
  return value.replace(/^#/, "").trim().toLowerCase();
}

function hasExactHashtag(tags: string[], queryValue: string) {
  const normalizedTag = normalize(queryValue);
  return tags.some((tag) => normalize(tag) === normalizedTag);
}

export default function SearchScreen() {
  const { query } = useLocalSearchParams<{ query?: string }>();
  const { colors } = useTheme();
  const [searchQuery, setSearchQuery] = useState(query ?? "");
  const [activeFilter, setActiveFilter] = useState<SearchFilter>("top");

  const results = useMemo<ResultItem[]>(() => {
    const needle = normalize(searchQuery);
    const isHashtagSearch = searchQuery.trim().startsWith("#");

    const postResults = mockPosts.map<ResultItem>((post) => ({
      id: `post-${post.id}`,
      type: "post",
      title: post.userName,
      subtitle: `${post.hashtags.map((tag) => `#${tag}`).join(" ")} - ${post.content.slice(0, 86)}${post.content.length > 86 ? "..." : ""}`,
      image: post.userAvatar,
      route: () => router.push({ pathname: "/user-profile", params: { userId: post.userId, source: "search-post" } }),
    }));

    if (isHashtagSearch) {
      if (!needle) return [];
      return postResults.filter((item) => {
        const post = mockPosts.find((candidate) => `post-${candidate.id}` === item.id);
        return post ? hasExactHashtag(post.hashtags, searchQuery) : false;
      });
    }

    const people = [currentUser, ...mockProfiles].map<ResultItem>((profile) => ({
      id: `person-${profile.id}`,
      type: "person",
      title: profile.name,
      subtitle: `${profile.location} - ${profile.interests.slice(0, 2).join(", ")}`,
      image: profile.avatar,
      route: () => router.push({ pathname: "/user-profile", params: { userId: profile.id, source: "search" } }),
    }));

    const services = serviceProviders.map<ResultItem>((provider) => ({
      id: `service-${provider.id}`,
      type: "service",
      title: provider.businessName,
      subtitle: `${provider.category} - ${provider.location} - ${provider.rating} rating`,
      image: provider.profileImage,
      route: () => router.push({ pathname: "/service-profile", params: { providerId: provider.id } }),
    }));

    const events = mockEvents.map<ResultItem>((event) => ({
      id: `event-${event.id}`,
      type: "event",
      title: event.title,
      subtitle: `${event.city} - ${event.date} - ${event.price}`,
      image: event.cover,
      route: () => router.push("/events"),
    }));

    const scopedResults = {
      top: [...people, ...postResults, ...services, ...events],
      accounts: people,
      hashtags: postResults,
      services,
      events,
    }[activeFilter];

    if (!needle) return scopedResults.slice(0, 18);
    return scopedResults.filter((item) => normalize(`${item.title} ${item.subtitle}`).includes(needle)).slice(0, 24);
  }, [activeFilter, searchQuery]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: "Search", headerShown: true }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={[styles.searchBox, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Search size={18} color={colors.primary} />
          <TextInput
            style={[styles.input, { color: colors.foreground }]}
            placeholder="Search"
            placeholderTextColor={colors.mutedForeground}
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoFocus={!query}
            returnKeyType="search"
            testID="global-search-input"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity activeOpacity={0.7} accessibilityLabel="Clear search" onPress={() => setSearchQuery("")}>
              <X size={17} color={colors.mutedForeground} />
            </TouchableOpacity>
          )}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filtersRow}>
          {FILTERS.map((filter) => {
            const active = activeFilter === filter.key;
            return (
              <TouchableOpacity
                key={filter.key}
                style={[styles.filterPill, { backgroundColor: active ? colors.primary : colors.secondary }]}
                activeOpacity={0.75}
                onPress={() => setActiveFilter(filter.key)}
              >
                <Text style={[styles.filterText, { color: active ? colors.primaryButtonText : colors.primary }]}>{filter.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <View style={styles.tagsRow}>
          {suggestedTags.map((tag) => (
            <TouchableOpacity key={tag} style={[styles.tagPill, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => setSearchQuery(`#${tag}`)}>
              <Hash size={12} color={colors.primary} />
              <Text style={[styles.tagText, { color: colors.primary }]}>{tag}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{searchQuery.trim().startsWith("#") ? `Posts with ${searchQuery.trim()}` : searchQuery.trim() ? "Results" : "Explore"}</Text>
          <Text style={[styles.resultCount, { color: colors.mutedForeground }]}>{results.length}</Text>
        </View>

        <View style={styles.resultsList}>
          {results.map((item) => (
            <TouchableOpacity key={item.id} style={[styles.resultCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.75} onPress={item.route}>
              {item.image ? <Image source={{ uri: item.image }} style={[styles.resultImage, { backgroundColor: colors.secondary }]} contentFit="cover" /> : <View style={[styles.resultImage, { backgroundColor: colors.secondary }]} />}
              <View style={styles.resultBody}>
                <View style={styles.resultTopRow}>
                  {item.type === "person" && <User size={13} color={colors.info} />}
                  {item.type === "post" && <Hash size={13} color={colors.accent} />}
                  {item.type === "service" && <Sparkles size={13} color={colors.primary} />}
                  {item.type === "event" && <Calendar size={13} color={colors.warning} />}
                  <Text style={[styles.resultType, { color: colors.mutedForeground }]}>{item.type}</Text>
                </View>
                <Text style={[styles.resultTitle, { color: colors.foreground }]} numberOfLines={1}>{item.title}</Text>
                <Text style={[styles.resultSubtitle, { color: colors.mutedForeground }]} numberOfLines={2}>{item.subtitle}</Text>
              </View>
              <MapPin size={15} color={colors.mutedForeground} />
            </TouchableOpacity>
          ))}

          {results.length === 0 && (
            <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <Search size={24} color={colors.mutedForeground} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No results</Text>
              <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>Try another name, hashtag, location, service or event.</Text>
            </View>
          )}
        </View>
      </ScrollView>
      <AppBottomNav active="feed" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 96, gap: 14 },
  searchBox: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 11 },
  input: { flex: 1, fontSize: 15 },
  filtersRow: { gap: 8, paddingRight: 12 },
  filterPill: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 },
  filterText: { fontSize: 12, fontWeight: "900" as const },
  tagsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tagPill: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 7 },
  tagText: { fontSize: 12, fontWeight: "800" as const },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 2 },
  sectionTitle: { fontSize: 18, fontWeight: "900" as const },
  resultCount: { fontSize: 12, fontWeight: "800" as const },
  resultsList: { gap: 10 },
  resultCard: { flexDirection: "row", alignItems: "center", borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 10, gap: 10 },
  resultImage: { width: 52, height: 52, borderRadius: 16 },
  resultBody: { flex: 1, gap: 3 },
  resultTopRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  resultType: { fontSize: 10, fontWeight: "800" as const, textTransform: "uppercase" },
  resultTitle: { fontSize: 14, fontWeight: "900" as const },
  resultSubtitle: { fontSize: 12, lineHeight: 16 },
  emptyState: { alignItems: "center", borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, gap: 6, padding: 22 },
  emptyTitle: { fontSize: 15, fontWeight: "900" as const },
  emptyText: { fontSize: 12, lineHeight: 17, textAlign: "center" },
});

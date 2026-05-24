import React, { useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { useQuery } from "@tanstack/react-query";
import { Calendar, ChevronRight, Hash, HelpCircle, MapPin, Search, Sparkles, User, X } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { mockPosts, type Post } from "@/mocks/posts";
import { mockProfiles } from "@/mocks/users";
import { serviceProviders, type ServiceProvider } from "@/mocks/services";
import { mockEvents, type Event } from "@/mocks/events";
import { mockQuestions } from "@/mocks/questions";
import AppBottomNav from "@/components/AppBottomNav";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { fetchLiveCurrentUser, fetchLiveProfiles } from "@/lib/api/profiles";
import { fetchLiveServiceProviders } from "@/lib/api/services";
import { fetchLiveEvents } from "@/lib/api/events";
import { fetchLiveFeedPosts, LiveFeedPost } from "@/lib/api/social";
import { fetchLiveQuestions, type LiveQuestion } from "@/lib/api/questions";
import { queryKeys } from "@/lib/api/queryKeys";
import { firstParam } from "@/lib/routing/params";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { useAppData } from "@/contexts/AppDataContext";
import { fetchLocalServiceProviders } from "@/lib/services/localServices";
import { fetchLocalEvents } from "@/lib/events/localEvents";
import { fetchLocalQuestions } from "@/lib/questions/localQuestions";
import { fetchLocalQuestionAnswerCounts } from "@/lib/questions/localAnswers";
import { fetchLocalFeedPosts } from "@/lib/feed/localFeed";

type SearchFilter = "top" | "accounts" | "hashtags" | "locations" | "questions" | "services" | "events";

type ResultItem = {
  id: string;
  type: "person" | "post" | "service" | "event" | "question" | "location";
  title: string;
  subtitle: string;
  image?: string;
  route: () => void;
};

const FILTERS: { key: SearchFilter; label: string }[] = [
  { key: "top", label: "Top" },
  { key: "accounts", label: "Accounts" },
  { key: "hashtags", label: "Hashtags" },
  { key: "locations", label: "Locations" },
  { key: "questions", label: "Questions" },
  { key: "services", label: "Services" },
  { key: "events", label: "Events" },
];

const DEFAULT_SUGGESTED_TAGS = ["Kurdistan", "Newroz", "Stockholm", "KurdishLanguage", "Sorani", "Film", "Community", "Culture"];

function parseSearchFilter(value?: string): SearchFilter {
  const match = FILTERS.find((filter) => filter.key === value);
  return match?.key ?? "top";
}

function normalize(value: string) {
  return value.replace(/^#/, "").trim().toLowerCase();
}

function hasExactHashtag(tags: string[], queryValue: string) {
  const normalizedTag = normalize(queryValue);
  return tags.some((tag) => normalize(tag) === normalizedTag);
}

function hasSearchTagMatch(tags: string[] | undefined, queryValue: string) {
  return Array.isArray(tags) && hasExactHashtag(tags, queryValue);
}

function extractHashtags(text: string) {
  const seen = new Set<string>();
  return Array.from(text.matchAll(/#([\p{L}\p{N}_]+)/gu))
    .map((match) => match[1])
    .filter((tag) => {
      const key = tag.toLowerCase();
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
}

function getPostHashtags(post: Post) {
  const seen = new Set<string>();
  return [...post.hashtags, ...extractHashtags(post.content)]
    .map((tag) => tag.replace(/^#/, "").trim())
    .filter((tag) => {
      if (!tag) {
        return false;
      }
      const key = tag.toLowerCase();
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
}

function stripHashtags(text: string) {
  const cleanText = text.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, " ").replace(/\s+/g, " ").trim();
  return cleanText.length > 0 ? cleanText : text.trim();
}

function formatReplyCount(count: number) {
  return `${count} ${count === 1 ? "reply" : "replies"}`;
}

function formatServiceRating(provider: ServiceProvider) {
  if (!provider.reviews || provider.rating <= 0) {
    return "New";
  }

  return `${provider.rating.toFixed(1)} rating`;
}

function livePostToResult(post: LiveFeedPost): ResultItem {
  const authorName = post.author?.name ?? "Community post";
  const authorAvatar = post.author?.avatar;
  const tags = extractHashtags(post.caption);
  const location = [post.city, post.country].filter(Boolean).join(", ");
  const tagText = tags.length > 0 ? `${tags.map((tag) => `#${tag}`).join(" ")} - ` : "";
  const locationText = location ? `${location} - ` : "";
  const caption = stripHashtags(post.caption);

  return {
    id: `post-${post.id}`,
    type: "post",
    title: authorName,
    subtitle: `${tagText}${locationText}${caption.slice(0, 86)}${caption.length > 86 ? "..." : ""}`,
    image: authorAvatar ?? post.mediaUrl,
    route: () => router.push({ pathname: "/post-detail", params: { postId: post.id } }),
  };
}

function postToResult(post: Post, options?: { source?: string }): ResultItem {
  const tags = getPostHashtags(post);
  return {
    id: `post-${post.id}`,
    type: "post",
    title: post.userName,
    subtitle: `${tags.map((tag) => `#${tag}`).join(" ")} - ${post.content.slice(0, 86)}${post.content.length > 86 ? "..." : ""}`,
    image: post.userAvatar,
    route: () => router.push({ pathname: "/post-detail", params: { postId: post.id, source: options?.source } }),
  };
}

function uniqueResults(items: ResultItem[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) {
      return false;
    }

    seen.add(item.id);
    return true;
  });
}

function uniqueProfiles<T extends { id: string }>(profiles: T[]) {
  return profiles.filter((profile, index, all) => (
    all.findIndex((candidate) => isSameLiveUserId(candidate.id, profile.id)) === index
  ));
}

function normalizeLocation(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

function compactLocationLabel(value: string) {
  const [city] = normalizeLocation(value).split(",");
  return city.trim() || normalizeLocation(value);
}

export default function SearchScreen() {
  const { filter, query } = useLocalSearchParams<{ filter?: string | string[]; query?: string | string[] }>();
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser } = useAppData();
  const usingLiveData = dataSourceMode === "live";
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const initialQuery = firstParam(query);
  const initialFilter = parseSearchFilter(firstParam(filter));
  const [searchQuery, setSearchQuery] = useState(initialQuery ?? "");
  const [activeFilter, setActiveFilter] = useState<SearchFilter>(initialQuery?.trim().startsWith("#") ? "hashtags" : initialFilter);
  const forcedHashtagFilterRef = useRef(Boolean(initialQuery?.trim().startsWith("#")));
  const effectiveActiveFilter: SearchFilter = searchQuery.trim().startsWith("#") ? "hashtags" : activeFilter;

  useEffect(() => {
    const nextQuery = initialQuery ?? "";
    setSearchQuery(nextQuery);
    if (nextQuery.trim().startsWith("#")) {
      forcedHashtagFilterRef.current = true;
      setActiveFilter("hashtags");
      return;
    }

    forcedHashtagFilterRef.current = false;
    setActiveFilter(initialFilter);
  }, [initialFilter, initialQuery]);

  function handleSearchQueryChange(nextQuery: string) {
    const nextIsHashtagSearch = nextQuery.trim().startsWith("#");
    setSearchQuery(nextQuery);
    if (nextIsHashtagSearch) {
      forcedHashtagFilterRef.current = true;
      setActiveFilter("hashtags");
      return;
    }

    if (forcedHashtagFilterRef.current && activeFilter === "hashtags") {
      forcedHashtagFilterRef.current = false;
      setActiveFilter("top");
    }
  }

  const liveFeedQuery = useQuery({
    queryKey: queryKeys.feed.live,
    queryFn: () => fetchLiveFeedPosts(liveCurrentUserId),
    enabled: usingLiveData,
    staleTime: 30_000,
    retry: 1,
  });
  const localDraftPostsQuery = useQuery<Post[]>({
    queryKey: queryKeys.feed.localDrafts,
    queryFn: fetchLocalFeedPosts,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });

  const liveProfilesQuery = useQuery({
    queryKey: queryKeys.profiles.live,
    queryFn: fetchLiveProfiles,
    enabled: usingLiveData,
    staleTime: 30_000,
    retry: 1,
  });

  const liveCurrentUserQuery = useQuery({
    queryKey: queryKeys.profiles.currentUser,
    queryFn: fetchLiveCurrentUser,
    enabled: usingLiveData,
    staleTime: 30_000,
    retry: 1,
  });

  const liveServicesQuery = useQuery({
    queryKey: queryKeys.services.providers,
    queryFn: fetchLiveServiceProviders,
    enabled: usingLiveData,
    staleTime: 30_000,
    retry: 1,
  });
  const localDraftServicesQuery = useQuery<ServiceProvider[]>({
    queryKey: queryKeys.services.localDrafts,
    queryFn: fetchLocalServiceProviders,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });

  const liveEventsQuery = useQuery({
    queryKey: queryKeys.events.live,
    queryFn: () => fetchLiveEvents(liveCurrentUserId),
    enabled: usingLiveData,
    staleTime: 30_000,
    retry: 1,
  });
  const localDraftEventsQuery = useQuery<Event[]>({
    queryKey: queryKeys.events.localDrafts,
    queryFn: fetchLocalEvents,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });

  const liveQuestionsQuery = useQuery({
    queryKey: queryKeys.questions.live,
    queryFn: () => fetchLiveQuestions(),
    enabled: usingLiveData,
    staleTime: 30_000,
    retry: 1,
  });
  const localDraftQuestionsQuery = useQuery<LiveQuestion[]>({
    queryKey: queryKeys.questions.localDrafts,
    queryFn: fetchLocalQuestions,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const localAnswerCountsQuery = useQuery<Record<string, number>>({
    queryKey: queryKeys.questions.localAnswerCounts,
    queryFn: fetchLocalQuestionAnswerCounts,
    initialData: {},
    enabled: !usingLiveData,
    refetchOnMount: "always",
    staleTime: 0,
  });

  const suggestedTags = useMemo(() => {
    const sourceTags = usingLiveData
      ? (liveFeedQuery.data ?? []).flatMap((post) => extractHashtags(post.caption))
      : [...(localDraftPostsQuery.data ?? []), ...mockPosts].flatMap(getPostHashtags);
    const uniqueTags = Array.from(new Set(sourceTags.filter((tag) => tag.trim().length > 0)));

    return uniqueTags.length > 0 ? uniqueTags.slice(0, 8) : DEFAULT_SUGGESTED_TAGS;
  }, [liveFeedQuery.data, localDraftPostsQuery.data, usingLiveData]);

  const results = useMemo<ResultItem[]>(() => {
    const needle = normalize(searchQuery);
    const isHashtagSearch = searchQuery.trim().startsWith("#");
    const liveFeed = usingLiveData ? (liveFeedQuery.data ?? []) : [];
    const liveCurrentUser = usingLiveData ? liveCurrentUserQuery.data : undefined;
    const liveProfiles = usingLiveData ? (liveProfilesQuery.data ?? []) : [];
    const peopleSource = uniqueProfiles(usingLiveData
      ? [liveCurrentUser, ...liveProfiles].filter((profile): profile is NonNullable<typeof liveCurrentUser> => Boolean(profile))
      : [currentUser, ...mockProfiles]);
    const servicesSource = usingLiveData ? (liveServicesQuery.data ?? []) : [...(localDraftServicesQuery.data ?? []), ...serviceProviders];
    const eventsSource = usingLiveData ? (liveEventsQuery.data ?? []) : [...(localDraftEventsQuery.data ?? []), ...mockEvents];
    const localAnswerCounts = localAnswerCountsQuery.data ?? {};
    const questionsSource = usingLiveData
      ? (liveQuestionsQuery.data ?? [])
      : [...(localDraftQuestionsQuery.data ?? []), ...mockQuestions].map((question) => ({
        ...question,
        answersCount: question.answersCount + (localAnswerCounts[question.id] ?? 0),
      }));
    const fallbackPostSource = [...(localDraftPostsQuery.data ?? []), ...mockPosts];
    const postSource = usingLiveData ? [] : fallbackPostSource;

    const mockPostResults = postSource.map((post) => postToResult(post));
    const fallbackPostResults = fallbackPostSource.map((post) => postToResult(post, { source: "search-fallback" }));
    const livePostResults = liveFeed.map(livePostToResult);
    const postResults = usingLiveData ? livePostResults : mockPostResults;

    const services = servicesSource.map<ResultItem>((provider) => ({
      id: `service-${provider.id}`,
      type: "service",
      title: provider.businessName,
      subtitle: `${provider.category} - ${provider.location} - ${formatServiceRating(provider)}`,
      image: provider.profileImage,
      route: () => router.push({ pathname: "/service-profile", params: { providerId: provider.id } }),
    }));

    if (isHashtagSearch) {
      if (!needle) return [];
      const liveHashtagPosts = livePostResults.filter((item) => {
        const livePost = liveFeed.find((candidate) => `post-${candidate.id}` === item.id);
        return livePost ? hasExactHashtag(extractHashtags(livePost.caption), searchQuery) : false;
      });
      const fallbackHashtagPosts = fallbackPostResults.filter((item) => {
        const fallbackPost = fallbackPostSource.find((candidate) => `post-${candidate.id}` === item.id);
        return fallbackPost ? hasExactHashtag(getPostHashtags(fallbackPost), searchQuery) : false;
      });
      const hashtagPosts = usingLiveData
        ? uniqueResults([...liveHashtagPosts, ...fallbackHashtagPosts])
        : fallbackHashtagPosts;
      const hashtagServices = services.filter((item) => {
        const provider = servicesSource.find((candidate) => `service-${candidate.id}` === item.id);
        return provider ? hasSearchTagMatch(provider.tags, searchQuery) : false;
      });

      return [...hashtagPosts, ...hashtagServices].slice(0, 24);
    }

    const people = peopleSource.map<ResultItem>((profile) => ({
      id: `person-${profile.id}`,
      type: "person",
      title: profile.name,
      subtitle: `${profile.location} - ${profile.interests.slice(0, 2).join(", ")}`,
      image: profile.avatar,
      route: () => router.push({ pathname: "/user-profile", params: { userId: profile.id, source: "search" } }),
    }));

    const events = eventsSource.map<ResultItem>((event) => ({
      id: `event-${event.id}`,
      type: "event",
      title: event.title,
      subtitle: `${event.city} - ${event.date} - ${event.price}`,
      image: event.cover,
      route: () => router.push({ pathname: "/event-detail", params: { eventId: event.id } }),
    }));

    const questions = questionsSource.map<ResultItem>((question) => ({
      id: `question-${question.id}`,
      type: "question",
      title: question.title,
      subtitle: `${question.category} - ${question.city} - ${formatReplyCount(question.answersCount)}`,
      image: question.author?.avatar,
      route: () => router.push({ pathname: "/question-detail", params: { questionId: question.id } }),
    }));

    const locationBuckets = new Map<string, { label: string; count: number; examples: string[] }>();
    const addLocation = (rawLocation: string | undefined, example: string) => {
      if (!rawLocation) return;
      const label = compactLocationLabel(rawLocation);
      if (!label) return;
      const key = label.toLowerCase();
      const existing = locationBuckets.get(key) ?? { label, count: 0, examples: [] };
      existing.count += 1;
      if (example && existing.examples.length < 3 && !existing.examples.includes(example)) {
        existing.examples.push(example);
      }
      locationBuckets.set(key, existing);
    };

    peopleSource.forEach((profile) => addLocation(profile.location, profile.name));
    servicesSource.forEach((provider) => addLocation(provider.location, provider.businessName));
    eventsSource.forEach((event) => addLocation(event.city, event.title));
    questionsSource.forEach((question) => addLocation(question.city, question.title));
    if (usingLiveData) {
      liveFeed.forEach((post) => addLocation([post.city, post.country].filter(Boolean).join(", "), post.author?.name ?? "Community post"));
    }

    const locations = Array.from(locationBuckets.values())
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .map<ResultItem>((location) => ({
        id: `location-${location.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        type: "location",
        title: compactLocationLabel(location.label),
        subtitle: `${location.count} result${location.count === 1 ? "" : "s"} - ${location.examples.join(", ")}`,
        route: () => {
          forcedHashtagFilterRef.current = false;
          setSearchQuery(compactLocationLabel(location.label));
          setActiveFilter("top");
        },
      }));

    const scopedResults = {
      top: [...people, ...postResults, ...locations, ...questions, ...services, ...events],
      accounts: people,
      hashtags: postResults,
      locations,
      questions,
      services,
      events,
    }[activeFilter];

    if (!needle) return scopedResults.slice(0, 18);
    return scopedResults.filter((item) => normalize(`${item.title} ${item.subtitle}`).includes(needle)).slice(0, 24);
  }, [
    activeFilter,
    currentUser,
    liveCurrentUserQuery.data,
    liveEventsQuery.data,
    liveFeedQuery.data,
    liveProfilesQuery.data,
    liveQuestionsQuery.data,
    liveServicesQuery.data,
    localDraftEventsQuery.data,
    localDraftPostsQuery.data,
    localAnswerCountsQuery.data,
    localDraftQuestionsQuery.data,
    localDraftServicesQuery.data,
    searchQuery,
    usingLiveData,
  ]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: "Search", headerShown: true }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={[styles.searchBox, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Search size={18} color={colors.primary} />
          <TextInput
            style={[styles.input, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]}
            placeholder="Search"
            placeholderTextColor={colors.mutedForeground}
            value={searchQuery}
            onChangeText={handleSearchQueryChange}
            autoFocus={!query}
            returnKeyType="search"
            testID="global-search-input"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity activeOpacity={0.7} accessibilityLabel="Clear search" onPress={() => handleSearchQueryChange("")}>
              <X size={17} color={colors.mutedForeground} />
            </TouchableOpacity>
          )}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filtersRow}>
          {FILTERS.map((filter) => {
            const active = effectiveActiveFilter === filter.key;
            return (
              <TouchableOpacity
                key={filter.key}
                testID={`search-filter-${filter.key}`}
                accessibilityLabel={`Show ${filter.label.toLowerCase()} search results`}
                style={[styles.filterPill, { backgroundColor: active ? colors.primary : colors.secondary }]}
                activeOpacity={0.75}
                onPress={() => {
                  forcedHashtagFilterRef.current = false;
                  setActiveFilter(filter.key);
                }}
              >
                <Text style={[styles.filterText, { color: active ? colors.primaryButtonText : colors.primary }]}>{filter.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <View style={styles.tagsRow}>
          {suggestedTags.map((tag) => (
            <TouchableOpacity key={tag} testID={`search-tag-${tag.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`} accessibilityLabel={`Search hashtag ${tag}`} style={[styles.tagPill, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => {
              forcedHashtagFilterRef.current = true;
              setActiveFilter("hashtags");
              setSearchQuery(`#${tag}`);
            }}>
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
            <TouchableOpacity key={item.id} testID={`search-result-${item.id}`} style={[styles.resultCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.75} onPress={item.route}>
              {item.image ? <Image source={{ uri: item.image }} style={[styles.resultImage, { backgroundColor: colors.secondary }]} contentFit="cover" /> : <View style={[styles.resultImage, { backgroundColor: colors.secondary }]} />}
              <View style={styles.resultBody}>
                <View style={styles.resultTopRow}>
                  {item.type === "person" && <User size={13} color={colors.info} />}
                  {item.type === "post" && <Hash size={13} color={colors.accent} />}
                  {item.type === "location" && <MapPin size={13} color={colors.success} />}
                  {item.type === "question" && <HelpCircle size={13} color={colors.accent} />}
                  {item.type === "service" && <Sparkles size={13} color={colors.primary} />}
                  {item.type === "event" && <Calendar size={13} color={colors.warning} />}
                  <Text style={[styles.resultType, { color: colors.mutedForeground }]}>{item.type}</Text>
                </View>
                <Text style={[styles.resultTitle, { color: colors.foreground }]} numberOfLines={1}>{item.title}</Text>
                <Text style={[styles.resultSubtitle, { color: colors.mutedForeground }]} numberOfLines={2}>{item.subtitle}</Text>
              </View>
              <ChevronRight size={16} color={colors.mutedForeground} />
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

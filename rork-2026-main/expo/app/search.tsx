import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { useQuery } from "@tanstack/react-query";
import { Calendar, ChevronRight, Hash, HelpCircle, MapPin, Search, Sparkles, User, X } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { mockPosts, type Post } from "@/mocks/posts";
import { serviceCategories, serviceProviders, type ServiceProvider } from "@/mocks/services";
import { mockEvents, type Event } from "@/mocks/events";
import { mockQuestionAnswers, mockQuestions } from "@/mocks/questions";
import AppBottomNav from "@/components/AppBottomNav";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { fetchLiveProfiles } from "@/lib/api/profiles";
import { fetchLiveServiceProviders } from "@/lib/api/services";
import { fetchLiveEvents } from "@/lib/api/events";
import { fetchLiveFeedPosts, LiveFeedPost } from "@/lib/api/social";
import { fetchLiveQuestions, type LiveAnswer, type LiveQuestion } from "@/lib/api/questions";
import { queryKeys } from "@/lib/api/queryKeys";
import { firstParam } from "@/lib/routing/params";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { useAppData } from "@/contexts/AppDataContext";
import { fetchLocalServiceProviders } from "@/lib/services/localServices";
import { fetchLocalServiceAdminState } from "@/lib/services/localServiceAdminState";
import { applyLocalServiceAdminStateToProviders } from "@/lib/services/publicServiceAdminState";
import { filterPublicServiceProviders } from "@/lib/services/publicServiceVisibility";
import { fetchLocalEvents } from "@/lib/events/localEvents";
import { fetchLocalEventAdminState } from "@/lib/events/localEventAdminState";
import { getPublicEvents } from "@/lib/events/publicEventVisibility";
import { fetchLocalQuestions } from "@/lib/questions/localQuestions";
import { fetchLocalQuestionAnswerCounts } from "@/lib/questions/localAnswers";
import { fetchLocalFeedPosts } from "@/lib/feed/localFeed";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { fetchLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLocalUserPreferences } from "@/lib/settings/localPreferences";

type SearchFilter = "top" | "accounts" | "hashtags" | "locations" | "questions" | "services" | "events";

type ResultItem = {
  id: string;
  type: "person" | "post" | "service" | "event" | "question" | "location";
  title: string;
  subtitle: string;
  image?: string;
  searchableText?: string;
  route: () => void;
};

const FILTERS: { key: SearchFilter; label: string; shortLabel?: string }[] = [
  { key: "top", label: "Top" },
  { key: "accounts", label: "Accounts" },
  { key: "hashtags", label: "Hashtags", shortLabel: "Tags" },
  { key: "locations", label: "Locations", shortLabel: "Places" },
  { key: "questions", label: "Questions", shortLabel: "Q&A" },
  { key: "services", label: "Services" },
  { key: "events", label: "Events" },
];

const DEFAULT_SUGGESTED_TAGS = ["Kurdistan", "Newroz", "Stockholm", "KurdishLanguage", "Sorani", "Film", "Community", "Culture"];

function parseSearchFilter(value?: string): SearchFilter {
  const match = FILTERS.find((filter) => filter.key === value);
  return match?.key ?? "top";
}

function normalize(value: string) {
  return value.replace(/^#+/, "").trim().toLowerCase();
}

function getResultTypeBoost(type: ResultItem["type"]) {
  if (type === "person") return 6;
  if (type === "service") return 5;
  if (type === "post") return 4;
  if (type === "event" || type === "question") return 3;
  return 1;
}

function getSearchResultScore(item: ResultItem, needle: string) {
  if (!needle) return 0;

  const title = normalize(item.title);
  const subtitle = normalize(item.subtitle);
  const searchableText = normalize(item.searchableText ?? `${item.title} ${item.subtitle}`);
  let score = getResultTypeBoost(item.type);

  if (title === needle) {
    score += 100;
  } else if (title.startsWith(needle)) {
    score += 85;
  } else if (title.includes(needle)) {
    score += 70;
  }

  if (subtitle.includes(needle)) {
    score += 25;
  }
  if (searchableText.includes(needle)) {
    score += 10;
  }

  return score;
}

function toHashtagQuery(tag: string) {
  const normalizedTag = tag.trim().replace(/^#+/, "");
  return normalizedTag ? `#${normalizedTag}` : "";
}

function hasExactHashtag(tags: string[], queryValue: string) {
  const normalizedTag = normalize(queryValue);
  return tags.some((tag) => normalize(tag) === normalizedTag);
}

function hasSearchTagMatch(tags: string[] | undefined, queryValue: string) {
  return Array.isArray(tags) && hasExactHashtag(tags, queryValue);
}

function hasPartialHashtag(tags: string[] | undefined, queryValue: string) {
  const tagNeedle = normalize(queryValue);
  if (!Array.isArray(tags)) return false;

  const searchableTags = tags.map((tag) => normalize(tag)).filter(Boolean);
  if (!tagNeedle) return searchableTags.length > 0;

  return searchableTags.some((tag) => tag.includes(tagNeedle));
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
    .map((tag) => tag.replace(/^#+/, "").trim())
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

function formatServiceCategory(provider: ServiceProvider) {
  return serviceCategories.find((category) => category.id === provider.category)?.label ?? provider.category.replace(/_/g, " ");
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
    searchableText: `${authorName} ${post.caption} ${tags.join(" ")} ${location}`,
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
    searchableText: `${post.userName} ${post.content} ${tags.join(" ")}`,
    route: () => router.push({ pathname: "/post-detail", params: { postId: post.id, source: options?.source } }),
  };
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

function isPhysicalSearchLocation(value: string | undefined) {
  const location = value?.trim().toLowerCase() ?? "";
  return Boolean(location) && location !== "online" && location !== "remote" && !location.includes("online service");
}

function normalizeTestIdValue(value: string) {
  return value.trim().toLowerCase().replace(/^#+/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "value";
}

export default function SearchScreen() {
  const { filter, query } = useLocalSearchParams<{ filter?: string | string[]; query?: string | string[] }>();
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles: localProfiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const usingLiveData = dataSourceMode === "live";
  const liveCurrentUserId = usingLiveData && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const preferencesQuery = useQuery<LiveUserPreference>({
    queryKey: queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode),
    queryFn: () => usingLiveData ? fetchLiveUserPreferences(liveCurrentUserId) : fetchLocalUserPreferences(liveCurrentUserId),
    enabled: !usingLiveData || (!isCurrentUserLoading && Boolean(liveCurrentUserId)),
    staleTime: 10_000,
  });
  const hiddenProfileIds = useMemo(() => preferencesQuery.data?.hiddenProfileIds ?? [], [preferencesQuery.data?.hiddenProfileIds]);
  const blockedProfileIds = useMemo(() => preferencesQuery.data?.blockedProfileIds ?? [], [preferencesQuery.data?.blockedProfileIds]);
  const canShowProfileId = useCallback((userId?: string) => {
    if (!userId || isSameLiveUserId(userId, currentUser.id) || isSameLiveUserId(userId, liveCurrentUserId)) {
      return true;
    }
    if (hiddenProfileIds.some((id) => isSameLiveUserId(id, userId)) || blockedProfileIds.some((id) => isSameLiveUserId(id, userId))) {
      return false;
    }

    const profile = localProfiles.find((item) => isSameLiveUserId(item.id, userId));
    return !profile || isPublicProfile(profile);
  }, [blockedProfileIds, currentUser.id, hiddenProfileIds, liveCurrentUserId, localProfiles]);
  const canShowQuestion = useCallback((question: LiveQuestion) => {
    const isOwnQuestion = isSameLiveUserId(question.authorId, currentUser.id) || isSameLiveUserId(question.authorId, liveCurrentUserId);
    if (question.status !== "published" && !isOwnQuestion) {
      return false;
    }

    if (!isOwnQuestion && question.author && !isPublicProfile(question.author)) {
      return false;
    }

    return isOwnQuestion || canShowProfileId(question.authorId);
  }, [canShowProfileId, currentUser.id, liveCurrentUserId]);
  const canShowAnswer = useCallback((answer: LiveAnswer) => {
    const isOwnAnswer = isSameLiveUserId(answer.authorId, currentUser.id) || isSameLiveUserId(answer.authorId, liveCurrentUserId);
    if (answer.status !== "published" && !isOwnAnswer) {
      return false;
    }

    return isOwnAnswer || canShowProfileId(answer.authorId);
  }, [canShowProfileId, currentUser.id, liveCurrentUserId]);
  const initialQuery = firstParam(query);
  const initialFilter = parseSearchFilter(firstParam(filter));
  const [searchQuery, setSearchQuery] = useState(initialQuery ?? "");
  const [activeFilter, setActiveFilter] = useState<SearchFilter>(initialQuery?.trim().startsWith("#") ? "hashtags" : initialFilter);
  const forcedHashtagFilterRef = useRef(Boolean(initialQuery?.trim().startsWith("#")));
  const effectiveActiveFilter: SearchFilter = searchQuery.trim().startsWith("#") ? "hashtags" : activeFilter;
  const trimmedSearchQuery = searchQuery.trim();
  const liveSearchTag = trimmedSearchQuery.startsWith("#") ? normalize(trimmedSearchQuery) : "";
  const liveSearchText = trimmedSearchQuery.startsWith("#") ? "" : trimmedSearchQuery;
  const liveFeedParams = useMemo(() => ({
    query: liveSearchText,
    tag: liveSearchTag,
    limit: trimmedSearchQuery ? 80 : undefined,
  }), [liveSearchTag, liveSearchText, trimmedSearchQuery]);
  const liveServicesParams = useMemo(() => ({
    query: liveSearchText,
    tag: liveSearchTag,
    limit: trimmedSearchQuery ? 80 : undefined,
  }), [liveSearchTag, liveSearchText, trimmedSearchQuery]);
  const liveEventsParams = useMemo(() => ({
    query: liveSearchText,
    limit: liveSearchText ? 80 : undefined,
  }), [liveSearchText]);
  const liveQuestionsParams = useMemo(() => ({
    query: liveSearchText,
    limit: liveSearchText ? 80 : undefined,
  }), [liveSearchText]);
  const liveFeedFiltersKey = JSON.stringify(liveFeedParams);
  const liveServicesFiltersKey = JSON.stringify(liveServicesParams);
  const liveEventsFiltersKey = JSON.stringify(liveEventsParams);
  const liveQuestionsFiltersKey = JSON.stringify(liveQuestionsParams);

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
      replaceSearchRoute(nextQuery, "hashtags");
      return;
    }

    if (forcedHashtagFilterRef.current && activeFilter === "hashtags") {
      forcedHashtagFilterRef.current = false;
      setActiveFilter("top");
      replaceSearchRoute(nextQuery, "top");
      return;
    }

    replaceSearchRoute(nextQuery, activeFilter);
  }

  function replaceSearchRoute(nextQuery: string, nextFilter: SearchFilter) {
    const params: Record<string, string> = {};
    const trimmedQuery = nextQuery.trim();
    if (trimmedQuery) {
      params.query = trimmedQuery;
    }
    if (nextFilter !== "top" || trimmedQuery.startsWith("#")) {
      params.filter = trimmedQuery.startsWith("#") ? "hashtags" : nextFilter;
    }
    router.replace({ pathname: "/search", params } as never);
  }

  const liveFeedQuery = useQuery({
    queryKey: queryKeys.feed.liveFiltered(liveFeedFiltersKey),
    queryFn: () => fetchLiveFeedPosts(liveFeedParams),
    enabled: usingLiveData && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
    retry: 1,
  });
  const localDraftPostsQuery = useQuery<Post[]>({
    queryKey: queryKeys.feed.localDrafts,
    queryFn: fetchLocalFeedPosts,
    initialData: [],
    enabled: !usingLiveData,
    refetchOnMount: "always",
    staleTime: Infinity,
  });

  const liveProfilesQuery = useQuery({
    queryKey: queryKeys.profiles.live,
    queryFn: fetchLiveProfiles,
    enabled: usingLiveData && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
    retry: 1,
  });

  const liveServicesQuery = useQuery({
    queryKey: queryKeys.services.providersFiltered(liveServicesFiltersKey),
    queryFn: () => fetchLiveServiceProviders(liveServicesParams),
    enabled: usingLiveData && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
    retry: 1,
  });
  const localDraftServicesQuery = useQuery<ServiceProvider[]>({
    queryKey: queryKeys.services.localDrafts,
    queryFn: fetchLocalServiceProviders,
    initialData: [],
    enabled: !usingLiveData,
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const localServiceAdminStateQuery = useQuery({
    queryKey: queryKeys.services.localAdminState,
    queryFn: fetchLocalServiceAdminState,
    enabled: !usingLiveData,
    refetchOnMount: "always",
    staleTime: 0,
  });

  const liveEventsQuery = useQuery({
    queryKey: queryKeys.events.liveFiltered(liveEventsFiltersKey),
    queryFn: () => fetchLiveEvents(liveEventsParams),
    enabled: usingLiveData && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
    retry: 1,
  });
  const localDraftEventsQuery = useQuery<Event[]>({
    queryKey: queryKeys.events.localDrafts,
    queryFn: fetchLocalEvents,
    initialData: [],
    enabled: !usingLiveData,
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const localEventAdminStateQuery = useQuery({
    queryKey: queryKeys.events.localAdminState,
    queryFn: fetchLocalEventAdminState,
    enabled: !usingLiveData,
    refetchOnMount: "always",
    staleTime: 0,
  });

  const liveQuestionsQuery = useQuery({
    queryKey: queryKeys.questions.liveFiltered(liveQuestionsFiltersKey),
    queryFn: () => fetchLiveQuestions(liveQuestionsParams),
    enabled: usingLiveData && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
    retry: 1,
  });
  const localDraftQuestionsQuery = useQuery<LiveQuestion[]>({
    queryKey: queryKeys.questions.localDrafts,
    queryFn: fetchLocalQuestions,
    initialData: [],
    enabled: !usingLiveData,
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
    const postTags = usingLiveData
      ? (liveFeedQuery.data ?? [])
        .filter((post) => canShowProfileId(post.author?.id ?? post.authorId))
        .flatMap((post) => extractHashtags(post.caption))
      : [...(localDraftPostsQuery.data ?? []), ...mockPosts]
        .filter((post) => canShowProfileId(post.userId))
        .flatMap(getPostHashtags);
    const serviceTags = usingLiveData
      ? (liveServicesQuery.data ?? []).flatMap((provider) => provider.tags ?? [])
      : filterPublicServiceProviders(
        applyLocalServiceAdminStateToProviders(
          [...(localDraftServicesQuery.data ?? []), ...serviceProviders],
          localServiceAdminStateQuery.data,
        ),
        localProfiles,
        currentUser.id,
      ).flatMap((provider) => provider.tags ?? []);
    const sourceTags = [...postTags, ...serviceTags];
    const uniqueTags = Array.from(sourceTags.reduce((tagsByKey, tag) => {
      const trimmedTag = tag.trim();
      const normalizedTag = normalize(trimmedTag);
      if (trimmedTag && normalizedTag && !tagsByKey.has(normalizedTag)) {
        tagsByKey.set(normalizedTag, trimmedTag);
      }
      return tagsByKey;
    }, new Map<string, string>()).values());
    const tagNeedle = normalize(searchQuery);

    if (tagNeedle) {
      return uniqueTags.filter((tag) => normalize(tag).includes(tagNeedle)).slice(0, 8);
    }

    return uniqueTags.length > 0 ? uniqueTags.slice(0, 8) : DEFAULT_SUGGESTED_TAGS;
  }, [canShowProfileId, currentUser.id, liveFeedQuery.data, liveServicesQuery.data, localDraftPostsQuery.data, localDraftServicesQuery.data, localProfiles, localServiceAdminStateQuery.data, searchQuery, usingLiveData]);

  const results = useMemo<ResultItem[]>(() => {
    const needle = normalize(searchQuery);
    const isHashtagSearch = searchQuery.trim().startsWith("#");
    const liveFeed = usingLiveData
      ? (liveFeedQuery.data ?? []).filter((post) => canShowProfileId(post.author?.id ?? post.authorId))
      : [];
    const liveCurrentUser = usingLiveData && !isCurrentUserLoading ? currentUser : undefined;
    const liveProfiles = usingLiveData ? (liveProfilesQuery.data ?? []) : [];
    const peopleSource = uniqueProfiles(usingLiveData
      ? [liveCurrentUser, ...liveProfiles].filter((profile): profile is NonNullable<typeof liveCurrentUser> => Boolean(profile))
      : [currentUser, ...localProfiles]).filter((profile) => isSameLiveUserId(profile.id, currentUser.id) || isPublicProfile(profile));
    const servicesSource = usingLiveData
      ? (liveServicesQuery.data ?? []).filter((provider) => canShowProfileId(provider.ownerId))
      : filterPublicServiceProviders(
        applyLocalServiceAdminStateToProviders(
          [...(localDraftServicesQuery.data ?? []), ...serviceProviders],
          localServiceAdminStateQuery.data,
        ),
        localProfiles,
        currentUser.id,
      ).filter((provider) => canShowProfileId(provider.ownerId));
    const eventsSource = usingLiveData
      ? (liveEventsQuery.data ?? [])
      : getPublicEvents([...(localDraftEventsQuery.data ?? []), ...mockEvents], localEventAdminStateQuery.data);
    const localAnswerCounts = localAnswerCountsQuery.data ?? {};
    const questionsSource = usingLiveData
      ? (liveQuestionsQuery.data ?? []).filter(canShowQuestion)
      : [...(localDraftQuestionsQuery.data ?? []), ...mockQuestions].map((question) => ({
        ...question,
        answersCount: (mockQuestionAnswers[question.id]?.filter(canShowAnswer).length ?? question.answersCount) + (localAnswerCounts[question.id] ?? 0),
      })).filter(canShowQuestion);
    const fallbackPostSource = usingLiveData
      ? []
      : [...(localDraftPostsQuery.data ?? []), ...mockPosts].filter((post) => canShowProfileId(post.userId));
    const postSource = fallbackPostSource;

    const mockPostResults = postSource.map((post) => postToResult(post));
    const fallbackPostResults = fallbackPostSource.map((post) => postToResult(post, { source: "search-fallback" }));
    const livePostResults = liveFeed.map(livePostToResult);
    const postResults = usingLiveData ? livePostResults : mockPostResults;

    const services = servicesSource.map<ResultItem>((provider) => ({
      id: `service-${provider.id}`,
      type: "service",
      title: provider.businessName,
      subtitle: `${formatServiceCategory(provider)} - ${provider.location} - ${formatServiceRating(provider)}`,
      image: provider.profileImage,
      searchableText: [
        provider.businessName,
        formatServiceCategory(provider),
        provider.category,
        provider.location,
        provider.bio,
        provider.priceIndication,
        ...(provider.subcategories ?? []),
        ...(provider.tags ?? []),
        ...(provider.servicesOffered ?? []).flatMap((service) => [service.name, service.price, service.duration ?? ""]),
      ].join(" "),
      route: () => router.push({ pathname: "/service-profile", params: { providerId: provider.id } }),
    }));

    if (effectiveActiveFilter === "hashtags") {
      const liveHashtagPosts = livePostResults.filter((item) => {
        const livePost = liveFeed.find((candidate) => `post-${candidate.id}` === item.id);
        if (!livePost) return false;
        const tags = extractHashtags(livePost.caption);
        return isHashtagSearch ? hasExactHashtag(tags, searchQuery) : hasPartialHashtag(tags, searchQuery);
      });
      const fallbackHashtagPosts = fallbackPostResults.filter((item) => {
        const fallbackPost = fallbackPostSource.find((candidate) => `post-${candidate.id}` === item.id);
        if (!fallbackPost) return false;
        const tags = getPostHashtags(fallbackPost);
        return isHashtagSearch ? hasExactHashtag(tags, searchQuery) : hasPartialHashtag(tags, searchQuery);
      });
      const hashtagPosts = usingLiveData ? liveHashtagPosts : fallbackHashtagPosts;
      const hashtagServices = services.filter((item) => {
        const provider = servicesSource.find((candidate) => `service-${candidate.id}` === item.id);
        if (!provider) return false;
        return isHashtagSearch ? hasSearchTagMatch(provider.tags, searchQuery) : hasPartialHashtag(provider.tags, searchQuery);
      });

      return [...hashtagPosts, ...hashtagServices].slice(0, 24);
    }

    const people = peopleSource.map<ResultItem>((profile) => ({
      id: `person-${profile.id}`,
      type: "person",
      title: profile.name,
      subtitle: `${profile.location} - ${profile.interests.slice(0, 2).join(", ")}`,
      image: profile.avatar,
      searchableText: `${profile.name} ${profile.location} ${profile.interests.join(" ")} ${profile.aboutMe ?? ""} ${profile.hometown ?? ""} ${profile.region ?? ""}`,
      route: () => router.push({ pathname: "/user-profile", params: { userId: profile.id, source: "search" } }),
    }));

    const events = eventsSource.map<ResultItem>((event) => ({
      id: `event-${event.id}`,
      type: "event",
      title: event.title,
      subtitle: `${event.city} - ${event.date} - ${event.price}`,
      image: event.cover,
      searchableText: `${event.title} ${event.description} ${event.category} ${event.city} ${event.location} ${event.organizer} ${event.price} ${event.date} ${event.time}`,
      route: () => router.push({ pathname: "/event-detail", params: { eventId: event.id } }),
    }));

    const questions = questionsSource.map<ResultItem>((question) => ({
      id: `question-${question.id}`,
      type: "question",
      title: question.title,
      subtitle: `${question.category} - ${question.city} - ${formatReplyCount(question.answersCount)}`,
      image: question.author?.avatar,
      searchableText: `${question.title} ${question.body} ${question.category} ${question.city} ${question.country} ${question.language} ${question.author?.name ?? ""}`,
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
    servicesSource.forEach((provider) => {
      if (isPhysicalSearchLocation(provider.location)) {
        addLocation(provider.location, provider.businessName);
      }
    });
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
        searchableText: `${location.label} ${location.examples.join(" ")}`,
        route: () => {
          forcedHashtagFilterRef.current = false;
          const nextQuery = compactLocationLabel(location.label);
          setSearchQuery(nextQuery);
          setActiveFilter("locations");
          replaceSearchRoute(nextQuery, "locations");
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
    }[effectiveActiveFilter];

    if (!needle) return scopedResults.slice(0, 18);
    return scopedResults
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => normalize(item.searchableText ?? `${item.title} ${item.subtitle}`).includes(needle))
      .map(({ item, index }) => ({ item, index, score: getSearchResultScore(item, needle) }))
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .map(({ item }) => item)
      .slice(0, 24);
  }, [
    canShowProfileId,
    canShowAnswer,
    canShowQuestion,
    currentUser,
    effectiveActiveFilter,
    isCurrentUserLoading,
    liveEventsQuery.data,
    liveFeedQuery.data,
    liveProfilesQuery.data,
    liveQuestionsQuery.data,
    liveServicesQuery.data,
    localDraftEventsQuery.data,
    localEventAdminStateQuery.data,
    localDraftPostsQuery.data,
    localAnswerCountsQuery.data,
    localDraftQuestionsQuery.data,
    localDraftServicesQuery.data,
    localServiceAdminStateQuery.data,
    localProfiles,
    searchQuery,
    usingLiveData,
  ]);
  const isSearchLoading = usingLiveData && (
    effectiveActiveFilter === "top"
      ? liveFeedQuery.isLoading || liveProfilesQuery.isLoading || liveServicesQuery.isLoading || liveEventsQuery.isLoading || liveQuestionsQuery.isLoading
      : effectiveActiveFilter === "accounts"
        ? liveProfilesQuery.isLoading
        : effectiveActiveFilter === "hashtags"
          ? liveFeedQuery.isLoading || liveServicesQuery.isLoading
          : effectiveActiveFilter === "locations"
            ? liveProfilesQuery.isLoading || liveServicesQuery.isLoading || liveEventsQuery.isLoading || liveQuestionsQuery.isLoading || liveFeedQuery.isLoading
            : effectiveActiveFilter === "questions"
              ? liveQuestionsQuery.isLoading
              : effectiveActiveFilter === "services"
                ? liveServicesQuery.isLoading
                : liveEventsQuery.isLoading
  );
  const isSearchError = usingLiveData && (
    effectiveActiveFilter === "top"
      ? liveFeedQuery.isError || liveProfilesQuery.isError || liveServicesQuery.isError || liveEventsQuery.isError || liveQuestionsQuery.isError
      : effectiveActiveFilter === "accounts"
        ? liveProfilesQuery.isError
        : effectiveActiveFilter === "hashtags"
          ? liveFeedQuery.isError || liveServicesQuery.isError
          : effectiveActiveFilter === "locations"
            ? liveProfilesQuery.isError || liveServicesQuery.isError || liveEventsQuery.isError || liveQuestionsQuery.isError || liveFeedQuery.isError
            : effectiveActiveFilter === "questions"
              ? liveQuestionsQuery.isError
              : effectiveActiveFilter === "services"
                ? liveServicesQuery.isError
                : liveEventsQuery.isError
  );
  const emptySearchTitle = isSearchLoading ? "Searching..." : isSearchError ? "Could not load results" : "No results";
  const emptySearchText = isSearchLoading
    ? "Checking the latest accounts, hashtags, locations and listings."
    : isSearchError
      ? "Connection unavailable. Try again in a moment."
      : "Try another name, hashtag, location, service or event.";

  if (usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: "Search", headerShown: true }} />
      <ScrollView style={styles.scrollArea} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={[styles.searchBox, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Search size={18} color={colors.primary} />
          <TextInput
            style={[styles.input, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]}
            accessibilityLabel="Search"
            placeholder="Search"
            placeholderTextColor={colors.mutedForeground}
            value={searchQuery}
            onChangeText={handleSearchQueryChange}
            autoFocus={!query}
            returnKeyType="search"
            testID="search-input"
            maxLength={120}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity testID="search-clear" accessibilityRole="button" activeOpacity={0.7} accessibilityLabel="Clear search" style={styles.clearButton} onPress={() => {
              forcedHashtagFilterRef.current = false;
              setSearchQuery("");
              setActiveFilter("top");
              replaceSearchRoute("", "top");
            }}>
              <X size={17} color={colors.mutedForeground} />
            </TouchableOpacity>
          )}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filtersScroller} contentContainerStyle={styles.filtersRow}>
          {FILTERS.map((filter) => {
            const active = effectiveActiveFilter === filter.key;
            const isLockedByHashtagQuery = searchQuery.trim().startsWith("#") && filter.key !== "hashtags";
            return (
              <TouchableOpacity
                key={filter.key}
                testID={`search-filter-${filter.key}`}
                accessibilityRole="radio"
                accessibilityLabel={`Show ${filter.label.toLowerCase()} search results`}
                accessibilityState={{ checked: active, disabled: isLockedByHashtagQuery }}
                aria-checked={active}
                disabled={isLockedByHashtagQuery}
                style={[styles.filterPill, isLockedByHashtagQuery && styles.filterPillDisabled, { backgroundColor: active ? colors.primary : colors.secondary }]}
                activeOpacity={isLockedByHashtagQuery ? 1 : 0.75}
                onPress={() => {
                  forcedHashtagFilterRef.current = false;
                  setActiveFilter(filter.key);
                  replaceSearchRoute(searchQuery, filter.key);
                }}
              >
                <Text style={[styles.filterText, { color: active ? colors.primaryButtonText : colors.primary }]}>{filter.shortLabel ?? filter.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <View style={styles.tagsRow}>
          {suggestedTags.map((tag) => (
            <TouchableOpacity key={tag} testID={`search-tag-${normalizeTestIdValue(tag)}`} accessibilityRole="button" accessibilityLabel={`Search suggested hashtag ${tag}`} style={[styles.tagPill, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => {
              forcedHashtagFilterRef.current = true;
              setActiveFilter("hashtags");
              const nextQuery = toHashtagQuery(tag);
              setSearchQuery(nextQuery);
              replaceSearchRoute(nextQuery, "hashtags");
            }}>
              <Hash size={12} color={colors.primary} />
              <Text style={[styles.tagText, { color: colors.primary }]}>{tag}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{searchQuery.trim().startsWith("#") ? `Results with ${toHashtagQuery(searchQuery)}` : searchQuery.trim() ? "Results" : "Explore"}</Text>
          <Text style={[styles.resultCount, { color: colors.mutedForeground }]}>{results.length}</Text>
        </View>

        <View style={styles.resultsList}>
          {results.map((item) => (
            <TouchableOpacity key={item.id} testID={`search-result-${normalizeTestIdValue(item.id)}`} accessibilityRole="button" accessibilityLabel={`Open ${item.type} result ${item.title}`} style={[styles.resultCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.75} onPress={item.route}>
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
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{emptySearchTitle}</Text>
              <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>{emptySearchText}</Text>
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
  scrollArea: { flex: 1, minHeight: 0, marginBottom: 70 },
  content: { padding: 16, paddingBottom: 24, gap: 14 },
  searchBox: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 11 },
  input: { flex: 1, fontSize: 15, minHeight: 40 },
  clearButton: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  filtersScroller: { marginHorizontal: -16 },
  filtersRow: { flexDirection: "row", gap: 8, paddingHorizontal: 16 },
  filterPill: { minHeight: 40, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, justifyContent: "center", flexShrink: 0 },
  filterPillDisabled: { opacity: 0.45 },
  filterText: { fontSize: 12, fontWeight: "900" as const, flexShrink: 0 },
  tagsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tagPill: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 40, borderRadius: 20, paddingHorizontal: 11, paddingVertical: 8 },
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

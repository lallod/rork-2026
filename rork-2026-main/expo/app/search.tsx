import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedTextInput as TextInput } from "@/components/LocalizedText";

import { Stack, router, useLocalSearchParams } from "expo-router";
import LocalEventCoverPreview from "@/components/LocalEventCoverPreview";
import { useQuery } from "@tanstack/react-query";
import { Calendar, ChevronRight, Hash, HelpCircle, MapPin, Search, Sparkles, User, X } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import type { Event, Post, ServiceProvider } from "@/types/domain";
import { serviceCategories } from "@/constants/serviceCategories";
import AppBottomNav from "@/components/AppBottomNav";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { fetchLiveProfiles } from "@/lib/api/profiles";
import { fetchLiveServiceProviders } from "@/lib/api/services";
import { fetchLiveEvents } from "@/lib/api/events";
import { fetchLiveFeedPosts, LiveFeedPost, type FeedQueryParams } from "@/lib/api/social";
import { fetchLiveQuestions, type LiveQuestion } from "@/lib/api/questions";
import { queryKeys } from "@/lib/api/queryKeys";
import { firstParam } from "@/lib/routing/params";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { useAppData } from "@/contexts/AppDataContext";
import { fetchLocalServiceProviders } from "@/lib/services/localServices";
import { fetchLocalServiceReviewState } from "@/lib/services/localServiceReviewState";
import { applyLocalServiceReviewStateToProviders } from "@/lib/services/publicServiceReviewState";
import { filterPublicServiceProviders } from "@/lib/services/publicServiceVisibility";
import { fetchLocalEvents } from "@/lib/events/localEvents";
import LocalEventFeedback from "@/components/LocalEventFeedback";
import { fetchLocalEventVisibilityState } from "@/lib/events/localEventVisibilityState";
import { getPublicEvents } from "@/lib/events/publicEventVisibility";
import { fetchLocalQuestions } from "@/lib/questions/localQuestions";
import { fetchLocalQuestionAnswerCounts } from "@/lib/questions/localAnswers";
import { fetchLocalFeedPosts } from "@/lib/feed/localFeed";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { fetchLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLocalUserPreferences } from "@/lib/settings/localPreferences";
import { canShowProfileId as canShowVisibleProfileId, isProfileHiddenOrBlocked } from "@/lib/safety/profileVisibility";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { MemberTranslationField } from "@/components/translation/MemberTranslationField";
import { EventTranslationField } from "@/components/translation/SyntheticEventTranslation";
import { QuestionTextTranslation } from "@/components/translation/QuestionTextTranslation";

type SearchFilter = "top" | "accounts" | "hashtags" | "locations" | "questions" | "services" | "events";

type ResultItem = {
  id: string;
  type: "person" | "post" | "service" | "event" | "question" | "location";
  title: string;
  subtitle: string;
  image?: string;
  searchableText?: string;
  translation?: {
    kind: "post" | "event" | "question";
    id: string;
    field: "body" | "title";
    original: string;
    ownerId: string;
    slot: "title" | "subtitle";
    prefix?: string;
    isSynthetic?: boolean;
    isAnonymous?: boolean;
  };
  route: () => void;
};

const RESULT_TYPE_LABELS: Record<ResultItem["type"], string> = {
  person: "Person",
  post: "Post",
  service: "Service",
  event: "Event",
  question: "Question",
  location: "Location",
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

function getPostHashtags(post: Pick<Post, "hashtags" | "content">) {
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

function postPreview(prefix: string, body: string) {
  const caption = stripHashtags(body);
  return `${prefix}${caption.slice(0, 86)}${caption.length > 86 ? "..." : ""}`;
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
  const tags = getPostHashtags({ content: post.caption, hashtags: post.hashtags ?? [] });
  const location = post.locationLabel || [post.city, post.country].filter(Boolean).join(", ");
  const tagText = tags.length > 0 ? `${tags.map((tag) => `#${tag}`).join(" ")} - ` : "";
  const locationText = location ? `${location} - ` : "";
  const prefix = `${tagText}${locationText}`;

  return {
    id: `post-${post.id}`,
    type: "post",
    title: authorName,
    subtitle: postPreview(prefix, post.caption),
    translation: !post.isSynthetic && post.authorId ? {
      kind: "post", id: post.id, field: "body", original: post.caption,
      ownerId: post.authorId, slot: "subtitle", prefix,
    } : undefined,
    image: authorAvatar ?? post.mediaUrl,
    searchableText: `${authorName} ${post.caption} ${tags.join(" ")} ${location}`,
    route: () => router.push({ pathname: "/post-detail", params: { postId: post.id } }),
  };
}

function postToResult(post: Post): ResultItem {
  const tags = getPostHashtags(post);
  return {
    id: `post-${post.id}`,
    type: "post",
    title: post.userName,
    subtitle: `${tags.map((tag) => `#${tag}`).join(" ")} - ${post.content.slice(0, 86)}${post.content.length > 86 ? "..." : ""}`,
    image: post.userAvatar,
    searchableText: `${post.userName} ${post.content} ${tags.join(" ")}`,
    route: () => router.push({ pathname: "/post-detail", params: { postId: post.id } }),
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

function eventToResult(event: Event, translate: (value: string) => string, live: boolean): ResultItem {
  return {
    id: `event-${event.id}`,
    type: "event",
    title: event.title,
    subtitle: `${translate(event.city)} - ${event.date} - ${translate(event.price)}`,
    image: event.cover,
    searchableText: `${event.title} ${event.description} ${event.category} ${event.city} ${event.location} ${event.organizer} ${event.price} ${event.date} ${event.time}`,
    translation: live && event.status === "published" && event.organizerId ? {
      kind: "event", id: event.id, field: "title", original: event.title,
      ownerId: event.organizerId, slot: "title", isSynthetic: event.isSynthetic === true,
    } : undefined,
    route: () => router.push({ pathname: "/event-detail", params: { eventId: event.id } }),
  };
}

function SearchResultRow({ item, translation }: {
  item: ResultItem;
  translation: Pick<React.ComponentProps<typeof MemberTranslationField>, "memberId" | "eligible" | "isAccessible">;
}) {
  const { colors } = useTheme();
  const renderResult = (text?: string) => {
    const title = item.translation?.slot === "title" && text !== undefined ? text : item.title;
    const subtitle = item.translation?.slot === "subtitle" && text !== undefined
      ? postPreview(item.translation.prefix ?? "", text) : item.subtitle;
    return <TouchableOpacity testID={`search-result-${normalizeTestIdValue(item.id)}`} accessibilityRole="button" accessibilityLabel={`Open ${item.type} result ${title}`} style={[styles.resultCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.75} onPress={item.route}>
      {item.image ? <LocalEventCoverPreview uri={item.image} style={[styles.resultImage, { backgroundColor: colors.secondary }]} /> : <View style={[styles.resultImage, { backgroundColor: colors.secondary }]} />}
      <View style={styles.resultBody}>
        <View style={styles.resultTopRow}>
          {item.type === "person" && <User size={13} color={colors.info} />}
          {item.type === "post" && <Hash size={13} color={colors.accent} />}
          {item.type === "location" && <MapPin size={13} color={colors.success} />}
          {item.type === "question" && <HelpCircle size={13} color={colors.accent} />}
          {item.type === "service" && <Sparkles size={13} color={colors.primary} />}
          {item.type === "event" && <Calendar size={13} color={colors.warning} />}
          <Text style={[styles.resultType, { color: colors.mutedForeground }]}>{RESULT_TYPE_LABELS[item.type]}</Text>
        </View>
        <Text translate={false} style={[styles.resultTitle, { color: colors.foreground }]} numberOfLines={1}>{title}</Text>
        <Text translate={false} style={[styles.resultSubtitle, { color: colors.mutedForeground }]} numberOfLines={2}>{subtitle}</Text>
      </View>
      <ChevronRight size={16} color={colors.mutedForeground} />
    </TouchableOpacity>;
  };
  if (!item.translation) return renderResult();
  if (item.translation.kind === "question") return <QuestionTextTranslation {...translation}
    kind={item.translation.isSynthetic ? "synthetic-question" : "question"} id={item.translation.id}
    questionId={item.translation.id} field="title" original={item.translation.original}
    ownerId={item.translation.isAnonymous ? null : item.translation.ownerId}
    questionOwnerId={item.translation.isAnonymous ? null : item.translation.ownerId}
    isAnonymous={Boolean(item.translation.isAnonymous)} compact>{renderResult}</QuestionTextTranslation>;
  if (item.translation.kind === "event") return <EventTranslationField {...translation} kind="event"
    isSynthetic={item.translation.isSynthetic} id={item.translation.id} parentId={item.translation.ownerId}
    field="title" original={item.translation.original}>{renderResult}</EventTranslationField>;
  return <MemberTranslationField {...translation} kind={item.translation.kind} id={item.translation.id}
    parentId={item.translation.ownerId} field={item.translation.field} original={item.translation.original}>
    {renderResult}
  </MemberTranslationField>;
}

export default function SearchScreen() {
  const { bottomNavHeight } = useMobileLayout();
  const { filter, query } = useLocalSearchParams<{ filter?: string | string[]; query?: string | string[] }>();
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { dataSourceMode, authUserId } = useAppAccess();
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
    return canShowVisibleProfileId(userId, {
      currentUserId: currentUser.id,
      liveCurrentUserId,
      profiles: localProfiles,
      hiddenProfileIds,
      blockedProfileIds,
    });
  }, [blockedProfileIds, currentUser.id, hiddenProfileIds, liveCurrentUserId, localProfiles]);
  const canShowLiveProfileId = useCallback((userId?: string) => {
    if (!userId || isSameLiveUserId(userId, currentUser.id) || isSameLiveUserId(userId, liveCurrentUserId)) {
      return true;
    }

    return !isProfileHiddenOrBlocked(userId, hiddenProfileIds, blockedProfileIds);
  }, [blockedProfileIds, currentUser.id, hiddenProfileIds, liveCurrentUserId]);
  const canShowQuestion = useCallback((question: LiveQuestion) => {
    const isOwnQuestion = isSameLiveUserId(question.authorId, currentUser.id) || isSameLiveUserId(question.authorId, liveCurrentUserId);
    if (question.status !== "published" && !isOwnQuestion) {
      return false;
    }

    if (usingLiveData) {
      return isOwnQuestion || canShowLiveProfileId(question.authorId);
    }

    if (!isOwnQuestion && question.author && !isPublicProfile(question.author)) {
      return false;
    }

    return isOwnQuestion || canShowProfileId(question.authorId);
  }, [canShowLiveProfileId, canShowProfileId, currentUser.id, liveCurrentUserId, usingLiveData]);
  const initialQuery = firstParam(query);
  const initialFilter = parseSearchFilter(firstParam(filter));
  const [searchQuery, setSearchQuery] = useState(initialQuery ?? "");
  const [activeFilter, setActiveFilter] = useState<SearchFilter>(initialQuery?.trim().startsWith("#") ? "hashtags" : initialFilter);
  const forcedHashtagFilterRef = useRef(Boolean(initialQuery?.trim().startsWith("#")));
  const effectiveActiveFilter: SearchFilter = searchQuery.trim().startsWith("#") ? "hashtags" : activeFilter;
  const trimmedSearchQuery = searchQuery.trim();
  const translationAccount = useSettingsAccount(authUserId ?? "", JSON.stringify([dataSourceMode, searchQuery, effectiveActiveFilter]));
  const liveSearchTag = trimmedSearchQuery.startsWith("#") ? normalize(trimmedSearchQuery) : "";
  const liveSearchText = trimmedSearchQuery.startsWith("#") ? "" : trimmedSearchQuery;
  const liveFeedParams = useMemo<FeedQueryParams>(() => ({
    query: liveSearchText,
    tag: effectiveActiveFilter === "hashtags" ? normalize(trimmedSearchQuery) : liveSearchTag,
    tagMatch: effectiveActiveFilter === "hashtags" && !trimmedSearchQuery.startsWith("#") ? "partial" : "exact",
    limit: trimmedSearchQuery ? 80 : undefined,
  }), [effectiveActiveFilter, liveSearchTag, liveSearchText, trimmedSearchQuery]);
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
    const trimmedQuery = nextQuery.trim();
    // Keep the mounted input and its untrimmed value while synchronizing search parameters.
    router.setParams({
      query: nextQuery || undefined,
      filter: trimmedQuery.startsWith("#") ? "hashtags" : nextFilter === "top" ? undefined : nextFilter,
    });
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
  const localServiceReviewStateQuery = useQuery({
    queryKey: queryKeys.services.localReviewState,
    queryFn: fetchLocalServiceReviewState,
    enabled: !usingLiveData,
    refetchOnMount: "always",
    staleTime: 0,
  });

  const liveEventsQuery = useQuery({
    queryKey: queryKeys.events.liveFiltered(liveEventsFiltersKey, liveCurrentUserId),
    queryFn: () => fetchLiveEvents(liveEventsParams, liveCurrentUserId),
    enabled: usingLiveData && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
    retry: 1,
  });
  const localDraftEventsQuery = useQuery<Event[]>({
    queryKey: queryKeys.events.localDrafts,
    queryFn: fetchLocalEvents,
    retry: false,
    enabled: !usingLiveData,
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const localEventVisibilityStateQuery = useQuery({
    queryKey: queryKeys.events.localVisibilityState,
    queryFn: fetchLocalEventVisibilityState,
    enabled: !usingLiveData,
    refetchOnMount: "always",
    staleTime: 0,
  });

  const localEventReadBlocked = !usingLiveData && (!localDraftEventsQuery.isSuccess || !localEventVisibilityStateQuery.isSuccess);
  const localEventReadError = !usingLiveData && (localDraftEventsQuery.isError || localEventVisibilityStateQuery.isError);
  const localEventSearchRelevant = !usingLiveData && ["top", "locations", "events"].includes(effectiveActiveFilter);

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
        .filter((post) => canShowLiveProfileId(post.author?.id ?? post.authorId))
        .flatMap((post) => getPostHashtags({ content: post.caption, hashtags: post.hashtags ?? [] }))
      : (localDraftPostsQuery.data ?? [])
        .filter((post) => canShowProfileId(post.userId))
        .flatMap(getPostHashtags);
    const serviceTags = usingLiveData
      ? (liveServicesQuery.data ?? []).flatMap((provider) => provider.tags ?? [])
      : filterPublicServiceProviders(
        applyLocalServiceReviewStateToProviders(
          localDraftServicesQuery.data ?? [],
          localServiceReviewStateQuery.data,
        ),
        localProfiles,
        [currentUser.id, liveCurrentUserId],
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

    return uniqueTags.slice(0, 8);
  }, [canShowLiveProfileId, canShowProfileId, currentUser.id, liveCurrentUserId, liveFeedQuery.data, liveServicesQuery.data, localDraftPostsQuery.data, localDraftServicesQuery.data, localProfiles, localServiceReviewStateQuery.data, searchQuery, usingLiveData]);

  const results = useMemo<ResultItem[]>(() => {
    const needle = normalize(searchQuery);
    const isHashtagSearch = searchQuery.trim().startsWith("#");
    const liveFeed = usingLiveData
      ? (liveFeedQuery.data ?? []).filter((post) => canShowLiveProfileId(post.author?.id ?? post.authorId))
      : [];
    const liveCurrentUser = usingLiveData && !isCurrentUserLoading ? currentUser : undefined;
    const liveProfiles = usingLiveData ? (liveProfilesQuery.data ?? []) : [];
    const peopleSource = uniqueProfiles(usingLiveData
      ? [liveCurrentUser, ...liveProfiles].filter((profile): profile is NonNullable<typeof liveCurrentUser> => Boolean(profile))
      : [currentUser, ...localProfiles]).filter((profile) => isSameLiveUserId(profile.id, currentUser.id) || isSameLiveUserId(profile.id, liveCurrentUserId) || isPublicProfile(profile));
    const servicesSource = usingLiveData
      ? (liveServicesQuery.data ?? []).filter((provider) => canShowLiveProfileId(provider.ownerId))
      : filterPublicServiceProviders(
        applyLocalServiceReviewStateToProviders(
          localDraftServicesQuery.data ?? [],
          localServiceReviewStateQuery.data,
        ),
        localProfiles,
        [currentUser.id, liveCurrentUserId],
      ).filter((provider) => canShowProfileId(provider.ownerId));
    const eventsSource = usingLiveData
      ? (liveEventsQuery.data ?? [])
      : localEventReadBlocked ? [] : getPublicEvents(localDraftEventsQuery.data ?? [], localEventVisibilityStateQuery.data);
    const localAnswerCounts = localAnswerCountsQuery.data ?? {};
    const questionsSource = usingLiveData
      ? (liveQuestionsQuery.data ?? []).filter(canShowQuestion)
      : (localDraftQuestionsQuery.data ?? []).map((question) => ({
        ...question,
        answersCount: question.answersCount + (localAnswerCounts[question.id] ?? 0),
      })).filter(canShowQuestion);
    const fallbackPostSource = usingLiveData
      ? []
      : (localDraftPostsQuery.data ?? []).filter((post) => canShowProfileId(post.userId));
    const localPostResults = fallbackPostSource.map((post) => postToResult(post));
    const livePostResults = liveFeed.map(livePostToResult);
    const postResults = usingLiveData ? livePostResults : localPostResults;

    const services = servicesSource.map<ResultItem>((provider) => ({
      id: `service-${provider.id}`,
      type: "service",
      title: provider.businessName,
      subtitle: `${t(formatServiceCategory(provider))} - ${t(provider.location)} - ${t(formatServiceRating(provider))}`,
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
        const tags = getPostHashtags({ content: livePost.caption, hashtags: livePost.hashtags ?? [] });
        return isHashtagSearch ? hasExactHashtag(tags, searchQuery) : hasPartialHashtag(tags, searchQuery);
      });
      const fallbackHashtagPosts = localPostResults.filter((item) => {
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
      subtitle: `${profile.location} - ${profile.interests.slice(0, 2).map((interest) => t(interest)).join(", ")}`,
      image: profile.avatar,
      searchableText: `${profile.name} ${profile.location} ${profile.interests.join(" ")} ${profile.aboutMe ?? ""} ${profile.hometown ?? ""} ${profile.region ?? ""}`,
      route: () => router.push({ pathname: "/user-profile", params: { userId: profile.id, source: "search" } }),
    }));

    const events = eventsSource.map((event) => eventToResult(event, t, usingLiveData));

    const questions = questionsSource.map<ResultItem>((question) => ({
      id: `question-${question.id}`,
      type: "question",
      title: question.title,
      subtitle: `${t(question.category)} - ${t(question.city)} - ${t(formatReplyCount(question.answersCount))}`,
      image: question.author?.avatar,
      translation: usingLiveData && question.status === "published" ? {
        kind: "question", id: question.id, field: "title", original: question.title,
        ownerId: question.authorId, slot: "title", isSynthetic: question.isSynthetic === true, isAnonymous: Boolean(question.isAnonymous),
      } : undefined,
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
        subtitle: t(`${location.count} result${location.count === 1 ? "" : "s"} - ${location.examples.join(", ")}`),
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
    canShowLiveProfileId,
    canShowQuestion,
    currentUser,
    effectiveActiveFilter,
    isCurrentUserLoading,
    liveCurrentUserId,
    liveEventsQuery.data,
    liveFeedQuery.data,
    liveProfilesQuery.data,
    liveQuestionsQuery.data,
    liveServicesQuery.data,
    localDraftEventsQuery.data,
    localEventReadBlocked,
    localEventVisibilityStateQuery.data,
    localDraftPostsQuery.data,
    localAnswerCountsQuery.data,
    localDraftQuestionsQuery.data,
    localDraftServicesQuery.data,
    localServiceReviewStateQuery.data,
    localProfiles,
    searchQuery,
    t,
    usingLiveData,
  ]);
  const isSearchTranslationAccessible = (item: ResultItem) => {
    const source = item.translation;
    if (!source || !usingLiveData || !translationAccount.isCurrent() || isCurrentUserLoading || isCurrentUserError
      || !isSameLiveUserId(authUserId, liveCurrentUserId)
      || !preferencesQuery.isSuccess || preferencesQuery.isFetching || !canShowLiveProfileId(source.ownerId)) return false;
    if (source.kind === "post") return liveFeedQuery.isSuccess && !liveFeedQuery.isFetching
      && Boolean(liveFeedQuery.data?.some((post) => post.id === source.id && post.caption === source.original
        && post.authorId === source.ownerId && !post.isSynthetic));
    if (source.kind === "question") return liveQuestionsQuery.isSuccess && !liveQuestionsQuery.isFetching
      && Boolean(liveQuestionsQuery.data?.some(question => question.id === source.id && question.title === source.original
        && question.authorId === source.ownerId && question.status === "published"
        && Boolean(question.isSynthetic) === Boolean(source.isSynthetic) && Boolean(question.isAnonymous) === Boolean(source.isAnonymous)));
    return liveEventsQuery.isSuccess && !liveEventsQuery.isFetching
      && Boolean(liveEventsQuery.data?.some((event) => event.id === source.id && event.title === source.original
        && event.organizerId === source.ownerId && event.status === "published" && Boolean(event.isSynthetic) === Boolean(source.isSynthetic)));
  };
  const isSearchLoading = !usingLiveData ? localEventSearchRelevant && localEventReadBlocked && !localEventReadError : (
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
  const isSearchError = !usingLiveData ? localEventSearchRelevant && localEventReadError : (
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
      <ScrollView style={[styles.scrollArea, { marginBottom: bottomNavHeight }]} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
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
          {localEventSearchRelevant && <LocalEventFeedback readError={localEventReadError} fetching={localDraftEventsQuery.isFetching || localEventVisibilityStateQuery.isFetching} onRetry={() => { void localDraftEventsQuery.refetch(); void localEventVisibilityStateQuery.refetch(); }} />}
          {results.map((item) => (
            <SearchResultRow key={JSON.stringify([searchQuery, effectiveActiveFilter, item.id])} item={item}
              translation={{ memberId: authUserId ?? "", eligible: usingLiveData && Boolean(item.translation),
                isAccessible: () => isSearchTranslationAccessible(item) }} />
          ))}

          {results.length === 0 && !(localEventSearchRelevant && localEventReadError) && (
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
  scrollArea: { flex: 1, minHeight: 0 },
  content: { padding: 16, paddingBottom: 24, gap: 14 },
  searchBox: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 11 },
  input: { flex: 1, minWidth: 0, fontSize: 16, minHeight: 48 },
  clearButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  filtersScroller: { marginHorizontal: -16 },
  filtersRow: { flexDirection: "row", gap: 8, paddingHorizontal: 16 },
  filterPill: { minHeight: 44, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 8, justifyContent: "center", flexShrink: 0 },
  filterPillDisabled: { opacity: 0.45 },
  filterText: { fontSize: 12, fontWeight: "900" as const, flexShrink: 0 },
  tagsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tagPill: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, borderRadius: 22, paddingHorizontal: 11, paddingVertical: 8 },
  tagText: { fontSize: 12, fontWeight: "800" as const },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 2 },
  sectionTitle: { fontSize: 18, fontWeight: "900" as const },
  resultCount: { fontSize: 12, fontWeight: "800" as const },
  resultsList: { gap: 10 },
  resultCard: { flexDirection: "row", alignItems: "center", borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 10, gap: 10 },
  resultImage: { width: 52, height: 52, borderRadius: 16 },
  resultBody: { flex: 1, gap: 3 },
  resultTopRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  resultType: { fontSize: 10, fontWeight: "800" as const, textTransform: "uppercase" },
  resultTitle: { fontSize: 14, fontWeight: "900" as const },
  resultSubtitle: { fontSize: 12, lineHeight: 16 },
  emptyState: { alignItems: "center", borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, gap: 6, padding: 22 },
  emptyTitle: { fontSize: 15, fontWeight: "900" as const },
  emptyText: { fontSize: 12, lineHeight: 17, textAlign: "center" },
});

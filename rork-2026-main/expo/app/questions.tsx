import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, ScrollView, StyleSheet, View } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedTextInput as TextInput } from "@/components/LocalizedText";

import { Stack, router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { HelpCircle, MapPin, MessageCircle, Plus, Search, Sparkles, X } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { fetchLiveQuestionCategories, fetchLiveQuestions, getDefaultQuestionCategoryLabels, type LiveQuestion } from "@/lib/api/questions";
import { queryKeys } from "@/lib/api/queryKeys";
import { LONG_LIST_PERFORMANCE_PROPS } from "@/lib/ui/listPerformance";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalQuestions } from "@/lib/questions/localQuestions";
import { fetchLocalQuestionAnswerCounts } from "@/lib/questions/localAnswers";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { QuestionContentTranslation, type QuestionTranslationAccess } from "@/components/translation/QuestionTextTranslation";
import { useQuestionTranslationAccess } from "@/lib/translation/useQuestionTranslationAccess";

const BASE_CATEGORY_FILTERS = ["All", ...getDefaultQuestionCategoryLabels()];
const QUESTIONS_PAGE_SIZE = 20;

function normalizeTestIdValue(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function normalizeSearchText(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function formatQuestionTime(createdAt?: string) {
  if (!createdAt) return "Just now";
  const createdTime = new Date(createdAt).getTime();
  if (!Number.isFinite(createdTime)) return "Just now";
  const minutes = Math.max(0, Math.floor((Date.now() - createdTime) / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function formatReplyCount(count: number) {
  return `${count} ${count === 1 ? "reply" : "replies"}`;
}

function QuestionCard({ item, translation }: { item: LiveQuestion; translation: QuestionTranslationAccess }) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.questionCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
    >
      <View style={styles.questionTopRow}>
        <View style={[styles.questionIcon, { backgroundColor: colors.primary + "16" }]}>
          <HelpCircle size={17} color={colors.primary} />
        </View>
        <View style={styles.questionMeta}>
          <Text style={[styles.questionCategory, { color: colors.primary }]} numberOfLines={1}>{item.category}</Text>
          <Text style={[styles.questionLocation, { color: colors.mutedForeground }]} numberOfLines={1}>{item.city}, {item.country} / {formatQuestionTime(item.createdAt)}</Text>
        </View>
      </View>
      <QuestionContentTranslation question={item} field="title" translation={translation} compact>
        {text => <TouchableOpacity testID={`question-card-${item.id}`} accessibilityRole="button"
          accessibilityLabel={`Open question ${item.title}`} style={styles.questionTitleButton} activeOpacity={0.78}
          onPress={() => router.push({ pathname: "/question-detail", params: { questionId: item.id } })}>
          <Text translate={false} style={[styles.questionTitle, { color: colors.foreground }]} numberOfLines={2}>{text}</Text>
        </TouchableOpacity>}
      </QuestionContentTranslation>
      <QuestionContentTranslation question={item} field="body" translation={translation} compact>
        {text => <Text translate={false} style={[styles.questionBody, { color: colors.textSecondary }]} numberOfLines={3}>{text}</Text>}
      </QuestionContentTranslation>
      <View style={styles.questionFooter}>
        <View style={styles.footerMeta}>
          <MessageCircle size={13} color={colors.accent} />
          <Text style={[styles.footerMetaText, { color: colors.accent }]}>{formatReplyCount(item.answersCount)}</Text>
        </View>
        <Text translate={item.isAnonymous || !item.author?.name} style={[styles.authorText, { color: colors.mutedForeground }]}>{item.isAnonymous ? "Anonymous" : item.author?.name ?? "Community member"}</Text>
      </View>
    </View>
  );
}

export default function QuestionsScreen() {
  const { topInset } = useMobileLayout();
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [liveQuestions, setLiveQuestions] = useState<LiveQuestion[]>([]);
  const [isLoadingMoreQuestions, setIsLoadingMoreQuestions] = useState(false);
  const [hasMoreLiveQuestions, setHasMoreLiveQuestions] = useState(true);
  const city = currentUser.location?.split(",")[0]?.trim();
  const usingLiveQuestions = dataSourceMode === "live";
  const liveCurrentUserId = usingLiveQuestions && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const canShowProfileId = useCallback((userId?: string) => {
    if (!userId || isSameLiveUserId(userId, currentUser.id) || isSameLiveUserId(userId, liveCurrentUserId)) {
      return true;
    }

    const profile = profiles.find((item) => isSameLiveUserId(item.id, userId));
    return Boolean(profile && isPublicProfile(profile));
  }, [currentUser.id, liveCurrentUserId, profiles]);
  const canShowQuestion = useCallback((question: LiveQuestion) => {
    const isOwnQuestion = isSameLiveUserId(question.authorId, currentUser.id) || isSameLiveUserId(question.authorId, liveCurrentUserId);
    if (question.status !== "published" && !isOwnQuestion) {
      return false;
    }

    if (usingLiveQuestions) {
      return true;
    }

    if (!isOwnQuestion && question.author && !isPublicProfile(question.author)) {
      return false;
    }

    return isOwnQuestion || canShowProfileId(question.authorId);
  }, [canShowProfileId, currentUser.id, liveCurrentUserId, usingLiveQuestions]);
  const liveQuestionParams = useMemo(() => ({
    category: selectedCategory === "All" ? undefined : selectedCategory,
    query: searchQuery.trim(),
    limit: QUESTIONS_PAGE_SIZE,
    offset: 0,
  }), [searchQuery, selectedCategory]);
  const liveQuestionFiltersKey = JSON.stringify(liveQuestionParams);
  const localDraftQuestionsQuery = useQuery<LiveQuestion[]>({
    queryKey: queryKeys.questions.localDrafts,
    queryFn: fetchLocalQuestions,
    enabled: !usingLiveQuestions,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const liveQuestionCategoriesQuery = useQuery({
    queryKey: queryKeys.questions.categories,
    queryFn: fetchLiveQuestionCategories,
    enabled: usingLiveQuestions,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const questionsQuery = useQuery({
    queryKey: queryKeys.questions.liveFiltered(liveQuestionFiltersKey),
    queryFn: () => fetchLiveQuestions(liveQuestionParams),
    enabled: usingLiveQuestions && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
    retry: 1,
  });
  const localAnswerCountsQuery = useQuery<Record<string, number>>({
    queryKey: queryKeys.questions.localAnswerCounts,
    queryFn: fetchLocalQuestionAnswerCounts,
    initialData: {},
    enabled: !usingLiveQuestions,
    refetchOnMount: "always",
    staleTime: 0,
  });
  const questionTranslation = useQuestionTranslationAccess(liveQuestionFiltersKey,
    () => questionsQuery.isSuccess && !questionsQuery.isFetching && !isLoadingMoreQuestions);

  useEffect(() => {
    if (!usingLiveQuestions) {
      setLiveQuestions([]);
      setHasMoreLiveQuestions(true);
      return;
    }

    const firstPage = questionsQuery.data ?? [];
    setLiveQuestions(firstPage);
    setHasMoreLiveQuestions(firstPage.length >= QUESTIONS_PAGE_SIZE);
  }, [questionsQuery.data, usingLiveQuestions]);

  const loadMoreLiveQuestions = useCallback(() => {
    if (!usingLiveQuestions || isLoadingMoreQuestions || !hasMoreLiveQuestions || questionsQuery.isLoading || questionsQuery.isError) {
      return;
    }

    setIsLoadingMoreQuestions(true);
    void fetchLiveQuestions({ ...liveQuestionParams, offset: liveQuestions.length })
      .then((nextQuestions) => {
        setHasMoreLiveQuestions(nextQuestions.length >= QUESTIONS_PAGE_SIZE);
        setLiveQuestions((previous) => {
          const existingIds = new Set(previous.map((question) => question.id));
          const uniqueNextQuestions = nextQuestions.filter((question) => !existingIds.has(question.id));
          return [...previous, ...uniqueNextQuestions];
        });
      })
      .catch(() => undefined)
      .finally(() => {
        setIsLoadingMoreQuestions(false);
      });
  }, [hasMoreLiveQuestions, isLoadingMoreQuestions, liveQuestionParams, liveQuestions.length, questionsQuery.isError, questionsQuery.isLoading, usingLiveQuestions]);

  const questions = useMemo(() => {
    if (usingLiveQuestions) {
      return liveQuestions.filter(canShowQuestion);
    }

    const localAnswerCounts = localAnswerCountsQuery.data ?? {};
    return (localDraftQuestionsQuery.data ?? []).map((question) => ({
      ...question,
      answersCount: question.answersCount + (localAnswerCounts[question.id] ?? 0),
    })).filter(canShowQuestion);
  }, [canShowQuestion, liveQuestions, localAnswerCountsQuery.data, localDraftQuestionsQuery.data, usingLiveQuestions]);
  const categoryFilters = useMemo(() => {
    const liveCategoryFilters = usingLiveQuestions && liveQuestionCategoriesQuery.data?.length
      ? ["All", ...liveQuestionCategoriesQuery.data]
      : BASE_CATEGORY_FILTERS;
    const questionCategories = questions
      .map((question) => question.category)
      .filter((category) => normalizeSearchText(category).length > 0);
    return Array.from(new Set([...liveCategoryFilters, ...questionCategories]));
  }, [liveQuestionCategoriesQuery.data, questions, usingLiveQuestions]);
  useEffect(() => {
    if (!categoryFilters.includes(selectedCategory)) {
      setSelectedCategory("All");
    }
  }, [categoryFilters, selectedCategory]);
  const filteredQuestions = useMemo(() => {
    const normalizedQuery = normalizeSearchText(searchQuery);
    const normalizedSelectedCategory = normalizeSearchText(selectedCategory);
    return questions.filter((question) => {
      const matchesCategory = selectedCategory === "All" || normalizeSearchText(question.category) === normalizedSelectedCategory;
      const matchesQuery = !normalizedQuery
        || normalizeSearchText(question.title).includes(normalizedQuery)
        || normalizeSearchText(question.body).includes(normalizedQuery)
        || normalizeSearchText(question.city).includes(normalizedQuery)
        || normalizeSearchText(question.category).includes(normalizedQuery);
      return matchesCategory && matchesQuery;
    });
  }, [questions, searchQuery, selectedCategory]);
  const hasActiveQuestionFilter = selectedCategory !== "All" || searchQuery.trim().length > 0;
  const emptyQuestionsTitle = usingLiveQuestions && questionsQuery.isLoading
    ? "Loading questions..."
    : usingLiveQuestions && questionsQuery.isError
      ? "Could not load questions"
      : hasActiveQuestionFilter
        ? "No matching questions"
        : "No questions found";
  const emptyQuestionsText = usingLiveQuestions && questionsQuery.isLoading
    ? "Checking the latest community questions."
    : usingLiveQuestions && questionsQuery.isError
      ? "Connection unavailable. Try again in a moment."
      : hasActiveQuestionFilter
        ? "Clear search or choose another category."
        : "Ask the first question.";

  if (usingLiveQuestions && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: topInset + 16, backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <AppBrandBadge markOnly />
        <View style={styles.headerCopy}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Questions</Text>
        </View>
        <TouchableOpacity testID="questions-create" accessibilityRole="button" accessibilityLabel="Create question" style={[styles.headerButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => router.push("/create-question")}>
          <Plus size={18} color={colors.primaryButtonText} />
        </TouchableOpacity>
      </View>

      <FlatList
        {...LONG_LIST_PERFORMANCE_PROPS}
        data={filteredQuestions}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <QuestionCard item={item} translation={{ ...questionTranslation,
          eligible: questionTranslation.eligible && liveQuestions.includes(item) }} />}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        onEndReached={loadMoreLiveQuestions}
        onEndReachedThreshold={0.45}
        ListHeaderComponent={
          <View>
            <View style={styles.heroCard}>
              <View style={[styles.heroIcon, { backgroundColor: colors.accent + "18" }]}>
                <Sparkles size={20} color={colors.accent} />
              </View>
              <View style={styles.heroCopy}>
                <Text style={[styles.heroTitle, { color: colors.foreground }]}>Community threads</Text>
              </View>
              <View style={[styles.cityPill, { backgroundColor: colors.secondary }]}>
                <MapPin size={12} color={colors.primary} />
                <Text style={[styles.cityText, { color: colors.primary }]}>{city || "Nearby"}</Text>
              </View>
            </View>

            <View style={[styles.searchBar, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <Search size={17} color={colors.mutedForeground} />
              <TextInput
                testID="questions-search-input"
                accessibilityLabel="Search questions"
                style={[styles.searchInput, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]}
                placeholder="Search questions, city or category..."
                placeholderTextColor={colors.mutedForeground}
                value={searchQuery}
                onChangeText={setSearchQuery}
                maxLength={120}
              />
              {searchQuery.length > 0 ? (
                <TouchableOpacity testID="questions-clear-search" accessibilityRole="button" accessibilityLabel="Clear questions search" style={styles.searchClearButton} activeOpacity={0.7} onPress={() => setSearchQuery("")}>
                  <X size={17} color={colors.mutedForeground} />
                </TouchableOpacity>
              ) : null}
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroller} contentContainerStyle={styles.filterRow}>
              {categoryFilters.map((category) => {
                const selected = selectedCategory === category;
                return (
                  <TouchableOpacity
                    key={category}
                    testID={`questions-category-${normalizeTestIdValue(category)}`}
                    accessibilityRole="radio"
                    accessibilityLabel={`Filter questions by ${category}`}
                    accessibilityState={{ checked: selected }}
                    aria-checked={selected}
                    style={[styles.filterChip, { backgroundColor: selected ? colors.primary : colors.secondary }]}
                    activeOpacity={0.75}
                    onPress={() => setSelectedCategory(category)}
                  >
                    <Text style={[styles.filterText, { color: selected ? colors.primaryButtonText : colors.primary }]}>{category}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{selectedCategory === "All" ? "Latest questions" : `${selectedCategory} questions`}</Text>
              <Text style={[styles.sectionCount, { color: colors.primary }]}>{filteredQuestions.length}</Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <HelpCircle size={32} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{emptyQuestionsTitle}</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>{emptyQuestionsText}</Text>
          </View>
        }
        ListFooterComponent={usingLiveQuestions && filteredQuestions.length > 0 ? (
          <View style={styles.listFooter}>
            <Text style={[styles.listFooterText, { color: colors.mutedForeground }]}>
              {isLoadingMoreQuestions ? "Loading more questions..." : hasMoreLiveQuestions ? "Scroll for more questions" : "All matching questions loaded"}
            </Text>
          </View>
        ) : null}
      />
      <AppBottomNav active="feed" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth, gap: 12 },
  headerCopy: { flex: 1, minWidth: 0, alignItems: "center" },
  headerTitle: { fontSize: 17, fontWeight: "900" as const },
  headerSubtitle: { fontSize: 11, fontWeight: "700" as const, marginTop: 1 },
  headerButton: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  listContent: { paddingBottom: 112 },
  heroCard: { marginHorizontal: 16, marginTop: 12, marginBottom: 4, flexDirection: "row", alignItems: "center", gap: 10 },
  heroIcon: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  heroCopy: { flex: 1 },
  heroTitle: { fontSize: 14, lineHeight: 20, fontWeight: "600" as const },
  cityPill: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 6 },
  cityText: { fontSize: 11, fontWeight: "900" as const },
  searchBar: { marginHorizontal: 16, marginBottom: 12, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 13, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 8 },
  searchInput: { flex: 1, minWidth: 0, fontSize: 16, minHeight: 48 },
  searchClearButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  filterScroller: { flexGrow: 0, flexShrink: 0, height: 60, maxHeight: 60 },
  filterRow: { paddingHorizontal: 16, gap: 8, paddingVertical: 8, alignItems: "center" },
  filterChip: { height: 44, borderRadius: 999, paddingHorizontal: 14, justifyContent: "center", alignItems: "center", flexShrink: 0 },
  filterText: { fontSize: 12, fontWeight: "900" as const },
  sectionHeader: { paddingHorizontal: 16, paddingBottom: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sectionTitle: { fontSize: 17, fontWeight: "900" as const },
  sectionCount: { fontSize: 12, fontWeight: "900" as const },
  questionCard: { marginHorizontal: 16, marginBottom: 12, borderRadius: 8, borderWidth: 1, padding: 14 },
  questionTopRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  questionIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  questionMeta: { flex: 1 },
  questionCategory: { fontSize: 12, fontWeight: "900" as const },
  questionLocation: { fontSize: 11, fontWeight: "700" as const, marginTop: 2 },
  questionTitle: { fontSize: 17, lineHeight: 22, fontWeight: "900" as const, marginTop: 12 },
  questionTitleButton: { minHeight: 48, justifyContent: "center" },
  questionBody: { fontSize: 13, lineHeight: 19, marginTop: 6 },
  questionFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 },
  footerMeta: { flexDirection: "row", alignItems: "center", gap: 5 },
  footerMetaText: { fontSize: 12, fontWeight: "900" as const },
  authorText: { fontSize: 11, fontWeight: "800" as const },
  emptyState: { margin: 16, borderRadius: 8, borderWidth: 1, padding: 24, alignItems: "center", gap: 8 },
  emptyTitle: { fontSize: 17, fontWeight: "900" as const },
  emptyText: { fontSize: 13, lineHeight: 18, textAlign: "center" as const },
  listFooter: { alignItems: "center", paddingHorizontal: 16, paddingTop: 8, paddingBottom: 18 },
  listFooterText: { fontSize: 12, fontWeight: "700" as const },
});

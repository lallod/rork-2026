import React, { useEffect, useMemo, useState } from "react";
import { FlatList, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { HelpCircle, MapPin, MessageCircle, Plus, Search, Sparkles, X } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import { fetchLiveQuestions, LiveQuestion } from "@/lib/api/questions";
import { queryKeys } from "@/lib/api/queryKeys";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { mockQuestions } from "@/mocks/questions";
import { fetchLocalQuestions } from "@/lib/questions/localQuestions";
import { fetchLocalQuestionAnswerCounts } from "@/lib/questions/localAnswers";

const BASE_CATEGORY_FILTERS = ["All", "Community", "Dating", "Culture", "Services", "Events", "Life"];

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

function QuestionCard({ item }: { item: LiveQuestion }) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      testID={`question-card-${item.id}`}
      style={[styles.questionCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
      activeOpacity={0.78}
      onPress={() => router.push({ pathname: "/question-detail", params: { questionId: item.id } })}
    >
      <View style={styles.questionTopRow}>
        <View style={[styles.questionIcon, { backgroundColor: colors.primary + "16" }]}>
          <HelpCircle size={17} color={colors.primary} />
        </View>
        <View style={styles.questionMeta}>
          <Text style={[styles.questionCategory, { color: colors.primary }]}>{item.category}</Text>
          <Text style={[styles.questionLocation, { color: colors.mutedForeground }]}>{item.city}, {item.country} / {formatQuestionTime(item.createdAt)}</Text>
        </View>
      </View>
      <Text style={[styles.questionTitle, { color: colors.foreground }]} numberOfLines={2}>{item.title}</Text>
      <Text style={[styles.questionBody, { color: colors.textSecondary }]} numberOfLines={3}>{item.body}</Text>
      <View style={styles.questionFooter}>
        <View style={styles.footerMeta}>
          <MessageCircle size={13} color={colors.accent} />
          <Text style={[styles.footerMetaText, { color: colors.accent }]}>{formatReplyCount(item.answersCount)}</Text>
        </View>
        <Text style={[styles.authorText, { color: colors.mutedForeground }]}>{item.isAnonymous ? "Anonymous" : item.author?.name ?? "Community member"}</Text>
      </View>
    </TouchableOpacity>
  );
}

export default function QuestionsScreen() {
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser } = useAppData();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const city = currentUser.location?.split(",")[0]?.trim();
  const usingLiveQuestions = dataSourceMode === "live";
  const localDraftQuestionsQuery = useQuery<LiveQuestion[]>({
    queryKey: queryKeys.questions.localDrafts,
    queryFn: fetchLocalQuestions,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const questionsQuery = useQuery({
    queryKey: queryKeys.questions.live,
    queryFn: () => fetchLiveQuestions(),
    enabled: usingLiveQuestions,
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

  const questions = useMemo(() => {
    if (usingLiveQuestions) {
      return questionsQuery.data ?? [];
    }

    const localAnswerCounts = localAnswerCountsQuery.data ?? {};
    return [...(localDraftQuestionsQuery.data ?? []), ...mockQuestions].map((question) => ({
      ...question,
      answersCount: question.answersCount + (localAnswerCounts[question.id] ?? 0),
    }));
  }, [localAnswerCountsQuery.data, localDraftQuestionsQuery.data, questionsQuery.data, usingLiveQuestions]);
  const categoryFilters = useMemo(() => {
    const questionCategories = questions
      .map((question) => question.category)
      .filter((category) => category.trim().length > 0);
    return Array.from(new Set([...BASE_CATEGORY_FILTERS, ...questionCategories]));
  }, [questions]);
  useEffect(() => {
    if (!categoryFilters.includes(selectedCategory)) {
      setSelectedCategory("All");
    }
  }, [categoryFilters, selectedCategory]);
  const filteredQuestions = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    return questions.filter((question) => {
      const matchesCategory = selectedCategory === "All" || question.category.toLowerCase() === selectedCategory.toLowerCase();
      const matchesQuery = !normalizedQuery
        || question.title.toLowerCase().includes(normalizedQuery)
        || question.body.toLowerCase().includes(normalizedQuery)
        || question.city.toLowerCase().includes(normalizedQuery)
        || question.category.toLowerCase().includes(normalizedQuery);
      return matchesCategory && matchesQuery;
    });
  }, [questions, searchQuery, selectedCategory]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <AppBrandBadge />
        <View style={styles.headerCopy}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Questions</Text>
          <Text style={[styles.headerSubtitle, { color: colors.mutedForeground }]}>Ask, answer and discover local advice</Text>
        </View>
        <TouchableOpacity testID="questions-create" style={[styles.headerButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => router.push("/create-question")}>
          <Plus size={18} color={colors.primaryButtonText} />
        </TouchableOpacity>
      </View>

      <FlatList
        data={filteredQuestions}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <QuestionCard item={item} />}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <View>
            <View style={[styles.heroCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <View style={[styles.heroIcon, { backgroundColor: colors.accent + "18" }]}>
                <Sparkles size={20} color={colors.accent} />
              </View>
              <View style={styles.heroCopy}>
                <Text style={[styles.heroTitle, { color: colors.foreground }]}>Community threads</Text>
                <Text style={[styles.heroBody, { color: colors.mutedForeground }]}>Find practical answers before dates, events, services or local plans.</Text>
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
                style={[styles.searchInput, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]}
                placeholder="Search questions, city or category..."
                placeholderTextColor={colors.mutedForeground}
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
              {searchQuery.length > 0 ? (
                <TouchableOpacity accessibilityLabel="Clear questions search" activeOpacity={0.7} onPress={() => setSearchQuery("")}>
                  <X size={17} color={colors.mutedForeground} />
                </TouchableOpacity>
              ) : null}
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
              {categoryFilters.map((category) => {
                const selected = selectedCategory === category;
                return (
                  <TouchableOpacity key={category} style={[styles.filterChip, { backgroundColor: selected ? colors.primary : colors.secondary }]} activeOpacity={0.75} onPress={() => setSelectedCategory(category)}>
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
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{usingLiveQuestions && questionsQuery.isLoading ? "Loading questions..." : usingLiveQuestions && questionsQuery.isError ? "Could not load questions" : "No questions found"}</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>{usingLiveQuestions && questionsQuery.isError ? "Check that the API is running, then try again." : "Try another filter or ask the first question."}</Text>
          </View>
        }
      />
      <AppBottomNav active="feed" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth, gap: 12 },
  headerCopy: { flex: 1, alignItems: "center" },
  headerTitle: { fontSize: 17, fontWeight: "900" as const },
  headerSubtitle: { fontSize: 11, fontWeight: "700" as const, marginTop: 1 },
  headerButton: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  listContent: { paddingBottom: 112 },
  heroCard: { margin: 16, borderRadius: 22, borderWidth: 1, padding: 15, flexDirection: "row", alignItems: "center", gap: 12 },
  heroIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  heroCopy: { flex: 1 },
  heroTitle: { fontSize: 17, fontWeight: "900" as const },
  heroBody: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  cityPill: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 6 },
  cityText: { fontSize: 11, fontWeight: "900" as const },
  searchBar: { marginHorizontal: 16, marginBottom: 12, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 13, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 8 },
  searchInput: { flex: 1, fontSize: 14 },
  filterRow: { paddingHorizontal: 16, gap: 8, paddingBottom: 14 },
  filterChip: { borderRadius: 999, paddingHorizontal: 13, paddingVertical: 8 },
  filterText: { fontSize: 12, fontWeight: "900" as const },
  sectionHeader: { paddingHorizontal: 16, paddingBottom: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sectionTitle: { fontSize: 17, fontWeight: "900" as const },
  sectionCount: { fontSize: 12, fontWeight: "900" as const },
  questionCard: { marginHorizontal: 16, marginBottom: 12, borderRadius: 20, borderWidth: 1, padding: 14 },
  questionTopRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  questionIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  questionMeta: { flex: 1 },
  questionCategory: { fontSize: 12, fontWeight: "900" as const },
  questionLocation: { fontSize: 11, fontWeight: "700" as const, marginTop: 2 },
  questionTitle: { fontSize: 17, lineHeight: 22, fontWeight: "900" as const, marginTop: 12 },
  questionBody: { fontSize: 13, lineHeight: 19, marginTop: 6 },
  questionFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 },
  footerMeta: { flexDirection: "row", alignItems: "center", gap: 5 },
  footerMetaText: { fontSize: 12, fontWeight: "900" as const },
  authorText: { fontSize: 11, fontWeight: "800" as const },
  emptyState: { margin: 16, borderRadius: 20, borderWidth: 1, padding: 24, alignItems: "center", gap: 8 },
  emptyTitle: { fontSize: 17, fontWeight: "900" as const },
  emptyText: { fontSize: 13, lineHeight: 18, textAlign: "center" as const },
});

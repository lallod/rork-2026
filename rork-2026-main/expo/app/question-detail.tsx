import React, { useEffect, useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Bookmark, CheckCircle2, Flag, HelpCircle, MapPin, MessageCircle, Send } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import { createLiveQuestionAnswer, fetchLiveQuestion, fetchLiveQuestionAnswers, LiveAnswer, type LiveQuestion } from "@/lib/api/questions";
import { queryKeys } from "@/lib/api/queryKeys";
import { firstParam } from "@/lib/routing/params";
import { toLiveUserId } from "@/lib/api/userIds";
import { fetchLiveSavedItems, toggleLiveSavedItem } from "@/lib/api/social";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { mockQuestionAnswers, mockQuestions } from "@/mocks/questions";
import { fetchLocalQuestions } from "@/lib/questions/localQuestions";
import { fetchLocalSavedItems, toggleLocalSavedItem } from "@/lib/social/localSaved";
import { fetchLocalQuestionAnswers, prependLocalQuestionAnswer } from "@/lib/questions/localAnswers";

function formatAnswerTime(createdAt?: string) {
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

function isNotFoundError(error: unknown) {
  return error instanceof Error && /not found|removed/i.test(error.message);
}

function AnswerCard({ answer, authorName }: { answer: LiveAnswer; authorName: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.answerCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
      <View style={styles.answerHeader}>
        <View style={[styles.answerIcon, { backgroundColor: colors.accent + "16" }]}>
          <MessageCircle size={15} color={colors.accent} />
        </View>
        <View style={styles.answerMeta}>
          <Text style={[styles.answerAuthor, { color: colors.foreground }]}>{authorName}</Text>
          <Text style={[styles.answerTime, { color: colors.mutedForeground }]}>{formatAnswerTime(answer.createdAt)}</Text>
        </View>
        {answer.isBestAnswer ? <CheckCircle2 size={17} color={colors.success} /> : null}
      </View>
      <Text style={[styles.answerBody, { color: colors.textSecondary }]}>{answer.body}</Text>
    </View>
  );
}

export default function QuestionDetailScreen() {
  const params = useLocalSearchParams<{ questionId?: string | string[] }>();
  const questionId = firstParam(params.questionId);
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, getUserById } = useAppData();
  const queryClient = useQueryClient();
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const [answerText, setAnswerText] = useState("");
  const [localAnswers, setLocalAnswers] = useState<LiveAnswer[]>([]);
  const [localSaved, setLocalSaved] = useState<boolean | null>(null);
  const [answerNotice, setAnswerNotice] = useState<string | null>(null);
  const usingLiveQuestion = dataSourceMode === "live";

  const questionQuery = useQuery({
    queryKey: queryKeys.questions.detail(questionId ?? "unknown"),
    queryFn: () => fetchLiveQuestion(questionId ?? ""),
    enabled: usingLiveQuestion && Boolean(questionId),
    staleTime: 30_000,
    retry: false,
  });
  const answersQuery = useQuery({
    queryKey: queryKeys.questions.answers(questionId ?? "unknown"),
    queryFn: () => fetchLiveQuestionAnswers(questionId ?? ""),
    enabled: usingLiveQuestion && Boolean(questionId),
    staleTime: 10_000,
    retry: 1,
  });
  const localDraftQuestionsQuery = useQuery<LiveQuestion[]>({
    queryKey: queryKeys.questions.localDrafts,
    queryFn: fetchLocalQuestions,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const localAnswersQuery = useQuery({
    queryKey: queryKeys.questions.localAnswers(questionId ?? "unknown"),
    queryFn: () => fetchLocalQuestionAnswers(questionId ?? ""),
    enabled: Boolean(questionId),
    refetchOnMount: "always",
  });
  const createAnswerMutation = useMutation({
    mutationFn: (body: string) => createLiveQuestionAnswer(questionId ?? "", body, liveCurrentUserId),
    onSuccess: (createdAnswer) => {
      if (!questionId) return;
      queryClient.setQueryData<LiveAnswer[]>(queryKeys.questions.answers(questionId), (previous = []) => (
        previous.some((answer) => answer.id === createdAnswer.id)
          ? previous
          : [createdAnswer, ...previous]
      ));
      void queryClient.invalidateQueries({ queryKey: queryKeys.questions.answers(questionId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.questions.detail(questionId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.questions.live });
    },
  });

  const mockQuestion = questionId
    ? (localDraftQuestionsQuery.data ?? []).find((item) => item.id === questionId)
      ?? mockQuestions.find((item) => item.id === questionId)
    : undefined;
  const liveQuestion = usingLiveQuestion ? questionQuery.data : undefined;
  const question = liveQuestion ?? (usingLiveQuestion && questionQuery.isLoading ? undefined : mockQuestion);
  const questionUsesLiveApi = Boolean(liveQuestion?.id === question?.id);
  const activeQuestionId = question?.id ?? questionId ?? "";
  useEffect(() => {
    setAnswerText("");
    setLocalAnswers([]);
    setLocalSaved(null);
    setAnswerNotice(null);
  }, [activeQuestionId]);
  const savedItemsQuery = useQuery({
    queryKey: questionUsesLiveApi ? queryKeys.saved.live(liveCurrentUserId) : queryKeys.saved.local(liveCurrentUserId),
    queryFn: () => questionUsesLiveApi ? fetchLiveSavedItems(liveCurrentUserId) : fetchLocalSavedItems(liveCurrentUserId),
    enabled: Boolean(question?.id),
    staleTime: 10_000,
    refetchOnMount: "always",
    retry: 1,
  });
  const authorName = question?.isAnonymous ? "Anonymous" : question?.author?.name ?? (question ? getUserById(question.authorId)?.name : undefined) ?? "Community member";
  const answers = useMemo(() => {
    const sourceAnswers = questionUsesLiveApi ? (answersQuery.data ?? []) : (questionId ? mockQuestionAnswers[questionId] ?? [] : []);
    return [...localAnswers, ...(questionUsesLiveApi ? [] : localAnswersQuery.data ?? []), ...sourceAnswers];
  }, [answersQuery.data, localAnswers, localAnswersQuery.data, questionId, questionUsesLiveApi]);
  const canSubmit = answerText.trim().length >= 4 && Boolean(questionId);
  const isSaved = localSaved ?? Boolean(question?.id && savedItemsQuery.data?.some((item) => item.entityType === "question" && item.entityId === question.id));
  const questionNotFound = isNotFoundError(questionQuery.error);

  const submitAnswer = async () => {
    if (!canSubmit) return;
    const body = answerText.trim();
    setAnswerNotice(null);
    const optimisticAnswer: LiveAnswer = {
      id: `local-answer-${Date.now()}`,
      questionId: questionId ?? "",
      authorId: liveCurrentUserId,
      body,
      likes: 0,
      createdAt: new Date().toISOString(),
      status: "published",
    };
    setLocalAnswers((items) => [optimisticAnswer, ...items]);
    setAnswerText("");
    if (!questionUsesLiveApi) {
      try {
        const nextAnswers = await prependLocalQuestionAnswer(optimisticAnswer);
        queryClient.setQueryData(queryKeys.questions.localAnswers(questionId ?? "unknown"), nextAnswers);
        queryClient.setQueryData<Record<string, number>>(queryKeys.questions.localAnswerCounts, (previous = {}) => ({
          ...previous,
          [optimisticAnswer.questionId]: nextAnswers.length,
        }));
        setLocalAnswers((items) => items.filter((item) => item.id !== optimisticAnswer.id));
      } catch {
        setLocalAnswers((items) => items.filter((item) => item.id !== optimisticAnswer.id));
        setAnswerText(body);
        setAnswerNotice("Could not save answer locally. Your draft is still here.");
      }
      return;
    }
    try {
      await createAnswerMutation.mutateAsync(body);
      setLocalAnswers((items) => items.filter((item) => item.id !== optimisticAnswer.id));
    } catch {
      setLocalAnswers((items) => items.filter((item) => item.id !== optimisticAnswer.id));
      setAnswerText(body);
      setAnswerNotice("Could not post answer to live backend. Your draft is still here.");
    }
  };

  const toggleSaved = async () => {
    if (!question) return;
    const previousSaved = isSaved;
    setLocalSaved(!previousSaved);
    if (!questionUsesLiveApi) {
      try {
        const result = await toggleLocalSavedItem({
          entityType: "question",
          entityId: question.id,
          userId: liveCurrentUserId,
          entityTitle: question.title,
          entityMeta: `${question.category} - ${question.city}`,
          route: "/question-detail",
        });
        setLocalSaved(result.saved);
        queryClient.setQueryData(queryKeys.saved.local(liveCurrentUserId), result.items);
      } catch {
        setLocalSaved(previousSaved);
      }
      return;
    }
    try {
      const syncedSaved = await toggleLiveSavedItem("question", question.id, liveCurrentUserId);
      setLocalSaved(syncedSaved);
      void queryClient.invalidateQueries({ queryKey: queryKeys.saved.live(liveCurrentUserId) });
    } catch {
      setLocalSaved(previousSaved);
    }
  };

  if (!question) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.missingState}>
          <AppBrandBadge />
          <HelpCircle size={38} color={colors.mutedForeground} />
          <Text style={[styles.missingTitle, { color: colors.foreground }]}>{usingLiveQuestion && questionQuery.isLoading ? "Loading question..." : questionNotFound ? "Question not found" : "Could not load question"}</Text>
          <Text style={[styles.missingText, { color: colors.mutedForeground }]}>{questionNotFound ? "This question may have been removed." : usingLiveQuestion && questionQuery.isError ? "Check that the API is running, then go back and try again." : "This question may have been removed."}</Text>
          <TouchableOpacity accessibilityLabel="Back to questions" style={[styles.missingButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/questions")}>
            <Text style={[styles.missingButtonText, { color: colors.primaryButtonText }]}>Go Back</Text>
          </TouchableOpacity>
        </View>
        <AppBottomNav active="feed" />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.headerRow}>
            <TouchableOpacity accessibilityLabel="Back to questions" style={[styles.backButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/questions")}>
              <ArrowLeft size={20} color={colors.foreground} />
            </TouchableOpacity>
            <AppBrandBadge />
            <View style={styles.backButtonPlaceholder} />
          </View>

          <View style={[styles.questionCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.questionMetaRow}>
              <View style={[styles.questionIcon, { backgroundColor: colors.primary + "16" }]}>
                <HelpCircle size={20} color={colors.primary} />
              </View>
              <View style={styles.questionMeta}>
                <Text style={[styles.questionCategory, { color: colors.primary }]}>{question.category}</Text>
                <View style={styles.locationRow}>
                  <MapPin size={12} color={colors.mutedForeground} />
                  <Text style={[styles.locationText, { color: colors.mutedForeground }]}>{question.city}, {question.country}</Text>
                </View>
              </View>
            </View>
            <Text style={[styles.questionTitle, { color: colors.foreground }]}>{question.title}</Text>
            <Text style={[styles.questionBody, { color: colors.textSecondary }]}>{question.body}</Text>
            <View style={styles.questionFooter}>
              <Text style={[styles.authorText, { color: colors.mutedForeground }]}>Asked by {authorName}</Text>
              <View style={styles.questionFooterActions}>
                <Text style={[styles.replyCount, { color: colors.accent }]}>{formatReplyCount(Math.max(question.answersCount, answers.length))}</Text>
                <TouchableOpacity testID="question-save" accessibilityLabel={isSaved ? "Remove saved question" : "Save question"} style={[styles.saveButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={toggleSaved}>
                  <Bookmark size={16} color={isSaved ? colors.gold : colors.primary} fill={isSaved ? colors.gold : "transparent"} />
                </TouchableOpacity>
                <TouchableOpacity testID="question-report" accessibilityLabel="Report question" style={[styles.saveButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => router.push({ pathname: "/report", params: { targetType: "question", targetId: question.id } })}>
                  <Flag size={16} color={colors.destructive} />
                </TouchableOpacity>
              </View>
            </View>
          </View>

          <View style={[styles.composerCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.composerTitle, { color: colors.foreground }]}>Add an answer</Text>
            <TextInput
              testID="question-answer-input"
              style={[styles.answerInput, { backgroundColor: colors.secondary, color: colors.foreground }, WEB_TEXT_INPUT_RESET]}
              placeholder="Share practical advice, a recommendation or your take..."
              placeholderTextColor={colors.mutedForeground}
              value={answerText}
              onChangeText={setAnswerText}
              multiline
              maxLength={800}
            />
            <TouchableOpacity testID="question-answer-submit" style={[styles.submitButton, { backgroundColor: canSubmit ? colors.primary : colors.border }]} activeOpacity={0.75} disabled={!canSubmit || createAnswerMutation.isPending} onPress={submitAnswer}>
              <Send size={15} color={colors.primaryButtonText} />
              <Text style={[styles.submitText, { color: colors.primaryButtonText }]}>{createAnswerMutation.isPending ? "Posting..." : "Post answer"}</Text>
            </TouchableOpacity>
            {answerNotice ? <Text style={[styles.answerNotice, { color: colors.mutedForeground }]}>{answerNotice}</Text> : null}
          </View>

          <View style={styles.answersHeader}>
            <Text style={[styles.answersTitle, { color: colors.foreground }]}>Answers</Text>
            <Text style={[styles.answersCount, { color: colors.primary }]}>{answers.length}</Text>
          </View>
          {answers.map((answer) => (
            <AnswerCard key={answer.id} answer={answer} authorName={answer.authorId === liveCurrentUserId ? "You" : getUserById(answer.authorId)?.name ?? "Community member"} />
          ))}
          {answers.length === 0 ? (
            <View style={[styles.emptyAnswers, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <MessageCircle size={26} color={colors.mutedForeground} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{questionUsesLiveApi && answersQuery.isLoading ? "Loading answers..." : "No answers yet"}</Text>
              <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>Be the first to help this thread.</Text>
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
      <AppBottomNav active="feed" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  content: { padding: 16, paddingBottom: 112 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 },
  backButton: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  backButtonPlaceholder: { width: 38 },
  questionCard: { borderRadius: 22, borderWidth: 1, padding: 16, marginBottom: 14 },
  questionMetaRow: { flexDirection: "row", gap: 11, alignItems: "center" },
  questionIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  questionMeta: { flex: 1 },
  questionCategory: { fontSize: 12, fontWeight: "900" as const },
  locationRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 3 },
  locationText: { fontSize: 12, fontWeight: "700" as const },
  questionTitle: { fontSize: 22, lineHeight: 28, fontWeight: "900" as const, marginTop: 16 },
  questionBody: { fontSize: 14, lineHeight: 22, marginTop: 9 },
  questionFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 14 },
  authorText: { fontSize: 12, fontWeight: "800" as const },
  questionFooterActions: { flexDirection: "row", alignItems: "center", gap: 9 },
  replyCount: { fontSize: 12, fontWeight: "900" as const },
  saveButton: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  composerCard: { borderRadius: 20, borderWidth: 1, padding: 14, marginBottom: 16, gap: 10 },
  composerTitle: { fontSize: 15, fontWeight: "900" as const },
  answerInput: { minHeight: 88, borderRadius: 16, paddingHorizontal: 13, paddingVertical: 11, fontSize: 14, lineHeight: 20, textAlignVertical: "top" as const },
  submitButton: { minHeight: 42, borderRadius: 21, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  submitText: { fontSize: 13, fontWeight: "900" as const },
  answerNotice: { fontSize: 12, fontWeight: "800" as const, lineHeight: 17 },
  answersHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  answersTitle: { fontSize: 17, fontWeight: "900" as const },
  answersCount: { fontSize: 12, fontWeight: "900" as const },
  answerCard: { borderRadius: 18, borderWidth: 1, padding: 14, marginBottom: 10 },
  answerHeader: { flexDirection: "row", alignItems: "center", gap: 9 },
  answerIcon: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  answerMeta: { flex: 1 },
  answerAuthor: { fontSize: 13, fontWeight: "900" as const },
  answerTime: { fontSize: 11, fontWeight: "700" as const, marginTop: 2 },
  answerBody: { fontSize: 13, lineHeight: 20, marginTop: 10 },
  emptyAnswers: { borderRadius: 20, borderWidth: 1, padding: 24, alignItems: "center", gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: "900" as const },
  emptyText: { fontSize: 13, lineHeight: 18, textAlign: "center" as const },
  missingState: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 12 },
  missingTitle: { fontSize: 20, fontWeight: "900" as const, textAlign: "center" as const },
  missingText: { fontSize: 14, lineHeight: 20, textAlign: "center" as const },
  missingButton: { borderRadius: 22, paddingHorizontal: 22, paddingVertical: 12, marginTop: 4 },
  missingButtonText: { fontSize: 14, fontWeight: "900" as const },
});

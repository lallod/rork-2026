import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Bookmark, CheckCircle2, Flag, HelpCircle, MapPin, MessageCircle, Send } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { createLiveQuestionAnswer, fetchLiveQuestion, fetchLiveQuestionAnswers, LiveAnswer, type LiveQuestion } from "@/lib/api/questions";
import { getApiBaseUrl } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { firstParam } from "@/lib/routing/params";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLiveSavedItems, toggleLiveSavedItem } from "@/lib/api/social";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { mockQuestionAnswers, mockQuestions } from "@/mocks/questions";
import { fetchLocalQuestion, fetchLocalQuestions } from "@/lib/questions/localQuestions";
import { fetchLocalSavedItems, toggleLocalSavedItem } from "@/lib/social/localSaved";
import { fetchLocalQuestionAnswers, prependLocalQuestionAnswer } from "@/lib/questions/localAnswers";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";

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

function isLocalQuestionId(value?: string) {
  return Boolean(value?.startsWith("local-question-"));
}

function getQuestionLookupIds(questionId?: string) {
  if (!questionId) return [];
  const prefixedId = questionId.match(/^\d+$/) ? `q${questionId}` : null;
  return Array.from(new Set([questionId, prefixedId].filter(Boolean))) as string[];
}

function uniqueAnswers(answers: LiveAnswer[]) {
  const seen = new Set<string>();
  return answers.filter((answer) => {
    if (!answer.id) return true;
    if (seen.has(answer.id)) return false;
    seen.add(answer.id);
    return true;
  });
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
  const params = useLocalSearchParams<{ questionId?: string | string[]; id?: string | string[] }>();
  const questionId = firstParam(params.questionId) ?? firstParam(params.id);
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, getUserById, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const liveCurrentUserId = dataSourceMode === "live" && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const [answerText, setAnswerText] = useState("");
  const [localAnswers, setLocalAnswers] = useState<LiveAnswer[]>([]);
  const [localSaved, setLocalSaved] = useState<boolean | null>(null);
  const [answerNotice, setAnswerNotice] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [isSavedSaving, setIsSavedSaving] = useState(false);
  const savePressGuardRef = useRef(0);
  const questionRef = useRef<LiveQuestion | undefined>(undefined);
  const isSavedRef = useRef(false);
  const usingLiveQuestion = dataSourceMode === "live";
  const hasApiBaseUrl = Boolean(getApiBaseUrl());
  const questionLookupIds = useMemo(() => getQuestionLookupIds(questionId), [questionId]);
  const canShowProfileId = useCallback((userId?: string) => {
    if (!userId || isSameLiveUserId(userId, currentUser.id) || isSameLiveUserId(userId, liveCurrentUserId)) {
      return true;
    }

    const profile = profiles.find((item) => isSameLiveUserId(item.id, userId));
    return !profile || isPublicProfile(profile);
  }, [currentUser.id, liveCurrentUserId, profiles]);
  const canShowQuestion = useCallback((candidate: LiveQuestion) => {
    const isOwnCandidate = isSameLiveUserId(candidate.authorId, currentUser.id) || isSameLiveUserId(candidate.authorId, liveCurrentUserId);
    if (candidate.status !== "published" && !isOwnCandidate) {
      return false;
    }

    if (!isOwnCandidate && candidate.author && !isPublicProfile(candidate.author)) {
      return false;
    }

    return isOwnCandidate || canShowProfileId(candidate.authorId);
  }, [canShowProfileId, currentUser.id, liveCurrentUserId]);
  const canShowAnswer = useCallback((answer: LiveAnswer) => {
    const isOwnAnswer = isSameLiveUserId(answer.authorId, currentUser.id) || isSameLiveUserId(answer.authorId, liveCurrentUserId);
    if (answer.status !== "published" && !isOwnAnswer) {
      return false;
    }

    return isOwnAnswer || canShowProfileId(answer.authorId);
  }, [canShowProfileId, currentUser.id, liveCurrentUserId]);
  const localDraftQuestionsQuery = useQuery<LiveQuestion[]>({
    queryKey: queryKeys.questions.localDrafts,
    queryFn: fetchLocalQuestions,
    enabled: !usingLiveQuestion,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const localQuestionDetailQuery = useQuery<LiveQuestion | null>({
    queryKey: queryKeys.questions.localDetail(questionId ?? "unknown"),
    queryFn: () => fetchLocalQuestion(questionId ?? ""),
    enabled: !usingLiveQuestion && Boolean(questionId),
    initialData: () => {
      if (usingLiveQuestion || !questionId) return null;
      return queryClient.getQueryData<LiveQuestion>(queryKeys.questions.localDetail(questionId))
        ?? queryClient.getQueryData<LiveQuestion>(queryKeys.questions.detail(questionId))
        ?? null;
    },
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const localAnswersQuery = useQuery({
    queryKey: queryKeys.questions.localAnswers(questionId ?? "unknown"),
    queryFn: () => fetchLocalQuestionAnswers(questionId ?? ""),
    enabled: !usingLiveQuestion && Boolean(questionId),
    refetchOnMount: "always",
  });

  const mockQuestion = questionId
    ? usingLiveQuestion
      ? undefined
      : localQuestionDetailQuery.data
      ?? (localDraftQuestionsQuery.data ?? []).find((item) => questionLookupIds.includes(item.id))
      ?? mockQuestions.find((item) => questionLookupIds.includes(item.id))
    : undefined;
  const shouldFetchLiveQuestionDetail = Boolean(questionId && hasApiBaseUrl && !isLocalQuestionId(questionId) && (usingLiveQuestion || !mockQuestion));
  const questionQuery = useQuery({
    queryKey: queryKeys.questions.detail(questionId ?? "unknown"),
    queryFn: () => fetchLiveQuestion(questionId ?? ""),
    enabled: (usingLiveQuestion || shouldFetchLiveQuestionDetail) && (!usingLiveQuestion || (!isCurrentUserLoading && Boolean(liveCurrentUserId))) && Boolean(questionId),
    staleTime: 30_000,
    retry: false,
  });
  const liveQuestion = questionQuery.data;
  const rawQuestion = usingLiveQuestion ? liveQuestion : liveQuestion ?? mockQuestion;
  const question = rawQuestion && canShowQuestion(rawQuestion) ? rawQuestion : undefined;
  const questionUsesLiveApi = Boolean(liveQuestion?.id === question?.id);
  const isOwnQuestion = Boolean(question?.authorId && isSameLiveUserId(question.authorId, liveCurrentUserId));
  const shouldUseLiveSavedItems = usingLiveQuestion && questionUsesLiveApi;
  const answersQuery = useQuery({
    queryKey: queryKeys.questions.answers(questionId ?? "unknown"),
    queryFn: () => fetchLiveQuestionAnswers(questionId ?? ""),
    enabled: questionUsesLiveApi && !isCurrentUserLoading && Boolean(liveCurrentUserId) && Boolean(questionId),
    staleTime: 10_000,
    retry: 1,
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
  const activeQuestionId = question?.id ?? questionId ?? "";
  useEffect(() => {
    setAnswerText("");
    setLocalAnswers([]);
    setLocalSaved(null);
    setAnswerNotice(null);
    setSavedNotice(null);
  }, [activeQuestionId]);
  const savedItemsQuery = useQuery({
    queryKey: shouldUseLiveSavedItems ? queryKeys.saved.live(liveCurrentUserId) : queryKeys.saved.local(liveCurrentUserId),
    queryFn: () => shouldUseLiveSavedItems ? fetchLiveSavedItems(liveCurrentUserId) : fetchLocalSavedItems(liveCurrentUserId),
    enabled: Boolean(question?.id) && (!shouldUseLiveSavedItems || (!isCurrentUserLoading && Boolean(liveCurrentUserId))),
    staleTime: 10_000,
    refetchOnMount: "always",
    retry: 1,
  });
  const authorName = question?.isAnonymous ? "Anonymous" : question?.author?.name ?? (question ? getUserById(question.authorId)?.name : undefined) ?? "Community member";
  const liveAnswers = useMemo(() => answersQuery.data ?? [], [answersQuery.data]);
  const liveAnswerIds = useMemo(() => new Set(liveAnswers.map((answer) => answer.id)), [liveAnswers]);
  useEffect(() => {
    if (!questionUsesLiveApi || localAnswers.length === 0 || liveAnswerIds.size === 0) return;
    setLocalAnswers((items) => items.filter((item) => !liveAnswerIds.has(item.id)));
  }, [questionUsesLiveApi, localAnswers.length, liveAnswerIds]);
  const answers = useMemo(() => {
    const canonicalQuestionId = question?.id ?? questionId ?? "";
    const sourceAnswers = questionUsesLiveApi ? liveAnswers : (canonicalQuestionId ? mockQuestionAnswers[canonicalQuestionId] ?? [] : []);
    return uniqueAnswers([...localAnswers, ...(questionUsesLiveApi ? [] : localAnswersQuery.data ?? []), ...sourceAnswers]).filter(canShowAnswer);
  }, [canShowAnswer, liveAnswers, localAnswers, localAnswersQuery.data, question?.id, questionId, questionUsesLiveApi]);
  const canSubmit = answerText.trim().length > 8 && Boolean(questionId);
  const isPostingAnswer = createAnswerMutation.isPending;
  const isSaved = localSaved ?? Boolean(question?.id && savedItemsQuery.data?.some((item) => item.entityType === "question" && item.entityId === question.id));
  const questionNotFound = isNotFoundError(questionQuery.error);
  const questionNotVisible = Boolean(rawQuestion && !question);
  const questionSaveLabel = isSaved ? "Remove saved question" : "Save question";
  useEffect(() => {
    questionRef.current = question;
    isSavedRef.current = isSaved;
  }, [isSaved, question]);

  const submitAnswer = async () => {
    if (isPostingAnswer) return;
    if (!canSubmit) return;
    if (questionUsesLiveApi && (!liveCurrentUserId || isCurrentUserLoading || isCurrentUserError)) {
      setAnswerNotice("Wait for your profile to finish loading before answering.");
      return;
    }
    const body = answerText.trim();
    setAnswerNotice(null);
    setSavedNotice(null);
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
    if (!shouldUseLiveSavedItems) {
      try {
        const nextAnswers = await prependLocalQuestionAnswer(optimisticAnswer);
        const answerCount = nextAnswers.filter((answer) => answer.status !== "hidden").length;
        queryClient.setQueryData(queryKeys.questions.localAnswers(questionId ?? "unknown"), nextAnswers);
        queryClient.setQueryData<Record<string, number>>(queryKeys.questions.localAnswerCounts, (previous = {}) => ({
          ...previous,
          [optimisticAnswer.questionId]: answerCount,
        }));
        queryClient.setQueryData<LiveQuestion | null>(queryKeys.questions.localDetail(optimisticAnswer.questionId), (previous) => previous ? {
          ...previous,
          answersCount: Math.max(previous.answersCount, answerCount),
        } : previous);
        queryClient.setQueryData<LiveQuestion[]>(queryKeys.questions.localDrafts, (previous = []) => previous.map((item) => (
          item.id === optimisticAnswer.questionId
            ? { ...item, answersCount: Math.max(item.answersCount, answerCount) }
            : item
        )));
        setAnswerNotice("Answer posted");
      } catch {
        setLocalAnswers((items) => items.filter((item) => item.id !== optimisticAnswer.id));
        setAnswerText(body);
        setAnswerNotice("Could not save answer. Your draft is still here.");
      }
      return;
    }
    try {
      const savedAnswer = await createAnswerMutation.mutateAsync(body);
      setLocalAnswers((items) => [
        savedAnswer,
        ...items.filter((item) => item.id !== optimisticAnswer.id && item.id !== savedAnswer.id),
      ]);
      setAnswerNotice("Answer posted");
    } catch {
      setLocalAnswers((items) => items.filter((item) => item.id !== optimisticAnswer.id));
      setAnswerText(body);
      setAnswerNotice("Could not post answer. Your draft is still here.");
    }
  };

  const toggleSaved = async () => {
    if (isSavedSaving) return;
    const targetQuestion = questionRef.current ?? question;
    if (!targetQuestion) return;
    setIsSavedSaving(true);
    const targetUsesLiveSavedItems = dataSourceMode === "live" && !isLocalQuestionId(targetQuestion.id) && questionUsesLiveApi;
    if (targetUsesLiveSavedItems && (!liveCurrentUserId || isCurrentUserLoading || isCurrentUserError)) {
      setSavedNotice("Wait for your profile to finish loading before saving.");
      setIsSavedSaving(false);
      return;
    }
    const previousSaved = isSavedRef.current;
    const nextSaved = !previousSaved;
    setLocalSaved(nextSaved);
    isSavedRef.current = nextSaved;
    setSavedNotice(nextSaved ? "Question saved" : "Question removed from saved");
    setAnswerNotice(null);
    if (!targetUsesLiveSavedItems) {
      try {
        const result = await toggleLocalSavedItem({
          entityType: "question",
          entityId: targetQuestion.id,
          userId: liveCurrentUserId,
          entityTitle: targetQuestion.title,
          entityMeta: `${targetQuestion.category} - ${targetQuestion.city}`,
          route: "/question-detail",
        });
        setLocalSaved(result.saved);
        isSavedRef.current = result.saved;
        setSavedNotice(result.saved ? "Question saved" : "Question removed from saved");
        queryClient.setQueryData(queryKeys.saved.local(liveCurrentUserId), result.items);
      } catch {
        setLocalSaved(previousSaved);
        isSavedRef.current = previousSaved;
        setSavedNotice("Could not update saved question");
      } finally {
        setIsSavedSaving(false);
      }
      return;
    }
    try {
      const syncedSaved = await toggleLiveSavedItem("question", targetQuestion.id, liveCurrentUserId);
      setLocalSaved(syncedSaved);
      isSavedRef.current = syncedSaved;
      setSavedNotice(syncedSaved ? "Question saved" : "Question removed from saved");
      void queryClient.invalidateQueries({ queryKey: queryKeys.saved.live(liveCurrentUserId) });
    } catch {
      setLocalSaved(previousSaved);
      isSavedRef.current = previousSaved;
      setSavedNotice("Could not update saved question");
    } finally {
      setIsSavedSaving(false);
    }
  };

  const handleSaveButtonPress = () => {
    const now = Date.now();
    if (Platform.OS === "web" && now - savePressGuardRef.current < 250) {
      return;
    }

    savePressGuardRef.current = now;
    void toggleSaved();
  };

  if (usingLiveQuestion && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  if (!question) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.missingState}>
          <AppBrandBadge />
          <HelpCircle size={38} color={colors.mutedForeground} />
          <Text style={[styles.missingTitle, { color: colors.foreground }]}>{usingLiveQuestion && questionQuery.isLoading ? "Loading question..." : questionNotFound || questionNotVisible ? "Question not found" : "Could not load question"}</Text>
          <Text style={[styles.missingText, { color: colors.mutedForeground }]}>{usingLiveQuestion && questionQuery.isLoading ? "Checking the latest question details." : questionNotFound || questionNotVisible ? "This question may have been removed." : usingLiveQuestion && questionQuery.isError ? "Connection unavailable. Go back and try again." : "This question may have been removed."}</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to questions" style={[styles.missingButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/questions")}>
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
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to questions" style={[styles.backButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/questions")}>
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
                <Text style={[styles.replyCount, { color: colors.accent }]}>{formatReplyCount(answers.length)}</Text>
                <TouchableOpacity testID="question-save" accessibilityRole="button" accessibilityLabel={questionSaveLabel} accessibilityState={{ disabled: isSavedSaving, busy: isSavedSaving }} aria-disabled={isSavedSaving} style={[styles.saveButton, { backgroundColor: colors.secondary }, isSavedSaving && styles.disabledAction]} activeOpacity={0.75} onPress={handleSaveButtonPress} disabled={isSavedSaving}>
                  <Bookmark size={16} color={isSaved ? colors.gold : colors.primary} fill={isSaved ? colors.gold : "transparent"} />
                </TouchableOpacity>
                {!isOwnQuestion ? (
                  <TouchableOpacity
                    testID="question-report"
                    accessibilityRole="button"
                    accessibilityLabel="Report question"
                    accessibilityState={{ disabled: isSavedSaving || isPostingAnswer, busy: isSavedSaving || isPostingAnswer }}
                    aria-disabled={isSavedSaving || isPostingAnswer}
                    disabled={isSavedSaving || isPostingAnswer}
                    style={[styles.saveButton, { backgroundColor: colors.secondary }, (isSavedSaving || isPostingAnswer) && styles.disabledAction]}
                    activeOpacity={isSavedSaving || isPostingAnswer ? 1 : 0.75}
                    onPress={() => router.push({ pathname: "/report", params: { targetType: "question", targetId: question.id } })}
                  >
                    <Flag size={16} color={colors.destructive} />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
            {savedNotice ? <Text style={[styles.questionNotice, { color: colors.mutedForeground }]}>{savedNotice}</Text> : null}
          </View>

          <View style={[styles.composerCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.composerTitle, { color: colors.foreground }]}>Add an answer</Text>
            <TextInput
              testID="question-answer-input"
              accessibilityLabel="Question answer"
              accessibilityState={{ disabled: isPostingAnswer, busy: isPostingAnswer }}
              aria-disabled={isPostingAnswer}
              editable={!isPostingAnswer}
              style={[styles.answerInput, { backgroundColor: colors.secondary, color: colors.foreground }, isPostingAnswer && styles.disabledAction, WEB_TEXT_INPUT_RESET]}
              placeholder="Share practical advice, a recommendation or your take..."
              placeholderTextColor={colors.mutedForeground}
              value={answerText}
              onChangeText={isPostingAnswer ? () => {} : setAnswerText}
              multiline
              maxLength={4000}
            />
            <TouchableOpacity
              testID="question-answer-submit"
              accessibilityRole="button"
              accessibilityLabel="Post answer"
              accessibilityState={{ disabled: !canSubmit || isPostingAnswer, busy: isPostingAnswer }}
              aria-disabled={!canSubmit || isPostingAnswer}
              style={[styles.submitButton, { backgroundColor: canSubmit && !isPostingAnswer ? colors.primary : colors.border }]}
              activeOpacity={0.75}
              disabled={!canSubmit || isPostingAnswer}
              onPress={submitAnswer}
            >
              <Send size={15} color={canSubmit && !isPostingAnswer ? colors.primaryButtonText : colors.mutedForeground} />
              <Text style={[styles.submitText, { color: canSubmit && !isPostingAnswer ? colors.primaryButtonText : colors.mutedForeground }]}>{isPostingAnswer ? "Posting..." : "Post answer"}</Text>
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
              <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>{questionUsesLiveApi && answersQuery.isLoading ? "Checking the latest answers." : "Be the first to help this thread."}</Text>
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
  backButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  backButtonPlaceholder: { width: 44 },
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
  saveButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  disabledAction: { opacity: 0.5 },
  questionNotice: { fontSize: 12, fontWeight: "800" as const, lineHeight: 17, marginTop: 11 },
  composerCard: { borderRadius: 20, borderWidth: 1, padding: 14, marginBottom: 16, gap: 10 },
  composerTitle: { fontSize: 15, fontWeight: "900" as const },
  answerInput: { minHeight: 88, borderRadius: 16, paddingHorizontal: 13, paddingVertical: 11, fontSize: 14, lineHeight: 20, textAlignVertical: "top" as const },
  submitButton: { minHeight: 44, borderRadius: 22, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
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
  missingButton: { minHeight: 44, borderRadius: 22, paddingHorizontal: 22, paddingVertical: 12, marginTop: 4, justifyContent: "center" },
  missingButtonText: { fontSize: 14, fontWeight: "900" as const },
});

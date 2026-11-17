import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, ScrollView, StyleSheet, View } from "react-native";
import KeyboardAvoidingFrame from "@/components/KeyboardAvoidingFrame";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedTextInput as TextInput } from "@/components/LocalizedText";

import { Stack, router, useLocalSearchParams } from "expo-router";
import * as Crypto from "expo-crypto";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, CheckCircle2, Flag, HelpCircle, MapPin, MessageCircle, RefreshCw, Send, Trash2 } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { createLiveQuestionAnswer, deleteLiveQuestion, deleteLiveQuestionAnswer, fetchLiveQuestion, fetchLiveQuestionAnswers, LiveAnswer, type LiveQuestion } from "@/lib/api/questions";
import { getApiBaseUrl } from "@/lib/api/client";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { firstParam } from "@/lib/routing/params";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLiveSavedItems, toggleLiveSavedItem } from "@/lib/api/social";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalQuestion, fetchLocalQuestions, removeLocalQuestion } from "@/lib/questions/localQuestions";
import { useLocalSavedItem } from "@/lib/social/useLocalSavedItem";
import LocalSavedFeedback from "@/components/LocalSavedFeedback";
import { fetchLocalQuestionAnswers, prependLocalQuestionAnswer, removeLocalQuestionAnswer } from "@/lib/questions/localAnswers";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { confirmAppAction, showAppAlert } from "@/lib/ui/alerts";
import { isSyntheticActivityId } from "@/lib/api/syntheticActivity";
import { AnswerContentTranslation, QuestionContentTranslation, type QuestionTranslationAccess } from "@/components/translation/QuestionTextTranslation";
import { useQuestionTranslationAccess } from "@/lib/translation/useQuestionTranslationAccess";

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

function AnswerCard({ answer, question, translation, authorName, translateAuthor, canDelete, canReport, onDelete, onReport }: { answer: LiveAnswer; question: LiveQuestion; translation: QuestionTranslationAccess; authorName: string; translateAuthor: boolean; canDelete?: boolean; canReport?: boolean; onDelete?: () => void; onReport?: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.answerCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
      <View style={styles.answerHeader}>
        <View style={[styles.answerIcon, { backgroundColor: colors.accent + "16" }]}>
          <MessageCircle size={15} color={colors.accent} />
        </View>
        <View style={styles.answerMeta}>
          <Text translate={translateAuthor} style={[styles.answerAuthor, { color: colors.foreground }]}>{authorName}</Text>
          <Text style={[styles.answerTime, { color: colors.mutedForeground }]}>{formatAnswerTime(answer.createdAt)}</Text>
        </View>
        {answer.status === "pending" ? (
          <View style={[styles.answerStatusPill, { backgroundColor: colors.warning + "14" }]}>
            <Text style={[styles.answerStatusText, { color: colors.warning }]}>Review</Text>
          </View>
        ) : null}
        {answer.isBestAnswer ? <CheckCircle2 size={17} color={colors.success} /> : null}
        {canDelete ? (
          <TouchableOpacity
            testID={`question-answer-delete-${answer.id}`}
            accessibilityRole="button"
            accessibilityLabel="Delete answer"
            style={[styles.smallIconButton, { backgroundColor: colors.secondary }]}
            activeOpacity={0.75}
            onPress={onDelete}
          >
            <Trash2 size={15} color={colors.destructive} />
          </TouchableOpacity>
        ) : canReport ? (
          <TouchableOpacity
            testID={`question-answer-report-${answer.id}`}
            accessibilityRole="button"
            accessibilityLabel="Report answer"
            style={[styles.smallIconButton, { backgroundColor: colors.secondary }]}
            activeOpacity={0.75}
            onPress={onReport}
          >
            <Flag size={15} color={colors.destructive} />
          </TouchableOpacity>
        ) : null}
      </View>
      <AnswerContentTranslation answer={answer} question={question} translation={translation}>
        {text => <Text translate={false} style={[styles.answerBody, { color: colors.textSecondary }]}>{text}</Text>}
      </AnswerContentTranslation>
    </View>
  );
}

export default function QuestionDetailScreen() {
  const { topInset, bottomNavHeight } = useMobileLayout();
  const params = useLocalSearchParams<{ questionId?: string | string[]; id?: string | string[] }>();
  const questionId = firstParam(params.questionId) ?? firstParam(params.id);
  const { colors } = useTheme();
  const pendingAnswerSubmissionRef = useRef<{ body: string; clientActionId: string; questionId: string; userId: string } | null>(null);
  const { dataSourceMode, authUserId } = useAppAccess();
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
  const hasLiveQuestionBackend = hasApiBaseUrl || isSupabaseAuthEnabled();
  const questionLookupIds = useMemo(() => getQuestionLookupIds(questionId), [questionId]);
  const canShowProfileId = useCallback((userId?: string) => {
    if (!userId || isSameLiveUserId(userId, currentUser.id) || isSameLiveUserId(userId, liveCurrentUserId)) {
      return true;
    }

    const profile = profiles.find((item) => isSameLiveUserId(item.id, userId));
    return Boolean(profile && isPublicProfile(profile));
  }, [currentUser.id, liveCurrentUserId, profiles]);
  const canShowQuestion = useCallback((candidate: LiveQuestion) => {
    const isOwnCandidate = isSameLiveUserId(candidate.authorId, currentUser.id) || isSameLiveUserId(candidate.authorId, liveCurrentUserId);
    if (candidate.status !== "published" && !isOwnCandidate) {
      return false;
    }

    if (usingLiveQuestion) {
      return true;
    }

    if (!isOwnCandidate && candidate.author && !isPublicProfile(candidate.author)) {
      return false;
    }

    return isOwnCandidate || canShowProfileId(candidate.authorId);
  }, [canShowProfileId, currentUser.id, liveCurrentUserId, usingLiveQuestion]);
  const canShowAnswer = useCallback((answer: LiveAnswer) => {
    const isOwnAnswer = isSameLiveUserId(answer.authorId, currentUser.id) || isSameLiveUserId(answer.authorId, liveCurrentUserId);
    if (answer.status !== "published" && !isOwnAnswer) {
      return false;
    }

    if (usingLiveQuestion) {
      return true;
    }

    return isOwnAnswer || canShowProfileId(answer.authorId);
  }, [canShowProfileId, currentUser.id, liveCurrentUserId, usingLiveQuestion]);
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

  const localQuestion = questionId
    ? usingLiveQuestion
      ? undefined
      : localQuestionDetailQuery.data
      ?? (localDraftQuestionsQuery.data ?? []).find((item) => questionLookupIds.includes(item.id))
    : undefined;
  const shouldFetchLiveQuestionDetail = Boolean(questionId && hasLiveQuestionBackend && !isLocalQuestionId(questionId) && (usingLiveQuestion || !localQuestion));
  const questionQuery = useQuery({
    queryKey: queryKeys.questions.detail(questionId ?? "unknown"),
    queryFn: () => fetchLiveQuestion(questionId ?? "", liveCurrentUserId),
    enabled: (usingLiveQuestion || shouldFetchLiveQuestionDetail) && (!usingLiveQuestion || (!isCurrentUserLoading && Boolean(liveCurrentUserId))) && Boolean(questionId),
    staleTime: 30_000,
    retry: false,
  });
  const liveQuestion = questionQuery.data;
  const rawQuestion = usingLiveQuestion ? liveQuestion : liveQuestion ?? localQuestion;
  const question = rawQuestion && canShowQuestion(rawQuestion) ? rawQuestion : undefined;
  const questionUsesLiveApi = Boolean(liveQuestion?.id && liveQuestion.id === question?.id);
  const questionTranslation = useQuestionTranslationAccess(questionId ?? "",
    () => questionQuery.isSuccess && !questionQuery.isFetching && question === liveQuestion && Boolean(questionUsesLiveApi));
  const isLocalPreviewQuestion = Boolean(isLocalQuestionId(question?.id) || isLocalQuestionId(questionId));
  const isOwnQuestion = Boolean(question?.authorId && (isSameLiveUserId(question.authorId, currentUser.id) || isSameLiveUserId(question.authorId, liveCurrentUserId)));
  const isPendingQuestion = question?.status === "pending";
  const canRemoveLocalQuestion = isLocalPreviewQuestion && isOwnQuestion;
  const canRemoveQuestion = Boolean(isOwnQuestion && (canRemoveLocalQuestion || questionUsesLiveApi));
  const shouldUseLiveSavedItems = usingLiveQuestion && questionUsesLiveApi;
  const answersQuery = useQuery({
    queryKey: queryKeys.questions.answers(questionId ?? "unknown"),
    queryFn: () => fetchLiveQuestionAnswers(questionId ?? ""),
    enabled: questionUsesLiveApi && !isCurrentUserLoading && Boolean(liveCurrentUserId) && Boolean(questionId),
    staleTime: 10_000,
    retry: 1,
  });
  const createAnswerMutation = useMutation({
    mutationFn: (submission: { body: string; clientActionId: string; questionId: string; userId: string }) => createLiveQuestionAnswer(submission.questionId, submission.body, submission.userId, submission.clientActionId),
    onSuccess: (createdAnswer) => {
      const targetQuestionId = createdAnswer.questionId;
      queryClient.setQueryData<LiveAnswer[]>(queryKeys.questions.answers(targetQuestionId), (previous = []) => (
        previous.some((answer) => answer.id === createdAnswer.id)
          ? previous
          : [createdAnswer, ...previous]
      ));
      void queryClient.invalidateQueries({ queryKey: queryKeys.questions.answers(targetQuestionId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.questions.detail(targetQuestionId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.questions.live });
    },
  });
  const activeQuestionId = question?.id ?? questionId ?? "";
  const isSyntheticQuestion = isSyntheticActivityId(activeQuestionId);
  useEffect(() => {
    setAnswerText("");
    setLocalAnswers([]);
    setLocalSaved(null);
    setAnswerNotice(null);
    setSavedNotice(null);
  }, [activeQuestionId]);
  const localBookmark = useLocalSavedItem(dataSourceMode === "live" && isSupabaseAuthEnabled() ? authUserId ?? "" : liveCurrentUserId, "question", question?.id ?? "", !shouldUseLiveSavedItems);
  const saveDisabled = shouldUseLiveSavedItems ? isSavedSaving : localBookmark.blocked;
  const savedItemsQuery = useQuery({
    queryKey: queryKeys.saved.live(liveCurrentUserId),
    queryFn: () => fetchLiveSavedItems(liveCurrentUserId),
    enabled: shouldUseLiveSavedItems && !isCurrentUserLoading && Boolean(liveCurrentUserId && question?.id),
    staleTime: 10_000,
    refetchOnMount: "always",
    retry: 1,
  });
  const memberAuthorName = question?.author?.name ?? (question ? getUserById(question.authorId)?.name : undefined);
  const authorName = question?.isAnonymous ? "Anonymous" : memberAuthorName ?? "Community member";
  const liveAnswers = useMemo(() => answersQuery.data ?? [], [answersQuery.data]);
  const hasAnswerLoadError = questionUsesLiveApi && answersQuery.isError;
  const liveAnswerIds = useMemo(() => new Set(liveAnswers.map((answer) => answer.id)), [liveAnswers]);
  useEffect(() => {
    if (!questionUsesLiveApi || localAnswers.length === 0 || liveAnswerIds.size === 0) return;
    setLocalAnswers((items) => items.filter((item) => !liveAnswerIds.has(item.id)));
  }, [questionUsesLiveApi, localAnswers.length, liveAnswerIds]);
  const answers = useMemo(() => {
    const sourceAnswers = questionUsesLiveApi ? liveAnswers : [];
    return uniqueAnswers([...localAnswers, ...(questionUsesLiveApi ? [] : localAnswersQuery.data ?? []), ...sourceAnswers]).filter(canShowAnswer);
  }, [canShowAnswer, liveAnswers, localAnswers, localAnswersQuery.data, questionUsesLiveApi]);
  const canAnswerQuestion = !questionUsesLiveApi || question?.status === "published";
  const canSubmit = canAnswerQuestion && answerText.trim().length > 8 && Boolean(questionId);
  const isPostingAnswer = createAnswerMutation.isPending;
  const isSaved = !shouldUseLiveSavedItems ? localBookmark.saved : localSaved ?? question?.saved ?? Boolean(question?.id && savedItemsQuery.data?.some((item) => item.entityType === "question" && item.entityId === question.id));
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
    const previousSubmission = pendingAnswerSubmissionRef.current;
    const submission = previousSubmission?.body === body
      && previousSubmission.questionId === questionId && previousSubmission.userId === liveCurrentUserId
      ? previousSubmission
      : { body, clientActionId: Crypto.randomUUID(), questionId: questionId ?? "", userId: liveCurrentUserId };
    pendingAnswerSubmissionRef.current = submission;
    const optimisticAnswer: LiveAnswer = {
      id: `local-answer-${submission.clientActionId}`,
      questionId: questionId ?? "",
      authorId: liveCurrentUserId,
      body,
      likes: 0,
      createdAt: new Date().toISOString(),
      status: questionUsesLiveApi && !isSyntheticQuestion ? "pending" : "published",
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
      const savedAnswer = await createAnswerMutation.mutateAsync(submission);
      if (pendingAnswerSubmissionRef.current?.clientActionId === submission.clientActionId) {
        pendingAnswerSubmissionRef.current = null;
      }
      setLocalAnswers((items) => [
        savedAnswer,
        ...items.filter((item) => item.id !== optimisticAnswer.id && item.id !== savedAnswer.id),
      ]);
      setAnswerNotice(savedAnswer.status === "pending" ? "Answer submitted for review" : "Answer posted");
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
    if (!shouldUseLiveSavedItems) {
      setSavedNotice(null);
      const result = await localBookmark.toggle({ entityTitle: targetQuestion.title, entityMeta: `${targetQuestion.category} - ${targetQuestion.city}`, route: "/question-detail" });
      if (result !== undefined) setSavedNotice(result ? "Question saved" : "Question removed from saved");
      return;
    }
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
    if (!shouldUseLiveSavedItems) {
      void toggleSaved();
      return;
    }
    const now = Date.now();
    if (Platform.OS === "web" && now - savePressGuardRef.current < 250) {
      return;
    }

    savePressGuardRef.current = now;
    void toggleSaved();
  };

  const navigateToQuestions = () => {
    router.push("/questions");
    setTimeout(() => router.push("/questions"), 0);
  };

  const handleRemoveQuestion = () => {
    const questionToDelete = question;
    const questionToDeleteId = questionToDelete?.id ?? questionId;
    if (!questionToDeleteId) {
      return;
    }

    if (!canRemoveQuestion) {
      showAppAlert("Question cannot be deleted", "Only the question owner can delete this question.");
      return;
    }

    if (isLocalQuestionId(questionToDeleteId)) {
      confirmAppAction("Delete question?", "This removes your local question from the preview.", "Delete", () => {
        void removeLocalQuestion(questionToDeleteId, liveCurrentUserId)
          .then((nextQuestions) => {
            queryClient.setQueryData<LiveQuestion[]>(queryKeys.questions.localDrafts, nextQuestions);
            queryClient.setQueryData<LiveQuestion | null>(queryKeys.questions.localDetail(questionToDeleteId), null);
            queryClient.setQueryData<LiveQuestion | null>(queryKeys.questions.detail(questionToDeleteId), null);
            queryClient.setQueryData<LiveAnswer[]>(queryKeys.questions.localAnswers(questionToDeleteId), []);
            queryClient.setQueryData<Record<string, number>>(queryKeys.questions.localAnswerCounts, (previous = {}) => ({
              ...previous,
              [questionToDeleteId]: 0,
            }));
            navigateToQuestions();
            setTimeout(() => showAppAlert("Question deleted", "Your local question was removed."), 0);
          })
          .catch(() => showAppAlert("Could not delete question", "Try again from the question detail screen."));
      });
      return;
    }

    if (questionUsesLiveApi) {
      confirmAppAction("Delete question?", "This removes your question and hides it from the community.", "Delete", () => {
        void deleteLiveQuestion(questionToDeleteId)
          .then(() => {
            queryClient.setQueryData<LiveQuestion | null>(queryKeys.questions.detail(questionToDeleteId), null);
            queryClient.setQueryData<LiveAnswer[]>(queryKeys.questions.answers(questionToDeleteId), []);
            void queryClient.invalidateQueries({ queryKey: queryKeys.questions.live });
            navigateToQuestions();
            setTimeout(() => showAppAlert("Question deleted", "Your question was removed."), 0);
          })
          .catch(() => showAppAlert("Could not delete question", "Only the question owner can delete this question."));
      });
      return;
    }

    showAppAlert("Question cannot be deleted", "This question is not available for local removal.");
  };

  const handleRemoveAnswer = (answer: LiveAnswer) => {
    const isOwnAnswer = isSameLiveUserId(answer.authorId, currentUser.id) || isSameLiveUserId(answer.authorId, liveCurrentUserId);
    if (!isOwnAnswer) {
      showAppAlert("Answer cannot be deleted", "Only the answer owner can delete this answer.");
      return;
    }

    if (questionUsesLiveApi) {
      const targetQuestionId = question?.id ?? questionId;
      if (!targetQuestionId) return;
      confirmAppAction("Delete answer?", "This removes your answer from the question thread.", "Delete", () => {
        void deleteLiveQuestionAnswer(targetQuestionId, answer.id)
          .then(() => {
            setLocalAnswers((items) => items.filter((item) => item.id !== answer.id));
            queryClient.setQueryData<LiveAnswer[]>(queryKeys.questions.answers(targetQuestionId), (previous = []) => previous.filter((item) => item.id !== answer.id));
            queryClient.setQueryData<LiveQuestion | null>(queryKeys.questions.detail(targetQuestionId), (previous) => previous ? {
              ...previous,
              answersCount: Math.max(0, previous.answersCount - 1),
            } : previous);
            void queryClient.invalidateQueries({ queryKey: queryKeys.questions.answers(targetQuestionId) });
            void queryClient.invalidateQueries({ queryKey: queryKeys.questions.detail(targetQuestionId) });
            void queryClient.invalidateQueries({ queryKey: queryKeys.questions.live });
            setAnswerNotice("Answer deleted");
          })
          .catch(() => showAppAlert("Could not delete answer", "Only the answer owner can delete this answer."));
      });
      return;
    }

    if (!answer.id.startsWith("local-answer-")) {
      showAppAlert("Answer cannot be deleted", "This answer is not available for local removal.");
      return;
    }

    confirmAppAction("Delete answer?", "This removes your local answer from the preview.", "Delete", () => {
      void removeLocalQuestionAnswer(answer.id, liveCurrentUserId)
        .then((result) => {
          const targetQuestionId = result.questionId ?? answer.questionId;
          const nextAnswers = result.answers.filter((item) => item.questionId === targetQuestionId);
          const nextPublishedCount = nextAnswers.filter((item) => item.status !== "hidden").length;
          setLocalAnswers((items) => items.filter((item) => item.id !== answer.id));
          queryClient.setQueryData<LiveAnswer[]>(queryKeys.questions.localAnswers(targetQuestionId), nextAnswers);
          queryClient.setQueryData<Record<string, number>>(queryKeys.questions.localAnswerCounts, (previous = {}) => ({
            ...previous,
            [targetQuestionId]: nextPublishedCount,
          }));
          queryClient.setQueryData<LiveQuestion | null>(queryKeys.questions.localDetail(targetQuestionId), (previous) => previous ? {
            ...previous,
            answersCount: nextPublishedCount,
          } : previous);
          queryClient.setQueryData<LiveQuestion[]>(queryKeys.questions.localDrafts, (previous = []) => previous.map((item) => (
            item.id === targetQuestionId ? { ...item, answersCount: nextPublishedCount } : item
          )));
          setAnswerNotice("Answer deleted");
        })
        .catch(() => showAppAlert("Could not delete answer", "Try again from the question detail screen."));
    });
  };

  if (usingLiveQuestion && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  if (!question) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: topInset }]}>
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
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: topInset }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <KeyboardAvoidingFrame style={[styles.flex, { marginBottom: bottomNavHeight }]}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.content, { paddingBottom: 24 }]} keyboardShouldPersistTaps="handled">
          <View style={styles.headerRow}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to questions" style={[styles.backButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/questions")}>
              <BackIcon size={20} color={colors.foreground} />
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
                <Text style={[styles.questionCategory, { color: colors.primary }]} numberOfLines={1}>{question.category}</Text>
                <View style={styles.locationRow}>
                  <MapPin size={12} color={colors.mutedForeground} />
                  <Text style={[styles.locationText, { color: colors.mutedForeground }]} numberOfLines={1}>{question.city}, {question.country}</Text>
                </View>
              </View>
            </View>
            <QuestionContentTranslation question={question} field="title" translation={questionTranslation}>
              {text => <Text translate={false} style={[styles.questionTitle, { color: colors.foreground }]}>{text}</Text>}
            </QuestionContentTranslation>
            <QuestionContentTranslation question={question} field="body" translation={questionTranslation}>
              {text => <Text translate={false} style={[styles.questionBody, { color: colors.textSecondary }]}>{text}</Text>}
            </QuestionContentTranslation>
            <View style={styles.questionFooter}>
              <Text style={[styles.authorText, { color: colors.mutedForeground }]}>Asked by <Text translate={question.isAnonymous || !memberAuthorName}>{authorName}</Text></Text>
              <View style={styles.questionFooterActions}>
                {!questionUsesLiveApi || answersQuery.isSuccess || answers.length > 0 ? (
                  <Text style={[styles.replyCount, { color: colors.accent }]}>{formatReplyCount(answers.length)}</Text>
                ) : null}
                <TouchableOpacity testID="question-save" accessibilityRole="button" accessibilityLabel={questionSaveLabel} accessibilityState={{ disabled: saveDisabled, busy: shouldUseLiveSavedItems ? isSavedSaving : localBookmark.isPending || localBookmark.query.isFetching }} aria-disabled={saveDisabled} style={[styles.saveButton, { backgroundColor: colors.secondary }, saveDisabled && styles.disabledAction]} activeOpacity={saveDisabled ? 1 : 0.75} onPress={handleSaveButtonPress} disabled={saveDisabled}>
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
                ) : (
                  <TouchableOpacity
                    testID="question-delete"
                    accessibilityRole="button"
                    accessibilityLabel={canRemoveQuestion ? "Delete question" : "Question delete unavailable"}
                    accessibilityState={{ disabled: !canRemoveQuestion }}
                    aria-disabled={!canRemoveQuestion}
                    disabled={!canRemoveQuestion}
                    style={[styles.saveButton, { backgroundColor: colors.secondary }, !canRemoveQuestion && styles.disabledAction]}
                    activeOpacity={canRemoveQuestion ? 0.75 : 1}
                    onPress={handleRemoveQuestion}
                  >
                    <Trash2 size={16} color={colors.destructive} />
                  </TouchableOpacity>
                )}
              </View>
            </View>
            {isPendingQuestion && isOwnQuestion ? (
              <Text testID="question-pending-review" style={[styles.questionNotice, { color: colors.warning }]}>This question is waiting for admin review before it appears publicly.</Text>
            ) : null}
            {!shouldUseLiveSavedItems && <LocalSavedFeedback readError={localBookmark.query.isError} writeError={localBookmark.error} fetching={localBookmark.query.isFetching} onRetry={() => { void localBookmark.query.refetch(); }} />}
            {savedNotice ? <Text style={[styles.questionNotice, { color: colors.mutedForeground }]}>{savedNotice}</Text> : null}
          </View>

          {canAnswerQuestion ? <View style={[styles.composerCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.composerTitle, { color: colors.foreground }]}>Add an answer</Text>
            {isSyntheticQuestion ? <Text style={[styles.questionNotice, { color: colors.mutedForeground }]}>AI test question. Your answer is real member activity and will be visible in this thread.</Text> : null}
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
          </View> : null}

          <View style={styles.answersHeader}>
            <Text style={[styles.answersTitle, { color: colors.foreground }]}>Answers</Text>
            {!questionUsesLiveApi || answersQuery.isSuccess || answers.length > 0 ? (
              <Text style={[styles.answersCount, { color: colors.primary }]}>{answers.length}</Text>
            ) : null}
          </View>
          {hasAnswerLoadError ? (
            <View style={[styles.answerLoadError, { borderColor: colors.cardBorder }]} testID="question-answers-error">
              <Text accessibilityRole="alert" style={[styles.emptyTitle, { color: colors.foreground }]}>Could not load answers</Text>
              <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>Connection unavailable. Try again in a moment.</Text>
              <TouchableOpacity testID="question-answers-retry" accessibilityRole="button" accessibilityLabel="Try again"
                accessibilityState={{ disabled: answersQuery.isFetching, busy: answersQuery.isFetching }}
                disabled={answersQuery.isFetching} onPress={() => { void answersQuery.refetch(); }}
                style={[styles.answerRetryButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75}>
                <RefreshCw size={16} color={colors.primary} />
                <Text style={[styles.submitText, { color: colors.primary }]}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {answers.map((answer) => (
            <AnswerCard
              key={answer.id}
              answer={answer}
              question={question}
              translation={{ ...questionTranslation, eligible: questionTranslation.eligible && liveAnswers.includes(answer),
                isAccessible: () => questionTranslation.isAccessible() && answersQuery.isSuccess && !answersQuery.isFetching && !createAnswerMutation.isPending }}
              authorName={answer.authorId === liveCurrentUserId ? "You" : getUserById(answer.authorId)?.name ?? "Community member"}
              translateAuthor={answer.authorId === liveCurrentUserId || !getUserById(answer.authorId)?.name}
              canDelete={(questionUsesLiveApi || (!usingLiveQuestion && answer.id.startsWith("local-answer-"))) && (isSameLiveUserId(answer.authorId, currentUser.id) || isSameLiveUserId(answer.authorId, liveCurrentUserId))}
              canReport={!isSameLiveUserId(answer.authorId, currentUser.id) && !isSameLiveUserId(answer.authorId, liveCurrentUserId)}
              onDelete={() => handleRemoveAnswer(answer)}
              onReport={() => router.push({ pathname: "/report", params: { targetType: "answer", targetId: answer.id, questionId: question.id } })}
            />
          ))}
          {answers.length === 0 && !hasAnswerLoadError ? (
            <View style={[styles.emptyAnswers, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <MessageCircle size={26} color={colors.mutedForeground} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{questionUsesLiveApi && answersQuery.isLoading ? "Loading answers..." : "No answers yet"}</Text>
              <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>{questionUsesLiveApi && answersQuery.isLoading ? "Checking the latest answers." : "Be the first to help this thread."}</Text>
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingFrame>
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
  questionCard: { borderRadius: 8, borderWidth: 1, padding: 16, marginBottom: 14 },
  questionMetaRow: { flexDirection: "row", gap: 11, alignItems: "center" },
  questionIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  questionMeta: { flex: 1 },
  questionCategory: { fontSize: 12, fontWeight: "900" as const },
  locationRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 3 },
  locationText: { fontSize: 12, fontWeight: "700" as const },
  questionTitle: { fontSize: 22, lineHeight: 28, fontWeight: "900" as const, marginTop: 16 },
  questionBody: { fontSize: 14, lineHeight: 22, marginTop: 9 },
  questionFooter: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 14 },
  authorText: { flexShrink: 1, maxWidth: "100%", fontSize: 12, fontWeight: "800" as const },
  questionFooterActions: { flexDirection: "row", flexWrap: "wrap", maxWidth: "100%", alignItems: "center", gap: 9 },
  replyCount: { flexShrink: 1, fontSize: 12, fontWeight: "900" as const },
  saveButton: { width: 44, height: 44, flexShrink: 0, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  smallIconButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  disabledAction: { opacity: 0.5 },
  questionNotice: { fontSize: 12, fontWeight: "800" as const, lineHeight: 17, marginTop: 11 },
  composerCard: { borderRadius: 8, borderWidth: 1, padding: 14, marginBottom: 16, gap: 10 },
  composerTitle: { fontSize: 15, fontWeight: "900" as const },
  answerInput: { minHeight: 88, borderRadius: 8, paddingHorizontal: 13, paddingVertical: 11, fontSize: 14, lineHeight: 20, textAlignVertical: "top" as const },
  submitButton: { minHeight: 44, borderRadius: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  submitText: { fontSize: 13, fontWeight: "900" as const },
  answerNotice: { fontSize: 12, fontWeight: "800" as const, lineHeight: 17 },
  answersHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  answersTitle: { fontSize: 17, fontWeight: "900" as const },
  answersCount: { fontSize: 12, fontWeight: "900" as const },
  answerCard: { borderRadius: 8, borderWidth: 1, padding: 14, marginBottom: 10 },
  answerHeader: { flexDirection: "row", alignItems: "center", gap: 9 },
  answerIcon: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  answerMeta: { flex: 1 },
  answerAuthor: { fontSize: 13, fontWeight: "900" as const },
  answerTime: { fontSize: 11, fontWeight: "700" as const, marginTop: 2 },
  answerStatusPill: { minHeight: 24, justifyContent: "center", paddingHorizontal: 8, borderRadius: 12 },
  answerStatusText: { fontSize: 10, fontWeight: "900" as const },
  answerBody: { fontSize: 13, lineHeight: 20, marginTop: 10 },
  emptyAnswers: { borderRadius: 8, borderWidth: 1, padding: 24, alignItems: "center", gap: 8 },
  answerLoadError: { borderBottomWidth: 1, paddingVertical: 16, marginBottom: 10, alignItems: "center", gap: 8 },
  answerRetryButton: { minHeight: 44, paddingHorizontal: 16, borderRadius: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: "900" as const },
  emptyText: { fontSize: 13, lineHeight: 18, textAlign: "center" as const },
  missingState: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 12 },
  missingTitle: { fontSize: 20, fontWeight: "900" as const, textAlign: "center" as const },
  missingText: { fontSize: 14, lineHeight: 20, textAlign: "center" as const },
  missingButton: { minHeight: 44, borderRadius: 8, paddingHorizontal: 22, paddingVertical: 12, marginTop: 4, justifyContent: "center" },
  missingButtonText: { fontSize: 14, fontWeight: "900" as const },
});

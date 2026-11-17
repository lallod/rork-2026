import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { isBlockedAnswer, isBlockedQuestion } from "@/lib/blocked-content";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { showAppAlert } from "@/lib/ui-alerts";
import { handleToggleSavedEntry } from "@/services/actions";
import { createQuestionAnswer, fetchQuestionAnswers, fetchQuestionDetail } from "@/services/mock-api";
import { appQueryClient } from "@/services/query-client";
import { useAppStore } from "@/store/app-store";
import { getQuestionStatusBadges } from "@/lib/status-badges";
import { useSavedItems } from "@/hooks/use-saved-items";

export function useQuestionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const setModerationTarget = useAppStore((state) => state.setModerationTarget);
  const { data: visibleSavedItems } = useSavedItems();
  const profile = useAppStore((state) => state.profile);
  const draftedQuestions = useAppStore((state) => state.draftedQuestions);
  const draftedAnswers = useAppStore((state) => state.draftedAnswers);
  const addDraftAnswer = useAppStore((state) => state.addDraftAnswer);
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const blockedUserIds = useAppStore((state) => state.blockedUserIds);
  const questionQuery = useQuery({
    queryKey: ["question-detail", id],
    queryFn: () => fetchQuestionDetail(id!),
    enabled: !!id
  });
  const localDraftQuestion = ALLOW_LOCAL_DATA_FALLBACK && id ? draftedQuestions.find((item) => item.id === id) : undefined;
  const resolvedQuestion = localDraftQuestion ?? questionQuery.data;
  const question = resolvedQuestion && !isBlockedQuestion(blockedUserIds, resolvedQuestion) ? resolvedQuestion : undefined;
  const [answerBody, setAnswerBody] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setAnswerBody("");
    setIsSubmitting(false);
  }, [question?.id]);

  const answersQuery = useQuery({
    queryKey: ["question-answers", question?.id],
    queryFn: () => fetchQuestionAnswers(question!.id),
    enabled: !!question?.id
  });

  const savedQuestionIds = visibleSavedItems?.filter((item) => item.entityType === "question").map((item) => item.entityId) ?? [];
  const isSaved = question ? savedQuestionIds.includes(question.id) : false;
  const questionBadges = question
    ? getQuestionStatusBadges(question, {
        city,
        country,
        draftedQuestionIds: ALLOW_LOCAL_DATA_FALLBACK ? draftedQuestions.map((item) => item.id) : [],
        savedQuestionIds
      })
    : [];

  const answers = useMemo(() => {
    if (!question) {
      return [];
    }

    const remote = answersQuery.data ?? [];
    const local = ALLOW_LOCAL_DATA_FALLBACK ? draftedAnswers.filter((item) => item.questionId === question.id) : [];
    const merged = [...local, ...remote];
    const seen = new Set<string>();
    return merged.filter((item) => {
      if (seen.has(item.id)) {
        return false;
      }
      seen.add(item.id);
      return !isBlockedAnswer(blockedUserIds, item);
    });
  }, [answersQuery.data, blockedUserIds, draftedAnswers, question]);

  const bestAnswer = answers.find((item) => item.isBestAnswer);
  const otherAnswers = answers.filter((item) => !item.isBestAnswer);
  const canSubmitAnswer = answerBody.trim().length > 8 && !isSubmitting && !!question;

  async function submitAnswer() {
    if (!question || !canSubmitAnswer) {
      return;
    }

    setIsSubmitting(true);

    try {
      const createdAnswer = await createQuestionAnswer(question.id, answerBody.trim());
      if (ALLOW_LOCAL_DATA_FALLBACK) {
        addDraftAnswer({
          ...createdAnswer,
          author: profile
        });
      }
      await Promise.all([
        appQueryClient.invalidateQueries({ queryKey: ["question-answers", question.id] }),
        appQueryClient.invalidateQueries({ queryKey: ["questions"] }),
        appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
      ]);
      setAnswerBody("");
    } catch (error) {
      showAppAlert("Could not publish answer", error instanceof Error && error.message.trim() ? error.message : "Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function toggleSaveQuestion() {
    if (!question) {
      return;
    }

    void handleToggleSavedEntry({ userId: "self", entityType: "question", entityId: question.id });
  }

  function reportQuestion() {
    if (!question) {
      return;
    }

    setModerationTarget({ entityType: "question", entityId: question.id, label: question.title });
    router.push("/moderation/report");
  }

  return {
    answerBody,
    answers,
    answersQuery,
    bestAnswer,
    canSubmitAnswer,
    isSaved,
    isSubmitting,
    otherAnswers,
    question,
    questionQuery,
    questionBadges,
    reportQuestion,
    setAnswerBody,
    submitAnswer,
    toggleSaveQuestion
  };
}

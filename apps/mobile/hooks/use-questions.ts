import { useQuery } from "@tanstack/react-query";
import { isBlockedQuestion } from "@/lib/blocked-content";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { fetchQuestions } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";

export function useQuestions() {
  const city = useAppStore((state) => state.city);
  const language = useAppStore((state) => state.language);
  const draftedQuestions = useAppStore((state) => state.draftedQuestions);
  const blockedUserIds = useAppStore((state) => state.blockedUserIds);

  const query = useQuery({
    queryKey: ["questions", city, language],
    queryFn: fetchQuestions
  });

  return {
    ...query,
    data: [...(ALLOW_LOCAL_DATA_FALLBACK ? draftedQuestions : []), ...(query.data ?? [])].filter((question, index, questions) => {
      const firstIndex = questions.findIndex((item) => item.id === question.id);
      return firstIndex === index && !isBlockedQuestion(blockedUserIds, question);
    })
  };
}

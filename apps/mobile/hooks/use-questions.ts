import { useQuery } from "@tanstack/react-query";
import { isBlockedQuestion } from "@/lib/blocked-content";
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
    data: [...draftedQuestions, ...(query.data ?? [])].filter((question) => !isBlockedQuestion(blockedUserIds, question))
  };
}

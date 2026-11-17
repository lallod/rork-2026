import { useQuery } from "@tanstack/react-query";
import { isBlockedPersonCard } from "@/lib/blocked-content";
import { fetchPeople } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";

export function usePeople() {
  const city = useAppStore((state) => state.city);
  const language = useAppStore((state) => state.language);
  const blockedUserIds = useAppStore((state) => state.blockedUserIds);

  const query = useQuery({
    queryKey: ["people", city, language],
    queryFn: fetchPeople
  });

  return {
    ...query,
    data: (query.data ?? []).filter((person) => !isBlockedPersonCard(blockedUserIds, person))
  };
}

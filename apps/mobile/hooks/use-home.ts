import { useQuery } from "@tanstack/react-query";
import { isBlockedFeedPost } from "@/lib/blocked-content";
import { fetchHome } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";

export function useHome() {
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const purpose = useAppStore((state) => state.onboardingPurpose);
  const blockedUserIds = useAppStore((state) => state.blockedUserIds);

  const query = useQuery({
    queryKey: ["home", city, country, purpose],
    queryFn: fetchHome
  });

  return {
    ...query,
    data: query.data
      ? {
          ...query.data,
          communityFeed: query.data.communityFeed.filter((item) => !isBlockedFeedPost(blockedUserIds, item))
        }
      : query.data
  };
}

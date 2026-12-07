import { useQuery } from "@tanstack/react-query";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { fetchLiveUserPreferences } from "@/lib/api/settings";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalUserPreferences } from "./localPreferences";

export function useDiscoveryCity() {
  const { dataSourceMode, authUserId } = useAppAccess();
  const { currentUser, isCurrentUserLoading, isCurrentUserError } = useAppData();
  const accountReady = !isCurrentUserLoading && !isCurrentUserError
    && (dataSourceMode !== "live" || isSameLiveUserId(authUserId, currentUser.id));
  const userId = accountReady ? toLiveUserId(currentUser.id) : "";
  const query = useQuery({
    queryKey: queryKeys.settings.preferences(userId, dataSourceMode),
    queryFn: () => dataSourceMode === "live" ? fetchLiveUserPreferences(userId) : fetchLocalUserPreferences(userId),
    enabled: Boolean(userId),
    staleTime: 30_000,
    retry: false,
  });
  return userId && query.data?.userId === userId ? query.data.city : "";
}

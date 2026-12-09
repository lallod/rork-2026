import { useQuery } from "@tanstack/react-query";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { fetchLiveUserPreferences } from "@/lib/api/settings";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";

export function useQuestionTranslationAccess(scope: string, isContentCurrent: () => boolean) {
  const { authUserId, dataSourceMode } = useAppAccess();
  const { currentUser, isCurrentUserLoading, isCurrentUserError } = useAppData();
  const memberId = authUserId ?? "", account = useSettingsAccount(memberId, scope);
  const live = dataSourceMode === "live";
  const preferences = useQuery({
    queryKey: queryKeys.settings.preferences(memberId, dataSourceMode),
    queryFn: () => fetchLiveUserPreferences(memberId),
    enabled: live && Boolean(memberId) && !isCurrentUserLoading && !isCurrentUserError,
    staleTime: 10_000,
  });
  const isAccessible = () => live && account.isCurrent() && !isCurrentUserLoading && !isCurrentUserError
    && isSameLiveUserId(currentUser.id, memberId) && preferences.isSuccess && !preferences.isFetching && isContentCurrent();
  const isOwnerAccessible = (id: string) => ![...(preferences.data?.hiddenProfileIds ?? []), ...(preferences.data?.blockedProfileIds ?? [])]
    .some(excluded => isSameLiveUserId(excluded, id));
  return { memberId, eligible: live, isAccessible, isOwnerAccessible };
}

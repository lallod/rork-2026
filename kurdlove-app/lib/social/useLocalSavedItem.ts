import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/api/queryKeys";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { fetchLocalSavedItems, isLocalSavedTarget, setLocalSavedItem, type LocalSavedItemPayload, type SavedEntityType } from "./localSaved";

export function useLocalSavedItem(userId: string, entityType: SavedEntityType, entityId: string, enabled: boolean) {
  const account = useSettingsAccount(userId, JSON.stringify(["local-saved", entityType, entityId, enabled]));
  const queryClient = useQueryClient();
  const queryKey = queryKeys.saved.local(userId);
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchLocalSavedItems(userId, signal),
    enabled: enabled && Boolean(userId && entityId),
    retry: false,
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const pending = useRef<{ account: typeof account } | null>(null);
  const intent = useRef<{ account: typeof account; saved: boolean } | null>(null);
  const confirmed = useRef<{ account: typeof account; saved: boolean; previousData: typeof query.data } | null>(null);
  const [busyAccount, setBusyAccount] = useState<typeof account | null>(null);
  const [failure, setFailure] = useState<typeof account | null>(null);
  const saved = confirmed.current?.account === account && confirmed.current.previousData === query.data
    ? confirmed.current.saved : Boolean(query.data?.some((item) => isLocalSavedTarget(item, entityType, entityId)));
  const isPending = busyAccount === account;
  const blocked = !enabled || !userId || !entityId || !query.isSuccess || isPending;

  async function toggle(metadata: Pick<LocalSavedItemPayload, "entityTitle" | "entityMeta" | "route">): Promise<boolean | undefined> {
    if (blocked || pending.current?.account === account || !account.isCurrent()) return;
    const operation = { account };
    pending.current = operation;
    const desired = intent.current?.account === account ? intent.current.saved : !saved;
    intent.current = { account, saved: desired };
    setBusyAccount(account);
    setFailure(null);
    try {
      await queryClient.cancelQueries({ queryKey });
      if (!account.isCurrent()) return;
      const result = await setLocalSavedItem({ ...metadata, userId, entityType, entityId }, desired);
      if (result.saved !== desired || !Array.isArray(result.items)
        || result.items.some((item) => (item as { userId?: string }).userId !== userId)
        || result.items.some((item) => isLocalSavedTarget(item, entityType, entityId)) !== desired) {
        throw new Error("LOCAL_SAVED_CONFIRMATION_INVALID");
      }
      if (!account.isCurrent()) return;
      confirmed.current = { account, saved: desired, previousData: query.data };
      intent.current = null;
      // Cache failures after a confirmed write must not turn the next click into a replay.
      try { queryClient.setQueryData(queryKey, result.items); } catch {
        void Promise.resolve().then(() => { if (account.isCurrent()) return queryClient.invalidateQueries({ queryKey }); }).catch(() => undefined);
      }
      return desired;
    } catch {
      if (account.isCurrent()) setFailure(account);
      return undefined;
    } finally {
      if (pending.current === operation) pending.current = null;
      if (account.isCurrent()) setBusyAccount(null);
    }
  }

  return { query, saved, blocked, isPending, error: failure === account, toggle };
}

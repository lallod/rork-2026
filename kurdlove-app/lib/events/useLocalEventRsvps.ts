import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/api/queryKeys";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { fetchLocalEventRsvps, saveLocalEventRsvp } from "./localRsvps";

export function useLocalEventRsvps(userId: string, enabled: boolean, scope: string) {
  const account = useSettingsAccount(userId, JSON.stringify(["local-rsvp", enabled, scope]));
  const queryClient = useQueryClient();
  const queryKey = queryKeys.events.localRsvps(userId, "all");
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchLocalEventRsvps(userId, signal),
    enabled: enabled && Boolean(userId),
    retry: false,
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const operations = useRef(new Map<string, { account: typeof account; desired: boolean; pending: boolean; error: boolean }>());
  const confirmed = useRef<{ account: typeof account; values: Record<string, boolean>; previousData: typeof query.data } | null>(null);
  const [, refresh] = useState(0);
  const values = confirmed.current?.account === account && confirmed.current.previousData === query.data
    ? { ...query.data, ...confirmed.current.values } : query.data;
  const isPending = (eventId: string) => operations.current.get(eventId)?.account === account && operations.current.get(eventId)?.pending === true;
  const hasError = (eventId: string) => operations.current.get(eventId)?.account === account && operations.current.get(eventId)?.error === true;
  const blocked = !enabled || !userId || !query.isSuccess;

  async function toggle(eventId: string, initialGoing: boolean): Promise<boolean | undefined> {
    if (blocked || !eventId || isPending(eventId) || !account.isCurrent()) return;
    const previous = operations.current.get(eventId);
    const currentGoing = values && Object.hasOwn(values, eventId) ? values[eventId] : initialGoing;
    const desired = previous?.account === account && previous.error ? previous.desired : !currentGoing;
    const operation = { account, desired, pending: true, error: false };
    operations.current.set(eventId, operation);
    refresh((value) => value + 1);
    try {
      await queryClient.cancelQueries({ queryKey });
      if (!account.isCurrent()) return;
      const result = await saveLocalEventRsvp(userId, eventId, desired);
      if (result !== desired) throw new Error("LOCAL_RSVP_CONFIRMATION_INVALID");
      if (!account.isCurrent()) return;
      let previousData: Record<string, boolean> | undefined = query.data;
      try { previousData = queryClient.getQueryData<Record<string, boolean>>(queryKey); } catch { /* Keep the last observed query snapshot. */ }
      confirmed.current = {
        account, previousData,
        values: { ...(confirmed.current?.account === account && confirmed.current.previousData === previousData ? confirmed.current.values : {}), [eventId]: desired },
      };
      // A cache failure after persistence is not a failed RSVP and must not replay the action.
      try { queryClient.setQueryData<Record<string, boolean>>(queryKey, (data = {}) => ({ ...data, [eventId]: desired })); } catch {
        void Promise.resolve().then(() => { if (account.isCurrent()) return queryClient.invalidateQueries({ queryKey }); }).catch(() => undefined);
      }
      return desired;
    } catch {
      if (account.isCurrent()) operation.error = true;
      return undefined;
    } finally {
      operation.pending = false;
      if (account.isCurrent()) refresh((value) => value + 1);
    }
  }

  return { query, values, blocked, isPending, hasError, toggle };
}

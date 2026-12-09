import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Event } from "@/types/domain";
import { rsvpLiveEvent } from "@/lib/api/events";
import { confirmEventRsvp, type EventRsvpConfirmation } from "@/lib/api/eventRsvps";
import { queryKeys } from "@/lib/api/queryKeys";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";

// List, paged list, own list and detail retain their metadata and query shape.
export function mergeEventRsvpCache(data: unknown, result: EventRsvpConfirmation): unknown {
  if (Array.isArray(data)) return data.map((event) => mergeEventRsvpCache(event, result));
  if (!data || typeof data !== "object") return data;
  if ("pages" in data && Array.isArray(data.pages)) {
    return { ...data, pages: data.pages.map((page) => mergeEventRsvpCache(page, result)) };
  }
  return "id" in data && data.id === result.id ? { ...data, ...result } : data;
}

export function useLiveEventRsvps(userId: string, enabled: boolean, scope: string) {
  const account = useSettingsAccount(userId, JSON.stringify(["live-rsvp", enabled, scope]));
  const queryClient = useQueryClient();
  const operations = useRef(new Map<string, { account: typeof account; desired: boolean; pending: boolean; error: boolean }>());
  const confirmed = useRef(new Map<string, { account: typeof account; source: Event; result: EventRsvpConfirmation }>());
  const [, refresh] = useState(0);
  const isPending = (id: string) => operations.current.get(id)?.account === account && operations.current.get(id)?.pending === true;
  const hasError = (id: string) => operations.current.get(id)?.account === account && operations.current.get(id)?.error === true;
  const apply = (event: Event): Event => {
    const saved = confirmed.current.get(event.id);
    return saved?.account === account && saved.source === event ? { ...event, ...saved.result } : event;
  };

  async function toggle(event: Event): Promise<boolean | undefined> {
    if (!enabled || !userId || !event.id || isPending(event.id) || !account.isCurrent()) return;
    const previous = operations.current.get(event.id);
    const desired = previous?.account === account && previous.error ? previous.desired : !apply(event).isRsvp;
    const operation = { account, desired, pending: true, error: false };
    operations.current.set(event.id, operation);
    refresh((value) => value + 1);
    const queryKey = queryKeys.events.account(userId);
    let result: EventRsvpConfirmation;
    try {
      await queryClient.cancelQueries({ queryKey });
      if (!account.isCurrent()) return;
      result = confirmEventRsvp(await rsvpLiveEvent(event.id, desired, userId), event.id, desired);
      if (!account.isCurrent()) return;
    } catch {
      operation.pending = false;
      if (account.isCurrent()) { operation.error = true; refresh((value) => value + 1); }
      // Another member may have taken the last seat. Refresh reads, never retry the write.
      void Promise.resolve().then(() => {
        if (account.isCurrent()) return queryClient.invalidateQueries({ queryKey });
      }).catch(() => undefined);
      return;
    } finally {
      if (!account.isCurrent()) operation.pending = false;
    }

    confirmed.current.set(event.id, { account, source: event, result });
    // Persistence has succeeded. Cache/refetch failures must never report a failed write.
    try {
      await queryClient.cancelQueries({ queryKey });
      if (!account.isCurrent()) return;
      queryClient.setQueriesData({ queryKey }, (data: unknown) => mergeEventRsvpCache(data, result));
      queryClient.setQueryData<Event>(queryKeys.events.detail(event.id, userId), (data) => ({ ...(data ?? event), ...result }));
    } catch { /* Keep the confirmed local result until a fresh event snapshot arrives. */ }
    finally {
      operation.pending = false;
      if (account.isCurrent()) refresh((value) => value + 1);
    }
    if (!account.isCurrent()) return;
    void Promise.resolve().then(() => {
      if (account.isCurrent()) return queryClient.invalidateQueries({ queryKey });
    }).catch(() => undefined);
    return desired;
  }

  return { apply, toggle, isPending, hasError, blocked: !enabled || !userId };
}

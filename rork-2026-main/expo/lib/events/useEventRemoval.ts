import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Event } from "@/types/domain";
import { deleteLiveEvent } from "@/lib/api/events";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { queryKeys } from "@/lib/api/queryKeys";
import { removeLocalEvent } from "@/lib/events/localEvents";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { confirmAppAction, showAppAlert } from "@/lib/ui/alerts";

export function removeEventFromCache(data: unknown, id: string): unknown {
  if (Array.isArray(data)) return data.filter((item) => !item || typeof item !== "object" || item.id !== id);
  if (!data || typeof data !== "object") return data;
  if ("pages" in data && Array.isArray(data.pages)) return { ...data, pages: data.pages.map((page) => removeEventFromCache(page, id)) };
  return "id" in data && data.id === id ? null : data;
}

export function useEventRemoval(userId: string, live: boolean, enabled: boolean, scope: string) {
  const account = useSettingsAccount(userId, JSON.stringify([live, enabled, scope]));
  const client = useQueryClient();
  const prompt = useRef(0);
  const states = useRef(new Map<string, { account: typeof account; pending: boolean; removed: boolean }>());
  const [, refresh] = useState(0);
  const isPending = (id: string) => states.current.get(id)?.account === account && states.current.get(id)?.pending === true;
  const isRemoved = (id: string) => states.current.get(id)?.account === account && states.current.get(id)?.removed === true;

  function request(event: Event, onRemoved: () => void) {
    if (!enabled || !userId || !account.isCurrent() || !event.id || !event.organizerId
      || event.isSynthetic || !isSameLiveUserId(event.organizerId, userId) || isPending(event.id) || isRemoved(event.id)) return;
    const ticket = ++prompt.current;
    confirmAppAction("Remove event?", live ? "This removes the event from the live events surface." : "This removes the event from your local drafts.", "Remove", () => {
      if (ticket !== prompt.current || !account.isCurrent() || isPending(event.id) || isRemoved(event.id)) return;
      const state = { account, pending: true, removed: false };
      states.current.set(event.id, state);
      refresh((value) => value + 1);
      void (async () => {
        let localEvents: Event[] | undefined;
        const queryKey = live ? queryKeys.events.account(userId) : queryKeys.events.localDrafts;
        try {
          await client.cancelQueries({ queryKey });
          if (!account.isCurrent()) return;
          if (live) await deleteLiveEvent(event.id, userId);
          else localEvents = await removeLocalEvent(event.id, userId);
          if (!account.isCurrent()) return;
        } catch {
          if (account.isCurrent()) showAppAlert("Could not remove event", "Only the organizer can remove this event. Check your connection and try again.");
          return;
        } finally {
          state.pending = false;
          if (account.isCurrent()) refresh((value) => value + 1);
        }
        state.removed = true;
        // Cache failures cannot undo a confirmed removal or invite another write.
        try {
          await client.cancelQueries({ queryKey });
          if (!account.isCurrent()) return;
          if (live) {
            client.setQueriesData({ queryKey }, (data: unknown) => removeEventFromCache(data, event.id));
            client.setQueryData(queryKeys.events.detail(event.id, userId), null);
          } else {
            client.setQueryData(queryKeys.events.localDrafts, localEvents);
            client.setQueryData(queryKeys.events.localDetail(event.id), null);
          }
        } catch { /* The confirmed local removal remains authoritative until remount. */ }
        if (!account.isCurrent()) return;
        refresh((value) => value + 1);
        void Promise.resolve().then(() => account.isCurrent() ? client.invalidateQueries({ queryKey }) : undefined).catch(() => undefined);
        onRemoved();
      })();
    });
  }
  return { request, isPending, isRemoved };
}

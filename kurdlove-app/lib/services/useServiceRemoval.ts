import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { ServiceProvider } from "@/types/domain";
import { deleteLiveServiceProvider } from "@/lib/api/services";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { queryKeys } from "@/lib/api/queryKeys";
import { removeLocalServiceProvider } from "@/lib/services/localServices";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { confirmAppAction, showAppAlert } from "@/lib/ui/alerts";

export function useServiceRemoval(userId: string, live: boolean, enabled: boolean, scope: string) {
  const account = useSettingsAccount(userId, JSON.stringify([live, enabled, scope]));
  const client = useQueryClient();
  const prompt = useRef(0);
  const states = useRef(new Map<string, { account: typeof account; pending: boolean; removed: boolean }>());
  const [, refresh] = useState(0);
  const isPending = (id: string) => states.current.get(id)?.account === account && states.current.get(id)?.pending === true;
  const isRemoved = (id: string) => states.current.get(id)?.account === account && states.current.get(id)?.removed === true;

  function request(provider: ServiceProvider, onRemoved: () => void) {
    if (!enabled || !userId || !account.isCurrent() || !provider.id || provider.id.startsWith("ai:")
      || !provider.ownerId || !isSameLiveUserId(provider.ownerId, userId) || isPending(provider.id) || isRemoved(provider.id)) return;
    const ticket = ++prompt.current;
    confirmAppAction("Remove service profile?", live ? "This removes the service profile from the live services surface." : "This removes the service profile from your local drafts.", "Remove", () => {
      if (ticket !== prompt.current || !account.isCurrent() || isPending(provider.id) || isRemoved(provider.id)) return;
      const state = { account, pending: true, removed: false };
      states.current.set(provider.id, state);
      refresh((value) => value + 1);
      void (async () => {
        let localProviders: ServiceProvider[] | undefined;
        const queryKey = live ? queryKeys.services.ownProviders(userId) : queryKeys.services.localDrafts;
        try {
          await client.cancelQueries({ queryKey });
          if (!account.isCurrent()) return;
          if (live) await deleteLiveServiceProvider(provider.id, userId);
          else localProviders = await removeLocalServiceProvider(provider.id, userId);
          if (!account.isCurrent()) return;
        } catch {
          if (account.isCurrent()) showAppAlert("Could not remove service", "Only the owner can remove this service profile. Check your connection and try again.");
          return;
        } finally {
          state.pending = false;
          if (account.isCurrent()) refresh((value) => value + 1);
        }
        state.removed = true;
        // A confirmed removal stays removed even if refreshing the list fails.
        try {
          await client.cancelQueries({ queryKey });
          if (!account.isCurrent()) return;
          if (live) {
            client.setQueryData<ServiceProvider[]>(queryKey, (previous = []) => previous.filter((item) => item.id !== provider.id));
            client.setQueryData(queryKeys.services.provider(provider.id), null);
          } else client.setQueryData(queryKey, localProviders);
        } catch { /* Keep the confirmed removal authoritative until remount. */ }
        if (!account.isCurrent()) return;
        refresh((value) => value + 1);
        for (const key of live ? [queryKey, queryKeys.services.providers] : [queryKey]) {
          void Promise.resolve().then(() => account.isCurrent() ? client.invalidateQueries({ queryKey: key }) : undefined).catch(() => undefined);
        }
        onRemoved();
      })();
    });
  }
  return { request, isPending, isRemoved };
}

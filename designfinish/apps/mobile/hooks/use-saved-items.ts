import { isBlockedSavedEntry } from "@/lib/blocked-content";
import { useQuery } from "@tanstack/react-query";
import { resolveSavedEntry } from "@/lib/entity-resolution";
import { fetchSavedItems } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";
import type { SavedEntry } from "@/types";

export function useSavedItems() {
  const savedEntries = useAppStore((state) => state.savedEntries);
  const hiddenSavedEntryKeys = useAppStore((state) => state.hiddenSavedEntryKeys);
  const blockedUserIds = useAppStore((state) => state.blockedUserIds);

  const query = useQuery({
    queryKey: ["saved-items"],
    queryFn: fetchSavedItems
  });

  const mergedItems: SavedEntry[] = [...savedEntries, ...((query.data ?? []) as SavedEntry[])];
  const seen = new Set<string>();

  return {
    ...query,
    data: mergedItems.filter((item) => {
      const key = `${item.entityType}:${item.entityId}`;
        if (hiddenSavedEntryKeys.includes(key)) {
          return false;
        }
        if (seen.has(key)) {
          return false;
        }
        seen.add(key);
        return !isBlockedSavedEntry(blockedUserIds, item);
      }).map(resolveSavedEntry)
  };
}

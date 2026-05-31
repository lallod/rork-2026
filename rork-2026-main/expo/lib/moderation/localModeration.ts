import AsyncStorage from "@react-native-async-storage/async-storage";
import { mockModerationQueue, type ModerationItem } from "@/mocks/moderation";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";

const LOCAL_MODERATION_STORAGE_KEY = "kurdlove_local_moderation_queue";

function isModerationItem(value: unknown): value is ModerationItem {
  if (!value || typeof value !== "object") {
    return false;
  }

  const item = value as Partial<ModerationItem>;
  return Boolean(item.id && item.category && item.title && item.reason && item.reportedBy && item.reportedAt && item.severity && item.status && item.target);
}

function filterVisibleLocalModerationItems(items: ModerationItem[]): ModerationItem[] {
  return items.filter((item) => !isLocalQaArtifactText(
    item.id,
    item.title,
    item.reason,
    item.reportedBy,
    item.target,
  ));
}

function getModerationDedupeKey(item: ModerationItem) {
  return [
    item.category,
    item.target,
    item.title.trim().toLowerCase(),
    item.reason.trim().toLowerCase(),
    item.reportedBy.trim().toLowerCase(),
  ].join("|");
}

export function dedupeLocalModerationItems(items: ModerationItem[]): ModerationItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = getModerationDedupeKey(item);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

async function readStoredLocalModerationItems(): Promise<ModerationItem[] | null> {
  const rawValue = await AsyncStorage.getItem(LOCAL_MODERATION_STORAGE_KEY);
  if (!rawValue) {
    return null;
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed) && parsed.every(isModerationItem)) {
      return parsed;
    }
  } catch {
    return null;
  }

  return null;
}

export async function fetchLocalModerationItems(): Promise<ModerationItem[]> {
  const storedItems = await readStoredLocalModerationItems();
  if (!storedItems) {
    return dedupeLocalModerationItems(mockModerationQueue);
  }

  return dedupeLocalModerationItems(filterVisibleLocalModerationItems(storedItems));
}

export async function fetchLocalModerationItemsForWrite(): Promise<ModerationItem[]> {
  const storedItems = await readStoredLocalModerationItems();
  if (storedItems) {
    return storedItems;
  }

  return mockModerationQueue;
}

export async function saveLocalModerationItems(items: ModerationItem[]) {
  await AsyncStorage.setItem(LOCAL_MODERATION_STORAGE_KEY, JSON.stringify(dedupeLocalModerationItems(items)));
}

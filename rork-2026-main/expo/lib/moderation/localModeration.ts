import AsyncStorage from "@react-native-async-storage/async-storage";
import { mockModerationQueue, type ModerationItem } from "@/mocks/moderation";

const LOCAL_MODERATION_STORAGE_KEY = "kurdlove_local_moderation_queue";

function isModerationItem(value: unknown): value is ModerationItem {
  if (!value || typeof value !== "object") {
    return false;
  }

  const item = value as Partial<ModerationItem>;
  return Boolean(item.id && item.category && item.title && item.reason && item.reportedBy && item.reportedAt && item.severity && item.status && item.target);
}

export async function fetchLocalModerationItems(): Promise<ModerationItem[]> {
  const rawValue = await AsyncStorage.getItem(LOCAL_MODERATION_STORAGE_KEY);
  if (!rawValue) {
    return mockModerationQueue;
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed) && parsed.every(isModerationItem)) {
      return parsed;
    }
  } catch {
    return mockModerationQueue;
  }

  return mockModerationQueue;
}

export async function saveLocalModerationItems(items: ModerationItem[]) {
  await AsyncStorage.setItem(LOCAL_MODERATION_STORAGE_KEY, JSON.stringify(items));
}

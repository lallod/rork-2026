import AsyncStorage from "@react-native-async-storage/async-storage";
import { mockMessageRequests, type MockMessageRequest } from "@/mocks/messageRequests";

const LOCAL_MESSAGE_REQUESTS_STORAGE_KEY = "kurdlove_local_message_requests";

function isMockMessageRequest(value: unknown): value is MockMessageRequest {
  if (!value || typeof value !== "object") {
    return false;
  }

  const item = value as Partial<MockMessageRequest>;
  return Boolean(item.id && item.requesterId && item.name && item.avatar && item.message && item.time);
}

export async function fetchLocalMessageRequests(): Promise<MockMessageRequest[]> {
  const rawValue = await AsyncStorage.getItem(LOCAL_MESSAGE_REQUESTS_STORAGE_KEY);
  if (!rawValue) {
    return mockMessageRequests;
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed) && parsed.every(isMockMessageRequest)) {
      return parsed;
    }
  } catch {
    return mockMessageRequests;
  }

  return mockMessageRequests;
}

export async function saveLocalMessageRequests(requests: MockMessageRequest[]) {
  await AsyncStorage.setItem(LOCAL_MESSAGE_REQUESTS_STORAGE_KEY, JSON.stringify(requests));
}

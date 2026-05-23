import AsyncStorage from "@react-native-async-storage/async-storage";
import { mockMessageRequests, type MockMessageRequest } from "@/mocks/messageRequests";

const LOCAL_MESSAGE_REQUESTS_STORAGE_KEY = "kurdlove_local_message_requests";

type StoredMessageRequest = MockMessageRequest & { recipientId?: string };

function isMockMessageRequest(value: unknown): value is StoredMessageRequest {
  if (!value || typeof value !== "object") {
    return false;
  }

  const item = value as Partial<StoredMessageRequest>;
  return Boolean(
    item.id
    && item.requesterId
    && item.name
    && item.avatar
    && item.message
    && item.time
    && (typeof item.recipientId === "undefined" || typeof item.recipientId === "string")
  );
}

function seedRequestsForUser(userId: string): StoredMessageRequest[] {
  return mockMessageRequests.map((request) => ({ ...request, recipientId: userId }));
}

async function readStoredMessageRequests(): Promise<StoredMessageRequest[]> {
  const rawValue = await AsyncStorage.getItem(LOCAL_MESSAGE_REQUESTS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed) && parsed.every(isMockMessageRequest)) {
      return parsed;
    }
  } catch {
    return [];
  }

  return [];
}

async function saveStoredMessageRequests(requests: StoredMessageRequest[]) {
  await AsyncStorage.setItem(LOCAL_MESSAGE_REQUESTS_STORAGE_KEY, JSON.stringify(requests));
}

export async function fetchLocalMessageRequests(userId: string): Promise<MockMessageRequest[]> {
  const requests = await readStoredMessageRequests();
  const userRequests = requests.filter((request) => request.recipientId === userId);
  if (userRequests.length > 0) {
    return userRequests.map(({ recipientId: _recipientId, ...request }) => request);
  }

  const seededRequests = seedRequestsForUser(userId);
  await saveStoredMessageRequests([...requests, ...seededRequests]);
  return seededRequests.map(({ recipientId: _recipientId, ...request }) => request);
}

export async function saveLocalMessageRequests(userId: string, requests: MockMessageRequest[]) {
  const storedRequests = await readStoredMessageRequests();
  const nextRequests = [
    ...storedRequests.filter((request) => request.recipientId !== userId),
    ...requests.map((request) => ({ ...request, recipientId: userId })),
  ];
  await saveStoredMessageRequests(nextRequests);
}

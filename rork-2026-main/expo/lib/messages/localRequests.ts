import AsyncStorage from "@react-native-async-storage/async-storage";
import { mockMessageRequests, type MockMessageRequest } from "@/mocks/messageRequests";

const LOCAL_MESSAGE_REQUESTS_STORAGE_KEY = "kurdlove_local_message_requests";

type StoredMessageRequest = MockMessageRequest & { recipientId?: string };

interface StoredMessageRequestState {
  requests: StoredMessageRequest[];
  seededRecipientIds: string[];
}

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

function normalizeStoredState(value: unknown): StoredMessageRequestState {
  if (Array.isArray(value) && value.every(isMockMessageRequest)) {
    const seededRecipientIds = Array.from(new Set(value.map((request) => request.recipientId).filter((recipientId): recipientId is string => Boolean(recipientId))));
    return { requests: value, seededRecipientIds };
  }

  if (!value || typeof value !== "object") {
    return { requests: [], seededRecipientIds: [] };
  }

  const state = value as Partial<StoredMessageRequestState>;
  return {
    requests: Array.isArray(state.requests) ? state.requests.filter(isMockMessageRequest) : [],
    seededRecipientIds: Array.isArray(state.seededRecipientIds)
      ? state.seededRecipientIds.filter((recipientId): recipientId is string => typeof recipientId === "string")
      : [],
  };
}

async function readStoredMessageRequestState(): Promise<StoredMessageRequestState> {
  const rawValue = await AsyncStorage.getItem(LOCAL_MESSAGE_REQUESTS_STORAGE_KEY);
  if (!rawValue) {
    return { requests: [], seededRecipientIds: [] };
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    return normalizeStoredState(parsed);
  } catch {
    return { requests: [], seededRecipientIds: [] };
  }
}

async function saveStoredMessageRequestState(state: StoredMessageRequestState) {
  await AsyncStorage.setItem(LOCAL_MESSAGE_REQUESTS_STORAGE_KEY, JSON.stringify({
    requests: state.requests,
    seededRecipientIds: Array.from(new Set(state.seededRecipientIds)),
  }));
}

export async function fetchLocalMessageRequests(userId: string): Promise<MockMessageRequest[]> {
  const state = await readStoredMessageRequestState();
  const requests = state.requests;
  const userRequests = requests.filter((request) => request.recipientId === userId);
  if (userRequests.length > 0 || state.seededRecipientIds.includes(userId)) {
    return userRequests.map(({ recipientId: _recipientId, ...request }) => request);
  }

  const seededRequests = seedRequestsForUser(userId);
  await saveStoredMessageRequestState({
    requests: [...requests, ...seededRequests],
    seededRecipientIds: [...state.seededRecipientIds, userId],
  });
  return seededRequests.map(({ recipientId: _recipientId, ...request }) => request);
}

export async function saveLocalMessageRequests(userId: string, requests: MockMessageRequest[]) {
  const state = await readStoredMessageRequestState();
  const nextRequests = [
    ...state.requests.filter((request) => request.recipientId !== userId),
    ...requests.map((request) => ({ ...request, recipientId: userId })),
  ];
  await saveStoredMessageRequestState({
    requests: nextRequests,
    seededRecipientIds: [...state.seededRecipientIds, userId],
  });
}

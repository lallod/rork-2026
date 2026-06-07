import AsyncStorage from "@react-native-async-storage/async-storage";

export type PushRegistrationStatus = "registered" | "denied" | "unavailable" | "error";

export type PushRegistrationState = {
  status: PushRegistrationStatus;
  token?: string;
  message: string;
  updatedAt: string;
};

type RegisterPushOptions = {
  registerDevice?: boolean;
};

const PUSH_REGISTRATION_STORAGE_KEY = "kurdlove_push_registration";
const WEB_PUSH_UNAVAILABLE_MESSAGE = "Push notifications require a native iOS or Android build. Web can keep in-app notifications only.";

function buildState(status: PushRegistrationStatus, message: string, token?: string): PushRegistrationState {
  return {
    status,
    token,
    message,
    updatedAt: new Date().toISOString(),
  };
}

function getStorageKey(userId: string) {
  return `${PUSH_REGISTRATION_STORAGE_KEY}:${userId}`;
}

export function getPushTokenPreview(token?: string) {
  if (!token) {
    return "No device token";
  }

  return token.length > 24 ? `${token.slice(0, 16)}...${token.slice(-6)}` : token;
}

export async function fetchStoredPushRegistration(userId: string): Promise<PushRegistrationState | null> {
  const rawValue = await AsyncStorage.getItem(getStorageKey(userId));
  if (!rawValue) {
    return null;
  }

  try {
    const parsed = JSON.parse(rawValue) as Partial<PushRegistrationState>;
    if (
      parsed
      && (parsed.status === "registered" || parsed.status === "denied" || parsed.status === "unavailable" || parsed.status === "error")
      && typeof parsed.message === "string"
      && typeof parsed.updatedAt === "string"
    ) {
      return {
        status: parsed.status,
        token: typeof parsed.token === "string" ? parsed.token : undefined,
        message: parsed.message,
        updatedAt: parsed.updatedAt,
      };
    }
  } catch {
    // Ignore broken local data and return a clean state.
  }

  return null;
}

export async function savePushRegistration(userId: string, state: PushRegistrationState) {
  await AsyncStorage.setItem(getStorageKey(userId), JSON.stringify(state));
}

export async function clearStoredPushRegistration(userId: string) {
  await AsyncStorage.removeItem(getStorageKey(userId));
}

export async function registerForPushNotifications(userId: string, _options: RegisterPushOptions = {}): Promise<PushRegistrationState> {
  const state = buildState("unavailable", WEB_PUSH_UNAVAILABLE_MESSAGE);
  await savePushRegistration(userId, state);
  return state;
}

export async function sendLocalPushTest(userId: string): Promise<PushRegistrationState> {
  return await fetchStoredPushRegistration(userId)
    ?? buildState("unavailable", "Local notification previews require a native iOS or Android build.");
}

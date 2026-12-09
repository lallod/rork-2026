import AsyncStorage from "@react-native-async-storage/async-storage";
import { capturePushStorageScope, type PushStorageOptions } from "@/lib/notifications/pushStorageScope";

import { assertPushRegistrationWritable, readPushRegistration, unresolvedPushRegistration, type PushRegistrationState, type PushRegistrationStatus } from "@/lib/notifications/pushRegistrationStorage";
export type { PushRegistrationState, PushRegistrationStatus } from "@/lib/notifications/pushRegistrationStorage";
export { unresolvedPushRegistration } from "@/lib/notifications/pushRegistrationStorage";

export async function retryPendingPushRemoval(_userId: string) {
  return false;
}

type RegisterPushOptions = {
  registerDevice?: boolean;
};

const WEB_PUSH_UNAVAILABLE_MESSAGE = "Push notifications require a native iOS or Android build. Web can keep in-app notifications only.";
let writes: Promise<unknown> = Promise.resolve();
const versions = new Map<string, number>();

function withWrite<T>(operation: () => Promise<T>): Promise<T> {
  const pending = writes.then(operation);
  writes = pending.catch(() => undefined);
  return pending;
}

function buildState(status: PushRegistrationStatus, message: string, token?: string): PushRegistrationState {
  return {
    status,
    token,
    message,
    updatedAt: new Date().toISOString(),
  };
}

export function getPushTokenPreview(token?: string) {
  if (!token) {
    return "No device token";
  }

  return token.length > 24 ? `${token.slice(0, 16)}...${token.slice(-6)}` : token;
}

export async function fetchStoredPushRegistration(userId: string, options: PushStorageOptions = {}): Promise<PushRegistrationState | null> {
  const scope = capturePushStorageScope(userId, options, "web");
  return readPushRegistration(scope);
}

export async function savePushRegistration(userId: string, state: PushRegistrationState, assertCurrent?: () => Promise<void>, options: PushStorageOptions = {}) {
  const scope = capturePushStorageScope(userId, options, "web");
  const version = versions.get(scope.identity) ?? 0;
  const check = () => {
    scope.assertCurrent();
    if (version !== (versions.get(scope.identity) ?? 0)) throw new Error("Could not update notification setting");
  };
  await withWrite(async () => {
    const key = await scope.key("registration");
    await assertCurrent?.();
    check();
    const raw = JSON.stringify(state);
    await assertPushRegistrationWritable(scope);
    await assertCurrent?.();
    check();
    await AsyncStorage.setItem(key, raw);
    if (await AsyncStorage.getItem(key) !== raw) throw new Error("Could not update notification setting");
    await assertCurrent?.();
    check();
  });
}

export async function clearStoredPushRegistration(userId: string, options: PushStorageOptions = {}) {
  const scope = capturePushStorageScope(userId, options, "web");
  versions.set(scope.identity, (versions.get(scope.identity) ?? 0) + 1);
  await withWrite(async () => {
    const key = await scope.key("registration");
    scope.assertCurrent();
    await assertPushRegistrationWritable(scope);
    scope.assertCurrent();
    await AsyncStorage.removeItem(key);
    if (await AsyncStorage.getItem(key) !== null) throw new Error("Could not update notification setting");
    scope.assertCurrent();
  });
}

export async function unregisterForPushNotifications(userId: string, options: RegisterPushOptions = {}) {
  await clearStoredPushRegistration(userId, options);
}

export async function registerForPushNotifications(userId: string, options: RegisterPushOptions = {}): Promise<PushRegistrationState> {
  try {
    const stored = await fetchStoredPushRegistration(userId, options);
    if (stored?.status === "unresolved") return stored;
  } catch {
    return unresolvedPushRegistration();
  }
  const state = buildState("unavailable", WEB_PUSH_UNAVAILABLE_MESSAGE);
  await savePushRegistration(userId, state, undefined, options);
  return state;
}

export async function sendLocalPushTest(userId: string, options: RegisterPushOptions = {}): Promise<PushRegistrationState> {
  return await fetchStoredPushRegistration(userId, options)
    ?? buildState("unavailable", "Local notification previews require a native iOS or Android build.");
}

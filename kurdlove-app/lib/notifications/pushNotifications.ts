import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { capturePushApiAccount, registerLivePushDevice, removeLivePushDevice } from "@/lib/api/push";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { requirePushAccount } from "@/lib/notifications/pushAccount";
import { configurePushPresentation } from "@/lib/notifications/pushPresentation";
import { capturePushStorageScope, type PushStorageOptions, type PushStorageScope } from "@/lib/notifications/pushStorageScope";

import { assertPushRegistrationWritable, isPushInstallationId, readPushRegistration, unresolvedPushRegistration, type PushRegistrationState, type PushRegistrationStatus } from "@/lib/notifications/pushRegistrationStorage";
export type { PushRegistrationState, PushRegistrationStatus } from "@/lib/notifications/pushRegistrationStorage";
export { unresolvedPushRegistration } from "@/lib/notifications/pushRegistrationStorage";

type RegisterPushOptions = {
  registerDevice?: boolean;
  requestPermission?: boolean;
};

const LEGACY_PUSH_INSTALLATION_STORAGE_KEY = "kurdlove_push_installation_id";
const PUSH_INSTALLATION_STORAGE_KEY = "kurdlove.push.installation.v2";
const installationKeyOptions = {
  keychainService: "kurdlove.push.installation.v2",
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

type NotificationsModule = typeof import("expo-notifications");

let notificationHandlerConfigured = false;
let installationPromise: Promise<string> | undefined;
let deviceOperations: Promise<unknown> = Promise.resolve();
let storageWrites: Promise<unknown> = Promise.resolve();
const registrationVersions = new Map<string, number>();

function withDeviceOperation<T>(operation: () => Promise<T>): Promise<T> {
  const pending = deviceOperations.then(operation);
  deviceOperations = pending.catch(() => undefined);
  return pending;
}

function withStorageWrite<T>(operation: () => Promise<T>): Promise<T> {
  const pending = storageWrites.then(operation);
  storageWrites = pending.catch(() => undefined);
  return pending;
}

function registrationGuard(scope: PushStorageScope) {
  const version = registrationVersions.get(scope.identity) ?? 0;
  let apiAccount: ReturnType<typeof capturePushApiAccount> | undefined;
  return async () => {
    const checkVersion = () => {
      scope.assertCurrent();
      if (version !== (registrationVersions.get(scope.identity) ?? 0)) {
        throw new Error("Could not update notification setting");
      }
    };
    checkVersion();
    if (scope.registerDevice) {
      if (isSupabaseAuthEnabled()) await requirePushAccount(scope.userId);
      else {
        apiAccount ??= capturePushApiAccount(scope.userId);
        (await apiAccount).assertCurrent();
      }
    }
    checkVersion();
  };
}

async function getNotificationsModule(): Promise<NotificationsModule | null> {
  if (Platform.OS === "web") {
    return null;
  }

  return import("expo-notifications");
}

async function configureNotificationHandler(Notifications: NotificationsModule) {
  if (notificationHandlerConfigured) {
    return;
  }

  configurePushPresentation(Notifications);
  notificationHandlerConfigured = true;
}

function buildState(status: PushRegistrationStatus, message: string, token?: string): PushRegistrationState {
  return {
    status,
    token,
    message,
    updatedAt: new Date().toISOString(),
  };
}

function installationStorageError() {
  return new Error("Could not update notification setting");
}

function isInstallationId(value: unknown): value is string {
  return isPushInstallationId(value);
}

function parseInstallation(raw: string): string {
  if (raw.length > 128) throw installationStorageError();
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw installationStorageError();
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== 2 || record.version !== 2 || !isInstallationId(record.id)) throw installationStorageError();
  if (raw !== JSON.stringify({ version: 2, id: record.id })) throw installationStorageError();
  return record.id;
}

async function restoreInstallationId() {
  if (!await SecureStore.isAvailableAsync()) throw installationStorageError();
  const stored = await SecureStore.getItemAsync(PUSH_INSTALLATION_STORAGE_KEY, installationKeyOptions);
  const current = stored === null ? null : parseInstallation(stored);
  // The legacy value identifies this app/device, not an account or a login credential.
  const legacy = await SecureStore.getItemAsync(LEGACY_PUSH_INSTALLATION_STORAGE_KEY);
  if (legacy !== null && !isInstallationId(legacy)) throw installationStorageError();
  if (current && legacy !== null && current !== legacy) throw installationStorageError();
  const id = current ?? legacy ?? Crypto.randomUUID();
  if (!isInstallationId(id)) throw installationStorageError();
  const record = stored ?? JSON.stringify({ version: 2, id });
  if (stored === null) {
    await SecureStore.setItemAsync(PUSH_INSTALLATION_STORAGE_KEY, record, installationKeyOptions);
  }
  if (await SecureStore.getItemAsync(PUSH_INSTALLATION_STORAGE_KEY, installationKeyOptions) !== record) throw installationStorageError();
  if (await SecureStore.getItemAsync(LEGACY_PUSH_INSTALLATION_STORAGE_KEY) !== legacy) throw installationStorageError();
  if (legacy !== null) {
    // A new service is required: updating an existing iOS value does not update its accessibility.
    await SecureStore.deleteItemAsync(LEGACY_PUSH_INSTALLATION_STORAGE_KEY);
    if (await SecureStore.getItemAsync(LEGACY_PUSH_INSTALLATION_STORAGE_KEY) !== null) throw installationStorageError();
  }
  if (await SecureStore.getItemAsync(PUSH_INSTALLATION_STORAGE_KEY, installationKeyOptions) !== record) throw installationStorageError();
  return id;
}

function getInstallationId() {
  if (!installationPromise) {
    installationPromise = restoreInstallationId()
      .catch(() => { throw installationStorageError(); })
      .finally(() => { installationPromise = undefined; });
  }
  return installationPromise;
}

export function getPushTokenPreview(token?: string) {
  if (!token) {
    return "No device token";
  }

  return token.length > 24 ? `${token.slice(0, 16)}...${token.slice(-6)}` : token;
}

const readRegistration = readPushRegistration;

export async function fetchStoredPushRegistration(userId: string, options: PushStorageOptions = {}) {
  return readRegistration(capturePushStorageScope(userId, options));
}

async function writeRegistration(scope: PushStorageScope, state: PushRegistrationState, assertCurrent?: () => Promise<void>) {
  await withStorageWrite(async () => {
    const key = await scope.key("registration");
    await assertCurrent?.();
    const raw = JSON.stringify(state);
    scope.assertCurrent();
    await assertPushRegistrationWritable(scope);
    await assertCurrent?.();
    await AsyncStorage.setItem(key, raw);
    if (await AsyncStorage.getItem(key) !== raw) throw installationStorageError();
    scope.assertCurrent();
    await assertCurrent?.();
  });
}

export async function savePushRegistration(userId: string, state: PushRegistrationState, assertCurrent?: () => Promise<void>, options: PushStorageOptions = {}) {
  return writeRegistration(capturePushStorageScope(userId, options), state, assertCurrent);
}

export async function clearStoredPushRegistration(userId: string, options: PushStorageOptions = {}) {
  const scope = capturePushStorageScope(userId, options);
  // Invalidate pending permission/token work immediately, without waiting for it.
  registrationVersions.set(scope.identity, (registrationVersions.get(scope.identity) ?? 0) + 1);
  await withStorageWrite(async () => {
    const key = await scope.key("registration");
    scope.assertCurrent();
    await assertPushRegistrationWritable(scope);
    await AsyncStorage.removeItem(key);
    if (await AsyncStorage.getItem(key) !== null) throw installationStorageError();
    scope.assertCurrent();
  });
}

async function readPendingRemoval(scope: PushStorageScope) {
  const id = await AsyncStorage.getItem(await scope.key("removal"));
  scope.assertCurrent();
  if (id !== null && !isInstallationId(id)) throw installationStorageError();
  return id;
}

async function finishPushRemoval(scope: PushStorageScope, assertCurrent: () => Promise<void>, installationId?: string) {
  await withStorageWrite(async () => {
    const key = await scope.key("registration");
    const removalKey = await scope.key("removal");
    await assertCurrent();
    if (installationId && await readPendingRemoval(scope) !== installationId) throw installationStorageError();
    await assertPushRegistrationWritable(scope);
    const raw = JSON.stringify(buildState("denied", "Push is off until this device grants notification permission."));
    await assertCurrent();
    await AsyncStorage.setItem(key, raw);
    if (await AsyncStorage.getItem(key) !== raw) throw installationStorageError();
    await assertCurrent();
    if (installationId) {
      if (await readPendingRemoval(scope) !== installationId) throw installationStorageError();
      await assertCurrent();
      await AsyncStorage.removeItem(removalKey);
      if (await AsyncStorage.getItem(removalKey) !== null) throw installationStorageError();
    }
    await assertCurrent();
  });
}

async function removeRegisteredPushDevice(scope: PushStorageScope, token: string | undefined, installationId: string | undefined, assertCurrent: () => Promise<void>) {
  if (!scope.projectId) throw installationStorageError();
  await assertPushRegistrationWritable(scope);
  if (installationId) await withStorageWrite(async () => {
    const key = await scope.key("removal");
    await assertCurrent();
    const pending = await readPendingRemoval(scope);
    if (pending !== null && pending !== installationId) throw installationStorageError();
    // Only the installation ID survives logout, never a session credential.
    await assertCurrent();
    await AsyncStorage.setItem(key, installationId);
    if (await AsyncStorage.getItem(key) !== installationId) throw installationStorageError();
  });
  await assertCurrent();
  await removeLivePushDevice(token, installationId, scope.userId);
  await finishPushRemoval(scope, assertCurrent, installationId);
}

export async function retryPendingPushRemoval(userId: string) {
  const scope = capturePushStorageScope(userId);
  const assertCurrent = registrationGuard(scope);
  return withDeviceOperation(async () => {
    await assertCurrent();
    const installationId = await readPendingRemoval(scope);
    if (installationId === null) return false;
    await removeRegisteredPushDevice(scope, undefined, installationId, assertCurrent);
    return true;
  });
}

export async function unregisterForPushNotifications(userId: string, options: RegisterPushOptions = {}) {
  const scope = capturePushStorageScope(userId, options);
  registrationVersions.set(scope.identity, (registrationVersions.get(scope.identity) ?? 0) + 1);
  const assertCurrent = registrationGuard(scope);
  await withDeviceOperation(async () => {
    await assertCurrent();
    const stored = await readRegistration(scope);
    await assertPushRegistrationWritable(scope);
    const installationId = Platform.OS === "web" ? undefined : await getInstallationId();
    await assertCurrent();
    if (scope.registerDevice) {
      await removeRegisteredPushDevice(scope, stored?.token, installationId, assertCurrent);
    } else {
      await finishPushRemoval(scope, assertCurrent);
    }
  });
}

export async function registerForPushNotifications(userId: string, options: RegisterPushOptions = {}): Promise<PushRegistrationState> {
  const scope = capturePushStorageScope(userId, options);
  const requestPermission = options.requestPermission !== false;
  const assertCurrent = registrationGuard(scope);
  const saveState = async (state: PushRegistrationState) => {
    await writeRegistration(scope, state, assertCurrent);
    await assertCurrent();
    return state;
  };
  try {
    const stored = await readRegistration(scope);
    await assertCurrent();
    if (stored?.status === "unresolved") return stored;
  } catch {
    return unresolvedPushRegistration();
  }
  if (Platform.OS === "web") {
    const state = buildState("unavailable", "Push notifications require a native iOS or Android build. Web can keep in-app notifications only.");
    return saveState(state);
  }

  try {
    await assertCurrent();
    const Notifications = await getNotificationsModule();
    if (!Notifications) {
      const state = buildState("unavailable", "Push notifications require a native iOS or Android build. Web can keep in-app notifications only.");
      return await saveState(state);
    }
    await configureNotificationHandler(Notifications);

    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", {
        name: "KurdLove",
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#6B1F6B",
      });
    }

    const existingPermissions = await Notifications.getPermissionsAsync();
    await assertCurrent();
    const permissions = existingPermissions.granted || !requestPermission
      ? existingPermissions
      : await Notifications.requestPermissionsAsync();
    await assertCurrent();

    if (!permissions.granted) {
      const stored = await readRegistration(scope);
      const installationId = await getInstallationId();
      if (scope.registerDevice) {
        await withDeviceOperation(async () => {
          await assertCurrent();
          await removeRegisteredPushDevice(scope, stored?.token, installationId, assertCurrent);
        });
      }
      const state = buildState("denied", "Push permission was not granted. Enable notifications in system settings to receive alerts.");
      return await saveState(state);
    }

    const projectId = scope.projectId;
    if (!projectId) {
      const state = buildState("unavailable", "Push notifications need an EAS project ID in app.json before native release builds can register this device.");
      return await saveState(state);
    }

    const tokenResult = await Notifications.getExpoPushTokenAsync({ projectId });
    await assertCurrent();
    const installationId = await getInstallationId();
    const permissionStatus = permissions.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
      ? "provisional"
      : "granted";
    const state = buildState(
      "registered",
      !scope.registerDevice
        ? "Push notifications are enabled locally on this device."
        : "Push notifications are enabled on this device.",
      tokenResult.data
    );
    return await withDeviceOperation(async () => {
      await assertCurrent();
      await assertPushRegistrationWritable(scope);
      const pendingRemoval = scope.registerDevice ? await readPendingRemoval(scope) : null;
      if (pendingRemoval !== null && pendingRemoval !== installationId) throw installationStorageError();
      await assertCurrent();
      if (scope.registerDevice) {
        await registerLivePushDevice({
          token: tokenResult.data,
          platform: Platform.OS,
          deviceName: Constants.deviceName ?? undefined,
          installationId,
          appVersion: Constants.expoConfig?.version,
          projectId,
          permissionStatus,
        }, userId);
      }
      const saved = await saveState(state);
      if (scope.registerDevice) await withStorageWrite(async () => {
        const key = await scope.key("removal");
        await assertCurrent();
        if (await readPendingRemoval(scope) !== pendingRemoval) throw installationStorageError();
        if (pendingRemoval !== null) {
          await assertCurrent();
          await AsyncStorage.removeItem(key);
          if (await AsyncStorage.getItem(key) !== null) throw installationStorageError();
        }
      });
      await assertCurrent();
      return saved;
    });
  } catch {
    const state = buildState("error", "Could not register this device for push notifications. Try again from a native build.");
    await saveState(state).catch(() => undefined);
    return state;
  }
}

export async function sendLocalPushTest(userId: string, options: RegisterPushOptions = {}): Promise<PushRegistrationState> {
  const scope = capturePushStorageScope(userId, options);
  const assertCurrent = registrationGuard(scope);
  await assertCurrent();
  const storedState = await readRegistration(scope);
  if (Platform.OS === "web") {
    return storedState ?? buildState("unavailable", "Local notification previews require a native iOS or Android build.");
  }

  if (storedState?.status !== "registered") {
    return storedState ?? buildState("unavailable", "Enable push notifications before sending a test alert.");
  }

  const Notifications = await getNotificationsModule();
  if (!Notifications) {
    return buildState("unavailable", "Local notification previews require a native iOS or Android build.");
  }
  await configureNotificationHandler(Notifications);
  await assertCurrent();

  await Notifications.scheduleNotificationAsync({
    content: {
      title: "KurdLove",
      body: "Push notifications are ready on this device.",
      sound: true,
      data: { recipientId: userId, localPushTest: true },
    },
    trigger: null,
  });

  return storedState;
}

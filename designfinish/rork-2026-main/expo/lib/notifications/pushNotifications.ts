import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { registerLivePushDevice } from "@/lib/api/push";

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

type NotificationsModule = typeof import("expo-notifications");

let notificationHandlerConfigured = false;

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

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
  notificationHandlerConfigured = true;
}

function getProjectId() {
  return Constants.expoConfig?.extra?.eas?.projectId
    ?? Constants.easConfig?.projectId
    ?? process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
}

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

export async function registerForPushNotifications(userId: string, options: RegisterPushOptions = {}): Promise<PushRegistrationState> {
  if (Platform.OS === "web") {
    const state = buildState("unavailable", "Push notifications require a native iOS or Android build. Web can keep in-app notifications only.");
    await savePushRegistration(userId, state);
    return state;
  }

  try {
    const Notifications = await getNotificationsModule();
    if (!Notifications) {
      const state = buildState("unavailable", "Push notifications require a native iOS or Android build. Web can keep in-app notifications only.");
      await savePushRegistration(userId, state);
      return state;
    }
    await configureNotificationHandler(Notifications);

    const existingPermissions = await Notifications.getPermissionsAsync();
    const permissions = existingPermissions.granted
      ? existingPermissions
      : await Notifications.requestPermissionsAsync();

    if (!permissions.granted) {
      const state = buildState("denied", "Push permission was not granted. Enable notifications in system settings to receive alerts.");
      await savePushRegistration(userId, state);
      return state;
    }

    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", {
        name: "KurdLove",
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#6B1F6B",
      });
    }

    const projectId = getProjectId();
    if (!projectId) {
      const state = buildState("unavailable", "Push notifications need an EAS project ID in app.json before native release builds can register this device.");
      await savePushRegistration(userId, state);
      return state;
    }

    const tokenResult = await Notifications.getExpoPushTokenAsync({ projectId });
    const state = buildState(
      "registered",
      options.registerDevice === false
        ? "Push notifications are enabled locally on this device."
        : "Push notifications are enabled on this device.",
      tokenResult.data
    );
    if (options.registerDevice !== false) {
      await registerLivePushDevice({
        token: tokenResult.data,
        platform: Platform.OS,
        deviceName: Constants.deviceName ?? undefined,
      });
    }
    await savePushRegistration(userId, state);
    return state;
  } catch {
    const state = buildState("error", "Could not register this device for push notifications. Try again from a native build.");
    await savePushRegistration(userId, state);
    return state;
  }
}

export async function sendLocalPushTest(userId: string): Promise<PushRegistrationState> {
  const storedState = await fetchStoredPushRegistration(userId);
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

  await Notifications.scheduleNotificationAsync({
    content: {
      title: "KurdLove",
      body: "Push notifications are ready on this device.",
      sound: true,
    },
    trigger: null,
  });

  return storedState;
}

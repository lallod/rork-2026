import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { hasConfiguredApi, registerPushDeviceInApi } from "@/services/api";

export type PushRegistrationStatus = "registered" | "denied" | "unavailable" | "error";

export type PushRegistrationState = {
  status: PushRegistrationStatus;
  token?: string;
  message: string;
  updatedAt: string;
};

const STORAGE_KEY_PREFIX = "kurdlove_mobile_push_registration";

type NotificationsModule = typeof import("expo-notifications");

let notificationHandlerConfigured = false;

function getStorageKey(userId: string) {
  return `${STORAGE_KEY_PREFIX}:${userId}`;
}

function buildState(status: PushRegistrationStatus, message: string, token?: string): PushRegistrationState {
  return {
    status,
    token,
    message,
    updatedAt: new Date().toISOString()
  };
}

function getProjectId() {
  return Constants.expoConfig?.extra?.eas?.projectId
    ?? Constants.easConfig?.projectId
    ?? process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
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

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true
    })
  });
  notificationHandlerConfigured = true;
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
        updatedAt: parsed.updatedAt
      };
    }
  } catch {
    // Ignore invalid local cache and let the caller show a fresh state.
  }

  return null;
}

async function savePushRegistration(userId: string, state: PushRegistrationState) {
  await AsyncStorage.setItem(getStorageKey(userId), JSON.stringify(state));
}

export async function clearStoredPushRegistration(userId: string) {
  await AsyncStorage.removeItem(getStorageKey(userId));
}

export async function registerForPushNotifications(userId: string): Promise<PushRegistrationState> {
  if (Platform.OS === "web") {
    const state = buildState("unavailable", "Push notifications require a native iOS or Android build. Web can keep in-app notifications only.");
    await savePushRegistration(userId, state);
    return state;
  }

  try {
    const Notifications = await getNotificationsModule();
    if (!Notifications) {
      const state = buildState("unavailable", "Push notifications require a native iOS or Android build.");
      await savePushRegistration(userId, state);
      return state;
    }

    await configureNotificationHandler(Notifications);

    const existingPermissions = await Notifications.getPermissionsAsync();
    const permissions = existingPermissions.granted ? existingPermissions : await Notifications.requestPermissionsAsync();
    if (!permissions.granted) {
      const state = buildState("denied", "Push permission was not granted. Enable notifications in system settings.");
      await savePushRegistration(userId, state);
      return state;
    }

    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", {
        name: "KurdLove",
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#6B1F6B"
      });
    }

    const projectId = getProjectId();
    if (!projectId) {
      const state = buildState("unavailable", "Push notifications need an EAS project ID before native devices can register.");
      await savePushRegistration(userId, state);
      return state;
    }

    const tokenResult = await Notifications.getExpoPushTokenAsync({ projectId });
    const token = tokenResult.data;

    let message = "Push notifications are enabled on this device.";
    if (hasConfiguredApi()) {
      try {
        await registerPushDeviceInApi({
          token,
          platform: Platform.OS,
          deviceName: Constants.deviceName ?? undefined
        });
      } catch {
        message = "Push notifications are enabled locally. API device sync failed; sign in with a live API session to sync this device.";
      }
    } else {
      message = "Push notifications are enabled locally. Connect the API to sync this device across sessions.";
    }

    const state = buildState("registered", message, token);
    await savePushRegistration(userId, state);
    return state;
  } catch {
    const state = buildState("error", "Could not register this device for push notifications. Try again from a native build with an API session.");
    await savePushRegistration(userId, state);
    return state;
  }
}

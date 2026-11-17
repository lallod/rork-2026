import { fetchLiveNotificationDestination, markLiveNotificationRead } from "@/lib/api/notifications";
import { notificationIdFromData, openNotificationDestination } from "@/lib/notifications/navigation";
import { fetchStoredPushRegistration, registerForPushNotifications, retryPendingPushRemoval } from "@/lib/notifications/pushNotifications";
import { capturePushRecipient } from "@/lib/notifications/pushRecipient";
import { configurePushPresentation } from "@/lib/notifications/pushPresentation";
import { AppState } from "react-native";

type NotificationsModule = typeof import("expo-notifications");
type NotificationResponse = import("expo-notifications").NotificationResponse;

function responseKey(response: NotificationResponse) {
  const identifier = response?.notification?.request?.identifier;
  const action = response?.actionIdentifier;
  if (typeof identifier !== "string" || !identifier || identifier.length > 256
    || typeof action !== "string" || !action || action.length > 256) return null;
  return JSON.stringify([identifier, action]);
}

export async function startPushNotificationRuntime(expectedUserId: string) {
  const Notifications: NotificationsModule = await import("expo-notifications");
  let stopped = false;
  const responses = new Map<string, Promise<boolean>>();
  const accounts = new Set<Awaited<ReturnType<typeof capturePushRecipient>>>();
  configurePushPresentation(Notifications);

  async function openResponse(response: NotificationResponse) {
    if (stopped) return false;
    const data = response?.notification?.request?.content?.data;
    if (!data || typeof data !== "object" || Array.isArray(data) || data.recipientId !== expectedUserId) return false;
    const notificationId = notificationIdFromData(data);
    if (!notificationId) return false;
    const account = await capturePushRecipient(expectedUserId);
    accounts.add(account);
    try {
      if (stopped) return false;
      account.assertCurrent();
      const destination = await fetchLiveNotificationDestination(notificationId, expectedUserId);
      await account.checkCurrent();
      if (!destination || stopped) return false;
      await markLiveNotificationRead(notificationId, expectedUserId);
      await account.checkCurrent();
      if (stopped) return false;
      account.assertCurrent();
      openNotificationDestination(destination);
      return true;
    } finally {
      account.dispose();
      accounts.delete(account);
    }
  }

  function handleResponse(response: NotificationResponse) {
    const key = responseKey(response);
    if (stopped || !key) return Promise.resolve(false);
    const existing = responses.get(key);
    if (existing) return existing;
    const task = openResponse(response).catch(() => false).then(async (opened) => {
      if (opened && !stopped) {
        try {
          const latest = await Notifications.getLastNotificationResponseAsync();
          // Do not clear a newer response that arrived during ownership/read I/O.
          if (!stopped && latest && responseKey(latest) === key) {
            await Notifications.clearLastNotificationResponseAsync();
          }
        } catch {
          // A native cache failure must not turn successful navigation into a retry.
        }
      }
      return opened;
    });
    responses.set(key, task);
    void task.then((opened) => {
      if (!opened) responses.delete(key);
      // Keep duplicate protection bounded during long-running sessions.
      if (responses.size > 256) responses.delete(responses.keys().next().value!);
    });
    return task;
  }

  const responseSubscription = Notifications.addNotificationResponseReceivedListener((response) => {
    void handleResponse(response);
  });
  async function resumeResponse() {
    const initialResponse = await Notifications.getLastNotificationResponseAsync();
    if (initialResponse) await handleResponse(initialResponse);
  }

  async function restoreRegistration() {
    if (stopped) return;
    const account = await capturePushRecipient(expectedUserId);
    accounts.add(account);
    try {
      if (stopped) return;
      account.assertCurrent();
      await retryPendingPushRemoval(expectedUserId);
      await account.checkCurrent();
      if (stopped) return;
      const stored = await fetchStoredPushRegistration(expectedUserId);
      await account.checkCurrent();
      if (!stopped && stored?.status === "registered") {
        account.assertCurrent();
        await registerForPushNotifications(expectedUserId, { requestPermission: false });
      }
    } finally {
      account.dispose();
      accounts.delete(account);
    }
  }

  let resumeTask: Promise<unknown> | undefined;
  function resume() {
    if (stopped || resumeTask) return;
    // Startup/resume I/O must not delay returning the cleanup function.
    resumeTask = Promise.all([resumeResponse().catch(() => undefined), restoreRegistration().catch(() => undefined)])
      .finally(() => { resumeTask = undefined; });
  }
  const appStateSubscription = AppState.addEventListener("change", (state) => { if (state === "active") resume(); });
  resume();

  return () => {
    if (stopped) return;
    stopped = true;
    responseSubscription.remove();
    appStateSubscription.remove();
    for (const account of accounts) account.dispose();
    accounts.clear();
    responses.clear();
  };
}

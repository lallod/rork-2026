import { env } from "./env.js";

const EXPO_PUSH_ENDPOINT = "https://exp.host/--/api/v2/push/send";
const EXPO_PUSH_CHUNK_SIZE = 100;
const EXPO_PUSH_REQUEST_TIMEOUT_MS = 10_000;

type PushDeviceTarget = {
  token: string;
};

type PushNotificationPayload = {
  title: string;
  body: string;
  type?: string | null;
  entityType?: string | null;
  entityId?: string | null;
};

type ExpoPushMessage = {
  to: string;
  sound: "default";
  title: string;
  body: string;
  data: Record<string, string>;
};

function chunkMessages(messages: ExpoPushMessage[]) {
  const chunks: ExpoPushMessage[][] = [];
  for (let index = 0; index < messages.length; index += EXPO_PUSH_CHUNK_SIZE) {
    chunks.push(messages.slice(index, index + EXPO_PUSH_CHUNK_SIZE));
  }
  return chunks;
}

function toPushData(notification: PushNotificationPayload) {
  const data: Record<string, string> = {};
  if (notification.type) data.type = String(notification.type).toLowerCase();
  if (notification.entityType) data.entityType = String(notification.entityType).toLowerCase();
  if (notification.entityId) data.entityId = notification.entityId;
  return data;
}

export async function sendExpoPushNotifications(devices: PushDeviceTarget[], notification: PushNotificationPayload) {
  const uniqueTokens = Array.from(new Set(devices.map((device) => device.token).filter(Boolean)));
  if (uniqueTokens.length === 0 || !env.expoPushDeliveryEnabled) {
    return { sent: 0, skipped: uniqueTokens.length };
  }

  const messages = uniqueTokens.map((token): ExpoPushMessage => ({
    to: token,
    sound: "default",
    title: notification.title,
    body: notification.body,
    data: toPushData(notification),
  }));
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Accept-Encoding": "gzip, deflate",
    "Content-Type": "application/json",
  };
  if (env.expoPushAccessToken) {
    headers.Authorization = `Bearer ${env.expoPushAccessToken}`;
  }

  let sent = 0;
  for (const chunk of chunkMessages(messages)) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), EXPO_PUSH_REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(EXPO_PUSH_ENDPOINT, {
        method: "POST",
        headers,
        body: JSON.stringify(chunk),
        signal: controller.signal,
      });
      if (response.ok) {
        sent += chunk.length;
      }
    } catch {
      // Push delivery must never break the API mutation that created the notification.
    } finally {
      clearTimeout(timeout);
    }
  }

  return { sent, skipped: uniqueTokens.length - sent };
}

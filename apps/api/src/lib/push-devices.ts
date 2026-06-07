import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const PUSH_DEVICE_STORE_PATH = path.join(process.cwd(), "data", "push-devices.json");

export type PushDeviceRecord = {
  userId: string;
  token: string;
  platform?: string;
  deviceName?: string;
  updatedAt: string;
};

type PushDeviceStore = {
  devices: PushDeviceRecord[];
};

export class PushDeviceError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

function isExpoPushToken(value: string) {
  return /^ExpoPushToken\[[\w-]+\]$/.test(value) || /^ExponentPushToken\[[\w-]+\]$/.test(value);
}

function normalizeOptionalString(value: unknown, maxLength: number) {
  return typeof value === "string" && value.trim()
    ? value.trim().slice(0, maxLength)
    : undefined;
}

export function normalizePushToken(value: unknown) {
  const token = typeof value === "string" ? value.trim() : "";
  if (!token) {
    throw new PushDeviceError("Push token is required");
  }
  if (!isExpoPushToken(token)) {
    throw new PushDeviceError("Push token must be an Expo push token");
  }

  return token;
}

export function normalizePushDeviceInput(input: { userId: string; token: unknown; platform?: unknown; deviceName?: unknown }) {
  return {
    userId: input.userId,
    token: normalizePushToken(input.token),
    platform: normalizeOptionalString(input.platform, 24),
    deviceName: normalizeOptionalString(input.deviceName, 80),
  };
}

async function readStore(): Promise<PushDeviceStore> {
  try {
    const rawValue = await readFile(PUSH_DEVICE_STORE_PATH, "utf8");
    const parsed = JSON.parse(rawValue) as Partial<PushDeviceStore>;
    if (Array.isArray(parsed.devices)) {
      return {
        devices: parsed.devices.filter((device): device is PushDeviceRecord => (
          typeof device?.userId === "string"
          && typeof device.token === "string"
          && typeof device.updatedAt === "string"
        )),
      };
    }
  } catch {
    // Missing or broken local push store starts clean.
  }

  return { devices: [] };
}

async function writeStore(store: PushDeviceStore) {
  await mkdir(path.dirname(PUSH_DEVICE_STORE_PATH), { recursive: true });
  await writeFile(PUSH_DEVICE_STORE_PATH, JSON.stringify(store, null, 2));
}

export async function upsertPushDevice(input: { userId: string; token: string; platform?: unknown; deviceName?: unknown }) {
  const normalizedInput = normalizePushDeviceInput(input);
  const nextDevice: PushDeviceRecord = {
    userId: normalizedInput.userId,
    token: normalizedInput.token,
    platform: normalizedInput.platform,
    deviceName: normalizedInput.deviceName,
    updatedAt: new Date().toISOString(),
  };
  const store = await readStore();
  const devices = store.devices.filter((device) => device.token !== normalizedInput.token);
  devices.unshift(nextDevice);
  await writeStore({ devices });
  return nextDevice;
}

export async function removePushDevice(userId: string, token: string) {
  const normalizedToken = normalizePushToken(token);
  const store = await readStore();
  const nextDevices = store.devices.filter((device) => !(device.userId === userId && device.token === normalizedToken));
  await writeStore({ devices: nextDevices });
  return store.devices.length !== nextDevices.length;
}

export async function removePushDevicesForUser(userId: string) {
  const store = await readStore();
  const nextDevices = store.devices.filter((device) => device.userId !== userId);
  await writeStore({ devices: nextDevices });
  return store.devices.length - nextDevices.length;
}

export async function listPushDevices(userId: string) {
  const store = await readStore();
  return store.devices.filter((device) => device.userId === userId);
}

import AsyncStorage from "@react-native-async-storage/async-storage";
import type { PushStorageScope } from "@/lib/notifications/pushStorageScope";

export type PushRegistrationStatus = "registered" | "denied" | "unavailable" | "error" | "unresolved";
export type PushRegistrationState = {
  status: PushRegistrationStatus;
  token?: string;
  message: string;
  updatedAt: string;
};

const UNRESOLVED_MESSAGE = "Notification setup could not be verified. Saved data was kept. Contact support before changing it; notifications may still arrive.";
const LEGACY_MESSAGE = "Older notification setup cannot be linked to this environment. Saved data was kept. Contact support; notifications may still arrive.";
const PENDING_MESSAGE = "Notification removal is pending. It will retry for this account when connected; notifications may still arrive.";

export function unresolvedPushRegistration(legacy = false): PushRegistrationState {
  return { status: "unresolved", message: legacy ? LEGACY_MESSAGE : UNRESOLVED_MESSAGE, updatedAt: new Date().toISOString() };
}

export function isPushInstallationId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function parseRegistration(raw: string): PushRegistrationState | null {
  if (raw.length > 8192) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const row = value as Record<string, unknown>;
    if (Object.keys(row).some(key => !["status", "token", "message", "updatedAt"].includes(key))
      || !["registered", "denied", "unavailable", "error"].includes(row.status as string)
      || typeof row.message !== "string" || row.message.length > 1024
      || typeof row.updatedAt !== "string" || row.updatedAt.length > 64 || !Number.isFinite(Date.parse(row.updatedAt))
      || (row.token !== undefined && (typeof row.token !== "string" || !row.token.trim() || row.token.length > 4096))
      || (row.status === "registered" && typeof row.token !== "string")) return null;
    return { status: row.status as PushRegistrationStatus, message: row.message, updatedAt: row.updatedAt, token: row.token as string | undefined };
  } catch { return null; }
}

async function read(scope: PushStorageScope, key: string) {
  scope.assertCurrent();
  const value = await AsyncStorage.getItem(key);
  scope.assertCurrent();
  return value;
}

async function inspect(scope: PushStorageScope) {
  const raw = await read(scope, await scope.key("registration"));
  const removal = await read(scope, await scope.key("removal"));
  const registration = raw === null ? null : parseRegistration(raw);
  if ((raw !== null && !registration) || (removal !== null && !isPushInstallationId(removal))) {
    return { state: unresolvedPushRegistration(), writable: false };
  }
  if (removal !== null) {
    return { state: { status: "error" as const, message: PENDING_MESSAGE, updatedAt: new Date().toISOString() }, writable: true };
  }
  if (registration) return { state: registration, writable: true };
  // Presence is evidence only. Never parse, adopt or replay an unbound legacy value.
  for (const prefix of ["kurdlove_push_registration:", "kurdlove_push_removal:"]) {
    if (await read(scope, `${prefix}${scope.userId}`) !== null) {
      return { state: unresolvedPushRegistration(true), writable: false };
    }
  }
  return { state: null, writable: true };
}

export async function readPushRegistration(scope: PushStorageScope): Promise<PushRegistrationState | null> {
  return (await inspect(scope)).state;
}

export async function assertPushRegistrationWritable(scope: PushStorageScope) {
  const result = await inspect(scope);
  if (!result.writable) throw new Error(result.state?.message ?? UNRESOLVED_MESSAGE);
}

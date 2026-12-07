import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from "expo-crypto";
import type { SettingsAccount } from "@/lib/settings/useSettingsAccount";

const PREFIX = "kurdlove.camera-interruption.v1";
const DELETED = `${PREFIX}.deleted.`;
const OPTIONS = { keychainService: PREFIX, keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const MAX_AGE = 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let runId: string | undefined;
let mutations = Promise.resolve();
const active = new Set<string>();
const listeners = new Set<() => void>();
const retired = new Set<string>();
const pendingDeletions = new Map<string, () => Promise<void>>();
const failure = () => new Error("Camera interruption state unavailable");
const currentRun = () => runId ??= randomUUID();

export function subscribeCameraInterruption(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
const notify = () => { for (const listener of listeners) { try { listener(); } catch { /* A view must not prevent cleanup. */ } } };
const deletionKey = (key: string) => DELETED + key.slice(PREFIX.length + 1);

async function ownerKey(origin: string, userId: string) {
  if (!UUID.test(userId)) throw failure();
  return `${PREFIX}.${await digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify([origin, userId]))}`;
}

function project() {
  const url = new URL(process.env.EXPO_PUBLIC_SUPABASE_URL ?? "");
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw failure();
  return url.origin;
}

function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const pending = mutations.catch(() => undefined).then(operation);
  mutations = pending.then(() => undefined, () => undefined);
  return pending;
}

async function context(account: SettingsAccount) {
  if (Platform.OS !== "android" || account.mode !== "live") return null;
  if (!account.isCurrent() || !UUID.test(account.userId)) throw failure();
  const origin = project();
  const key = await ownerKey(origin, account.userId);
  const check = () => { if (!account.isCurrent() || project() !== origin || retired.has(key)) throw failure(); };
  check();
  if (!await SecureStore.isAvailableAsync()) throw failure();
  if (await AsyncStorage.getItem(deletionKey(key)) !== null) throw failure();
  check();
  return { key, origin, check };
}

function parse(raw: string, origin: string, ownerId: string) {
  if (raw.length > 2048) throw failure();
  const value = JSON.parse(raw);
  if (!value || Object.keys(value).sort().join(",") !== "attemptId,createdAt,ownerId,project,runId,version"
    || value.version !== 1 || value.project !== origin || value.ownerId !== ownerId
    || !UUID.test(value.attemptId) || !UUID.test(value.runId) || !Number.isSafeInteger(value.createdAt)) throw failure();
  return value as { version: 1; project: string; ownerId: string; attemptId: string; runId: string; createdAt: number };
}

export type InterruptedCameraSession = { key: string; raw: string };

async function removeExact(session: InterruptedCameraSession, check: () => void) {
  check();
  if (await SecureStore.getItemAsync(session.key, OPTIONS) !== session.raw) return;
  check();
  await SecureStore.deleteItemAsync(session.key, OPTIONS);
  if (await SecureStore.getItemAsync(session.key, OPTIONS) !== null) throw failure();
}

export async function withCameraInterruption<T>(account: SettingsAccount, operation: () => Promise<T>): Promise<T> {
  if (!account.isCurrent()) throw failure();
  const ctx = await context(account);
  if (!ctx) {
    if (!account.isCurrent()) throw failure();
    return operation();
  }
  const session = await serialized(async () => {
    ctx.check();
    const previous = await SecureStore.getItemAsync(ctx.key, OPTIONS);
    ctx.check();
    // An unresolved earlier attempt must be acknowledged, not overwritten by a new camera session.
    if (previous !== null) throw failure();
    const raw = JSON.stringify({ version: 1, project: ctx.origin, ownerId: account.userId,
      attemptId: randomUUID(), runId: currentRun(), createdAt: Date.now() });
    active.add(raw);
    try {
      await SecureStore.setItemAsync(ctx.key, raw, OPTIONS);
      ctx.check();
      if (await SecureStore.getItemAsync(ctx.key, OPTIONS) !== raw) throw failure();
      ctx.check();
    } catch (error) { active.delete(raw); notify(); throw error; }
    return { key: ctx.key, raw };
  });
  try {
    ctx.check();
    return await operation();
  } finally {
    // Cleanup may finish after navigation/account changes, but only for our exact stored attempt.
    try { await serialized(() => removeExact(session, () => undefined)); }
    finally { active.delete(session.raw); notify(); }
  }
}

export async function readInterruptedCameraSession(account: SettingsAccount): Promise<InterruptedCameraSession | null> {
  const ctx = await context(account);
  if (!ctx) return null;
  return serialized(async () => {
    ctx.check();
    const raw = await SecureStore.getItemAsync(ctx.key, OPTIONS);
    ctx.check();
    if (raw === null) return null;
    const value = parse(raw, ctx.origin, account.userId);
    if (active.has(raw)) return null;
    if (Date.now() - value.createdAt > MAX_AGE || value.createdAt > Date.now() + 60_000) {
      await removeExact({ key: ctx.key, raw }, ctx.check);
      return null;
    }
    return { key: ctx.key, raw };
  });
}

export async function acknowledgeCameraInterruption(account: SettingsAccount, session: InterruptedCameraSession) {
  const ctx = await context(account);
  if (!ctx || session.key !== ctx.key) throw failure();
  parse(session.raw, ctx.origin, account.userId);
  return serialized(() => removeExact(session, ctx.check));
}

export function captureCameraInterruptionDeletion(userId: string): () => Promise<void> {
  if (Platform.OS !== "android") return async () => undefined;
  const origin = project();
  if (!UUID.test(userId)) throw failure();
  const remove = async () => {
    const key = await ownerKey(origin, userId);
    retired.add(key);
    pendingDeletions.set(key, remove);
    await serialized(async () => {
      await AsyncStorage.setItem(deletionKey(key), "pending");
      await SecureStore.deleteItemAsync(key, OPTIONS);
      if (await SecureStore.getItemAsync(key, OPTIONS) !== null) throw failure();
      await AsyncStorage.setItem(deletionKey(key), "complete");
    });
    pendingDeletions.delete(key);
  };
  return remove;
}

export async function retryCameraInterruptionDeletions(): Promise<boolean> {
  if (Platform.OS !== "android") return true;
  let complete = true;
  for (const retry of pendingDeletions.values()) {
    try { await retry(); } catch { complete = false; }
  }
  try {
    for (const marker of await AsyncStorage.getAllKeys()) {
      if (!marker.startsWith(DELETED)) continue;
      const suffix = marker.slice(DELETED.length);
      if (!/^[0-9a-f]{64}$/.test(suffix)) { complete = false; continue; }
      const key = `${PREFIX}.${suffix}`;
      retired.add(key);
      await serialized(async () => {
        const status = await AsyncStorage.getItem(marker);
        if (status === "complete") return;
        if (status !== "pending") throw failure();
        await SecureStore.deleteItemAsync(key, OPTIONS);
        if (await SecureStore.getItemAsync(key, OPTIONS) !== null) throw failure();
        await AsyncStorage.setItem(marker, "complete");
      });
    }
  } catch { complete = false; }
  return complete && pendingDeletions.size === 0;
}

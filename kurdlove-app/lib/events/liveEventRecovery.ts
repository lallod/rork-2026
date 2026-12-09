import RawStorage from "@react-native-async-storage/async-storage";
import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import type { CreateEventPayload } from "@/lib/api/events";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";
import { withLocalEventStorageLock } from "./localEventStorageLock";
import { isHttpUrl } from "@/lib/validation/urls";
import { createLocalEventCoverStorage } from "./localEventCoverStorage";
import { isManagedLocalEventCover } from "./localEventCoverOwnership";

const AsyncStorage = createLocalEventCoverStorage(RawStorage);

export type LiveEventRecovery = {
  version: 1; ownerId: string; project: string; createdAt: number;
  dateInput: string; timeInput: string; cityInput: string; coverPreview: string;
  pendingCover?: { uri: string; assetId: string };
  submission: CreateEventPayload & { clientActionId: string; startsAt: string; capacity: number };
};
const PREFIX = "kurdlove.event-publication.v1";
const MAX = 32768;
const DELETED = JSON.stringify({ version: 1, accountDeleted: true });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const queues = new Map<string, Promise<unknown>>();
const retired = new Set<string>();
const deletions = new Map<string, () => Promise<void>>();
export class InvalidLiveEventRecoveryError extends Error {
  constructor() { super("Could not restore event draft"); this.name = "InvalidLiveEventRecoveryError"; }
}
const failure = () => new InvalidLiveEventRecoveryError();
function scope(ownerId: string) {
  if (!UUID.test(ownerId)) throw failure();
  const project = new URL(process.env.EXPO_PUBLIC_SUPABASE_URL ?? "").origin;
  if (!project.startsWith("https://")) throw failure();
  return { ownerId, project, identity: JSON.stringify([PREFIX, project, ownerId]) };
}
type Scope = ReturnType<typeof scope>;
function serial<T>(identity: string, run: () => Promise<T>): Promise<T> {
  const task = (queues.get(identity) ?? Promise.resolve()).catch(() => undefined).then(run);
  queues.set(identity, task);
  const release = () => { if (queues.get(identity) === task) queues.delete(identity); };
  void task.then(release, release); return task;
}
async function access<T>(context: Scope, run: (key: string) => Promise<T>): Promise<T> {
  return serial(context.identity, async () => {
    const key = `${PREFIX}.${await digestStringAsync(CryptoDigestAlgorithm.SHA256, context.identity)}`;
    return withLocalEventStorageLock(key, () => run(key));
  });
}
async function active(context: Scope, key: string, isCurrent = () => true) {
  if (!isCurrent() || retired.has(context.identity) || scope(context.ownerId).identity !== context.identity) throw failure();
  if (await AsyncStorage.getItem(key + ".deleted") !== null) throw failure();
  if (!isCurrent()) throw failure();
}
function parse(raw: string, context: Scope): LiveEventRecovery {
  if (raw.length > MAX) throw failure();
  const record = JSON.parse(raw) as LiveEventRecovery, p = record?.submission;
  const keys = (value: object, allowed: string[]) => Object.keys(value).every(key => allowed.includes(key));
  const bounded = (value: unknown, max: number) => typeof value === "string" && value.length <= max && value.trim().length > 0;
  if (!record || Array.isArray(record) || record.version !== 1 || record.ownerId !== context.ownerId || record.project !== context.project
    || !keys(record, ["version", "ownerId", "project", "createdAt", "dateInput", "timeInput", "cityInput", "coverPreview", "pendingCover", "submission"])
    || !Number.isSafeInteger(record.createdAt) || record.createdAt <= 0 || record.createdAt > Date.now() + 300000
    || typeof record.dateInput !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(record.dateInput)
    || !Number.isFinite(Date.parse(record.dateInput)) || new Date(record.dateInput).toISOString().slice(0, 10) !== record.dateInput
    || typeof record.timeInput !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(record.timeInput)
    || !bounded(record.cityInput, 160) || typeof record.coverPreview !== "string" || record.coverPreview.length > 4000
    || (record.coverPreview !== "" && !isHttpUrl(record.coverPreview) && record.coverPreview !== record.pendingCover?.uri)
    || !p || Array.isArray(p) || !keys(p, ["userId", "clientActionId", "title", "description", "category", "city", "country", "coverImageUrl", "coverMediaAssetId", "startsAt", "capacity"])
    || p.userId !== context.ownerId || typeof p.clientActionId !== "string" || !UUID.test(p.clientActionId)
    || !bounded(p.title, 160) || !bounded(p.description, 4000) || !bounded(p.category, 160) || !bounded(p.city, 160)
    || (p.country !== undefined && !bounded(p.country, 160))
    || typeof p.startsAt !== "string" || !Number.isFinite(Date.parse(p.startsAt)) || new Date(p.startsAt).toISOString() !== p.startsAt
    || !Number.isSafeInteger(p.capacity) || p.capacity < 1 || p.capacity > 10000
    || (p.coverMediaAssetId !== undefined && !UUID.test(p.coverMediaAssetId))
    || (p.coverImageUrl !== undefined && (typeof p.coverImageUrl !== "string" || p.coverImageUrl.length > 4000 || !isHttpUrl(p.coverImageUrl)))
    || (p.coverMediaAssetId && p.coverImageUrl)) throw failure();
  if (record.pendingCover !== undefined) {
    const cover = record.pendingCover;
    if (!cover || Array.isArray(cover) || !keys(cover, ["uri", "assetId"])
      || typeof cover.uri !== "string" || cover.uri.length > 4000 || !isManagedLocalEventCover(cover.uri)
      || typeof cover.assetId !== "string" || !UUID.test(cover.assetId) || p.coverMediaAssetId !== cover.assetId
      || record.coverPreview !== cover.uri || p.coverImageUrl !== undefined) throw failure();
  }
  return record;
}
async function assertCoverScope(record: LiveEventRecovery, context: Scope) {
  if (!record.pendingCover) return;
  const identity = await digestStringAsync(CryptoDigestAlgorithm.SHA256,
    JSON.stringify(["kurdlove.event-cover.v1", context.project, context.ownerId]));
  const suffix = record.pendingCover.uri.split("/kurdlove-event-covers-v1/");
  if (suffix.length !== 2 || !new RegExp(`^${identity}/[a-f0-9]{64}\\.jpg$`).test(suffix[1])) throw failure();
}
async function stored(context: Scope, key: string) {
  const raw = await AsyncStorage.getItem(key);
  if (raw === null) return { raw, record: null };
  if (raw.length > MAX * 4 + 512 || needsDraftEncryption(raw, MAX)) throw failure();
  try {
    const record = parse(await readDraftRecord(key, raw, MAX), context);
    await assertCoverScope(record, context);
    return { raw, record };
  }
  catch { throw failure(); }
}
export async function readLiveEventRecovery(ownerId: string): Promise<LiveEventRecovery | null> {
  const context = scope(ownerId);
  return access(context, async key => {
    await active(context, key); const result = await stored(context, key); await active(context, key); return result.record;
  });
}
export async function retainLiveEventRecovery(input: Omit<LiveEventRecovery, "version" | "project" | "createdAt">, isCurrent: () => boolean): Promise<LiveEventRecovery> {
  const context = scope(input.ownerId);
  const record = parse(JSON.stringify({ ...input, version: 1, project: context.project, createdAt: Date.now() }), context);
  await assertCoverScope(record, context);
  return access(context, async key => {
    const check = () => active(context, key, isCurrent); await check();
    const existing = await stored(context, key);
    if (existing.record) {
      assertSame(existing.record, { ...record, createdAt: existing.record.createdAt });
      await check(); return existing.record;
    }
    await writeDraftRecord(key, null, JSON.stringify(record), MAX, check);
    await check(); return record;
  });
}
function assertSame(a: LiveEventRecovery, b: LiveEventRecovery) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw failure();
}
export async function requireLiveEventRecovery(record: LiveEventRecovery, isCurrent: () => boolean): Promise<void> {
  const context = scope(record.ownerId), expected = parse(JSON.stringify(record), context);
  await access(context, async key => {
    await active(context, key, isCurrent); const current = await stored(context, key);
    if (!current.record) throw failure(); assertSame(current.record, expected); await active(context, key, isCurrent);
  });
}
export async function clearLiveEventRecovery(ownerId: string, record: LiveEventRecovery): Promise<void> {
  const context = scope(ownerId), expected = parse(JSON.stringify(record), context);
  await access(context, async key => {
    await active(context, key); const current = await stored(context, key);
    if (!current.record) return;
    assertSame(current.record, expected);
    if (await AsyncStorage.getItem(key) !== current.raw) throw failure();
    try { await AsyncStorage.removeItem(key); }
    catch (error) { if (await AsyncStorage.getItem(key) !== null) throw error; }
  });
}
export function captureLiveEventRecoveryDeletion(ownerId: string): () => Promise<void> {
  const context = scope(ownerId);
  const remove = async () => {
    retired.add(context.identity); deletions.set(context.identity, remove);
    await access(context, async key => {
      try { await AsyncStorage.setItem(key + ".deleted", DELETED); }
      catch (error) { if (await AsyncStorage.getItem(key + ".deleted") !== DELETED) throw error; }
      try { await AsyncStorage.removeItem(key); }
      catch (error) { if (await AsyncStorage.getItem(key) !== null) throw error; }
    });
    deletions.delete(context.identity);
  };
  return remove;
}
export async function retryLiveEventRecoveryDeletions(): Promise<boolean> {
  let complete = true;
  for (const retry of deletions.values()) { try { await retry(); } catch { complete = false; } }
  for (const marker of await AsyncStorage.getAllKeys()) {
    if (!marker.startsWith(PREFIX + ".") || !/^[a-f0-9]{64}\.deleted$/.test(marker.slice(PREFIX.length + 1))) continue;
    const key = marker.slice(0, -8);
    try {
      await serial(key, () => withLocalEventStorageLock(key, async () => {
        if (await AsyncStorage.getItem(marker) !== DELETED) throw failure();
        await AsyncStorage.removeItem(key);
      }));
    } catch { complete = false; }
  }
  return complete && deletions.size === 0;
}

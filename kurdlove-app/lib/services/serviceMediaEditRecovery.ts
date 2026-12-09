import RawStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import { parsePendingServiceMedia, normalizeServiceMedia, type PendingServiceMedia, type ServiceMedia } from "@/lib/api/serviceMediaEditing";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";
import { withLocalEventStorageLock } from "@/lib/events/localEventStorageLock";
import { createLocalEventCoverStorage } from "@/lib/events/localEventCoverStorage";
import { isManagedLocalEventCover } from "@/lib/events/localEventCoverOwnership";

const AsyncStorage = createLocalEventCoverStorage(RawStorage);
export type PendingServiceImage = { uri: string; assetId: string; slot: "logo" | "cover" | "gallery" };

export type ServiceMediaEditRecovery = {
  version: 1; ownerId: string; project: string; createdAt: number;
  pendingImages: PendingServiceImage[];
  original: PendingServiceMedia; desired: ServiceMedia;
};
const PREFIX = "kurdlove.service-media-edit.v1";
const MAX = 65536;
const DELETED = JSON.stringify({ version: 1, accountDeleted: true });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const queues = new Map<string, Promise<unknown>>();
const retired = new Set<string>();
const deletions = new Map<string, () => Promise<void>>();
export class InvalidServiceMediaEditRecoveryError extends Error {
  constructor() { super("Could not restore service draft"); this.name = "InvalidServiceMediaEditRecoveryError"; }
}
const failure = () => new InvalidServiceMediaEditRecoveryError();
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
function parse(raw: string, context: Scope): ServiceMediaEditRecovery {
  if (raw.length > MAX) throw failure();
  const record = JSON.parse(raw) as ServiceMediaEditRecovery;
  const object = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
  const keys = (v: object, allowed: string[]) => Object.keys(v).every(k => allowed.includes(k));
  if (!object(record) || record.version !== 1 || record.ownerId !== context.ownerId || record.project !== context.project
    || !keys(record, ["version", "ownerId", "project", "createdAt", "original", "desired", "pendingImages"])
    || !Number.isSafeInteger(record.createdAt) || record.createdAt <= 0 || record.createdAt > Date.now() + 300000
    || !object(record.original) || !object(record.desired) || !Array.isArray(record.pendingImages) || record.pendingImages.length > 10) throw failure();
  const original = parsePendingServiceMedia(record.original, record.original.id, context.ownerId);
  const desired = normalizeServiceMedia(record.desired);
  const old = new Set([original.logoId, original.coverId, ...original.galleryIds]);
  const needed = [
    ...(desired.logoId && !old.has(desired.logoId) ? [{ slot: "logo", assetId: desired.logoId }] : []),
    ...(desired.coverId && !old.has(desired.coverId) ? [{ slot: "cover", assetId: desired.coverId }] : []),
    ...desired.galleryIds.filter(id => !old.has(id)).map(assetId => ({ slot: "gallery", assetId })),
  ];
  if (record.pendingImages.some(image => !object(image) || !keys(image, ["uri", "assetId", "slot"])
    || typeof image.uri !== "string" || image.uri.length > 4000 || !isManagedLocalEventCover(image.uri)
    || typeof image.assetId !== "string" || !UUID.test(image.assetId) || !["logo", "cover", "gallery"].includes(image.slot))
    || new Set(record.pendingImages.map(image => image.assetId)).size !== record.pendingImages.length
    || (Platform.OS !== "web" && JSON.stringify(record.pendingImages.map(({ slot, assetId }) => ({ slot, assetId }))) !== JSON.stringify(needed))
    || (Platform.OS === "web" && record.pendingImages.length !== 0)) throw failure();
  return { ...record, original, desired };
}
async function assertImageScope(record: ServiceMediaEditRecovery, context: Scope) {
  if (!record.pendingImages) return;
  const identity = await digestStringAsync(CryptoDigestAlgorithm.SHA256,
    JSON.stringify(["kurdlove.event-cover.v1", context.project, context.ownerId]));
  for (const image of record.pendingImages) {
    const suffix = image.uri.split("/kurdlove-event-covers-v1/");
    if (suffix.length !== 2 || !new RegExp(`^${identity}/[a-f0-9]{64}\\.jpg$`).test(suffix[1])) throw failure();
  }
}
async function stored(context: Scope, key: string) {
  const raw = await AsyncStorage.getItem(key);
  if (raw === null) return { raw, record: null };
  try {
    if (raw.length > MAX * 4 + 512 || needsDraftEncryption(raw, MAX)) throw failure();
    const record = parse(await readDraftRecord(key, raw, MAX), context);
    await assertImageScope(record, context);
    return { raw, record };
  } catch { throw failure(); }
}
export async function readServiceMediaEditRecovery(ownerId: string): Promise<ServiceMediaEditRecovery | null> {
  const context = scope(ownerId);
  return access(context, async key => {
    await active(context, key); const result = await stored(context, key); await active(context, key); return result.record;
  });
}
function assertSame(a: ServiceMediaEditRecovery, b: ServiceMediaEditRecovery) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw failure();
}
export async function retainServiceMediaEditRecovery(input: Pick<ServiceMediaEditRecovery, "ownerId" | "original" | "desired" | "pendingImages">, isCurrent: () => boolean): Promise<ServiceMediaEditRecovery> {
  const context = scope(input.ownerId);
  const record = parse(JSON.stringify({ ...input, version: 1, project: context.project, createdAt: Date.now() }), context);
  await assertImageScope(record, context);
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
export async function requireServiceMediaEditRecovery(record: ServiceMediaEditRecovery, isCurrent: () => boolean): Promise<void> {
  const context = scope(record.ownerId), expected = parse(JSON.stringify(record), context);
  await access(context, async key => {
    await active(context, key, isCurrent); const current = await stored(context, key);
    if (!current.record) throw failure(); assertSame(current.record, expected); await active(context, key, isCurrent);
  });
}
export async function clearServiceMediaEditRecovery(ownerId: string, record: ServiceMediaEditRecovery): Promise<void> {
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
export function captureServiceMediaEditRecoveryDeletion(ownerId: string): () => Promise<void> {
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
export async function retryServiceMediaEditRecoveryDeletions(): Promise<boolean> {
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

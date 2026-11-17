import RawStorage from "@react-native-async-storage/async-storage";
import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import type { CreateServiceProfilePayload } from "@/lib/api/services";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";
import { withLocalEventStorageLock } from "@/lib/events/localEventStorageLock";
import { isHttpUrl } from "@/lib/validation/urls";
import { createLocalEventCoverStorage } from "@/lib/events/localEventCoverStorage";
import { isManagedLocalEventCover } from "@/lib/events/localEventCoverOwnership";

const AsyncStorage = createLocalEventCoverStorage(RawStorage);
export type PendingServiceImage = { uri: string; assetId: string; slot: "logo" | "cover" | "gallery" };

export type LiveServiceRecovery = {
  version: 1; ownerId: string; project: string; createdAt: number;
  pendingImages?: PendingServiceImage[];
  submission: CreateServiceProfilePayload & { clientActionId: string };
};
const PREFIX = "kurdlove.service-publication.v1";
const MAX = 65536;
const DELETED = JSON.stringify({ version: 1, accountDeleted: true });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const queues = new Map<string, Promise<unknown>>();
const retired = new Set<string>();
const deletions = new Map<string, () => Promise<void>>();
export class InvalidLiveServiceRecoveryError extends Error {
  constructor() { super("Could not restore service draft"); this.name = "InvalidLiveServiceRecoveryError"; }
}
const failure = () => new InvalidLiveServiceRecoveryError();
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
function parse(raw: string, context: Scope): LiveServiceRecovery {
  if (raw.length > MAX) throw failure();
  const record = JSON.parse(raw) as LiveServiceRecovery, p = record?.submission;
  const object = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
  const keys = (v: object, allowed: string[]) => Object.keys(v).every(k => allowed.includes(k));
  const text = (v: unknown, max: number) => typeof v === "string" && v.length <= max && v.trim().length > 0;
  const list = (v: unknown, max: number, valid: (item: unknown) => boolean): boolean => Array.isArray(v) && v.length <= max && v.every(valid);
  const uuid = (v: unknown) => typeof v === "string" && UUID.test(v);
  const url = (v: unknown) => typeof v === "string" && v.length <= 4000 && isHttpUrl(v);
  if (!object(record) || record.version !== 1 || record.ownerId !== context.ownerId || record.project !== context.project
    || !keys(record, ["version", "ownerId", "project", "createdAt", "submission", "pendingImages"])
    || !Number.isSafeInteger(record.createdAt) || record.createdAt <= 0 || record.createdAt > Date.now() + 300000
    || !object(p) || !keys(p, ["userId", "clientActionId", "businessName", "category", "subcategories", "location", "bio", "priceIndication", "listingPeriod", "profileImageUrl", "coverImageUrl", "galleryImageUrls", "profileMediaAssetId", "coverMediaAssetId", "galleryMediaAssetIds", "servicesOffered", "tags"])
    || p.userId !== context.ownerId || !uuid(p.clientActionId)
    || !text(p.businessName, 160) || !text(p.location, 160) || !text(p.bio, 4000) || !text(p.category, 160) || !text(p.priceIndication, 160)
    || !list(p.subcategories, 100, v => text(v, 160)) || p.subcategories.length === 0
    || !["day", "week", "month", "year"].includes(p.listingPeriod)
    || !list(p.servicesOffered, 20, v => object(v) && keys(v, ["name", "price", "duration"])
      && text(v.name, 120) && text(v.price, 160) && (v.duration === undefined || text(v.duration, 40))) || !p.servicesOffered?.length
    || (p.tags !== undefined && !list(p.tags, 100, v => text(v, 160)))
    || (p.profileMediaAssetId !== undefined && !uuid(p.profileMediaAssetId))
    || (p.coverMediaAssetId !== undefined && !uuid(p.coverMediaAssetId))
    || (p.galleryMediaAssetIds !== undefined && !list(p.galleryMediaAssetIds, 8, uuid))
    || (p.profileImageUrl !== undefined && (!url(p.profileImageUrl) || !p.profileMediaAssetId))
    || (p.coverImageUrl !== undefined && (!url(p.coverImageUrl) || !p.coverMediaAssetId))
    || (p.galleryImageUrls !== undefined && (!list(p.galleryImageUrls, 8, v => v === "" || url(v)) || p.galleryImageUrls.length !== p.galleryMediaAssetIds?.length))) throw failure();
  if (record.pendingImages !== undefined) {
    const images = record.pendingImages;
    if (!list(images, 10, v => object(v) && keys(v, ["uri", "assetId", "slot"])
      && typeof v.uri === "string" && v.uri.length <= 4000 && isManagedLocalEventCover(v.uri)
      && uuid(v.assetId) && ["logo", "cover", "gallery"].includes(String(v.slot))) || !images.length
      || p.profileImageUrl !== undefined || p.coverImageUrl !== undefined || p.galleryImageUrls !== undefined) throw failure();
    const expected = [
      ...(p.profileMediaAssetId ? [{ slot: "logo", assetId: p.profileMediaAssetId }] : []),
      ...(p.coverMediaAssetId ? [{ slot: "cover", assetId: p.coverMediaAssetId }] : []),
      ...(p.galleryMediaAssetIds ?? []).map(assetId => ({ slot: "gallery", assetId })),
    ];
    if (new Set(images.map(image => image.assetId)).size !== images.length
      || JSON.stringify(images.map(({ slot, assetId }) => ({ slot, assetId }))) !== JSON.stringify(expected)) throw failure();
  }
  return record;
}
async function assertImageScope(record: LiveServiceRecovery, context: Scope) {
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
export async function readLiveServiceRecovery(ownerId: string): Promise<LiveServiceRecovery | null> {
  const context = scope(ownerId);
  return access(context, async key => {
    await active(context, key); const result = await stored(context, key); await active(context, key); return result.record;
  });
}
function assertSame(a: LiveServiceRecovery, b: LiveServiceRecovery) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw failure();
}
export async function retainLiveServiceRecovery(input: Pick<LiveServiceRecovery, "ownerId" | "submission" | "pendingImages">, isCurrent: () => boolean): Promise<LiveServiceRecovery> {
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
export async function requireLiveServiceRecovery(record: LiveServiceRecovery, isCurrent: () => boolean): Promise<void> {
  const context = scope(record.ownerId), expected = parse(JSON.stringify(record), context);
  await access(context, async key => {
    await active(context, key, isCurrent); const current = await stored(context, key);
    if (!current.record) throw failure(); assertSame(current.record, expected); await active(context, key, isCurrent);
  });
}
export async function clearLiveServiceRecovery(ownerId: string, record: LiveServiceRecovery): Promise<void> {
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
export function captureLiveServiceRecoveryDeletion(ownerId: string): () => Promise<void> {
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
export async function retryLiveServiceRecoveryDeletions(): Promise<boolean> {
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

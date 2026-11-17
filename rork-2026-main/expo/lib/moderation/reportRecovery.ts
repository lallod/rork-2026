import AsyncStorage from "@react-native-async-storage/async-storage";
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from "expo-crypto";
import { Platform } from "react-native";
import type { CreateReportPayload } from "@/lib/api/reports";
import type { UploadedReportImage } from "@/lib/supabase/reportMedia";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";
import { withLocalEventStorageLock } from "@/lib/events/localEventStorageLock";
import { imageReferenceToBlob } from "@/lib/media/uploadMedia";
import { uploadMediaAsset } from "@/lib/media/storage";
import { withPublicationAccount } from "@/lib/api/publicationAccount";
import { readReportRecoveryPhoto, removeReportRecoveryPhotos, reportPhotoFingerprint, saveReportRecoveryPhoto, type ReportRecoveryPhoto } from "./reportRecoveryPhotos";

export type ReportRecovery = {
  version: 1; ownerId: string; project: string; createdAt: number;
  submission: CreateReportPayload & { clientActionId: string; category: string; severity: string; evidenceMediaAssetIds: string[] };
  images: UploadedReportImage[];
  uploads?: ReportRecoveryPhoto[];
};
const PREFIX = "kurdlove.report-publication.v1";
const MAX = 16384;
const DELETED = JSON.stringify({ version: 1, accountDeleted: true });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TARGETS = new Set(["post", "comment", "question", "answer", "service", "service_review", "event", "profile", "conversation", "message", "story"]);
const queues = new Map<string, Promise<unknown>>();
const retired = new Set<string>();
const deletions = new Map<string, () => Promise<void>>();
export class ReportRecoveryError extends Error {
  constructor() { super("Could not restore report"); this.name = "ReportRecoveryError"; }
}
const failure = () => new ReportRecoveryError();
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
async function active(context: Scope, key: string, isCurrent: () => boolean) {
  // Reports contain sensitive allegations. Never persist them in the web plaintext draft fallback.
  if (Platform.OS === "web" || !isCurrent() || retired.has(context.identity) || scope(context.ownerId).identity !== context.identity) throw failure();
  if (await AsyncStorage.getItem(key + ".deleted") !== null || !isCurrent()) throw failure();
}
function parse(raw: string, context: Scope): ReportRecovery {
  if (raw.length > MAX) throw failure();
  const record = JSON.parse(raw) as ReportRecovery, p = record?.submission;
  const keys = (value: object, allowed: string[]) => Object.keys(value).every(key => allowed.includes(key));
  const bounded = (value: unknown, max: number) => typeof value === "string" && value.length <= max && value.trim().length > 0;
  if (!record || Array.isArray(record) || record.version !== 1 || record.ownerId !== context.ownerId || record.project !== context.project
    || !keys(record, ["version", "ownerId", "project", "createdAt", "submission", "images", "uploads"])
    || !Number.isSafeInteger(record.createdAt) || record.createdAt <= 0 || record.createdAt > Date.now() + 300000
    || !p || Array.isArray(p) || !keys(p, ["clientActionId", "entityType", "entityId", "reason", "details", "category", "severity", "evidenceMediaAssetIds", "isSyntheticTarget"])
    || typeof p.clientActionId !== "string" || !UUID.test(p.clientActionId) || !TARGETS.has(p.entityType)
    || typeof p.entityId !== "string" || !UUID.test(p.entityId.replace(/^ai:/, ""))
    || !bounded(p.reason, 500) || !bounded(p.category, 100) || !["low", "medium", "high", "critical"].includes(p.severity)
    || (p.details !== undefined && (typeof p.details !== "string" || p.details.length > 4000))
    || (p.isSyntheticTarget !== undefined && typeof p.isSyntheticTarget !== "boolean")
    || !Array.isArray(p.evidenceMediaAssetIds) || p.evidenceMediaAssetIds.length > 3
    || p.evidenceMediaAssetIds.some(id => typeof id !== "string" || !UUID.test(id))
    || new Set(p.evidenceMediaAssetIds).size !== p.evidenceMediaAssetIds.length
    || !Array.isArray(record.images) || record.images.length !== p.evidenceMediaAssetIds.length
    || record.images.some((item, index) => !item || !keys(item, ["id", "path"]) || item.id !== p.evidenceMediaAssetIds[index]
      || typeof item.path !== "string" || item.path.length > 250 || !item.path.startsWith(`${context.ownerId}/`)
      || !/^report-\d+-\d+-[a-z0-9]+\.(jpg|png|webp)$/.test(item.path.slice(context.ownerId.length + 1)))
    || new Set(record.images.map(item => item.path)).size !== record.images.length) throw failure();
  if (record.uploads !== undefined && (!Array.isArray(record.uploads) || record.uploads.length !== record.images.length
    || record.uploads.some((photo, index) => !photo || !keys(photo, ["id", "path", "sha256", "byteSize", "mimeType"])
      || photo.id !== record.images[index].id || photo.path !== record.images[index].path || !photo.path.endsWith(".jpg")
      || typeof photo.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(photo.sha256)
      || photo.mimeType !== "image/jpeg" || !Number.isSafeInteger(photo.byteSize) || photo.byteSize < 3 || photo.byteSize > 5 * 1024 * 1024))) throw failure();
  return record;
}
async function stored(context: Scope, key: string) {
  const raw = await AsyncStorage.getItem(key);
  if (raw === null) return { raw, record: null };
  if (raw.length > MAX * 4 + 512 || needsDraftEncryption(raw, MAX)) throw failure();
  try { return { raw, record: parse(await readDraftRecord(key, raw, MAX), context) }; }
  catch { throw failure(); }
}
function assertSame(a: ReportRecovery, b: ReportRecovery) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw failure();
}
export async function readReportRecovery(ownerId: string, isCurrent: () => boolean): Promise<ReportRecovery | null> {
  const context = scope(ownerId);
  return access(context, async key => {
    await active(context, key, isCurrent); const result = await stored(context, key);
    await active(context, key, isCurrent); return result.record;
  });
}
export async function retainReportRecovery(input: Omit<ReportRecovery, "version" | "project" | "createdAt">, isCurrent: () => boolean): Promise<ReportRecovery> {
  const context = scope(input.ownerId);
  const record = parse(JSON.stringify({ ...input, version: 1, project: context.project, createdAt: Date.now() }), context);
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
export async function prepareReportRecovery(input: { ownerId: string; submission: Omit<ReportRecovery["submission"], "evidenceMediaAssetIds"> }, uris: readonly string[], isCurrent: () => boolean): Promise<ReportRecovery> {
  const context = scope(input.ownerId);
  if (uris.length > 3) throw failure();
  return access(context, async key => {
    const check = () => active(context, key, isCurrent), namespace = key.slice(PREFIX.length + 1);
    await check();
    if ((await stored(context, key)).record) throw failure();
    // Only an empty, locked journal permits collection of abandoned local preparation files.
    removeReportRecoveryPhotos(namespace);
    const uploads: ReportRecoveryPhoto[] = [];
    try {
      for (const [index, uri] of uris.entries()) {
        await check();
        const blob = await imageReferenceToBlob(uri), { sha256 } = await reportPhotoFingerprint(blob);
        await check();
        const id = randomUUID();
        const photo: ReportRecoveryPhoto = { id, path: `${context.ownerId}/report-${Date.now()}-${index}-${id.replace(/-/g, "")}.jpg`, sha256, byteSize: blob.size, mimeType: "image/jpeg" };
        uploads.push(photo);
        await saveReportRecoveryPhoto(namespace, photo, blob, isCurrent);
      }
      const record = parse(JSON.stringify({ ...input, version: 1, project: context.project, createdAt: Date.now(),
        submission: { ...input.submission, evidenceMediaAssetIds: uploads.map(photo => photo.id) },
        images: uploads.map(({ id, path }) => ({ id, path })), uploads }), context);
      await check();
      await writeDraftRecord(key, null, JSON.stringify(record), MAX, check);
      await check(); return record;
    } catch (error) {
      // An uncertain journal write may already own these copies; never discard them on that assumption.
      if (await AsyncStorage.getItem(key) === null) removeReportRecoveryPhotos(namespace, uploads.map(photo => photo.id));
      throw error;
    }
  });
}
export async function resumeReportRecoveryUploads(record: ReportRecovery, isCurrent: () => boolean): Promise<void> {
  await requireReportRecovery(record, isCurrent);
  if (!record.uploads?.length) return;
  const context = scope(record.ownerId), namespace = await digestStringAsync(CryptoDigestAlgorithm.SHA256, context.identity);
  await withPublicationAccount(record.ownerId, async account => {
    const assertCurrent = () => { account.assertCurrent(); if (!isCurrent() || scope(record.ownerId).identity !== context.identity) throw failure(); };
    for (const [index, photo] of record.uploads!.entries()) {
      await requireReportRecovery(record, isCurrent); assertCurrent();
      await uploadMediaAsset({ ownerId: record.ownerId, bucket: "reports-media", path: photo.path, status: "pending",
        blob: () => readReportRecoveryPhoto(namespace, photo, index, isCurrent), errorLabel: "Could not save report media metadata",
        resume: { assetId: photo.id, client: account.client, assertCurrent, validateUploaded: media => {
          if (media.path !== photo.path || media.byteSize !== photo.byteSize || media.mimeType !== photo.mimeType) throw failure();
        } } });
      assertCurrent();
    }
  });
  await requireReportRecovery(record, isCurrent);
}
export async function replaceReportRecoveryPhoto(record: ReportRecovery, index: number, uri: string, isCurrent: () => boolean) {
  const context = scope(record.ownerId), expected = parse(JSON.stringify(record), context), photo = expected.uploads?.[index];
  if (!Number.isSafeInteger(index) || index < 0 || !photo) throw failure();
  await access(context, async key => {
    const check = () => active(context, key, isCurrent); await check();
    const current = await stored(context, key); if (!current.record) throw failure(); assertSame(current.record, expected);
    const blob = await imageReferenceToBlob(uri); await check();
    await saveReportRecoveryPhoto(key.slice(PREFIX.length + 1), photo, blob, isCurrent); await check();
  });
}
export async function requireReportRecovery(record: ReportRecovery, isCurrent: () => boolean): Promise<void> {
  const context = scope(record.ownerId), expected = parse(JSON.stringify(record), context);
  await access(context, async key => {
    await active(context, key, isCurrent); const current = await stored(context, key);
    if (!current.record) throw failure(); assertSame(current.record, expected); await active(context, key, isCurrent);
  });
}
export async function clearReportRecovery(record: ReportRecovery, isCurrent: () => boolean): Promise<void> {
  const context = scope(record.ownerId), expected = parse(JSON.stringify(record), context);
  await access(context, async key => {
    await active(context, key, isCurrent); const current = await stored(context, key);
    if (!current.record) return;
    assertSame(current.record, expected);
    if (await AsyncStorage.getItem(key) !== current.raw) throw failure();
    await active(context, key, isCurrent);
    // Keep the journal as a retry record until all of its private copies are gone.
    removeReportRecoveryPhotos(key.slice(PREFIX.length + 1), expected.uploads?.map(photo => photo.id) ?? []);
    await active(context, key, isCurrent);
    try { await AsyncStorage.removeItem(key); }
    catch (error) { if (await AsyncStorage.getItem(key) !== null) throw error; }
  });
}
export function captureReportRecoveryDeletion(ownerId: string): () => Promise<void> {
  const context = scope(ownerId);
  const remove = async () => {
    retired.add(context.identity); deletions.set(context.identity, remove);
    await access(context, async key => {
      try { await AsyncStorage.setItem(key + ".deleted", DELETED); }
      catch (error) { if (await AsyncStorage.getItem(key + ".deleted") !== DELETED) throw error; }
      try { await AsyncStorage.removeItem(key); }
      catch (error) { if (await AsyncStorage.getItem(key) !== null) throw error; }
      removeReportRecoveryPhotos(key.slice(PREFIX.length + 1));
    });
    deletions.delete(context.identity);
  };
  return remove;
}
export async function retryReportRecoveryDeletions(): Promise<boolean> {
  let complete = true;
  for (const retry of deletions.values()) { try { await retry(); } catch { complete = false; } }
  for (const marker of await AsyncStorage.getAllKeys()) {
    if (!marker.startsWith(PREFIX + ".") || !/^[a-f0-9]{64}\.deleted$/.test(marker.slice(PREFIX.length + 1))) continue;
    const key = marker.slice(0, -8);
    try {
      await serial(key, () => withLocalEventStorageLock(key, async () => {
        if (await AsyncStorage.getItem(marker) !== DELETED) throw failure();
        await AsyncStorage.removeItem(key);
        removeReportRecoveryPhotos(key.slice(PREFIX.length + 1));
      }));
    } catch { complete = false; }
  }
  return complete && deletions.size === 0;
}

import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

import { supabase } from "@/lib/supabase/client";
import { captureSupabaseAccount } from "@/lib/supabase/accountScope";
import { withPublicationAccount } from "@/lib/api/publicationAccount";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";
import type { MediaBucket } from "@/lib/media/storage";
import {
  appendPendingMediaUpload,
  isMediaUploadActive,
  isPendingMediaUpload,
  MAX_PENDING_MEDIA_UPLOADS,
  removePendingMediaUpload,
  type PendingMediaUpload,
} from "@/lib/media/mediaUploadRecoveryQueue";

function configuredProject() {
  try {
    const url = new URL(process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? "");
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password
      || url.pathname !== "/" || url.search || url.hash) return null;
    return url.origin;
  } catch { return null; }
}

const project = configuredProject();
// v1 has no project proof. Never read, migrate, replay or remove its contents.
const RECOVERY_STORAGE_PREFIX = "kurdlove:media-upload-recovery:v2:";
const MAX_RECORD_CHARACTERS = 512_000;
let mutationChain = Promise.resolve();

async function withRecoveryMutation<T>(mutation: () => Promise<T>) {
  const run = async () => {
    if (Platform.OS !== "web") return mutation();
    if (typeof navigator === "undefined" || !navigator.locks?.request) {
      throw new Error("Could not safely access saved uploads. Use an updated browser over HTTPS and try again.");
    }
    return navigator.locks.request("kurdlove:media-upload-recovery:storage", { ifAvailable: true }, (lock) => {
      if (!lock) throw new Error("Saved uploads are in use in another tab. Try again.");
      return mutation();
    });
  };
  const operation = mutationChain.catch(() => undefined).then(run);
  mutationChain = operation.then(() => undefined, () => undefined);
  return operation;
}

function assertProject() {
  if (!project || configuredProject() !== project) {
    throw new Error("Saved uploads could not be linked to this environment. Nothing was changed.");
  }
}

function unreadable(): never {
  throw new Error("Could not read saved uploads. Nothing was changed.");
}

async function readQueue(userId: string, assertCurrent: () => void) {
  assertProject();
  assertCurrent();
  const key = RECOVERY_STORAGE_PREFIX + JSON.stringify([project, userId]);
  let raw = await AsyncStorage.getItem(key);
  assertProject();
  assertCurrent();
  if (raw === null) return { key, raw, items: [] as PendingMediaUpload[] };
  try {
    const decoded = await readDraftRecord(key, raw, MAX_RECORD_CHARACTERS);
    assertProject();
    assertCurrent();
    if (decoded.length > MAX_RECORD_CHARACTERS) return unreadable();
    const parsed = JSON.parse(decoded);
    if (parsed?.version !== 2 || parsed.project !== project || parsed.userId !== userId
      || !Array.isArray(parsed.items) || parsed.items.length > MAX_PENDING_MEDIA_UPLOADS
      || !parsed.items.every((item: unknown) => isPendingMediaUpload(item) && item.userId === userId)
      || new Set(parsed.items.map((item: PendingMediaUpload) => JSON.stringify([item.bucket, item.path]))).size !== parsed.items.length) return unreadable();
    // Only a fully validated, proven address may replace its exact legacy bytes.
    if (needsDraftEncryption(raw, MAX_RECORD_CHARACTERS)) {
      raw = await writeStoredQueue(key, raw, decoded, assertCurrent);
    }
    return { key, raw, items: parsed.items as PendingMediaUpload[] };
  } catch { return unreadable(); }
}

async function writeStoredQueue(key: string, previous: string | null, value: string, assertCurrent: () => void) {
  const check = () => { assertProject(); assertCurrent(); };
  check();
  try {
    // Keep uncertain acknowledgements unresolved; retry uses the same stored upload identity.
    const raw = await writeDraftRecord(key, previous, value, MAX_RECORD_CHARACTERS, check, false);
    check();
    return raw;
  } catch (error) {
    check();
    const message = error && typeof error === "object" && "message" in error ? error.message : null;
    if (message === "Draft changed in another window") return unreadable();
    if (message === "Draft changed while saving" || message === "Draft storage unavailable") {
      throw new Error("Could not confirm saved uploads. Retry without starting a new upload.");
    }
    throw error;
  }
}

async function writeQueue(stored: Awaited<ReturnType<typeof readQueue>>, userId: string, items: PendingMediaUpload[], assertCurrent: () => void) {
  // Keep an empty envelope: confirm exact written bytes, including after the last removal.
  const encoded = JSON.stringify({ version: 2, project, userId, items });
  await writeStoredQueue(stored.key, stored.raw, encoded, assertCurrent);
}

async function withOwner<T>(userId: string, run: (assertCurrent: () => void) => Promise<T>) {
  assertProject();
  const scope = await captureSupabaseAccount(userId);
  try {
    return await withRecoveryMutation(async () => {
      await scope.checkCurrent();
      const assertCurrent = () => { assertProject(); scope.assertCurrent(); };
      assertCurrent();
      return run(assertCurrent);
    });
  } finally { scope.dispose(); }
}

export async function trackPendingMediaUpload(userId: string, bucket: MediaBucket, path: string) {
  return withOwner(userId, async (assertCurrent) => {
    const item = {
      version: 1,
      userId,
      bucket,
      path,
      createdAt: new Date().toISOString(),
    } as const;
    if (!isPendingMediaUpload(item)) return unreadable();
    const stored = await readQueue(userId, assertCurrent);
    const next = appendPendingMediaUpload(stored.items, item);
    if (next.appended) await writeQueue(stored, userId, next.queue, assertCurrent);
    return next.item;
  });
}

export async function clearPendingMediaUpload(bucket: MediaBucket, path: string) {
  const userId = path.split("/")[0];
  return withOwner(userId, async (assertCurrent) => {
    const stored = await readQueue(userId, assertCurrent);
    const next = removePendingMediaUpload(stored.items, bucket, path);
    if (next.removed) await writeQueue(stored, userId, next.queue, assertCurrent);
    return next.removed;
  });
}

export async function recoverPendingMediaUploads() {
  return withRecoveryMutation(async () => {
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user.id;
    if (!userId) return { checked: 0, recovered: 0, retained: 0 };

    return withPublicationAccount(userId, async (account) => {
      const { client } = account;
      const assertCurrent = () => { assertProject(); account.assertCurrent(); };
      const stored = await readQueue(userId, assertCurrent);
      const queue = stored.items;
      assertCurrent();
      const owned = queue.filter((item) => item.userId === userId && !isMediaUploadActive(item.bucket, item.path));
      let nextQueue = queue;
      let recovered = 0;
      let retained = 0;

      for (const item of owned) {
        assertCurrent();
        if (isMediaUploadActive(item.bucket, item.path)) continue;
        const { data: mediaAsset, error: mediaError } = await client
          .from("media_assets")
          .select("id")
          .eq("owner_id", userId)
          .eq("bucket", item.bucket)
          .eq("storage_path", item.path)
          .is("deleted_at", null)
          .maybeSingle();
        assertCurrent();
        if (isMediaUploadActive(item.bucket, item.path)) continue;
        if (mediaError) continue;

        if (mediaAsset?.id) {
          if (item.bucket === "reports-media") {
            const { data: linkedReport, error: reportError } = await client
              .from("reports")
              .select("id")
              .eq("reporter_id", userId)
              .contains("evidence_media_asset_ids", [mediaAsset.id])
              .limit(1)
              .maybeSingle();
            assertCurrent();
            if (isMediaUploadActive(item.bucket, item.path)) continue;
            if (reportError) continue;

            // An absent report may still be committing, or hidden by read policy.
            // Only a positive link can retire this private evidence journal entry.
            if (!linkedReport?.id) continue;
          }

          retained += 1;
          nextQueue = removePendingMediaUpload(nextQueue, item.bucket, item.path).queue;
          continue;
        }

        if (item.bucket === "reports-media") continue;

        const { data: mediaVariant, error: variantError } = await client
          .from("media_variants")
          .select("id,media_assets!inner(owner_id)")
          .eq("bucket", item.bucket)
          .eq("storage_path", item.path)
          .eq("media_assets.owner_id", userId)
          .is("deleted_at", null)
          .maybeSingle();
        assertCurrent();
        if (isMediaUploadActive(item.bucket, item.path)) continue;
        if (variantError && variantError.code !== "PGRST205") continue;

        if (mediaVariant?.id) {
          retained += 1;
          nextQueue = removePendingMediaUpload(nextQueue, item.bucket, item.path).queue;
          continue;
        }

        // A non-cooperating writer may have replaced this snapshot during server reads.
        if (await AsyncStorage.getItem(stored.key) !== stored.raw) return unreadable();
        assertCurrent();
        if (isMediaUploadActive(item.bucket, item.path)) continue;
        const { error: removeError } = await client.storage.from(item.bucket).remove([item.path]);
        assertCurrent();
        if (removeError) continue;
        recovered += 1;
        nextQueue = removePendingMediaUpload(nextQueue, item.bucket, item.path).queue;
      }

      if (nextQueue.length !== queue.length) await writeQueue(stored, userId, nextQueue, assertCurrent);
      return { checked: owned.length, recovered, retained };
    });
  });
}

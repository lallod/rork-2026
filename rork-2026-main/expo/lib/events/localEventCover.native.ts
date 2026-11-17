import { Directory, File, Paths } from "expo-file-system";
import { CryptoDigestAlgorithm, digest, digestStringAsync, randomUUID } from "expo-crypto";
import { imageReferenceToBlob } from "@/lib/media/uploadMedia";
import { readBlobArrayBuffer } from "@/lib/media/readBlobArrayBuffer";
import { fetchLocalEventCoverReferences } from "./localEvents";
import { readLocalEventRecovery } from "./localEventRecovery";
import { preparePrivateEventCoverDirectory, protectPrivateEventCoverFile } from "./privateEventCoverBackup";
import { canCollectLocalEventCoverWithinAccess, claimLocalEventCoverWithinAccess, enrollLocalEventCoverWithinAccess,
  preserveLocalEventCoverWithinAccess, removeLocalEventCoverEnrollmentWithinAccess, withLocalEventCoverAccess,
  type LocalEventCoverScope } from "./localEventCoverOwnership.native";

const MAX_BYTES = 5 * 1024 * 1024;
const failure = () => new Error("Could not save cover");
const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, "0")).join("");
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const pinned = new Set<string>();
let preparing = 0;
let revision = 0;
let cleaning = false;
type CoverScope = { ownerId: string; isCurrent: () => boolean };

async function coverDirectory(ownerId: string) {
  if (typeof ownerId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(ownerId)) throw failure();
  const project = process.env.EXPO_PUBLIC_SUPABASE_URL ? new URL(process.env.EXPO_PUBLIC_SUPABASE_URL).origin : "kurdlove-local";
  const identity = await digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify(["kurdlove.event-cover.v1", project, ownerId]));
  return new Directory(Paths.document, "kurdlove-event-covers-v1", identity);
}

export async function cleanupLocalEventCovers(scope: CoverScope): Promise<{ status: "complete" | "skipped"; removed: number; retained: number }> {
  const skipped = { status: "skipped" as const, removed: 0, retained: 0 };
  if (cleaning || preparing || !scope.isCurrent()) return skipped;
  cleaning = true;
  const startedAt = Date.now();
  const observedRevision = revision;
  let removed = 0;
  let retained = 0;
  let failed = false;
  try {
    const directory = await coverDirectory(scope.ownerId);
    const prefix = directory.uri.replace(/\/+$/, "") + "/";
    if (!scope.isCurrent() || preparing || revision !== observedRevision) return skipped;
    // Publication writes the event before clearing its journal. Read in that order's reverse.
    const journal = await readLocalEventRecovery(scope.ownerId);
    if (!scope.isCurrent() || preparing || revision !== observedRevision) return skipped;
    const references = new Set(await fetchLocalEventCoverReferences());
    if (journal) references.add(journal.event.cover);
    // Preserve the older conservative rule for unexpected scratch references.
    for (const uri of references) if (uri.startsWith(prefix) && !uri.endsWith(".jpg")) pinned.add(uri);
    if (!scope.isCurrent() || preparing || revision !== observedRevision) return skipped;
    if (!directory.exists) return { status: "complete", removed: 0, retained: 0 };
    // Durable handoff markers precede store writes. Read stores outside the media
    // lock so a queued publication cannot deadlock cleanup's reference reads.
    return await withLocalEventCoverAccess(async () => {
      const candidates = directory.list().filter((item): item is File => {
        if (!(item instanceof File) || item.uri !== prefix + item.name || pinned.has(item.uri) || references.has(item.uri)) return false;
        if (!/^(?:[a-f0-9]{64}\.jpg|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.part)$/.test(item.name)) return false;
        const modified = item.lastModified;
        const created = item.creationTime;
        // Missing timestamps or a clock rollback never authorize deletion.
        if (!Number.isFinite(modified) || !modified || modified <= 0 || modified > startedAt
          || (created !== null && (!Number.isFinite(created) || created <= 0 || created > startedAt))) return false;
        return startedAt - Math.max(modified, created ?? 0) >= RETENTION_MS;
      });
      // No await between the final guards and deletes: a same-runtime writer cannot interleave.
      for (const item of candidates) {
        if (!scope.isCurrent() || preparing || revision !== observedRevision) return { status: "skipped", removed, retained };
        if (item.name.endsWith(".jpg")) {
          if (!canCollectLocalEventCoverWithinAccess(item.uri)) { retained++; continue; }
          try { item.delete(); removed++; removeLocalEventCoverEnrollmentWithinAccess(item.uri); }
          catch { failed = true; }
          continue;
        }
        // A suspended native writer can outlive both its caller and this runtime.
        // Its claim is never expired merely because the scratch file is old.
        const claim = new File(directory, item.name.slice(0, -".part".length) + ".active");
        const claimInfo = claim.info();
        if (claimInfo.uri !== claim.uri || claimInfo.exists !== false) { retained++; continue; }
        const completion = new File(directory, item.name.slice(0, -".part".length) + ".released");
        const completionInfo = completion.info();
        // A missing marker may belong to an older runtime, not an abandoned file.
        if (completionInfo.uri !== completion.uri || completionInfo.exists !== true) { retained++; continue; }
        try { item.delete(); removed++; completion.delete(); } catch { failed = true; }
      }
      return { status: failed ? "skipped" : "complete", removed, retained };
    });
  } catch {
    return { status: "skipped", removed, retained };
  } finally {
    cleaning = false;
  }
}

export async function prepareLocalEventCover(uri: string, scope?: LocalEventCoverScope): Promise<string> {
  if (!uri || /^https?:\/\//i.test(uri)) return uri;
  if (!scope || typeof scope.ownerId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(scope.ownerId)) throw failure();
  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const assertCurrent = () => { if (!active || !scope.isCurrent()) throw failure(); };
  preparing++;
  revision++;
  const operation = async () => {
    assertCurrent();
    const directory = await coverDirectory(scope.ownerId);
    assertCurrent();
    const root = new Directory(Paths.document, "kurdlove-event-covers-v1");
    const prefix = directory.uri.replace(/\/+$/, "") + "/";
    let bytes: Uint8Array<ArrayBuffer>;
    if (uri.startsWith(root.uri.replace(/\/+$/, "") + "/")) {
      // Managed images may be reused only by the same owner/project and exact content hash.
      if (!uri.startsWith(prefix) || !/^[a-f0-9]{64}\.jpg$/.test(uri.slice(prefix.length))) throw failure();
      const existing = new File(uri);
      if (!existing.exists || existing.size < 1 || existing.size > MAX_BYTES) throw failure();
      protectPrivateEventCoverFile(existing.uri);
      bytes = await existing.bytes();
    } else {
      const blob = await imageReferenceToBlob(uri);
      assertCurrent();
      if (blob.type !== "image/jpeg" || blob.size < 1 || blob.size > MAX_BYTES) throw failure();
      bytes = new Uint8Array(await readBlobArrayBuffer(blob));
      if (bytes.byteLength !== blob.size) throw failure();
    }
    assertCurrent();
    if (bytes.byteLength < 3 || bytes.byteLength > MAX_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw failure();
    const checksum = hex(await digest(CryptoDigestAlgorithm.SHA256, bytes));
    assertCurrent();
    const target = new File(directory, checksum + ".jpg");
    if (uri.startsWith(prefix) && uri !== target.uri) throw failure();
    const handoff = () => {
      if (scope.onPrepared) {
        const lease = claimLocalEventCoverWithinAccess(target.uri);
        try { scope.onPrepared(lease); }
        catch (error) { void lease.release().catch(() => undefined); throw error; }
      } else {
        // Callers without an explicit lease still get conservative durable protection.
        pinned.add(target.uri);
        preserveLocalEventCoverWithinAccess(target.uri);
      }
      return target.uri;
    };
    const verify = async () => {
      if (!target.exists || target.size !== bytes.byteLength) throw failure();
      protectPrivateEventCoverFile(target.uri);
      const saved = await target.bytes();
      assertCurrent();
      if (saved.length !== bytes.length || saved.some((value, index) => value !== bytes[index])) throw failure();
    };
    if (target.exists) {
      await verify();
      return handoff();
    }
    preparePrivateEventCoverDirectory(directory.uri);
    assertCurrent();
    directory.create({ intermediates: true, idempotent: true });
    if (scope.onPrepared) enrollLocalEventCoverWithinAccess(target.uri);
    const operationId = randomUUID();
    const claim = new File(directory, operationId + ".active");
    const temporary = new File(directory, operationId + ".part");
    const temporaryUri = temporary.uri;
    let claimed = false;
    let created = false;
    try {
      // Persist ownership before exposing scratch to another runtime's cleanup.
      claim.create();
      claimed = true;
      temporary.create();
      created = true;
      protectPrivateEventCoverFile(temporary.uri);
      temporary.write(bytes);
      protectPrivateEventCoverFile(temporary.uri);
      assertCurrent();
      try { await temporary.move(target, { overwrite: false }); }
      catch { await verify(); } // Lost acknowledgement or another identical save: reconcile bytes.
      await verify();
      return handoff();
    } finally {
      // Never delete the moved target, the picker source, or a possibly referenced cover.
      let scratchReleased = false;
      if (created) {
        try {
          const unfinished = new File(temporaryUri);
          if (unfinished.exists) unfinished.delete();
          scratchReleased = true;
        } catch {
          // The native operation has settled; only its exact scratch may be retried.
          try { new File(directory, operationId + ".released").create(); scratchReleased = true; }
          catch { /* Keep the active claim when completion cannot be recorded. */ }
        }
      }
      // This is the underlying operation's finally, not the caller's timeout.
      if (claimed && scratchReleased) {
        try { if (claim.exists) claim.delete(); } catch { /* An uncertain claim keeps its scratch protected. */ }
      }
    }
  };
  try {
    return await Promise.race([withLocalEventCoverAccess(operation).finally(() => { preparing--; revision++; }), new Promise<never>((_, reject) => {
      timer = setTimeout(() => { active = false; reject(failure()); }, 30_000);
    })]);
  } catch {
    throw failure();
  } finally {
    active = false;
    clearTimeout(timer);
  }
}

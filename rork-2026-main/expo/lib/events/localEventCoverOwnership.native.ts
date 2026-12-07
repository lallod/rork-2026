import { Directory, File, Paths } from "expo-file-system";
import { randomUUID } from "expo-crypto";
import { withLocalEventStorageLock } from "./localEventStorageLock";

export type LocalEventCoverLease = { uri: string; release: () => Promise<void> };
export type LocalEventCoverScope = { ownerId: string; isCurrent: () => boolean; onPrepared?: (lease: LocalEventCoverLease) => void };
const failure = () => new Error("Could not save cover");
let queue: Promise<unknown> = Promise.resolve();
const releases = new Map<string, File>();

function managed(uri: string) {
  const root = new Directory(Paths.document, "kurdlove-event-covers-v1").uri.replace(/\/+$/, "") + "/";
  if (!uri.startsWith(root) || !/^[a-f0-9]{64}\/[a-f0-9]{64}\.jpg$/.test(uri.slice(root.length))) return null;
  const file = new File(uri);
  return { file, directory: new Directory(uri.slice(0, uri.lastIndexOf("/"))), stem: file.name.slice(0, -4) };
}

function presence(file: File): boolean {
  const info = file.info();
  if (info.uri !== file.uri || typeof info.exists !== "boolean") throw failure();
  return info.exists;
}

function emptyMarker(file: File): boolean {
  return presence(file) && file.size === 0;
}

function drainReleases() {
  for (const [uri, marker] of releases) {
    try {
      if (presence(marker)) {
        if (marker.size !== 0) continue;
        marker.delete();
      }
      releases.delete(uri);
    } catch { /* Unknown or failed releases remain protected and retryable. */ }
  }
}

export function withLocalEventCoverAccess<T>(run: () => Promise<T>): Promise<T> {
  const result = queue.then(() => withLocalEventStorageLock("kurdlove_event_cover_lifecycle", async () => {
    drainReleases();
    return run();
  }));
  queue = result.catch(() => undefined);
  return result;
}

export function isManagedLocalEventCover(uri: string): boolean { return managed(uri) !== null; }

// These synchronous helpers are called only while withLocalEventCoverAccess is held.
export function enrollLocalEventCoverWithinAccess(uri: string) {
  const target = managed(uri);
  if (!target || presence(target.file)) throw failure();
  const marker = new File(target.directory, target.stem + ".managed");
  if (presence(marker)) { if (!emptyMarker(marker)) throw failure(); }
  else marker.create();
}

export function claimLocalEventCoverWithinAccess(uri: string): LocalEventCoverLease {
  const target = managed(uri);
  if (!target || !presence(target.file)) throw failure();
  const marker = new File(target.directory, target.stem + "." + randomUUID() + ".ref");
  marker.create();
  let released = false;
  return {
    uri,
    release() {
      if (!released) { released = true; releases.set(marker.uri, marker); }
      return withLocalEventCoverAccess(async () => undefined);
    },
  };
}

export function preserveLocalEventCoverWithinAccess(uri: string) {
  const target = managed(uri);
  if (!target) return;
  const enrolled = new File(target.directory, target.stem + ".managed");
  // Pre-protocol files are never enrolled retroactively and remain retained.
  if (!presence(enrolled)) return;
  if (!emptyMarker(enrolled) || !presence(target.file)) throw failure();
  const marker = new File(target.directory, target.stem + ".durable");
  if (presence(marker)) { if (!emptyMarker(marker)) throw failure(); }
  else marker.create();
}

export async function acquireLocalEventCover(uri: string): Promise<LocalEventCoverLease | null> {
  if (!isManagedLocalEventCover(uri)) return null;
  return withLocalEventCoverAccess(async () => claimLocalEventCoverWithinAccess(uri));
}

export async function preserveLocalEventCovers(uris: readonly string[]): Promise<void> {
  const managedUris = uris.filter(isManagedLocalEventCover);
  if (!managedUris.length) return;
  await withLocalEventCoverAccess(async () => {
    for (const uri of managedUris) preserveLocalEventCoverWithinAccess(uri);
  });
}

export function canCollectLocalEventCoverWithinAccess(uri: string): boolean {
  const target = managed(uri);
  if (!target || !emptyMarker(new File(target.directory, target.stem + ".managed"))) return false;
  if (presence(new File(target.directory, target.stem + ".durable"))) return false;
  // Any remaining claim or unrecognized sibling with this image's stem blocks GC.
  return target.directory.list().every(item => !item.name.startsWith(target.stem + ".")
    || (item instanceof File && (item.uri === uri || item.uri === new File(target.directory, target.stem + ".managed").uri)));
}

export function removeLocalEventCoverEnrollmentWithinAccess(uri: string) {
  const target = managed(uri);
  if (!target || presence(target.file)) throw failure();
  const marker = new File(target.directory, target.stem + ".managed");
  if (emptyMarker(marker)) marker.delete();
}

export function retainLocalEventCoverStoreWithinAccess(uri: string, identity: string) {
  const target = managed(uri);
  if (!target || !/^[a-f0-9]{64}$/.test(identity)) throw failure();
  if (!presence(target.file)) throw failure();
  // Legacy files remain outside automatic collection, including legacy durable markers.
  if (!presence(new File(target.directory, target.stem + ".managed"))) return;
  const marker = new File(target.directory, target.stem + ".store-" + identity);
  if (presence(marker)) { if (!emptyMarker(marker)) throw failure(); }
  else marker.create();
}

export function releaseLocalEventCoverStoreWithinAccess(identity: string, retained: ReadonlySet<string>) {
  if (!/^[a-f0-9]{64}$/.test(identity)) throw failure();
  const root = new Directory(Paths.document, "kurdlove-event-covers-v1");
  if (!root.exists) return;
  const prefix = root.uri.replace(/\/+$/, "") + "/";
  for (const directory of root.list()) {
    if (!(directory instanceof Directory) || !/^[a-f0-9]{64}$/.test(directory.name)
      || directory.uri.replace(/\/+$/, "") !== prefix + directory.name) continue;
    for (const marker of directory.list()) {
      if (!(marker instanceof File) || !new RegExp("^[a-f0-9]{64}\\.store-" + identity + "$").test(marker.name)
        || marker.uri !== directory.uri.replace(/\/+$/, "") + "/" + marker.name) continue;
      const uri = marker.uri.slice(0, -(".store-" + identity).length) + ".jpg";
      if (!retained.has(uri) && emptyMarker(marker)) marker.delete();
    }
  }
}

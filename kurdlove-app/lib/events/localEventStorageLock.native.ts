import { Directory, File, Paths } from "expo-file-system";
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from "expo-crypto";
import { assertStorageProcessReady } from "./storageProcessGuard";

export class LocalEventStorageAccessError extends Error {
  constructor() { super("Could not safely access saved events"); this.name = "LocalEventStorageAccessError"; }
}
const failure = () => new LocalEventStorageAccessError();
const validKey = (key: string) => key === "kurdlove_local_events" || key === "kurdlove_event_cover_lifecycle" || /^kurdlove\.(?:event-(?:recovery|publication)|report-publication|service-publication|service-media-edit)\.v1\.[a-f0-9]{64}$/.test(key);
type OwnedLock = { directory: Directory; marker: File };
const settled = new Map<string, OwnedLock>();

function release(key: string, owned: OwnedLock) {
  try {
    const info = owned.directory.info();
    // Android's directory getter adds a trailing slash that info() can omit.
    if (info.exists !== true || (info.uri !== owned.directory.uri && `${info.uri}/` !== owned.directory.uri)) return;
    const entries = owned.directory.list();
    if (entries.length !== 1 || !(entries[0] instanceof File) || entries[0].uri !== owned.marker.uri) return;
    const marker = owned.marker.info();
    if (marker.uri !== owned.marker.uri || marker.exists !== true || owned.marker.size !== 0) return;
    // Only our empty ownership marker is inside this exact lock directory.
    // No await separates verification and removal; unknown contents stay untouched.
    owned.directory.delete();
    settled.delete(key);
  } catch { /* Retry only this runtime's known, settled lock on its next access. */ }
}

export async function withLocalEventStorageLock<T>(key: string, run: () => Promise<T>): Promise<T> {
  if (!validKey(key)) throw failure();
  let owned: OwnedLock;
  try {
    assertStorageProcessReady();
    const hash = await digestStringAsync(CryptoDigestAlgorithm.SHA256, key);
    if (!/^[a-f0-9]{64}$/.test(hash)) throw failure();
    assertStorageProcessReady();
    const pending = settled.get(key);
    if (pending) release(key, pending);
    const root = new Directory(Paths.document, "kurdlove-event-store-locks-v1");
    root.create({ intermediates: true, idempotent: true });
    const directory = new Directory(root, hash + ".lock");
    // Atomic mkdir, not an exists-then-create check. Never steal an old lock:
    // another runtime's underlying write can outlive its caller or timeout.
    directory.create({ intermediates: false, idempotent: false, overwrite: false });
    const marker = new File(directory, randomUUID() + ".owner");
    marker.create();
    owned = { directory, marker };
  } catch {
    // Ambiguous acquisition is not proof of ownership, so do not remove anything.
    throw failure();
  }
  try {
    return await run();
  } finally {
    // This runs when storage actually settles, not when a caller stops waiting.
    settled.set(key, owned);
    release(key, owned);
  }
}

const validKey = (key: string) => key === "kurdlove_local_events" || key === "kurdlove_event_cover_lifecycle" || /^kurdlove\.(?:event-(?:recovery|publication)|report-publication|service-publication|service-media-edit)\.v1\.[a-f0-9]{64}$/.test(key);

export class LocalEventStorageAccessError extends Error {
  constructor() { super("Could not safely access saved events"); this.name = "LocalEventStorageAccessError"; }
}

export async function withLocalEventStorageLock<T>(key: string, run: () => Promise<T>): Promise<T> {
  if (!validKey(key) || typeof navigator === "undefined" || !navigator.locks?.request) {
    throw new LocalEventStorageAccessError();
  }
  return navigator.locks.request(`kurdlove:event-storage:v1:${key}`, { ifAvailable: true }, async lock => {
    if (!lock) throw new LocalEventStorageAccessError();
    return run();
  });
}

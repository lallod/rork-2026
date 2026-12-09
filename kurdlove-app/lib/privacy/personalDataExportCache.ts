import { File, Paths } from "expo-file-system";
import { randomUUID } from "expo-crypto";
import { AppState, Platform } from "react-native";

export const PERSONAL_DATA_EXPORT_RETENTION_MS = 24 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
const UUID = "[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}";
const ownedName = new RegExp(`^(?:(\\d{13})-)?(?:${UUID}-)?kurdlove-(?:personal-data|draft-text|draft-recovery|message-recovery)-(\\d{4}-\\d{2}-\\d{2})\\.json$`, "iu");
const inFlight = new Set<string>();
const releasedAt = new Map<string, number>();

export function cleanupPersonalDataExportCache(now = Date.now()): void {
  if (Platform.OS === "web") return;
  try {
    const cachePrefix = `${Paths.cache.uri.replace(/\/+$/u, "")}/`;
    for (const item of Paths.cache.list()) {
      if (!(item instanceof File) || inFlight.has(item.uri)) continue;
      try {
        const match = ownedName.exec(item.name);
        if (!match || item.uri !== `${cachePrefix}${item.name}`) continue;
        const metadataTime = Math.max(item.lastModified ?? 0, item.creationTime ?? 0);
        const createdAt = match[1] ? Number(match[1]) : metadataTime || Date.parse(`${match[2]}T23:59:59.999Z`);
        const lastUse = Math.max(createdAt, releasedAt.get(item.uri) ?? 0);
        if (!Number.isFinite(lastUse) || now - lastUse < PERSONAL_DATA_EXPORT_RETENTION_MS) continue;
        item.delete();
        releasedAt.delete(item.uri);
      } catch {
        // A locked/unavailable file is retried on the next foreground sweep.
      }
    }
    for (const [uri, time] of releasedAt) {
      if (now - time >= PERSONAL_DATA_EXPORT_RETENTION_MS) releasedAt.delete(uri);
    }
  } catch {
    // Cache access can be unavailable while the device is locked.
  }
}

export async function sharePersonalDataExportFile(
  fileName: string,
  json: string,
  share: (uri: string) => Promise<void>,
): Promise<void> {
  if (!/^kurdlove-(?:personal-data|draft-text|draft-recovery|message-recovery)-\d{4}-\d{2}-\d{2}\.json$/u.test(fileName)) {
    throw new Error("Could not create your data export.");
  }
  cleanupPersonalDataExportCache();
  const file = new File(Paths.cache, `${Date.now()}-${randomUUID()}-${fileName}`);
  let created = false;
  let shared = false;
  inFlight.add(file.uri);
  try {
    file.create();
    created = true;
    file.write(json);
    shared = true;
    await share(file.uri);
  } finally {
    inFlight.delete(file.uri);
    if (created && shared) {
      // Android's chooser can finish before the receiving app reads the file.
      // Retain a bounded grace period after success, cancellation, or share errors.
      releasedAt.set(file.uri, Date.now());
    } else if (created) {
      try { file.delete(); } catch { /* The scheduled sweep retries cleanup. */ }
    }
  }
}

export function startPersonalDataExportCleanup(): () => void {
  if (Platform.OS === "web") return () => {};
  cleanupPersonalDataExportCache();
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "active") cleanupPersonalDataExportCache();
  });
  const interval = setInterval(() => {
    if (AppState.currentState === "active") cleanupPersonalDataExportCache();
  }, CLEANUP_INTERVAL_MS);
  return () => {
    subscription.remove();
    clearInterval(interval);
  };
}

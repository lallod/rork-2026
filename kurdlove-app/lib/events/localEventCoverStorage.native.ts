import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import type { CoverStorage, CoverWriteGuard } from "./localEventCoverStorage";
import { storedEventCoverReferences } from "./localEventCoverReferences";
import { isManagedLocalEventCover, retainLocalEventCoverStoreWithinAccess,
  releaseLocalEventCoverStoreWithinAccess, withLocalEventCoverAccess } from "./localEventCoverOwnership.native";

const queues = new Map<string, Promise<unknown>>();

export function createLocalEventCoverStorage<T extends CoverStorage>(storage: T) {
  const runMutation = async (key: string, value: string | null, explicit?: readonly string[], source?: string, beforeWrite?: CoverWriteGuard) => {
    const parsed = value === null ? { references: [], complete: true }
      : explicit ? { references: explicit.filter(isManagedLocalEventCover), complete: true }
      : storedEventCoverReferences(key, source ?? value, isManagedLocalEventCover);
    const identity = await digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify(["event-cover-store-v1", key]));
    if (!/^[a-f0-9]{64}$/.test(identity)) throw new Error("Could not save cover");
    return withLocalEventCoverAccess(async () => {
      // Waiting for another cover operation may invalidate the caller or its saved snapshot.
      if (beforeWrite) await beforeWrite();
      for (const uri of parsed.references) retainLocalEventCoverStoreWithinAccess(uri, identity);
      let failed = false;
      let error: unknown;
      try {
        if (value === null) await storage.removeItem(key);
        else await storage.setItem(key, value);
      } catch (caught) { failed = true; error = caught; }
      // Uncertain writes keep both old and new claims. A later confirmed write
      // reconciles this exact store's markers, including earlier lost acknowledgements.
      try {
        if (parsed.complete && await storage.getItem(key) === value) {
          releaseLocalEventCoverStoreWithinAccess(identity, new Set(parsed.references));
        }
      } catch { /* A successful storage write is not rolled back by cleanup failure. */ }
      if (failed) throw error;
    });
  };
  const mutate = (key: string, value: string | null, explicit?: readonly string[], source?: string, beforeWrite?: CoverWriteGuard) => {
    const references = explicit ? [...explicit] : undefined;
    const operation = (queues.get(key) ?? Promise.resolve()).catch(() => undefined)
      .then(() => runMutation(key, value, references, source, beforeWrite));
    queues.set(key, operation);
    const settled = () => { if (queues.get(key) === operation) queues.delete(key); };
    void operation.then(settled, settled);
    return operation;
  };
  return Object.assign(Object.create(storage) as T, {
    setItem: (key: string, value: string) => mutate(key, value),
    removeItem: (key: string) => mutate(key, null),
    removeItemWithGuard: (key: string, beforeRemove: CoverWriteGuard) => mutate(key, null, undefined, undefined, beforeRemove),
    setItemWithCoverReferences: (key: string, value: string, references: readonly string[]) => mutate(key, value, references),
    setItemWithCoverSource: (key: string, value: string, source: string, beforeWrite?: CoverWriteGuard) => mutate(key, value, undefined, source, beforeWrite),
    // Repair missing claims from older encrypted writers without rewriting or releasing data.
    retainItemCoverSource: async (key: string, expected: string, source: string) => {
      const parsed = storedEventCoverReferences(key, source, isManagedLocalEventCover);
      if (!parsed.references.length) return;
      const identity = await digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify(["event-cover-store-v1", key]));
      if (!/^[a-f0-9]{64}$/.test(identity)) throw new Error("Could not save cover");
      await withLocalEventCoverAccess(async () => {
        if (await storage.getItem(key) !== expected) return;
        for (const uri of parsed.references) retainLocalEventCoverStoreWithinAccess(uri, identity);
      });
    },
  });
}

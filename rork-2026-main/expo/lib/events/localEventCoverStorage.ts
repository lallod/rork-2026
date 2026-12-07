export type CoverStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
};
export type CoverWriteGuard = () => void | Promise<void>;

export function createLocalEventCoverStorage<T extends CoverStorage>(storage: T) {
  return Object.assign(Object.create(storage) as T, {
    removeItemWithGuard: async (key: string, beforeRemove: CoverWriteGuard) => {
      await beforeRemove();
      await storage.removeItem(key);
    },
    setItemWithCoverReferences: (key: string, value: string, _references: readonly string[]) => storage.setItem(key, value),
    setItemWithCoverSource: async (key: string, value: string, _source: string, beforeWrite?: CoverWriteGuard) => {
      if (beforeWrite) await beforeWrite();
      await storage.setItem(key, value);
    },
    retainItemCoverSource: async (_key: string, _expected: string, _source: string) => {},
  });
}

import AsyncStorage from "@react-native-async-storage/async-storage";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";

const MAX_SOCIAL_CHARACTERS = 2_000_000;
type ReadGuard = () => void;

export function assertSocialId(value: unknown): asserts value is string {
  if (typeof value !== "string" || !value.trim() || value !== value.trim()) {
    throw new Error("LOCAL_SOCIAL_ID_INVALID");
  }
}

// These collections are device-local, not evidence of a live account or server project.
// Each address owns one queue, including reads that migrate its existing plaintext.
export function createLocalSocialStore<T>(address: string, validate: (value: unknown) => T[]) {
  let queue: Promise<void> = Promise.resolve();
  const unavailable = () => new Error("LOCAL_SOCIAL_STORAGE_UNAVAILABLE");
  const enqueue = <R>(operation: () => Promise<R>): Promise<R> => {
    const result = queue.then(operation);
    queue = result.then(() => undefined, () => undefined);
    return result;
  };
  const parse = (decoded: string) => {
    if (decoded.length > MAX_SOCIAL_CHARACTERS) throw unavailable();
    return validate(JSON.parse(decoded));
  };
  const assertSnapshot = async (expected: string | null, guard: ReadGuard) => {
    if (await AsyncStorage.getItem(address) !== expected) throw unavailable();
    guard();
  };
  const load = async (guard: ReadGuard) => {
    guard();
    const raw = await AsyncStorage.getItem(address);
    guard();
    if (raw === null) return { raw, decoded: null, items: [] as T[] };
    let decoded: string;
    try { decoded = await readDraftRecord(address, raw, MAX_SOCIAL_CHARACTERS); }
    catch { throw unavailable(); }
    const items = parse(decoded);
    await assertSnapshot(raw, guard);
    return { raw, decoded, items };
  };
  const write = async (expected: string | null, decoded: string, guard: ReadGuard) => {
    parse(decoded);
    try {
      // A rejected acknowledgement remains uncertain. Retry the desired state, not a toggle.
      await writeDraftRecord(address, expected, decoded, MAX_SOCIAL_CHARACTERS,
        () => assertSnapshot(expected, guard), false);
    } catch { throw unavailable(); }
  };
  const migrate = async (snapshot: Awaited<ReturnType<typeof load>>, guard: ReadGuard) => {
    if (snapshot.raw !== null && snapshot.decoded !== null
      && needsDraftEncryption(snapshot.raw, MAX_SOCIAL_CHARACTERS)) {
      await write(snapshot.raw, snapshot.decoded, guard);
    }
    guard();
  };
  return {
    read(guard: ReadGuard = () => {}): Promise<T[]> {
      return enqueue(async () => {
        const snapshot = await load(guard);
        await migrate(snapshot, guard);
        return snapshot.items;
      });
    },
    update<R>(change: (items: T[]) => { items: T[]; result: R }): Promise<R> {
      return enqueue(async () => {
        const guard = () => {};
        const snapshot = await load(guard);
        const next = change(snapshot.items);
        if (next.items === snapshot.items) await migrate(snapshot, guard);
        else await write(snapshot.raw, JSON.stringify(next.items), guard);
        return next.result;
      });
    },
  };
}

import AsyncStorage from "@react-native-async-storage/async-storage";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";

const MAX_CHARACTERS = 2_000_000;

// Feed collections share the same migration/commit contract, but have separate queues and keys.
export function createLocalFeedStore<T>(address: string, assertRows: (value: unknown) => asserts value is T[]) {
  let queue: Promise<unknown> = Promise.resolve();

  function parse(decoded: string): T[] {
    if (decoded.length > MAX_CHARACTERS) throw new Error("LOCAL_FEED_STORE_TOO_LARGE");
    const rows: unknown = JSON.parse(decoded);
    assertRows(rows);
    return rows;
  }

  function checkAbort(signal?: AbortSignal) {
    if (signal?.aborted) throw new Error("LOCAL_FEED_READ_CANCELLED");
  }

  async function assertSnapshot(expected: string | null, signal?: AbortSignal) {
    checkAbort(signal);
    if (await AsyncStorage.getItem(address) !== expected) throw new Error("LOCAL_FEED_STORE_CHANGED");
    checkAbort(signal);
  }

  function snapshot(rows: T[]): T[] {
    assertRows(rows);
    return parse(JSON.stringify(rows));
  }

  function run<R>(operation: (rows: T[], save: (next: T[]) => Promise<void>) => R | Promise<R>, signal?: AbortSignal): Promise<R> {
    const pending = queue.then(async () => {
      checkAbort(signal);
      const raw = await AsyncStorage.getItem(address);
      checkAbort(signal);
      const decoded = raw === null ? null : await readDraftRecord(address, raw, MAX_CHARACTERS);
      const rows = decoded === null ? [] : parse(decoded);
      await assertSnapshot(raw, signal);
      let written = false;
      const write = async (value: string) => {
        if (written) throw new Error("LOCAL_FEED_DUPLICATE_COMMIT");
        parse(value);
        await writeDraftRecord(address, raw, value, MAX_CHARACTERS, () => assertSnapshot(raw, signal), false);
        written = true;
        checkAbort(signal);
      };
      const result = await operation(rows, next => write(JSON.stringify(snapshot(next))));
      if (!written && raw !== null && decoded !== null && needsDraftEncryption(raw, MAX_CHARACTERS)) {
        await write(decoded);
      }
      checkAbort(signal);
      return result;
    });
    queue = pending.catch(() => undefined);
    return pending;
  }

  return { run, snapshot };
}

import AsyncStorage from "@react-native-async-storage/async-storage";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";

const MAX_CHARACTERS = 2_000_000;

export function isPrivateLocalId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

// Local service/member records have different shapes but the same per-address commit contract.
export function createPrivateLocalStore<T>(
  address: string, assertValid: (value: unknown) => asserts value is T, empty: () => T,
) {
  let queue: Promise<unknown> = Promise.resolve();
  function parse(decoded: string): T {
    if (decoded.length > MAX_CHARACTERS) throw new Error("LOCAL_RECORD_TOO_LARGE");
    const value: unknown = JSON.parse(decoded);
    assertValid(value);
    return value;
  }
  function snapshot(value: T): T {
    assertValid(value);
    return parse(JSON.stringify(value));
  }
  function run<R>(operation: (value: T, save: (next: T) => Promise<void>) => Promise<R> | R): Promise<R> {
    const pending = queue.then(async () => {
      const raw = await AsyncStorage.getItem(address);
      const decoded = raw === null ? null : await readDraftRecord(address, raw, MAX_CHARACTERS);
      const value = decoded === null ? empty() : parse(decoded);
      const assertCurrent = async () => {
        if (await AsyncStorage.getItem(address) !== raw) throw new Error("LOCAL_RECORD_CHANGED");
      };
      await assertCurrent();
      let written = false;
      const write = async (next: string) => {
        if (written) throw new Error("LOCAL_RECORD_DUPLICATE_COMMIT");
        parse(next);
        await writeDraftRecord(address, raw, next, MAX_CHARACTERS, assertCurrent, false);
        written = true;
      };
      const result = await operation(value, next => write(JSON.stringify(snapshot(next))));
      if (!written && raw !== null && decoded !== null && needsDraftEncryption(raw, MAX_CHARACTERS)) await write(decoded);
      return result;
    });
    queue = pending.catch(() => undefined);
    return pending;
  }
  return { run, snapshot };
}

import AsyncStorage from "@react-native-async-storage/async-storage";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";

const unavailable = () => new Error("Could not load profile");
export type LocalProfileGuard = () => boolean;

// These are device-local demo records, not evidence of a live account or project owner.
export function createLocalProfileStore<T>(
  key: string, maxCharacters: number, parse: (value: unknown) => T | null,
  canReplace: (previous: T, next: T) => boolean,
) {
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <R>(run: () => Promise<R>): Promise<R> => {
    const result = queue.catch(() => undefined).then(run);
    queue = result.then(() => undefined, () => undefined);
    return result;
  };
  const current = (isCurrent: LocalProfileGuard) => { if (!isCurrent()) throw unavailable(); };
  const decode = (value: string) => {
    if (value.length > maxCharacters) throw unavailable();
    const parsed = parse(JSON.parse(value));
    if (parsed === null) throw unavailable();
    return parsed;
  };
  const snapshot = async (raw: string | null, isCurrent: LocalProfileGuard) => {
    current(isCurrent);
    if (await AsyncStorage.getItem(key) !== raw) throw unavailable();
    current(isCurrent);
  };
  const read = async (isCurrent: LocalProfileGuard) => {
    current(isCurrent);
    const raw = await AsyncStorage.getItem(key);
    current(isCurrent);
    if (raw === null) return { raw, decoded: null, value: null };
    const decoded = await readDraftRecord(key, raw, maxCharacters);
    const value = decode(decoded);
    await snapshot(raw, isCurrent);
    return { raw, decoded, value };
  };
  const write = async (raw: string | null, decoded: string, isCurrent: LocalProfileGuard) => {
    current(isCurrent);
    await writeDraftRecord(key, raw, decoded, maxCharacters, () => snapshot(raw, isCurrent), false);
    current(isCurrent);
  };
  return {
    read: (isCurrent: LocalProfileGuard = () => true): Promise<T | null> => serial(async () => {
      try {
        const stored = await read(isCurrent);
        if (stored.raw !== null && stored.decoded !== null && needsDraftEncryption(stored.raw, maxCharacters)) {
          await write(stored.raw, stored.decoded, isCurrent);
        }
        return stored.value;
      } catch { throw unavailable(); }
    }),
    write: async (value: T, isCurrent: LocalProfileGuard = () => true): Promise<void> => {
      let decoded: string;
      let next: T;
      try {
        current(isCurrent);
        decoded = JSON.stringify(value);
        next = decode(decoded);
      } catch { throw unavailable(); }
      return serial(async () => {
        try {
          const previous = await read(isCurrent);
          if (previous.value !== null && !canReplace(previous.value, next)) throw unavailable();
          await write(previous.raw, decoded, isCurrent);
        } catch { throw unavailable(); }
      });
    },
  };
}

export function isLocalProfileRecord(value: unknown): value is Record<string, unknown> & { id: string; name: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || !record.id.trim() || typeof record.name !== "string") return false;
  const fields = (object: Record<string, unknown>, keys: string[], valid: (item: unknown) => boolean) =>
    keys.every(key => object[key] === undefined || valid(object[key]));
  const text = (item: unknown) => typeof item === "string";
  const number = (item: unknown) => typeof item === "number" && Number.isFinite(item);
  const flag = (item: unknown) => typeof item === "boolean";
  const texts = (item: unknown) => Array.isArray(item) && item.every(text);
  if (!fields(record, ["birthDate", "gender", "location", "region", "hometown", "bio", "avatar", "lastActive",
    "distance", "occupation", "education", "aboutMe", "zodiacSign", "personalityType", "profileVisibility",
    "role", "accountStatus", "syntheticDisclosure", "photoAccessLevel"], text)
    || !fields(record, ["age", "latitude", "longitude", "compatibility"], number)
    || !fields(record, ["verified", "premium", "online", "isSynthetic", "canRequestPhotoAccess"], flag)
    || !fields(record, ["photos", "interests"], texts)) return false;
  for (const key of ["kurdishCulture", "dating"]) {
    const nested = record[key];
    if (nested === undefined) continue;
    if (!nested || typeof nested !== "object" || Array.isArray(nested)) return false;
    const data = nested as Record<string, unknown>;
    if (key === "kurdishCulture") {
      if (!fields(data, ["dialect", "tribe", "newrozCelebration", "motherTongueLevel", "diasporaGeneration", "connectionToHomeland"], text)
        || !fields(data, ["traditionalDance", "favoriteKurdishFood", "favoriteKurdishMusic", "kurdishValues", "kurdishHeroes", "otherLanguages"], texts)) return false;
    } else if (!fields(data, ["lookingFor", "relationshipStatus", "height", "bodyType", "smoking", "drinking", "religion", "religiousLevel", "wantsChildren", "loveLanguage", "idealDate"], text)
      || !fields(data, ["familyOriented"], flag) || !fields(data, ["dealbreakers", "greenFlags", "genderPreferences", "regionPreferences"], texts)
      || !fields(data, ["preferredMinAge", "preferredMaxAge", "preferredMaxDistanceKm"], number)) return false;
  }
  return true;
}

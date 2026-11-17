import RawStorage from "@react-native-async-storage/async-storage";
import { toByteArray } from "base64-js";
import { createLocalEventCoverStorage } from "@/lib/events/localEventCoverStorage";
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync, CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const FORMAT = "kurdlove.private-draft";
const AsyncStorage = createLocalEventCoverStorage(RawStorage);
const KEY_PREFIX = "kurdlove.private-draft.v1";
const options = { keychainService: KEY_PREFIX, keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const failure = () => new Error("Draft storage unavailable");
const context = (address: string) => new TextEncoder().encode(JSON.stringify([FORMAT, 1, address]));

function envelope(raw: string, maxCharacters: number): { version: number; format: string; combined: string } | null {
  // UTF-8 takes at most three bytes per UTF-16 code unit, before base64 and the GCM envelope.
  if (raw.length > maxCharacters * 4 + 512) throw failure();
  let value;
  try { value = JSON.parse(raw); } catch {
    // Our encrypted writer puts the format discriminator first. A truncated encrypted
    // record must not be offered as an explicitly discardable legacy plaintext draft.
    if (raw.startsWith('{"format":')) throw failure();
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (!Object.hasOwn(value, "format") && !Object.hasOwn(value, "combined")) return null;
  if (value.format !== FORMAT || value.version !== 1 || Object.keys(value).sort().join(",") !== "combined,format,version"
    || typeof value.combined !== "string" || value.combined.length < 40 || value.combined.length % 4 !== 0
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(value.combined)) throw failure();
  return value;
}

async function encryptionKey(address: string, create: boolean) {
  if (!await SecureStore.isAvailableAsync()) throw failure();
  const hash = await digestStringAsync(CryptoDigestAlgorithm.SHA256, address);
  const name = `${KEY_PREFIX}.${hash}`;
  let saved = await SecureStore.getItemAsync(name, options);
  if (saved === null && create) {
    const generated = await AESEncryptionKey.generate();
    const encoded = await generated.encoded("hex");
    try { await SecureStore.setItemAsync(name, encoded, options); }
    catch { if (await SecureStore.getItemAsync(name, options) !== encoded) throw failure(); }
    saved = await SecureStore.getItemAsync(name, options);
    if (saved !== encoded) throw failure();
  }
  if (!saved || !/^[a-f0-9]{64}$/i.test(saved)) throw failure();
  return AESEncryptionKey.import(saved, "hex");
}

export function needsDraftEncryption(raw: string, maxCharacters: number): boolean {
  return Platform.OS !== "web" && envelope(raw, maxCharacters) === null;
}

export async function readDraftRecord(address: string, raw: string, maxCharacters: number): Promise<string> {
  if (Platform.OS === "web") return raw;
  try {
    const sealed = envelope(raw, maxCharacters);
    if (!sealed) return raw; // The caller must validate the complete legacy schema and ownership.
    const key = await encryptionKey(address, false);
    const bytes = await aesDecryptAsync(AESSealedData.fromCombined(toByteArray(sealed.combined)), key, { additionalData: context(address) });
    const value = new TextDecoder().decode(bytes);
    if (value.length > maxCharacters) throw failure();
    await AsyncStorage.retainItemCoverSource(address, raw, value);
    return value;
  } catch { throw failure(); }
}

// The owning store serializes the full read/validate/write transaction. Keep the same address:
// replacing one item avoids a crash window with separate plaintext and ciphertext authorities.
export async function writeDraftRecord(
  address: string, expected: string | null, value: string, maxCharacters: number,
  assertCurrent: () => void | Promise<void>,
  reconcileAcknowledgement = true,
  referenceSource = value,
): Promise<string> {
  if (value.length > maxCharacters) throw failure();
  let stored = value;
  if (Platform.OS !== "web") {
    try {
      const key = await encryptionKey(address, expected === null || envelope(expected, maxCharacters) === null);
      const sealed = await aesEncryptAsync(new TextEncoder().encode(value), key, { additionalData: context(address) });
      stored = JSON.stringify({ format: FORMAT, version: 1, combined: await sealed.combined("base64") });
      // Re-read the persisted key and authenticate before replacing the only original copy.
      if (await readDraftRecord(address, stored, maxCharacters) !== value) throw failure();
    } catch { throw failure(); }
  }
  if (await AsyncStorage.getItem(address) !== expected) throw new Error("Draft changed in another window");
  await assertCurrent();
  // Claims are derived in memory before encryption hides the referenced local files.
  let writeApproved = false;
  try {
    await AsyncStorage.setItemWithCoverSource(address, stored, referenceSource, async () => {
      if (await AsyncStorage.getItem(address) !== expected) throw new Error("Draft changed in another window");
      await assertCurrent();
      writeApproved = true;
    });
  }
  catch (error) {
    if (!writeApproved || !reconcileAcknowledgement || await AsyncStorage.getItem(address) !== stored) throw Platform.OS === "web" ? error : failure();
  }
  if (await AsyncStorage.getItem(address) !== stored) throw new Error("Draft changed while saving");
  if (await readDraftRecord(address, stored, maxCharacters) !== value) throw failure();
  return stored;
}

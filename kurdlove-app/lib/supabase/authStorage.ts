import AsyncStorage from "@react-native-async-storage/async-storage";
import { toByteArray } from "base64-js";
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync, CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const PREFIX = "kurdlove.supabase.auth.v1";
const REMOVED = JSON.stringify({ version: 1, removed: true });
const keyOptions = {
  keychainService: "kurdlove.supabase.auth",
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};
const operations = new Map<string, Promise<unknown>>();

function storageError() {
  return new Error("Could not access secure sign-in storage. Please try again.");
}

async function storageNames(key: string) {
  const hash = await digestStringAsync(CryptoDigestAlgorithm.SHA256, key);
  return { encrypted: `${PREFIX}.${hash}`, secret: `${PREFIX}.${hash}.key` };
}

function authenticatedContext(key: string) {
  return new TextEncoder().encode(`${PREFIX}:${key}`);
}

async function requireSecureStore() {
  if (!await SecureStore.isAvailableAsync()) throw storageError();
}

async function writeEncrypted(key: string, value: string, names: Awaited<ReturnType<typeof storageNames>>) {
  await requireSecureStore();
  const savedKey = await SecureStore.getItemAsync(names.secret, keyOptions);
  const encryptionKey = savedKey
    ? await AESEncryptionKey.import(savedKey, "hex")
    : await AESEncryptionKey.generate();
  if (!savedKey) {
    await SecureStore.setItemAsync(names.secret, await encryptionKey.encoded("hex"), keyOptions);
  }
  const sealed = await aesEncryptAsync(new TextEncoder().encode(value), encryptionKey, {
    additionalData: authenticatedContext(key),
  });
  const envelope = JSON.stringify({ version: 1, combined: await sealed.combined("base64") });
  await AsyncStorage.setItem(names.encrypted, envelope);
  // Retain the legacy session until the encrypted replacement is committed.
  await AsyncStorage.removeItem(key);
}

async function readNative(key: string): Promise<string | null> {
  const names = await storageNames(key);
  const stored = await AsyncStorage.getItem(names.encrypted);
  if (stored !== null) {
    if (stored === REMOVED) {
      // An interrupted sign-out must never migrate a leftover plaintext session.
      await AsyncStorage.removeItem(key);
      return null;
    }
    let combined: string | undefined;
    try {
      const envelope = JSON.parse(stored);
      if (envelope?.version === 1 && typeof envelope.combined === "string") combined = envelope.combined;
    } catch { /* Corrupt records require a new sign-in, never a legacy fallback. */ }
    if (!combined) {
      await removeNative(key);
      return null;
    }
    await requireSecureStore();
    const savedKey = await SecureStore.getItemAsync(names.secret, keyOptions);
    if (!savedKey) {
      // Restoring a device backup cannot restore its device-bound encryption key.
      await removeNative(key);
      return null;
    }
    let plaintext: Uint8Array;
    try {
      plaintext = await aesDecryptAsync(
        // Android's native bridge requires bytes even though the JS API also accepts strings.
        AESSealedData.fromCombined(toByteArray(combined)),
        await AESEncryptionKey.import(savedKey, "hex"),
        { additionalData: authenticatedContext(key) },
      );
    } catch {
      await removeNative(key);
      return null;
    }
    await AsyncStorage.removeItem(key);
    return new TextDecoder().decode(plaintext);
  }
  const legacy = await AsyncStorage.getItem(key);
  if (legacy !== null) await writeEncrypted(key, legacy, names);
  return legacy;
}

async function removeNative(key: string) {
  const names = await storageNames(key);
  await AsyncStorage.setItem(names.encrypted, REMOVED);
  await AsyncStorage.removeItem(key);
  await SecureStore.deleteItemAsync(names.secret, keyOptions);
}

function serialize<T>(key: string, run: () => Promise<T>): Promise<T> {
  const operation = (operations.get(key) ?? Promise.resolve()).catch(() => undefined).then(run).catch(() => {
    // Do not expose native errors, session contents, or key material to UI/logs.
    throw storageError();
  });
  operations.set(key, operation);
  const release = () => { if (operations.get(key) === operation) operations.delete(key); };
  void operation.then(release, release);
  return operation;
}

export const authStorage = {
  getItem(key: string): Promise<string | null> {
    return Platform.OS === "web" ? AsyncStorage.getItem(key) : serialize(key, () => readNative(key));
  },
  setItem(key: string, value: string): Promise<void> {
    return Platform.OS === "web" ? AsyncStorage.setItem(key, value) : serialize(key, async () => {
      await writeEncrypted(key, value, await storageNames(key));
    });
  },
  removeItem(key: string): Promise<void> {
    return Platform.OS === "web" ? AsyncStorage.removeItem(key) : serialize(key, () => removeNative(key));
  },
};

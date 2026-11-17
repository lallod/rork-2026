import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const AUTH_TOKEN_KEY = "kurdlove-api-token";

let inMemoryToken: string | null = null;

async function canUseSecureStore() {
  if (Platform.OS === "web") {
    return false;
  }

  try {
    return await SecureStore.isAvailableAsync();
  } catch {
    return false;
  }
}

export async function setAuthToken(token: string | null) {
  inMemoryToken = token;
  const useSecureStore = await canUseSecureStore();

  if (token) {
    if (useSecureStore) {
      await SecureStore.setItemAsync(AUTH_TOKEN_KEY, token);
      await AsyncStorage.removeItem(AUTH_TOKEN_KEY);
      return;
    }

    await AsyncStorage.setItem(AUTH_TOKEN_KEY, token);
    return;
  }

  if (useSecureStore) {
    await SecureStore.deleteItemAsync(AUTH_TOKEN_KEY);
  }
  await AsyncStorage.removeItem(AUTH_TOKEN_KEY);
}

export async function getAuthToken() {
  if (inMemoryToken) {
    return inMemoryToken;
  }

  if (await canUseSecureStore()) {
    inMemoryToken = await SecureStore.getItemAsync(AUTH_TOKEN_KEY);
    if (inMemoryToken) {
      return inMemoryToken;
    }

    const legacyToken = await AsyncStorage.getItem(AUTH_TOKEN_KEY);
    if (legacyToken) {
      inMemoryToken = legacyToken;
      await SecureStore.setItemAsync(AUTH_TOKEN_KEY, legacyToken);
      await AsyncStorage.removeItem(AUTH_TOKEN_KEY);
      return inMemoryToken;
    }

    return null;
  }

  inMemoryToken = await AsyncStorage.getItem(AUTH_TOKEN_KEY);
  return inMemoryToken;
}

export async function clearAuthToken() {
  await setAuthToken(null);
}

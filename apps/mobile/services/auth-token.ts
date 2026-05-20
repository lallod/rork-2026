import AsyncStorage from "@react-native-async-storage/async-storage";

const AUTH_TOKEN_KEY = "kurdlove-api-token";

let inMemoryToken: string | null = null;

export async function setAuthToken(token: string | null) {
  inMemoryToken = token;

  if (token) {
    await AsyncStorage.setItem(AUTH_TOKEN_KEY, token);
    return;
  }

  await AsyncStorage.removeItem(AUTH_TOKEN_KEY);
}

export async function getAuthToken() {
  if (inMemoryToken) {
    return inMemoryToken;
  }

  inMemoryToken = await AsyncStorage.getItem(AUTH_TOKEN_KEY);
  return inMemoryToken;
}

export async function clearAuthToken() {
  await setAuthToken(null);
}

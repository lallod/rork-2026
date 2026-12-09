import Constants from "expo-constants";
import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import { getApiBaseUrl } from "@/lib/api/client";
import { resolveApiAuthStorageScope } from "@/lib/api/authStorageScope";

export type PushStorageOptions = { registerDevice?: boolean };

function readEnvironment() {
  try {
    const auth = resolveApiAuthStorageScope({
      provider: process.env.EXPO_PUBLIC_AUTH_PROVIDER,
      supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL,
      supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
      apiBaseUrl: getApiBaseUrl(),
    });
    if (!auth) return null;
    const candidates: unknown[] = [Constants.expoConfig?.extra?.eas?.projectId,
      Constants.easConfig?.projectId, process.env.EXPO_PUBLIC_EAS_PROJECT_ID];
    const projects = candidates.filter(value => value !== undefined && value !== null);
    if (projects.some(value => typeof value !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))) return null;
    const projectId = (projects[0] as string | undefined)?.toLowerCase() ?? null;
    if (projects.some(value => (value as string).toLowerCase() !== projectId)) return null;
    return { identity: JSON.stringify([auth.identity, projectId]), projectId };
  } catch { return null; }
}

const environment = readEnvironment();
let environmentInvalidated = false;

export function capturePushStorageScope(userId: string, options: PushStorageOptions = {}, surface = "native") {
  const registerDevice = options.registerDevice !== false;
  const identity = JSON.stringify([3, environment?.identity, surface, registerDevice ? "live" : "local", userId]);
  let name: Promise<string> | undefined;
  const assertCurrent = () => {
    if (!environment || readEnvironment()?.identity !== environment.identity) environmentInvalidated = true;
    if (environmentInvalidated || typeof userId !== "string" || !userId.trim() || userId !== userId.trim()
      || userId.length > 128 || /[\x00-\x1f\x7f]/.test(userId)) {
      throw new Error("Could not update notification setting");
    }
  };
  return {
    identity, userId, registerDevice, projectId: environment?.projectId ?? null, assertCurrent,
    async key(kind: "registration" | "removal") {
      assertCurrent();
      name ??= digestStringAsync(CryptoDigestAlgorithm.SHA256, identity).then(hash => {
        if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("Could not update notification setting");
        return `kurdlove.push.v3.${hash}`;
      }).catch(error => { name = undefined; throw error; });
      const prefix = await name;
      assertCurrent();
      return `${prefix}.${kind}`;
    },
  };
}

export type PushStorageScope = ReturnType<typeof capturePushStorageScope>;

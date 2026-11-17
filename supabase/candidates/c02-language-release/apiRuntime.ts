// Inactive fixed-API runtime. This module has no SQL driver, DB login or deployment side effect.
import { parseLanguageRuntimeConfig, LANGUAGE_RELEASE_PATH, LANGUAGE_STAGING_PROJECT } from "./runtimeConfig.ts";
import { startLanguageHttpRuntime } from "./runtimeHttp.ts";
import { createNodeLanguageReleaseApiServer } from "./apiServer.ts";

export const LANGUAGE_API_RUNTIME_POLICY = Object.freeze({
  maxReleaseInFlight: 1, maxResponseBytes: 64 * 1024, shutdownGraceMs: 5000,
});
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export function parseLanguageApiRuntimeConfig(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid API runtime configuration");
  const value = input as Record<string, unknown>;
  const keys = ["format", "projectRef", "releaseEnabled", "apiOrigin", "adminOrigin", "publicKey", "port", "build", "producerKeyId"];
  if (Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key)) ||
    value.format !== "kurdlove.language-api-runtime.v1" ||
    (value.releaseEnabled === true ? typeof value.producerKeyId !== "string" || value.producerKeyId.length !== 36 || !uuid.test(value.producerKeyId)
      : value.producerKeyId !== null || value.publicKey !== "")) throw new Error("Invalid API runtime configuration");
  const { producerKeyId: _keyId, ...rest } = value;
  const transport = parseLanguageRuntimeConfig({ ...rest, format: "kurdlove.language-runtime.v1", deliveryEnabled: false });
  if (transport.publicKey.length > 4096) throw new Error("Invalid API runtime configuration");
  return { transport, producerKeyId: value.producerKeyId as string | null };
}

export async function startLanguageApiRuntime(input: unknown, producerKey?: Uint8Array, fetcher: typeof fetch = fetch) {
  const { transport: config, producerKeyId } = parseLanguageApiRuntimeConfig(input);
  if (config.releaseEnabled ? !(producerKey instanceof Uint8Array) || producerKey.byteLength !== 32 || !producerKey.some(byte => byte !== 0)
    : producerKey !== undefined) throw new Error("Invalid API runtime key input");
  const api = createNodeLanguageReleaseApiServer({ enabled: config.releaseEnabled, build: config.build,
    adminOrigin: config.adminOrigin, basePath: LANGUAGE_RELEASE_PATH,
    authOrigin: `https://${LANGUAGE_STAGING_PROJECT}.supabase.co`, publicKey: config.publicKey || "disabled",
    ...(config.releaseEnabled ? { producer: { keyId: producerKeyId!, key: producerKey! } } : {}) }, fetcher);
  return startLanguageHttpRuntime(config, {
    release: { handle: api.handle, close: async () => { api.close(); } },
    delivery: { handle: async () => new Response(null, { status: 404 }), close: async () => {} },
  }, LANGUAGE_API_RUNTIME_POLICY);
}

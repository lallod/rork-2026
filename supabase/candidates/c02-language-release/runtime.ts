// Private loopback listener behind an HTTPS reverse proxy. Importing this file starts nothing.
import { startLanguageHttpRuntime } from "./runtimeHttp.ts";
import { createNodeLanguageReleaseServer } from "./server.ts";
import { createNodeLanguageDeliveryServer } from "./deliveryServer.ts";
import { createLanguageSqlPool } from "./pool.ts";
import { LANGUAGE_RELEASE_PATH, LANGUAGE_STAGING_PROJECT, languageRuntimeDatabase,
  parseLanguageRuntimeConfig, type LanguageRuntimeConfig, type LanguageRuntimeSecrets } from "./runtimeConfig.ts";

type Endpoint = { handle(request: Request): Promise<Response>; close(): Promise<void> };
export type LanguageRuntimeFactory = (config: LanguageRuntimeConfig, secrets: LanguageRuntimeSecrets) => Promise<{
  release: Endpoint; delivery: Endpoint;
}>;

async function endpoints(config: LanguageRuntimeConfig, secrets: LanguageRuntimeSecrets) {
  const resources: Endpoint[] = [];
  try {
    const database = async (purpose: "release" | "delivery", enabled: boolean) => {
      if (!enabled) return undefined;
      const options = languageRuntimeDatabase(purpose, secrets);
      const probe = createLanguageSqlPool(options, undefined, purpose);
      try { const connection = await probe.acquire(); await connection.release(false); }
      finally { await probe.close(); }
      return options;
    };
    // All dedicated-role checks must pass before opening even the private listener.
    const releaseDb = await database("release", config.releaseEnabled);
    const deliveryDb = await database("delivery", config.deliveryEnabled);
    const release = createNodeLanguageReleaseServer({ enabled: config.releaseEnabled, build: config.build,
      adminOrigin: config.adminOrigin, basePath: LANGUAGE_RELEASE_PATH,
      authOrigin: `https://${LANGUAGE_STAGING_PROJECT}.supabase.co`, publicKey: config.publicKey || "disabled",
      database: releaseDb! });
    resources.push(release);
    const delivery = createNodeLanguageDeliveryServer({ enabled: config.deliveryEnabled, build: config.build, database: deliveryDb! });
    resources.push(delivery);
    return { release, delivery };
  } catch {
    await Promise.allSettled(resources.map(resource => resource.close()));
    throw new Error("Language runtime dependencies unavailable");
  }
}

export async function startLanguageRuntime(input: unknown, secrets: LanguageRuntimeSecrets = {}, factory: LanguageRuntimeFactory = endpoints) {
  const config = parseLanguageRuntimeConfig(input);
  return startLanguageHttpRuntime(config, await factory(config, secrets));
}

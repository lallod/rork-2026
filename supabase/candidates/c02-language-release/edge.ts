import { validateLanguagePackBuild, type LanguagePackBuild } from "../../../packages/shared/src/languagePackContract.ts";
import { httpsOrigin } from "./http.ts";
import { LANGUAGE_STAGING_PROJECT, languageRuntimeDatabase, validateLanguageStagingPublicKey } from "./runtimeConfig.ts";
import { createNodeLanguageReleaseServer } from "./server.ts";
import { createNodeLanguageDeliveryServer } from "./deliveryServer.ts";

export const LANGUAGE_EDGE_ORIGIN = `https://${LANGUAGE_STAGING_PROJECT}.supabase.co`;
export const LANGUAGE_EDGE_PATHS = { release: "/c02-language-release", delivery: "/c02-language-delivery" } as const;
type Purpose = keyof typeof LANGUAGE_EDGE_PATHS;
type Environment = (key: string) => string | undefined;
type Endpoint = { handle(request: Request): Promise<Response>; close(): Promise<void> };
export type LanguageEdgeConfig = {
  format: "kurdlove.language-edge.v1"; projectRef: string; releaseEnabled: boolean; deliveryEnabled: boolean;
  adminOrigin: string; publicKey: string; build: LanguagePackBuild;
};

export function parseLanguageEdgeConfig(input: unknown): LanguageEdgeConfig {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid language edge configuration");
  const value = input as Record<string, unknown>;
  const keys = ["format", "projectRef", "releaseEnabled", "deliveryEnabled", "adminOrigin", "publicKey", "build"];
  if (Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key)) ||
    value.format !== "kurdlove.language-edge.v1" || value.projectRef !== LANGUAGE_STAGING_PROJECT ||
    typeof value.releaseEnabled !== "boolean" || typeof value.deliveryEnabled !== "boolean" ||
    typeof value.adminOrigin !== "string" || typeof value.publicKey !== "string" || value.publicKey.length > 8192) {
    throw new Error("Invalid language edge configuration");
  }
  const build = validateLanguagePackBuild(JSON.parse(JSON.stringify(value.build)));
  const adminOrigin = httpsOrigin(value.adminOrigin);
  if (value.releaseEnabled) validateLanguageStagingPublicKey(value.publicKey);
  return { format: "kurdlove.language-edge.v1", projectRef: LANGUAGE_STAGING_PROJECT,
    releaseEnabled: value.releaseEnabled, deliveryEnabled: value.deliveryEnabled, adminOrigin, publicKey: value.publicKey, build };
}

function createEndpoint(purpose: Purpose, config: LanguageEdgeConfig, env: Environment): Endpoint {
  const password = env(purpose === "release" ? "C02_RELEASE_DB_PASSWORD" : "C02_DELIVERY_DB_PASSWORD");
  const database = languageRuntimeDatabase(purpose, { [purpose === "release" ? "releasePassword" : "deliveryPassword"]: password,
    ca: env("C02_DB_CA_PEM") });
  return purpose === "release"
    ? createNodeLanguageReleaseServer({ enabled: true, build: config.build, adminOrigin: config.adminOrigin,
      basePath: LANGUAGE_EDGE_PATHS.release, authOrigin: LANGUAGE_EDGE_ORIGIN, publicKey: config.publicKey, database })
    : createNodeLanguageDeliveryServer({ enabled: true, build: config.build, database });
}

// Platform transport only. The existing gateways still own Auth, roles, limits and release validation.
export function createLanguageEdgeEndpoint(purpose: Purpose, input: unknown | null, env: Environment,
  factory: typeof createEndpoint = createEndpoint): Endpoint {
  if (purpose !== "release" && purpose !== "delivery") throw new Error("Invalid language edge purpose");
  const config = input === null ? null : parseLanguageEdgeConfig(input);
  let endpoint: Endpoint | undefined, closed = false;
  const error = (status: number, code: string) => new Response(JSON.stringify({ error: code }), { status, headers: {
    "Content-Type": "application/json", "Cache-Control": "no-store", "CDN-Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  } });
  return {
    async handle(request) {
      if (closed || !config || !config[purpose === "release" ? "releaseEnabled" : "deliveryEnabled"]) {
        return error(purpose === "release" ? 503 : 404, purpose === "release" ? "RELEASE_DISABLED" : "NOT_AVAILABLE");
      }
      try {
        if (env("SUPABASE_URL") !== LANGUAGE_EDGE_ORIGIN ||
          env(purpose === "release" ? "C02_LANGUAGE_RELEASE_ENABLED" : "C02_LANGUAGE_DELIVERY_ENABLED") !== "true") {
          return error(purpose === "release" ? 503 : 404, purpose === "release" ? "RELEASE_DISABLED" : "NOT_AVAILABLE");
        }
        const url = new URL(request.url);
        if (url.username || url.password || url.hash || /[%\\\u0000-\u0020]/.test(url.pathname) || url.pathname.includes("//")) {
          return error(404, "NOT_FOUND");
        }
        // Supabase ingress may retain /functions/v1 or present the function-prefixed path.
        const path = url.pathname.replace(/^\/functions\/v1(?=\/)/, "");
        const prefix = LANGUAGE_EDGE_PATHS[purpose];
        const suffix = path.startsWith(prefix + "/") ? path.slice(prefix.length) : "";
        const allowed = purpose === "release" ? /^\/(command|state|evidence)$/.test(suffix) && !url.search
          : /^\/language-(releases|packs)\/[a-f0-9]{64}\.json$/.test(suffix);
        if (!allowed) return error(404, "NOT_FOUND");
        if (request.signal.aborted) return error(499, "REQUEST_CANCELLED");
        if (purpose === "release" ? !["POST", "OPTIONS"].includes(request.method) : request.method !== "GET") {
          return error(405, "METHOD_NOT_ALLOWED");
        }
        if (purpose === "release" && request.headers.has("Origin") && request.headers.get("Origin") !== config.adminOrigin) {
          return error(403, "FORBIDDEN");
        }
        endpoint ??= factory(purpose, config, env);
        // Neither forwarded hosts nor caller headers can select a build, project or destination.
        const target = purpose === "release" ? LANGUAGE_EDGE_ORIGIN + path : config.build.publicOrigin + suffix + url.search;
        return await endpoint.handle(new Request(target, request));
      } catch { return error(503, purpose === "release" ? "RELEASE_UNAVAILABLE" : "DELIVERY_UNAVAILABLE"); }
    },
    async close() { closed = true; await endpoint?.close(); },
  };
}

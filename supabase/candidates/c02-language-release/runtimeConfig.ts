import { validateLanguagePackBuild, type LanguagePackBuild } from "../../../packages/shared/src/languagePackContract.ts";
import { httpsOrigin } from "./http.ts";
import type { LanguageDatabaseConfig } from "./pool.ts";
import { Buffer } from "node:buffer";

export const LANGUAGE_STAGING_PROJECT = "jajzwkfwuoxkvisvznet";
export const LANGUAGE_STAGING_HOST = "aws-0-eu-central-1.pooler.supabase.com";
export const LANGUAGE_RELEASE_PATH = "/admin/language-release";
export type LanguageRuntimeConfig = {
  format: "kurdlove.language-runtime.v1"; projectRef: string;
  releaseEnabled: boolean; deliveryEnabled: boolean;
  apiOrigin: string; adminOrigin: string; publicKey: string;
  port: number; build: LanguagePackBuild;
};
export type LanguageRuntimeSecrets = { releasePassword?: string; deliveryPassword?: string; ca?: string };

export function validateLanguageStagingPublicKey(value: string): void {
  try {
    const pieces = value.split(".");
    if (pieces.length !== 3 || !pieces.every(part => /^[A-Za-z0-9_-]+$/.test(part))) throw new Error();
    const key = JSON.parse(Buffer.from(pieces[1], "base64url").toString("utf8"));
    if (key.role !== "anon" || key.ref !== LANGUAGE_STAGING_PROJECT ||
      !Number.isFinite(key.exp) || key.exp <= Date.now() / 1000) throw new Error();
  } catch { throw new Error("Project-bound public key required"); }
}

export function parseLanguageRuntimeConfig(input: unknown): LanguageRuntimeConfig {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid language runtime configuration");
  const value = input as Record<string, unknown>;
  const keys = ["format", "projectRef", "releaseEnabled", "deliveryEnabled", "apiOrigin", "adminOrigin", "publicKey", "port", "build"];
  if (Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key)) ||
    value.format !== "kurdlove.language-runtime.v1" || value.projectRef !== LANGUAGE_STAGING_PROJECT ||
    typeof value.releaseEnabled !== "boolean" || typeof value.deliveryEnabled !== "boolean" ||
    !Number.isInteger(value.port) || (value.port as number) < 1024 || (value.port as number) > 65535 ||
    typeof value.publicKey !== "string" || value.publicKey.length > 8192 ||
    typeof value.apiOrigin !== "string" || typeof value.adminOrigin !== "string") {
    throw new Error("Invalid language runtime configuration");
  }
  const apiOrigin = httpsOrigin(value.apiOrigin), adminOrigin = httpsOrigin(value.adminOrigin);
  const build = validateLanguagePackBuild(JSON.parse(JSON.stringify(value.build)));
  if (build.publicOrigin !== apiOrigin) throw new Error("Language runtime origin mismatch");
  // This adapter is deliberately staging-only; it cannot borrow another project's key or database.
  if (value.releaseEnabled) validateLanguageStagingPublicKey(value.publicKey);
  return { format: "kurdlove.language-runtime.v1", projectRef: LANGUAGE_STAGING_PROJECT,
    releaseEnabled: value.releaseEnabled, deliveryEnabled: value.deliveryEnabled, apiOrigin, adminOrigin,
    publicKey: value.publicKey, port: value.port as number, build };
}

export function languageRuntimeDatabase(purpose: "release" | "delivery", secrets: LanguageRuntimeSecrets): LanguageDatabaseConfig {
  const password = purpose === "release" ? secrets.releasePassword : secrets.deliveryPassword;
  if (!password || password.length < 32 || password.length > 4096 || /[\r\n\0]/.test(password)) {
    throw new Error("Dedicated language connection secret required");
  }
  if (secrets.releasePassword && secrets.deliveryPassword && secrets.releasePassword === secrets.deliveryPassword) {
    throw new Error("Separate language connection secrets required");
  }
  return { host: LANGUAGE_STAGING_HOST, port: 5432, database: "postgres",
    user: `language_${purpose}_connection.${LANGUAGE_STAGING_PROJECT}`, password, ...(secrets.ca ? { ca: secrets.ca } : {}) };
}

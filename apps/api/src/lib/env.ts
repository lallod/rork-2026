import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { assertSupabaseServiceRoleKey } from "./supabase-service-role.js";

declare const process: {
  env: Record<string, string | undefined>;
  cwd: () => string;
};

function loadDotEnv() {
  const envFile = path.join(process.cwd(), ".env");
  if (!existsSync(envFile)) {
    return;
  }

  const lines = readFileSync(envFile, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex === -1) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    const rawValue = trimmed.slice(separatorIndex + 1).trim();
    const value = rawValue.replace(/^["']|["']$/g, "");
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadDotEnv();

function parsePort(value: string | undefined) {
  const port = Number(value ?? 4000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  return port;
}

function parseBoolean(value: string | undefined, fallback: boolean) {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }

  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }

  throw new Error("Boolean environment values must be true or false.");
}

function parsePositiveInteger(value: string | undefined, fallback: number, max: number) {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > max) {
    throw new Error(`Integer environment values must be between 1 and ${max}.`);
  }

  return parsed;
}

function isHttpBaseUrl(value: string) {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && Boolean(url.host);
  } catch {
    return false;
  }
}

function isHttpOrigin(value: string) {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:")
      && Boolean(url.host)
      && url.pathname === "/"
      && url.search === ""
      && url.hash === "";
  } catch {
    return false;
  }
}

function parseMediaUploadDir(value: string | undefined) {
  const resolvedPath = value?.trim()
    ? path.resolve(value)
    : path.join(process.cwd(), "data", "uploads");
  const normalizedPath = path.normalize(resolvedPath);
  const repositoryRoot = path.resolve(process.cwd());
  const homeRoot = path.parse(repositoryRoot).root;
  const forbiddenPaths = new Set([
    path.normalize(repositoryRoot),
    path.normalize(path.dirname(repositoryRoot)),
    path.normalize(homeRoot),
    path.normalize(path.resolve(process.cwd(), "..")),
  ]);

  if (forbiddenPaths.has(normalizedPath)) {
    throw new Error("MEDIA_UPLOAD_DIR must point to a dedicated uploads directory, not a repository, parent, or filesystem root.");
  }

  return resolvedPath;
}

function parseMediaStorageProvider(value: string | undefined) {
  const normalized = value?.trim().toLowerCase() || "local";
  if (normalized !== "local" && normalized !== "supabase") {
    throw new Error("MEDIA_STORAGE_PROVIDER must be either local or supabase.");
  }

  return normalized;
}

export const env = {
  port: parsePort(process.env.PORT),
  databaseUrl: process.env.DATABASE_URL ?? "",
  jwtSecret: process.env.JWT_SECRET ?? "",
  corsOrigin: process.env.CORS_ORIGIN ?? "",
  allowPreviewMembershipCheckout: parseBoolean(process.env.ALLOW_PREVIEW_MEMBERSHIP_CHECKOUT, process.env.NODE_ENV !== "production"),
  mediaUploadDir: parseMediaUploadDir(process.env.MEDIA_UPLOAD_DIR),
  mediaPublicBaseUrl: process.env.MEDIA_PUBLIC_BASE_URL ?? "",
  mediaUploadMaxBytes: parsePositiveInteger(process.env.MEDIA_UPLOAD_MAX_BYTES, 5 * 1024 * 1024, 10 * 1024 * 1024),
  mediaStorageProvider: parseMediaStorageProvider(process.env.MEDIA_STORAGE_PROVIDER),
  supabaseUrl: process.env.SUPABASE_URL ?? "",
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  supabaseStorageBucket: process.env.SUPABASE_STORAGE_BUCKET ?? "media",
  expoPushDeliveryEnabled: parseBoolean(process.env.EXPO_PUSH_DELIVERY_ENABLED, process.env.NODE_ENV === "production"),
  expoPushAccessToken: process.env.EXPO_PUSH_ACCESS_TOKEN ?? process.env.EXPO_ACCESS_TOKEN ?? "",
  allowProductionDemoSeed: parseBoolean(process.env.ALLOW_PRODUCTION_DEMO_SEED, false),
  googleWebClientId: process.env.GOOGLE_WEB_CLIENT_ID ?? "",
  googleIosClientId: process.env.GOOGLE_IOS_CLIENT_ID ?? "",
  googleAndroidClientId: process.env.GOOGLE_ANDROID_CLIENT_ID ?? ""
};

const DEV_JWT_SECRET = "dev-only-change-before-production";

function isUnsafeJwtSecret(value: string) {
  const normalized = value.trim().toLowerCase();
  return normalized.length < 32
    || normalized.includes("replace-me")
    || normalized.includes("change-before-production")
    || normalized.includes("dev-only")
    || normalized === "secret"
    || normalized === "password";
}

export function getCorsOrigins() {
  return env.corsOrigin
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function isDatabaseConfigured() {
  return Boolean(env.databaseUrl.trim());
}

export function isPreviewMembershipCheckoutAllowed() {
  return process.env.NODE_ENV !== "production" && env.allowPreviewMembershipCheckout;
}

export function getJwtSecret() {
  const secret = env.jwtSecret || DEV_JWT_SECRET;
  if (process.env.NODE_ENV === "production" && isUnsafeJwtSecret(secret)) {
    throw new Error("JWT_SECRET must be set to a long random value in production.");
  }

  return secret;
}

export function validateRuntimeEnv() {
  if (process.env.NODE_ENV !== "production") {
    return;
  }

  if (isUnsafeJwtSecret(env.jwtSecret || DEV_JWT_SECRET)) {
    throw new Error("JWT_SECRET must be set to a long random value in production.");
  }

  if (!env.databaseUrl.trim()) {
    throw new Error("DATABASE_URL must be set in production.");
  }

  if (env.allowPreviewMembershipCheckout) {
    throw new Error("ALLOW_PREVIEW_MEMBERSHIP_CHECKOUT must be false in production.");
  }

  if (env.allowProductionDemoSeed) {
    throw new Error("ALLOW_PRODUCTION_DEMO_SEED must be false in production.");
  }

  if (getCorsOrigins().length === 0) {
    throw new Error("CORS_ORIGIN must be set in production.");
  }

  const invalidCorsOrigin = getCorsOrigins().find((origin) => !isHttpOrigin(origin));
  if (invalidCorsOrigin) {
    throw new Error(`CORS_ORIGIN contains an invalid origin: ${invalidCorsOrigin}`);
  }

  if (env.mediaStorageProvider === "local") {
    if (!env.mediaPublicBaseUrl.trim()) {
      throw new Error("MEDIA_PUBLIC_BASE_URL must be set in production when MEDIA_STORAGE_PROVIDER=local.");
    }

    if (!isHttpBaseUrl(env.mediaPublicBaseUrl.trim())) {
      throw new Error("MEDIA_PUBLIC_BASE_URL must be a valid http:// or https:// URL.");
    }
  }

  if (env.mediaStorageProvider === "supabase") {
    if (!isHttpBaseUrl(env.supabaseUrl.trim())) {
      throw new Error("SUPABASE_URL must be set to a valid Supabase project URL when MEDIA_STORAGE_PROVIDER=supabase.");
    }
    if (!env.supabaseServiceRoleKey.trim()) {
      throw new Error("SUPABASE_SERVICE_ROLE_KEY must be set when MEDIA_STORAGE_PROVIDER=supabase.");
    }
    assertSupabaseServiceRoleKey(env.supabaseServiceRoleKey);
    if (!env.supabaseStorageBucket.trim()) {
      throw new Error("SUPABASE_STORAGE_BUCKET must be set when MEDIA_STORAGE_PROVIDER=supabase.");
    }
  }
}

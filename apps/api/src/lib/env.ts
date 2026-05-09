import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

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

export const env = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: process.env.DATABASE_URL ?? "",
  jwtSecret: process.env.JWT_SECRET ?? "",
  corsOrigin: process.env.CORS_ORIGIN ?? ""
};

export function getCorsOrigins() {
  return env.corsOrigin
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function isDatabaseConfigured() {
  return Boolean(env.databaseUrl);
}

export function getJwtSecret() {
  return env.jwtSecret || "dev-only-change-before-production";
}

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { env, getCorsOrigins, isDatabaseConfigured } from "./lib/env.js";
import { disconnectPrisma, getPrisma } from "./lib/prisma.js";
import { assertSupabaseServiceRoleKey } from "./lib/supabase-service-role.js";
import { validatePostgresDatabaseUrl } from "./lib/database-url.js";

type Check = {
  label: string;
  status: "ok" | "missing" | "invalid" | "blocked";
  message?: string;
};

function isUnsafeJwtSecret(value: string) {
  const normalized = value.trim().toLowerCase();
  return normalized.length < 32
    || normalized.includes("replace-me")
    || normalized.includes("change-before-production")
    || normalized.includes("dev-only")
    || normalized === "secret"
    || normalized === "password";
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

function isHttpsBaseUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && Boolean(url.host)
      && url.pathname === "/"
      && url.search === ""
      && url.hash === "";
  } catch {
    return false;
  }
}

function isStorageBucketName(value: string) {
  return /^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/.test(value);
}

function readLinkedSupabaseProjectRef() {
  const projectRefPath = path.resolve(process.cwd(), "..", "..", "supabase", ".temp", "project-ref");
  if (!existsSync(projectRefPath)) return "";
  return readFileSync(projectRefPath, "utf8").trim();
}

function extractSupabaseProjectRef(value: string) {
  if (!value.trim()) return "";

  try {
    const parsed = new URL(value);
    const supabaseHostMatch = parsed.hostname.match(/^(?:db\.)?([a-z0-9]{20})\.supabase\.co$/i);
    if (supabaseHostMatch?.[1]) return supabaseHostMatch[1];

    const poolerUserMatch = decodeURIComponent(parsed.username).match(/postgres\.([a-z0-9]{20})/i);
    if (poolerUserMatch?.[1]) return poolerUserMatch[1];
  } catch {
    return "";
  }

  return "";
}

function checkDatabaseUrl(): Check {
  const databaseUrl = env.databaseUrl.trim();
  const result = validatePostgresDatabaseUrl("DATABASE_URL", databaseUrl, "pooler");
  if (!result.ok) {
    return {
      label: "DATABASE_URL",
      status: databaseUrl ? "invalid" : "missing",
      message: databaseUrl ? result.message : "Required for the API runtime database connection.",
    };
  }

  return { label: "DATABASE_URL", status: "ok" };
}

function checkDirectUrl(): Check {
  const directUrl = process.env.DIRECT_URL?.trim() ?? "";
  const result = validatePostgresDatabaseUrl("DIRECT_URL", directUrl, "direct");
  if (!result.ok) {
    return {
      label: "DIRECT_URL",
      status: directUrl ? "invalid" : "missing",
      message: directUrl ? result.message : "Required for Prisma schema sync and migrations.",
    };
  }

  return { label: "DIRECT_URL", status: "ok" };
}

function checkJwtSecret(): Check {
  if (!env.jwtSecret.trim()) {
    return {
      label: "JWT_SECRET",
      status: "missing",
      message: "Required for production auth tokens.",
    };
  }

  if (isUnsafeJwtSecret(env.jwtSecret)) {
    return {
      label: "JWT_SECRET",
      status: "invalid",
      message: "Must be a long random production secret, not a placeholder/dev value.",
    };
  }

  return { label: "JWT_SECRET", status: "ok" };
}

function checkCorsOrigin(): Check {
  const origins = getCorsOrigins();
  if (origins.length === 0) {
    return {
      label: "CORS_ORIGIN",
      status: "missing",
      message: "Required in production so only known frontend origins can call the API.",
    };
  }

  const invalidOrigin = origins.find((origin) => !isHttpOrigin(origin));
  if (invalidOrigin) {
    return {
      label: "CORS_ORIGIN",
      status: "invalid",
      message: `Invalid origin: ${invalidOrigin}. Use comma-separated http(s) origins without paths.`,
    };
  }

  return { label: "CORS_ORIGIN", status: "ok" };
}

function checkMediaStorageProvider(): Check {
  if (env.mediaStorageProvider !== "supabase") {
    return {
      label: "MEDIA_STORAGE_PROVIDER",
      status: "blocked",
      message: "Set MEDIA_STORAGE_PROVIDER=supabase before production launch.",
    };
  }

  return { label: "MEDIA_STORAGE_PROVIDER", status: "ok" };
}

function checkSupabaseUrl(): Check {
  const supabaseUrl = env.supabaseUrl.trim();
  if (!supabaseUrl) {
    return {
      label: "SUPABASE_URL",
      status: "missing",
      message: "Required when MEDIA_STORAGE_PROVIDER=supabase.",
    };
  }

  if (!isHttpsBaseUrl(supabaseUrl) || !/\.supabase\.co$/i.test(new URL(supabaseUrl).host)) {
    return {
      label: "SUPABASE_URL",
      status: "invalid",
      message: "Must be a valid Supabase https project origin, for example https://project-ref.supabase.co.",
    };
  }

  return { label: "SUPABASE_URL", status: "ok" };
}

function checkSupabaseStorageBucket(): Check {
  const bucket = env.supabaseStorageBucket.trim();
  if (!bucket) {
    return {
      label: "SUPABASE_STORAGE_BUCKET",
      status: "missing",
      message: "Required for Supabase Storage media uploads.",
    };
  }

  if (!isStorageBucketName(bucket)) {
    return {
      label: "SUPABASE_STORAGE_BUCKET",
      status: "invalid",
      message: "Use a lowercase bucket id with letters, numbers, dots, underscores, or dashes only.",
    };
  }

  return { label: "SUPABASE_STORAGE_BUCKET", status: "ok" };
}

function checkSupabaseServiceRoleKey(): Check {
  if (!env.supabaseServiceRoleKey.trim()) {
    return {
      label: "SUPABASE_SERVICE_ROLE_KEY",
      status: "missing",
      message: "Required for Supabase Storage checks and real media uploads.",
    };
  }

  try {
    assertSupabaseServiceRoleKey(env.supabaseServiceRoleKey);
    return { label: "SUPABASE_SERVICE_ROLE_KEY", status: "ok" };
  } catch (error) {
    return {
      label: "SUPABASE_SERVICE_ROLE_KEY",
      status: "invalid",
      message: error instanceof Error ? error.message : "Invalid Supabase service role key.",
    };
  }
}

function checkSupabaseProjectRefs(): Check {
  const expectedRef = readLinkedSupabaseProjectRef();
  const refs = [
    ["SUPABASE_URL", extractSupabaseProjectRef(env.supabaseUrl)],
    ["DATABASE_URL", extractSupabaseProjectRef(env.databaseUrl)],
    ["DIRECT_URL", extractSupabaseProjectRef(process.env.DIRECT_URL ?? "")],
  ].filter(([, ref]) => Boolean(ref));

  if (!expectedRef) {
    return {
      label: "SUPABASE_PROJECT_REF",
      status: "missing",
      message: "Link Supabase with supabase link --project-ref <ref> so API production env can be checked against the deployed project.",
    };
  }

  const mismatched = refs.filter(([, ref]) => ref !== expectedRef);
  if (mismatched.length > 0) {
    return {
      label: "SUPABASE_PROJECT_REF_MATCH",
      status: "blocked",
      message: `Expected ${expectedRef}, but ${mismatched.map(([label, ref]) => `${label} points to ${ref}`).join(", ")}.`,
    };
  }

  return { label: "SUPABASE_PROJECT_REF_MATCH", status: "ok" };
}

async function collectDatabaseChecks(): Promise<Check[]> {
  if (!isDatabaseConfigured()) {
    return [];
  }

  const prisma = getPrisma();
  if (!prisma) {
    return [{
      label: "DATABASE_CLIENT",
      status: "missing",
      message: "Prisma client is unavailable.",
    }];
  }

  let adminUsers = 0;
  let publicAdminUsers = 0;
  try {
    [adminUsers, publicAdminUsers] = await Promise.all([
      prisma.user.count({ where: { role: "ADMIN", deletedAt: null } }),
      prisma.user.count({
        where: {
          role: "ADMIN",
          deletedAt: null,
          OR: [
            { settings: { is: null } },
            { settings: { is: { peopleDiscoveryOn: true } } },
            { settings: { is: { profileVisibility: { not: "none" } } } },
          ],
        },
      }),
    ]);
  } catch (error) {
    return [{
      label: "DATABASE_CONNECTIVITY",
      status: "blocked",
      message: error instanceof Error ? error.message : "Could not connect to the production database.",
    }];
  }

  return [
    {
      label: "ADMIN_USER",
      status: adminUsers > 0 ? "ok" : "missing",
      message: adminUsers > 0 ? undefined : "Create the first admin with pnpm api:admin:bootstrap.",
    },
    {
      label: "ADMIN_PUBLIC_VISIBILITY",
      status: publicAdminUsers === 0 ? "ok" : "blocked",
      message: publicAdminUsers === 0 ? undefined : "Admin accounts must have peopleDiscoveryOn=false and profileVisibility=none.",
    },
  ];
}

async function main() {
  const checks: Check[] = [
    checkDatabaseUrl(),
    checkDirectUrl(),
    checkJwtSecret(),
    checkCorsOrigin(),
    checkMediaStorageProvider(),
    checkSupabaseUrl(),
    checkSupabaseProjectRefs(),
    checkSupabaseStorageBucket(),
    checkSupabaseServiceRoleKey(),
    {
      label: "ALLOW_PREVIEW_MEMBERSHIP_CHECKOUT",
      status: env.allowPreviewMembershipCheckout ? "blocked" : "ok",
      message: env.allowPreviewMembershipCheckout ? "Must be false before production launch." : undefined,
    },
    {
      label: "ALLOW_PRODUCTION_DEMO_SEED",
      status: env.allowProductionDemoSeed ? "blocked" : "ok",
      message: env.allowProductionDemoSeed ? "Must be false before production launch." : undefined,
    },
    {
      label: "EXPO_PUSH_DELIVERY_ENABLED",
      status: env.expoPushDeliveryEnabled ? "blocked" : "ok",
      message: env.expoPushDeliveryEnabled ? "Keep false until native clients register push device tokens." : undefined,
    },
  ];

  const canCheckDatabaseRows = checks
    .filter((check) => check.label === "DATABASE_URL" || check.label === "DIRECT_URL" || check.label === "SUPABASE_PROJECT_REF_MATCH")
    .every((check) => check.status === "ok");

  if (canCheckDatabaseRows) {
    checks.push(...await collectDatabaseChecks());
  }

  const blocking = checks.filter((check) => check.status !== "ok");

  console.log(JSON.stringify({
    status: blocking.length > 0 ? "blocked" : "ok",
    checks,
  }, null, 2));

  if (blocking.length > 0) {
    process.exit(1);
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  })
  .finally(async () => {
    await disconnectPrisma();
  });

import { PrismaClient } from "@prisma/client";
import { env } from "./lib/env.js";
import { SupabaseDatabaseHostPolicy, validatePostgresDatabaseUrl } from "./lib/database-url.js";

type ConnectionTarget = {
  label: string;
  url: string;
  supabaseHostPolicy: SupabaseDatabaseHostPolicy;
};

function getDirectUrl() {
  return process.env.DIRECT_URL ?? "";
}

function requireConnectionUrl(label: string, url: string) {
  if (!url.trim()) {
    throw new Error(`${label} is required before running the database connection check.`);
  }

  return url.trim();
}

function describeConnection(url: string) {
  try {
    const parsed = new URL(url);
    return {
      host: parsed.host,
      database: parsed.pathname.replace(/^\//, "") || "unknown",
    };
  } catch {
    return {
      host: "invalid-url",
      database: "unknown",
    };
  }
}

function assertConnectionHost(target: ConnectionTarget) {
  const result = validatePostgresDatabaseUrl(target.label, target.url, target.supabaseHostPolicy);
  if (!result.ok) {
    throw new Error(result.message);
  }
}

async function checkConnection(target: ConnectionTarget) {
  assertConnectionHost(target);
  const client = new PrismaClient({
    datasources: {
      db: {
        url: target.url,
      },
    },
  });

  try {
    const result = await client.$queryRaw<Array<{ ok: number }>>`SELECT 1::int AS ok`;
    if (result[0]?.ok !== 1) {
      throw new Error(`${target.label} returned an unexpected query result.`);
    }

    return {
      label: target.label,
      status: "ok",
      ...describeConnection(target.url),
    };
  } finally {
    await client.$disconnect();
  }
}

async function checkConnectionOptional(target: ConnectionTarget) {
  try {
    return await checkConnection(target);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      label: target.label,
      status: "warning",
      message,
      note: "Direct connection unreachable from this host (port 5432 may be blocked). Pooled DATABASE_URL is used at runtime.",
      ...describeConnection(target.url),
    };
  }
}

async function main() {
  const directUrl = getDirectUrl();

  const poolerCheck = await checkConnection({
    label: "DATABASE_URL",
    url: requireConnectionUrl("DATABASE_URL", env.databaseUrl),
    supabaseHostPolicy: "pooler",
  });

  const directCheck = directUrl.trim()
    ? await checkConnectionOptional({
        label: "DIRECT_URL",
        url: directUrl,
        supabaseHostPolicy: "direct",
      })
    : { label: "DIRECT_URL", status: "skipped", note: "DIRECT_URL not set." };

  console.log(JSON.stringify({
    status: "ok",
    checks: [poolerCheck, directCheck],
  }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

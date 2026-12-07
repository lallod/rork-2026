const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

function loadLocalTargetContext() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;

  const allowedKeys = new Set([
    "SUPABASE_TARGET_PROJECT_REF",
    "SUPABASE_TARGET_DB_HOST",
    "SYNTHETIC_PHOTO_POOL_BASE_URL",
  ]);
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u.exec(line);
    if (!match || !allowedKeys.has(match[1]) || process.env[match[1]]) continue;

    let value = match[2].trim();
    if (
      value.length >= 2
      && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    process.env[match[1]] = value;
  }
}

loadLocalTargetContext();

const checks = [
  {
    name: "frontend production env",
    command: "pnpm",
    args: ["frontend:production-env-check"],
  },
  {
    name: "frontend live data path",
    command: "pnpm",
    args: ["frontend:live-data-path-check"],
  },
  {
    name: "supabase production architecture",
    command: "pnpm",
    args: ["supabase:architecture-check"],
  },
  {
    name: "supabase live app surface",
    command: "pnpm",
    args: ["supabase:live-surface-check"],
  },
  {
    name: "supabase real activity notifications",
    command: "pnpm",
    args: ["supabase:activity-notifications-check"],
  },
  {
    name: "supabase production data readiness",
    command: "pnpm",
    args: ["supabase:data-readiness-check"],
  },
  {
    name: "synthetic hosted photo pool",
    command: "pnpm",
    args: ["synthetic:photo-pool:readiness-check", "--", "--remote"],
  },
  {
    name: "admin release gate",
    command: "pnpm",
    args: ["admin:release-check"],
  },
  {
    name: "active app/admin build and integrity",
    command: "pnpm",
    args: ["app:check"],
  },
];

const results = [];

for (const check of checks) {
  console.log(`\n=== ${check.name} ===`);
  const result = spawnSync(check.command, check.args, {
    cwd: process.cwd(),
    shell: true,
    stdio: "inherit",
  });

  results.push({
    name: check.name,
    status: result.status === 0 ? "ok" : "blocked",
  });
}

console.log("\n=== Supabase-native app/admin launch readiness summary ===");
for (const result of results) {
  console.log(`${result.status === "ok" ? "OK" : "BLOCKED"} - ${result.name}`);
}

const blocked = results.filter((result) => result.status !== "ok");
if (blocked.length > 0) {
  console.log("\nThe Supabase-native app/admin launch path is not complete until every blocked gate above passes.");
  process.exit(1);
}

console.log("\nSupabase-native app/admin launch readiness passed.");

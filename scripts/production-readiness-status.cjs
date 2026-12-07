const { spawnSync } = require("node:child_process");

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
    name: "api linked schema compatibility",
    command: "pnpm",
    args: ["api:schema:linked-check"],
  },
  {
    name: "api supabase production gate",
    command: "pnpm",
    args: ["api:supabase:production-check"],
  },
  {
    name: "admin release gate",
    command: "pnpm",
    args: ["admin:release-check"],
  },
  {
    name: "repository build and integrity",
    command: "pnpm",
    args: ["check"],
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

console.log("\n=== production readiness summary ===");
for (const result of results) {
  console.log(`${result.status === "ok" ? "OK" : "BLOCKED"} - ${result.name}`);
}

const blocked = results.filter((result) => result.status !== "ok");
if (blocked.length > 0) {
  console.log("\nProduction is not complete until every blocked gate above passes.");
  process.exit(1);
}

console.log("\nProduction readiness passed.");

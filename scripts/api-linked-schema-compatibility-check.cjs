const { readFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const root = process.cwd();
const failures = [];

function read(filePath) {
  return readFileSync(path.join(root, filePath), "utf8");
}

function runLinkedTableQuery() {
  const sql = "select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name;";
  const command = `supabase db query --linked "${sql}"`;
  const result = spawnSync(command, {
    cwd: root,
    shell: true,
    encoding: "utf8",
  });

  if (result.status !== 0) {
    failures.push("Could not query linked Supabase schema. Run `supabase link` and make sure Supabase CLI auth can access the production project.");
    if (result.stderr?.trim()) failures.push(result.stderr.trim());
    return [];
  }

  try {
    const parsed = JSON.parse(result.stdout);
    return (parsed.rows ?? [])
      .map((row) => String(row.table_name ?? ""))
      .filter(Boolean);
  } catch {
    failures.push("Could not parse linked Supabase schema query output.");
    return [];
  }
}

function prismaModelTables() {
  const schema = read("apps/api/prisma/schema.prisma");
  const models = [...schema.matchAll(/^model\s+([A-Za-z0-9_]+)\s+\{/gm)].map((match) => match[1]);
  const mappedTables = new Map();

  for (const model of models) {
    const modelBlockMatch = schema.match(new RegExp(`model\\s+${model}\\s+\\{([\\s\\S]*?)\\n\\}`, "m"));
    const mappedName = modelBlockMatch?.[1]?.match(/@@map\("([^"]+)"\)/)?.[1];
    mappedTables.set(model, mappedName ?? model);
  }

  return mappedTables;
}

const linkedTables = new Set(runLinkedTableQuery());
const mappedTables = prismaModelTables();

const requiredProductionTables = [
  "profiles",
  "profile_photos",
  "dating_preferences",
  "dating_actions",
  "matches",
  "conversations",
  "messages",
  "posts",
  "stories",
  "events",
  "service_providers",
  "services",
  "questions",
  "notifications",
  "reports",
];

const missingProductionTables = requiredProductionTables.filter((table) => !linkedTables.has(table));
if (missingProductionTables.length > 0) {
  failures.push(`Linked Supabase project is missing production app tables: ${missingProductionTables.join(", ")}.`);
}

const unmappedPrismaTables = [...mappedTables.values()].filter((table) => !linkedTables.has(table));
if (unmappedPrismaTables.length > 0) {
  failures.push(
    [
      "API Prisma schema is not mapped to the linked Supabase production schema.",
      `Prisma currently expects table names such as ${unmappedPrismaTables.slice(0, 8).join(", ")}${unmappedPrismaTables.length > 8 ? ", ..." : ""}.`,
      "The linked production database uses snake_case tables such as profiles, messages, posts, and service_providers.",
      "Align apps/api/prisma/schema.prisma with @@map/@map entries or move the production API gate to the Supabase-native data layer before launch.",
    ].join(" "),
  );
}

if (failures.length > 0) {
  console.error("API linked schema compatibility check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("API linked schema compatibility check passed.");

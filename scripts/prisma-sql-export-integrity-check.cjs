const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { generatePrismaSqlExport, normalizeSqlExport } = require("./lib/prisma-sql-export.cjs");

const repoRoot = join(__dirname, "..");
const sqlPath = join(repoRoot, "apps", "api", "prisma", "create_database_from_prisma.sql");

let expected;
try {
  expected = normalizeSqlExport(generatePrismaSqlExport(repoRoot));
} catch (error) {
  process.stderr.write(error.output || error.message || String(error));
  process.exit(error.status ?? 1);
}

const actual = normalizeSqlExport(readFileSync(sqlPath, "utf8"));

if (actual !== expected) {
  console.error(
    [
      "Prisma SQL export is stale.",
      "Regenerate it with:",
      "pnpm prisma:sql-export-update",
    ].join("\n")
  );
  process.exit(1);
}

console.log("Prisma SQL export integrity check passed.");

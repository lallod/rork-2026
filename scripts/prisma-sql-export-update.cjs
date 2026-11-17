const { writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { generatePrismaSqlExport, normalizeSqlExport } = require("./lib/prisma-sql-export.cjs");

const repoRoot = join(__dirname, "..");
const sqlPath = join(repoRoot, "apps", "api", "prisma", "create_database_from_prisma.sql");

try {
  const sql = `${normalizeSqlExport(generatePrismaSqlExport(repoRoot))}\n`;
  writeFileSync(sqlPath, sql, "utf8");
  console.log("Prisma SQL export regenerated.");
} catch (error) {
  process.stderr.write(error.output || error.message || String(error));
  process.exit(error.status ?? 1);
}

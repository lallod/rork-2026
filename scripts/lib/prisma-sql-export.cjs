const { spawnSync } = require("node:child_process");

function generatePrismaSqlExport(repoRoot) {
  const result = spawnSync(
    "pnpm",
    [
      "--filter",
      "@kurdlove/api",
      "exec",
      "prisma",
      "migrate",
      "diff",
      "--from-empty",
      "--to-schema-datamodel",
      "prisma/schema.prisma",
      "--script",
    ],
    {
      cwd: repoRoot,
      encoding: "utf8",
      shell: true,
    }
  );

  if (result.status !== 0) {
    const error = new Error("Failed to generate Prisma SQL export.");
    error.status = result.status ?? 1;
    error.output = result.stderr || result.stdout;
    throw error;
  }

  return result.stdout;
}

function normalizeSqlExport(value) {
  return value
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .trim();
}

module.exports = {
  generatePrismaSqlExport,
  normalizeSqlExport,
};

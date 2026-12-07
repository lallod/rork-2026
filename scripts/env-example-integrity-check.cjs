const fs = require("node:fs");
const path = require("node:path");

const activeAppOnly = process.argv.includes("--active-app");
const scanRoots = activeAppOnly ? ["apps/web", "rork-2026-main/expo"] : ["apps", "rork-2026-main"];
const extensions = new Set([".ts", ".tsx", ".cjs"]);
const ignoredDirectories = new Set(["node_modules", ".expo", ".next", ".next-admin-live", "dist", "build", "coverage"]);
const ignoredVariables = new Set(["NEXT_RUNTIME", "NODE_ENV", "NODE_OPTIONS"]);
const envExampleFiles = [
  ".env.example",
  ...(!activeAppOnly ? [
    "apps/api/.env.example",
    "apps/api/supabase.env.example",
    "apps/mobile/.env.example",
  ] : []),
  "rork-2026-main/expo/.env.example",
];
const prismaSchemaFiles = [
  ...(!activeAppOnly ? ["apps/api/prisma/schema.prisma"] : []),
];

function walk(directory, files = []) {
  if (!fs.existsSync(directory)) {
    return files;
  }

  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (ignoredDirectories.has(entry.name)) {
      continue;
    }

    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath, files);
    } else if (extensions.has(path.extname(entry.name))) {
      files.push(fullPath);
    }
  }
  return files;
}

function extractUsedEnvVariables() {
  const variables = new Set();
  const envMatchers = [
    /process\.env\.([A-Z0-9_]+)/g,
    /process\.env\[\s*["']([A-Z0-9_]+)["']\s*\]/g,
  ];
  const prismaEnvMatcher = /env\(\s*["']([A-Z0-9_]+)["']\s*\)/g;

  for (const root of scanRoots) {
    for (const file of walk(root)) {
      const source = fs.readFileSync(file, "utf8");
      for (const matcher of envMatchers) {
        let match;
        while ((match = matcher.exec(source))) {
          const variable = match[1];
          if (!ignoredVariables.has(variable)) {
            variables.add(variable);
          }
        }
      }
    }
  }

  for (const file of prismaSchemaFiles) {
    if (!fs.existsSync(file)) {
      continue;
    }

    const source = fs.readFileSync(file, "utf8");
    let match;
    while ((match = prismaEnvMatcher.exec(source))) {
      const variable = match[1];
      if (!ignoredVariables.has(variable)) {
        variables.add(variable);
      }
    }
  }

  return variables;
}

function extractExampleVariables() {
  const variables = new Set();
  const duplicateVariables = [];

  for (const file of envExampleFiles) {
    if (!fs.existsSync(file)) {
      continue;
    }

    const fileVariables = new Set();
    const source = fs.readFileSync(file, "utf8");
    const lines = source.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=/);
      if (match) {
        if (fileVariables.has(match[1])) {
          duplicateVariables.push(`${file}:${index + 1}: ${match[1]}`);
        }
        fileVariables.add(match[1]);
        variables.add(match[1]);
      }
    }
  }

  return { variables, duplicateVariables };
}

const usedVariables = extractUsedEnvVariables();
const { variables: exampleVariables, duplicateVariables } = extractExampleVariables();
const missingVariables = [...usedVariables]
  .filter((variable) => !exampleVariables.has(variable))
  .sort();

if (duplicateVariables.length > 0) {
  console.error("Env example integrity check failed: duplicate environment variables in .env.example files.");
  for (const variable of duplicateVariables) {
    console.error(variable);
  }
  process.exit(1);
}

if (missingVariables.length > 0) {
  console.error("Env example integrity check failed: environment variables missing from .env.example files.");
  for (const variable of missingVariables) {
    console.error(variable);
  }
  process.exit(1);
}

console.log(`Env example integrity check passed: ${usedVariables.size} environment variables documented.`);

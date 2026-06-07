const fs = require("node:fs");
const path = require("node:path");

const scanRoots = ["apps", "rork-2026-main"];
const extensions = new Set([".ts", ".tsx", ".cjs"]);
const ignoredDirectories = new Set(["node_modules", ".expo", ".next", "dist", "build", "coverage"]);
const ignoredVariables = new Set(["NODE_ENV", "NODE_OPTIONS"]);
const envExampleFiles = [
  ".env.example",
  "apps/api/.env.example",
  "apps/mobile/.env.example",
  "rork-2026-main/expo/.env.example",
];
const prismaSchemaFiles = [
  "apps/api/prisma/schema.prisma",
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

  for (const file of envExampleFiles) {
    if (!fs.existsSync(file)) {
      continue;
    }

    const source = fs.readFileSync(file, "utf8");
    for (const line of source.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=/);
      if (match) {
        variables.add(match[1]);
      }
    }
  }

  return variables;
}

const usedVariables = extractUsedEnvVariables();
const exampleVariables = extractExampleVariables();
const missingVariables = [...usedVariables]
  .filter((variable) => !exampleVariables.has(variable))
  .sort();

if (missingVariables.length > 0) {
  console.error("Env example integrity check failed: environment variables missing from .env.example files.");
  for (const variable of missingVariables) {
    console.error(variable);
  }
  process.exit(1);
}

console.log(`Env example integrity check passed: ${usedVariables.size} environment variables documented.`);

const fs = require("node:fs");
const path = require("node:path");

const activeAppOnly = process.argv.includes("--active-app");
const roots = activeAppOnly ? ["apps/web", "rork-2026-main/expo"] : ["apps/mobile", "rork-2026-main/expo"];
const extensions = new Set([".ts", ".tsx"]);
const ignoredDirectories = new Set([".expo", ".next", ".next-admin-live", ".next-admin-smoke", "dist", "node_modules", "scripts"]);
const forbiddenPatterns = [
  { name: "console call", pattern: /\bconsole\.(?:log|warn|error|debug|info)\s*\(/g },
  { name: "debugger statement", pattern: /\bdebugger\s*;/g },
  { name: "TypeScript ignore directive", pattern: /\/\/\s*@ts-ignore/g },
  { name: "TypeScript expect-error directive", pattern: /\/\/\s*@ts-expect-error/g },
  { name: "browser alert", pattern: /\bwindow\.alert\s*\(/g },
  { name: "dynamic eval", pattern: /\beval\s*\(|\bnew\s+Function\s*\(/g },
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
    // Next.js verification builds live here, outside the shipped source tree.
    if (path.relative(process.cwd(), fullPath).replace(/\\/g, "/") === "apps/web/.tmp") {
      continue;
    }
    if (entry.isDirectory()) {
      walk(fullPath, files);
    } else if (extensions.has(path.extname(entry.name))) {
      files.push(fullPath);
    }
  }
  return files;
}

function lineNumberForIndex(source, index) {
  return source.slice(0, index).split(/\r?\n/).length;
}

const failures = [];

for (const root of roots) {
  for (const file of walk(root)) {
    const source = fs.readFileSync(file, "utf8");
    for (const { name, pattern } of forbiddenPatterns) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(source))) {
        failures.push({ file, line: lineNumberForIndex(source, match.index), name });
      }
    }
  }
}

if (failures.length > 0) {
  console.error("Runtime integrity check failed: debug-only code found in frontend runtime.");
  for (const failure of failures) {
    console.error(`${failure.file}:${failure.line} ${failure.name}`);
  }
  process.exit(1);
}

console.log("Runtime integrity check passed: no debug console calls, debugger statements, TypeScript suppression directives, browser alerts, or dynamic eval in frontend runtime.");

const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const packageJsonPath = path.join(root, "package.json");
const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
const scripts = packageJson.scripts ?? {};
const failures = [];
const ignoredPackageDirs = new Set(["node_modules", ".git", ".expo", "dist", ".next"]);

function collectPackageJsonFiles(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!ignoredPackageDirs.has(entry.name)) {
        collectPackageJsonFiles(path.join(dir, entry.name), files);
      }
      continue;
    }

    if (entry.name === "package.json") {
      files.push(path.join(dir, entry.name));
    }
  }

  return files;
}

function collectWorkspacePackages() {
  const packages = new Map();
  for (const filePath of collectPackageJsonFiles(root)) {
    const parsedPackageJson = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (typeof parsedPackageJson.name === "string") {
      packages.set(parsedPackageJson.name, {
        filePath,
        scripts: parsedPackageJson.scripts ?? {},
      });
    }
  }

  return packages;
}

function assertExists(packageName, scriptName, packageDir, referencedPath) {
  const absolutePath = path.resolve(packageDir, referencedPath.replaceAll("/", path.sep));
  if (!fs.existsSync(absolutePath)) {
    failures.push(`${packageName}:${scriptName} references missing path: ${referencedPath}`);
  }
}

const workspacePackages = collectWorkspacePackages();

function validatePackageScripts(packageName, packageInfo) {
  const packageDir = path.dirname(packageInfo.filePath);

  for (const [scriptName, command] of Object.entries(packageInfo.scripts)) {
    const nodeScriptPattern = /\bnode\s+((?:scripts|tools)\/[^\s&|]+|\S*scripts[\\/][^\s&|]+)/g;
    const powershellFilePattern = /\b-File\s+([^\s&|]+)/gi;
    const cdPattern = /\bcd\s+([^&|]+?)(?=\s*&&|\s*\|\||$)/g;
    const pnpmFilterPattern = /\bpnpm\s+--filter\s+([^\s&|]+)\s+([^\s&|]+)/g;

    for (const match of command.matchAll(nodeScriptPattern)) {
      assertExists(packageName, scriptName, packageDir, match[1]);
    }

    for (const match of command.matchAll(powershellFilePattern)) {
      assertExists(packageName, scriptName, packageDir, match[1]);
    }

    for (const match of command.matchAll(cdPattern)) {
      const dir = match[1].trim().replace(/^["']|["']$/g, "");
      assertExists(packageName, scriptName, packageDir, dir);
    }

    for (const match of command.matchAll(pnpmFilterPattern)) {
      const targetPackageName = match[1];
      const targetScriptName = match[2];
      const targetPackage = workspacePackages.get(targetPackageName);
      if (!targetPackage) {
        failures.push(`${packageName}:${scriptName} references missing pnpm filter package: ${targetPackageName}`);
        continue;
      }

      if (!targetPackage.scripts[targetScriptName]) {
        failures.push(`${packageName}:${scriptName} references missing script "${targetScriptName}" in ${targetPackageName}`);
      }
    }
  }
}

for (const [packageName, packageInfo] of workspacePackages.entries()) {
  validatePackageScripts(packageName, packageInfo);
}

if (failures.length > 0) {
  console.error("Package script integrity check failed:");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

const packageScriptCount = [...workspacePackages.values()]
  .reduce((sum, packageInfo) => sum + Object.keys(packageInfo.scripts).length, 0);

console.log(`Package script integrity check passed (${packageScriptCount} scripts checked across ${workspacePackages.size} packages).`);

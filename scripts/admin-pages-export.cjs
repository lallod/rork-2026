const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { parseEnv } = require("node:util");
const { expectedArtifactProject, projectSecrets, scanArtifact } = require("./lib/artifact-secret-policy.cjs");
const { writeHeaders, verifyHeaders } = require("./lib/admin-pages-headers.cjs");

const root = path.resolve(__dirname, "..");
const webRoot = path.join(root, "apps", "web");
const outputDir = path.join(webRoot, ".next-admin-pages");
const packageManager = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const pnpmEntrypoint = process.env.npm_execpath && fs.existsSync(process.env.npm_execpath)
  ? process.env.npm_execpath
  : null;
const command = pnpmEntrypoint ? process.execPath : packageManager;
const commandArgs = pnpmEntrypoint
  ? [pnpmEntrypoint, "--filter", "@kurdlove/web", "build"]
  : ["--filter", "@kurdlove/web", "build"];

function buildExport() {
  fs.rmSync(outputDir, { recursive: true, force: true });
  const result = spawnSync(command, commandArgs, {
    cwd: root,
    env: {
      ...process.env,
      ADMIN_STATIC_EXPORT: "true",
      ADMIN_NEXT_DIST_DIR: ".next-admin-pages",
    },
    stdio: "inherit",
    shell: false,
  });

  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Admin Pages build failed (${result.status ?? 1})`);
}

function verifyExport(directory, env, knownSecrets = []) {
  const projectRef = expectedArtifactProject({ EXPO_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL });
  const adminHtmlPath = path.join(directory, "admin", "index.html");
  const rootHtmlPath = path.join(directory, "index.html");
  const staticDir = path.join(directory, "_next", "static");
  for (const requiredPath of [adminHtmlPath, rootHtmlPath, staticDir]) {
    if (!fs.existsSync(requiredPath)) {
      throw new Error(`Admin Pages export is missing ${path.relative(root, requiredPath)}`);
    }
  }

  const adminHtml = fs.readFileSync(adminHtmlPath, "utf8");
  const rootHtml = fs.readFileSync(rootHtmlPath, "utf8");
  for (const marker of ["KurdLove", "Admin Dashboard", "admin-login-card"]) {
    if (!adminHtml.includes(marker)) throw new Error(`Admin Pages export is missing marker: ${marker}`);
  }
  if (!rootHtml.includes("/admin")) throw new Error("Admin Pages root does not preserve the /admin redirect");

  // SUPABASE_SERVICE_ROLE_KEY and PRIVATE KEY may be documentation labels, not credentials.
  // Reuse the decoded-artifact policy to reject actual secret values and wrong-project keys.
  let checkedFiles = 0, totalBytes = 0, matchingProject = false;
  for (const file of fs.readdirSync(directory, { recursive: true, withFileTypes: true })) {
    if (file.isSymbolicLink()) throw new Error("Admin Pages export contains a symbolic link");
    if (!file.isFile()) continue;
    const absolutePath = path.join(file.parentPath || file.path, file.name);
    const extension = path.extname(file.name).toLowerCase();
    if (![".html", ".js", ".json", ".map", ".txt", ".xml", ".css", ".webmanifest"].includes(extension)
      && !["_headers", "_redirects"].includes(file.name)) continue;
    const size = fs.statSync(absolutePath).size;
    totalBytes += size;
    if (size > 64 * 1024 * 1024 || totalBytes > 128 * 1024 * 1024) throw new Error("Admin Pages text byte budget exceeded");
    const source = fs.readFileSync(absolutePath, "utf8");
    const result = scanArtifact(source, extension, { projectRef, knownSecrets });
    if (result.findings.length) {
      throw new Error(`Admin Pages export rejected ${path.relative(directory, absolutePath)}: ${result.findings.join(", ")}`);
    }
    matchingProject ||= result.matchingSupabaseOrigin;
    checkedFiles++;
  }
  if (!matchingProject) throw new Error("Admin Pages export is missing the expected Supabase project origin");
  const securityHeaders = verifyHeaders(directory, env);
  return { projectRef, checkedFiles, totalBytes, matchingProject, securityHeaders };
}

if (require.main === module) {
  try {
    if (!process.argv.includes("--verify-only")) buildExport();
    const env = {}, knownSecrets = [];
    for (const name of [".env", ".env.production", ".env.local", ".env.production.local"]) {
      const file = path.join(webRoot, name);
      if (!fs.existsSync(file)) continue;
      const values = parseEnv(fs.readFileSync(file, "utf8"));
      Object.assign(env, values);
      knownSecrets.push(...projectSecrets(values));
    }
    Object.assign(env, process.env);
    knownSecrets.push(...projectSecrets(process.env));
    if (!process.argv.includes("--verify-only")) writeHeaders(outputDir, env);
    const result = verifyExport(outputDir, env, [...new Set(knownSecrets)]);
    console.log(`Admin Pages export passed: ${path.relative(root, outputDir)} is ready for a separate HTTPS deployment.`);
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { verifyExport };

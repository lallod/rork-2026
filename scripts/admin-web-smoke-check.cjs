const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const root = process.cwd();
const webRoot = path.join(root, "apps", "web");
const port = Number(process.env.ADMIN_SMOKE_PORT || 3100);
const url = `http://127.0.0.1:${port}/admin`;
const origin = `http://127.0.0.1:${port}`;
const rootUrl = `${origin}/`;
const reuseExistingBuild = process.env.ADMIN_SMOKE_REUSE_BUILD === "1";
const smokeDistDir = reuseExistingBuild ? ".next" : process.env.ADMIN_SMOKE_DIST_DIR || ".next-admin-smoke";
const smokeEnv = {
  ...process.env,
  ADMIN_NEXT_DIST_DIR: smokeDistDir,
};
const smokeLockDir = path.join(root, ".admin-web-smoke.lock");
const nextGeneratedFiles = [
  path.join(webRoot, "next-env.d.ts"),
  path.join(webRoot, "tsconfig.json"),
];
const failures = [];
let smokeServer = null;

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function acquireSmokeLock() {
  const startedAt = Date.now();
  while (true) {
    try {
      fs.mkdirSync(smokeLockDir);
      fs.writeFileSync(path.join(smokeLockDir, "owner.txt"), `admin-smoke:${process.pid}:${new Date().toISOString()}`);
      return;
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;

      const ageMs = Date.now() - (fs.statSync(smokeLockDir).mtimeMs || 0);
      if (ageMs > 10 * 60 * 1000) {
        fs.rmSync(smokeLockDir, { recursive: true, force: true });
        continue;
      }

      if (Date.now() - startedAt > 3 * 60 * 1000) {
        throw new Error("Timed out waiting for admin smoke lock.");
      }

      sleep(1000);
    }
  }
}

function releaseSmokeLock() {
  fs.rmSync(smokeLockDir, { recursive: true, force: true });
}

function snapshotFiles(files) {
  return new Map(files.map((file) => [file, fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null]));
}

function restoreFiles(snapshot) {
  for (const [file, content] of snapshot.entries()) {
    if (content === null) {
      fs.rmSync(file, { force: true });
      continue;
    }
    fs.writeFileSync(file, content);
  }
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd || root,
    shell: true,
    stdio: "inherit",
    env: options.env || process.env,
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed with exit code ${result.status}`);
  }
}

function requestAdmin() {
  return requestUrl(url);
}

function requestRoot() {
  return requestUrl(rootUrl);
}

function requestAsset(assetPath) {
  return requestUrl(new URL(assetPath, origin).toString());
}

function requestUrl(targetUrl) {
  return new Promise((resolve, reject) => {
    const request = http.get(targetUrl, { timeout: 10_000 }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () => {
        resolve({ statusCode: response.statusCode, headers: response.headers, body });
      });
    });

    request.on("timeout", () => {
      request.destroy(new Error("Admin smoke request timed out."));
    });
    request.on("error", reject);
  });
}

function extractStylesheetHrefs(html) {
  const hrefs = [];
  const linkPattern = /<link[^>]+rel=["']stylesheet["'][^>]+href=["']([^"']+)["'][^>]*>/gi;
  let match = linkPattern.exec(html);
  while (match) {
    hrefs.push(match[1]);
    match = linkPattern.exec(html);
  }
  return Array.from(new Set(hrefs));
}

function getMissingAdminCssMarkers(css) {
  return [
    "admin-v2-shell",
    "admin-theme-clean-light",
    "admin-login-card",
    "admin-clean-dashboard",
    "admin-clean-command-strip",
    "admin-v2-sidebar",
    "--admin-production-micro-polish",
    "--admin-final-surface-polish",
    "--admin-final-interaction-polish",
    "--admin-login-micro-polish",
    "--admin-toolbar-stability-polish",
    "--admin-mobile-shell-polish",
    "--admin-readability-polish",
    "--admin-theme-chip-polish",
    "--admin-2026-finish-polish",
    "--admin-compact-record-polish",
    "--admin-compact-dashboard-polish",
    "--admin-main-content-icons-polish",
    "--admin-record-icons-polish",
    "--admin-dense-table-icons-polish",
    "--admin-ultra-compact-icons-polish",
    "--admin-command-center-2030-polish",
    "--admin-guided-editor-collapse-polish",
    "scrollbar-gutter",
    "prefers-reduced-motion",
  ].filter((marker) => !css.includes(marker));
}

async function waitForAdmin() {
  let lastError = null;
  for (let attempt = 0; attempt < 45; attempt += 1) {
    try {
      const response = await requestAdmin();
      if (response.statusCode === 200) return response;
      lastError = new Error(`HTTP ${response.statusCode}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw lastError || new Error("Admin server did not become ready.");
}

function killTree(child) {
  if (!child?.pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
      shell: true,
      stdio: "ignore",
    });
    return;
  }
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    try {
      child.kill("SIGTERM");
    } catch {}
  }
}

function cleanupPort(targetPort) {
  if (process.platform === "win32") {
    spawnSync("powershell", [
      "-NoProfile",
      "-Command",
      `$listeners = Get-NetTCPConnection -LocalPort ${targetPort} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique; foreach ($processId in $listeners) { if ($processId -and $processId -ne 0) { Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue } }`,
    ], {
      stdio: "ignore",
    });
    return;
  }

  spawnSync("sh", ["-lc", `lsof -ti tcp:${targetPort} | xargs -r kill -9`], {
    stdio: "ignore",
  });
}

async function main() {
  acquireSmokeLock();
  try {
    cleanupPort(port);
    if (reuseExistingBuild) {
      const buildIdPath = path.join(webRoot, smokeDistDir, "BUILD_ID");
      if (!fs.existsSync(buildIdPath)) {
        throw new Error("ADMIN_SMOKE_REUSE_BUILD=1 requires an existing successful admin production build.");
      }
      console.log(`Reusing verified admin production build in ${smokeDistDir}...`);
    } else {
      fs.rmSync(path.join(webRoot, smokeDistDir), { recursive: true, force: true });
      console.log(`Building admin web app for smoke test in ${smokeDistDir}...`);
      const generatedFileSnapshot = snapshotFiles(nextGeneratedFiles);
      try {
        run("pnpm", ["--filter", "@kurdlove/web", "build"], { env: smokeEnv });
      } finally {
        restoreFiles(generatedFileSnapshot);
      }
    }

    console.log(`Starting admin smoke server on ${url} with ${smokeDistDir}...`);
    smokeServer = spawn("pnpm", ["exec", "next", "start", "--hostname", "127.0.0.1", "--port", String(port)], {
      cwd: webRoot,
      shell: true,
      detached: process.platform !== "win32",
      env: smokeEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let output = "";
    smokeServer.stdout.on("data", (chunk) => {
      output += chunk.toString();
    });
    smokeServer.stderr.on("data", (chunk) => {
      output += chunk.toString();
    });

    try {
      const first = await waitForAdmin();
      const responses = [first];
      for (let index = 0; index < 4; index += 1) {
        responses.push(await requestAdmin());
      }

      const rootResponse = await requestRoot();
      if (![307, 308].includes(rootResponse.statusCode)) {
        failures.push(`root route returned HTTP ${rootResponse.statusCode}; expected redirect to /admin.`);
      }
      if (!String(rootResponse.headers?.location ?? "").startsWith("/admin")) {
        failures.push("root route did not redirect to /admin.");
      }

      responses.forEach((response, index) => {
        if (response.statusCode !== 200) failures.push(`request ${index + 1} returned HTTP ${response.statusCode}.`);
        if (!response.body.includes("admin-login-card")) failures.push(`request ${index + 1} is missing admin-login-card.`);
        if (!response.body.includes("KurdLove Command")) failures.push(`request ${index + 1} is missing KurdLove Command.`);
        if (response.body.includes("Admin reload needed")) failures.push(`request ${index + 1} rendered admin runtime fallback.`);
      });

      const stylesheetHrefs = extractStylesheetHrefs(first.body);
      if (!stylesheetHrefs.length) {
        failures.push("admin HTML did not include a stylesheet link.");
      } else {
        let combinedCss = "";
        for (const href of stylesheetHrefs) {
          const cssResponse = await requestAsset(href);
          if (cssResponse.statusCode !== 200) {
            failures.push(`admin stylesheet ${href} returned HTTP ${cssResponse.statusCode}.`);
            continue;
          }
          combinedCss += `\n${cssResponse.body}`;
        }
        const missingCssMarkers = getMissingAdminCssMarkers(combinedCss);
        if (missingCssMarkers.length) {
          failures.push(`admin stylesheets loaded, but missed critical KurdLove admin CSS markers: ${missingCssMarkers.join(", ")}.`);
        }
      }
    } finally {
      killTree(smokeServer);
      smokeServer = null;
    }

    if (failures.length > 0) {
      console.error("Admin web smoke check failed:");
      for (const failure of failures) console.error(`- ${failure}`);
      console.error("\nServer output:");
      console.error(output.slice(-4000));
      process.exit(1);
    }

    console.log("Admin web smoke check passed.");
  } finally {
    releaseSmokeLock();
  }
}

main().catch((error) => {
  killTree(smokeServer);
  try {
    releaseSmokeLock();
  } catch {}
  console.error("Admin web smoke check failed:");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

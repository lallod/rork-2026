const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const webRoot = path.join(root, "apps", "web");
const port = Number(process.env.ADMIN_PORT || 3000);
const origin = `http://127.0.0.1:${port}`;
const adminUrl = `${origin}/admin`;
const liveDistDir = process.env.ADMIN_LIVE_DIST_DIR || ".next-admin-live";
const liveEnv = {
  ...process.env,
  ADMIN_NEXT_DIST_DIR: liveDistDir,
};
let server = null;

function run(command, args, cwd = root) {
  const result = spawnSync(command, args, {
    cwd,
    shell: true,
    stdio: "inherit",
    env: liveEnv,
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed with exit code ${result.status}`);
  }
}

function cleanupPort(targetPort) {
  if (process.platform === "win32") {
    spawnSync("powershell", [
      "-NoProfile",
      "-Command",
      `$listeners = Get-NetTCPConnection -LocalPort ${targetPort} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique; foreach ($processId in $listeners) { if ($processId -and $processId -ne 0) { Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue } }`,
    ], { stdio: "ignore" });
    return;
  }
  spawnSync("sh", ["-lc", `lsof -ti tcp:${targetPort} | xargs -r kill -9`], { stdio: "ignore" });
}

function looksLikeKurdLoveDatingAdmin(body) {
  const text = String(body || "");
  const hasDatingAdminMarker =
    text.includes("KurdLove Command") ||
    text.includes("admin-login-card") ||
    text.includes("admin-v2-shell");
  const hasKnownWrongProjectMarker = /\bAI Studio\b|\bAutopilot\b|ai-studio|autopilot/i.test(text);
  return hasDatingAdminMarker && !hasKnownWrongProjectMarker;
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
    request.on("timeout", () => request.destroy(new Error(`Timed out requesting ${targetUrl}`)));
    request.on("error", reject);
  });
}

async function assertPortSafeToClean() {
  try {
    const response = await requestUrl(adminUrl);
    if (looksLikeKurdLoveDatingAdmin(response.body)) return;
    throw new Error(
      `Refusing to stop port ${port}: ${adminUrl} responded HTTP ${response.statusCode}, but it does not look like KurdLove dating admin. Stop the other server manually or set ADMIN_PORT.`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/ECONNREFUSED|connect ECONNREFUSED/i.test(message)) return;
    throw new Error(
      `Refusing to stop port ${port}: could not verify that the running server is KurdLove dating admin. ${message}`,
    );
  }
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

function killServer() {
  if (!server?.pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], {
      shell: true,
      stdio: "ignore",
    });
    return;
  }
  try {
    server.kill("SIGTERM");
  } catch {}
}

async function waitForAdmin() {
  let lastError = null;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await requestUrl(adminUrl);
      if (response.statusCode === 200) return response;
      lastError = new Error(`HTTP ${response.statusCode}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw lastError || new Error("Admin server did not become ready.");
}

async function verifyAdmin() {
  const adminResponse = await waitForAdmin();
  const failures = [];
  if (!adminResponse.body.includes("admin-login-card")) failures.push("missing admin-login-card");
  if (!adminResponse.body.includes("KurdLove Command")) failures.push("missing KurdLove Command");
  if (adminResponse.body.includes("Admin reload needed")) failures.push("rendered runtime fallback");

  const rootResponse = await requestUrl(origin);
  if (![307, 308].includes(rootResponse.statusCode)) failures.push(`root returned HTTP ${rootResponse.statusCode}`);
  if (!String(rootResponse.headers?.location ?? "").startsWith("/admin")) failures.push("root did not redirect to /admin");

  const stylesheetHrefs = extractStylesheetHrefs(adminResponse.body);
  if (!stylesheetHrefs.length) {
    failures.push("missing stylesheet link");
  } else {
    let combinedCss = "";
    for (const href of stylesheetHrefs) {
      const cssResponse = await requestUrl(new URL(href, origin).toString());
      if (cssResponse.statusCode !== 200) {
        failures.push(`stylesheet ${href} returned HTTP ${cssResponse.statusCode}`);
      }
      combinedCss += `\n${cssResponse.body}`;
    }
    const missingCssMarkers = getMissingAdminCssMarkers(combinedCss);
    if (missingCssMarkers.length) {
      failures.push(`missing admin CSS markers: ${missingCssMarkers.join(", ")}`);
    }
  }

  if (failures.length) {
    throw new Error(`Admin server verification failed: ${failures.join("; ")}`);
  }
}

async function main() {
  await assertPortSafeToClean();
  cleanupPort(port);
  fs.rmSync(path.join(webRoot, liveDistDir), { recursive: true, force: true });
  run("pnpm", ["--filter", "@kurdlove/web", "build"]);

  server = spawn("pnpm", ["exec", "next", "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: webRoot,
    shell: true,
    env: liveEnv,
    stdio: "inherit",
  });

  server.on("exit", (code, signal) => {
    if (signal) process.exit(1);
    process.exit(code ?? 1);
  });

  await verifyAdmin();
  console.log(`KurdLove dating admin is verified and running at ${adminUrl}`);
}

process.on("SIGINT", () => {
  killServer();
  process.exit(130);
});
process.on("SIGTERM", () => {
  killServer();
  process.exit(143);
});

main().catch((error) => {
  killServer();
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const port = Number(process.env.ADMIN_PORT || 3000);
const adminUrl = `http://127.0.0.1:${port}/admin`;
const strict = process.argv.includes("--strict");
const ADMIN_GUARD_REFERENCE = "admin:guard";
const ADMIN_LIVE_CHECK_REFERENCE = "admin:live-check";

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    shell: true,
    stdio: options.stdio || "pipe",
    encoding: "utf8",
    env: process.env,
  });
  return {
    ok: result.status === 0,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    status: result.status,
  };
}

function readText(relativePath) {
  try {
    return fs.readFileSync(path.join(process.cwd(), relativePath), "utf8");
  } catch {
    return "";
  }
}

function getStaticGuardFailures() {
  const page = readText("apps/web/app/admin/page.tsx");
  const css = readText("apps/web/app/globals.css");
  const failures = [];
  for (const marker of ["KurdLove Command", "admin-login-card", "getSupabaseClient", "geographyProfileDates"]) {
    if (!page.includes(marker)) failures.push(`admin page missing ${marker}`);
  }
  for (const marker of ["admin-v2-shell", "admin-theme-clean-light", "admin-login-card", "admin-clean-dashboard", "scrollbar-gutter", "prefers-reduced-motion"]) {
    if (!css.includes(marker)) failures.push(`admin CSS missing ${marker}`);
  }
  if (/\bAI Studio\b|\bAI autopilot\b|\bAutopilot\b|ai-studio|autopilot/i.test(page)) {
    failures.push("admin page contains forbidden non-dating admin markers");
  }
  return failures;
}

function getPortOwners() {
  if (process.platform === "win32") {
    const result = spawnSync("powershell", [
      "-NoProfile",
      "-Command",
      `Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique`,
    ], {
      cwd: process.cwd(),
      shell: false,
      stdio: "pipe",
      encoding: "utf8",
      env: process.env,
    });
    return {
      checked: result.status === 0,
      owners: String(result.stdout || "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    };
  }
  const result = run("sh", ["-lc", `lsof -ti tcp:${port}`]);
  return {
    checked: result.status === 0,
    owners: result.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
  };
}

function formatPortStatus(portNumber, portOwners, liveOk) {
  if (portOwners.owners.length) {
    return `Port ${portNumber}: LISTENING (${portOwners.owners.join(", ")})`;
  }

  if (liveOk) {
    return `Port ${portNumber}: HTTP REACHABLE (listener owner unavailable)`;
  }

  if (!portOwners.checked) {
    return `Port ${portNumber}: UNKNOWN (listener check unavailable)`;
  }

  return `Port ${portNumber}: FREE`;
}

function requestAdmin() {
  return new Promise((resolve) => {
    const request = http.get(adminUrl, { timeout: 5000 }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () => {
        resolve({ ok: response.statusCode === 200, statusCode: response.statusCode, body });
      });
    });
    request.on("timeout", () => {
      request.destroy();
      resolve({ ok: false, statusCode: 0, body: "" });
    });
    request.on("error", () => resolve({ ok: false, statusCode: 0, body: "" }));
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

function requestUrl(targetUrl) {
  return new Promise((resolve) => {
    const request = http.get(targetUrl, { timeout: 10_000 }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () => {
        resolve({ ok: response.statusCode === 200, statusCode: response.statusCode, body });
      });
    });
    request.on("timeout", () => {
      request.destroy();
      resolve({ ok: false, statusCode: 0, body: "" });
    });
    request.on("error", () => resolve({ ok: false, statusCode: 0, body: "" }));
  });
}

async function checkAdminCss(html) {
  const stylesheetHrefs = extractStylesheetHrefs(html);
  if (!stylesheetHrefs.length) {
    return ["admin HTML did not include a stylesheet link"];
  }

  let combinedCss = "";
  const failures = [];
  for (const href of stylesheetHrefs) {
    const cssResponse = await requestUrl(new URL(href, `http://127.0.0.1:${port}`).toString());
    if (!cssResponse.ok) {
      const sourceCss = readText("apps/web/app/globals.css");
      if (href.includes("/_next/static/css/app/layout.css") && sourceCss) {
        combinedCss += `\n${sourceCss}`;
        continue;
      }
      failures.push(`admin stylesheet ${href} returned HTTP ${cssResponse.statusCode}`);
      continue;
    }
    combinedCss += `\n${cssResponse.body}`;
  }

  const missingMarkers = getMissingAdminCssMarkers(combinedCss);
  if (missingMarkers.length) {
    failures.push(`admin CSS is missing critical markers: ${missingMarkers.join(", ")}`);
  }
  return failures;
}

async function main() {
  const lines = [];
  let liveCheck = null;
  lines.push("KurdLove admin doctor");
  lines.push(`URL: ${adminUrl}`);

  const staticGuardFailures = getStaticGuardFailures();
  lines.push(`Static guard: ${staticGuardFailures.length ? "BLOCKED" : "OK"}`);
  if (staticGuardFailures.length) {
    lines.push(staticGuardFailures.join(" | "));
  }

  const owners = getPortOwners();
  const live = await requestAdmin();
  lines.push(formatPortStatus(port, owners, live.ok));
  if (!live.ok) {
    lines.push("Live admin: NOT RUNNING");
    lines.push("Next step: pnpm admin:dev");
    if (strict) {
      lines.push("Strict mode: BLOCKED because live admin is required.");
    }
  } else {
    const hasBrand = live.body.includes("KurdLove Command");
    const hasLogin = live.body.includes("admin-login-card");
    const hasFallback = live.body.includes("Admin reload needed");
    lines.push(`Live admin: HTTP ${live.statusCode}`);
    lines.push(`Dating admin markers: ${hasBrand && hasLogin && !hasFallback ? "OK" : "BLOCKED"}`);
    lines.push(`- KurdLove Command: ${hasBrand ? "yes" : "no"}`);
    lines.push(`- admin-login-card: ${hasLogin ? "yes" : "no"}`);
    lines.push(`- runtime fallback: ${hasFallback ? "yes" : "no"}`);

    const liveFailures = await checkAdminCss(live.body);
    liveCheck = { ok: liveFailures.length === 0 };
    lines.push(`Live check: ${liveCheck.ok ? "OK" : "BLOCKED"}`);
    if (!liveCheck.ok) {
      lines.push(liveFailures.join(" | "));
    }
    if (strict && !liveCheck.ok) {
      lines.push("Strict mode: BLOCKED because live admin verification failed.");
    }
  }

  lines.push("Commands:");
  lines.push("- pnpm admin:dev        start verified production admin");
  lines.push("- pnpm admin:status     quick guard + live check");
  lines.push("- pnpm admin:stop       stop verified dating admin");
  lines.push("- pnpm admin:smoke      full build + isolated smoke test");

  console.log(lines.join("\n"));

  if (staticGuardFailures.length) process.exit(1);
  if (strict && !live.ok) process.exit(1);
  if (strict && live.ok && liveCheck?.ok === false) process.exit(1);
  if (live.ok && liveCheck?.ok === false) process.exit(1);
  if (live.ok && (!live.body.includes("KurdLove Command") || live.body.includes("Admin reload needed"))) process.exit(1);
}

main().catch((error) => {
  console.error("Admin doctor failed:");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

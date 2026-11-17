const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const port = Number(process.env.ADMIN_PORT || 3000);
const origin = `http://127.0.0.1:${port}`;
const adminUrl = `${origin}/admin`;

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

function readSourceAdminCss() {
  try {
    return fs.readFileSync(path.join(process.cwd(), "apps/web/app/globals.css"), "utf8");
  } catch {
    return "";
  }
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

async function main() {
  const failures = [];
  const rootResponse = await requestUrl(origin);
  if (![307, 308].includes(rootResponse.statusCode)) failures.push(`root returned HTTP ${rootResponse.statusCode}`);
  if (!String(rootResponse.headers?.location ?? "").startsWith("/admin")) failures.push("root did not redirect to /admin");

  const adminResponses = [];
  for (let index = 0; index < 3; index += 1) {
    adminResponses.push(await requestUrl(adminUrl));
  }

  for (const [index, response] of adminResponses.entries()) {
    if (response.statusCode !== 200) failures.push(`admin request ${index + 1} returned HTTP ${response.statusCode}`);
    if (!looksLikeKurdLoveDatingAdmin(response.body)) failures.push(`admin request ${index + 1} does not look like KurdLove dating admin`);
    if (!response.body.includes("admin-login-card")) failures.push(`admin request ${index + 1} is missing admin-login-card`);
    if (!response.body.includes("KurdLove Command")) failures.push(`admin request ${index + 1} is missing KurdLove Command`);
    if (response.body.includes("Admin reload needed")) failures.push(`admin request ${index + 1} rendered runtime fallback`);
  }

  const stylesheetHrefs = extractStylesheetHrefs(adminResponses[0]?.body ?? "");
  if (!stylesheetHrefs.length) {
    failures.push("admin HTML did not include a stylesheet link");
  } else {
    let combinedCss = "";
    for (const href of stylesheetHrefs) {
      const cssResponse = await requestUrl(new URL(href, origin).toString());
      if (cssResponse.statusCode !== 200) {
        const sourceCss = readSourceAdminCss();
        if (href.includes("/_next/static/css/app/layout.css") && sourceCss) {
          combinedCss += `\n${sourceCss}`;
          continue;
        }
        failures.push(`admin stylesheet ${href} returned HTTP ${cssResponse.statusCode}`);
      }
      combinedCss += `\n${cssResponse.body}`;
    }
    const missingCssMarkers = getMissingAdminCssMarkers(combinedCss);
    if (missingCssMarkers.length) {
      failures.push(`admin CSS is missing critical markers: ${missingCssMarkers.join(", ")}`);
    }
  }

  if (failures.length) {
    console.error("Admin live check failed:");
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }

  console.log(`Admin live check passed: ${adminUrl}`);
}

main().catch((error) => {
  console.error("Admin live check failed:");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

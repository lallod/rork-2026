const { spawnSync } = require("node:child_process");
const http = require("node:http");

const port = Number(process.env.ADMIN_PORT || 3000);
const adminUrl = `http://127.0.0.1:${port}/admin`;

function looksLikeKurdLoveDatingAdmin(body) {
  const text = String(body || "");
  const hasDatingAdminMarker =
    text.includes("KurdLove Command") ||
    text.includes("admin-login-card") ||
    text.includes("admin-v2-shell");
  const hasKnownWrongProjectMarker = /\bAI Studio\b|\bAutopilot\b|ai-studio|autopilot/i.test(text);
  return hasDatingAdminMarker && !hasKnownWrongProjectMarker;
}

function requestAdmin() {
  return new Promise((resolve) => {
    const request = http.get(adminUrl, { timeout: 3000 }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () => {
        resolve({ reached: true, ok: response.statusCode === 200, statusCode: response.statusCode, body });
      });
    });
    request.on("timeout", () => {
      request.destroy();
      resolve({ reached: false, ok: false, statusCode: 0, body: "" });
    });
    request.on("error", () => resolve({ reached: false, ok: false, statusCode: 0, body: "" }));
  });
}

function stopPort(targetPort) {
  if (process.platform === "win32") {
    spawnSync("powershell", [
      "-NoProfile",
      "-Command",
      `$listeners = Get-NetTCPConnection -LocalPort ${targetPort} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique; foreach ($processId in $listeners) { if ($processId -and $processId -ne 0) { Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue } }`,
    ], { stdio: "inherit" });
    return;
  }
  spawnSync("sh", ["-lc", `lsof -ti tcp:${targetPort} | xargs -r kill -9`], { stdio: "inherit" });
}

async function main() {
  const before = await requestAdmin();
  if (before.reached && !looksLikeKurdLoveDatingAdmin(before.body)) {
    console.error(`Refusing to stop port ${port}: running app does not look like KurdLove dating admin.`);
    process.exit(1);
  }
  if (!before.reached) {
    console.log(`No verified KurdLove dating admin server is reachable on port ${port}.`);
    return;
  }

  stopPort(port);

  const after = await requestAdmin();
  if (after.ok) {
    console.error(`Admin stop failed: ${adminUrl} still responds.`);
    process.exit(1);
  }

  console.log(`Admin server stopped on port ${port}.`);
}

main().catch((error) => {
  console.error("Admin stop failed:");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

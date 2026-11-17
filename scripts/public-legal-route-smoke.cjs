const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const root = process.cwd();
const webRoot = path.join(root, "apps", "web");
const expoRoot = path.join(root, "rork-2026-main", "expo");
const { chromium } = require(require.resolve("playwright", { paths: [expoRoot] }));
const externalOrigin = String(process.env.PUBLIC_LEGAL_SMOKE_BASE_URL || "").trim().replace(/\/+$/, "");
let port = Number(process.env.PUBLIC_LEGAL_SMOKE_PORT || 0);
let origin = externalOrigin;
const evidenceDir = path.join(root, ".tmp", "public-legal-smoke");
const routes = [
  ["/legal", "Clear rules and real account controls"],
  ["/privacy", "Privacy Policy"],
  ["/terms", "Terms of Service"],
  ["/community-guidelines", "Community Guidelines"],
  ["/support", "KurdLove Support"],
  ["/account-deletion", "Delete a KurdLove Account"],
];
const viewports = [
  ["mobile", { width: 390, height: 844 }],
  ["desktop", { width: 1440, height: 1000 }],
];

let server = null;

function findFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const availablePort = typeof address === "object" && address ? address.port : 0;
      probe.close((error) => {
        if (error) reject(error);
        else resolve(availablePort);
      });
    });
  });
}

function killTree(child) {
  if (!child?.pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { shell: true, stdio: "ignore" });
    return;
  }
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    try { child.kill("SIGTERM"); } catch {}
  }
}

async function waitForServer() {
  let lastError = null;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(`${origin}/legal`);
      if (response.ok) return;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw lastError || new Error("Public legal server did not become ready.");
}

async function main() {
  fs.rmSync(evidenceDir, { recursive: true, force: true });
  fs.mkdirSync(evidenceDir, { recursive: true });

  if (!externalOrigin) {
    if (!fs.existsSync(path.join(webRoot, ".next", "BUILD_ID"))) {
      throw new Error("Run pnpm web:build before public:legal-smoke.");
    }
    if (!port) port = await findFreePort();
    origin = `http://127.0.0.1:${port}`;
    const nextBin = require.resolve("next/dist/bin/next", { paths: [webRoot] });
    server = spawn(process.execPath, [nextBin, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
      cwd: webRoot,
      shell: false,
      detached: process.platform !== "win32",
      stdio: "ignore",
    });
  }

  await waitForServer();
  const browser = await chromium.launch({ headless: true });
  const failures = [];

  try {
    for (const [viewportName, viewport] of viewports) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      const runtimeErrors = [];
      page.on("pageerror", (error) => runtimeErrors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") runtimeErrors.push(message.text());
      });
      page.on("response", (response) => {
        if (response.status() >= 400) runtimeErrors.push(`HTTP ${response.status()} ${response.url()}`);
      });

      for (const [route, expectedHeading] of routes) {
        runtimeErrors.length = 0;
        const response = await page.goto(`${origin}${route}`, { waitUntil: "networkidle" });
        if (!response || response.status() !== 200) failures.push(`${viewportName} ${route} returned ${response?.status() ?? "no response"}.`);

        const heading = page.getByRole("heading", { level: 1 });
        if (await heading.count() !== 1) {
          failures.push(`${viewportName} ${route} must render exactly one h1.`);
        } else if ((await heading.innerText()).trim() !== expectedHeading) {
          failures.push(`${viewportName} ${route} rendered the wrong h1.`);
        }

        const geometry = await page.evaluate(() => {
          const headingElement = document.querySelector("h1");
          const main = document.querySelector("main");
          const footer = document.querySelector("footer");
          const navigation = document.querySelector(".public-site-header nav");
          const headingRect = headingElement?.getBoundingClientRect();
          const mainRect = main?.getBoundingClientRect();
          const footerRect = footer?.getBoundingClientRect();
          return {
            viewportWidth: window.innerWidth,
            bodyScrollWidth: document.documentElement.scrollWidth,
            headingLeft: headingRect?.left ?? -1,
            headingRight: headingRect?.right ?? -1,
            mainBottom: mainRect?.bottom ?? -1,
            footerTop: footerRect?.top ?? -1,
            navigationClientWidth: navigation?.clientWidth ?? 0,
            navigationScrollWidth: navigation?.scrollWidth ?? 0,
          };
        });

        if (geometry.bodyScrollWidth > geometry.viewportWidth + 1) failures.push(`${viewportName} ${route} has horizontal page overflow.`);
        if (geometry.headingLeft < 0 || geometry.headingRight > geometry.viewportWidth + 1) failures.push(`${viewportName} ${route} clips the main heading.`);
        if (geometry.mainBottom > geometry.footerTop + 1) failures.push(`${viewportName} ${route} overlaps the footer.`);
        if (geometry.navigationScrollWidth > geometry.navigationClientWidth + 1) failures.push(`${viewportName} ${route} clips or scrolls the primary navigation.`);
        if (runtimeErrors.length) failures.push(`${viewportName} ${route} emitted runtime errors: ${runtimeErrors.join(" | ")}`);

        const slug = route === "/legal" ? "legal" : route.slice(1);
        await page.screenshot({ path: path.join(evidenceDir, `${viewportName}-${slug}.png`), fullPage: true });
      }

      await context.close();
    }
  } finally {
    await browser.close();
    killTree(server);
    server = null;
  }

  if (failures.length) {
    console.error("Public legal route smoke failed:");
    failures.forEach((failure) => console.error(`- ${failure}`));
    process.exit(1);
  }

  console.log(`Public legal route smoke passed: ${routes.length} routes at ${viewports.length} responsive viewports. Evidence: ${path.relative(root, evidenceDir)}`);
}

main().catch((error) => {
  killTree(server);
  console.error("Public legal route smoke failed:");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

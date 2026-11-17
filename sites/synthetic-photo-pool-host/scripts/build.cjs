const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const binName = process.platform === "win32" ? "next.cmd" : "next";
const candidates = [
  path.join(root, "node_modules", ".bin", binName),
  path.join(root, "..", "..", "node_modules", ".bin", binName),
];
const nextBin = candidates.find((candidate) => fs.existsSync(candidate));

if (!nextBin) {
  console.error("Could not find Next.js binary.");
  process.exit(1);
}

const result = spawnSync(nextBin, ["build"], {
  cwd: root,
  shell: process.platform === "win32",
  stdio: "inherit",
});

if (result.status !== 0) {
  if (result.error) console.error(result.error.message);
  process.exit(result.status ?? 1);
}

const outDir = path.join(root, "out");
const distDir = path.join(root, "dist");
const clientDir = path.join(distDir, "client");
const internalAssetsDir = path.join(clientDir, "__assets");
const serverDir = path.join(distDir, "server");
const hostingSource = path.join(root, ".openai");
const hostingTarget = path.join(distDir, ".openai");

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(clientDir, { recursive: true });
fs.cpSync(outDir, clientDir, { recursive: true });

// Keep retired source assets locally while excluding them from the Worker.
// Current database references are checked and paused before deployment.
for (const retiredDir of [
  "synthetic-pool",
  "synthetic-pool-coherent-30",
  "synthetic-pool-realistic-pilot",
]) {
  fs.rmSync(path.join(clientDir, retiredDir), { recursive: true, force: true });
}

// Keep active pool files behind virtual public routes so the Worker can set
// explicit MIME and immutable cache headers before returning each asset.
fs.mkdirSync(internalAssetsDir, { recursive: true });
for (const activeDir of ["synthetic-pool-ai20", "synthetic-pool-bashur50"]) {
  const source = path.join(clientDir, activeDir);
  const target = path.join(internalAssetsDir, activeDir);
  if (!fs.existsSync(source)) throw new Error(`Missing active hosted pool: ${activeDir}`);
  fs.renameSync(source, target);
}

fs.mkdirSync(serverDir, { recursive: true });
fs.cpSync(hostingSource, hostingTarget, { recursive: true });

function collectHostedAssetPaths(dir, relativePrefix = "") {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const absolute = path.join(dir, entry.name);
      const relative = path.join(relativePrefix, entry.name);
      if (entry.isDirectory()) return collectHostedAssetPaths(absolute, relative);
      if (
        !entry.isFile()
        || !/[.](?:csv|jpe?g|webp)$/iu.test(entry.name)
      ) return [];
      return [`/${relative.split(path.sep).join("/")}`];
    });
}

const hostedAssetPaths = collectHostedAssetPaths(clientDir).sort((a, b) => a.localeCompare(b));

fs.writeFileSync(
  path.join(serverDir, "index.js"),
  `export default {
  async fetch(request, env) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "GET, HEAD" },
      });
    }

    if (!env?.ASSETS) {
      return new Response("Static asset binding is unavailable.", { status: 503 });
    }

    const url = new URL(request.url);
    const isHostedPool = [
      "/synthetic-pool-ai20/",
      "/synthetic-pool-bashur50/",
    ].some((prefix) => url.pathname.startsWith(prefix));

    if (!isHostedPool) return env.ASSETS.fetch(request);

    const internalUrl = new URL("/__assets" + url.pathname, request.url);
    const response = await env.ASSETS.fetch(new Request(internalUrl, request));
    if (!response.ok) return response;

    const headers = new Headers(response.headers);
    const isWebp = url.pathname.toLowerCase().endsWith(".webp");
    const isCsv = url.pathname.toLowerCase().endsWith(".csv");
    if (isWebp) headers.set("Content-Type", "image/webp");
    if (isCsv) headers.set("Content-Type", "text/csv; charset=utf-8");
    headers.set("Cache-Control", isWebp
      ? "public, max-age=31536000, immutable"
      : "public, max-age=300");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
};
`
);

console.log(
  `Copied static export from out/ to dist/ with ${hostedAssetPaths.length} hosted assets.`
);

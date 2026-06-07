const fs = require("fs");
const path = require("path");

const APP_ROOTS = [
  { key: "mobile", root: "apps/mobile/app", sources: ["apps/mobile/app", "apps/mobile/components"] },
  { key: "rork", root: "rork-2026-main/expo/app", sources: ["rork-2026-main/expo/app", "rork-2026-main/expo/components"] },
];

const ROUTE_PATTERNS = [
  /router\.(?:push|replace|navigate)\(\s*["'`]([^"'`?]+)(?:\?[^"'`]*)?["'`]/g,
  /href=\{?\s*["'`]([^"'`?]+)(?:\?[^"'`]*)?["'`]/g,
  /pathname:\s*["'`]([^"'`]+)["'`]/g,
];

const EMPTY_ROUTE_PATTERNS = [
  /router\.(?:push|replace|navigate)\(\s*["'`]\s*["'`]/g,
  /href=\{?\s*["'`]\s*["'`]/g,
  /pathname:\s*["'`]\s*["'`]/g,
];

const PLACEHOLDER_ROUTE_PATTERNS = [
  /router\.(?:push|replace|navigate)\(\s*["'`](?:#|javascript:)/g,
  /href=\{?\s*["'`](?:#|javascript:)/g,
  /pathname:\s*["'`](?:#|javascript:)/g,
];
const DIRECT_ROUTER_BACK_PATTERN = /router\.back\(\s*\)/g;
const ALLOWED_ROUTER_BACK_FILES = new Set([
  path.normalize("rork-2026-main/expo/lib/routing/navigation.ts"),
]);

function walkFiles(dir, predicate, files = []) {
  if (!fs.existsSync(dir)) return files;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const filePath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(filePath, predicate, files);
    } else if (predicate(filePath)) {
      files.push(filePath);
    }
  }

  return files;
}

function routeFromFile(appRoot, filePath) {
  const relativePath = path.relative(appRoot, filePath).replace(/\\/g, "/");
  if (!/\.(tsx|jsx)$/.test(relativePath) || relativePath.startsWith("+")) {
    return null;
  }

  const routeParts = [];
  for (const part of relativePath.replace(/\.(tsx|jsx)$/, "").split("/")) {
    if (part === "_layout") return null;
    if (part.startsWith("(") && part.endsWith(")")) continue;
    if (part === "index") continue;
    routeParts.push(part);
  }

  return `/${routeParts.join("/")}`;
}

function buildRouteManifest(appRoot) {
  return new Set(
    walkFiles(appRoot, (filePath) => /\.(tsx|jsx)$/.test(filePath))
      .map((filePath) => routeFromFile(appRoot, filePath))
      .filter(Boolean),
  );
}

function routePatternToRegex(routePattern) {
  const source = routePattern
    .split("/")
    .map((part) => {
      if (!part) return "";
      if (/^\[.+\]$/.test(part)) return "[^/]+";
      return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");

  return new RegExp(`^${source}$`);
}

function routeExists(manifest, route) {
  if (manifest.has(route)) return true;
  return Array.from(manifest).some((routePattern) => routePatternToRegex(routePattern).test(route));
}

function extractStaticRouteRefs(sourceFiles) {
  const routeRefs = [];
  const emptyRouteRefs = [];
  const placeholderRouteRefs = [];
  const directRouterBackRefs = [];

  for (const filePath of sourceFiles) {
    const text = fs.readFileSync(filePath, "utf8");

    for (const pattern of EMPTY_ROUTE_PATTERNS) {
      let match;
      while ((match = pattern.exec(text))) {
        emptyRouteRefs.push({
          filePath,
          line: text.slice(0, match.index).split(/\r?\n/).length,
        });
      }
    }

    for (const pattern of PLACEHOLDER_ROUTE_PATTERNS) {
      let match;
      while ((match = pattern.exec(text))) {
        placeholderRouteRefs.push({
          filePath,
          line: text.slice(0, match.index).split(/\r?\n/).length,
        });
      }
    }

    for (const pattern of ROUTE_PATTERNS) {
      let match;
      while ((match = pattern.exec(text))) {
        const route = match[1];
        if (!route.startsWith("/") || route.includes("${") || route.includes("(")) {
          continue;
        }

        routeRefs.push({
          filePath,
          line: text.slice(0, match.index).split(/\r?\n/).length,
          route,
        });
      }
    }

    if (!ALLOWED_ROUTER_BACK_FILES.has(path.normalize(filePath))) {
      let match;
      while ((match = DIRECT_ROUTER_BACK_PATTERN.exec(text))) {
        directRouterBackRefs.push({
          filePath,
          line: text.slice(0, match.index).split(/\r?\n/).length,
        });
      }
    }
  }

  return { routeRefs, emptyRouteRefs, placeholderRouteRefs, directRouterBackRefs };
}

const failures = [];
let checkedCount = 0;

for (const app of APP_ROOTS) {
  const manifest = buildRouteManifest(app.root);
  const sourceFiles = app.sources.flatMap((sourceRoot) => walkFiles(sourceRoot, (filePath) => /\.(tsx|ts|jsx|js)$/.test(filePath)));
  const { routeRefs, emptyRouteRefs, placeholderRouteRefs, directRouterBackRefs } = extractStaticRouteRefs(sourceFiles);

  for (const emptyRouteRef of emptyRouteRefs) {
    failures.push(`${emptyRouteRef.filePath}:${emptyRouteRef.line}: empty route reference`);
  }

  for (const placeholderRouteRef of placeholderRouteRefs) {
    failures.push(`${placeholderRouteRef.filePath}:${placeholderRouteRef.line}: placeholder route reference`);
  }

  for (const directRouterBackRef of directRouterBackRefs) {
    failures.push(`${directRouterBackRef.filePath}:${directRouterBackRef.line}: direct router.back without fallback helper`);
  }

  for (const routeRef of routeRefs) {
    checkedCount += 1;
    if (!routeExists(manifest, routeRef.route)) {
      failures.push(`${routeRef.filePath}:${routeRef.line}: missing route ${routeRef.route}`);
    }
  }
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log(`Route integrity check passed: ${checkedCount} static route refs checked.`);

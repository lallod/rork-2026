const fs = require("fs");
const path = require("path");

const activeAppOnly = process.argv.includes("--active-app");
const APP_ROOTS = [
  { key: "mobile", root: "apps/mobile/app", sources: ["apps/mobile/app", "apps/mobile/components"] },
  { key: "rork", root: "rork-2026-main/expo/app", sources: ["rork-2026-main/expo/app", "rork-2026-main/expo/components"] },
];
const appRootsToCheck = activeAppOnly
  ? APP_ROOTS.filter((app) => app.key === "rork")
  : APP_ROOTS;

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

function extractSmokeRoutes(filePath) {
  if (!fs.existsSync(filePath)) {
    return { routes: [], error: `${filePath}: route smoke script is missing` };
  }

  const source = fs.readFileSync(filePath, "utf8");
  const routesBlock = source.match(/const routes = \[([\s\S]*?)\n\];/);
  if (!routesBlock) {
    return { routes: [], error: `${filePath}: could not read the route smoke inventory` };
  }

  const routes = Array.from(routesBlock[1].matchAll(/["'](\/[^"']*)["']/g), (match) => match[1].split("?")[0]);
  return { routes: Array.from(new Set(routes)), error: null };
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
let smokeCoverageCount = 0;

for (const app of appRootsToCheck) {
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

  if (app.key === "rork") {
    const smokeFile = "rork-2026-main/expo/scripts/web-route-smoke.cjs";
    const smokeInventory = extractSmokeRoutes(smokeFile);
    if (smokeInventory.error) {
      failures.push(smokeInventory.error);
      continue;
    }

    for (const routePattern of manifest) {
      const covered = smokeInventory.routes.some((route) => routePatternToRegex(routePattern).test(route));
      if (!covered) {
        failures.push(`${smokeFile}: active route ${routePattern} is missing from the browser smoke inventory`);
      } else {
        smokeCoverageCount += 1;
      }
    }

    for (const smokeRoute of smokeInventory.routes) {
      if (!routeExists(manifest, smokeRoute)) {
        failures.push(`${smokeFile}: stale browser smoke route ${smokeRoute} has no active route file`);
      }
    }
  }
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log(`Route integrity check passed: ${checkedCount} static route refs and ${smokeCoverageCount} active browser-route coverage entries checked.`);

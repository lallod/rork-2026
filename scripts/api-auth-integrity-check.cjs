const fs = require("fs");

const API_FILE = "apps/api/src/routes/api.ts";
const text = fs.readFileSync(API_FILE, "utf8");

const ROUTE_PATTERN = /apiRouter\.(get|post|patch|put|delete)\(\s*["'`]([^"'`]+)["'`]/g;
const UNSUPPORTED_MUTATION_ROUTE_PATTERN = /\b(?!apiRouter\b)([A-Za-z_$][\w$]*)\.(post|patch|put|delete)\(\s*["'`]([^"'`]+)["'`]/g;
const PUBLIC_ROUTE_PATTERNS = [
  /^\/auth\/login$/,
  /^\/auth\/register$/,
  /^\/auth\/google$/,
];
const PUBLIC_READ_ROUTES = new Set([
  "/health",
]);
const ADMIN_ONLY_ROUTES = new Set([
  "GET /reports",
]);
const REQUIRED_GUARDS = [
  "requireAuthenticatedUser(",
  "requireAdminRequest(",
  "requireDevelopmentRequest(",
  "requireAuth",
  "getRequestUser(",
];
const BODY_OWNERSHIP_FIELD_PATTERN = /\breq\.body\??\.(userId|authorId|ownerId|senderId|organizerId|reporterId)\b/g;
const QUERY_USER_ID_PATTERN = /\breq\.query\.userId\b/g;
const PASSWORD_BODY_PATTERN = /\breq\.body\??\.password\b/;
const AUTH_PASSWORD_MAX_LENGTH_NAME = "AUTH_PASSWORD_MAX_LENGTH";

function lineForIndex(index) {
  return text.slice(0, index).split(/\r?\n/).length;
}

function isPublicRoute(route) {
  return PUBLIC_ROUTE_PATTERNS.some((pattern) => pattern.test(route));
}

function isDevelopmentOnlyRoute(route) {
  return route.startsWith("/dev/")
    || route.startsWith("/demo/")
    || route === "/moderation/check-text";
}

const routes = [];
let match;
while ((match = ROUTE_PATTERN.exec(text))) {
  routes.push({
    method: match[1].toUpperCase(),
    route: match[2],
    index: match.index,
    line: lineForIndex(match.index),
  });
}
const routePaths = new Set(routes.map((route) => route.route));

const failures = [];
if (!text.includes(`const ${AUTH_PASSWORD_MAX_LENGTH_NAME} =`)) {
  failures.push(`${API_FILE}: ${AUTH_PASSWORD_MAX_LENGTH_NAME} must be defined for auth password length limits`);
}

for (const publicRoutePattern of PUBLIC_ROUTE_PATTERNS) {
  const matchesExistingRoute = [...routePaths].some((route) => publicRoutePattern.test(route));
  if (!matchesExistingRoute) {
    failures.push(`${API_FILE}: public route whitelist ${publicRoutePattern} does not match any API route`);
  }
}

for (const publicReadRoute of PUBLIC_READ_ROUTES) {
  if (!routePaths.has(publicReadRoute)) {
    failures.push(`${API_FILE}: public read whitelist ${publicReadRoute} does not match any API route`);
  }
}

for (const adminOnlyRoute of ADMIN_ONLY_ROUTES) {
  const [, routePath] = adminOnlyRoute.split(" ");
  if (!routePaths.has(routePath)) {
    failures.push(`${API_FILE}: admin-only route ${adminOnlyRoute} does not match any API route`);
  }
}

let bodyOwnershipMatch;
while ((bodyOwnershipMatch = BODY_OWNERSHIP_FIELD_PATTERN.exec(text))) {
  failures.push(`${API_FILE}:${lineForIndex(bodyOwnershipMatch.index)}: mutation ownership field ${bodyOwnershipMatch[0]} must come from authenticated context, not request body`);
}

let queryUserIdMatch;
while ((queryUserIdMatch = QUERY_USER_ID_PATTERN.exec(text))) {
  const line = lineForIndex(queryUserIdMatch.index);
  const helperStart = text.lastIndexOf("function getOptionalViewerId", queryUserIdMatch.index);
  const nextFunctionStart = text.indexOf("\nfunction ", queryUserIdMatch.index);
  const isInsideViewerHelper = helperStart !== -1 && (nextFunctionStart === -1 || helperStart < queryUserIdMatch.index && queryUserIdMatch.index < nextFunctionStart);
  if (!isInsideViewerHelper) {
    failures.push(`${API_FILE}:${line}: req.query.userId must be read through getOptionalViewerId`);
  }
}

let unsupportedMatch;
while ((unsupportedMatch = UNSUPPORTED_MUTATION_ROUTE_PATTERN.exec(text))) {
  const receiver = unsupportedMatch[1];
  if (receiver === "app" || receiver.toLowerCase().includes("router")) {
    failures.push(`${API_FILE}:${lineForIndex(unsupportedMatch.index)}: unsupported mutation route declaration ${receiver}.${unsupportedMatch[2]}(${unsupportedMatch[3]}) is not covered by this auth check`);
  }
}

for (let index = 0; index < routes.length; index += 1) {
  const route = routes[index];
  const nextRouteIndex = routes[index + 1]?.index ?? text.length;
  const handlerBody = text.slice(route.index, nextRouteIndex);
  const isMutationRoute = ["POST", "PATCH", "PUT", "DELETE"].includes(route.method);
  const hasGuard = REQUIRED_GUARDS.some((guard) => handlerBody.includes(guard));

  if (route.route.startsWith("/admin/") && !handlerBody.includes("requireAdminRequest(")) {
    failures.push(`${API_FILE}:${route.line}: ${route.method} ${route.route} must call requireAdminRequest`);
  }

  if (ADMIN_ONLY_ROUTES.has(`${route.method} ${route.route}`) && !handlerBody.includes("requireAdminRequest(")) {
    failures.push(`${API_FILE}:${route.line}: ${route.method} ${route.route} must call requireAdminRequest`);
  }

  if (isDevelopmentOnlyRoute(route.route)) {
    if (!handlerBody.includes("requireDevelopmentRequest(")) {
      failures.push(`${API_FILE}:${route.line}: ${route.method} ${route.route} must call requireDevelopmentRequest`);
    }

    if (!text.includes(`req.path === "${route.route}"`)) {
      failures.push(`${API_FILE}:${route.line}: ${route.method} ${route.route} must be listed in isDevelopmentOnlyRequest`);
    }
  }

  if (route.method === "GET" && PUBLIC_READ_ROUTES.has(route.route) && !text.includes(`req.path === "${route.route}"`)) {
    failures.push(`${API_FILE}:${route.line}: public read route ${route.route} must be listed in isPublicReadRequest`);
  }

  if (isMutationRoute && !hasGuard && !isPublicRoute(route.route)) {
    failures.push(`${API_FILE}:${route.line}: ${route.method} ${route.route} has no obvious auth, admin, or development guard`);
  }

  if (PASSWORD_BODY_PATTERN.test(handlerBody) && !handlerBody.includes(AUTH_PASSWORD_MAX_LENGTH_NAME)) {
    failures.push(`${API_FILE}:${route.line}: ${route.method} ${route.route} reads req.body.password without ${AUTH_PASSWORD_MAX_LENGTH_NAME}`);
  }
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log(`API auth integrity check passed: ${routes.length} API routes checked.`);

const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const failures = [];

function read(relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    failures.push(`Missing monitoring file: ${relativePath}`);
    return "";
  }
  return fs.readFileSync(absolutePath, "utf8");
}

function requireText(source, pattern, label) {
  if (!pattern.test(source)) failures.push(`${label} must include ${pattern}`);
}

const appMonitoring = read("rork-2026-main/expo/lib/monitoring/sentry.ts");
const appBoundary = read("rork-2026-main/expo/components/AppErrorBoundary.tsx");
const appLayout = read("rork-2026-main/expo/app/_layout.tsx");
const adminClient = read("apps/web/instrumentation-client.ts");
const adminServer = read("apps/web/sentry.server.config.ts");
const adminEdge = read("apps/web/sentry.edge.config.ts");
const adminInstrumentation = read("apps/web/instrumentation.ts");
const adminError = read("apps/web/app/global-error.tsx");
const nextConfig = read("apps/web/next.config.mjs");
const rootEnv = read(".env.example");
const easConfig = read("rork-2026-main/expo/eas.json");

for (const [label, source] of [["App monitoring", appMonitoring], ["Admin client monitoring", adminClient], ["Admin server monitoring", adminServer], ["Admin edge monitoring", adminEdge]]) {
  requireText(source, /sendDefaultPii:\s*false/u, label);
}
requireText(appMonitoring, /const enabled = \/\^https/u, "App monitoring");
for (const [label, source] of [["Admin client monitoring", adminClient], ["Admin server monitoring", adminServer], ["Admin edge monitoring", adminEdge]]) {
  requireText(source, /enabled:\s*\/\^https/u, label);
}
requireText(appMonitoring, /attachScreenshot:\s*false/u, "App monitoring");
requireText(appMonitoring, /attachViewHierarchy:\s*false/u, "App monitoring");
requireText(appMonitoring, /redacted-email/u, "App monitoring redaction");
requireText(appBoundary, /componentDidCatch/u, "App error boundary");
requireText(appLayout, /<AppErrorBoundary>/u, "App root layout");
requireText(appLayout, /Sentry\.wrap\(RootLayout\)/u, "App root layout");
requireText(adminInstrumentation, /captureRequestError/u, "Admin server instrumentation");
requireText(adminError, /Sentry\.captureException\(error\)/u, "Admin global error boundary");
requireText(nextConfig, /withSentryConfig/u, "Admin Next configuration");
requireText(rootEnv, /EXPO_PUBLIC_SENTRY_DSN=""/u, "Root environment template");
requireText(rootEnv, /SENTRY_AUTH_TOKEN=""/u, "Root environment template");

if (/SENTRY_AUTH_TOKEN|SENTRY_DSN/u.test(easConfig)) {
  failures.push("EAS config must not hardcode Sentry credentials; use managed EAS environment values");
}
if (/https:\/\/[^"']+@[^"']+\.ingest\./u.test(`${appMonitoring}\n${adminClient}\n${adminServer}\n${adminEdge}`)) {
  failures.push("Monitoring source must not hardcode a Sentry DSN");
}

if (failures.length > 0) {
  console.error("Monitoring integrity check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("Monitoring integrity check passed: app/admin crash boundaries are opt-in, privacy-redacted, and free of committed credentials.");

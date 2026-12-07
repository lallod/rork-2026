const { existsSync, readFileSync } = require("node:fs");
const path = require("node:path");

const REQUIRED_FALSE_FLAGS = [
  "EXPO_PUBLIC_ALLOW_DEMO_ACCESS",
  "EXPO_PUBLIC_ENABLE_DEMO_TOOLS",
  "EXPO_PUBLIC_ENABLE_E2E_AUTH",
  "EXPO_PUBLIC_PAYMENTS_ENABLED",
];

function loadDotEnvFile(filePath) {
  const values = {};
  if (!existsSync(filePath)) {
    return values;
  }

  const lines = readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex === -1) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    const rawValue = trimmed.slice(separatorIndex + 1).trim();
    const value = rawValue.replace(/^["']|["']$/g, "");
    if (key) {
      values[key] = value;
    }
  }
  return values;
}

const rorkExpoEnv = loadDotEnvFile(path.join(process.cwd(), "rork-2026-main", "expo", ".env"));
const easConfigPath = path.join(process.cwd(), "rork-2026-main", "expo", "eas.json");
const easProductionEnv = existsSync(easConfigPath)
  ? JSON.parse(readFileSync(easConfigPath, "utf8")).build?.production?.env ?? {}
  : {};
const rorkEnv = {
  ...rorkExpoEnv,
  ...easProductionEnv,
  ...process.env,
};

function isHttpsOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && Boolean(url.host)
      && url.pathname === "/"
      && url.search === ""
      && url.hash === "";
  } catch {
    return false;
  }
}

const failures = [];
const authProvider = (rorkEnv.EXPO_PUBLIC_AUTH_PROVIDER ?? "").trim();

if (authProvider === "supabase") {
  if (!isHttpsOrigin(rorkEnv.EXPO_PUBLIC_SUPABASE_URL ?? "")) {
    failures.push("EXPO_PUBLIC_SUPABASE_URL must be a production https Supabase origin.");
  }
  if (!String(rorkEnv.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "").trim()) {
    failures.push("EXPO_PUBLIC_SUPABASE_ANON_KEY is required for Supabase production builds.");
  }
} else {
  const apiUrl = String(rorkEnv.EXPO_PUBLIC_API_URL ?? rorkEnv.EXPO_PUBLIC_RORK_API_BASE_URL ?? "").trim();
  if (!apiUrl) {
    failures.push("EXPO_PUBLIC_API_URL or EXPO_PUBLIC_RORK_API_BASE_URL is required when EXPO_PUBLIC_AUTH_PROVIDER is not supabase.");
  } else if (!isHttpsOrigin(apiUrl)) {
    failures.push("API URL must be a production https origin without path, query, or hash.");
  }
}

if (rorkEnv.EXPO_PUBLIC_REQUIRE_AUTH !== "true") {
  failures.push("EXPO_PUBLIC_REQUIRE_AUTH must be true for production builds.");
}

const requiresBetaInvite = rorkEnv.EXPO_PUBLIC_REQUIRE_BETA_INVITE === "true";
const publicSignupApproved = rorkEnv.EXPO_PUBLIC_PUBLIC_SIGNUP_APPROVED === "true";
if (!requiresBetaInvite && !publicSignupApproved) {
  failures.push("Public signup cannot be opened until EXPO_PUBLIC_PUBLIC_SIGNUP_APPROVED=true; keep EXPO_PUBLIC_REQUIRE_BETA_INVITE=true during closed beta.");
}

for (const key of REQUIRED_FALSE_FLAGS) {
  if ((rorkEnv[key] ?? "false").toLowerCase() === "true") {
    failures.push(`${key} must be false for production builds.`);
  }
}

const paymentProvider = (rorkEnv.EXPO_PUBLIC_PAYMENT_PROVIDER ?? rorkEnv.EXPO_PUBLIC_MEMBERSHIP_CHECKOUT_PROVIDER ?? "").trim();
if ((rorkEnv.EXPO_PUBLIC_PAYMENTS_ENABLED ?? "false").toLowerCase() === "true" && !paymentProvider) {
  failures.push("EXPO_PUBLIC_PAYMENT_PROVIDER must be set before EXPO_PUBLIC_PAYMENTS_ENABLED can be true.");
}

if (failures.length > 0) {
  console.error("Frontend production env check failed:");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log("Frontend production env check passed.");

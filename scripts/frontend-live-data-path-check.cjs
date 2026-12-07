const { existsSync, readFileSync } = require("node:fs");
const path = require("node:path");

const failures = [];
const root = process.cwd();

function loadDotEnv(filePath) {
  const values = {};
  if (!existsSync(filePath)) return values;

  for (const line of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex === -1) continue;
    const key = trimmed.slice(0, separatorIndex).trim();
    const value = trimmed.slice(separatorIndex + 1).trim().replace(/^["']|["']$/g, "");
    if (key) values[key] = value;
  }

  return values;
}

function isSupabaseOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && /^[a-z0-9]{20}\.supabase\.co$/i.test(url.hostname)
      && url.pathname === "/";
  } catch {
    return false;
  }
}

const env = {
  ...loadDotEnv(path.join(root, "rork-2026-main", "expo", ".env")),
  ...process.env,
};

if (env.EXPO_PUBLIC_AUTH_PROVIDER !== "supabase") {
  failures.push("Active production app data path must use EXPO_PUBLIC_AUTH_PROVIDER=supabase.");
}

if (!isSupabaseOrigin(env.EXPO_PUBLIC_SUPABASE_URL ?? "")) {
  failures.push("Active production app data path must point at a real Supabase project origin.");
}

if (!String(env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "").trim()) {
  failures.push("Active production app data path requires EXPO_PUBLIC_SUPABASE_ANON_KEY.");
}

if (String(env.EXPO_PUBLIC_API_URL ?? env.EXPO_PUBLIC_RORK_API_BASE_URL ?? "").trim()) {
  failures.push("Do not set EXPO_PUBLIC_API_URL/EXPO_PUBLIC_RORK_API_BASE_URL for the current Supabase-native launch path.");
}

if (failures.length > 0) {
  console.error("Frontend live data path check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("Frontend live data path check passed: active app/admin launch path is Supabase-native and does not require the Prisma API.");

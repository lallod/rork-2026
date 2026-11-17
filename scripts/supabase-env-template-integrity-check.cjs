const fs = require("node:fs");
const path = require("node:path");

const templatePath = path.join(process.cwd(), "apps", "api", "supabase.env.example");

function readTemplateVariables(filePath) {
  const source = fs.readFileSync(filePath, "utf8");
  const variables = new Map();

  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match) {
      continue;
    }

    variables.set(match[1], match[2].trim().replace(/^["']|["']$/g, ""));
  }

  return variables;
}

function requireVariable(variables, key) {
  const value = variables.get(key);
  if (!value) {
    throw new Error(`${key} is missing from apps/api/supabase.env.example.`);
  }

  return value;
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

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

if (!fs.existsSync(templatePath)) {
  throw new Error("apps/api/supabase.env.example is missing.");
}

const variables = readTemplateVariables(templatePath);
const databaseUrl = requireVariable(variables, "DATABASE_URL");
const directUrl = requireVariable(variables, "DIRECT_URL");
const jwtSecret = requireVariable(variables, "JWT_SECRET");
const apiBaseUrl = requireVariable(variables, "API_BASE_URL");
const corsOrigin = requireVariable(variables, "CORS_ORIGIN");
const mediaStorageProvider = requireVariable(variables, "MEDIA_STORAGE_PROVIDER");
const supabaseUrl = requireVariable(variables, "SUPABASE_URL");
const serviceRoleKey = requireVariable(variables, "SUPABASE_SERVICE_ROLE_KEY");
const bucket = requireVariable(variables, "SUPABASE_STORAGE_BUCKET");
const expoPushDeliveryEnabled = requireVariable(variables, "EXPO_PUSH_DELIVERY_ENABLED");
const allowPreviewMembershipCheckout = requireVariable(variables, "ALLOW_PREVIEW_MEMBERSHIP_CHECKOUT");
const allowProductionDemoSeed = requireVariable(variables, "ALLOW_PRODUCTION_DEMO_SEED");

assert(
  databaseUrl.includes("pooler.supabase.com"),
  "DATABASE_URL in apps/api/supabase.env.example must use the Supabase shared pooler host for runtime connections."
);
assert(
  !databaseUrl.includes("[SUPABASE-SERVICE-ROLE-KEY]"),
  "DATABASE_URL must not contain the service role key placeholder."
);
assert(
  directUrl.includes("@db.") && directUrl.includes(".supabase.co"),
  "DIRECT_URL in apps/api/supabase.env.example must use the direct Supabase database host for Prisma db:push/migrations."
);
assert(
  !directUrl.includes("pooler.supabase.com"),
  "DIRECT_URL must not use the Supabase pooler; Prisma schema pushes need the direct connection."
);
assert(
  /^\[[A-Z0-9-]+\]$/.test(jwtSecret),
  "JWT_SECRET in apps/api/supabase.env.example must stay as a placeholder, not a real secret."
);
assert(
  isHttpsOrigin(apiBaseUrl),
  "API_BASE_URL in apps/api/supabase.env.example must be an https origin without path, query, or hash."
);
assert(
  isHttpsOrigin(corsOrigin),
  "CORS_ORIGIN in apps/api/supabase.env.example must be an https origin without path, query, or hash."
);
assert(
  mediaStorageProvider === "supabase",
  "MEDIA_STORAGE_PROVIDER in apps/api/supabase.env.example must be supabase."
);
assert(
  /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl),
  "SUPABASE_URL in apps/api/supabase.env.example must be the Supabase project URL."
);
assert(
  /^\[[A-Z0-9-]+\]$/.test(serviceRoleKey),
  "SUPABASE_SERVICE_ROLE_KEY in apps/api/supabase.env.example must stay as a placeholder, not a real key."
);
assert(
  bucket === "media",
  "SUPABASE_STORAGE_BUCKET in apps/api/supabase.env.example must default to media."
);
assert(
  expoPushDeliveryEnabled === "false",
  "EXPO_PUSH_DELIVERY_ENABLED in apps/api/supabase.env.example must stay false until native push tokens and delivery are intentionally enabled."
);
assert(
  allowPreviewMembershipCheckout === "false",
  "ALLOW_PREVIEW_MEMBERSHIP_CHECKOUT in apps/api/supabase.env.example must stay false until a real payment provider is configured."
);
assert(
  allowProductionDemoSeed === "false",
  "ALLOW_PRODUCTION_DEMO_SEED in apps/api/supabase.env.example must stay false unless a production demo reset is intentional."
);

console.log("Supabase env template integrity check passed.");

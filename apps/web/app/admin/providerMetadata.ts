export type ProviderStatus = "not_started" | "in_progress" | "configured" | "verified" | "blocked";

export const providerDefaults = {
  google_status: "not_started" as ProviderStatus,
  google_web_client_id: null as string | null,
  google_ios_client_id: null as string | null,
  google_android_client_id: null as string | null,
  google_supabase_provider_configured: false,
  apple_status: "not_started" as ProviderStatus,
  apple_services_id: null as string | null,
  apple_team_id: null as string | null,
  apple_key_id: null as string | null,
  apple_supabase_provider_configured: false,
  payment_status: "not_started" as ProviderStatus,
  payment_provider: "revenuecat" as const,
  revenuecat_ios_public_api_key: null as string | null,
  revenuecat_android_public_api_key: null as string | null,
  revenuecat_offering_id: "default",
  revenuecat_premium_product_id: null as string | null,
  revenuecat_gold_product_id: null as string | null,
  revenuecat_premium_entitlement_id: "premium",
  revenuecat_gold_entitlement_id: "gold",
  store_products_configured: false,
  payment_webhook_secret_configured: false,
  receipt_lifecycle_verified: false,
  notes: "",
};

export type ProviderValues = typeof providerDefaults;
export type ProviderSettings = ProviderValues & { environment: "production"; updated_at: string };
export type ProviderField = keyof ProviderValues;
const fields = Object.keys(providerDefaults) as ProviderField[];
export const providerReadColumns = ["environment", "updated_at", ...fields].join(",");
const statuses = ["not_started", "in_progress", "configured", "verified", "blocked"];
const privateMaterial = /-----BEGIN[\s\S]*PRIVATE KEY|\b(?:sk_|sb_secret_|ghp_|gho_|sntrys_)[A-Za-z0-9_-]+|\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/i;

export function providerValidation(value: ProviderValues): string[] {
  const errors: string[] = [];
  for (const field of fields) {
    const entry = value[field];
    if (typeof providerDefaults[field] === "boolean") {
      if (typeof entry !== "boolean") errors.push(`${field}: expected a checkbox value.`);
      continue;
    }
    if (entry === null && providerDefaults[field] === null) continue;
    if (typeof entry !== "string") { errors.push(`${field}: expected text.`); continue; }
    if (privateMaterial.test(entry)) { errors.push(`${field}: private credentials are not allowed.`); continue; }
    if (field === "notes") {
      if (entry.length > 4000) errors.push("notes: maximum 4000 characters.");
      continue;
    }
    if (field.endsWith("_status")) {
      if (!statuses.includes(entry)) errors.push(`${field}: unknown status.`);
      continue;
    }
    if (field === "payment_provider") {
      if (entry !== "revenuecat") errors.push("payment_provider: unsupported provider.");
      continue;
    }
    if (!entry) continue;
    const pattern = field.startsWith("google_") ? /^[A-Za-z0-9.-]+\.apps\.googleusercontent\.com$/
      : field === "apple_team_id" || field === "apple_key_id" ? /^[A-Za-z0-9]{5,20}$/
      : field === "revenuecat_ios_public_api_key" ? /^appl_[A-Za-z0-9]+$/
      : field === "revenuecat_android_public_api_key" ? /^goog_[A-Za-z0-9]+$/
      : /^[A-Za-z0-9_$][A-Za-z0-9._:$-]{0,254}$/;
    if (entry.length > 500 || !pattern.test(entry)) errors.push(`${field}: enter a public identifier in its expected format, without spaces or line breaks.`);
  }
  return errors;
}

// Only the existing RPC's editable fields cross the write boundary.
export function providerPayload(value: ProviderValues, saved?: ProviderValues): Partial<ProviderValues> {
  if (providerValidation(value).length) throw new Error("Review the provider fields before saving or copying.");
  return Object.fromEntries(fields.filter(field => !saved || value[field] !== saved[field]).map(field => [field, value[field]]));
}

export function readProviderSettings(input: unknown): ProviderSettings {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid provider metadata.");
  const row = input as Record<string, unknown>;
  if (row.environment !== "production" || fields.some(field => !(field in row))) throw new Error("Incomplete provider metadata.");
  const values = Object.fromEntries(fields.map(field => [field, row[field]])) as ProviderValues;
  if (providerValidation(values).length) throw new Error("Provider metadata needs review in its secure storage. No values were displayed or changed.");
  return { ...values, environment: "production", updated_at: typeof row.updated_at === "string" && Number.isFinite(Date.parse(row.updated_at)) ? row.updated_at : "" };
}

export function providerBuildValues(saved: ProviderSettings): string {
  providerPayload(saved);
  const mappings: Array<[string, ProviderField]> = [
    ["GOOGLE_WEB_CLIENT_ID", "google_web_client_id"], ["GOOGLE_IOS_CLIENT_ID", "google_ios_client_id"], ["GOOGLE_ANDROID_CLIENT_ID", "google_android_client_id"],
    ["REVENUECAT_IOS_API_KEY", "revenuecat_ios_public_api_key"], ["REVENUECAT_ANDROID_API_KEY", "revenuecat_android_public_api_key"],
    ["REVENUECAT_OFFERING_ID", "revenuecat_offering_id"],
    ["REVENUECAT_PREMIUM_ENTITLEMENT_ID", "revenuecat_premium_entitlement_id"], ["REVENUECAT_GOLD_ENTITLEMENT_ID", "revenuecat_gold_entitlement_id"],
  ];
  return ["# Saved identifiers only. Select and verify the target environment before use.", "# Operator status is not permission to activate a feature.",
    "EXPO_PUBLIC_APPLE_SIGN_IN_ENABLED=false", "EXPO_PUBLIC_PAYMENTS_ENABLED=false", "EXPO_PUBLIC_PAYMENT_PROVIDER=revenuecat",
    ...mappings.map(([name, field]) => `EXPO_PUBLIC_${name}=${saved[field] || "[required]"}`),
    "# Legacy tier IDs cannot identify billing periods. Verify exact SDK products before filling these blank values.",
    "# Gold sales stay disabled; existing entitlements remain restorable.",
    "EXPO_PUBLIC_REVENUECAT_IOS_PREMIUM_MONTHLY_PRODUCT_ID=",
    "EXPO_PUBLIC_REVENUECAT_IOS_PREMIUM_ANNUAL_PRODUCT_ID=",
    "EXPO_PUBLIC_REVENUECAT_ANDROID_PREMIUM_MONTHLY_PRODUCT_ID=",
    "EXPO_PUBLIC_REVENUECAT_ANDROID_PREMIUM_ANNUAL_PRODUCT_ID=",
  ].join("\n");
}

export function adminProjectTarget(value: string | undefined) {
  try {
    const url = new URL(value || "");
    const match = url.hostname.match(/^([a-z0-9]{20})\.supabase\.co$/);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.pathname !== "/" || url.search || url.hash || !match) throw new Error();
    const ref = match[1];
    return { ref, label: ref === "jajzwkfwuoxkvisvznet" ? "Staging" : ref === "eauapgyhgzzasibwfxpp" ? "Production" : "Unclassified project", portal: `https://supabase.com/dashboard/project/${ref}` };
  } catch { return { ref: null, label: "Project not identified", portal: "https://supabase.com/dashboard" }; }
}

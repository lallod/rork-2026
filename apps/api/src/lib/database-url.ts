export type SupabaseDatabaseHostPolicy = "pooler" | "direct";

export type DatabaseUrlValidationResult =
  | { ok: true; url: URL }
  | { ok: false; message: string };

export function containsDatabaseUrlPlaceholder(value: string) {
  const normalized = value.trim().toLowerCase();
  return normalized.includes("[your-password]")
    || normalized.includes("[password]")
    || normalized.includes("your-password")
    || normalized.includes("your_password")
    || normalized.includes("placeholder");
}

export function validatePostgresDatabaseUrl(
  label: string,
  value: string,
  hostPolicy: SupabaseDatabaseHostPolicy,
): DatabaseUrlValidationResult {
  const trimmed = value.trim();
  if (!trimmed) {
    return { ok: false, message: `${label} is required.` };
  }

  if (containsDatabaseUrlPlaceholder(trimmed)) {
    return { ok: false, message: `Replace placeholder credentials in ${label}.` };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: `${label} must be a valid postgres:// or postgresql:// connection URL.` };
  }

  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    return { ok: false, message: `${label} must use the postgres:// or postgresql:// protocol.` };
  }
  if (!parsed.hostname || !parsed.pathname.replace(/^\//, "")) {
    return { ok: false, message: `${label} must include a database host and database name.` };
  }
  if (!parsed.username || !parsed.password) {
    return { ok: false, message: `${label} must include both database username and password.` };
  }

  if (hostPolicy === "pooler" && !parsed.hostname.includes("pooler.supabase.com")) {
    return { ok: false, message: `${label} must use the Supabase shared pooler host for API runtime connections.` };
  }

  if (hostPolicy === "direct" && (parsed.hostname.includes("pooler.supabase.com") || !/^db\.[a-z0-9-]+\.supabase\.co$/i.test(parsed.hostname))) {
    return { ok: false, message: `${label} must use the direct Supabase database host, not the pooler host.` };
  }

  return { ok: true, url: parsed };
}

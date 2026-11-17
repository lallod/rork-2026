function decodeBase64Url(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(normalized.length + ((4 - normalized.length % 4) % 4), "=");
  return Buffer.from(padded, "base64").toString("utf8");
}

function readJwtPayload(value: string) {
  const parts = value.split(".");
  if (parts.length !== 3 || !parts[1]) {
    return null;
  }

  try {
    return JSON.parse(decodeBase64Url(parts[1])) as { role?: unknown };
  } catch {
    return null;
  }
}

export function assertSupabaseServiceRoleKey(value: string) {
  const normalized = value.trim();
  const lower = normalized.toLowerCase();
  if (lower.includes("your_") || lower.includes("your-") || lower.includes("placeholder") || lower.includes("[supabase")) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY must be a real server-side service role key, not a placeholder.");
  }

  const payload = readJwtPayload(normalized);
  if (!payload?.role) {
    return;
  }

  if (payload.role !== "service_role") {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY must use the service_role role, not an anon or publishable client key.");
  }
}

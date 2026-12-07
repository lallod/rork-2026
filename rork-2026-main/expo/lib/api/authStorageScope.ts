type AuthStorageConfig = {
  provider?: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  apiBaseUrl: string | null;
};

export function normalizeApiBaseUrl(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  const url = new URL(value.trim());
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error("Invalid API address");
  }
  const path = url.pathname.replace(/\/$/, "").replace(/\/api$/, "");
  return `${url.origin}${path}`;
}

export function resolveApiAuthStorageScope(config: AuthStorageConfig) {
  try {
    const provider = config.provider?.trim().toLowerCase() || "api";
    if (provider !== "api" && provider !== "supabase") return null;
    const apiBaseUrl = config.apiBaseUrl;
    if (apiBaseUrl !== null) {
      const url = new URL(apiBaseUrl);
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash
        || `${url.origin}${url.pathname === "/" ? "" : url.pathname}` !== apiBaseUrl) return null;
    }
    let issuer = apiBaseUrl;
    if (provider === "supabase") {
      if (!config.supabaseAnonKey?.trim()) return null;
      const url = new URL(config.supabaseUrl?.trim() ?? "");
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password
        || url.search || url.hash || url.pathname !== "/") return null;
      issuer = url.origin;
    }
    if (!issuer) return null;
    // The cache also serves Supabase sessions; API destinations are explicit, not interchangeable issuers.
    const identity = JSON.stringify([2, provider, issuer, apiBaseUrl]);
    return identity.length <= 4096 ? { identity, provider, apiBaseUrl } : null;
  } catch { return null; }
}

type SettingsResult = { data: unknown; error: unknown };
export type EmailLocaleSettingsReader = (recipientId: string, signal: AbortSignal) => PromiseLike<SettingsResult>;

export type ProviderEmailLanguage = Readonly<{
  code: "en" | "ckb";
  locale: "en-US" | "ckb-IQ";
  direction: "ltr" | "rtl";
  source: "account-settings" | "registration-metadata" | "default";
  fallbackReason: "missing-preference" | "unsupported-preference" | null;
}>;

export class ProviderEmailLocaleError extends Error {
  constructor(public readonly code: "INVALID_RECIPIENT" | "SETTINGS_UNAVAILABLE" | "SETTINGS_MISMATCH" | "CANCELLED" | "TIMEOUT") {
    super(code);
    this.name = "ProviderEmailLocaleError";
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function language(value: unknown): "en" | "ckb" | null {
  if (typeof value !== "string" || value.length > 64) return null;
  const code = value.trim().toLowerCase();
  if (["en", "en-us", "english"].includes(code)) return "en";
  if (["ckb", "ckb-iq", "ku-sorani", "kurdish_sorani", "kurdish (sorani)", "sorani"].includes(code)) return "ckb";
  return null;
}

function selection(value: unknown, source: "account-settings" | "registration-metadata"): ProviderEmailLanguage {
  const selected = language(value), code = selected ?? "en";
  return Object.freeze({ code, locale: code === "ckb" ? "ckb-IQ" : "en-US", direction: code === "ckb" ? "rtl" : "ltr",
    source: selected ? source : "default", fallbackReason: selected ? null : value == null || value === "" ? "missing-preference" : "unsupported-preference" });
}

// Server-only adapter, not an HTTP handler. The caller must authenticate the Auth event
// and obtain this user from that event or Auth admin lookup, never a client-supplied ID.
// It selects copy only: no addresses, links, tokens, privileges, template approval or sending.
// Inject a server-owned read of user_settings(user_id,app_language), filtered by recipientId.
export async function resolveProviderEmailLanguage(
  readSettings: EmailLocaleSettingsReader,
  verifiedAuthUser: { id: string; user_metadata?: unknown },
  signal?: AbortSignal,
): Promise<ProviderEmailLanguage> {
  const id = verifiedAuthUser?.id;
  if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    throw new ProviderEmailLocaleError("INVALID_RECIPIENT");
  }
  const recipientId = id.toLowerCase(), metadata = record(verifiedAuthUser.user_metadata);
  const registrationLanguage = metadata && Object.hasOwn(metadata, "app_language") ? metadata.app_language : undefined;
  if (signal?.aborted) throw new ProviderEmailLocaleError("CANCELLED");

  const controller = new AbortController();
  let stop: ProviderEmailLocaleError | null = null;
  let rejectStopped!: (error: ProviderEmailLocaleError) => void;
  const stopped = new Promise<never>((_, reject) => { rejectStopped = reject; });
  const cancel = (code: "CANCELLED" | "TIMEOUT") => {
    if (stop) return;
    stop = new ProviderEmailLocaleError(code);
    rejectStopped(stop);
    controller.abort();
  };
  const onAbort = () => cancel("CANCELLED");
  signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => cancel("TIMEOUT"), 3000);
  try {
    // The race also bounds clients which ignore AbortSignal; late results are discarded.
    const query = Promise.resolve().then(() => {
      if (stop) throw stop;
      return readSettings(recipientId, controller.signal);
    });
    const result = await Promise.race([query, stopped]);
    if (stop) throw stop;
    if (!result || result.error || result.data === undefined) throw new ProviderEmailLocaleError("SETTINGS_UNAVAILABLE");
    if (result.data === null) return selection(registrationLanguage, "registration-metadata");
    const row = record(result.data);
    if (!row || row.user_id !== recipientId || !Object.hasOwn(row, "app_language")) throw new ProviderEmailLocaleError("SETTINGS_MISMATCH");
    // An existing settings row is authoritative, including an unsupported value.
    return selection(row.app_language, "account-settings");
  } catch (error) {
    if (error instanceof ProviderEmailLocaleError) throw error;
    throw new ProviderEmailLocaleError("SETTINGS_UNAVAILABLE");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

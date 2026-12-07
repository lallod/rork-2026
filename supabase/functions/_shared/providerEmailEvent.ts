import { Webhook } from "npm:standardwebhooks@1.0.0";
import { resolveProviderEmailLanguage, type EmailLocaleSettingsReader, type ProviderEmailLanguage } from "./providerEmailLocale.ts";

const templateByAction = Object.freeze({
  signup: "confirm-sign-up",
  invite: "invite-user",
  magiclink: "magic-link-or-otp",
  email_change: "change-email-address",
  recovery: "reset-password",
  reauthentication: "reauthentication",
  password_changed_notification: "password-changed",
  email_changed_notification: "email-address-changed",
  phone_changed_notification: "phone-number-changed",
  identity_linked_notification: "sign-in-method-linked",
  identity_unlinked_notification: "sign-in-method-removed",
  mfa_factor_enrolled_notification: "mfa-method-added",
  mfa_factor_unenrolled_notification: "mfa-method-removed",
} as const);

export type ProviderEmailTemplateSelection = Readonly<{
  status: "selection-only-not-connected";
  templateId: typeof templateByAction[keyof typeof templateByAction];
  language: ProviderEmailLanguage;
  delivery: "not-requested";
  runtimeReady: false;
}>;

export class ProviderEmailEventError extends Error {
  constructor(public readonly code: "INVALID_CONFIGURATION" | "INVALID_ENVELOPE" | "INVALID_SIGNATURE" | "INVALID_EVENT" | "UNSUPPORTED_ACTION" | "CANCELLED") {
    super(code);
    this.name = "ProviderEmailEventError";
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function verifier(secret: string): Webhook {
  try {
    if (typeof secret !== "string" || secret.length > 200) throw new Error();
    const key = secret.replace(/^(?:v1,)?whsec_/, "");
    const bytes = atob(key);
    if (bytes.length < 32 || bytes.length > 128 || btoa(bytes) !== key) throw new Error();
    return new Webhook(key);
  } catch {
    throw new ProviderEmailEventError("INVALID_CONFIGURATION");
  }
}

function signedHeaders(headers: Readonly<Record<string, string>>): Record<string, string> {
  const selected: Record<string, string> = {};
  if (!record(headers)) throw new ProviderEmailEventError("INVALID_ENVELOPE");
  for (const [name, value] of Object.entries(headers)) {
    const key = name.toLowerCase();
    if (!["webhook-id", "webhook-timestamp", "webhook-signature"].includes(key)) continue;
    if (Object.hasOwn(selected, key) || typeof value !== "string" || value.length > 1024) {
      throw new ProviderEmailEventError("INVALID_ENVELOPE");
    }
    selected[key] = value;
  }
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(selected["webhook-id"] ?? "") ||
    !/^[1-9][0-9]{9,12}$/.test(selected["webhook-timestamp"] ?? "") ||
    !/^v1,[A-Za-z0-9+/]{43}=([ ]v1,[A-Za-z0-9+/]{43}=)*$/.test(selected["webhook-signature"] ?? "")) {
    throw new ProviderEmailEventError("INVALID_ENVELOPE");
  }
  return selected;
}

// Local selection only, not an HTTP hook or sender. Supply a project-specific secret
// and settings reader from the server, never from the event. Verify the exact raw body
// before reading an account. A future sender still needs approval, recipient/token/URL
// validation and durable idempotency; this result must never acknowledge delivery.
export async function selectProviderEmailTemplate(
  rawBody: string,
  headers: Readonly<Record<string, string>>,
  hookSecret: string,
  readSettings: EmailLocaleSettingsReader,
  signal?: AbortSignal,
): Promise<ProviderEmailTemplateSelection> {
  if (signal?.aborted) throw new ProviderEmailEventError("CANCELLED");
  if (typeof rawBody !== "string" || !rawBody || rawBody.length > 262144) {
    throw new ProviderEmailEventError("INVALID_ENVELOPE");
  }
  const bytes = new TextEncoder().encode(rawBody);
  if (bytes.length > 262144 || new TextDecoder().decode(bytes) !== rawBody) throw new ProviderEmailEventError("INVALID_ENVELOPE");
  const webhook = verifier(hookSecret), signatureHeaders = signedHeaders(headers);
  let payload: unknown;
  try {
    // The library checks HMAC and the five-minute timestamp window before parsing JSON.
    payload = webhook.verify(rawBody, signatureHeaders);
  } catch {
    throw new ProviderEmailEventError("INVALID_SIGNATURE");
  }
  const event = record(payload), user = record(event?.user), email = record(event?.email_data);
  if (!user || !email || typeof user.id !== "string" || typeof email.email_action_type !== "string") {
    throw new ProviderEmailEventError("INVALID_EVENT");
  }
  const action = email.email_action_type;
  if (!Object.hasOwn(templateByAction, action)) throw new ProviderEmailEventError("UNSUPPORTED_ACTION");
  const language = await resolveProviderEmailLanguage(readSettings, { id: user.id, user_metadata: user.user_metadata }, signal);
  return Object.freeze({ status: "selection-only-not-connected", templateId: templateByAction[action as keyof typeof templateByAction],
    language, delivery: "not-requested", runtimeReady: false });
}

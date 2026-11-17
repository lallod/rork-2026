import { buildTranslationPilotRequest } from "./pilotContract.ts";
import { runTranslationPilot } from "./pilotTransport.ts";
import { translationField } from "./contentFields.ts";

// Inactive application boundary. Database/auth adapters and a route are not installed.
export const MEMBER_TRANSLATION_BOUNDARY_VERSION = "b01-member-boundary-v2-field";
const provider = "cloudflare-workers-ai";
const model = "@cf/google/gemma-4-26b-a4b-it";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Language = "en" | "ckb" | "nb";
type Reference = Readonly<{ kind: string; id: string; field: string; target: Language }>;
type Policy = { version: string };
type Content = { revision: string; source: Language; text: string; preserve: string[] };
type Context = { policy: Policy; memberId: string; consentId: string; content: Content };
type ProviderOptions = Parameters<typeof runTranslationPilot>[1];
type ProviderResult = Awaited<ReturnType<typeof runTranslationPilot>>;
type Result = ProviderResult & { quotaDebitAttempted: boolean };

export type MemberTranslationPorts = {
  readPolicy(signal?: AbortSignal): Promise<unknown>;
  // Verify the live session with the auth server; never decode an unverified JWT.
  authenticate(signal?: AbortSignal): Promise<unknown>;
  readConsent(memberId: string, policyVersion: string, signal?: AbortSignal): Promise<unknown>;
  // Read using the verified member's access rules, including blocks and deletions.
  readAuthorizedContent(memberId: string, reference: Reference, signal?: AbortSignal): Promise<unknown>;
  // Must atomically debit durable per-member AND provider-wide budgets before returning true.
  // No in-memory fallback or refund after an ambiguous failure/provider timeout is permitted.
  debitQuota(memberId: string, reference: Reference, policyVersion: string, signal?: AbortSignal): Promise<boolean>;
};

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function language(value: unknown): value is Language {
  return value === "en" || value === "ckb" || value === "nb";
}

function identifier(value: unknown): value is string {
  return typeof value === "string" && uuid.test(value);
}

function revision(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(value);
}

function parseRequest(value: unknown): Reference | null {
  const row = record(value);
  if (!row || Object.keys(row).sort().join(",") !== "field,id,kind,target"
    || typeof row.kind !== "string" || typeof row.field !== "string" || !translationField(row.kind, row.field)
    || !identifier(row.id) || !language(row.target)) return null;
  return Object.freeze({ kind: row.kind, id: row.id.toLowerCase(), field: row.field, target: row.target });
}

function parsePolicy(value: unknown): Policy | null {
  const row = record(value);
  if (!row || row.enabled !== true || row.memberProcessingApproved !== true
    || row.languageQualityApproved !== true || row.provider !== provider
    || row.model !== model || !revision(row.version)) return null;
  return { version: row.version };
}

function member(value: unknown): string | null {
  const row = record(value);
  return row?.status === "active" && row.adultVerified === true && identifier(row.id)
    ? row.id.toLowerCase() : null;
}

function consent(value: unknown, memberId: string, version: string): string | null {
  const row = record(value);
  if (!row || !identifier(row.id) || row.memberId !== memberId
    || row.provider !== provider || row.policyVersion !== version
    || row.granted !== true || row.revokedAt !== null) return null;
  return row.id.toLowerCase();
}

function content(value: unknown, memberId: string, reference: Reference): Content | null {
  const row = record(value);
  if (!row || row.forMemberId !== memberId || row.id !== reference.id
    || row.kind !== reference.kind || row.field !== reference.field || !revision(row.revision) || !language(row.source)
    || typeof row.text !== "string" || !Array.isArray(row.preserve)) return null;
  const snapshot = { revision: row.revision, source: row.source, text: row.text, preserve: [...row.preserve] };
  if (!buildTranslationPilotRequest({ ...snapshot, target: reference.target })) return null;
  return snapshot;
}

/** Server-only orchestration; local tests do not prove real auth/RLS or durable quotas. */
export async function runMemberTranslationBoundary(
  value: unknown,
  ports: MemberTranslationPorts,
  providerOptions: ProviderOptions,
): Promise<Result> {
  let quotaDebitAttempted = false;
  let requestAttempted = false;
  const reject = (reason: string): Result => ({
    status: "rejected", reason, quotaDebitAttempted, requestAttempted, automaticRetry: false,
  });
  const parsedRequest = parseRequest(value);
  if (!parsedRequest) return reject("invalid-request");
  const reference: Reference = parsedRequest;
  if (!ports || ["readPolicy", "authenticate", "readConsent", "readAuthorizedContent", "debitQuota"]
    .some((name) => typeof ports[name as keyof MemberTranslationPorts] !== "function") || !providerOptions
    || typeof providerOptions.fetch !== "function") {
    return reject("invalid-configuration");
  }
  const transport = { accountId: providerOptions.accountId, apiToken: providerOptions.apiToken,
    fetch: providerOptions.fetch, signal: providerOptions.signal, timeoutMs: providerOptions.timeoutMs };
  const timeoutMs = transport.timeoutMs ?? 15000;
  if (typeof transport.accountId !== "string" || !/^[a-f0-9]{32}$/.test(transport.accountId)
    || typeof transport.apiToken !== "string" || !/^[A-Za-z0-9._-]{1,4096}$/.test(transport.apiToken)
    || !Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) {
    return reject("invalid-configuration");
  }
  const signal = transport.signal;
  const cancelled = () => signal?.aborted === true;

  async function readContext(): Promise<{ context: Context } | { reason: string }> {
    if (cancelled()) return { reason: "cancelled" };
    const policy = parsePolicy(await ports.readPolicy(signal));
    if (cancelled()) return { reason: "cancelled" };
    if (!policy) return { reason: "unavailable" };
    const memberId = member(await ports.authenticate(signal));
    if (cancelled()) return { reason: "cancelled" };
    if (!memberId) return { reason: "unauthorized" };
    const consentId = consent(await ports.readConsent(memberId, policy.version, signal), memberId, policy.version);
    if (cancelled()) return { reason: "cancelled" };
    if (!consentId) return { reason: "consent-required" };
    const item = content(await ports.readAuthorizedContent(memberId, reference, signal), memberId, reference);
    if (cancelled()) return { reason: "cancelled" };
    // Inaccessible, nonexistent, removed and invalid content share one public result.
    if (!item) return { reason: "content-unavailable" };
    return { context: { policy, memberId, consentId, content: item } };
  }

  try {
    const initial = await readContext();
    if ("reason" in initial) return reject(initial.reason);
    const context = initial.context;
    const snapshot = JSON.stringify(context);
    if (cancelled()) return reject("cancelled");
    quotaDebitAttempted = true;
    const debited = await ports.debitQuota(context.memberId, reference, context.policy.version, signal);
    if (cancelled()) return reject("cancelled");
    if (debited !== true) return reject("quota-unavailable");

    // Re-read after a potentially slow quota operation and again before returning any text.
    // Revocation cannot recall data already sent, so dispatch and display need separate checks.
    const before = await readContext();
    if ("reason" in before || JSON.stringify(before.context) !== snapshot) {
      return reject(cancelled() ? "cancelled" : "access-changed");
    }
    if (cancelled()) return reject("cancelled");
    const result = await runTranslationPilot({
      source: context.content.source, target: reference.target,
      text: context.content.text, preserve: context.content.preserve,
    }, {
      ...transport,
      fetch: (...args) => {
        requestAttempted = true;
        return transport.fetch(...args);
      },
    });
    requestAttempted = result.requestAttempted;
    if (cancelled()) return reject("cancelled");
    const after = await readContext();
    if ("reason" in after || JSON.stringify(after.context) !== snapshot) {
      return reject(cancelled() ? "cancelled" : "access-changed");
    }
    return { ...result, quotaDebitAttempted };
  } catch {
    // Never expose auth/database/provider details, content or credentials on a failed boundary.
    return reject(cancelled() ? "cancelled" : "service-unavailable");
  }
}

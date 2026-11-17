// Inactive until a reviewed gateway and the app lifecycle supply these ports.
export const MEMBER_TRANSLATION_CLIENT_VERSION = "b01-mobile-consent-v1";
export const TRANSLATION_PROVIDER = "cloudflare-workers-ai";
export const TRANSLATION_MODEL = "@cf/google/gemma-4-26b-a4b-it";

export type TranslationScope = Readonly<{ project: string; memberId: string; sessionKey: string }>;
export type TranslationDisclosure = Readonly<{
  version: string;
  provider: typeof TRANSLATION_PROVIDER;
  locale: "en" | "ckb";
  paragraphs: readonly string[];
}>;
export type TranslationConsentState = Readonly<{
  phase: "unavailable" | "loading" | "ready" | "saving" | "revoking" | "error";
  scopeKey: string | null;
  version: string | null;
  receiptId: string | null;
  granted: boolean;
  canReview: boolean;
  review: TranslationDisclosure | null;
  revocationUnconfirmed: boolean;
}>;
export type TranslationConsentPorts = Readonly<{
  isCurrent(scope: TranslationScope): boolean;
  readStatus(scope: TranslationScope, signal: AbortSignal): Promise<unknown>;
  decide(scope: TranslationScope, version: string, granted: boolean, signal: AbortSignal): Promise<unknown>;
}>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const versionPattern = /^[A-Za-z0-9._:-]{1,128}$/;
const empty: TranslationConsentState = Object.freeze({ phase: "unavailable", scopeKey: null,
  version: null, receiptId: null, granted: false, canReview: false, review: null, revocationUnconfirmed: false });

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
export function translationScopeKey(scope: TranslationScope): string {
  return JSON.stringify([scope.project, scope.memberId, scope.sessionKey]);
}
function validScope(scope: TranslationScope | null): scope is TranslationScope {
  return !!scope && typeof scope.project === "string" && /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(scope.project)
    && uuid.test(scope.memberId) && typeof scope.sessionKey === "string" && versionPattern.test(scope.sessionKey);
}
function timestamp(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?Z$/.exec(value);
  if (!match) return false;
  // PostgreSQL emits microseconds; normalize to the ECMAScript millisecond format.
  const canonical = `${match[1]}.${(match[2] ?? "").padEnd(3, "0").slice(0, 3)}Z`;
  const time = Date.parse(canonical);
  return Number.isFinite(time) && new Date(time).toISOString() === canonical;
}
function consentReceipt(value: unknown, scope: TranslationScope, version: string, granted: boolean) {
  const row = record(value);
  if (!row || typeof row.id !== "string" || !uuid.test(row.id) || row.memberId !== scope.memberId
    || row.policyVersion !== version || row.provider !== TRANSLATION_PROVIDER || row.granted !== granted
    || !timestamp(row.decidedAt) || (granted ? row.revokedAt !== null : !timestamp(row.revokedAt))) return null;
  return row.id;
}
function status(value: unknown, scope: TranslationScope) {
  const row = record(value), policy = record(row?.policy), member = record(row?.member);
  if (!policy || typeof policy.version !== "string" || !versionPattern.test(policy.version)
    || policy.provider !== TRANSLATION_PROVIDER || policy.model !== TRANSLATION_MODEL
    || [policy.enabled, policy.memberProcessingApproved, policy.languageQualityApproved].some(item => typeof item !== "boolean")) return null;
  const eligible = member?.id === scope.memberId && member.status === "active" && member.adultVerified === true;
  const available = eligible && policy.enabled === true && policy.memberProcessingApproved === true && policy.languageQualityApproved === true;
  const grantedId = consentReceipt(row?.consent, scope, policy.version, true);
  const revokedId = consentReceipt(row?.consent, scope, policy.version, false);
  if (row?.consent !== null && !grantedId && !revokedId) return null;
  return { version: policy.version, available, grantedId, revokedId };
}

/** Even a port that ignores AbortSignal must not leave a mobile control pending forever. */
export async function translationOperation<T>(run: (signal: AbortSignal) => Promise<T>, controller: AbortController, timeoutMs: number): Promise<T> {
  if (controller.signal.aborted) throw new Error("TRANSLATION_STOPPED");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop: () => void = () => {};
  const stopped = new Promise<never>((_, reject) => {
    stop = () => reject(new Error("TRANSLATION_STOPPED"));
    controller.signal.addEventListener("abort", stop, { once: true });
    timer = setTimeout(() => controller.abort(), timeoutMs);
  });
  try { return await Promise.race([Promise.resolve().then(() => {
    if (controller.signal.aborted) throw new Error("TRANSLATION_STOPPED");
    return run(controller.signal);
  }), stopped]); }
  finally { clearTimeout(timer); controller.signal.removeEventListener("abort", stop); }
}

export function createMemberTranslationSession(ports: TranslationConsentPorts, options: { enabled?: boolean; timeoutMs?: number; freshnessMs?: number } = {}) {
  const enabled = options.enabled === true;
  const timeoutMs = options.timeoutMs ?? 15000, freshnessMs = options.freshnessMs ?? 30000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30000
    || !Number.isInteger(freshnessMs) || freshnessMs < 100 || freshnessMs > 60000) throw new Error("INVALID_TRANSLATION_LIMITS");
  let scope: TranslationScope | null = null, state = empty, generation = 0, disposed = false;
  let pending: AbortController | null = null, expiry: ReturnType<typeof setTimeout> | undefined;
  let withdrawalVersion: string | null = null;
  const listeners = new Set<() => void>();
  const current = () => !disposed && scope !== null && ports.isCurrent(scope) === true;
  const publish = (next: TranslationConsentState) => {
    state = Object.freeze(next);
    for (const listener of [...listeners]) listener();
  };
  const forget = () => { clearTimeout(expiry); expiry = undefined; generation++; pending?.abort(); pending = null; };
  const expire = () => {
    clearTimeout(expiry);
    expiry = setTimeout(() => {
      if (!disposed && state.granted) publish({ ...state, phase: "unavailable", granted: false, canReview: false, review: null });
    }, freshnessMs);
  };
  const apply = (value: unknown, owner: TranslationScope) => {
    const parsed = status(value, owner);
    if (!parsed) throw new Error("INVALID_TRANSLATION_STATUS");
    if (withdrawalVersion === parsed.version && parsed.revokedId) withdrawalVersion = null;
    publish({ phase: "ready", scopeKey: translationScopeKey(owner), version: parsed.version,
      receiptId: parsed.grantedId, granted: parsed.available && !!parsed.grantedId && withdrawalVersion === null,
      canReview: parsed.available && !parsed.grantedId && withdrawalVersion === null,
      review: null, revocationUnconfirmed: withdrawalVersion !== null });
    expire();
  };
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
  const getSnapshot = () => current() ? state : empty;
  const getScope = () => current() ? scope : null;
  const setScope = (next: TranslationScope | null) => {
    const normalized = validScope(next) ? Object.freeze({ project: next.project, memberId: next.memberId.toLowerCase(), sessionKey: next.sessionKey }) : null;
    if (disposed || (scope && normalized && translationScopeKey(scope) === translationScopeKey(normalized))) return;
    forget(); scope = normalized; withdrawalVersion = null;
    publish({ ...empty, scopeKey: scope ? translationScopeKey(scope) : null });
  };
  const refresh = async () => {
    if (!enabled || !current() || pending || !scope) return false;
    const owner = scope, ticket = ++generation, controller = new AbortController(); pending = controller;
    clearTimeout(expiry);
    publish({ ...state, phase: "loading", granted: false, canReview: false, review: null });
    try {
      const result = await translationOperation(signal => ports.readStatus(owner, signal), controller, timeoutMs);
      if (!current() || generation !== ticket) return false;
      apply(result, owner); return true;
    } catch {
      if (current() && generation === ticket) publish({ ...state, phase: "error", granted: false, canReview: false, review: null });
      return false;
    } finally { if (pending === controller) pending = null; }
  };
  const beginReview = (value: TranslationDisclosure, locale: "en" | "ckb") => {
    if (!current() || pending || !state.canReview || state.phase !== "ready" || !value
      || value.version !== state.version || value.provider !== TRANSLATION_PROVIDER || value.locale !== locale
      || !Array.isArray(value.paragraphs) || value.paragraphs.length < 1 || value.paragraphs.length > 8
      || value.paragraphs.some(text => typeof text !== "string" || !text.trim() || text.length > 1500)) return false;
    publish({ ...state, review: Object.freeze({ version: value.version, provider: value.provider,
      locale, paragraphs: Object.freeze([...value.paragraphs]) }) });
    return true;
  };
  const dismissReview = () => { if (!pending && state.review) publish({ ...state, review: null }); };
  const decide = async (granted: boolean) => {
    if (!enabled || !current() || pending || !scope) return false;
    const version = granted ? state.review?.version : withdrawalVersion ?? state.version;
    if (!version || (granted ? !state.canReview || state.phase !== "ready" : !state.receiptId && !withdrawalVersion)) return false;
    const owner = scope, ticket = ++generation, controller = new AbortController(); pending = controller;
    clearTimeout(expiry);
    if (!granted) withdrawalVersion = version;
    publish({ ...state, phase: granted ? "saving" : "revoking", granted: false, canReview: false,
      review: null, revocationUnconfirmed: withdrawalVersion !== null });
    try {
      const result = await translationOperation(signal => ports.decide(owner, version, granted, signal), controller, timeoutMs);
      if (!current() || generation !== ticket) return false;
      const receipt = consentReceipt(result, owner, version, granted);
      if (!receipt) throw new Error("UNCONFIRMED_TRANSLATION_CONSENT");
      if (!granted) withdrawalVersion = null;
      const checked = await translationOperation(signal => ports.readStatus(owner, signal), controller, timeoutMs);
      if (!current() || generation !== ticket) return false;
      const parsed = status(checked, owner);
      if (!parsed || (granted && (parsed.version !== version || parsed.grantedId !== receipt))) throw new Error("CHANGED_TRANSLATION_CONSENT");
      if (!granted && parsed.grantedId) {
        withdrawalVersion = parsed.version;
        publish({ ...state, version: parsed.version, receiptId: parsed.grantedId });
        throw new Error("WITHDRAWAL_NOT_CURRENT");
      }
      apply(checked, owner); return granted ? state.granted : true;
    } catch {
      if (current() && generation === ticket) publish({ ...state, phase: "error", granted: false,
        canReview: false, review: null, revocationUnconfirmed: withdrawalVersion !== null });
      return false;
    } finally { if (pending === controller) pending = null; }
  };
  const suspend = () => { forget(); publish({ ...state, phase: "unavailable", granted: false, canReview: false, review: null }); };
  const dispose = () => { if (disposed) return; forget(); scope = null; disposed = true; publish(empty); listeners.clear(); };
  return Object.freeze({ subscribe, getSnapshot, getScope, setScope, refresh, beginReview, dismissReview,
    grant: () => decide(true), revoke: () => decide(false), suspend, dispose });
}
export type MemberTranslationSession = ReturnType<typeof createMemberTranslationSession>;

import { translationOperation, type TranslationScope } from "./memberTranslationSession";
import type { TranslationReference } from "./memberTranslationText";

export type TranslationCredential = Readonly<{ memberId: string; accessToken: string; expiresAt: number }>;
export type TranslationTransportOptions = Readonly<{
  project: string;
  anonKey: string;
  fetch: typeof fetch;
  credential(scope: TranslationScope): TranslationCredential | null;
  isCurrent(scope: TranslationScope, credential: TranslationCredential): boolean;
}>;

export function validTranslationProject(value: string) {
  return /^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(value);
}

/** Only the configured project's RPCs/gateway receive the captured member token. */
export function createMemberTranslationTransport(options: TranslationTransportOptions) {
  const config = Object.freeze({ ...options });
  const valid = validTranslationProject(config.project) && /^[A-Za-z0-9._-]{20,8192}$/.test(config.anonKey);
  const send = async (scope: TranslationScope, path: string, body: unknown, signal: AbortSignal) => {
    const credential = config.credential(scope);
    const current = () => valid && credential !== null && scope.project === config.project
      && credential.memberId === scope.memberId && config.isCurrent(scope, credential);
    if (!current() || !credential || signal.aborted) throw new Error("TRANSLATION_UNAVAILABLE");
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    try {
      return await translationOperation(async requestSignal => {
        if (!current()) throw new Error("TRANSLATION_UNAVAILABLE");
        const response = await config.fetch(`${config.project}${path}`, {
          method: "POST", redirect: "error", credentials: "omit", cache: "no-store", signal: requestSignal,
          headers: { Authorization: `Bearer ${credential.accessToken}`, apikey: config.anonKey,
            "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body),
        });
        if (!current() || requestSignal.aborted || response.redirected || response.status !== 200
          || (response.url && response.url !== `${config.project}${path}`)
          || !/^application\/json(?:;|$)/i.test(response.headers.get("content-type") ?? "")
          || Number(response.headers.get("content-length") ?? 0) > 32768) throw new Error("TRANSLATION_UNAVAILABLE");
        // React Native's fetch does not consistently expose a streaming response body.
        const text = await response.text();
        if (!current() || requestSignal.aborted || text.length > 32768) throw new Error("TRANSLATION_UNAVAILABLE");
        return JSON.parse(text) as unknown;
      }, controller, 19000);
    } catch { throw new Error("TRANSLATION_UNAVAILABLE"); }
    finally { signal.removeEventListener("abort", abort); controller.abort(); }
  };
  return Object.freeze({
    readStatus: (scope: TranslationScope, signal: AbortSignal) => send(scope, "/rest/v1/rpc/member_translation_status", {}, signal),
    decide: (scope: TranslationScope, version: string, granted: boolean, signal: AbortSignal) => send(scope,
      "/rest/v1/rpc/set_member_translation_consent", { policy_version_value: version, granted_value: granted }, signal),
    translate: (scope: TranslationScope, reference: TranslationReference, signal: AbortSignal) => send(scope,
      "/functions/v1/member-translation", { kind: reference.kind, id: reference.id, field: reference.field, target: reference.target }, signal),
  });
}

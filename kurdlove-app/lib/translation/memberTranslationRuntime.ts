import { createMemberTranslationSession, translationOperation, translationScopeKey, type TranslationScope } from "./memberTranslationSession";
import { createMemberTranslationText, type MemberTranslationTextController, type TranslationTextInput } from "./memberTranslationText";
import { createMemberTranslationTransport, validTranslationProject, type TranslationCredential } from "./memberTranslationTransport";

export type TranslationRuntimeOptions = Readonly<{
  enabled?: boolean;
  project: string;
  anonKey: string;
  fetch: typeof fetch;
  isEnvironmentCurrent(): boolean;
  isMemberCurrent(memberId: string): boolean;
  readSession(): Promise<TranslationCredential | null>;
  subscribeAuth(listener: (event: string, session: TranslationCredential | null) => void): () => void;
}>;

/** Owns one app lifetime; tokens stay private and are never used as public scope keys. */
export function createMemberTranslationRuntime(options: TranslationRuntimeOptions) {
  const config = Object.freeze({ ...options });
  const enabled = config.enabled === true && validTranslationProject(config.project)
    && /^[A-Za-z0-9._-]{20,8192}$/.test(config.anonKey);
  let active = false, started = false, disposed = false, identityReady = false, environmentInvalidated = false;
  let revision = 0, scopeSequence = 0, contentRevision = 0;
  let credential: TranslationCredential | null = null, scope: TranslationScope | null = null;
  let stopAuth: (() => void) | null = null, pending: AbortController | null = null;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  const fields = new Set<MemberTranslationTextController>();
  const listeners = new Set<() => void>();
  const notify = () => { for (const listener of [...listeners]) listener(); };
  const environmentCurrent = () => {
    if (!config.isEnvironmentCurrent()) environmentInvalidated = true;
    return !environmentInvalidated;
  };
  const current = (owner: TranslationScope) => enabled && started && active && identityReady && !disposed
    && environmentCurrent() && !!credential && credential.expiresAt * 1000 > Date.now()
    && config.isMemberCurrent(owner.memberId) && owner.memberId === credential.memberId
    && !!scope && translationScopeKey(owner) === translationScopeKey(scope);
  const transport = createMemberTranslationTransport({ ...config,
    credential: owner => current(owner) ? credential : null,
    isCurrent: (owner, captured) => credential === captured && current(owner),
  });
  const session = createMemberTranslationSession({ isCurrent: current, ...transport }, { enabled });
  const unsubscribeSession = session.subscribe(notify);
  const invalidateContent = () => { contentRevision++; for (const field of [...fields]) field.showOriginal(); notify(); };
  const suspend = () => { pending?.abort(); pending = null; revision++; session.suspend(); invalidateContent(); };
  const clearIdentity = () => {
    suspend(); clearTimeout(expiry); identityReady = false; credential = null; scope = null; session.setScope(null);
  };
  const syncAccess = () => {
    if (disposed) return;
    if (!credential || !environmentCurrent() || !config.isMemberCurrent(credential.memberId)) {
      // Keep an uncertain withdrawal latched during temporary access restoration failures.
      suspend(); return;
    }
    if (!scope) scope = Object.freeze({ project: config.project, memberId: credential.memberId, sessionKey: `mobile-${++scopeSequence}` });
    session.setScope(scope);
    notify();
  };
  const adopt = (value: TranslationCredential | null) => {
    const valid = value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value.memberId)
      && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value.accessToken) && value.accessToken.length <= 8192
      && Number.isSafeInteger(value.expiresAt) && value.expiresAt * 1000 > Date.now();
    if (!value) { clearIdentity(); return; }
    if (!valid) { identityReady = false; suspend(); return; }
    if (credential && credential.memberId !== value.memberId) clearIdentity();
    else if (credential?.accessToken !== value.accessToken) suspend();
    clearTimeout(expiry);
    credential = Object.freeze({ memberId: value.memberId, accessToken: value.accessToken, expiresAt: value.expiresAt });
    identityReady = true;
    syncAccess();
    // Long expiries must not overflow the native timer into an immediate callback.
    expiry = setTimeout(() => { session.suspend(); invalidateContent(); }, Math.min(2147483647, value.expiresAt * 1000 - Date.now()));
  };
  const readIdentity = async () => {
    if (!enabled || !started || !active || disposed || !environmentCurrent()) return;
    identityReady = false;
    pending?.abort(); const controller = new AbortController(); pending = controller;
    const ticket = ++revision;
    try {
      const value = await translationOperation(() => config.readSession(), controller, 10000);
      if (!disposed && active && revision === ticket) adopt(value);
    } catch { if (!disposed && revision === ticket) { session.suspend(); invalidateContent(); } }
    finally { if (pending === controller) pending = null; }
  };
  const setActive = (next: boolean) => {
    if (disposed || active === next) return;
    active = next; identityReady = false; suspend();
    if (active) void readIdentity();
  };
  const start = () => {
    if (!enabled || started || disposed) return;
    started = true;
    stopAuth = config.subscribeAuth((event, value) => {
      if (disposed) return;
      pending?.abort(); pending = null; revision++;
      if (event === "SIGNED_OUT" || event === "PASSWORD_RECOVERY" || !value) clearIdentity();
      else {
        // Token rotation aborts pending work without forgetting an uncertain withdrawal.
        session.suspend(); invalidateContent(); adopt(value);
      }
    });
    if (active) void readIdentity();
  };
  return Object.freeze({ session, start, setActive, syncAccess, invalidateContent,
    getViewKey: () => scope && current(scope) ? `${translationScopeKey(scope)}:${contentRevision}` : "unavailable",
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    createText(input: TranslationTextInput, isAccessible: () => boolean) {
      const lease = contentRevision;
      const field = createMemberTranslationText(session, input, {
        isAccessible: (_value, owner) => lease === contentRevision && current(owner) && isAccessible(),
        translate: transport.translate,
      });
      fields.add(field);
      return Object.freeze({ ...field, dispose() { fields.delete(field); field.dispose(); } });
    },
    dispose() {
      if (disposed) return;
      disposed = true; stopAuth?.(); stopAuth = null; pending?.abort(); pending = null; clearTimeout(expiry);
      for (const field of fields) field.dispose(); fields.clear(); credential = null; scope = null;
      unsubscribeSession(); session.dispose(); notify(); listeners.clear();
    },
  });
}
export type MemberTranslationRuntime = ReturnType<typeof createMemberTranslationRuntime>;

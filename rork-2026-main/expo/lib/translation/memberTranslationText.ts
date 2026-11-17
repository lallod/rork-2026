import { translationOperation, translationScopeKey, type MemberTranslationSession, type TranslationScope } from "./memberTranslationSession";

const fields: Readonly<Record<string, readonly string[]>> = Object.freeze({ post: ["body"], comment: ["body"],
  message: ["body"], profile: ["bio", "about"], event: ["title", "description"], service: ["title", "description", "duration_label"],
  "service-provider": ["bio"], "service-offering": ["name", "duration_label"], "service-review": ["body"],
  story: ["caption"], "synthetic-story": ["caption"], "synthetic-post": ["caption"], "synthetic-comment": ["body"], "ai-post-member-comment": ["body"],
  "synthetic-event": ["title", "description"],
  "synthetic-service": ["bio", ...Array.from({ length: 100 }, (_, index) => [`offering_${index}_name`, `offering_${index}_duration`]).flat()],
  "synthetic-service-review": ["body"], "ai-service-member-review": ["body"],
  question: ["title", "body"], answer: ["body"], "synthetic-question": ["title", "body"],
  "synthetic-answer": ["body"], "ai-question-member-answer": ["body"] });
export type TranslationTarget = "en" | "ckb" | "nb";
export type TranslationReference = Readonly<{ kind: string; id: string; field: string; target: TranslationTarget }>;
export type TranslationTextInput = TranslationReference & Readonly<{ original: string; accessKey: string }>;
export type TranslationTextState = Readonly<{ phase: "original" | "loading" | "translated" | "error" | "unavailable";
  text: string; source: TranslationTarget | null; canTranslate: boolean }>;
export type TranslationTextPorts = Readonly<{
  isAccessible(input: TranslationTextInput, scope: TranslationScope): boolean;
  translate(scope: TranslationScope, reference: TranslationReference, signal: AbortSignal): Promise<unknown>;
}>;
const hidden: TranslationTextState = Object.freeze({ phase: "unavailable", text: "", source: null, canTranslate: false });
const language = (value: unknown): value is TranslationTarget => value === "en" || value === "ckb" || value === "nb";
const record = (value: unknown): Record<string, unknown> | null => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

/** One field, one mounted view. No persistent cache, original-text mutation or automatic retry. */
export function createMemberTranslationText(session: MemberTranslationSession, value: TranslationTextInput, ports: TranslationTextPorts) {
  const input = Object.freeze({ kind: value.kind, id: value.id, field: value.field, target: value.target,
    original: value.original, accessKey: value.accessKey });
  const owner = session.getScope(), key = owner ? translationScopeKey(owner) : null;
  const valid = typeof input.kind === "string" && Object.hasOwn(fields, input.kind) && fields[input.kind].includes(input.field)
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.id)
    && language(input.target) && typeof input.original === "string" && !!input.original.trim()
    && input.original.length <= 2000 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(input.original)
    && typeof input.accessKey === "string" && input.accessKey.length > 0 && input.accessKey.length <= 256;
  let disposed = false, generation = 0, pending: AbortController | null = null;
  const listeners = new Set<() => void>();
  const original = (canTranslate: boolean): TranslationTextState => Object.freeze({ phase: "original", text: input.original, source: null, canTranslate });
  let state = original(false);
  const accessible = () => !disposed && valid && !!owner && session.getSnapshot().scopeKey === key && ports.isAccessible(input, owner) === true;
  const canTranslate = () => accessible() && session.getSnapshot().granted;
  const publish = (next: TranslationTextState) => { state = Object.freeze(next); for (const listener of [...listeners]) listener(); };
  const reset = () => { generation++; pending?.abort(); pending = null; publish(accessible() ? original(canTranslate()) : hidden); };
  const unsubscribe = session.subscribe(reset);
  reset();
  const getSnapshot = () => !accessible() ? hidden : state;
  const request = async () => {
    if (!canTranslate() || pending || !owner) return false;
    const consent = session.getSnapshot(), ticket = ++generation, controller = new AbortController(); pending = controller;
    const reference = Object.freeze({ kind: input.kind, id: input.id, field: input.field, target: input.target });
    publish({ phase: "loading", text: input.original, source: null, canTranslate: false });
    const unchanged = () => accessible() && canTranslate() && generation === ticket
      && session.getSnapshot().receiptId === consent.receiptId && session.getSnapshot().version === consent.version;
    try {
      const raw = await translationOperation(signal => ports.translate(owner, reference, signal), controller, 20000);
      if (!unchanged()) return false;
      const result = record(raw), binding = record(result?.binding);
      // A pilot's review-required/semanticAcceptance:false response is never displayable.
      if (result?.status !== "translated" || result.memberDisplayApproved !== true || !binding
        || binding.project !== owner.project || binding.memberId !== owner.memberId
        || binding.policyVersion !== consent.version || binding.consentId !== consent.receiptId
        || binding.kind !== input.kind || binding.id !== input.id || binding.field !== input.field || binding.target !== input.target
        || binding.original !== input.original || !language(result.source) || result.source === input.target
        || typeof result.translation !== "string" || !result.translation.trim() || result.translation.length > 6000
        || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(result.translation)) throw new Error("TRANSLATION_NOT_DISPLAYABLE");
      publish({ phase: "translated", text: result.translation, source: result.source, canTranslate: true }); return true;
    } catch {
      if (unchanged()) publish({ phase: "error", text: input.original, source: null, canTranslate: true });
      return false;
    } finally { if (pending === controller) pending = null; }
  };
  return Object.freeze({ getSnapshot, request, showOriginal: reset,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    dispose() { if (disposed) return; disposed = true; unsubscribe(); reset(); listeners.clear(); } });
}
export type MemberTranslationTextController = ReturnType<typeof createMemberTranslationText>;

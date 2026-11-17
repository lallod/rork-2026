export type ModerationOperation = "content" | "report" | "safety";
export type ModerationCommand = Record<string, string | null | undefined>;
export type ModerationPreparation = {
  format: "kurdlove.moderation-preparation.v1"; operation: ModerationOperation;
  version: string; currentStatus: string; targetStatus: string | null;
};
export type ModerationIntent = {
  operation: ModerationOperation; command: ModerationCommand; requestId: string; expectedVersion: string;
};
type Client = {
  auth: { getSession(): Promise<{ data: { session: { user: { id: string }; access_token: string } | null }; error: unknown }> };
  functions: { invoke(name: string, options: { body: Record<string, unknown>; headers: Record<string, string>; signal: AbortSignal }): Promise<{ data: unknown; error: unknown }> };
};
type Journal = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
const endpoints = { content: "admin-moderate-content", report: "moderate-report", safety: "admin-update-safety-data" };
const versionPattern = /^[a-f0-9]{64}$/;
const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const codes = new Set(["C03_INVALID", "C03_NOT_FOUND", "C03_STATE_CONFLICT", "C03_REPLAY_CONFLICT", "C03_DENIED"]);
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export function moderationMessage(error: unknown) {
  const code = error instanceof Error ? error.message : "";
  switch (code) {
    case "C03_STATE_CONFLICT": return "The item changed after review. Nothing was changed by this request. Refresh, then review and confirm again.";
    case "C03_NOT_FOUND": return "The item is no longer available. Refresh before reviewing another action.";
    case "C03_INVALID": return "The request was rejected. Refresh and review the action again.";
    case "C03_REPLAY_CONFLICT": return "This request ID has a different saved action. Keep the pending request for investigation; do not replace it.";
    case "C03_DENIED": return "Administrator access could not be confirmed. Any pending request has been kept.";
    case "C03_STORAGE": return "Pending actions could not be safely saved or read on this browser. No new action will be sent.";
    case "C03_PENDING": return "Resolve the pending moderation action before starting another.";
    case "C03_BUSY": return "Another moderation request is in progress.";
    case "C03_CLOSED": return "The administrator session changed. Any pending action has been kept.";
    case "C03_UNCONFIRMED": return "No confirmed result was received. The action may have been saved. Retry the pending request with its original ID.";
    default: return "Could not load a fresh moderation review. No new action was sent.";
  }
}

// The journal contains action IDs/payloads, never session tokens. Keep uncertain writes across reloads,
// tab closes and sign-out; a different account/project cannot read or retry this account's intents.
export function createModerationClient(client: Client, actor: string, journal: Journal, projectUrl: string, timeoutMs = 10000) {
  const project = new URL(projectUrl);
  if (project.protocol !== "https:" || project.username || project.password) throw new Error("C03_INVALID");
  const prefix = `kurdlove.moderation.v1:${encodeURIComponent(project.origin)}:${actor}:`;
  let closed = false;
  let inflight: AbortController | null = null;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) throw new Error("C03_INVALID");
  function pending(): ModerationIntent[] {
    try {
      const rows: ModerationIntent[] = [];
      for (let index = 0; index < journal.length; index++) {
        const key = journal.key(index);
        if (!key?.startsWith(prefix)) continue;
        const item: unknown = JSON.parse(journal.getItem(key) || "null");
        if (!record(item) || !Object.hasOwn(endpoints, String(item.operation)) || !record(item.command) ||
          typeof item.requestId !== "string" || !idPattern.test(item.requestId) || key !== prefix + item.requestId ||
          typeof item.expectedVersion !== "string" || !versionPattern.test(item.expectedVersion) ||
          Object.keys(item).sort().join() !== "command,expectedVersion,operation,requestId") throw new Error();
        rows.push(item as ModerationIntent);
      }
      return rows;
    } catch { throw new Error("C03_STORAGE"); }
  }
  function save(intent: ModerationIntent) {
    try {
      const serialized = JSON.stringify(intent);
      journal.setItem(prefix + intent.requestId, serialized);
      if (journal.getItem(prefix + intent.requestId) !== serialized) throw new Error();
    } catch { throw new Error("C03_STORAGE"); }
  }
  function remove(intent: ModerationIntent) {
    try { journal.removeItem(prefix + intent.requestId); }
    catch { throw new Error("C03_UNCONFIRMED"); }
  }
  async function call(operation: ModerationOperation, body: Record<string, unknown>, writing: boolean): Promise<unknown> {
    if (closed) throw new Error("C03_CLOSED");
    if (inflight) throw new Error("C03_BUSY");
    const controller = new AbortController();
    inflight = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const interrupted = writing ? "C03_UNCONFIRMED" : "C03_UNAVAILABLE";
    try {
      const cancelled = new Promise<never>((_, reject) => {
        controller.signal.addEventListener("abort", () => reject(new Error(interrupted)), { once: true });
        timer = setTimeout(() => controller.abort(), timeoutMs);
      });
      const work = async () => {
        const session = await client.auth.getSession();
        if (closed || controller.signal.aborted) throw new Error(interrupted);
        if (session.error || session.data.session?.user.id !== actor) throw new Error("C03_DENIED");
        const response = await client.functions.invoke(endpoints[operation], {
          body, headers: { Authorization: `Bearer ${session.data.session.access_token}` }, signal: controller.signal,
        });
        if (closed || controller.signal.aborted) throw new Error(interrupted);
        if (response.error) {
          const context = record(response.error) ? response.error.context : null;
          let errorBody: unknown = null;
          if (context instanceof Response) errorBody = await context.clone().json().catch(() => null);
          if (record(errorBody) && typeof errorBody.code === "string" && codes.has(errorBody.code)) throw new Error(errorBody.code);
          throw new Error(interrupted);
        }
        if (!record(response.data) || !Object.hasOwn(response.data, "data")) throw new Error(interrupted);
        return response.data.data;
      };
      return await Promise.race([work(), cancelled]);
    } catch (error) {
      if (error instanceof Error && (codes.has(error.message) || error.message === interrupted)) throw error;
      throw new Error(interrupted);
    } finally { clearTimeout(timer); if (inflight === controller) inflight = null; }
  }
  async function retry(requestId: string) {
    const intent = pending().find(item => item.requestId === requestId);
    if (!intent) throw new Error("C03_INVALID");
    try {
      const data = await call(intent.operation, { phase: "execute", command: intent.command,
        requestId: intent.requestId, expectedVersion: intent.expectedVersion }, true);
      if (!record(data) || data.format !== "kurdlove.moderation-receipt.v1" || data.operation !== intent.operation ||
        data.requestId !== intent.requestId || data.expectedVersion !== intent.expectedVersion || !record(data.result)) throw new Error("C03_UNCONFIRMED");
      remove(intent);
      return data.result;
    } catch (error) {
      // These responses prove no receipt/write exists for this exact intent. Access/transport/replay
      // failures do not, so they must retain the original ID instead of silently allowing a new one.
      if (error instanceof Error && ["C03_STATE_CONFLICT", "C03_NOT_FOUND", "C03_INVALID"].includes(error.message)) remove(intent);
      throw error;
    }
  }
  return {
    pending,
    async prepare(operation: ModerationOperation, command: ModerationCommand): Promise<ModerationPreparation> {
      if (pending().length) throw new Error("C03_PENDING");
      const data = await call(operation, { phase: "prepare", command }, false);
      if (!record(data) || data.format !== "kurdlove.moderation-preparation.v1" || data.operation !== operation ||
        typeof data.version !== "string" || !versionPattern.test(data.version) || typeof data.currentStatus !== "string" ||
        !(data.targetStatus === null || typeof data.targetStatus === "string")) throw new Error("C03_UNAVAILABLE");
      return data as ModerationPreparation;
    },
    async execute(operation: ModerationOperation, command: ModerationCommand, prepared: ModerationPreparation) {
      if (closed) throw new Error("C03_CLOSED");
      if (inflight) throw new Error("C03_BUSY");
      if (pending().length) throw new Error("C03_PENDING");
      if (prepared.operation !== operation) throw new Error("C03_INVALID");
      const intent: ModerationIntent = JSON.parse(JSON.stringify({ operation, command, requestId: crypto.randomUUID(), expectedVersion: prepared.version }));
      save(intent);
      return retry(intent.requestId);
    },
    retry,
    close() { closed = true; inflight?.abort(); },
  };
}

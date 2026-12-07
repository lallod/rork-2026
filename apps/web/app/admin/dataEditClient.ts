export type DataEditOperation = "master" | "profile" | "content";
export type DataEditIntent = { operation: DataEditOperation; requestId: string };
type Client = {
  auth: { getSession(): Promise<{ data: { session: { user: { id: string }; access_token: string } | null }; error: unknown }> };
  functions: { invoke(name: string, options: { body: Record<string, unknown>; headers: Record<string, string>; signal: AbortSignal }): Promise<{ data: unknown; error: unknown }> };
};
type Journal = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
const endpoints = { master: "admin-upsert-master-data", profile: "admin-update-profile-data", content: "admin-update-content-data" };
const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const definite = ["C03_EDIT_INVALID", "C03_EDIT_NOT_FOUND", "C03_EDIT_NOT_EDITABLE"];
const codes = new Set([...definite, "C03_EDIT_DENIED", "C03_EDIT_REPLAY_CONFLICT"]);

export function dataEditMessage(error: unknown) {
  switch (error instanceof Error ? error.message : "") {
    case "C03_EDIT_INVALID": return "The edit was rejected. Check the values before saving again.";
    case "C03_EDIT_NOT_FOUND": return "The item is no longer available. Refresh before editing again.";
    case "C03_EDIT_NOT_EDITABLE": return "This item or its owner is no longer eligible for editing. Refresh the view.";
    case "C03_EDIT_DENIED": return "Administrator access could not be confirmed. Any pending save has been kept.";
    case "C03_EDIT_REPLAY_CONFLICT": return "The saved request does not match. Keep its ID for investigation.";
    case "C03_EDIT_STORAGE": return "The save receipt could not be safely stored or read. No new edit will be sent.";
    case "C03_EDIT_PENDING": return "Check the pending save result before starting another edit.";
    case "C03_EDIT_BUSY": return "A save request is already in progress.";
    default: return "No confirmed save result was received. Check the pending result before saving again.";
  }
}

// Persist only opaque receipt IDs, never edited profile/content values or tokens.
// Receipt lookup is transactional: it either confirms the write or fences out a
// delayed request and proves it did not apply. Only then may the user save anew.
export function createDataEditClient(client: Client, actor: string, journal: Journal, projectUrl: string, timeoutMs = 10000) {
  const project = new URL(projectUrl);
  if (project.protocol !== "https:" || project.username || project.password || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) throw new Error("C03_EDIT_INVALID");
  const prefix = `kurdlove.data-edit.v1:${encodeURIComponent(project.origin)}:${actor}:`;
  let closed = false;
  let inflight: AbortController | null = null;
  function pending(): DataEditIntent[] {
    try {
      const items: DataEditIntent[] = [];
      for (let index = 0; index < journal.length; index++) {
        const key = journal.key(index);
        if (!key?.startsWith(prefix)) continue;
        const value: unknown = JSON.parse(journal.getItem(key) || "null");
        if (!record(value) || Object.keys(value).sort().join() !== "operation,requestId" || !Object.hasOwn(endpoints, String(value.operation)) ||
          typeof value.requestId !== "string" || !idPattern.test(value.requestId) || key !== prefix + value.requestId) throw new Error();
        items.push(value as DataEditIntent);
      }
      return items;
    } catch { throw new Error("C03_EDIT_STORAGE"); }
  }
  function remove(intent: DataEditIntent) {
    try {
      journal.removeItem(prefix + intent.requestId);
      if (journal.getItem(prefix + intent.requestId) !== null) throw new Error();
    } catch { throw new Error("C03_EDIT_UNCONFIRMED"); }
  }
  async function call(intent: DataEditIntent, body: Record<string, unknown>) {
    if (closed) throw new Error("C03_EDIT_UNCONFIRMED");
    if (inflight) throw new Error("C03_EDIT_BUSY");
    const controller = new AbortController();
    inflight = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const cancelled = new Promise<never>((_, reject) => {
        controller.signal.addEventListener("abort", () => reject(new Error("C03_EDIT_UNCONFIRMED")), { once: true });
        timer = setTimeout(() => controller.abort(), timeoutMs);
      });
      const work = async () => {
        const session = await client.auth.getSession();
        if (closed || controller.signal.aborted) throw new Error("C03_EDIT_UNCONFIRMED");
        if (session.error || session.data.session?.user.id !== actor) throw new Error("C03_EDIT_DENIED");
        const response = await client.functions.invoke(endpoints[intent.operation], {
          body: { ...body, requestId: intent.requestId },
          headers: { Authorization: `Bearer ${session.data.session.access_token}` }, signal: controller.signal,
        });
        if (closed || controller.signal.aborted) throw new Error("C03_EDIT_UNCONFIRMED");
        if (response.error) {
          const context = record(response.error) ? response.error.context : null;
          const value: unknown = context instanceof Response ? await context.clone().json().catch(() => null) : null;
          if (record(value) && typeof value.code === "string" && codes.has(value.code)) throw new Error(value.code);
          throw new Error("C03_EDIT_UNCONFIRMED");
        }
        const receipt = record(response.data) ? response.data.data : null;
        if (!record(receipt) || receipt.format !== "kurdlove.data-edit-receipt.v1" || receipt.operation !== intent.operation || receipt.requestId !== intent.requestId ||
          !(receipt.outcome === "applied" && record(receipt.result) || receipt.outcome === "not_applied" && receipt.result === null)) throw new Error("C03_EDIT_UNCONFIRMED");
        return { applied: receipt.outcome === "applied", result: receipt.result };
      };
      return await Promise.race([work(), cancelled]);
    } catch (error) {
      if (error instanceof Error && codes.has(error.message)) throw error;
      throw new Error("C03_EDIT_UNCONFIRMED");
    } finally { clearTimeout(timer); if (inflight === controller) inflight = null; }
  }
  return {
    pending,
    async execute(operation: DataEditOperation, input: Record<string, unknown>) {
      if (closed) throw new Error("C03_EDIT_UNCONFIRMED");
      if (inflight) throw new Error("C03_EDIT_BUSY");
      if (pending().length) throw new Error("C03_EDIT_PENDING");
      if (!Object.hasOwn(endpoints, operation)) throw new Error("C03_EDIT_INVALID");
      const command = JSON.parse(JSON.stringify(input)) as Record<string, unknown>;
      const intent = { operation, requestId: crypto.randomUUID() };
      try {
        const serialized = JSON.stringify(intent);
        journal.setItem(prefix + intent.requestId, serialized);
        if (journal.getItem(prefix + intent.requestId) !== serialized) throw new Error();
      } catch { throw new Error("C03_EDIT_STORAGE"); }
      try {
        const receipt = await call(intent, { ...command, phase: "execute" });
        remove(intent);
        return receipt;
      } catch (error) {
        if (error instanceof Error && definite.includes(error.message)) remove(intent);
        throw error;
      }
    },
    async resolve(requestId: string) {
      const intent = pending().find(item => item.requestId === requestId);
      if (!intent) throw new Error("C03_EDIT_INVALID");
      const receipt = await call(intent, { phase: "receipt" });
      remove(intent);
      return receipt;
    },
    close() { closed = true; inflight?.abort(); },
  };
}

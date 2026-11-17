import { integrationIds, readAssuranceCommand, readAssuranceReceipt, readAssuranceScope, readAssuranceSnapshot,
  type AssuranceCommand, type AssuranceScope, type IntegrationId } from "../../../../packages/shared/src/integrationAssurance";

type RpcClient = { rpc(name: string, args: Record<string, unknown>): {
  abortSignal(signal: AbortSignal): PromiseLike<{ data: unknown; error: unknown }>;
} };
const exposedErrors = new Set(["C01_DENIED", "C01_NOT_CONFIGURED", "C01_TARGET_MISMATCH", "C01_INVALID",
  "C01_REPLAY_CONFLICT", "C01_REVISION_CONFLICT", "C01_REVISION_LIMIT"]);

// Bind to one admin session and project; close on sign-out, account or project change.
// A lost write response is unconfirmed, not a rollback. Retry only the same command ID.
export function createIntegrationAssuranceClient(client: RpcClient, target: AssuranceScope, timeoutMs = 10000) {
  const scope = readAssuranceScope(target);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) throw new Error("C01_INVALID");
  let closed = false;
  let pending: AbortController | null = null;
  async function call<T>(name: string, args: Record<string, unknown>, parse: (value: unknown) => T, writing: boolean, signal?: AbortSignal): Promise<T> {
    if (closed || signal?.aborted) throw new Error("C01_CLOSED");
    if (pending) throw new Error("C01_BUSY");
    const controller = new AbortController();
    pending = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const abort = () => controller.abort();
    const interrupted = writing ? "C01_UNCONFIRMED" : "C01_INTERRUPTED";
    signal?.addEventListener("abort", abort, { once: true });
    try {
      const cancellation = new Promise<never>((_, reject) => {
        controller.signal.addEventListener("abort", () => reject(new Error(interrupted)), { once: true });
        timer = setTimeout(abort, timeoutMs);
      });
      const response = await Promise.race([Promise.resolve(client.rpc(name, { target: { ...scope }, ...args }).abortSignal(controller.signal)), cancellation]);
      if (closed || controller.signal.aborted) throw new Error(interrupted);
      if (response.error) {
        const code = typeof response.error === "object" && response.error !== null && "message" in response.error ? response.error.message : null;
        throw new Error(typeof code === "string" && exposedErrors.has(code) ? code : writing ? "C01_UNCONFIRMED" : "C01_UNAVAILABLE");
      }
      try { return parse(response.data); }
      catch { throw new Error(writing ? "C01_UNCONFIRMED" : "C01_INVALID_RESPONSE"); }
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      if (exposedErrors.has(code) || ["C01_UNCONFIRMED", "C01_INTERRUPTED", "C01_INVALID_RESPONSE", "C01_UNAVAILABLE"].includes(code)) throw new Error(code);
      throw new Error(writing ? "C01_UNCONFIRMED" : "C01_UNAVAILABLE");
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (pending === controller) pending = null;
    }
  }
  return {
    read(integrationId: IntegrationId, beforeRevision: number | null = null, signal?: AbortSignal) {
      if (!integrationIds.includes(integrationId) || (beforeRevision !== null && (!Number.isInteger(beforeRevision) || beforeRevision < 1 || beforeRevision > 999999999))) throw new Error("C01_INVALID");
      return call("admin_read_integration_assurance", { integration_id: integrationId, before_revision: beforeRevision },
        value => readAssuranceSnapshot(value, scope, integrationId, beforeRevision), false, signal);
    },
    record(input: AssuranceCommand, signal?: AbortSignal) {
      const command = readAssuranceCommand(input);
      return call("admin_record_integration_assurance", { command }, value => readAssuranceReceipt(value, scope, command), true, signal);
    },
    close() { closed = true; pending?.abort(); },
  };
}

import { readAssuranceScope, type AssuranceScope } from "../../../../packages/shared/src/integrationAssurance";
import { blankIntegrationAccount, readAccountCommand, readAccountReceipt, readAccountSnapshot,
  type IntegrationAccount, type AccountCommand, type AccountSnapshot } from "../../../../packages/shared/src/integrationAccounts";

type RpcClient = { rpc(name: string, args: Record<string, unknown>): { abortSignal(signal: AbortSignal): PromiseLike<{ data: unknown; error: unknown }> } };
export function createAccountClient(client: RpcClient, target: AssuranceScope, timeoutMs = 10000) {
  const scope = readAssuranceScope(target);
  let closed = false, active: AbortController | null = null;
  async function call<T>(name: string, args: Record<string, unknown>, parse: (data: unknown) => T, writing: boolean): Promise<T> {
    if (closed || active) throw new Error(closed ? "C01_CLOSED" : "C01_BUSY");
    const controller = new AbortController(); active = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const interrupted = new Promise<never>((_, reject) => {
        controller.signal.addEventListener("abort", () => reject(new Error(writing ? "C01_UNCONFIRMED" : "C01_UNAVAILABLE")), { once: true });
        timer = setTimeout(() => controller.abort(), timeoutMs);
      });
      const response = await Promise.race([Promise.resolve(client.rpc(name, { target: scope, ...args }).abortSignal(controller.signal)), interrupted]);
      if (closed || controller.signal.aborted) throw new Error(writing ? "C01_UNCONFIRMED" : "C01_UNAVAILABLE");
      if (response.error) {
        const error = response.error as { code?: string; message?: string };
        if (error.code === "PGRST202") throw new Error("C01_NOT_CONFIGURED");
        if (["C01_DENIED", "C01_INVALID", "C01_NOT_CONFIGURED", "C01_TARGET_MISMATCH", "C01_REVISION_CONFLICT", "C01_REPLAY_CONFLICT", "C01_REVISION_LIMIT", "C01_REGISTRY_LIMIT"].includes(error.message || "")) throw new Error(error.message);
        throw new Error(writing ? "C01_UNCONFIRMED" : "C01_UNAVAILABLE");
      }
      try { return parse(response.data); } catch { throw new Error(writing ? "C01_UNCONFIRMED" : "C01_INVALID_RESPONSE"); }
    } catch (error) {
      if (error instanceof Error && /^C01_[A-Z_]+$/.test(error.message)) throw error;
      throw new Error(writing ? "C01_UNCONFIRMED" : "C01_UNAVAILABLE");
    } finally { clearTimeout(timer); if (active === controller) active = null; }
  }
  return {
    scope,
    read(before: number | null = null) { return call("admin_read_integration_accounts", { before_revision: before }, value => readAccountSnapshot(value, scope, before), false); },
    write(input: AccountCommand) { const command = readAccountCommand(input, scope); return call("admin_record_integration_account", { command }, value => readAccountReceipt(value, scope, command), true); },
    close() { closed = true; active?.abort(); },
  };
}
export type AccountEditorState = { snapshot: AccountSnapshot | null; draft: IntegrationAccount | null; busy: boolean;
  dirty: boolean; unconfirmed: boolean; needsReload: boolean; error: string | null; message: string | null };
export const emptyAccountEditor = (): AccountEditorState => ({ snapshot: null, draft: null, busy: false, dirty: false,
  unconfirmed: false, needsReload: false, error: null, message: null });
export function accountError(error: unknown): string {
  const messages: Record<string, string> = {
    C01_DENIED: "Super admin access is required.", C01_NOT_CONFIGURED: "Private account records are not installed for this environment.",
    C01_INVALID: "Check the fields and approved URLs. Do not enter passwords, tokens or private links.",
    C01_TARGET_MISMATCH: "Project or environment mismatch. No account details were changed.",
    C01_UNCONFIRMED: "Save confirmation was lost. Retry the same request before making another change.",
    C01_REVISION_CONFLICT: "The register changed elsewhere. Your draft is retained. Discard and reload before editing again.",
    C01_REPLAY_CONFLICT: "This request conflicts with an existing receipt. Discard and reload the register.",
    C01_REGISTRY_LIMIT: "The register has reached its 100-record limit.",
  };
  return messages[error instanceof Error ? error.message : ""] || "Account records could not be read safely. Reload to try again.";
}
export function createAccountEditor(adapter: ReturnType<typeof createAccountClient>, publish: (state: AccountEditorState) => void, uuid = () => crypto.randomUUID()) {
  let state = emptyAccountEditor(), pending: AccountCommand | null = null, closed = false;
  const update = (patch: Partial<AccountEditorState>) => { if (!closed) { state = { ...state, ...patch }; publish(state); } };
  const editable = () => !closed && !!state.snapshot && !state.busy && !pending && !state.needsReload;
  const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  async function load(discard = false) {
    if (closed || state.busy || pending || (state.dirty && !discard)) return;
    update({ busy: true, error: null });
    try { const snapshot = await adapter.read(); update({ snapshot, draft: null, dirty: false, needsReload: false }); }
    catch (error) { update({ error: accountError(error), needsReload: true }); }
    finally { update({ busy: false }); }
  }
  async function send(command: AccountCommand) {
    pending = command; update({ busy: true, error: null, message: null });
    try {
      const receipt = await adapter.write(command);
      if (closed) return;
      pending = null;
      update({ unconfirmed: false, dirty: false, needsReload: true, message: `Account details saved at revision ${receipt.revision}. Provider access is unchanged.` });
      const snapshot = await adapter.read();
      update({ snapshot, draft: snapshot.records.find(row => row.id === command.record.id) || null, needsReload: false });
    } catch (error) {
      if (closed) return;
      const uncertain = error instanceof Error && error.message === "C01_UNCONFIRMED";
      if (!uncertain) pending = null;
      update({ error: accountError(error), unconfirmed: uncertain,
        needsReload: state.needsReload || (error instanceof Error && ["C01_REVISION_CONFLICT", "C01_REPLAY_CONFLICT"].includes(error.message)) });
    } finally { update({ busy: false }); }
  }
  return {
    getState: () => state, load,
    select(id: string | null) {
      if (!editable() || state.dirty) return;
      const draft = id === null ? blankIntegrationAccount(uuid()) : state.snapshot!.records.find(row => row.id === id) || null;
      update({ draft, error: null, message: null });
    },
    edit(draft: IntegrationAccount) {
      if (!editable() || !state.draft || state.draft.id !== draft.id) return;
      update({ draft, dirty: !equal(draft, state.snapshot!.records.find(row => row.id === draft.id)), message: null });
    },
    async save() {
      if (!editable() || !state.dirty || !state.draft) return;
      try { const command = readAccountCommand({ operationId: uuid(), expectedRevision: state.snapshot!.revision, record: state.draft }, adapter.scope); await send(command); }
      catch (error) { update({ error: accountError(error) }); }
    },
    async retry() { if (!closed && !state.busy && pending) await send(pending); },
    async older() {
      if (!editable() || !state.snapshot?.nextBeforeRevision) return;
      const current = state.snapshot; update({ busy: true, error: null });
      try {
        const page = await adapter.read(current.nextBeforeRevision);
        if (page.revision !== current.revision) throw new Error("C01_REVISION_CONFLICT");
        update({ snapshot: { ...current, history: [...current.history, ...page.history], nextBeforeRevision: page.nextBeforeRevision } });
      } catch (error) { update({ error: accountError(error), needsReload: true }); }
      finally { update({ busy: false }); }
    },
    close() { closed = true; pending = null; adapter.close(); },
  };
}

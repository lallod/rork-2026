import { emptyOperatorDraft, normalizeOperatorDraft, operatorErrors, operatorErrorCode, parseOperatorReceipt } from "./operatorProfileModel";
import type { OperatorCommand, OperatorDraft, OperatorSnapshot } from "./operatorProfileModel";

export type OperatorPort = { read: () => Promise<OperatorSnapshot>; save: (command: OperatorCommand) => Promise<unknown>; close: () => void };
export const emptyOperatorState = () => ({ snapshot: null as OperatorSnapshot | null, draft: emptyOperatorDraft(), busy: false, dirty: false,
  pending: false, conflict: false, error: "", message: "" });

export function createOperatorEditor(port: OperatorPort, canWrite: boolean, notify: (value: ReturnType<typeof emptyOperatorState>) => void,
  onSaved: (value: OperatorSnapshot) => void, newId: () => string = () => crypto.randomUUID()) {
  let state = emptyOperatorState(), closed = false, pending: OperatorCommand | null = null;
  const emit = (patch: Partial<typeof state>) => { if (!closed) { state = { ...state, ...patch }; notify(state); } };
  async function load(discard = false) {
    if (closed || state.busy || pending || (state.dirty && !discard)) return;
    emit({ busy: true, error: "", message: "" });
    try {
      const snapshot = await port.read();
      if (closed) return;
      emit({ snapshot, draft: snapshot.draft, dirty: false, conflict: false }); onSaved(snapshot);
    } catch { emit({ error: "Could not load the operator record. Check access and whether operator storage is installed.", conflict: true }); }
    finally { emit({ busy: false }); }
  }
  async function send() {
    if (!pending || state.busy || closed) return;
    const command = pending;
    emit({ busy: true, error: "", message: "" });
    try {
      parseOperatorReceipt(await port.save(command), command);
      if (closed) return;
      pending = null;
      emit({ pending: false, dirty: false, conflict: true, message: "Saved to the audit log. Nothing was published or approved." });
      try {
        const snapshot = await port.read();
        if (closed) return;
        emit({ snapshot, draft: snapshot.draft, conflict: false }); onSaved(snapshot);
      } catch { emit({ error: "Saved, but the current record could not be reloaded. Refresh before editing." }); }
    } catch (error) {
      if (closed) return;
      const code = operatorErrorCode(error);
      if (code === "OP_UNCONFIRMED") emit({ pending: true, error: "Save confirmation was interrupted. Retry the same save to check its result; do not enter it again." });
      else {
        pending = null;
        emit({ pending: false, conflict: true, error: code === "OP_CONFLICT" ? "This record changed in another window. Discard this draft and reload before editing."
          : code === "OP_REQUIRED" ? "A release candidate must keep its operator name, country and support email. Reload before editing."
          : "The server rejected this change. Check your access and reload the current record." });
      }
    } finally { emit({ busy: false }); }
  }
  return {
    load,
    change(draft: OperatorDraft) {
      if (closed || !canWrite || !state.snapshot || state.busy || pending || state.conflict) return;
      emit({ draft, dirty: JSON.stringify(draft) !== JSON.stringify(state.snapshot.draft), error: "", message: "" });
    },
    async save() {
      if (closed || !canWrite || !state.snapshot || state.busy || pending || state.conflict || !state.dirty || Object.keys(operatorErrors(state.draft)).length) return;
      const values = normalizeOperatorDraft(state.draft);
      if (JSON.stringify(values) === JSON.stringify(normalizeOperatorDraft(state.snapshot.draft))) { emit({ draft: state.snapshot.draft, dirty: false }); return; }
      pending = { operationId: newId(), expectedUpdatedAt: state.snapshot.updatedAt, expectedRevision: state.snapshot.revision, values };
      emit({ pending: true }); await send();
    },
    retry: send,
    close() { closed = true; pending = null; port.close(); },
  };
}

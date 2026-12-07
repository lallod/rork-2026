import { createIntegrationAssuranceClient } from "./integrationAssuranceClient";
import { adminProjectTarget } from "./providerMetadata";
import { readAssuranceDetails, readAssuranceTest, type AssuranceCommand, type AssuranceDetails,
  type AssuranceScope, type AssuranceSnapshot, type AssuranceTest, type IntegrationId } from "../../../../packages/shared/src/integrationAssurance";

type Adapter = ReturnType<typeof createIntegrationAssuranceClient>;
export type TestDraft = { kind: AssuranceTest["kind"]; outcome: "" | AssuranceTest["outcome"]; testedAt: string;
  candidateHash: string; evidencePath: string; evidenceHash: string };
export type AssuranceEditorState = { integrationId: IntegrationId; snapshot: AssuranceSnapshot | null;
  details: AssuranceDetails; test: TestDraft; busy: boolean; dirty: boolean; unconfirmed: boolean;
  needsReload: boolean; conflict: boolean; error: string | null; message: string | null };
const blankDetails = (): AssuranceDetails => ({ ownerName: null, expiryState: "unknown", expiresOn: null });
const blankTest = (): TestDraft => ({ kind: "connection", outcome: "", testedAt: "", candidateHash: "", evidencePath: "", evidenceHash: "" });
export const emptyAssuranceEditor = (): AssuranceEditorState => ({ integrationId: "supabase", snapshot: null,
  details: blankDetails(), test: blankTest(), busy: false, dirty: false, unconfirmed: false,
  needsReload: false, conflict: false, error: null, message: null });

export function assuranceScopeForUrl(url: string | undefined): AssuranceScope | null {
  const target = adminProjectTarget(url);
  if (!target.ref || !["Staging", "Production"].includes(target.label)) return null;
  return { projectRef: target.ref, environment: target.label === "Staging" ? "staging" : "production" };
}
export function assuranceTestFromDraft(draft: TestDraft): AssuranceTest {
  const testedAt = draft.testedAt.length === 16 ? `${draft.testedAt}:00Z` : `${draft.testedAt}Z`;
  const result = readAssuranceTest({ ...draft, testedAt });
  if (Date.parse(result.testedAt) > Date.now()) throw new Error("C01_INVALID");
  return result;
}
export function assuranceError(error: unknown): string {
  const code = error instanceof Error ? error.message : "";
  const messages: Record<string, string> = {
    C01_NOT_CONFIGURED: "Integration records are not installed or configured for this project yet.",
    C01_TARGET_MISMATCH: "The record belongs to another environment. No changes were submitted to that record.",
    C01_DENIED: "Your current account cannot perform this action. Check your admin access.",
    C01_INVALID: "Check the name, dates and evidence references. Passwords, tokens and secret keys do not belong here.",
    C01_REVISION_CONFLICT: "This record changed elsewhere. Your draft is retained. Discard the draft and reload the latest record before saving again.",
    C01_UNCONFIRMED: "The save is not confirmed. It may already be stored. Retry confirmation with the same request before making another change.",
    C01_REPLAY_CONFLICT: "This request conflicts with an existing receipt. Review the stored record before making further changes.",
  };
  return messages[code] || "Integration records could not be read or confirmed safely. Check access and installation, then retry.";
}

// Keep one request identity until a lost acknowledgement is reconciled. No persistence or automatic retry.
export function createAssuranceEditor(adapter: Adapter, canWrite: boolean, publish: (state: AssuranceEditorState) => void,
  operationId = () => crypto.randomUUID()) {
  let state = emptyAssuranceEditor(), closed = false, pending: AssuranceCommand | null = null;
  function update(patch: Partial<AssuranceEditorState>) {
    if (closed) return;
    state = { ...state, ...patch }; publish(state);
  }
  function dirty(details = state.details, test = state.test) {
    return JSON.stringify(details) !== JSON.stringify(state.snapshot?.details ?? blankDetails()) || JSON.stringify(test) !== JSON.stringify(blankTest());
  }
  const editable = () => !closed && canWrite && !!state.snapshot && !state.busy && !pending && !state.needsReload && !state.conflict;
  async function reload(discard = false, integrationId = state.integrationId) {
    if (closed || state.busy || pending || (state.dirty && !discard)) return;
    update({ busy: true, error: null, integrationId, ...(discard ? { snapshot: null, details: blankDetails(), test: blankTest(), dirty: false } : {}) });
    try {
      const snapshot = await adapter.read(integrationId);
      update({ snapshot, details: snapshot.details, test: blankTest(), dirty: false, needsReload: false, conflict: false });
    } catch (error) { update({ error: assuranceError(error), needsReload: true }); }
    finally { update({ busy: false }); }
  }
  async function send(command: AssuranceCommand) {
    pending = command;
    update({ busy: true, error: null, message: null });
    try {
      const receipt = await adapter.record(command);
      if (closed) return;
      pending = null;
      update({ unconfirmed: false, needsReload: true, message: `Save confirmed at revision ${receipt.revision}. This does not activate or verify a provider.` });
      try {
        const snapshot = await adapter.read(state.integrationId);
        update({ snapshot, details: snapshot.details, test: blankTest(), dirty: false, needsReload: false, conflict: false });
      } catch (error) { update({ error: assuranceError(error), dirty: false }); }
    } catch (error) {
      if (closed) return;
      const uncertain = error instanceof Error && error.message === "C01_UNCONFIRMED";
      const conflict = error instanceof Error && ["C01_REVISION_CONFLICT", "C01_REPLAY_CONFLICT"].includes(error.message);
      if (!uncertain) pending = null;
      update({ error: assuranceError(error), unconfirmed: uncertain, conflict });
    } finally { update({ busy: false }); }
  }
  return {
    getState: () => state,
    reload,
    setDetails(details: AssuranceDetails) { if (editable()) update({ details, dirty: dirty(details), message: null }); },
    setTest(test: TestDraft) { if (editable()) update({ test, dirty: dirty(state.details, test), message: null }); },
    async save(action: "set_details" | "record_test") {
      if (!editable()) return;
      try {
        const data = action === "set_details" ? readAssuranceDetails(state.details) : assuranceTestFromDraft(state.test);
        if (action === "set_details" && JSON.stringify(data) === JSON.stringify(state.snapshot!.details)) return;
        if (action === "set_details" && JSON.stringify(state.test) !== JSON.stringify(blankTest())) {
          update({ error: "Record or clear the test draft before saving owner details." }); return;
        }
        if (action === "record_test" && JSON.stringify(state.details) !== JSON.stringify(state.snapshot!.details)) {
          update({ error: "Save or discard owner changes before recording a test." }); return;
        }
        const base = { integrationId: state.integrationId, expectedRevision: state.snapshot!.revision, operationId: operationId() };
        await send(action === "set_details" ? { ...base, action, data: data as AssuranceDetails } : { ...base, action, data: data as AssuranceTest });
      } catch (error) { update({ error: assuranceError(error) }); }
    },
    async retry() { if (!closed && !state.busy && pending) await send(pending); },
    async older() {
      if (closed || state.busy || pending || !state.snapshot?.nextBeforeRevision) return;
      const current = state.snapshot;
      update({ busy: true, error: null });
      try {
        const page = await adapter.read(state.integrationId, current.nextBeforeRevision);
        if (page.revision !== current.revision) { update({ conflict: true, error: "History changed elsewhere. Discard any draft and reload the latest record." }); return; }
        update({ snapshot: { ...current, history: [...current.history, ...page.history], nextBeforeRevision: page.nextBeforeRevision } });
      } catch (error) { update({ error: assuranceError(error) }); }
      finally { update({ busy: false }); }
    },
    close() { closed = true; pending = null; adapter.close(); },
  };
}

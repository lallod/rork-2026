"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { History, RefreshCw, RotateCcw, Save } from "lucide-react";
import type { createDatabaseTextDraftBinding } from "../../../../packages/shared/src/databaseTextDraft";
import { LANGUAGE_DRAFT_READ_FORMAT, type LanguageDraftRevision, type LanguageDraftSummary } from "../../../../packages/shared/src/languageDraftReadContract";
import type { LanguageAdminClient, LanguageMutationResult } from "./languageAdminClient";
import { loadDatabaseTextDraft, saveDatabaseTextDraft } from "./databaseTextSavedDraft";
import styles from "./LanguageCenter.module.css";

type Binding = Awaited<ReturnType<typeof createDatabaseTextDraftBinding>>;
export type DatabaseTextDraftContext = { binding: Binding; client: LanguageAdminClient };
export type DatabaseTextRestored = Awaited<ReturnType<Binding["restore"]>>["restored"][number];
export type DatabaseTextReviewProps = { draftContext?: DatabaseTextDraftContext | null; onSourceChange?: (source: unknown | null) => void };
type Saved = Awaited<ReturnType<typeof loadDatabaseTextDraft>>;
type Props = { context: DatabaseTextDraftContext | null; kind: "profile-choice" | "app-content";
  proposal: unknown | null; comments: Array<{ id: string; text: string }>; available: boolean;
  onRestore: (value: DatabaseTextRestored | null) => void };

export default function DatabaseTextDraftPanel(props: Props) {
  return <DraftPanel key={props.context?.binding.base.mappingHash || "disconnected"} {...props} />;
}

function DraftPanel({ context, kind, proposal, comments, available, onRestore }: Props) {
  const [drafts, setDrafts] = useState<LanguageDraftSummary[]>([]), [next, setNext] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null), [selected, setSelected] = useState("");
  const [history, setHistory] = useState<LanguageDraftRevision[]>([]), [before, setBefore] = useState<number | null>(null);
  const [busy, setBusy] = useState(false), [pending, setPending] = useState(false), [message, setMessage] = useState("");
  const generation = useRef(0), locked = useRef(false);
  const client = context?.client;
  const matches = Boolean(context && client && (["locale", "catalogHash", "mappingHash"] as const)
    .every(key => client.config.base[key] === context.binding.base[key]));
  function pendingRequest() {
    try { return Boolean(client?.pending()); } catch { return true; }
  }
  useLayoutEffect(() => {
    // Invalidate at commit before a late response can populate the changed selection.
    generation.current++; locked.current = false; setBusy(false);
    try { setPending(Boolean(client?.pending())); } catch { setPending(true); }
    return () => { generation.current++; };
  }, [context, client, proposal, available]);

  async function run(work: (current: () => boolean) => Promise<void>) {
    if (!context || !matches || !available || locked.current) return;
    locked.current = true;
    const version = ++generation.current, current = () => generation.current === version;
    setBusy(true); setMessage("");
    try { await work(current); }
    catch (error) { if (current()) setMessage(error instanceof Error ? error.message : "The draft request could not be confirmed."); }
    finally { if (current()) { locked.current = false; setBusy(false); setPending(pendingRequest()); } }
  }
  async function reload(id: string, current: () => boolean) {
    const value = await loadDatabaseTextDraft(client!, context!.binding, id, current);
    if (!current()) return;
    const restored = value.review.restored.find(item => item.kind === kind);
    if (!restored) throw new Error("This source does not contain the selected text group.");
    setSaved(value); setSelected(id); setHistory([]); setBefore(null);
    setMessage("Saved revision loaded. Not approved or activated.");
    onRestore(restored);
  }
  async function finish(result: LanguageMutationResult, current: () => boolean) {
    if (!current()) return;
    if (result.kind !== "draft" || !result.draftId) throw new Error("Unexpected draft receipt. No new write was started.");
    await reload(result.draftId, current);
  }
  function list(more = false) {
    void run(async current => {
      const result = await client!.read({ format: LANGUAGE_DRAFT_READ_FORMAT, operation: "list", locale: context!.binding.base.locale,
        state: "all", after: more ? next : null, limit: 20 });
      if (result.operation !== "list") throw new Error("Unexpected draft list.");
      if (current()) {
        const compatible = result.items.filter(row => row.sourceCurrent && (["locale", "catalogHash", "mappingHash"] as const)
          .every(key => row.base[key] === context!.binding.base[key]));
        setDrafts(rows => more ? [...rows, ...compatible] : compatible); setNext(result.next);
        setMessage(compatible.length ? "Matching saved drafts loaded." : "No matching drafts on this page.");
      }
    });
  }
  function save(edit: boolean) {
    if (!proposal || !context || !client?.config.draftEnabled || pendingRequest() || edit && (!saved || saved.saved.draft.state !== "draft")) return;
    const hashes = new Map(context.binding.mappings.filter(row => row.kind === kind).map(row => [row.sourceId, row.sourceHash]));
    void run(async current => finish(await saveDatabaseTextDraft(client, context.binding, {
      kind, proposal, comments: comments.map(row => ({ id: row.id, sourceHash: hashes.get(row.id), comment: row.text })),
      ...(edit && saved ? { existing: { draftId: saved.saved.draft.draftId, expectedRevision: saved.saved.draft.revision } } : {}),
    }, current), current));
  }
  function loadHistory(more = false) {
    if (!saved) return;
    const draft = saved.saved.draft;
    void run(async current => {
      const result = await client!.read({ format: LANGUAGE_DRAFT_READ_FORMAT, operation: "history", draftId: draft.draftId,
        before: more ? before : null, limit: 20 });
      if (result.operation !== "history" || result.draft.revision !== draft.revision) throw new Error("The draft changed. Refresh its revision first.");
      if (current()) { setHistory(rows => more ? [...rows, ...result.items] : result.items); setBefore(result.next); }
    });
  }
  const canRead = matches && available && !busy;
  const canWrite = canRead && client?.config.draftEnabled && !pending && !!proposal;
  return <section className={styles.savedDraft} aria-label={`${kind} saved drafts`} aria-busy={busy}>
    <h4>Saved drafts</h4>
    {!matches ? <p>Draft connection is not activated for this source.</p> : null}
    <div className={styles.exportActions}>
      <button type="button" disabled={!canRead} onClick={() => list()}><RefreshCw size={17} aria-hidden="true" />Load saved drafts</button>
      <button type="button" disabled={!canWrite} onClick={() => save(false)}><Save size={17} aria-hidden="true" />Save as new draft</button>
    </div>
    {drafts.length ? <label className={styles.draftSelector}>Saved draft<select aria-label={`${kind} saved draft`} value={selected} disabled={!canRead} onChange={event => {
      const id = event.target.value; setSelected(id); setSaved(null); setHistory([]); setBefore(null); onRestore(null);
      if (id) void run(current => reload(id, current));
    }}><option value="">Choose a saved draft</option>{drafts.map(row => <option key={row.draftId} value={row.draftId}>{row.draftId.slice(0, 8)} / r{row.revision} / {row.state}</option>)}</select></label> : null}
    {next ? <button type="button" disabled={!canRead} onClick={() => list(true)}>More drafts</button> : null}
    {saved ? <>
      <dl className={styles.evidenceFile}><div><dt>Draft / revision</dt><dd><code>{saved.saved.draft.draftId}</code> / {saved.saved.draft.revision}</dd></div>
        <div><dt>Status</dt><dd>{saved.saved.draft.state} / {saved.saved.items.length} saved cells</dd></div></dl>
      <div className={styles.exportActions}>
        <button type="button" disabled={!canRead} onClick={() => void run(current => reload(saved.saved.draft.draftId, current))}><RefreshCw size={17} aria-hidden="true" />Refresh revision</button>
        <button type="button" disabled={!canWrite || saved.saved.draft.state !== "draft"} onClick={() => save(true)}><Save size={17} aria-hidden="true" />Save proposal changes</button>
        <button type="button" disabled={!canRead} onClick={() => loadHistory()}><History size={17} aria-hidden="true" />Revision history</button>
      </div>
      <p>Only supplied fields are updated. Omitted translations stay saved; clearing a translation requires a new draft.</p>
      {history.length ? <ol className={styles.draftHistory}>{history.map(row => <li key={row.revision}>r{row.revision} / {row.state} / {row.createdAt}</li>)}</ol> : null}
      {before ? <button type="button" disabled={!canRead} onClick={() => loadHistory(true)}>Earlier revisions</button> : null}
    </> : null}
    {pending ? <div role="alert"><p>A request is unconfirmed. Retry the original request before saving again.</p>
      <button type="button" disabled={!canRead} onClick={() => void run(async current => {
        const request = client!.pending();
        if (request?.kind !== "draft") throw new Error("Resolve this request in its original language workflow.");
        await finish(await client!.retry(), current);
      })}><RotateCcw size={17} aria-hidden="true" />Retry saved request</button></div> : null}
    {message ? <p role="status">{message}</p> : null}
  </section>;
}

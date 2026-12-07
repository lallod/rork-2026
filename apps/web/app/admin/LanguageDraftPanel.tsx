"use client";

import { useEffect, useRef, useState } from "react";
import { Check, FileCheck2, History, RefreshCw, RotateCcw, Save, Send, Upload, X } from "lucide-react";
import { LANGUAGE_DRAFT_READ_FORMAT, type LanguageDraftSummary, type LanguageDraftRevision } from "../../../../packages/shared/src/languageDraftReadContract";
import type { LanguageReleaseState } from "../../../../supabase/candidates/c02-language-release/service";
import type { WorkbookReview } from "./languageImportTypes";
import { type LanguageAdminClient, type LanguageMutationResult, type EvidenceMetadata } from "./languageAdminClient";
import { draftMatchesProposal, loadSavedLanguageDraft, proposalDraftChanges, type SavedLanguageDraft } from "./languageSavedDraft";
import { languageReviewIndex } from "./languageReviewMetadata";
import type { PreparedReviewRecord } from "./languageReviewEvidence";
import LanguageEvidencePanel from "./LanguageEvidencePanel";
import styles from "./LanguageCenter.module.css";

export default function LanguageDraftPanel({ proposal, client, reviewReady }: {
  proposal: WorkbookReview; client: LanguageAdminClient | null; reviewReady?: boolean;
}) {
  const [drafts, setDrafts] = useState<LanguageDraftSummary[]>([]), [next, setNext] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedLanguageDraft | null>(null);
  const [history, setHistory] = useState<LanguageDraftRevision[]>([]), [historyNext, setHistoryNext] = useState<number | null>(null);
  const [head, setHead] = useState<LanguageReleaseState | null>(null);
  const [prepared, setPrepared] = useState<PreparedReviewRecord | null>(null);
  const [uploaded, setUploaded] = useState<EvidenceMetadata | null>(null);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const [pending, setPending] = useState(false), [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState<"activate" | "rollback" | "bundled" | null>(null);
  const generation = useRef(0), locked = useRef(false), file = useRef<Uint8Array | null>(null);
  useEffect(() => () => { generation.current++; file.current = null; }, []);
  const matches = client ? draftMatchesProposal(client, saved, proposal) : false;
  const ready = reviewReady ?? proposal.changes.every(change => {
    const entry = languageReviewIndex.get(change.id, change.source);
    return !change.reviewOnly && entry?.kind === "runtime" && entry.reviewReady && entry.currentOccurrences.length > 0;
  });
  const canWrite = Boolean(client?.config.draftEnabled && !busy && !pending);
  const canReview = canWrite && ready && matches;
  const proof = saved?.revision.reviewEvidence;
  const reviewTimeCurrent = Boolean(prepared && saved && Date.parse(prepared.review.reviewedAt) >= Date.parse(saved.revision.createdAt));
  const boundFile = Boolean(prepared && prepared.binding.proposalFingerprint === proposal.fingerprint &&
    saved && uploaded?.draftId === saved.draft.draftId && uploaded.reviewedRevision === saved.draft.revision &&
    uploaded.snapshotHash === saved.draft.snapshotHash && uploaded.sha256 === prepared.file.sha256);

  async function run(work: (current: () => boolean) => Promise<void>, mutation = false) {
    if (!client || locked.current) return;
    locked.current = true;
    const currentGeneration = ++generation.current;
    const current = () => generation.current === currentGeneration;
    setBusy(true); setConfirm(null); setMessage("");
    try { await work(current); }
    catch (error) {
      if (current()) {
        if (mutation) { setSaved(null); setHead(null); }
        setMessage(error instanceof Error ? error.message : "The request could not be confirmed.");
      }
    } finally {
      if (current()) {
        try { setPending(Boolean(client.pending())); }
        catch { setPending(true); setMessage("The saved request is unavailable. New writes remain blocked."); }
        setBusy(false); locked.current = false;
      }
    }
  }
  async function reload(draftId: string, current: () => boolean) {
    if (!client) return;
    const value = await loadSavedLanguageDraft(client, draftId, current);
    if (!current()) return;
    setSaved(value);
    if (client.config.releaseEnabled) {
      const release = await client.state(); if (current()) setHead(release);
    }
  }
  async function finish(result: LanguageMutationResult, current: () => boolean) {
    if (!current() || !client) return;
    setHistory([]); setHistoryNext(null);
    if (result.evidence) setUploaded(result.evidence);
    if (result.draftId) await reload(result.draftId, current);
    else if (client.config.releaseEnabled) { const release = await client.state(); if (current()) setHead(release); }
    if (current()) setMessage(result.replayed ? "The saved request is confirmed. No duplicate action was created." :
      result.kind === "release" ? "Release request confirmed. This does not publish the app or install a server route." : "Server receipt confirmed. Current revision loaded.");
  }
  function loadList(more = false) {
    void run(async current => {
      const result = await client!.read({ format: LANGUAGE_DRAFT_READ_FORMAT, operation: "list", locale: client!.config.base.locale, state: "all", after: more ? next : null, limit: 20 });
      if (result.operation !== "list") throw new Error("Unexpected draft list.");
      if (current()) { setDrafts(rows => more ? [...rows, ...result.items] : result.items); setNext(result.next); setMessage(result.items.length ? "Saved drafts loaded." : "No saved drafts found."); }
    });
  }
  function mutate(command: Record<string, unknown>) {
    void run(async current => { await finish(await client!.write(command), current); }, true);
  }
  function existing(operation: string, extra: Record<string, unknown> = {}) {
    if (!saved) return;
    mutate({ operation, draftId: saved.draft.draftId, expectedRevision: saved.draft.revision, ...extra });
  }
  function loadHistory(more = false) {
    if (!saved) return;
    const draftId = saved.draft.draftId;
    void run(async current => {
      const result = await client!.read({ format: LANGUAGE_DRAFT_READ_FORMAT, operation: "history", draftId, before: more ? historyNext : null, limit: 20 });
      if (result.operation !== "history" || result.draft.revision !== saved.draft.revision) throw new Error("The draft changed. Refresh its current revision.");
      if (current()) { setHistory(rows => more ? [...rows, ...result.items] : result.items); setHistoryNext(result.next); }
    });
  }
  function release() {
    if (!client || !head || !confirm) return;
    const command = { operation: confirm, expectedSequence: head.sequence, reason,
      ...(confirm === "activate" ? { draftId: saved?.draft.draftId, revision: saved?.draft.revision } :
        confirm === "rollback" ? { targetSha256: head.release.fallback?.sha256 } : {}) };
    void run(async current => finish(await client.release(command), current), true);
  }
  const reviewActions = client ? <div className={styles.exportActions}>
    <button type="button" disabled={!canReview || !client.config.releaseEnabled || !prepared || !reviewTimeCurrent || !file.current || saved?.draft.state !== "submitted" || Boolean(proof)} onClick={() => {
      if (!saved || !prepared || !file.current) return;
      const bytes = file.current.slice(), metadata = { draftId: saved.draft.draftId, reviewedRevision: saved.draft.revision,
        snapshotHash: saved.draft.snapshotHash, sha256: prepared.file.sha256 };
      void run(async current => finish(await client.upload(metadata, bytes), current), true);
    }}><Upload size={17} aria-hidden="true" />Upload bound document</button>
    <button type="button" disabled={!canReview || !boundFile || !reviewTimeCurrent || saved?.draft.state !== "submitted" || Boolean(proof)} onClick={() => {
      if (saved && prepared) existing("record-review", { snapshotHash: saved.draft.snapshotHash, review: prepared.review });
    }}><FileCheck2 size={17} aria-hidden="true" />Record on server</button>
    <button type="button" disabled={!canReview || saved?.draft.state !== "submitted" || !proof} onClick={() => existing("approve", { reviewEvidenceId: proof?.id })}><Check size={17} aria-hidden="true" />Approve draft</button>
  </div> : undefined;

  return <>
    <section className={styles.savedDraft} aria-label="Saved language drafts" aria-busy={busy}>
      <h3>Saved drafts</h3>
      {!client ? <p>Server connection is not activated. Local review remains available.</p> : null}
      <div className={styles.exportActions}>
        <button type="button" disabled={!client || busy} onClick={() => loadList()}><RefreshCw size={17} aria-hidden="true" />Load saved drafts</button>
        <button type="button" disabled={!canWrite} onClick={() => mutate({ operation: "create", base: client!.config.base, changes: proposalDraftChanges(proposal) })}><Save size={17} aria-hidden="true" />Save as new draft</button>
      </div>
      {drafts.length ? <label className={styles.draftSelector}>Saved draft<select aria-label="Saved draft" value={saved?.draft.draftId || ""} disabled={busy} onChange={event => {
        const id = event.target.value; setSaved(null); setUploaded(null); setHead(null); setHistory([]); setHistoryNext(null);
        if (id) void run(current => reload(id, current));
      }}><option value="">Choose a saved draft</option>{drafts.map(row => <option key={row.draftId} value={row.draftId}>{row.draftId.slice(0, 8)} / r{row.revision} / {row.state}</option>)}</select></label> : null}
      {next ? <button type="button" disabled={busy} onClick={() => loadList(true)}>More drafts</button> : null}
      {saved ? <>
        <dl className={styles.evidenceFile}><div><dt>Draft / revision</dt><dd><code>{saved.draft.draftId}</code> / {saved.draft.revision}</dd></div>
          <div><dt>Status</dt><dd>{saved.draft.state} / {saved.items.length} cells</dd></div><div><dt>Saved fingerprint</dt><dd><code>{saved.draft.snapshotHash}</code></dd></div></dl>
        {!matches ? <p role="alert">This saved revision does not match the checked workbook or current source. Review and activation are blocked.</p> : null}
        {!ready ? <p>Classification and human review requirements are not cleared.</p> : null}
        {proof ? <p>Recorded review: <bdi>{proof.review.reviewer}</bdi> / {proof.review.kind} / {proof.review.reviewedAt}</p> : null}
        <div className={styles.exportActions}>
          <button type="button" disabled={busy} onClick={() => void run(current => reload(saved.draft.draftId, current))}><RefreshCw size={17} aria-hidden="true" />Refresh revision</button>
          <button type="button" disabled={!canWrite || saved.draft.state !== "draft"} onClick={() => existing("edit", { base: client!.config.base, changes: proposalDraftChanges(proposal) })}><Save size={17} aria-hidden="true" />Save proposal changes</button>
          <button type="button" disabled={!canReview || saved.draft.state !== "draft"} onClick={() => existing("submit")}><Send size={17} aria-hidden="true" />Submit for review</button>
          <button type="button" disabled={busy} onClick={() => loadHistory()}><History size={17} aria-hidden="true" />Revision history</button>
        </div>
        {history.length ? <ol className={styles.draftHistory}>{history.map(row => <li key={row.revision}>r{row.revision} / {row.state} / {row.createdAt}</li>)}</ol> : null}
        {historyNext ? <button type="button" disabled={busy} onClick={() => loadHistory(true)}>Earlier revisions</button> : null}
      </> : null}
      {pending ? <div role="alert"><p>A request is unconfirmed. Its original details and ID are kept in this tab. Retry it before starting another write. A document upload needs the same file selected again.</p>
        <button type="button" disabled={busy} onClick={() => void run(async current => finish(await client!.retry(file.current ?? undefined), current), true)}><RotateCcw size={17} aria-hidden="true" />Retry saved request</button></div> : null}
      {message ? <p role="status">{message}</p> : null}
    </section>
    {client && prepared && saved?.draft.state === "submitted" && !proof && !reviewTimeCurrent ? <p role="alert">This review predates the submitted revision. A review of the current revision is required.</p> : null}
    <LanguageEvidencePanel proposal={proposal} serverActions={reviewActions} onPrepared={(record, bytes) => {
      setPrepared(record); file.current = bytes ?? null;
    }} serverReviewLoaded={Boolean(proof)} />
    {client ? <section className={styles.savedDraft} aria-label="Language release controls">
      <h3>Language version</h3><p>{head ? `Current sequence: ${head.sequence}. ${head.release.active ? "Reviewed package selected." : "Bundled language selected."}` : "No current release sequence loaded."}</p>
      <label className={styles.draftSelector}>Reason for version change<input maxLength={1000} value={reason} disabled={busy || pending} onChange={event => { setReason(event.target.value); setConfirm(null); }} /></label>
      <div className={styles.exportActions}>
        <button type="button" disabled={!client.config.releaseEnabled || !canReview || !head || saved?.draft.state !== "approved" || !proof || !reason.trim()} onClick={() => setConfirm("activate")}><Check size={17} aria-hidden="true" />Activate reviewed revision</button>
        <button type="button" disabled={!client.config.releaseEnabled || busy || pending || !head?.release.fallback || !reason.trim()} onClick={() => setConfirm("rollback")}><RotateCcw size={17} aria-hidden="true" />Roll back language</button>
        <button type="button" disabled={!client.config.releaseEnabled || busy || pending || !head?.release.active || !reason.trim()} onClick={() => setConfirm("bundled")}><RotateCcw size={17} aria-hidden="true" />Use bundled language</button>
      </div>
      {confirm ? <div role="group" aria-label="Confirm language version change"><p>Confirm {confirm} against sequence {head?.sequence}?</p><div className={styles.exportActions}>
        <button type="button" onClick={release}><Check size={17} aria-hidden="true" />Confirm version change</button><button type="button" onClick={() => setConfirm(null)}><X size={17} aria-hidden="true" />Cancel</button>
      </div></div> : null}
    </section> : null}
  </>;
}

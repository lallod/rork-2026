"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Download, FileCheck2, LoaderCircle, LockKeyhole, Paperclip, X } from "lucide-react";
import catalog from "./language-catalog.generated.json";
import mapping from "./language-export.generated.json";
import source from "./language-source.generated.json";
import { languageReviewIndex } from "./languageReviewMetadata";
import { LANGUAGE_REVIEW_RULE_VERSION } from "./languageTextRules";
import { identifyReviewFile, prepareReviewRecord, reviewFileError, type PreparedReviewRecord, type ReviewFile } from "./languageReviewEvidence";
import type { WorkbookReview } from "./languageImportTypes";
import styles from "./LanguageCenter.module.css";

export default function LanguageEvidencePanel({ proposal, onPrepared, serverActions, serverReviewLoaded = false }: {
  proposal: WorkbookReview; onPrepared?: (record: PreparedReviewRecord | null, bytes: Uint8Array | null) => void;
  serverActions?: ReactNode; serverReviewLoaded?: boolean;
}) {
  const bytesRef = useRef<Uint8Array | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const readerRef = useRef<FileReader | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generation = useRef(0);
  const downloadRef = useRef<string | null>(null);
  const downloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [file, setFile] = useState<ReviewFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [kind, setKind] = useState<"self-review" | "external-review">("external-review");
  const [reviewer, setReviewer] = useState("");
  const [reviewedAt, setReviewedAt] = useState("");
  const [confirmations, setConfirmations] = useState({ linguistic: false, context: false, critical: false });
  const [record, setRecord] = useState<PreparedReviewRecord | null>(null);
  const requirements = useMemo(() => {
    const entries = [...new Map(proposal.changes.map(change => [change.id, languageReviewIndex.get(change.id, change.source)])).values()];
    return { unresolved: entries.filter(entry => !entry?.reviewReady).length,
      unlocated: entries.filter(entry => entry?.kind === "runtime" && !entry.currentOccurrences.length).length,
      reviewOnly: entries.filter(entry => !entry || entry.kind !== "runtime").length,
      specialist: [...new Set(entries.flatMap(entry => entry?.rules.requiredReview || ["unclassified"]))].join(", ") };
  }, [proposal]);
  const available = proposal.valid && proposal.changes.length > 0 && languageReviewIndex.available && languageReviewIndex.sourceAvailable;
  function clearDownload() {
    if (downloadRef.current) URL.revokeObjectURL(downloadRef.current);
    downloadRef.current = null;
    if (downloadTimer.current) clearTimeout(downloadTimer.current);
    downloadTimer.current = null;
  }
  function invalidate() { setRecord(null); clearDownload(); setMessage(""); onPrepared?.(null, bytesRef.current); }
  function stop() {
    generation.current += 1;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    const reader = readerRef.current; readerRef.current = null;
    if (reader?.readyState === FileReader.LOADING) reader.abort();
  }
  useEffect(() => () => { stop(); clearDownload(); bytesRef.current = null; }, []);
  function choose(selected: File) {
    stop(); bytesRef.current = null; invalidate(); setFile(null); setBusy(false);
    setConfirmations({ linguistic: false, context: false, critical: false });
    const error = reviewFileError(selected.name, selected.size);
    if (error) { setMessage(error); return; }
    const current = generation.current;
    const reader = new FileReader(); readerRef.current = reader;
    setBusy(true); setMessage("Identifying review document...");
    const fail = (text: string) => {
      if (generation.current !== current) return;
      stop(); setBusy(false); setFile(null); setMessage(text);
    };
    reader.onerror = () => fail("Could not read the document. Nothing was uploaded.");
    reader.onabort = () => fail("Document selection cancelled.");
    reader.onload = async () => {
      if (generation.current !== current) return;
      try {
        if (!(reader.result instanceof ArrayBuffer)) throw new Error();
        const identified = await identifyReviewFile(selected.name, selected.size, reader.result);
        if (generation.current !== current) return;
        bytesRef.current = new Uint8Array(reader.result).slice();
        stop(); setBusy(false); setFile(identified); onPrepared?.(null, bytesRef.current); setMessage("Document identified locally. Not uploaded or retained by the server.");
      } catch { fail("Could not identify the document. Select it again; nothing was uploaded."); }
    };
    timerRef.current = setTimeout(() => fail("Document identification timed out. Select it again."), 15000);
    try { reader.readAsArrayBuffer(selected); } catch { fail("Could not read the document. Nothing was uploaded."); }
  }
  function prepare() {
    invalidate();
    try {
      if (!file || !available) throw new Error("A valid proposal and review document are required.");
      const date = new Date(reviewedAt);
      if (!Number.isFinite(date.getTime())) throw new Error("Enter the date and time the review was completed.");
      const result = prepareReviewRecord({ locale: proposal.locale, proposalFingerprint: proposal.fingerprint,
        catalogHash: catalog.sourceHash, mappingHash: mapping.sourceHash, sourceHash: source.sourceHash,
        ruleVersion: LANGUAGE_REVIEW_RULE_VERSION }, proposal, file, { kind, reviewer, reviewedAt: date.toISOString(),
        confirmations });
      setRecord(result); onPrepared?.(result, bytesRef.current); setMessage("Review record prepared locally. No server record or approval was created.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not prepare the review record."); }
  }
  function download() {
    if (!record) return;
    clearDownload();
    try {
      downloadRef.current = URL.createObjectURL(new Blob([JSON.stringify(record, null, 2) + "\n"], { type: "application/json" }));
      const link = document.createElement("a"); link.href = downloadRef.current;
      link.download = `kurdlove-review-${proposal.locale}-${proposal.fingerprint.slice(0, 12)}.json`;
      document.body.appendChild(link); try { link.click(); } finally { link.remove(); }
      downloadTimer.current = setTimeout(clearDownload, 30000);
      setMessage("Review record download requested. Keep the original document; this record contains its hash, not its contents.");
    } catch { clearDownload(); setMessage("Could not download the review record. Try again."); }
  }
  return <section className={styles.evidence} aria-label="Corrector evidence" aria-busy={busy}>
    <h3>Corrector evidence</h3>
    <p className={styles.reviewBoundary}>{serverActions ? "Document selection and preparation are local. Only Upload bound document sends it to the configured server. " : "Local preparation only. The document stays on this device. "}Its hash identifies the file; it does not verify the reviewer, document contents or translation quality.</p>
    <p className={styles.reviewBoundary}>Bound proposal: <code>{proposal.fingerprint}</code></p>
    <div className={styles.exportActions}>
      <button type="button" disabled={!available} onClick={() => inputRef.current?.click()}><Paperclip size={17} aria-hidden="true" />{file ? "Replace document" : "Choose review document"}</button>
      {file || busy ? <button type="button" title="Clear review document" aria-label="Clear review document" onClick={() => {
        stop(); bytesRef.current = null; invalidate(); setFile(null); setBusy(false); setConfirmations({ linguistic: false, context: false, critical: false }); setMessage(serverActions ? "Local document cleared. Previously confirmed server records are unchanged." : "Document cleared. Nothing was uploaded.");
      }}><X size={17} aria-hidden="true" /></button> : null}
      <input className={styles.fileInput} ref={inputRef} type="file" aria-label="Review document" tabIndex={-1} accept=".pdf,.txt,.xlsx,.png,.jpg,.jpeg"
        onChange={event => { const selected = event.target.files?.[0]; event.target.value = ""; if (selected) choose(selected); }} />
    </div>
    {busy ? <p><LoaderCircle size={16} aria-hidden="true" /> Reading document</p> : null}
    {file ? <dl className={styles.evidenceFile}><div><dt>Document / bytes</dt><dd><bdi>{file.name}</bdi> / {file.size}</dd></div><div><dt>File SHA-256</dt><dd><code>{file.sha256}</code></dd></div></dl> : null}
    <div className={styles.evidenceFields}>
      <label>Review type<select aria-label="Review type" value={kind} onChange={event => { invalidate(); setKind(event.target.value as typeof kind); }}><option value="external-review">External corrector</option><option value="self-review">Administrator self-review</option></select></label>
      <label>Reviewer name<input type="text" value={reviewer} autoComplete="off" maxLength={200} onChange={event => { invalidate(); setReviewer(event.target.value); }} /></label>
      <label>Review completed (local time)<input type="datetime-local" step="1" value={reviewedAt} onChange={event => { invalidate(); setReviewedAt(event.target.value); }} /></label>
    </div>
    <fieldset className={styles.evidenceConfirmations}><legend>Reviewer confirmations for this exact proposal</legend>
      {([['linguistic', 'Language, spelling and grammar reviewed'], ['context', 'All affected contexts and screen layouts reviewed'], ['critical', 'Sensitive wording and specialist requirements reviewed']] as const).map(([key, label]) =>
        <label key={key}><input type="checkbox" checked={confirmations[key]} onChange={event => { invalidate(); setConfirmations(value => ({ ...value, [key]: event.target.checked })); }} />{label}</label>)}
    </fieldset>
    <div className={styles.exportActions}><button type="button" disabled={!available || busy || !file || !reviewer.trim() || !reviewedAt || !Object.values(confirmations).every(Boolean)} onClick={prepare}><FileCheck2 size={17} aria-hidden="true" />Prepare review record</button>
      {record ? <button type="button" onClick={download}><Download size={17} aria-hidden="true" />Download review record</button> : null}</div>
    {message ? <p role="status">{message}</p> : null}
    <div className={styles.approvalChecks}><h4><LockKeyhole size={16} aria-hidden="true" />{serverActions ? "Revision review controls" : "Approval blocked"}</h4>
      <ul><li>{requirements.unresolved} affected entries still require classification and acceptance.</li>
        {requirements.unlocated ? <li>{requirements.unlocated} entries have no verified current source location.</li> : null}
        {requirements.reviewOnly ? <li>{requirements.reviewOnly} entries require a separate resource or dynamic-content adapter.</li> : null}
        <li>Review requirements: {requirements.specialist}.</li>{!serverActions ? <li>No saved draft revision or server-recorded review receipt is loaded.</li> : <li>{serverReviewLoaded ? "A recorded review is loaded for the selected revision." : "Server review requires an exact saved revision and retained document."}</li>}</ul>
      {serverActions ?? <div className={styles.exportActions}><button type="button" disabled title="Server recording awaits the approved live workflow"><FileCheck2 size={17} aria-hidden="true" />Record on server</button>
        <button type="button" disabled title="A current saved draft and accepted review are required"><LockKeyhole size={17} aria-hidden="true" />Approve draft</button></div>}
      <p className={styles.reviewBoundary}>Preparing this record does not clear these checks. Approval and language activation are separate steps.</p>
    </div>
  </section>;
}

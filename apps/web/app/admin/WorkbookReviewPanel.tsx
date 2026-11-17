"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FileCheck2, LoaderCircle, X } from "lucide-react";
import { workbookFileError, type WorkbookReview } from "./languageImportTypes";
import LanguageReviewDetails from "./LanguageReviewDetails";
import LanguageDraftPanel from "./LanguageDraftPanel";
import NativePermissionReview from "./NativePermissionReview";
import StoreTextReview from "./StoreTextReview";
import PrivatePushReview from "./PrivatePushReview";
import ProviderEmailReview from "./ProviderEmailReview";
import type { LanguageAdminClient } from "./languageAdminClient";
import styles from "./LanguageCenter.module.css";

export default function WorkbookReviewPanel({ locale, client = null }: { locale: string; client?: LanguageAdminClient | null }) {
  const workerRef = useRef<Worker | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generation = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [review, setReview] = useState<WorkbookReview | null>(null);
  const [page, setPage] = useState(0);
  function stop() {
    generation.current += 1;
    workerRef.current?.terminate(); workerRef.current = null;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  }
  useEffect(() => () => stop(), []);
  async function start(file: File) {
    stop(); setReview(null); setPage(0); setBusy(false);
    const error = workbookFileError(file.name, file.size);
    if (error) { setMessage(error); return; }
    const current = generation.current;
    setBusy(true); setMessage("Checking workbook safety and proposed changes...");
    function fail(text = "Could not validate the workbook. Nothing was changed. Try again.") {
      if (generation.current !== current) return;
      stop(); setBusy(false); setMessage(text);
    }
    timerRef.current = setTimeout(() => fail("Workbook review timed out. Nothing was changed."), 60000);
    try {
      const buffer = await file.arrayBuffer();
      if (generation.current !== current) return;
      const worker = new Worker(new URL("./languageImport.worker.ts", import.meta.url));
      workerRef.current = worker;
      worker.onerror = () => fail();
      worker.onmessage = event => {
        if (generation.current !== current || workerRef.current !== worker) return;
        if (event.data?.status !== "ready") { fail(event.data?.message || undefined); return; }
        const result: WorkbookReview = event.data.review;
        stop(); setBusy(false); setReview(result);
        setMessage(result.valid ? `${result.changes.length} proposed cell changes. Preview only; nothing is saved.` : `${result.issueCount} validation issues. This workbook cannot be imported.`);
      };
      worker.postMessage({ buffer, filename: file.name, locale }, [buffer]);
    } catch { fail(); }
  }
  const pages = Math.max(1, Math.ceil((review?.changes.length || 0) / 20));
  return <section className={styles.importReview} aria-label="Workbook review" aria-busy={busy}>
    <div className={styles.exportActions}>
      <button type="button" onClick={() => inputRef.current?.click()}>
        {busy ? <LoaderCircle size={17} aria-hidden="true" /> : <FileCheck2 size={17} aria-hidden="true" />}Check Excel
      </button>
      <input ref={inputRef} className={styles.fileInput} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="Translation workbook" tabIndex={-1}
        onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void start(file); }} />
      {busy || review ? <button type="button" title={busy ? "Cancel review" : "Clear preview"} aria-label={busy ? "Cancel workbook review" : "Clear workbook preview"}
        onClick={() => { stop(); setBusy(false); setReview(null); setMessage("Review cleared. Nothing was changed."); }}><X size={17} aria-hidden="true" /></button> : null}
    </div>
    <p className={styles.reviewBoundary}>{client ? "Checking the workbook does not save or activate it." : "Review only. Server saving and activation are not enabled."} Use the complete {locale} export; only translation and translator-comment cells may change. Maximum file size: 5 MB.</p>
    {message ? <p role="status">{message}</p> : null}
    {review?.issues.length ? <div className={styles.reviewIssues}><h3>Workbook issues</h3><ul>{review.issues.map((issue, index) => <li key={index}>
      <strong>{issue.sheet}{issue.row ? `, row ${issue.row}` : ""} / {issue.field}</strong><span>{issue.message}</span>
    </li>)}</ul>{review.issueCount > review.issues.length ? <p>Showing the first {review.issues.length} of {review.issueCount} issues.</p> : null}</div> : null}
    {review ? <>
      <p className={styles.reviewBoundary}>Changes still require human review. Length limits, plural rules and complex templates are not fully mapped. Dynamic and resource proposals cannot be activated from this preview.</p>
      {review.valid ? <p className={styles.reviewBoundary}>Proposal fingerprint: <code>{review.fingerprint}</code></p> : null}
      {review.valid ? <NativePermissionReview key={`native:${locale}:${review.fingerprint}`} proposal={review} /> : null}
      {review.valid ? <StoreTextReview key={`store:${locale}:${review.fingerprint}`} proposal={review} /> : null}
      {review.valid ? <PrivatePushReview key={`push:${locale}:${review.fingerprint}`} proposal={review} /> : null}
      {review.valid ? <ProviderEmailReview key={`email:${locale}:${review.fingerprint}`} proposal={review} /> : null}
      {review.valid && review.changes.length > 0 ? <LanguageDraftPanel key={`draft:${locale}:${review.fingerprint}`} proposal={review} client={client} /> : null}
      {review.changes.length ? <><div className={styles.resultbar}><h3>Proposed changes</h3><div className={styles.pagination}>
        <button type="button" title="Previous changes" aria-label="Previous workbook changes" disabled={page === 0} onClick={() => setPage(value => value - 1)}><ChevronLeft size={18} aria-hidden="true" /></button>
        <span>Page {page + 1} / {pages}</span>
        <button type="button" title="Next changes" aria-label="Next workbook changes" disabled={page + 1 >= pages} onClick={() => setPage(value => value + 1)}><ChevronRight size={18} aria-hidden="true" /></button>
      </div></div>{review.changes.slice(page * 20, page * 20 + 20).map(change => <article className={styles.row} key={`${change.sheet}:${change.id}:${change.field}`}>
        <h4>{change.sheet}, row {change.row} / {change.field}{change.reviewOnly ? " / review material" : ""}</h4>
        <p className={styles.diffText} lang="en" dir="ltr" tabIndex={change.source.length > 300 ? 0 : undefined}>{change.source}</p>
        <div className={styles.pair}>{(["before", "after"] as const).map(side => <div key={side}><span className={styles.label}>{side === "before" ? "Current" : "Proposed"}</span>
          <p className={`${styles.diffText} ${locale === "ckb" && change.field !== "Translator comment" ? styles.sorani : ""}`} tabIndex={change[side].length > 300 ? 0 : undefined} lang={change.field === "Translator comment" ? undefined : locale} dir={change.field === "Translator comment" ? "auto" : locale === "ckb" ? "rtl" : "ltr"}>{change[side] || "(empty)"}</p></div>)}</div>
        <code>{change.id}</code>
        <LanguageReviewDetails key={`${change.id}:${change.field}`} id={change.id} source={change.source} />
      </article>)}</> : null}
    </> : null}
  </section>;
}

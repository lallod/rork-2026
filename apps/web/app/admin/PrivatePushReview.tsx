"use client";

import { useEffect, useRef, useState } from "react";
import { Download, LoaderCircle } from "lucide-react";
import { createPrivatePushReview, hasPrivatePushChanges } from "./languagePushResources";
import type { WorkbookReview } from "./languageImportTypes";
import styles from "./LanguageCenter.module.css";

export default function PrivatePushReview({ proposal }: { proposal: WorkbookReview }) {
  const generation = useRef(0), urlRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof createPrivatePushReview>>["document"] | null>(null);
  const [error, setError] = useState("");
  function clearDownload() {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  }
  useEffect(() => {
    const current = ++generation.current;
    setPreview(null); setError(""); setMessage(""); setBusy(false); clearDownload();
    if (hasPrivatePushChanges(proposal)) void createPrivatePushReview(proposal).then(result => {
      if (current === generation.current) setPreview(result.document);
    }).catch(() => { if (current === generation.current) setError("Private notification text could not be prepared. Check both fields, their length and current sources."); });
    return () => { generation.current++; clearDownload(); };
  }, [proposal]);
  async function download() {
    if (busy || !preview) return;
    const current = ++generation.current;
    clearDownload(); setBusy(true); setMessage("");
    try {
      const result = await createPrivatePushReview(proposal);
      if (current !== generation.current) return;
      urlRef.current = URL.createObjectURL(new Blob([JSON.stringify(result.document, null, 2) + "\n"], { type: "application/json;charset=utf-8" }));
      const link = document.createElement("a"); link.href = urlRef.current; link.download = result.filename;
      document.body.appendChild(link); link.click(); link.remove();
      timerRef.current = setTimeout(clearDownload, 30000);
      setMessage("Review file downloaded. No notification was sent or activated.");
    } catch { if (current === generation.current) { clearDownload(); setMessage("Could not export private notification text. Nothing was sent."); } }
    finally { if (current === generation.current) setBusy(false); }
  }
  if (!hasPrivatePushChanges(proposal)) return null;
  return <section aria-label="Private notification review" aria-busy={busy || (!preview && !error)}>
    <h3>Private notification text</h3>
    <p className={styles.reviewBoundary}>Review only. No sender or message content. Human language and privacy review are still required; no notification will be sent.</p>
    {error ? <p role="alert">{error}</p> : preview ? <>
      <div className={styles.pair}>{preview.resources.map(row => <div key={row.id}>
        <span className={styles.label}>{row.field === "title" ? "Title" : "Body"} / {row.text.length} / {row.limit} UTF-16 units</span>
        <p className={`${styles.diffText} ${proposal.locale === "ckb" ? styles.sorani : ""}`} lang={preview.locale} dir={preview.direction}>{row.text}</p>
        <span className={styles.reviewBoundary}>{row.origin === "workbook-proposal" ? "Workbook proposal" : "Existing review draft"}</span>
      </div>)}</div>
      <div className={styles.exportActions}><button type="button" onClick={() => void download()} disabled={busy}>
        {busy ? <LoaderCircle size={17} aria-hidden="true" /> : <Download size={17} aria-hidden="true" />}Export private notification review
      </button></div>
    </> : <p role="status">Checking private notification text...</p>}
    {message ? <p role="status">{message}</p> : null}
  </section>;
}

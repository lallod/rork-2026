"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Download, LoaderCircle } from "lucide-react";
import { createStoreTextReview, hasStoreTextChanges, storeTextReviewZip, STORE_LOCALE_SOURCES } from "./languageStoreResources";
import type { WorkbookReview } from "./languageImportTypes";
import styles from "./LanguageCenter.module.css";

export default function StoreTextReview({ proposal }: { proposal: WorkbookReview }) {
  const generation = useRef(0);
  const urlRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof createStoreTextReview>>["manifest"] | null>(null);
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
    if (hasStoreTextChanges(proposal)) void createStoreTextReview(proposal).then(result => {
      if (current === generation.current) setPreview(result.manifest);
    }).catch(() => { if (current === generation.current) setError("Store text could not be prepared. Recheck the workbook and current sources."); });
    return () => { generation.current++; clearDownload(); };
  }, [proposal]);
  async function download() {
    if (busy || !preview) return;
    const current = ++generation.current;
    clearDownload(); setBusy(true); setMessage("");
    try {
      const result = await storeTextReviewZip(proposal);
      if (current !== generation.current) return;
      urlRef.current = URL.createObjectURL(result.blob);
      const link = document.createElement("a"); link.href = urlRef.current; link.download = result.filename;
      document.body.appendChild(link); link.click(); link.remove();
      timerRef.current = setTimeout(clearDownload, 30000);
      setMessage("Review files downloaded. Nothing was uploaded or published.");
    } catch { if (current === generation.current) { clearDownload(); setMessage("Could not export store text. Recheck the workbook and current sources."); } }
    finally { if (current === generation.current) setBusy(false); }
  }
  if (!hasStoreTextChanges(proposal)) return null;
  return <section aria-label="Store text review" aria-busy={busy || (!preview && !error)}>
    <h3>Store text</h3>
    <p className={styles.reviewBoundary}>Review only. Payment, safety and feature claims still need approval. No store upload or publication.</p>
    {error ? <p role="alert">{error}</p> : preview ? <>
      <p role="status">{preview.completeness.present} / {preview.completeness.total} text fields present. {preview.completeness.missing.length} missing translations.</p>
      {preview.localeStatus === "not-listed-in-provider-documentation-review-only" ? <p className={styles.reviewBoundary}>
        Sorani is not listed as a store-listing language in the checked <a href={STORE_LOCALE_SOURCES.apple} target="_blank" rel="noreferrer">Apple</a> or <a href={STORE_LOCALE_SOURCES.google} target="_blank" rel="noreferrer">Google</a> documentation. No substitute locale is assigned. In-app Sorani is unchanged.
      </p> : null}
      <details className={styles.reviewDetails}><summary><ChevronDown size={16} aria-hidden="true" />Eight store fields</summary>
        <ul>{preview.resources.map(row => <li key={row.id}>{row.store === "apple" ? "Apple" : "Google"} / {row.label}: {row.origin === "missing-translation" ? "Missing translation" : `${row.used} / ${row.limit} ${row.unit === "utf8" ? "UTF-8 bytes" : "UTF-16 units"}`}</li>)}</ul>
      </details>
      <div className={styles.exportActions}><button type="button" onClick={() => void download()} disabled={busy}>
        {busy ? <LoaderCircle size={17} aria-hidden="true" /> : <Download size={17} aria-hidden="true" />}Export store review files
      </button></div>
    </> : <p role="status">Checking store text...</p>}
    {message ? <p role="status">{message}</p> : null}
  </section>;
}

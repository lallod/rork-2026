"use client";

import { useEffect, useRef, useState } from "react";
import { Download, LoaderCircle } from "lucide-react";
import { hasNativePermissionChanges, nativePermissionReviewZip } from "./languageNativeResources";
import type { WorkbookReview } from "./languageImportTypes";
import styles from "./LanguageCenter.module.css";

export default function NativePermissionReview({ proposal }: { proposal: WorkbookReview }) {
  const generation = useRef(0);
  const urlRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  function clearDownload() {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  }
  useEffect(() => { generation.current++; setBusy(false); setMessage(""); clearDownload();
    return () => { generation.current++; clearDownload(); };
  }, [proposal]);
  async function download() {
    if (busy) return;
    const current = ++generation.current;
    clearDownload(); setBusy(true); setMessage("");
    try {
      const result = await nativePermissionReviewZip(proposal);
      if (current !== generation.current) return;
      urlRef.current = URL.createObjectURL(result.blob);
      const link = document.createElement("a"); link.href = urlRef.current; link.download = result.filename;
      document.body.appendChild(link); link.click(); link.remove();
      timerRef.current = setTimeout(clearDownload, 30000);
      setMessage("Review files downloaded. Nothing was installed or activated.");
    } catch {
      if (current === generation.current) { clearDownload(); setMessage("Could not export native permission text. Recheck the workbook and current sources."); }
    } finally { if (current === generation.current) setBusy(false); }
  }
  if (!hasNativePermissionChanges(proposal)) return null;
  return <section aria-label="Native permission review" aria-busy={busy}>
    <h3>iOS permission text</h3>
    <p className={styles.reviewBoundary}>Four permission texts only. Human review and a new native build are required. Android controls its own system permission wording. Other workbook changes and comments are excluded.</p>
    <div className={styles.exportActions}><button type="button" onClick={() => void download()} disabled={busy}>
      {busy ? <LoaderCircle size={17} aria-hidden="true" /> : <Download size={17} aria-hidden="true" />}Export iOS review files
    </button></div>
    {message ? <p role="status">{message}</p> : null}
  </section>;
}

"use client";

import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { createProviderEmailReview, hasProviderEmailChanges } from "./languageEmailResources";
import type { WorkbookReview } from "./languageImportTypes";
import styles from "./LanguageCenter.module.css";

function emailText(text: string) {
  return text.split(/(\{\{ \.[A-Za-z]+ \}\})/g).map((part, index) => /^\{\{ \.[A-Za-z]+ \}\}$/.test(part)
    ? <bdi dir="ltr" key={index}>{part}</bdi> : part);
}

export default function ProviderEmailReview({ proposal }: { proposal: WorkbookReview }) {
  const generation = useRef(0), urlRef = useRef<string | null>(null), timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [result, setResult] = useState<Awaited<ReturnType<typeof createProviderEmailReview>> | null>(null);
  const [message, setMessage] = useState(""), [error, setError] = useState("");
  function clearDownload() {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    if (timer.current) clearTimeout(timer.current);
    urlRef.current = null; timer.current = null;
  }
  useEffect(() => {
    const current = ++generation.current;
    clearDownload(); setResult(null); setMessage(""); setError("");
    if (hasProviderEmailChanges(proposal)) void createProviderEmailReview(proposal).then(value => {
      if (current === generation.current) setResult(value);
    }).catch(() => { if (current === generation.current) setError("Email preview could not be prepared. Check the text, placeholders and current source export."); });
    return () => { generation.current++; clearDownload(); };
  }, [proposal]);
  function download() {
    if (!result) return;
    clearDownload();
    try {
      urlRef.current = URL.createObjectURL(new Blob([JSON.stringify(result.document, null, 2) + "\n"], { type: "application/json;charset=utf-8" }));
      const link = document.createElement("a"); link.href = urlRef.current; link.download = result.filename;
      document.body.appendChild(link);
      try { link.click(); } finally { link.remove(); }
      timer.current = setTimeout(clearDownload, 30000);
      setMessage("Review file downloaded. No email or provider setting changed.");
    } catch { clearDownload(); setMessage("Could not export the email review. Nothing was changed."); }
  }
  if (!hasProviderEmailChanges(proposal)) return null;
  return <section aria-label="Provider email review" aria-busy={!result && !error}>
    <h3>Provider email review</h3>
    <p className={styles.reviewBoundary}>Review only. Five empty provider subjects have separate draft proposals. Effective configuration and human review remain unverified. No messages are sent.</p>
    {error ? <p role="alert">{error}</p> : result ? <>
      {result.document.templates.map(template => <details key={template.id} className={styles.reviewDetails}>
        <summary>{template.id}<span>{template.noticeEnabled === false ? "Notice off" : "Authentication template"}</span></summary>
        <div lang={result.document.locale} dir={result.document.direction} className={proposal.locale === "ckb" ? styles.sorani : ""}>
          {template.subject ? <p className={styles.diffText}>{emailText(template.subject)}</p> : <p className={styles.contextWarning} lang="en" dir="ltr">Subject unresolved: provider input was empty.</p>}
          {template.subjectCandidate ? <>
            <p className={styles.contextWarning} lang="en" dir="ltr">Proposed subject: upstream default, not an active provider setting.</p>
            <p className={styles.diffText}>{emailText(template.subjectCandidate.text)}</p>
          </> : null}
          {template.blocks.map((block, index) => <p className={styles.diffText} key={index}>{emailText(block.text)}</p>)}
        </div>
      </details>)}
      <div className={styles.exportActions}><button type="button" onClick={download}><Download size={17} aria-hidden="true" />Export email review</button></div>
    </> : <p role="status">Checking email text...</p>}
    {message ? <p role="status">{message}</p> : null}
  </section>;
}

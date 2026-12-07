"use client";

import { useEffect, useRef, useState } from "react";
import { Download, LoaderCircle, X } from "lucide-react";
import styles from "./LanguageCenter.module.css";

export default function LanguageExport({ locale }: { locale: string }) {
  const workerRef = useRef<Worker | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const urlRef = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  function stop() {
    workerRef.current?.terminate(); workerRef.current = null;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  }
  useEffect(() => () => { stop(); if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);
  function start() {
    if (workerRef.current) return;
    setBusy(true); setMessage(`Preparing the complete ${locale} workbook...`);
    let worker: Worker | undefined;
    function fail() {
      if (worker && workerRef.current !== worker) return;
      stop(); setBusy(false); setMessage("Could not prepare the workbook. Nothing was changed. Try again.");
    }
    try {
      worker = new Worker(new URL("./languageWorkbook.worker.ts", import.meta.url));
      workerRef.current = worker;
      worker.onerror = fail;
      worker.onmessage = event => {
        if (workerRef.current !== worker) return;
        const result = event.data;
        if (result?.status !== "ready" || !(result.buffer instanceof ArrayBuffer) || result.buffer.byteLength > 25 * 1024 * 1024
          || !/^kurdlove-language-(en|ckb)-v3-[a-f0-9]{12}\.xlsx$/.test(result.filename)) { fail(); return; }
        try {
          if (urlRef.current) URL.revokeObjectURL(urlRef.current);
          urlRef.current = URL.createObjectURL(new Blob([result.buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
          const link = document.createElement("a"); link.href = urlRef.current; link.download = result.filename;
          document.body.appendChild(link);
          try { link.click(); } finally { link.remove(); }
          stop(); setBusy(false); setMessage(`Download requested for ${locale}. No changes were saved or activated.`);
        } catch { fail(); }
      };
      timerRef.current = setTimeout(fail, 60000);
      worker.postMessage({ locale });
    } catch { fail(); }
  }
  return <div className={styles.export}>
    <div className={styles.exportActions}><button type="button" onClick={start} disabled={busy}>
      {busy ? <LoaderCircle size={17} aria-hidden="true" /> : <Download size={17} aria-hidden="true" />}Export Excel
    </button>{busy ? <button type="button" aria-label="Cancel workbook export" title="Cancel export" onClick={() => { stop(); setBusy(false); setMessage("Export cancelled. Nothing was changed."); }}><X size={17} aria-hidden="true" /></button> : null}</div>
    <p>Complete {locale} catalog, recorded contexts and review resources. Search filters do not limit the export.</p>
    {message ? <p role="status">{message}</p> : null}
  </div>;
}

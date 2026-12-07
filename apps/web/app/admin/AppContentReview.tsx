"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Download, FileCheck2, FileJson, Search, X } from "lucide-react";
import { workbookFileError } from "./languageImportTypes";
import type { AppContentSourceReview, AppContentWorkbookReview } from "./appContentWorkbook";
import DatabaseTextDraftPanel, { type DatabaseTextReviewProps, type DatabaseTextRestored } from "./DatabaseTextDraftPanel";
import styles from "./LanguageCenter.module.css";

type Mode = "source" | "export" | "review";
const MAX_SOURCE_BYTES = 5 * 1024 * 1024;
const PAGE_SIZE = 20;

// A locale change discards source, proposal and pending file reads together.
export default function AppContentReview({ locale, ...draftProps }: { locale: string } & DatabaseTextReviewProps) {
  return locale === "en" || locale === "ckb" ? <AppContentPanel key={locale} locale={locale} {...draftProps} /> : null;
}

function AppContentPanel({ locale, draftContext = null, onSourceChange }: { locale: "en" | "ckb" } & DatabaseTextReviewProps) {
  const language = locale === "ckb" ? "ckb-IQ" : "en-US";
  const workerRef = useRef<Worker | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generation = useRef(0);
  const sourceInput = useRef<HTMLInputElement>(null);
  const workbookInput = useRef<HTMLInputElement>(null);
  const [loaded, setLoaded] = useState<AppContentSourceReview | null>(null);
  const [review, setReview] = useState<AppContentWorkbookReview | null>(null);
  const [restored, setRestored] = useState<{ hash: string; value: DatabaseTextRestored } | null>(null);
  const savedView = restored && restored.hash === draftContext?.binding.base.mappingHash ? restored.value : null;
  const [busy, setBusy] = useState<Mode | null>(null);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [view, setView] = useState("fields");
  const [page, setPage] = useState(0);

  function stop() {
    generation.current++;
    workerRef.current?.terminate(); workerRef.current = null;
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = null;
  }
  useEffect(() => () => stop(), []);

  async function start(mode: Mode, file?: File) {
    stop(); setBusy(null); setMessage("");
    if (mode !== "export") {
      setReview(null); setRestored(null); setPage(0); setSearch(""); setFilter("all");
    }
    if (mode === "source") { setLoaded(null); onSourceChange?.(null); setView("fields"); }
    const input = mode === "source" ? null : loaded;
    if (mode !== "source" && !input) return;
    if (mode !== "export") {
      if (!file) return;
      const error = mode === "source"
        ? (!/\.json$/i.test(file.name) || !file.size || file.size > MAX_SOURCE_BYTES
          ? "Choose a non-empty app-content JSON snapshot, at most 5 MB." : null)
        : workbookFileError(file.name, file.size);
      if (error) { setMessage(error); return; }
    }
    const current = generation.current;
    setBusy(mode);
    setMessage(mode === "source" ? "Checking source snapshot..." : mode === "export" ? "Preparing app-content Excel..." : "Checking app-content Excel...");
    function fail(text = "This file could not be processed. Nothing was saved. Check the source and try again.") {
      if (generation.current !== current) return;
      stop(); setBusy(null); setMessage(text);
    }
    timerRef.current = setTimeout(() => fail("App-content operation timed out. Nothing was saved."), 60000);
    try {
      const buffer = file ? await file.arrayBuffer() : undefined;
      if (generation.current !== current) return;
      const worker = new Worker(new URL("./appContentWorkbook.worker.ts", import.meta.url));
      workerRef.current = worker;
      worker.onerror = () => fail();
      worker.onmessageerror = () => fail();
      worker.onmessage = event => {
        if (generation.current !== current || workerRef.current !== worker) return;
        const result = event.data;
        if (result?.status !== "ready" || result.mode !== mode) { fail(); return; }
        try {
          if (mode === "source") {
            const value: AppContentSourceReview = result.loaded;
            if (!value || value.catalog.locale !== language || !/^[a-f0-9]{64}$/.test(value.catalog.sourceFingerprint)) { fail(); return; }
            setLoaded(value); onSourceChange?.(value.source);
            setMessage(`${value.catalog.rows.length} source fields loaded. Source authority and completeness are not verified.`);
          } else if (mode === "export") {
            if (!(result.buffer instanceof ArrayBuffer) || !result.buffer.byteLength || result.buffer.byteLength > 5 * 1024 * 1024
              || result.sourceFingerprint !== input!.catalog.sourceFingerprint
              || result.filename !== `kurdlove-app-content-${language}-v1-${input!.catalog.sourceFingerprint.slice(0, 12)}.xlsx`) { fail(); return; }
            const url = URL.createObjectURL(new Blob([result.buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
            const link = document.createElement("a"); link.href = url; link.download = result.filename;
            document.body.appendChild(link);
            try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
            setMessage(`Download requested for ${language}. All source fields included; no database changes.`);
          } else {
            const value: AppContentWorkbookReview = result.review;
            if (!value || value.locale !== language || value.sourceFingerprint !== input!.catalog.sourceFingerprint
              || (value.valid && (!value.preview || !value.proposal || !/^[a-f0-9]{64}$/.test(value.fingerprint)))) { fail(); return; }
            setReview(value);
            setMessage(value.valid
              ? `${value.proposal!.changes.length} proposed translations; ${value.preview!.missing.length} missing. Not approved or saved.`
              : `${value.issueCount} validation issues. This workbook cannot be imported.`);
          }
          stop(); setBusy(null);
        } catch { fail(); }
      };
      worker.postMessage({ mode, locale: language, source: input?.source, buffer, filename: file?.name }, buffer ? [buffer] : []);
    } catch { fail(); }
  }

  const rows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return (savedView ? (savedView.preview as NonNullable<AppContentWorkbookReview["preview"]>).rows : review?.valid ? review.preview!.rows : loaded?.catalog.rows.map(row => ({ ...row, translation: null, status: "missing-translation" })) || [])
      .filter(row => (filter === "all" || (filter === "missing" ? row.translation === null : filter === "proposed" ? row.translation !== null : !row.active))
        && (!query || [row.source, row.translation, row.slug, row.area, row.id, row.column].some(text => text?.toLocaleLowerCase().includes(query))));
  }, [loaded, review, savedView, search, filter]);
  const records = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return (loaded?.source.blocks || []).filter(block => (filter !== "inactive" || !block.active)
      && (!query || [block.id, block.slug, block.area, block.title, block.body, block.cta_label].some(text => text?.toLocaleLowerCase().includes(query))));
  }, [loaded, search, filter]);
  const comments = useMemo(() => new Map(savedView ? savedView.comments.map(row => [row.id, row.comment]) : review?.valid ? review.comments.map(row => [row.id, row.text]) : []), [review, savedView]);
  const count = view === "fields" ? rows.length : records.length;
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);

  return <section className={styles.importReview} aria-label="App content translations" aria-busy={!!busy}>
    <h3>App content</h3>
    <p className={styles.reviewBoundary}>Source files are unverified snapshots. Draft storage requires a matching connection; approval and activation remain unavailable.</p>
    <div className={styles.exportActions}>
      <button type="button" onClick={() => sourceInput.current?.click()}><FileJson size={17} aria-hidden="true" />Choose source snapshot</button>
      <button type="button" disabled={!loaded || !!busy} onClick={() => void start("export")}><Download size={17} aria-hidden="true" />Export content Excel</button>
      <button type="button" disabled={!loaded} onClick={() => workbookInput.current?.click()}><FileCheck2 size={17} aria-hidden="true" />Check content Excel</button>
      {busy ? <button type="button" title="Cancel operation" aria-label="Cancel app-content operation" onClick={() => {
        stop(); setBusy(null); setMessage("Operation cancelled. Nothing was saved.");
      }}><X size={17} aria-hidden="true" /></button> : null}
      {loaded && !busy ? <button type="button" title="Clear source and preview" aria-label="Clear app-content source" onClick={() => {
        stop(); setLoaded(null); onSourceChange?.(null); setReview(null); setRestored(null); setPage(0); setMessage("Source and preview cleared. Stored drafts are unchanged.");
      }}><X size={17} aria-hidden="true" /></button> : null}
    </div>
    <input ref={sourceInput} type="file" className={styles.fileInput} accept=".json,application/json" aria-label="App-content source snapshot" tabIndex={-1}
      onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void start("source", file); }} />
    <input ref={workbookInput} type="file" className={styles.fileInput} accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="App-content translation workbook" tabIndex={-1}
      onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void start("review", file); }} />
    {message ? <p role="status">{message}</p> : null}
    {loaded ? <>
      <DatabaseTextDraftPanel context={draftContext} kind="app-content" proposal={review?.valid && (review.proposal?.changes.length || review.comments.length) ? review.proposal : null}
        comments={review?.valid ? review.comments : []} available={!busy} onRestore={value => {
          if (!value) { setRestored(null); return; }
          if (value.kind !== "app-content" || !draftContext) return;
          setRestored({ hash: draftContext.binding.base.mappingHash, value }); setReview(null); setPage(0); setSearch(""); setFilter("all");
          setMessage("Showing saved draft text. Import a workbook to propose changes.");
        }} />
      <dl className={styles.metadata}>
        <div><dt>Declared environment / project</dt><dd>{loaded.source.scope.environment} / {loaded.source.scope.project}</dd></div>
        <div><dt>Snapshot captured (UTC)</dt><dd>{loaded.source.capturedAt}</dd></div>
        <div><dt>Source records</dt><dd>{loaded.source.blocks.length} blocks / {loaded.catalog.omittedFields.length} blank or null fields</dd></div>
      </dl>
      <details><summary>Source identity and boundaries <ChevronDown size={16} aria-hidden="true" /></summary>
        <p className={styles.reviewBoundary}>File-supplied snapshot, not a verified live database. Original titles and button labels remain separate from proposals because they determine images and actions in the current app. Targets and image keys are source evidence only. No per-language database rows are created. Policy, legal and safety wording still requires human review.</p>
        <code>{loaded.catalog.sourceFingerprint}</code>
      </details>
      {review?.issues.length ? <div className={styles.reviewIssues} role="region" aria-label="App-content workbook issues"><h4>Workbook issues</h4><ul>
        {review.issues.map((issue, index) => <li key={index}><strong>{issue.sheet}{issue.row ? `, row ${issue.row}` : ""} / {issue.field}</strong><span>{issue.message}</span></li>)}
      </ul>{review.issueCount > review.issues.length ? <p>Showing {review.issues.length} of {review.issueCount} issues.</p> : null}</div> : null}
      <div className={styles.toolbar}>
        <label>View<select aria-label="App-content view" value={view} onChange={event => { setView(event.target.value); setFilter("all"); setPage(0); }}>
          <option value="fields">Text fields</option><option value="records">Source records</option>
        </select></label>
        <label className={styles.search}><Search size={17} aria-hidden="true" /><input type="search" aria-label="Search app-content translations" placeholder="Search text, area or ID" value={search}
          onChange={event => { setSearch(event.target.value); setPage(0); }} /></label>
        <label>Fields<select aria-label="App-content field filter" value={filter} onChange={event => { setFilter(event.target.value); setPage(0); }}>
          <option value="all">{view === "fields" ? "All fields" : "All records"}</option>
          {view === "fields" ? <><option value="missing">Missing translations</option><option value="proposed">Proposed translations</option></> : null}
          <option value="inactive">Inactive records</option>
        </select></label>
      </div>
      <div className={styles.resultbar}><span>{count} / {view === "fields" ? `${loaded.catalog.rows.length} fields` : `${loaded.source.blocks.length} records`}</span><div className={styles.pagination}>
        <button type="button" title="Previous fields" aria-label="Previous app-content fields" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={18} aria-hidden="true" /></button>
        <span>Page {currentPage + 1} / {pages}</span>
        <button type="button" title="Next fields" aria-label="Next app-content fields" disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}><ChevronRight size={18} aria-hidden="true" /></button>
      </div></div>
      {!count ? <p>{view === "fields" ? loaded.catalog.rows.length ? "No app-content fields match these filters." : "This snapshot has no app-content fields." : "No source records match these filters."}</p> : null}
      {view === "fields" ? rows.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map(row => <article className={styles.row} key={row.id} data-app-content-id={row.id}>
        <h4>{row.area} / {row.slug} / {row.column}{row.active ? "" : " / inactive"}</h4>
        <div className={styles.pair}><div><span className={styles.label}>English source</span><p className={styles.diffText} lang="en" dir="ltr" tabIndex={row.source.length > 300 ? 0 : undefined}>{row.source}</p></div>
          <div><span className={styles.label}>{row.translation === null ? "Missing translation" : "Unapproved proposal"}</span>
            {row.translation === null ? <p>No translation supplied.</p> : <p lang={locale} dir={locale === "ckb" ? "rtl" : "ltr"} className={`${styles.diffText} ${locale === "ckb" ? styles.sorani : ""}`}
              tabIndex={row.translation.length > 300 ? 0 : undefined}>{row.translation}</p>}
          </div></div>
        {comments.has(row.id) ? <div><span className={styles.label}>Translator comment</span><p className={styles.diffText} dir="auto" tabIndex={comments.get(row.id)!.length > 300 ? 0 : undefined}>{comments.get(row.id)}</p></div> : null}
        <details><summary>Field identity <ChevronDown size={16} aria-hidden="true" /></summary><dl>
          <div><dt>Table / record</dt><dd>{row.table} / <code>{row.recordId}</code></dd></div>
          <div><dt>Use</dt><dd>{row.use}</dd></div>
          <div><dt>Text ID</dt><dd><code>{row.id}</code></dd></div><div><dt>Source hash</dt><dd><code>{row.sourceHash}</code></dd></div>
        </dl></details>
      </article>) : records.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map(block => <article className={styles.row} key={block.id} data-app-content-record={block.id}>
        <h4>{block.area} / {block.slug}{block.active ? "" : " / inactive"}</h4>
        {(["title", "body", "cta_label"] as const).map(field => <div key={field}>
          <span className={styles.label}>Original {field}</span>
          <p className={styles.diffText} lang="en" dir="ltr" tabIndex={(block[field]?.length || 0) > 300 ? 0 : undefined}>
            {block[field] === null ? "No source text (null)" : block[field]?.trim() ? block[field] : "Blank source text"}
          </p>
        </div>)}
        <details><summary>Record identity and behavior <ChevronDown size={16} aria-hidden="true" /></summary><dl>
          <div><dt>Record ID</dt><dd><code>{block.id}</code></dd></div>
          <div><dt>Source locale / order</dt><dd>{block.locale} / {block.sort_order}</dd></div>
          <div><dt>Opaque CTA target (not executed)</dt><dd className={styles.diffText} tabIndex={(block.cta_target?.length || 0) > 300 ? 0 : undefined}><code>{JSON.stringify(block.cta_target)}</code></dd></div>
          <div><dt>Image key (not loaded)</dt><dd className={styles.diffText} tabIndex={(block.image_key?.length || 0) > 300 ? 0 : undefined}><code>{JSON.stringify(block.image_key)}</code></dd></div>
        </dl></details>
      </article>)}
    </> : null}
  </section>;
}

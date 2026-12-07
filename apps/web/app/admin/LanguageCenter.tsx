"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Languages, Search } from "lucide-react";
import snapshot from "./language-catalog.generated.json";
import { selectLanguageRows } from "./languageCatalog";
import LanguageExport from "./LanguageExport";
import WorkbookReviewPanel from "./WorkbookReviewPanel";
import LanguageReviewDetails from "./LanguageReviewDetails";
import DatabaseTextReviews from "./DatabaseTextReviews";
import { languageReviewIndex } from "./languageReviewMetadata";
import { openLanguageAdminConnection } from "./languageAdminDeployment";
import type { LanguageAdminClient } from "./languageAdminClient";
import styles from "./LanguageCenter.module.css";

export default function LanguageCenter() {
  const [client, setClient] = useState<LanguageAdminClient | null>(null);
  useEffect(() => { const connection = openLanguageAdminConnection(); setClient(connection); return () => connection?.close(); }, []);
  const [locale, setLocale] = useState("ckb");
  const [search, setSearch] = useState("");
  const [origin, setOrigin] = useState("all");
  const [contextFilter, setContextFilter] = useState("all");
  const [page, setPage] = useState(0);
  const language = snapshot.languages.find(item => item.code === locale)!;
  const selectedClient = client?.config.base.locale === language.locale ? client : null;
  const results = useMemo(() => selectLanguageRows(contextFilter === "all" ? snapshot.rows : snapshot.rows.filter(row =>
    contextFilter === "current" || contextFilter === "unlocated"
      ? languageReviewIndex.sourceAvailable && languageReviewIndex.hasCurrentOccurrence(row.id) === (contextFilter === "current")
      : languageReviewIndex.hasRecordedContext(row.id) === (contextFilter === "recorded")), search, origin, page), [search, origin, contextFilter, page]);
  const recorded = snapshot.recordedCoverage;
  return <section className={styles.root} aria-label="Language center">
    <header className={styles.header}><div><h2><Languages size={22} aria-hidden="true" />Languages</h2><p>Bundled catalog · source app {snapshot.sourceAppVersion}</p></div>
      <label>Preview language<select aria-label="Preview language" value={locale} onChange={event => setLocale(event.target.value)}>{snapshot.languages.map(item => <option key={item.code} value={item.code}>{item.name} ({item.code})</option>)}</select></label>
    </header>
    <dl className={styles.metadata}>
      <div><dt>Native name</dt><dd lang={language.code} dir={language.direction} className={locale === "ckb" ? styles.sorani : undefined}>{language.nativeName}</dd></div>
      <div><dt>Locale / direction</dt><dd>{language.locale} / {language.direction.toUpperCase()}</dd></div>
      <div><dt>Fallback</dt><dd>{language.fallback || "Source language"}</dd></div>
      <div><dt>Font</dt><dd>{language.font}</dd></div>
      <div><dt>Delivery / drafts</dt><dd>{selectedClient ? "Bundled catalog / saved draft connection configured" : "Bundled in app / server connection not activated"}</dd></div>
      <div><dt>Downloaded pack compatibility</dt><dd>Implemented locally; no approved package active</dd></div>
    </dl>
    <LanguageExport key={locale} locale={locale} />
    <WorkbookReviewPanel key={`review-${locale}`} locale={locale} client={selectedClient} />
    <DatabaseTextReviews locale={locale} />
    <div className={styles.notice}><strong>Human review: separate acceptance</strong><p>Dictionary entries are not proof of correct translation, device rendering or font licensing. H05 and T04 remain separate acceptance steps.</p></div>
    <details className={styles.coverage}><summary>Recorded app coverage and scope <ChevronDown size={17} aria-hidden="true" /></summary>
      <dl className={styles.metrics}>
        <div><dt>Static manual texts</dt><dd>{recorded.activeSourcesTranslatedManually}</dd></div>
        <div><dt>Reused texts to review</dt><dd>{recorded.activeSourcesReused}</dd></div>
        <div><dt>Dynamic expressions</dt><dd>{recorded.activeSourcesTranslatedDynamically}</dd></div>
        <div><dt>Recorded missing</dt><dd>{recorded.activeSourcesMissing}</dd></div>
      </dl>
      <p>{recorded.activeUserVisibleSources} user-facing sources in the existing coverage report. This is not a fresh full scan. Dynamic expressions are code-driven, not editable translation rows. The dictionary below can also contain unused entries.</p>
      <ul className={styles.boundaries}>
        <li><strong>UI and bundled labels</strong><span>Exact runtime dictionaries below. Shared source text uses one runtime value; screen-context separation needs explicit mapping.</span></li>
        <li><strong>Live categories and content</strong><span>Existing Master Data editors are unchanged. This dictionary does not certify current remote rows or include private user content.</span></li>
        <li><strong>Email, native and store copy</strong><span>Provider preview text and resource drafts are included in Excel. Provider delivery, native builds and store publication still require separate review.</span></li>
        <li><strong>Excel and activation</strong><span>Excel and draft review controls are implemented locally. The approved server connection and live acceptance remain pending. Live content and provider templates still need mapping. No remote language was changed.</span></li>
      </ul>
    </details>
    <div className={styles.toolbar}>
      <label className={styles.search}><Search size={17} aria-hidden="true" /><input type="search" aria-label="Search language catalog" placeholder="Search source, translation or ID" value={search} onChange={event => { setSearch(event.target.value); setPage(0); }} /></label>
      <label>Source<select aria-label="Catalog source" value={origin} onChange={event => { setOrigin(event.target.value); setPage(0); }}><option value="all">All dictionary entries</option><option value="manual">Manual dictionary</option><option value="legacy">Retained legacy dictionary</option></select></label>
      <label>Recorded context<select aria-label="Recorded context" value={contextFilter} disabled={!languageReviewIndex.available} onChange={event => { setContextFilter(event.target.value); setPage(0); }}><option value="all">All entries</option><option value="recorded">With recorded locations</option><option value="missing">Without recorded locations</option><option value="current" disabled={!languageReviewIndex.sourceAvailable}>Found in current source inventory</option><option value="unlocated" disabled={!languageReviewIndex.sourceAvailable}>Not found in current source inventory</option></select></label>
    </div>
    <div className={styles.resultbar}><span role="status">{results.total} / {snapshot.rows.length} exact entries</span><div className={styles.pagination}>
      <button type="button" title="Previous page" aria-label="Previous catalog page" disabled={results.page === 0} onClick={() => setPage(results.page - 1)}><ChevronLeft size={18} aria-hidden="true" /></button>
      <span>Page {results.page + 1} / {results.pages}</span>
      <button type="button" title="Next page" aria-label="Next catalog page" disabled={results.page + 1 >= results.pages} onClick={() => setPage(results.page + 1)}><ChevronRight size={18} aria-hidden="true" /></button>
    </div></div>
    <div className={styles.rows}>{results.rows.map(row => <article className={styles.row} key={row.id} data-language-id={row.id}>
      <div className={styles.pair}><div><span className={styles.label}>English source</span><p lang="en" dir="ltr">{row.source}</p></div>
        <div><span className={styles.label}>{language.name}</span><p lang={language.code} dir={language.direction} className={locale === "ckb" ? styles.sorani : undefined}>{locale === "ckb" ? row.translation : row.source}</p></div></div>
      <details><summary>Source details <ChevronDown size={15} aria-hidden="true" /></summary><dl>
        <div><dt>Stable runtime ID</dt><dd><code>{row.id}</code></dd></div><div><dt>Source hash</dt><dd><code>{row.sourceHash}</code></dd></div>
        <div><dt>Dictionary origin</dt><dd>{row.origin} / <code>{row.file}</code></dd></div>
        <div><dt>Named parameters</dt><dd>{row.parameters.length ? row.parameters.join(", ") : "None"}</dd></div>
      </dl></details>
      <LanguageReviewDetails key={row.id} id={row.id} source={row.source} />
    </article>)}</div>
    {!results.rows.length ? <p>No catalog entries match these filters.</p> : null}
    <footer>Catalog schema {snapshot.schemaVersion} · Source fingerprint <code>{snapshot.sourceHash.slice(0, 16)}</code> · {selectedClient ? "Server actions require explicit confirmation" : "No remote draft or activation"}</footer>
  </section>;
}

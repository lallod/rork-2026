"use client";

import { useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { languageReviewIndex } from "./languageReviewMetadata";
import { lengthRuleLabel, pluralRuleLabel } from "./languageTextRules";
import styles from "./LanguageCenter.module.css";

const sourceStatuses: Record<string, string> = { "found-in-recorded-file": "Found in this file; use current lines below",
  "not-found-in-recorded-file": "Not found in this file's parsed text values", missing: "File missing", unsupported: "File type not parsed",
  "not-in-inventory": "File outside this source inventory" };
const syntaxLabels: Record<string, string> = { "jsx-text": "JSX text", "literal-value": "Literal value",
  "json-string-value": "JSON configuration value",
  "template-expression": "Template expression", "jsx-composite": "JSX composite",
  "registered-literal": "Literal value in dynamic registry", "registered-jsx-text": "JSX text in dynamic registry" };
const matchLabels: Record<string, string> = { exact: "exact text", "unique-whitespace-normalized": "unique whitespace-normalized text",
  "literal-whitespace-normalized": "literal spacing normalized; code unchanged",
  "documented-source-correction": "documented historical correction; exact current expression" };

export default function LanguageReviewDetails({ id, source }: { id: string; source: string }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [sourcePage, setSourcePage] = useState(0);
  const entry = languageReviewIndex.get(id, source);
  const count = entry?.contexts.length || 0;
  const pages = Math.max(1, Math.ceil(count / 6));
  const sourceCount = entry?.currentOccurrences.length || 0;
  const summary = !entry ? "Source unavailable" : entry.kind === "dynamic"
    ? entry.sourceCheckAvailable ? `${sourceCount} current occurrence${sourceCount === 1 ? "" : "s"}` : "Source check unavailable"
    : `${count} recorded location${count === 1 ? "" : "s"}`;
  return <details className={styles.reviewDetails} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Review details <span>{summary}</span><ChevronDown size={15} aria-hidden="true" /></summary>
    {open ? entry ? <>
      <dl>
        <div><dt>Parameter rule</dt><dd>{entry.parameters === null ? "Adapter / template rule required" : entry.parameters.length
          ? entry.parameters.map((parameter, index) => <code key={`${parameter}-${index}`} className={styles.parameter} dir="ltr">{parameter}</code>) : "No named parameters"}</dd></div>
        <div><dt>Length rule</dt><dd>{lengthRuleLabel(entry.rules)}</dd></div>
        <div><dt>Plural phrasing</dt><dd>{pluralRuleLabel(entry.rules)}</dd></div>
        <div><dt>Storage limit</dt><dd>{entry.storageLimit.toLocaleString("en-US")} UTF-16 units; not a screen limit</dd></div>
        <div><dt>Review classification</dt><dd>Unclassified; approval blocked</dd></div>
        <div><dt>Required specialist review</dt><dd>{entry.rules.requiredReview.join(", ")}{entry.rules.basis === "located-critical-context" ? " (conservative source-area rule)" : ""}</dd></div>
        <div><dt>Delivery</dt><dd>{entry.delivery}</dd></div>
        <div><dt>Human approval</dt><dd>Not recorded</dd></div>
      </dl>
      {entry.kind === "runtime" ? count ? <>
        <div className={styles.contextHeader}><h5>Recorded locations</h5><span>Historical lines; not current display proof</span></div>
        <ol className={styles.contextList} start={page * 6 + 1}>{entry.contexts.slice(page * 6, page * 6 + 6).map(context => <li key={context.id}>
          <div><strong>{context.namespace}</strong><span>{context.surface}</span></div>
          <code dir="ltr">{context.file}</code>
          <p>Recorded lines: <bdi>{context.lines || "Not recorded"}</bdi>; {context.context || "No property recorded"}</p>
          <p>{context.match === "exact" ? "Exact source match" : "Whitespace-normalized source match"}; Context <code dir="ltr">{context.id}</code></p>
          <p>{sourceStatuses[entry.recordedSourceStatus[context.id]] || "Source check unavailable"}</p>
        </li>)}</ol>
        {pages > 1 ? <div className={styles.contextPages}><span role="status">Locations {page * 6 + 1}-{Math.min((page + 1) * 6, count)} of {count}</span><div className={styles.pagination}>
          <button type="button" title="Previous recorded locations" aria-label="Previous recorded locations" disabled={page === 0} onClick={() => setPage(value => value - 1)}><ChevronLeft size={18} aria-hidden="true" /></button>
          <button type="button" title="Next recorded locations" aria-label="Next recorded locations" disabled={page + 1 >= pages} onClick={() => setPage(value => value + 1)}><ChevronRight size={18} aria-hidden="true" /></button>
        </div></div> : null}
      </> : <p className={styles.contextWarning}>No recorded location for this dictionary entry. It may be unused or missing from the inventory; it is not approved for a specific screen.</p>
        : <><h5>Recorded source</h5>{entry.sourceFiles.map(file => <p key={file}><code dir="ltr">{file}</code></p>)}<p className={styles.contextWarning}>Review material only; no runtime override.</p></>}
      {entry.sourceCorrection ? <section aria-label="Historical source correction">
        <h5>Historical source correction</h5>
        <p>The recorded expression was truncated. Its original text and ID are retained; the full current expression is matched exactly in the recorded file.</p>
        <dl>
          <div><dt>Original recorded expression</dt><dd><code dir="ltr">{entry.source}</code></dd></div>
          <div><dt>Current expression</dt><dd><code dir="ltr">{entry.sourceCorrection.currentSource}</code></dd></div>
        </dl>
        <p className={styles.contextFingerprint}>Correction <code dir="ltr">{entry.sourceCorrection.id}</code></p>
        <p className={styles.contextWarning}>Source evidence only. Variable content, runtime translation and human approval remain separate.</p>
      </section> : null}
      {entry.kind !== "resource" ? <section aria-label="Current source occurrences">
        <div className={styles.contextHeader}><h5>Current source occurrences</h5><span>{entry.sourceCheckAvailable ? `${sourceCount} found` : "Source check unavailable"}</span></div>
        <p>{entry.kind === "dynamic" ? "Recorded files only. Located text still needs runtime mapping / adapter and parameter/plural review; no code is executed."
          : "Build-bound check of inventoried files only. A literal occurrence does not prove that a screen uses or translates it."}</p>
        {entry.sourceCheckAvailable ? sourceCount ? <>
          <ul className={styles.contextList}>{entry.currentOccurrences.slice(sourcePage * 6, sourcePage * 6 + 6).map(occurrence => <li key={occurrence.id}>
            <code dir="ltr">{occurrence.file}</code>
            <p>Current line {occurrence.line}, column {occurrence.column}; {syntaxLabels[occurrence.kind]}; {matchLabels[occurrence.match]}</p>
            {occurrence.jsonPointer !== undefined ? <><p>JSON field: <code dir="ltr">{occurrence.jsonPointer}</code></p>
              <p className={styles.contextWarning}>Configuration source only. Native permissions need localized build resources and device verification; dictionary translation does not change system dialogs.</p></> : null}
            {occurrence.render ? <p>Explicit maximum: {occurrence.render.maxLines} rendered lines{occurrence.render.ellipsizeMode ? `; overflow: ${occurrence.render.ellipsizeMode}` : ""}. No character cap inferred.</p> : null}
            {occurrence.quantityBranch ? <p>Quantity branch at line {occurrence.quantityBranch.line}; review both variants.</p> : null}
            <p className={styles.contextFingerprint}>File <code dir="ltr">{occurrence.fileHash}</code></p>
          </li>)}</ul>
          {sourceCount > 6 ? <div className={styles.contextPages}><span role="status">Source occurrences {sourcePage * 6 + 1}-{Math.min(sourcePage * 6 + 6, sourceCount)} of {sourceCount}</span><div className={styles.pagination}>
            <button type="button" title="Previous source occurrences" aria-label="Previous source occurrences" disabled={sourcePage === 0} onClick={() => setSourcePage(value => value - 1)}><ChevronLeft size={18} aria-hidden="true" /></button>
            <button type="button" title="Next source occurrences" aria-label="Next source occurrences" disabled={(sourcePage + 1) * 6 >= sourceCount} onClick={() => setSourcePage(value => value + 1)}><ChevronRight size={18} aria-hidden="true" /></button>
          </div></div> : null}
        </> : <p className={styles.contextWarning}>{entry.kind === "dynamic" ? "No matching supported source found in its recorded files. Changed or incomplete records, aliases and other syntax remain unresolved; this is not proof of unused text."
          : "No exact or unique whitespace-normalized text value found in the parsed inventory. Not proof that this entry is unused; aliases, expressions and other files are not resolved."}</p>
          : <p className={styles.contextWarning}>Current source evidence is unavailable or belongs to a different catalog. Recorded locations remain historical.</p>}
      </section> : null}
      <p className={styles.contextFingerprint}>Source <code dir="ltr">{entry.sourceHash}</code></p>
    </> : <p role="alert">The text and source mapping do not match. Context and review status are unavailable.</p> : null}
  </details>;
}

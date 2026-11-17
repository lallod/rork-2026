"use client";

import { useEffect, useRef, useState } from "react";
import { ClipboardCheck, RefreshCw, Save, RotateCcw, ChevronDown } from "lucide-react";
import type { getSupabaseClient } from "../../lib/supabase/client";
import { integrationCatalog } from "./integrationCatalog";
import { createIntegrationAssuranceClient } from "./integrationAssuranceClient";
import { assuranceScopeForUrl, createAssuranceEditor, emptyAssuranceEditor } from "./integrationAssuranceEditor";
import type { AssuranceDetails, IntegrationId } from "../../../../packages/shared/src/integrationAssurance";
import styles from "./IntegrationOverview.module.css";

type Props = { client: ReturnType<typeof getSupabaseClient>; adminRole: string; adminUserId: string };
const utc = (value: string) => `${value.replace("T", " ").replace(/\.\d{3}Z$|Z$/, "")} UTC`;

export default function IntegrationAssurance(props: Props) {
  const scope = assuranceScopeForUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
  if (!scope) return <p role="status">Integration records require a recognized project and environment.</p>;
  return <AssuranceEditor key={`${scope.projectRef}:${props.adminUserId}:${props.adminRole}`} {...props} />;
}

function AssuranceEditor({ client, adminRole, adminUserId }: Props) {
  const [state, setState] = useState(emptyAssuranceEditor);
  const engine = useRef<ReturnType<typeof createAssuranceEditor> | null>(null);
  const scope = assuranceScopeForUrl(process.env.NEXT_PUBLIC_SUPABASE_URL)!;
  const canWrite = adminRole === "super_admin";
  useEffect(() => {
    const target = assuranceScopeForUrl(process.env.NEXT_PUBLIC_SUPABASE_URL)!;
    const editor = createAssuranceEditor(createIntegrationAssuranceClient(client, target), canWrite, setState);
    engine.current = editor;
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (session?.user && session.user.id !== adminUserId)) {
        editor.close();
        setState({ ...emptyAssuranceEditor(), error: "Admin session changed. Reopen this page after signing in." });
      }
    });
    void editor.reload();
    return () => { data.subscription.unsubscribe(); editor.close(); if (engine.current === editor) engine.current = null; };
  }, [client, canWrite, adminUserId]);
  useEffect(() => {
    if (!state.dirty && !state.busy && !state.unconfirmed) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state.dirty, state.busy, state.unconfirmed]);
  const locked = !canWrite || !state.snapshot || state.busy || state.unconfirmed || state.needsReload || state.conflict;
  const detailsChanged = JSON.stringify(state.details) !== JSON.stringify(state.snapshot?.details);
  const testChanged = state.test.outcome !== "" || state.test.testedAt !== "" || state.test.candidateHash !== "" || state.test.evidencePath !== "" || state.test.evidenceHash !== "" || state.test.kind !== "connection";
  function detail<K extends keyof AssuranceDetails>(key: K, value: AssuranceDetails[K]) {
    engine.current?.setDetails({ ...state.details, [key]: value, ...(key === "expiryState" && value !== "date" ? { expiresOn: null } : {}) });
  }
  return <section className={`${styles.root} ${styles.assurance}`} aria-label="Integration records" aria-busy={state.busy}>
    <header><div><h2>Integration records</h2><p><strong>{scope.environment === "staging" ? "Staging" : "Production"}</strong> <code>{scope.projectRef}</code></p></div><ClipboardCheck size={22} aria-hidden="true" /></header>
    <p className={styles.notice}>Operator-recorded references only. Saving a record does not test a connection, verify an evidence file or activate a feature. No passwords or secret keys.</p>
    <div className={styles.recordToolbar}>
      <label>Integration<select aria-label="Integration record" value={state.integrationId} disabled={state.busy || state.dirty || state.unconfirmed} onChange={event => void engine.current?.reload(true, event.target.value as IntegrationId)}>{integrationCatalog.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      <button type="button" className={styles.action} disabled={state.busy || state.dirty || state.unconfirmed} onClick={() => void engine.current?.reload()}><RefreshCw size={16} aria-hidden="true" />Reload record</button>
    </div>
    {!canWrite ? <p role="status">Read-only. Only a super admin can record changes.</p> : null}
    {state.busy ? <p role="status">Working on integration records...</p> : null}
    {state.message ? <p role="status">{state.message}</p> : null}
    {state.error ? <p role="alert" className={styles.recordError}>{state.error}</p> : null}
    {state.unconfirmed ? <button type="button" className={styles.action} disabled={state.busy} onClick={() => void engine.current?.retry()}><RefreshCw size={16} aria-hidden="true" />Retry save confirmation</button> : null}
    {state.snapshot ? <p className={styles.notice}>Loaded revision {state.snapshot.revision}{state.snapshot.updatedAt ? `, ${utc(state.snapshot.updatedAt)}` : ", no recorded changes"}. {state.dirty ? "Unsaved draft." : ""}</p> : null}
    <form onSubmit={event => { event.preventDefault(); void engine.current?.save("set_details"); }}>
      <fieldset disabled={locked || testChanged} className={styles.recordFields}><legend>Responsibility and expiry</legend>
        <label>Named owner<input autoComplete="off" dir="auto" maxLength={80} value={state.details.ownerName ?? ""} onChange={event => detail("ownerName", event.target.value || null)} /></label>
        <label>Expiry status<select aria-label="Expiry status" value={state.details.expiryState} onChange={event => detail("expiryState", event.target.value as AssuranceDetails["expiryState"])}><option value="unknown">Unknown</option><option value="not_applicable">Not applicable</option><option value="date">Known date</option></select></label>
        {state.details.expiryState === "date" ? <label>Expiry date<input type="date" min="2000-01-01" max="2099-12-31" required value={state.details.expiresOn ?? ""} onChange={event => detail("expiresOn", event.target.value || null)} /></label> : null}
        <div className={styles.recordActions}><button className={styles.action} type="submit" disabled={!detailsChanged || testChanged}><Save size={16} aria-hidden="true" />Save owner and expiry</button></div>
      </fieldset>
    </form>
    <details className={styles.recordTest}><summary><ClipboardCheck size={17} aria-hidden="true" />Record a completed test</summary>
      <form onSubmit={event => { event.preventDefault(); void engine.current?.save("record_test"); }}><fieldset disabled={locked || detailsChanged} className={styles.recordFields}><legend>Test reference</legend>
        <label>Test type<select aria-label="Test type" value={state.test.kind} onChange={event => engine.current?.setTest({ ...state.test, kind: event.target.value as "connection" | "end_to_end" })}><option value="connection">Connection</option><option value="end_to_end">Complete flow</option></select></label>
        <label>Outcome<select aria-label="Outcome" required value={state.test.outcome} onChange={event => engine.current?.setTest({ ...state.test, outcome: event.target.value as typeof state.test.outcome })}><option value="">Select outcome</option><option value="passed">Passed</option><option value="failed">Failed</option><option value="blocked">Blocked</option></select></label>
        <label>Test date and time (UTC)<input type="datetime-local" step="1" required value={state.test.testedAt} onChange={event => engine.current?.setTest({ ...state.test, testedAt: event.target.value })} /></label>
        <label>Candidate SHA-256<input autoComplete="off" spellCheck={false} dir="ltr" required maxLength={64} pattern="[a-f0-9]{64}" value={state.test.candidateHash} onChange={event => engine.current?.setTest({ ...state.test, candidateHash: event.target.value })} /></label>
        <label>Evidence path<input autoComplete="off" spellCheck={false} dir="ltr" required maxLength={240} placeholder="docs/verification/.../result.json" value={state.test.evidencePath} onChange={event => engine.current?.setTest({ ...state.test, evidencePath: event.target.value })} /></label>
        <label>Evidence SHA-256<input autoComplete="off" spellCheck={false} dir="ltr" required maxLength={64} pattern="[a-f0-9]{64}" value={state.test.evidenceHash} onChange={event => engine.current?.setTest({ ...state.test, evidenceHash: event.target.value })} /></label>
        <div className={styles.recordActions}><button className={styles.action} type="submit" disabled={detailsChanged}><Save size={16} aria-hidden="true" />Record test reference</button></div>
      </fieldset></form>
    </details>
    {(state.dirty || state.conflict) && !state.unconfirmed ? <button type="button" className={styles.action} disabled={state.busy} onClick={() => void engine.current?.reload(true)}><RotateCcw size={16} aria-hidden="true" />Discard draft and reload</button> : null}
    <h3>Recorded history</h3>
    {!state.snapshot ? <p>History unavailable. No successful test is assumed.</p> : !state.snapshot.history.length ? <p>No recorded changes or tests.</p> : <ol className={styles.recordHistory}>{state.snapshot.history.map(entry => <li key={entry.revision}>
      <strong>{entry.action === "set_details" ? "Owner and expiry updated" : `${entry.data.kind === "connection" ? "Connection" : "Complete flow"}: ${entry.data.outcome}`}</strong>
      <p>Revision {entry.revision} | Recorded {utc(entry.recordedAt)}</p>
      {entry.action === "set_details" ? <p><bdi>{entry.data.ownerName || "Owner not recorded"}</bdi> | Expiry: {entry.data.expiresOn || entry.data.expiryState.replace("_", " ")}</p> : <>
        <p>Tested {utc(entry.data.testedAt)} | Operator reference, not automatically verified</p>
        <details><summary>Evidence details</summary><dl><dt>Candidate SHA-256</dt><dd><code dir="ltr">{entry.data.candidateHash}</code></dd><dt>Evidence path</dt><dd><code dir="ltr">{entry.data.evidencePath}</code></dd><dt>Evidence SHA-256</dt><dd><code dir="ltr">{entry.data.evidenceHash}</code></dd></dl></details>
      </>}
    </li>)}</ol>}
    {state.snapshot?.nextBeforeRevision ? <button type="button" className={styles.action} disabled={state.busy || state.unconfirmed || state.conflict || state.needsReload} onClick={() => void engine.current?.older()}><ChevronDown size={16} aria-hidden="true" />Load older records</button> : null}
  </section>;
}

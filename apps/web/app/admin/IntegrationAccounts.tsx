"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRightLeft, ChevronDown, ExternalLink, Plus, RefreshCw, RotateCcw, Save, Search, Trash2 } from "lucide-react";
import type { getSupabaseClient } from "../../lib/supabase/client";
import { accountProviders, accountStatuses, loginMethods, linkKinds, readIntegrationAccount, type IntegrationAccount, type AccountLink } from "../../../../packages/shared/src/integrationAccounts";
import { assuranceScopeForUrl } from "./integrationAssuranceEditor";
import { createAccountClient, createAccountEditor, emptyAccountEditor } from "./integrationAccountsEditor";
import { integrationCatalog } from "./integrationCatalog";
import styles from "./IntegrationAccounts.module.css";

type Props = { client: ReturnType<typeof getSupabaseClient>; adminRole: string; adminUserId: string };
const label = (value: string) => value.replaceAll("_", " ");
const guideIds: Record<string, string> = { supabase: "supabase", cloudflare: "hosting", expo: "builds", google: "google", firebase: "push",
  apple: "apple", appstore: "apple", play: "payments", revenuecat: "payments", sentry: "monitoring", email: "email" };
const textFields = [
  ["name", "Record name", 100], ["project", "Project / organization", 100], ["accountEmail", "Account email", 254],
  ["username", "Account username", 100], ["role", "Provider role", 80], ["ownerName", "Operational owner", 80],
  ["purpose", "Connected app functions", 240], ["secretStoreRef", "Secure store reference (not the credential)", 120],
  ["evidencePath", "Evidence path", 240],
] as const;

export default function IntegrationAccounts(props: Props) {
  if (props.adminRole !== "super_admin") return null;
  const scope = assuranceScopeForUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
  if (!scope) return <p role="status">Account records require a recognized project and environment.</p>;
  return <AccountRegister key={`${scope.projectRef}:${props.adminUserId}:${props.adminRole}`} {...props} />;
}

function AccountRegister({ client, adminUserId }: Props) {
  const [state, setState] = useState(emptyAccountEditor);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const engine = useRef<ReturnType<typeof createAccountEditor> | null>(null);
  const scope = assuranceScopeForUrl(process.env.NEXT_PUBLIC_SUPABASE_URL)!;
  useEffect(() => {
    const target = assuranceScopeForUrl(process.env.NEXT_PUBLIC_SUPABASE_URL)!;
    const editor = createAccountEditor(createAccountClient(client, target), setState);
    engine.current = editor;
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (session?.user && session.user.id !== adminUserId)) {
        editor.close(); setState({ ...emptyAccountEditor(), error: "Admin session changed. Reopen after signing in." });
      }
    });
    void editor.load();
    return () => { data.subscription.unsubscribe(); editor.close(); if (engine.current === editor) engine.current = null; };
  }, [client, adminUserId]);
  useEffect(() => {
    if (!state.dirty && !state.busy && !state.unconfirmed) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state.dirty, state.busy, state.unconfirmed]);
  const rows = useMemo(() => (state.snapshot?.records || []).filter(row => (status === "all" || row.status === status)
    && [row.name, accountProviders[row.provider], row.project, row.accountEmail, row.username, row.ownerName].join(" ").toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())), [state.snapshot, status, search]);
  const locked = state.busy || state.unconfirmed || state.needsReload || !state.snapshot;
  const draft = state.draft;
  const invalid = useMemo(() => {
    if (!draft) return false;
    try { readIntegrationAccount(draft, scope); return false; } catch { return true; }
  }, [draft, scope.projectRef, scope.environment]);
  const guide = draft && integrationCatalog.find(item => item.id === guideIds[draft.provider]);
  const savedRecord = state.snapshot?.records.find(row => row.id === draft?.id);
  const portal = savedRecord?.links.find(link => link.kind === "portal" || link.kind === "project");
  function edit<K extends keyof IntegrationAccount>(key: K, value: IntegrationAccount[K]) {
    if (draft) engine.current?.edit({ ...draft, [key]: value });
  }
  function editLink(index: number, patch: Partial<AccountLink>) {
    if (draft) edit("links", draft.links.map((link, i) => i === index ? { ...link, ...patch } : link));
  }
  return <section className={styles.root} aria-label="Integration accounts" aria-busy={state.busy}>
    <header className={styles.header}><div><h2>Integration accounts</h2><p>{scope.environment === "staging" ? "Staging" : "Production"} <code>{scope.projectRef}</code></p></div>
      <div className={styles.actions}>
        <button type="button" title="Reload account records" aria-label="Reload account records" disabled={state.busy || state.dirty || state.unconfirmed} onClick={() => void engine.current?.load()}><RefreshCw size={18} /></button>
        <button type="button" disabled={locked || state.dirty || (state.snapshot?.records.length ?? 0) >= 100} onClick={() => engine.current?.select(null)}><Plus size={18} />Add account</button>
      </div></header>
    {state.busy ? <p role="status">Loading or saving account records...</p> : null}
    {state.error ? <p role="alert" className={styles.error}>{state.error}</p> : null}
    {state.message ? <p role="status">{state.message}</p> : null}
    <div className={styles.toolbar}>
      <label className={styles.search}><Search size={18} aria-hidden="true" /><input aria-label="Search account records" type="search" placeholder="Provider, project or account" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <label>Status<select aria-label="Filter account status" value={status} onChange={event => setStatus(event.target.value)}><option value="all">All statuses</option>{accountStatuses.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label>
    </div>
    {state.snapshot ? <>
      <div className={styles.tableWrap}><table><caption className={styles.caption}>Account records, revision {state.snapshot.revision}</caption>
        <thead><tr><th>Provider / project</th><th>Account</th><th>Status / confirmed</th><th>Links</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id} aria-selected={draft?.id === row.id}>
          <td data-label="Provider / project"><button type="button" className={styles.rowButton} disabled={locked || state.dirty} onClick={() => engine.current?.select(row.id)}>{row.name}</button><span>{accountProviders[row.provider]}{row.project ? ` / ${row.project}` : ""}</span></td>
          <td data-label="Account"><bdi>{row.accountEmail || row.username || (row.loginMethod === "no_account" ? "No account required" : "Not confirmed")}</bdi><span>{row.role || "Role not confirmed"}</span></td>
          <td data-label="Status / confirmed"><span className={styles.status}>{label(row.status)}</span><span>{row.verifiedOn || "Not confirmed"}</span></td>
          <td data-label="Links"><div className={styles.links}>{row.links.map(link => <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer" title={link.url}>{label(link.kind)}<ExternalLink size={14} aria-hidden="true" /></a>)}</div></td>
        </tr>)}</tbody></table></div>
      {!rows.length ? <p>{state.snapshot.records.length ? "No matching accounts." : "No account details recorded."}</p> : null}
    </> : null}
    {draft ? <form className={styles.editor} aria-label="Account details" onSubmit={event => { event.preventDefault(); void engine.current?.save(); }}>
      <h3>{savedRecord ? "Edit account details" : "New account record"}</h3>
      <p>Metadata only. Provider ownership and credentials are not changed by saving this record.</p>
      <fieldset disabled={locked}><legend>Identity and responsibility</legend><div className={styles.fields}>
        <label>Provider<select aria-label="Provider" value={draft.provider} onChange={event => edit("provider", event.target.value as IntegrationAccount["provider"])}>{Object.entries(accountProviders).map(([key, name]) => <option value={key} key={key}>{name}</option>)}</select></label>
        <label>Account status<select aria-label="Account status" value={draft.status} onChange={event => edit("status", event.target.value as IntegrationAccount["status"])}>{accountStatuses.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label>
        {textFields.map(([key, name, max]) => <label key={key}>{name}<input autoComplete="off" type={key === "accountEmail" ? "email" : "text"} dir={key === "accountEmail" || key === "evidencePath" ? "ltr" : "auto"} required={key === "name"} maxLength={max} value={draft[key] || ""} onChange={event => edit(key, key === "name" ? event.target.value : event.target.value || null)} /></label>)}
        <label>Sign-in method<select aria-label="Sign-in method" value={draft.loginMethod} onChange={event => edit("loginMethod", event.target.value as IntegrationAccount["loginMethod"])}>{loginMethods.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label>
        <label>Last identity confirmation<input type="date" min="2000-01-01" max="2099-12-31" value={draft.verifiedOn || ""} onChange={event => edit("verifiedOn", event.target.value || null)} /></label>
        <label>Expiry status<select aria-label="Expiry status" value={draft.expiryState} onChange={event => engine.current?.edit({ ...draft, expiryState: event.target.value as IntegrationAccount["expiryState"], expiresOn: event.target.value === "date" ? draft.expiresOn : null })}><option value="unknown">Unknown</option><option value="not_applicable">Not applicable</option><option value="date">Known date</option></select></label>
        {draft.expiryState === "date" ? <label>Expiry date<input type="date" min="2000-01-01" max="2099-12-31" required value={draft.expiresOn || ""} onChange={event => edit("expiresOn", event.target.value || null)} /></label> : null}
      </div></fieldset>
      <fieldset disabled={locked}><legend>Provider and application URLs</legend>
        {draft.links.map((link, index) => <div className={styles.linkEditor} key={index}>
          <label>Link type {index + 1}<select aria-label={`Link type ${index + 1}`} value={link.kind} onChange={event => editLink(index, { kind: event.target.value as AccountLink["kind"] })}>{linkKinds.map(value => <option value={value} key={value}>{label(value)}</option>)}</select></label>
          <label>URL {index + 1}<input type="url" dir="ltr" required autoComplete="off" maxLength={500} value={link.url} onChange={event => editLink(index, { url: event.target.value })} /></label>
          <button type="button" aria-label={`Remove URL ${index + 1}`} title="Remove URL" onClick={() => edit("links", draft.links.filter((_, i) => i !== index))}><Trash2 size={18} /></button>
        </div>)}
        <button type="button" disabled={draft.links.length >= 12} onClick={() => edit("links", [...draft.links, { kind: "portal", url: "" }])}><Plus size={18} />Add URL</button>
      </fieldset>
      {state.dirty && invalid ? <p role="alert">Check required fields, email, dates and approved provider URLs. Private URLs and credentials are not accepted.</p> : null}
      <div className={styles.actions}>
        <button type="submit" disabled={locked || !state.dirty || invalid}><Save size={18} />Save account details</button>
        <button type="button" disabled={state.busy || state.unconfirmed} onClick={() => void engine.current?.load(true)}><RotateCcw size={18} />Discard and reload</button>
      </div>
      {state.unconfirmed ? <button type="button" disabled={state.busy} onClick={() => void engine.current?.retry()}><RefreshCw size={18} />Retry save confirmation</button> : null}
      <details className={styles.transfer}><summary><ArrowRightLeft size={18} />Account transfer</summary>
        <p>Changing these fields does not transfer the external account. Provider MFA and existing access must remain in place.</p>
        <ol><li>{guide?.handover.identity || "Confirm the exact provider account, project and environment."}</li>
          <li>{guide?.handover.prepare || "Confirm authorized access to the receiving account and the provider's transfer requirements."}</li>
          <li>{guide?.handover.change || "Complete the provider's supported transfer procedure. Do not create a replacement project as a shortcut."}</li>
          <li>{guide?.handover.recovery || "Keep the current working access until affected connections and recovery are verified."}</li>
          <li>Record the confirmed account details and evidence after the provider operation.</li></ol>
        {portal ? <a className={styles.portal} href={portal.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={18} />Open saved provider portal</a> : <p>No saved provider portal.</p>}
      </details>
    </form> : null}
    {state.snapshot ? <details className={styles.history}><summary>Account change history</summary>
      {!state.snapshot.history.length ? <p>No changes recorded.</p> : <ol>{state.snapshot.history.map(event => <li key={event.revision}>
        <strong>Revision {event.revision}: {event.record.name}</strong><span>{event.recordedAt} | {label(event.record.status)}</span>
        <details><summary>Recorded account details</summary><dl>{Object.entries(event.record).filter(([key]) => key !== "links").map(([key, value]) => <div key={key}><dt>{key}</dt><dd><bdi>{String(value ?? "Not recorded")}</bdi></dd></div>)}
          <div><dt>Recorded by</dt><dd><code>{event.recordedBy}</code></dd></div>
          {event.record.links.map(link => <div key={link.url}><dt>{link.kind}</dt><dd>{link.url}</dd></div>)}</dl></details>
      </li>)}</ol>}
      {state.snapshot.nextBeforeRevision ? <button type="button" disabled={locked} onClick={() => void engine.current?.older()}><ChevronDown size={18} />Older account changes</button> : null}
    </details> : null}
  </section>;
}

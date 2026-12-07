"use client";

import { useEffect, useRef, useState } from "react";
import { Building2, ChevronDown, Globe2, Mail, RefreshCw, RotateCcw, Save } from "lucide-react";
import type { getSupabaseClient } from "../../lib/supabase/client";
import { operatorColumns, operatorFields, operatorErrors, parseOperatorSnapshot } from "./operatorProfileModel";
import type { OperatorSnapshot } from "./operatorProfileModel";
import { createOperatorEditor, emptyOperatorState } from "./operatorProfileEditor";
import styles from "./OperatorProfile.module.css";

type Props = { client: ReturnType<typeof getSupabaseClient>; adminRole: string; adminUserId: string; onSaved: (snapshot: OperatorSnapshot) => void; onEditingChange?: (editing: boolean) => void };
const groups = [
  { id: "identity", title: "Operator and address", icon: Building2, description: "Public operator details for legal documents and store records." },
  { id: "contacts", title: "Contacts and responsibility", icon: Mail, description: "Support and privacy emails are public contact details. Named responsible people and operating hours are internal records." },
  { id: "launch", title: "Launch markets", icon: Globe2, description: "Planned markets only. Store availability and legal review are managed separately." },
] as const;

export default function OperatorProfile(props: Props) {
  return <Editor key={`${props.adminUserId}:${props.adminRole}`} {...props} />;
}

function Editor({ client, adminRole, adminUserId, onSaved, onEditingChange }: Props) {
  const [state, setState] = useState(emptyOperatorState);
  const [expanded, setExpanded] = useState<string | null>("identity");
  const engine = useRef<ReturnType<typeof createOperatorEditor> | null>(null);
  const onSavedRef = useRef(onSaved);
  useEffect(() => { onSavedRef.current = onSaved; }, [onSaved]);
  useEffect(() => {
    onEditingChange?.(state.dirty || state.busy || state.pending);
    return () => onEditingChange?.(false);
  }, [onEditingChange, state.dirty, state.busy, state.pending]);
  const canWrite = adminRole === "super_admin";
  useEffect(() => {
    const controllers = new Set<AbortController>();
    async function request<T>(run: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
      const controller = new AbortController(); controllers.add(controller);
      let timeout: ReturnType<typeof setTimeout>;
      try {
        return await Promise.race([Promise.resolve(run(controller.signal)), new Promise<never>((_, reject) => {
          const abort = () => reject(new Error("OP_UNCONFIRMED"));
          controller.signal.addEventListener("abort", abort, { once: true });
          timeout = setTimeout(() => controller.abort(), 15000);
        })]);
      } finally { clearTimeout(timeout!); controllers.delete(controller); }
    }
    const editor = createOperatorEditor({
      async read() {
        const result = await request(signal => client.from("release_settings").select(operatorColumns).eq("environment", "production").abortSignal(signal).single());
        if (result.error) throw result.error;
        return parseOperatorSnapshot(result.data);
      },
      async save(command) {
        const result = await request(signal => client.rpc("admin_update_operator_profile", { command }).abortSignal(signal));
        if (result.error) throw result.error;
        return result.data;
      },
      close() { controllers.forEach(controller => controller.abort()); controllers.clear(); },
    }, canWrite, setState, snapshot => onSavedRef.current(snapshot));
    engine.current = editor;
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (session?.user && session.user.id !== adminUserId)) {
        editor.close(); setState({ ...emptyOperatorState(), error: "Admin session changed. Sign in again before editing." });
      }
    });
    void editor.load();
    return () => { data.subscription.unsubscribe(); editor.close(); if (engine.current === editor) engine.current = null; };
  }, [client, adminUserId, canWrite]);
  useEffect(() => {
    if (!state.dirty && !state.busy && !state.pending) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state.dirty, state.busy, state.pending]);
  const errors = operatorErrors(state.draft);
  const locked = !canWrite || !state.snapshot || state.busy || state.pending || state.conflict;
  const filled = operatorFields.filter(field => state.draft[field.key].trim()).length;
  return <section className={styles.root} aria-label="Operator details" aria-busy={state.busy}>
    <div className={styles.status}><span>{filled}/{operatorFields.length} fields filled</span><span>{state.dirty ? "Unsaved changes" : state.snapshot ? `Revision ${state.snapshot.revision}` : "Not loaded"}</span></div>
    {groups.map(({ id, title, icon: Icon, description }) => <div className={styles.group} key={id}>
      <h4><button type="button" aria-expanded={expanded === id} aria-controls={`operator-${id}`} onClick={() => setExpanded(expanded === id ? null : id)}>
        <Icon size={18} aria-hidden="true" /><span>{title}</span><ChevronDown size={18} className={expanded === id ? styles.expanded : ""} aria-hidden="true" />
      </button></h4>
      <div id={`operator-${id}`} hidden={expanded !== id}>
        <p className={styles.description}>{description}</p>
        <fieldset disabled={locked} className={styles.fields}>
          <legend className={styles.srOnly}>{title}</legend>
          {operatorFields.filter(field => field.group === id).map(field => <label key={field.key} htmlFor={`operator-field-${field.key}`}>
            <span>{field.label}</span>
            {field.key === "organization_type" ? <select id={`operator-field-${field.key}`} value={state.draft[field.key]} onChange={event => engine.current?.change({ ...state.draft, [field.key]: event.target.value })}>
              <option value="">Not specified</option><option value="individual">Individual</option><option value="company">Company</option><option value="organization">Organization</option>
            </select> : <input id={`operator-field-${field.key}`} type={"email" in field ? "email" : "text"} autoComplete="off" maxLength={field.max}
              value={state.draft[field.key]} aria-invalid={!!errors[field.key]} aria-describedby={errors[field.key] ? `operator-error-${field.key}` : undefined}
              placeholder={field.key === "launch_countries" ? "NO, SE" : undefined}
              onChange={event => engine.current?.change({ ...state.draft, [field.key]: event.target.value })} />}
            {errors[field.key] ? <small id={`operator-error-${field.key}`} className={styles.error}>{errors[field.key]}</small> : null}
          </label>)}
        </fieldset>
      </div>
    </div>)}
    <p className={styles.notice}>Internal draft. Saving does not publish to the app, website or stores, verify a mailbox, assign account access or approve launch requirements. No passwords, API keys or identity documents.</p>
    {!canWrite ? <p role="status">Only the super admin can edit this record.</p> : null}
    {state.error ? <p className={styles.error} role="alert">{state.error}</p> : null}
    {state.message ? <p role="status">{state.message}</p> : null}
    {state.busy ? <p role="status">{state.pending ? "Confirming save..." : "Loading operator record..."}</p> : null}
    <div className={styles.actions}>
      <button type="button" disabled={state.busy || state.pending} onClick={() => void engine.current?.load(true)}>
        {state.dirty ? <RotateCcw size={16} aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}{state.dirty ? "Discard draft and reload" : "Refresh record"}
      </button>
      {state.pending ? <button type="button" disabled={state.busy} onClick={() => void engine.current?.retry()}><RefreshCw size={16} aria-hidden="true" />Retry save confirmation</button>
        : <button type="button" className={styles.primary} disabled={locked || !state.dirty || Object.keys(errors).length > 0} onClick={() => void engine.current?.save()}><Save size={16} aria-hidden="true" />Save operator details</button>}
    </div>
    {state.snapshot ? <small className={styles.timestamp}>Record updated {new Date(state.snapshot.updatedAt).toLocaleString("en")}</small> : null}
  </section>;
}

"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCw } from "lucide-react";
import { useModerationConfirmation, type Confirmation } from "./ModerationConfirmation";
import { createModerationClient, moderationMessage, type ModerationCommand, type ModerationIntent, type ModerationOperation } from "./moderationClient";
import styles from "./ModerationConfirmation.module.css";

type Client = Parameters<typeof createModerationClient>[0];
type Bound = { client: ReturnType<typeof createModerationClient>; scope: string; busy: boolean };

export function useModerationActions(scope: string | null, transport: Client | null, actor: string | null, onRetryConfirmed: () => Promise<void>, onNeedsReview: () => void) {
  const { request: confirm, dialog } = useModerationConfirmation(scope);
  const bound = useRef<Bound | null>(null);
  const refreshView = useRef(onRetryConfirmed);
  const needsReview = useRef(onNeedsReview);
  const [view, setView] = useState<{ scope: string | null; pending: ModerationIntent[]; message: string; busy: boolean }>({ scope: null, pending: [], message: "", busy: false });
  useEffect(() => { refreshView.current = onRetryConfirmed; }, [onRetryConfirmed]);
  useEffect(() => { needsReview.current = onNeedsReview; }, [onNeedsReview]);

  function refresh(current: Bound, message: string) {
    if (bound.current !== current) return;
    try { setView({ scope: current.scope, pending: current.client.pending(), message, busy: current.busy }); }
    catch (error) { setView({ scope: current.scope, pending: [], message: moderationMessage(error), busy: current.busy }); }
  }

  useEffect(() => {
    if (!scope || !transport || !actor) return;
    let current: Bound;
    try { current = { client: createModerationClient(transport, actor, window.localStorage, process.env.NEXT_PUBLIC_SUPABASE_URL || ""), scope, busy: false }; }
    catch (error) { setView({ scope, pending: [], message: moderationMessage(error), busy: false }); return; }
    bound.current = current;
    refresh(current, "");
    const changed = () => refresh(current, "");
    window.addEventListener("storage", changed);
    return () => {
      bound.current = null;
      current.client.close();
      window.removeEventListener("storage", changed);
    };
  }, [scope, transport, actor]);

  async function run(operation: ModerationOperation, input: ModerationCommand, details: Confirmation) {
    const current = bound.current;
    if (!current || current.scope !== scope || current.busy) return false;
    const command: ModerationCommand = JSON.parse(JSON.stringify(input));
    current.busy = true;
    refresh(current, "Loading current state...");
    try {
      const prepared = await current.client.prepare(operation, command);
      if (bound.current !== current) return false;
      refresh(current, "");
      const target = `${details.target}\nCurrent status: ${prepared.currentStatus}${prepared.targetStatus !== null && operation === "report" ? `\nReported target status: ${prepared.targetStatus}` : ""}`;
      if (!await confirm({ ...details, target }) || bound.current !== current) return false;
      refresh(current, "Saving moderation action...");
      await current.client.execute(operation, command, prepared);
      if (bound.current !== current) return false;
      refresh(current, "Action confirmed.");
      return true;
    } catch (error) {
      if (bound.current === current) needsReview.current();
      refresh(current, moderationMessage(error)); return false;
    }
    finally { current.busy = false; if (bound.current === current) setView(old => ({ ...old, busy: false })); }
  }

  async function retry(intent: ModerationIntent) {
    const current = bound.current;
    if (!current || current.scope !== scope || current.busy) return;
    current.busy = true;
    refresh(current, "");
    try {
      if (!await confirm({ title: "Retry pending moderation action", target: `${intent.operation}\n${JSON.stringify(intent.command)}\nRequest ID: ${intent.requestId}`,
        consequence: "If already saved, this returns the original result without applying it again. Otherwise it applies the same confirmed action only if the reviewed state is unchanged.",
        confirmLabel: "Retry same action" }) || bound.current !== current) return;
      await current.client.retry(intent.requestId);
      if (bound.current !== current) return;
      refresh(current, "Action confirmed. Refreshing the view...");
      try { await refreshView.current(); }
      catch { refresh(current, "Action confirmed, but the view could not be refreshed. Refresh the page to see the saved result."); return; }
      refresh(current, "Action confirmed.");
    } catch (error) { refresh(current, moderationMessage(error)); }
    finally { current.busy = false; if (bound.current === current) setView(old => ({ ...old, busy: false })); }
  }

  const visible = view.scope === scope && scope !== null;
  return {
    run,
    dialog,
    notice: visible && (view.message || view.pending.length > 0) ? <section className={styles.notice} aria-label="Moderation result">
      <p role="status" aria-live="polite">{view.message || "A moderation action needs confirmation of its result."}</p>
      {view.pending.map(intent => <div key={intent.requestId} className={styles.pending}>
        <div><strong>Pending {intent.operation} action</strong><p>{Object.entries(intent.command).map(([key, value]) => `${key}: ${value}`).join(" | ")}</p><code>{intent.requestId}</code></div>
        <button type="button" disabled={view.busy} onClick={() => { void retry(intent); }}><RotateCw size={16} aria-hidden="true" />Retry same action</button>
      </div>)}
    </section> : null,
  };
}

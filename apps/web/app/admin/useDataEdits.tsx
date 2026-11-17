"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCw } from "lucide-react";
import { createDataEditClient, dataEditMessage, type DataEditIntent, type DataEditOperation } from "./dataEditClient";
import styles from "./ModerationConfirmation.module.css";

type Client = Parameters<typeof createDataEditClient>[0];
type Bound = { client: ReturnType<typeof createDataEditClient>; scope: string; busy: boolean };

export function useDataEdits(scope: string | null, transport: Client | null, actor: string | null, onResolved: () => Promise<void>) {
  const bound = useRef<Bound | null>(null);
  const refreshView = useRef(onResolved);
  const [view, setView] = useState<{ scope: string | null; pending: DataEditIntent[]; message: string; busy: boolean }>({ scope: null, pending: [], message: "", busy: false });
  useEffect(() => { refreshView.current = onResolved; }, [onResolved]);
  function refresh(current: Bound, message: string) {
    if (bound.current !== current) return;
    try { setView({ scope: current.scope, pending: current.client.pending(), message, busy: current.busy }); }
    catch (error) { setView({ scope: current.scope, pending: [], message: dataEditMessage(error), busy: current.busy }); }
  }
  useEffect(() => {
    if (!scope || !transport || !actor) return;
    let current: Bound;
    try { current = { client: createDataEditClient(transport, actor, window.localStorage, process.env.NEXT_PUBLIC_SUPABASE_URL || ""), scope, busy: false }; }
    catch (error) { setView({ scope, pending: [], message: dataEditMessage(error), busy: false }); return; }
    bound.current = current;
    refresh(current, "");
    const changed = () => refresh(current, "");
    window.addEventListener("storage", changed);
    return () => { bound.current = null; current.client.close(); window.removeEventListener("storage", changed); };
  }, [scope, transport, actor]);

  async function run(operation: DataEditOperation, input: Record<string, unknown>) {
    const current = bound.current;
    if (!current || current.scope !== scope || current.busy) return false;
    current.busy = true;
    refresh(current, "");
    try {
      const receipt = await current.client.execute(operation, input);
      if (bound.current !== current) return false;
      refresh(current, receipt.applied ? "" : "The pending edit was not saved. Review the values and save again.");
      return receipt.applied;
    } catch (error) { refresh(current, dataEditMessage(error)); return false; }
    finally { current.busy = false; if (bound.current === current) setView(old => ({ ...old, busy: false })); }
  }
  async function resolve(intent: DataEditIntent) {
    const current = bound.current;
    if (!current || current.scope !== scope || current.busy) return;
    current.busy = true;
    refresh(current, "");
    try {
      const receipt = await current.client.resolve(intent.requestId);
      if (bound.current !== current) return;
      refresh(current, receipt.applied ? "Save confirmed." : "The pending edit was not saved. Review the values and save again.");
      if (receipt.applied) {
        try { await refreshView.current(); }
        catch { refresh(current, "Save confirmed, but the view could not be refreshed. Refresh the page."); }
      }
    } catch (error) { refresh(current, dataEditMessage(error)); }
    finally { current.busy = false; if (bound.current === current) setView(old => ({ ...old, busy: false })); }
  }
  const visible = scope !== null && view.scope === scope;
  return {
    run,
    notice: visible && (view.message || view.pending.length > 0) ? <section className={styles.notice} aria-label="Save result">
      <p role="status" aria-live="polite">{view.message || "A save result needs confirmation."}</p>
      {view.pending.map(intent => <div key={intent.requestId} className={styles.pending}>
        <div><strong>Pending {intent.operation} edit</strong><p><code>{intent.requestId}</code></p></div>
        <button type="button" disabled={view.busy} onClick={() => { void resolve(intent); }}><RotateCw size={16} aria-hidden="true" />Check save result</button>
      </div>)}
    </section> : null,
  };
}

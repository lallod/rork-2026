"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ShieldAlert } from "lucide-react";
import styles from "./ModerationConfirmation.module.css";

export type Confirmation = { title: string; target: string; consequence: string; confirmLabel: string };
type Pending = Confirmation & { scope: string; resolve: (approved: boolean) => void };

export function useModerationConfirmation(scope: string | null) {
  const [current, setCurrent] = useState<Pending | null>(null);
  const pending = useRef<Pending | null>(null);
  const activeScope = useRef<string | null>(null);

  useEffect(() => {
    activeScope.current = scope;
    setCurrent(null);
    return () => {
      activeScope.current = null;
      const abandoned = pending.current;
      pending.current = null;
      abandoned?.resolve(false);
    };
  }, [scope]);

  const request = useCallback((details: Confirmation): Promise<boolean> => {
    if (!scope || activeScope.current !== scope || pending.current) return Promise.resolve(false);
    return new Promise(resolve => {
      const next = { ...details, scope, resolve };
      pending.current = next;
      setCurrent(next);
    });
  }, [scope]);

  const decide = useCallback((approved: boolean) => {
    // An old close event must never answer a newer request.
    if (!current || pending.current !== current) return;
    pending.current = null;
    setCurrent(null);
    current.resolve(approved && current.scope === scope && activeScope.current === scope);
  }, [current, scope]);

  return {
    request,
    dialog: current && current.scope === scope
      ? <ModerationConfirmation details={current} onDecision={decide} />
      : null,
  };
}

function ModerationConfirmation({ details, onDecision }: { details: Confirmation; onDecision: (approved: boolean) => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog) return;
    try {
      dialog.showModal();
      cancelRef.current?.focus();
    } catch {
      onDecision(false);
      return;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (trigger?.isConnected) trigger.focus();
    };
  }, [onDecision]);

  return (
    <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={titleId} aria-describedby={descriptionId}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); onDecision(false); }}
      onClose={event => { if (!event.currentTarget.open) onDecision(false); }}
      onKeyDown={event => {
        if (event.key === "Escape") event.stopPropagation();
        if (event.key !== "Tab") return;
        const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>("button");
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }}>
      <div className={styles.heading}><ShieldAlert size={22} aria-hidden="true" /><h2 id={titleId}>{details.title}</h2></div>
      <div id={descriptionId} className={styles.description}>
        <p>{details.consequence}</p>
        <p className={styles.target}>{details.target}</p>
      </div>
      <div className={styles.actions}>
        <button ref={cancelRef} type="button" onClick={() => onDecision(false)}>Cancel</button>
        <button type="button" className={styles.confirm} onClick={() => onDecision(true)}>{details.confirmLabel}</button>
      </div>
    </dialog>
  );
}

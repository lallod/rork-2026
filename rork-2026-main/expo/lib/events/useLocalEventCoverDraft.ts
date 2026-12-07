import { useEffect, useMemo } from "react";
import { createLocalEventCoverDraft } from "./localEventCoverDraft";

export function useLocalEventCoverDraft(uri: string, scope: object) {
  const draft = useMemo(() => createLocalEventCoverDraft(), [scope]);
  const renderedVersion = draft.version;
  useEffect(() => {
    draft.activate();
    return () => {
      draft.deactivate();
      queueMicrotask(() => { if (!draft.active) draft.release(); });
    };
  }, [draft]);
  useEffect(() => { draft.reconcile([uri], renderedVersion); }, [draft, uri, renderedVersion]);
  return draft;
}

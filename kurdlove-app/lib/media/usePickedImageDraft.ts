import { useEffect, useMemo } from "react";
import { createPickedImageDraft } from "./pickedImageDraft";

// Owns in-memory previews; durable writes must preserve their references through a retained reader.
export function usePickedImageDraft(uris: readonly string[], scope: object) {
  const draft = useMemo(() => createPickedImageDraft(), [scope]);
  const renderedVersion = draft.version;
  useEffect(() => {
    draft.activate();
    return () => {
      draft.deactivate();
      // React effect replay reactivates the same owner before this cleanup runs.
      queueMicrotask(() => { if (!draft.active) draft.release(); });
    };
  }, [draft]);
  useEffect(() => {
    draft.reconcile(uris, renderedVersion);
  }, [draft, uris, renderedVersion]);
  return draft;
}

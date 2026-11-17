import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { createChatDraft, deleteChatDraftRecoveryCopy, listChatDraftRecoveryCopies, readChatDraftRecoveryText, type ChatDraftRecoveryCopy, type ChatDraftRepairChoice } from "@/lib/messages/chatDraft";
import { saveChatDraftTextExport } from "@/lib/messages/chatDraftCopyExport";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";

export function useChatDraft(scope: string | null, initialText: string) {
  const seed = useRef(initialText);
  seed.current = initialText;
  const draft = useMemo(() => createChatDraft(scope, seed.current), [scope]);
  const lifetime = useSettingsAccount(scope ?? "", "chat-draft");
  const snapshot = useSyncExternalStore(draft.subscribe, draft.getSnapshot, draft.getSnapshot);
  useEffect(() => { void draft.start(); }, [draft]);
  const setText = useCallback((value: string | ((current: string) => string)) => {
    if (lifetime.isCurrent()) draft.setText(value);
  }, [draft, lifetime]);
  const syncSeed = useCallback((text: string) => {
    if (lifetime.isCurrent()) draft.syncSeed(text);
  }, [draft, lifetime]);
  const retry = useCallback(() => { if (lifetime.isCurrent()) void draft.retry(); }, [draft, lifetime]);
  const inspectRepair = useCallback((isCurrent: () => boolean) => draft.inspectRepair(() => lifetime.isCurrent() && isCurrent()), [draft, lifetime]);
  const loadRecoveryCopies = useCallback(async (isCurrent: () => boolean) => {
    if (!scope || !lifetime.isCurrent() || !isCurrent()) throw new Error("This account is unavailable.");
    const result = await listChatDraftRecoveryCopies(scope);
    if (!lifetime.isCurrent() || !isCurrent()) throw new Error("This account is unavailable.");
    return result;
  }, [scope, lifetime]);
  const inspectRecoveryCopy = useCallback((copy: ChatDraftRecoveryCopy, isCurrent: () => boolean) => draft.inspectRecoveryCopy(copy, () => lifetime.isCurrent() && isCurrent()), [draft, lifetime]);
  const deleteRecoveryCopy = useCallback(async (copy: ChatDraftRecoveryCopy, isCurrent: () => boolean) => {
    if (!scope) throw new Error("This account is unavailable.");
    const guard = () => lifetime.isCurrent() && isCurrent();
    await deleteChatDraftRecoveryCopy(scope, copy, guard);
    if (!guard()) throw new Error("This account is unavailable.");
  }, [scope, lifetime]);
  const exportRecoveryCopy = useCallback(async (copy: ChatDraftRecoveryCopy, isCurrent: () => boolean, dialogTitle: string) => {
    if (!scope) throw new Error("This account is unavailable.");
    const expected = { ...copy };
    const guard = () => lifetime.isCurrent() && isCurrent();
    await saveChatDraftTextExport(() => readChatDraftRecoveryText(scope, expected, guard), () => {
      if (!guard()) throw new Error("This account is unavailable.");
    }, dialogTitle);
  }, [scope, lifetime]);
  const applyRepair = useCallback((id: string, choice: ChatDraftRepairChoice, isCurrent: () => boolean) => draft.applyRepair(id, choice, () => lifetime.isCurrent() && isCurrent()), [draft, lifetime]);
  const captureSend = useCallback((text: string) => lifetime.isCurrent() ? draft.captureSend(text) : null, [draft, lifetime]);
  const captureContextSend = useCallback(() => lifetime.isCurrent() ? draft.captureSend("", true) : null, [draft, lifetime]);
  const beforeLeave = useCallback(async () => {
    if (!lifetime.isCurrent()) return false;
    await draft.beforeLeave();
    return lifetime.isCurrent();
  }, [draft, lifetime]);
  const canResetContext = useCallback(() => {
    const current = draft.getSnapshot();
    return lifetime.isCurrent() && current.text === "" && !current.saving && !current.error;
  }, [draft, lifetime]);
  return { ...snapshot, setText, syncSeed, retry, captureSend, captureContextSend, canResetContext, beforeLeave,
    canRepair: draft.canRepair(), inspectRepair, applyRepair, loadRecoveryCopies, inspectRecoveryCopy, deleteRecoveryCopy, exportRecoveryCopy };
}

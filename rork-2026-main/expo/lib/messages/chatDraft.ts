import RawStorage from "@react-native-async-storage/async-storage";
import { createLocalEventCoverStorage } from "@/lib/events/localEventCoverStorage";
import * as Crypto from "expo-crypto";
import { isChatDraftBinding, type ChatDraftBinding } from "@/lib/messages/chatDraftBinding";
import { getChatDraftProject, isChatDraftProject } from "@/lib/messages/chatDraftProject";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";

const AsyncStorage = createLocalEventCoverStorage(RawStorage);

type CapturedSend = (() => Promise<boolean>) & { persist: () => Promise<ChatDraftBinding> };
const finalizationListeners = new Map<string, Set<(before: string, after: string, binding: ChatDraftBinding, value: string, beforeValue: string) => void>>();

type Snapshot = { text: string; ready: boolean; saving: boolean; error: string | null; contextConsumed: boolean };
export type SavedChatDraft = { scope: string; text: string; raw: string; contextConsumed: boolean };
export type ChatDraftRecoveryTarget = { scope: string; key: string; raw: string; kind: "unreadable" | "copies" };
export type ChatDraftInventory = { drafts: SavedChatDraft[]; targets: ChatDraftRecoveryTarget[]; unreadable: boolean; unlinked?: true };
export type ChatDraftDataReview = { scope: string; records: { key: string; raw: string }[] };
export type UnreadableChatDraftCopy = { scope: string; key: string; raw: string };
export type ChatDraftRepairPreview = { id: string; currentText: string; savedText: string | null };
export type ChatDraftRepairChoice = "current" | "saved" | "empty";
export type ChatDraftRecoveryCopy = { scope: string; id: string; raw: string; kind: "current" | "saved"; text: string };
const chains = new Map<string, Promise<unknown>>();
const ROOT = "kurdlove:chat-draft:v1:";
const BACKUP_ROOT = "kurdlove:chat-draft-backup:v1:";
const DELETION_ROOT = "kurdlove:chat-draft-deletion:v1:";
const DELETED = JSON.stringify({ version: 1, accountDeleted: true });
const retired = new Set<string>();
const pendingDeletions = new Map<string, () => Promise<void>>();
const retirementListeners = new Map<string, Set<() => void>>();
const READ_ERROR_MESSAGE = "Saved draft could not be read. Nothing was deleted.";
const WRITE_ERROR_MESSAGE = "Draft changes could not be saved on this device.";
const CONFLICT_ERROR_MESSAGE = "This draft changed in another chat. Your text is still here.";
const DELETED_ERROR_MESSAGE = "This account is unavailable.";
const MAX_RECORD_CHARACTERS = 1_000_000;
const reviewedDisposals = new WeakMap<ChatDraftDataReview, UnreadableChatDraftCopy[]>();

async function readStoredRecord(key: string, raw: string | null): Promise<string | null> {
  if (raw === null) return null;
  try { return await readDraftRecord(key, raw, MAX_RECORD_CHARACTERS); }
  catch { throw new Error(READ_ERROR_MESSAGE); }
}

async function writeStoredRecord(key: string, expected: string | null, value: string, owner: string,
  checkCurrent: () => void | Promise<void> = () => {}, reconcileAcknowledgement = true): Promise<string> {
  const check = async () => {
    if (await accountDeleted(owner)) throw new Error(DELETED_ERROR_MESSAGE);
    await checkCurrent();
  };
  await check();
  try {
    let referenceSource = value;
    if (key.startsWith(BACKUP_ROOT)) {
      const copy = JSON.parse(value);
      // The preserved bytes stay encrypted; the original's files need their own backup claim.
      referenceSource = JSON.stringify({ ...copy, original: await readStoredRecord(ROOT + copy.scope, copy.original) });
    }
    return await writeDraftRecord(key, expected, value, MAX_RECORD_CHARACTERS, check, reconcileAcknowledgement, referenceSource);
  } finally {
    // A deletion can overtake crypto or a committed write with failed readback in another runtime.
    if (await accountDeleted(owner)) {
      try { await AsyncStorage.removeItem(key); }
      catch (error) { if (await AsyncStorage.getItem(key) !== null) throw error; }
      if (await AsyncStorage.getItem(key) !== null) throw new Error(READ_ERROR_MESSAGE);
      throw new Error(DELETED_ERROR_MESSAGE);
    }
  }
}

function validOwner(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 256 && value.trim() === value;
}

function scopeOwner(scope: string | null): string | null {
  try {
    const parts: unknown = JSON.parse(scope ?? "null");
    if (Array.isArray(parts) && parts.length === 5 && (parts[0] === "live" || parts[0] === "local")
      && validOwner(parts[1]) && typeof parts[2] === "string" && parts[2].length > 0
      && typeof parts[3] === "string" && typeof parts[4] === "string" && parts[4] === getChatDraftProject()
      && JSON.stringify(parts) === scope) return JSON.stringify([parts[0], parts[1], parts[4]]);
  } catch { /* Unknown scopes cannot authorize reads, writes or deletion. */ }
  return null;
}

async function accountDeleted(owner: string) {
  if (retired.has(owner)) return true;
  const raw = await AsyncStorage.getItem(DELETION_ROOT + owner);
  if (retired.has(owner)) return true;
  if (raw !== null && raw !== DELETED) throw new Error(READ_ERROR_MESSAGE);
  if (raw === DELETED) retired.add(owner);
  return retired.has(owner);
}

function serial<T>(key: string, run: () => Promise<T>): Promise<T> {
  const operation = (chains.get(key) ?? Promise.resolve()).then(run);
  const settled = operation.catch(() => undefined);
  chains.set(key, settled);
  void settled.finally(() => { if (chains.get(key) === settled) chains.delete(key); });
  return operation;
}

function decode(raw: string | null, scope: string): string | null {
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === "object" && !Array.isArray(value)
      && "version" in value && value.version === 1 && "scope" in value && value.scope === scope
      && "text" in value && typeof value.text === "string" && value.text.length <= 4000
      && (!("contextConsumed" in value) || typeof value.contextConsumed === "boolean")
      && (!("generation" in value) || isChatDraftBinding({ scope, generation: value.generation }))
      && (!("retiredGeneration" in value) || (value.text === "" && isChatDraftBinding({ scope, generation: value.retiredGeneration })))) return value.text;
  } catch { /* Keep unreadable data for explicit recovery. */ }
  throw new Error(READ_ERROR_MESSAGE);
}

function recoveryTexts(raw: string, scope: string, id: string): { current: string; saved: string | null } {
  const copy = JSON.parse(raw);
  if (!copy || copy.version !== 1 || copy.scope !== scope || copy.id !== id
    || typeof copy.currentText !== "string" || copy.currentText.length > 4000
    || (copy.original !== null && typeof copy.original !== "string")) throw new Error(READ_ERROR_MESSAGE);
  let saved: string | null = null;
  try {
    const record = JSON.parse(copy.original ?? "null");
    if (record?.version === 1 && record.scope === scope && typeof record.text === "string" && record.text.length <= 4000) saved = record.text;
  } catch { /* A valid recovery envelope can preserve an unreadable original. */ }
  return { current: copy.currentText, saved };
}

async function readRecoveryTexts(key: string, raw: string, scope: string, id: string) {
  const value = (await readStoredRecord(key, raw))!;
  const result = await readRecoveryValue(value, scope, id);
  await AsyncStorage.retainItemCoverSource(key, raw, result.referenceSource);
  return result;
}

async function readRecoveryValue(value: string, scope: string, id: string) {
  const texts = recoveryTexts(value, scope, id);
  const original = JSON.parse(value).original;
  let originalUnavailable = false;
  let referenceSource = value;
  if (original !== null) {
    let originalValue: string | null = null;
    try {
      originalValue = await readStoredRecord(ROOT + scope, original);
      referenceSource = JSON.stringify({ ...JSON.parse(value), original: originalValue });
    }
    catch { originalUnavailable = true; }
    try {
      const record = JSON.parse(originalValue ?? "null");
      if (record?.version === 1 && record.scope === scope && typeof record.text === "string" && record.text.length <= 4000) texts.saved = record.text;
    } catch { /* Preserve an unreadable original while still recovering the copy's own current text. */ }
  }
  return { value, texts, originalUnavailable, referenceSource };
}

export async function listChatDraftRecoveryCopies(scope: string): Promise<{ copies: ChatDraftRecoveryCopy[]; unreadable: boolean }> {
  const owner = scopeOwner(scope);
  if (!owner) throw new Error(READ_ERROR_MESSAGE);
  return serial(owner, async () => {
    if (await accountDeleted(owner)) throw new Error(DELETED_ERROR_MESSAGE);
    const copies: ChatDraftRecoveryCopy[] = [];
    let unreadable = false;
    for (const key of [...await AsyncStorage.getAllKeys()].sort()) {
      if (!key.startsWith(BACKUP_ROOT)) continue;
      let parts;
      try { parts = JSON.parse(key.slice(BACKUP_ROOT.length)); } catch { continue; }
      if (!Array.isArray(parts) || parts.length !== 2 || parts[0] !== scope || !validOwner(parts[1])
        || JSON.stringify(parts) !== key.slice(BACKUP_ROOT.length)) continue;
      try {
        let raw = await AsyncStorage.getItem(key);
        if (raw === null) continue;
        const { value, texts, originalUnavailable } = await readRecoveryTexts(key, raw, scope, parts[1]);
        if (!originalUnavailable && needsDraftEncryption(raw, MAX_RECORD_CHARACTERS)) raw = await writeStoredRecord(key, raw, value, owner);
        if (texts.current.trim()) copies.push({ scope, id: parts[1], raw, kind: "current", text: texts.current });
        if (texts.saved?.trim() && texts.saved !== texts.current) copies.push({ scope, id: parts[1], raw, kind: "saved", text: texts.saved });
        if (originalUnavailable || (!texts.current.trim() && !texts.saved?.trim())) unreadable = true;
      } catch { unreadable = true; }
    }
    if (await accountDeleted(owner)) throw new Error(DELETED_ERROR_MESSAGE);
    return { copies, unreadable };
  });
}

function recoveryCopyAddress(scope: string, candidate: ChatDraftRecoveryCopy) {
  if (!scopeOwner(scope) || candidate.scope !== scope || !validOwner(candidate.id)
    || !["current", "saved"].includes(candidate.kind) || typeof candidate.raw !== "string"
    || typeof candidate.text !== "string" || !candidate.text.trim() || candidate.text.length > 4000) throw new Error(READ_ERROR_MESSAGE);
  return BACKUP_ROOT + JSON.stringify([scope, candidate.id]);
}

export async function readChatDraftRecoveryText(scope: string, candidate: ChatDraftRecoveryCopy, isCurrent: () => boolean): Promise<string> {
  const expected = { ...candidate }, key = recoveryCopyAddress(scope, expected), owner = scopeOwner(scope)!;
  return serial(owner, async () => {
    if (!isCurrent() || await accountDeleted(owner)) throw new Error(DELETED_ERROR_MESSAGE);
    const raw = await AsyncStorage.getItem(key);
    if (raw === null || raw !== expected.raw || (await readRecoveryTexts(key, raw, scope, expected.id)).texts[expected.kind] !== expected.text) throw new Error(CONFLICT_ERROR_MESSAGE);
    if (await accountDeleted(owner) || !isCurrent()) throw new Error(DELETED_ERROR_MESSAGE);
    return expected.text;
  });
}

export async function deleteChatDraftRecoveryCopy(scope: string, candidate: ChatDraftRecoveryCopy, isCurrent: () => boolean): Promise<void> {
  const expected = { ...candidate }, key = recoveryCopyAddress(scope, expected), owner = scopeOwner(scope)!;
  // Validate the reviewed envelope even for a retry whose removal already succeeded.
  await serial(owner, async () => {
    if (!isCurrent() || await accountDeleted(owner)) throw new Error(DELETED_ERROR_MESSAGE);
    const copy = await readRecoveryTexts(key, expected.raw, scope, expected.id);
    if (copy.originalUnavailable) throw new Error(READ_ERROR_MESSAGE);
    if (copy.texts[expected.kind] !== expected.text) throw new Error(CONFLICT_ERROR_MESSAGE);
    const raw = await AsyncStorage.getItem(key);
    if (raw !== null && raw !== expected.raw) throw new Error(CONFLICT_ERROR_MESSAGE);
    if (await accountDeleted(owner) || !isCurrent()) throw new Error(DELETED_ERROR_MESSAGE);
    if (raw === null) return;
    try { await AsyncStorage.removeItem(key); }
    catch (error) { if (await AsyncStorage.getItem(key) !== null) throw error; }
  });
}

export function createChatDraft(scope: string | null, initialText = "") {
  const key = ROOT + (scope ?? "");
  const owner = scopeOwner(scope);
  const queue = owner ?? key;
  let snapshot: Snapshot = { text: initialText.slice(0, 4000), ready: false, saving: false, error: null, contextConsumed: false };
  let started: Promise<void> | null = null;
  let baseRaw: string | null = null;
  let baseValue: string | null = null;
  let attemptedValue: string | null = null;
  let readable = false;
  let edited = false;
  let revision = 0;
  let generation = Crypto.randomUUID();
  let confirmedRevision: number | null = null;
  let confirmedContext = false;
  let pending: Promise<void> = Promise.resolve();
  let repair: { preview: ChatDraftRepairPreview; revision: number; raw: string | null; backup: string; choice?: ChatDraftRepairChoice; after?: string; source?: { key: string; raw: string } } | null = null;
  const listeners = new Set<() => void>();
  const update = (patch: Partial<Snapshot>) => {
    snapshot = owner && retired.has(owner)
      ? { text: "", ready: false, saving: false, error: DELETED_ERROR_MESSAGE, contextConsumed: false }
      : { ...snapshot, ...patch };
    listeners.forEach(listener => { try { listener(); } catch { /* Observers cannot interrupt storage. */ } });
  };
  const conceal = () => update({ text: "", ready: false, saving: false, error: DELETED_ERROR_MESSAGE });
  const reconcileFinalization = (before: string, after: string, binding: ChatDraftBinding, value: string, beforeValue: string) => {
    const record = JSON.parse(value);
    const clearedOriginal = record.text === "" && record.retiredGeneration === binding.generation;
    const ownsRetiredRecord = (raw: string | null) => {
      try { return raw !== null && JSON.parse(raw).generation === binding.generation; } catch { return false; }
    };
    if (baseRaw !== before && attemptedValue !== beforeValue && !(clearedOriginal && (ownsRetiredRecord(baseValue) || ownsRetiredRecord(attemptedValue)))) return;
    baseRaw = after;
    baseValue = value;
    confirmedContext = true;
    update({ contextConsumed: true });
    if (generation !== binding.generation || !clearedOriginal) return;
    generation = record.generation;
    revision++;
    confirmedRevision = null;
    edited = true;
    update({ text: "", saving: false, error: null });
  };
  const readFailure = (error: unknown) => update({ error: error instanceof Error && error.message === DELETED_ERROR_MESSAGE ? DELETED_ERROR_MESSAGE : READ_ERROR_MESSAGE });
  async function requireActive() {
    if (!owner) throw new Error(READ_ERROR_MESSAGE);
    if (await accountDeleted(owner)) { conceal(); throw new Error(DELETED_ERROR_MESSAGE); }
  }

  async function hydrate() {
    if (!scope) return;
    await requireActive();
    let raw = await AsyncStorage.getItem(key);
    const value = await readStoredRecord(key, raw);
    await requireActive();
    const text = decode(value, scope);
    if (raw !== null && needsDraftEncryption(raw, MAX_RECORD_CHARACTERS)) raw = await writeStoredRecord(key, raw, value!, owner!, requireActive);
    await requireActive();
    const contextConsumed = value !== null && JSON.parse(value).contextConsumed === true;
    confirmedContext ||= contextConsumed;
    baseRaw = raw;
    baseValue = value;
    readable = true;
    if (!edited && text !== null) {
      generation = JSON.parse(value!).generation ?? generation;
      edited = true; update({ text });
    }
    update({ ready: true, error: null, contextConsumed: confirmedContext });
  }
  function start() {
    if (!started) started = serial(queue, hydrate).catch(readFailure);
    return started;
  }
  function save() {
    if (!scope || !owner || retired.has(owner)) return Promise.resolve();
    void start();
    const attempt = revision;
    const clearingSentText = confirmedRevision === attempt;
    const text = clearingSentText ? "" : snapshot.text;
    const savedGeneration = clearingSentText ? Crypto.randomUUID() : generation;
    update({ saving: true });
    pending = serial(queue, async () => {
      await requireActive();
      if (!readable) await hydrate();
      const raw = await AsyncStorage.getItem(key);
      const value = await readStoredRecord(key, raw);
      decode(value, scope);
      // Detect stale writers and also recover a write whose acknowledgement was lost.
      if (raw !== baseRaw && (attemptedValue === null || value !== attemptedValue)) throw new Error(CONFLICT_ERROR_MESSAGE);
      const contextConsumed = confirmedContext || (value !== null && JSON.parse(value).contextConsumed === true);
      const nextRaw = JSON.stringify({ version: 1, scope, text, generation: savedGeneration, ...(contextConsumed ? { contextConsumed: true } : {}) });
      await requireActive();
      attemptedValue = nextRaw;
      baseRaw = await writeStoredRecord(key, raw, nextRaw, owner, requireActive, false);
      baseValue = nextRaw;
      update({ contextConsumed });
      if (attempt === revision) {
        if (clearingSentText) {
          revision++;
          generation = savedGeneration;
          confirmedRevision = null;
          update({ text: "", saving: false, error: null });
        } else update({ saving: false, error: null });
      }
    }).catch((error: unknown) => {
      if (attempt !== revision) return;
      const message = error instanceof Error && [READ_ERROR_MESSAGE, CONFLICT_ERROR_MESSAGE, DELETED_ERROR_MESSAGE].includes(error.message) ? error.message : WRITE_ERROR_MESSAGE;
      update({ saving: false, error: message });
    });
    return pending;
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (scope) {
        const callbacks = finalizationListeners.get(scope) ?? new Set();
        callbacks.add(reconcileFinalization);
        finalizationListeners.set(scope, callbacks);
      }
      if (owner) {
        const callbacks = retirementListeners.get(owner) ?? new Set<() => void>();
        callbacks.add(conceal);
        retirementListeners.set(owner, callbacks);
      }
      return () => {
        listeners.delete(listener);
        if (scope && listeners.size === 0) {
          const callbacks = finalizationListeners.get(scope);
          callbacks?.delete(reconcileFinalization);
          if (callbacks?.size === 0) finalizationListeners.delete(scope);
        }
        if (owner && listeners.size === 0) {
          const callbacks = retirementListeners.get(owner);
          callbacks?.delete(conceal);
          if (callbacks?.size === 0) retirementListeners.delete(owner);
        }
      };
    },
    start,
    captureSend(text: string, preserveText = false): CapturedSend | null {
      if (!scope || !owner || retired.has(owner) || !snapshot.ready || (!preserveText && (!text || snapshot.text.trim() !== text))) return null;
      const sentRevision = revision;
      const binding: ChatDraftBinding = { scope, generation, ...(preserveText ? { preserveText: true } : {}) };
      const finish = async () => {
        await requireActive();
        if (!preserveText && revision === sentRevision) confirmedRevision = sentRevision;
        confirmedContext = true;
        edited = true;
        void save();
        // A keystroke while the acknowledgement is being stored queues another write.
        // Do not release the message identity before that newer text is durable either.
        let observed: Promise<void>;
        do {
          observed = pending;
          await observed;
          await requireActive();
        } while (observed !== pending);
        if (snapshot.error) throw new Error(snapshot.error);
        return snapshot.text === "";
      };
      return Object.assign(finish, { persist: async () => {
        await requireActive();
        // Persist seeded/legacy drafts before giving the outbox their identity.
        if (generation === binding.generation) { edited = true; void save(); }
        let observed: Promise<void>;
        do { observed = pending; await observed; await requireActive(); } while (observed !== pending);
        if (snapshot.error) throw new Error(snapshot.error);
        return { ...binding };
      } });
    },
    setText(value: string | ((current: string) => string)) {
      if (!owner || retired.has(owner)) return;
      const text = (typeof value === "function" ? value(snapshot.text) : value).slice(0, 4000);
      if (text === snapshot.text) return;
      edited = true;
      revision++;
      generation = Crypto.randomUUID();
      update({ text });
      void save();
    },
    syncSeed(text: string) {
      if (owner && !retired.has(owner) && !edited && snapshot.text !== text.slice(0, 4000)) {
        generation = Crypto.randomUUID(); revision++;
        update({ text: text.slice(0, 4000) });
      }
    },
    retry() {
      if (edited) return save();
      pending = serial(queue, hydrate).catch(readFailure);
      return pending;
    },
    flush: () => pending,
    canRepair: () => confirmedRevision === null && [READ_ERROR_MESSAGE, CONFLICT_ERROR_MESSAGE].includes(snapshot.error ?? ""),
    async inspectRecoveryCopy(candidate: ChatDraftRecoveryCopy, isCurrent: () => boolean): Promise<ChatDraftRepairPreview> {
      const expected = { ...candidate };
      await start();
      return serial(queue, async () => {
        await requireActive();
        if (!scope || expected.scope !== scope || !validOwner(expected.id) || !["current", "saved"].includes(expected.kind)
          || !isCurrent() || !snapshot.ready || snapshot.error || confirmedRevision !== null) throw new Error(CONFLICT_ERROR_MESSAGE);
        const observedRevision = revision;
        const sourceKey = BACKUP_ROOT + JSON.stringify([scope, expected.id]);
        const sourceRaw = await AsyncStorage.getItem(sourceKey);
        if (sourceRaw === null || sourceRaw !== expected.raw) throw new Error(CONFLICT_ERROR_MESSAGE);
        const { texts } = await readRecoveryTexts(sourceKey, sourceRaw, scope, expected.id);
        const recoveredText = texts[expected.kind];
        if (!recoveredText?.trim() || recoveredText !== expected.text) throw new Error(CONFLICT_ERROR_MESSAGE);
        const raw = await AsyncStorage.getItem(key);
        decode(await readStoredRecord(key, raw), scope);
        await requireActive();
        if (!isCurrent() || revision !== observedRevision || raw !== baseRaw || snapshot.error || confirmedRevision !== null) throw new Error(CONFLICT_ERROR_MESSAGE);
        const preview = { id: Crypto.randomUUID(), currentText: edited ? snapshot.text : "", savedText: recoveredText };
        const backup = JSON.stringify({ version: 1, scope, id: preview.id, original: raw, currentText: preview.currentText });
        repair = { preview, revision: observedRevision, raw, backup, source: { key: sourceKey, raw: sourceRaw } };
        return { ...preview };
      });
    },
    async inspectRepair(isCurrent: () => boolean): Promise<ChatDraftRepairPreview> {
      await start();
      return serial(queue, async () => {
        await requireActive();
        if (!scope || !isCurrent() || confirmedRevision !== null || ![READ_ERROR_MESSAGE, CONFLICT_ERROR_MESSAGE].includes(snapshot.error ?? "")) throw new Error(CONFLICT_ERROR_MESSAGE);
        const observedRevision = revision;
        const raw = await AsyncStorage.getItem(key);
        const value = await readStoredRecord(key, raw);
        await requireActive();
        if (!isCurrent() || observedRevision !== revision) throw new Error(CONFLICT_ERROR_MESSAGE);
        // Recover text only from a recognized, correctly owned envelope. Never guess from broken JSON.
        let savedText: string | null = null;
        try {
          const record = JSON.parse(value ?? "null");
          if (record?.version === 1 && record.scope === scope && typeof record.text === "string" && record.text.length <= 4000) savedText = record.text;
        } catch { /* The original bytes are preserved in the recovery copy. */ }
        const preview = { id: Crypto.randomUUID(), currentText: edited ? snapshot.text : "", savedText };
        const backup = JSON.stringify({ version: 1, scope, id: preview.id, original: raw, currentText: preview.currentText });
        repair = { preview, revision: observedRevision, raw, backup };
        return { ...preview };
      });
    },
    async applyRepair(id: string, choice: ChatDraftRepairChoice, isCurrent: () => boolean): Promise<boolean> {
      const selected = repair;
      if (!selected || selected.preview.id !== id || !["current", "saved", "empty"].includes(choice)
        || (choice === "saved" && selected.preview.savedText === null)) throw new Error(CONFLICT_ERROR_MESSAGE);
      return serial(queue, async () => {
        await requireActive();
        if (!scope || !owner || repair !== selected || !isCurrent() || revision !== selected.revision || confirmedRevision !== null
          || (selected.choice && selected.choice !== choice)) throw new Error(CONFLICT_ERROR_MESSAGE);
        if (selected.source && await AsyncStorage.getItem(selected.source.key) !== selected.source.raw) throw new Error(CONFLICT_ERROR_MESSAGE);
        const raw = await AsyncStorage.getItem(key);
        const value = await readStoredRecord(key, raw);
        if (raw !== selected.raw && value !== selected.after) throw new Error(CONFLICT_ERROR_MESSAGE);
        const text = { saved: selected.preview.savedText!, current: selected.preview.currentText, empty: "" }[choice];
        selected.choice = choice;
        selected.after ??= JSON.stringify({ version: 1, scope, text, generation: Crypto.randomUUID(), contextConsumed: true });
        const backupKey = BACKUP_ROOT + JSON.stringify([scope, id]);
        const priorBackup = await AsyncStorage.getItem(backupKey);
        if (priorBackup !== null && await readStoredRecord(backupKey, priorBackup) !== selected.backup) throw new Error(CONFLICT_ERROR_MESSAGE);
        await requireActive();
        if (!isCurrent() || revision !== selected.revision) throw new Error(CONFLICT_ERROR_MESSAGE);
        const checkRepair = () => {
          if (!isCurrent() || revision !== selected.revision) throw new Error(CONFLICT_ERROR_MESSAGE);
        };
        if (priorBackup === null || needsDraftEncryption(priorBackup, MAX_RECORD_CHARACTERS)) {
          await writeStoredRecord(backupKey, priorBackup, selected.backup, owner, checkRepair);
        }
        // No repair without a durable original, and no replacement after the reviewed record changes.
        await requireActive();
        if (selected.source && await AsyncStorage.getItem(selected.source.key) !== selected.source.raw) throw new Error(CONFLICT_ERROR_MESSAGE);
        const current = await AsyncStorage.getItem(key);
        const currentValue = await readStoredRecord(key, current);
        if ((current !== selected.raw && currentValue !== selected.after) || !isCurrent() || revision !== selected.revision) throw new Error(CONFLICT_ERROR_MESSAGE);
        let afterRaw = current;
        if (currentValue !== selected.after || (current !== null && needsDraftEncryption(current, MAX_RECORD_CHARACTERS))) {
          afterRaw = await writeStoredRecord(key, current, selected.after, owner, checkRepair);
        }
        await requireActive();
        if (!isCurrent()) return false;
        baseRaw = afterRaw;
        baseValue = selected.after;
        attemptedValue = null;
        readable = true;
        confirmedContext = true;
        if (revision === selected.revision) {
          generation = JSON.parse(selected.after).generation;
          revision++;
          edited = true;
          update({ text, ready: true, saving: false, error: null, contextConsumed: true });
        } else update({ ready: true, contextConsumed: true });
        repair = null;
        return true;
      });
    },
    async beforeLeave() {
      await start();
      let observed: Promise<void>;
      do { observed = pending; await observed; await requireActive(); } while (observed !== pending);
      if (!snapshot.ready || snapshot.error) throw new Error(snapshot.error ?? READ_ERROR_MESSAGE);
    },
  };
}

function sameConversation(left: string, right: string) {
  return scopeOwner(left) !== null && scopeOwner(left) === scopeOwner(right)
    && JSON.parse(left)[2] === JSON.parse(right)[2];
}

// Discover original addresses rather than copying text away from its send receipts.
export async function listOtherChatDrafts(scope: string): Promise<ChatDraftInventory> {
  const owner = scopeOwner(scope);
  if (!owner) throw new Error(READ_ERROR_MESSAGE);
  return listDraftInventory(owner, other => other !== scope && sameConversation(scope, other));
}

function accountOwner(mode: string, userId: string) {
  const project = getChatDraftProject();
  if (!["local", "live"].includes(mode) || !validOwner(userId) || !project) throw new Error(READ_ERROR_MESSAGE);
  return JSON.stringify([mode, userId, project]);
}

function hasUnlinkedDraft(keys: readonly string[], owner: string): boolean {
  const [mode, userId] = JSON.parse(owner);
  return keys.some(key => {
    try {
      let scope: unknown;
      if (key.startsWith(ROOT)) scope = JSON.parse(key.slice(ROOT.length));
      else if (key.startsWith(BACKUP_ROOT)) {
        const address = JSON.parse(key.slice(BACKUP_ROOT.length));
        if (!Array.isArray(address) || address.length !== 2 || typeof address[0] !== "string") return false;
        scope = JSON.parse(address[0]);
      }
      // Metadata only: a matching user ID is not evidence of project ownership.
      return Array.isArray(scope) && scope.length === 4 && scope[0] === mode && scope[1] === userId;
    } catch { return false; }
  });
}

export async function listAccountChatDrafts(mode: string, userId: string): Promise<ChatDraftInventory> {
  const owner = accountOwner(mode, userId);
  return listDraftInventory(owner, other => scopeOwner(other) === owner);
}

async function listDraftInventory(owner: string, includes: (scope: string) => boolean): Promise<ChatDraftInventory> {
  return serial(owner, async () => {
    if (await accountDeleted(owner)) throw new Error(DELETED_ERROR_MESSAGE);
    const drafts: SavedChatDraft[] = [];
    const targets: ChatDraftRecoveryTarget[] = [];
    let unreadable = false;
    const keys = [...await AsyncStorage.getAllKeys()].sort();
    for (const key of keys) {
      if (!key.startsWith(ROOT)) continue;
      const other = key.slice(ROOT.length);
      if (!includes(other)) continue;
      try {
        const raw = await AsyncStorage.getItem(key);
        try {
          const value = await readStoredRecord(key, raw);
          const text = decode(value, other);
          if (raw !== null && text?.trim()) drafts.push({ scope: other, text, raw, contextConsumed: JSON.parse(value!).contextConsumed === true });
        } catch {
          unreadable = true;
          if (raw !== null) targets.push({ scope: other, key, raw, kind: "unreadable" });
        }
      } catch { unreadable = true; }
    }
    const listed = new Set([...drafts, ...targets].map(item => item.scope));
    for (const key of keys) {
      if (!key.startsWith(BACKUP_ROOT)) continue;
      let address;
      try { address = JSON.parse(key.slice(BACKUP_ROOT.length)); } catch { continue; }
      if (!Array.isArray(address) || address.length !== 2 || !validOwner(address[1])
        || JSON.stringify(address) !== key.slice(BACKUP_ROOT.length)
        || !includes(address[0]) || listed.has(address[0])) continue;
      try {
        const raw = await AsyncStorage.getItem(key);
        if (raw === null) continue;
        targets.push({ scope: address[0], key, raw, kind: "copies" });
        listed.add(address[0]);
      } catch { unreadable = true; }
    }
    if (await accountDeleted(owner)) throw new Error(DELETED_ERROR_MESSAGE);
    return { drafts, targets, unreadable, ...(hasUnlinkedDraft(keys, owner) ? { unlinked: true as const } : {}) };
  });
}

// A recovery address grants navigation only, never authority to decode, replace or delete data.
export async function validateChatDraftRecoveryTarget(scope: string, candidate: ChatDraftRecoveryTarget): Promise<void> {
  const expected = { ...candidate };
  if (scope === expected.scope || !sameConversation(scope, expected.scope) || typeof expected.raw !== "string") throw new Error(READ_ERROR_MESSAGE);
  await validateRecoveryTarget(expected);
}

async function validateRecoveryTarget(expected: ChatDraftRecoveryTarget): Promise<void> {
  if (expected.kind === "unreadable") {
    if (expected.key !== ROOT + expected.scope) throw new Error(READ_ERROR_MESSAGE);
  } else if (expected.kind === "copies") {
    let address;
    try { address = JSON.parse(expected.key.slice(BACKUP_ROOT.length)); } catch { throw new Error(READ_ERROR_MESSAGE); }
    if (!expected.key.startsWith(BACKUP_ROOT) || !Array.isArray(address) || address.length !== 2
      || address[0] !== expected.scope || !validOwner(address[1])
      || JSON.stringify(address) !== expected.key.slice(BACKUP_ROOT.length)) throw new Error(READ_ERROR_MESSAGE);
  } else throw new Error(READ_ERROR_MESSAGE);
  const owner = scopeOwner(expected.scope)!;
  await serial(owner, async () => {
    if (await accountDeleted(owner)) throw new Error(DELETED_ERROR_MESSAGE);
    if (await AsyncStorage.getItem(expected.key) !== expected.raw) throw new Error(CONFLICT_ERROR_MESSAGE);
    if (await accountDeleted(owner)) throw new Error(DELETED_ERROR_MESSAGE);
  });
}

export async function validateChatDraftResume(scope: string, candidate: SavedChatDraft): Promise<void> {
  const expected = { ...candidate };
  if (scope === expected.scope || !sameConversation(scope, expected.scope)) throw new Error(READ_ERROR_MESSAGE);
  await validateSavedDraft(expected);
}

async function validateSavedDraft(expected: SavedChatDraft): Promise<void> {
  const owner = scopeOwner(expected.scope)!;
  await serial(owner, async () => {
    if (await accountDeleted(owner)) throw new Error(DELETED_ERROR_MESSAGE);
    const raw = await AsyncStorage.getItem(ROOT + expected.scope);
    const text = decode(await readStoredRecord(ROOT + expected.scope, raw), expected.scope);
    if (raw !== expected.raw || text !== expected.text || !text?.trim()) throw new Error(CONFLICT_ERROR_MESSAGE);
    if (await accountDeleted(owner)) throw new Error(DELETED_ERROR_MESSAGE);
  });
}

export async function validateAccountChatDraft(mode: string, userId: string, candidate: SavedChatDraft | ChatDraftRecoveryTarget): Promise<void> {
  const expected = { ...candidate }, owner = accountOwner(mode, userId);
  if (scopeOwner(expected.scope) !== owner || typeof expected.raw !== "string") throw new Error(READ_ERROR_MESSAGE);
  if ("kind" in expected) await validateRecoveryTarget(expected);
  else await validateSavedDraft(expected);
}

function recoveryDataKey(key: string, scope: string): boolean {
  if (key === ROOT + scope) return true;
  if (!key.startsWith(BACKUP_ROOT)) return false;
  try {
    const address = JSON.parse(key.slice(BACKUP_ROOT.length));
    return Array.isArray(address) && address.length === 2 && address[0] === scope && validOwner(address[1])
      && JSON.stringify(address) === key.slice(BACKUP_ROOT.length);
  } catch { return false; }
}

async function captureRecoveryData(owner: string, scope: string, isCurrent: () => boolean): Promise<ChatDraftDataReview> {
  if (!isCurrent() || await accountDeleted(owner)) throw new Error(DELETED_ERROR_MESSAGE);
  const records: ChatDraftDataReview["records"] = [];
  let size = 0;
  for (const key of [...await AsyncStorage.getAllKeys()].sort()) {
    if (!recoveryDataKey(key, scope)) continue;
    if (!isCurrent()) throw new Error(DELETED_ERROR_MESSAGE);
    const raw = await AsyncStorage.getItem(key);
    if (raw === null) continue;
    size += raw.length + key.length;
    // Never silently truncate an archive or allocate an unbounded export.
    if (records.length >= 64 || size > 1000000) throw new Error("Could not create your data export.");
    records.push({ key, raw });
  }
  if (await accountDeleted(owner) || !isCurrent()) throw new Error(DELETED_ERROR_MESSAGE);
  if (!records.length) throw new Error(CONFLICT_ERROR_MESSAGE);
  const review = { scope, records };
  const disposals: UnreadableChatDraftCopy[] = [];
  for (const record of records) {
    const candidate = { ...record, scope };
    if (await canDisposeRecoveryCopy(candidate)) disposals.push(candidate);
  }
  if (await accountDeleted(owner) || !isCurrent()) throw new Error(DELETED_ERROR_MESSAGE);
  reviewedDisposals.set(review, disposals);
  return review;
}

export async function inspectChatDraftData(mode: string, userId: string, scope: string, isCurrent: () => boolean): Promise<ChatDraftDataReview> {
  const owner = accountOwner(mode, userId);
  if (scopeOwner(scope) !== owner) throw new Error(READ_ERROR_MESSAGE);
  return serial(owner, () => captureRecoveryData(owner, scope, isCurrent));
}

export async function readChatDraftDataExport(mode: string, userId: string, candidate: ChatDraftDataReview, isCurrent: () => boolean): Promise<string> {
  const owner = accountOwner(mode, userId), scope = candidate.scope;
  if (scopeOwner(scope) !== owner || !Array.isArray(candidate.records) || !candidate.records.length || candidate.records.length > 64) throw new Error(READ_ERROR_MESSAGE);
  const expected = candidate.records.map(record => ({ ...record }));
  if (expected.some(record => typeof record.key !== "string" || typeof record.raw !== "string" || !recoveryDataKey(record.key, scope))
    || new Set(expected.map(record => record.key)).size !== expected.length) throw new Error(READ_ERROR_MESSAGE);
  return serial(owner, async () => {
    const actual = await captureRecoveryData(owner, scope, isCurrent);
    if (JSON.stringify(actual.records) !== JSON.stringify(expected)) throw new Error(CONFLICT_ERROR_MESSAGE);
    return JSON.stringify({ version: 1, kind: "chat-draft-recovery", records: actual.records }, null, 2) + "\n";
  });
}

function isUnreadableRecoveryCopy(candidate: UnreadableChatDraftCopy): boolean {
  if (!scopeOwner(candidate.scope) || typeof candidate.key !== "string" || typeof candidate.raw !== "string"
    || !candidate.key.startsWith(BACKUP_ROOT) || !recoveryDataKey(candidate.key, candidate.scope)) return false;
  try {
    const parsed = JSON.parse(candidate.raw);
    if (parsed && typeof parsed === "object" && ("format" in parsed || "combined" in parsed)) return false;
    const [, id] = JSON.parse(candidate.key.slice(BACKUP_ROOT.length));
    const text = recoveryTexts(candidate.raw, candidate.scope, id);
    return !text.current.trim() && !text.saved?.trim();
  } catch { return !candidate.raw.startsWith('{"format":'); }
}

async function canDisposeRecoveryCopy(candidate: UnreadableChatDraftCopy): Promise<boolean> {
  if (!scopeOwner(candidate.scope) || typeof candidate.key !== "string" || typeof candidate.raw !== "string"
    || !candidate.key.startsWith(BACKUP_ROOT) || !recoveryDataKey(candidate.key, candidate.scope)) return false;
  let value: string;
  try { value = (await readStoredRecord(candidate.key, candidate.raw))!; }
  catch { return false; } // A missing key or damaged ciphertext is not a discardable legacy record.
  try {
    const [, id] = JSON.parse(candidate.key.slice(BACKUP_ROOT.length));
    const { texts, originalUnavailable } = await readRecoveryValue(value, candidate.scope, id);
    return !originalUnavailable && !texts.current.trim() && !texts.saved?.trim();
  } catch { return isUnreadableRecoveryCopy({ ...candidate, raw: value }); }
}

export function unreadableChatDraftCopies(review: ChatDraftDataReview): UnreadableChatDraftCopy[] {
  const reviewed = reviewedDisposals.get(review);
  if (reviewed) return reviewed.map(candidate => ({ ...candidate }));
  return review.records.map(record => ({ ...record, scope: review.scope })).filter(isUnreadableRecoveryCopy);
}

export async function deleteUnreadableChatDraftCopy(mode: string, userId: string, candidate: UnreadableChatDraftCopy, isCurrent: () => boolean): Promise<void> {
  const expected = { ...candidate }, owner = accountOwner(mode, userId);
  // Only a canonical backup address can authorize disposal, never an active draft or send receipt.
  if (scopeOwner(expected.scope) !== owner) throw new Error(READ_ERROR_MESSAGE);
  await serial(owner, async () => {
    if (!isCurrent() || await accountDeleted(owner)) throw new Error(DELETED_ERROR_MESSAGE);
    if (!await canDisposeRecoveryCopy(expected)) throw new Error(READ_ERROR_MESSAGE);
    const raw = await AsyncStorage.getItem(expected.key);
    if (raw !== null && raw !== expected.raw) throw new Error(CONFLICT_ERROR_MESSAGE);
    if (await accountDeleted(owner) || !isCurrent()) throw new Error(DELETED_ERROR_MESSAGE);
    if (raw === null) return;
    try { await AsyncStorage.removeItem(expected.key); }
    catch (error) { if (await AsyncStorage.getItem(expected.key) !== null) throw error; }
    if (await AsyncStorage.getItem(expected.key) !== null) throw new Error(CONFLICT_ERROR_MESSAGE);
    if (await accountDeleted(owner) || !isCurrent()) throw new Error(DELETED_ERROR_MESSAGE);
  });
}

// Called only for an acknowledged outbox entry. Legacy entries have no authority to clear drafts.
export async function finalizeChatDraft(binding: ChatDraftBinding): Promise<boolean> {
  if (!isChatDraftBinding(binding)) throw new Error(READ_ERROR_MESSAGE);
  const captured = { ...binding };
  // Keep legacy receipts too: they may be needed to prove a draft's project later.
  const owner = scopeOwner(captured.scope);
  if (!owner) throw new Error(READ_ERROR_MESSAGE);
  return serial(owner, async () => {
    if (await accountDeleted(owner)) throw new Error(DELETED_ERROR_MESSAGE);
    const key = ROOT + captured.scope;
    const before = await AsyncStorage.getItem(key);
    const value = await readStoredRecord(key, before);
    decode(value, captured.scope);
    if (before === null) return false;
    const record = JSON.parse(value!);
    const clearText = !captured.preserveText && record.generation === captured.generation;
    if (!clearText && record.contextConsumed === true) {
      if (await accountDeleted(owner)) throw new Error(DELETED_ERROR_MESSAGE);
      finalizationListeners.get(captured.scope)?.forEach(listener => listener(before, before, captured, value!, value!));
      return record.text === "";
    }
    const after = JSON.stringify(clearText
      ? { version: 1, scope: captured.scope, text: "", generation: Crypto.randomUUID(), retiredGeneration: captured.generation, contextConsumed: true }
      : { ...record, contextConsumed: true });
    if (await accountDeleted(owner)) throw new Error(DELETED_ERROR_MESSAGE);
    const stored = await writeStoredRecord(key, before, after, owner);
    finalizationListeners.get(captured.scope)?.forEach(listener => listener(before, stored, captured, after, value!));
    return clearText;
  });
}

async function eraseOwnedDrafts(owner: string) {
  const keys = await AsyncStorage.getAllKeys();
  for (const key of keys) {
    let owned = key.startsWith(ROOT) && scopeOwner(key.slice(ROOT.length)) === owner;
    if (key.startsWith(BACKUP_ROOT)) {
      try {
        const parts = JSON.parse(key.slice(BACKUP_ROOT.length));
        owned = Array.isArray(parts) && parts.length === 2 && typeof parts[0] === "string" && typeof parts[1] === "string"
          && JSON.stringify(parts) === key.slice(BACKUP_ROOT.length) && scopeOwner(parts[0]) === owner;
      } catch { /* Unrecognized addresses do not authorize deletion. */ }
    }
    if (!owned) continue;
    try { await AsyncStorage.removeItem(key); }
    catch (error) { if (await AsyncStorage.getItem(key) !== null) throw error; }
  }
  // Do not report complete erasure while older, unprovable data still need review.
  if (hasUnlinkedDraft(keys, owner)) throw new Error(READ_ERROR_MESSAGE);
}

// Capturing is non-destructive. Invoke only after a validated live deletion receipt.
export function captureChatDraftDeletion(userId: string): () => Promise<void> {
  const owner = accountOwner("live", userId);
  const remove = async () => {
    retired.add(owner);
    pendingDeletions.set(owner, remove);
    retirementListeners.get(owner)?.forEach(callback => callback());
    // Persist intent before waiting for an older payload write, which may hang.
    const marker = DELETION_ROOT + owner;
    try { await AsyncStorage.setItem(marker, DELETED); }
    catch (error) { if (await AsyncStorage.getItem(marker) !== DELETED) throw error; }
    await serial(owner, () => eraseOwnedDrafts(owner));
    pendingDeletions.delete(owner);
  };
  return remove;
}

export async function retryChatDraftDeletions(): Promise<boolean> {
  let complete = true;
  for (const retry of pendingDeletions.values()) { try { await retry(); } catch { complete = false; } }
  for (const key of await AsyncStorage.getAllKeys()) {
    if (!key.startsWith(DELETION_ROOT)) continue;
    const owner = key.slice(DELETION_ROOT.length);
    try {
      const parts: unknown = JSON.parse(owner);
      if (!Array.isArray(parts) || parts.length !== 3 || parts[0] !== "live" || !validOwner(parts[1]) || !isChatDraftProject(parts[2])
        || JSON.stringify(parts) !== owner) { complete = false; continue; }
      if (parts[2] !== getChatDraftProject()) continue;
      await serial(owner, async () => {
        const raw = await AsyncStorage.getItem(key);
        if (raw === DELETED) await eraseOwnedDrafts(owner);
        else if (raw !== null) complete = false;
      });
    } catch { complete = false; }
  }
  return complete && pendingDeletions.size === 0;
}

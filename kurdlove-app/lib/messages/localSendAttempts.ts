import type { ChatMessage } from "@/types/domain";
import { isChatMessage } from "@/lib/messages/localThreads";
import { isChatDraftBinding, type ChatDraftBinding } from "@/lib/messages/chatDraftBinding";
import { getChatDraftProject } from "@/lib/messages/chatDraftProject";
import { checkedLocalMessageStorageKey, localMessageStorageKey, readLocalMessageStorage, withLocalMessageStorageLock, writeLocalMessageStorage } from "@/lib/messages/localMessageStorage";

type Receipt = { id: string; draft?: ChatDraftBinding; confirmed?: true };
type Journal = { messages: ChatMessage[]; receipts: Receipt[]; raw: string | null };

const chains = new Map<string, Promise<unknown>>();

function unreadable(): never {
  throw new Error("Saved messages could not be read. Nothing was deleted.");
}

function fingerprint(message: ChatMessage) {
  return JSON.stringify(Object.entries(message)
    .filter(([key, value]) => key !== "id" && key !== "timestamp" && value !== undefined)
    .sort(([a], [b]) => a.localeCompare(b)));
}

function validBinding(value: unknown, owner: string, recipient: string): value is ChatDraftBinding {
  const project = getChatDraftProject();
  if (!project || !isChatDraftBinding(value, undefined, undefined, project)) return false;
  const parts = JSON.parse(value.scope);
  return parts[0] === "local" && parts[1] === owner && parts[2] === recipient;
}

function attemptFingerprint(message: ChatMessage, draft?: ChatDraftBinding) {
  return JSON.stringify([fingerprint(message), draft?.scope, draft?.generation, Boolean(draft?.preserveText)]);
}

function storageKey(owner: string, recipient: string) {
  // This journal is exclusively for local/demo conversations, never live accounts.
  return localMessageStorageKey("attempts", owner, recipient);
}

async function mutate<T>(key: string, run: () => Promise<T>) {
  const operation = (chains.get(key) ?? Promise.resolve()).catch(() => undefined)
    .then(() => withLocalMessageStorageLock(key, run));
  chains.set(key, operation);
  try { return await operation; }
  finally { if (chains.get(key) === operation) chains.delete(key); }
}

async function read(key: string, owner: string, recipient: string): Promise<Journal> {
  try {
    if (await checkedLocalMessageStorageKey("attempts", owner, recipient) !== key) return unreadable();
    const { value, raw } = await readLocalMessageStorage(key, validateJournal);
    if (value === null) return { messages: [], receipts: [], raw };
    return { ...value, raw };
  } catch { return unreadable(); }

  function validateJournal(value: unknown) {
    const saved = value as { version?: number; owner?: string; recipient?: string; messages?: unknown; receipts?: unknown } | null;
    if (saved?.version !== 1 || saved.owner !== owner || saved.recipient !== recipient
      || !Array.isArray(saved.messages) || saved.messages.length > 50
      || !saved.messages.every((message: unknown) => isChatMessage(message) && Boolean(message.id.trim()))
      || new Set(saved.messages.map((message: ChatMessage) => message.id)).size !== saved.messages.length) return unreadable();
    const receipts = saved.receipts === undefined ? [] : saved.receipts;
    const messages = saved.messages as ChatMessage[];
    if (!Array.isArray(receipts) || receipts.length > saved.messages.length
      || !receipts.every((receipt: Receipt) => receipt && typeof receipt === "object" && !Array.isArray(receipt)
        && typeof receipt.id === "string" && messages.some((message: ChatMessage) => message.id === receipt.id)
        && (receipt.confirmed === undefined || receipt.confirmed === true)
        && (receipt.draft === undefined || validBinding(receipt.draft, owner, recipient)))
      || new Set(receipts.map((receipt: Receipt) => receipt.id)).size !== receipts.length
      || new Set(messages.map((message: ChatMessage) => attemptFingerprint(message,
        receipts.find((receipt: Receipt) => receipt.id === message.id)?.draft))).size !== saved.messages.length) return unreadable();
    return { messages, receipts: receipts as Receipt[] };
  }
}

async function write(key: string, owner: string, recipient: string, previous: Journal, journal: Pick<Journal, "messages" | "receipts">, isCurrent?: () => boolean): Promise<Journal> {
  if (await checkedLocalMessageStorageKey("attempts", owner, recipient) !== key) return unreadable();
  const { messages, receipts } = journal;
  const raw = JSON.stringify({ version: 1, owner, recipient, messages, receipts });
  const stored = await writeLocalMessageStorage(key, previous.raw, raw, () => {
    if (isCurrent && !isCurrent()) throw new Error("Could not finish this request. It may already be saved. Try again.");
  }, true);
  return { messages, receipts, raw: stored };
}

// A manual retry after remount/restart reuses the persisted operation identity.
export function createLocalSendAttempts() {
  return {
    async loadUnbound(owner: string, recipient: string) {
      const key = storageKey(owner, recipient);
      return mutate(key, async () => {
        const journal = await read(key, owner, recipient);
        return journal.messages.filter(message => !journal.receipts.find(receipt => receipt.id === message.id)?.draft)
          .map(message => ({ ...message }));
      });
    },
    // A user must review the saved payload. It never acquires authority over a draft.
    async retryUnbound(owner: string, recipient: string, expected: ChatMessage,
      deliver: (message: ChatMessage) => Promise<unknown>, isCurrent: () => boolean) {
      const key = storageKey(owner, recipient);
      if (!isChatMessage(expected)) return unreadable();
      const reviewed = { ...expected };
      return mutate(key, async () => {
        if (!isCurrent()) return false;
        let journal = await read(key, owner, recipient);
        if (!isCurrent()) return false;
        const message = journal.messages.find(item => item.id === reviewed.id);
        if (!message) return true;
        const receipt = journal.receipts.find(item => item.id === message.id);
        if (receipt?.draft || message.senderId !== "me" || message.timestamp !== reviewed.timestamp
          || fingerprint(message) !== fingerprint(reviewed)) return unreadable();
        if (!receipt?.confirmed) {
          await deliver({ ...message });
          if (!isCurrent()) return false;
          journal = await write(key, owner, recipient, journal, { ...journal,
            receipts: [...journal.receipts.filter(item => item.id !== message.id), { id: message.id, confirmed: true }] }, isCurrent);
        }
        if (!isCurrent()) return false;
        await write(key, owner, recipient, journal, { messages: journal.messages.filter(item => item.id !== message.id),
          receipts: journal.receipts.filter(item => item.id !== message.id) }, isCurrent);
        return true;
      });
    },
    async prepare(owner: string, recipient: string, candidate: ChatMessage, draft?: ChatDraftBinding) {
      const key = storageKey(owner, recipient);
      if (!isChatMessage(candidate) || !candidate.id.trim()) return unreadable();
      if (draft !== undefined && !validBinding(draft, owner, recipient)) return unreadable();
      const binding = draft ? { ...draft } : undefined;
      const message = { ...candidate };
      const identity = attemptFingerprint(message, binding);
      return mutate(key, async () => {
        const journal = await read(key, owner, recipient);
        const pending = journal.messages;
        const bindingFor = (id: string) => journal.receipts.find(receipt => receipt.id === id)?.draft;
        if (binding && pending.some(item => !bindingFor(item.id) && fingerprint(item) === fingerprint(message))) {
          throw new Error("A previous message is still pending. Retry it before sending again.");
        }
        const existing = pending.find(item => attemptFingerprint(item, bindingFor(item.id)) === identity);
        if (existing) return existing;
        if (pending.some(item => item.id === message.id)) return unreadable();
        if (pending.length >= 50) throw new Error("Too many pending messages. Reconnect before sending more.");
        await write(key, owner, recipient, journal, { messages: [...pending, message],
          receipts: binding ? [...journal.receipts, { id: message.id, draft: binding }] : journal.receipts });
        return message;
      });
    },
    async confirm(owner: string, recipient: string, id: string) {
      const key = storageKey(owner, recipient);
      return mutate(key, async () => {
        const journal = await read(key, owner, recipient);
        if (!journal.messages.some(message => message.id === id)) return unreadable();
        const receipt = journal.receipts.find(item => item.id === id);
        if (receipt?.confirmed) return;
        await write(key, owner, recipient, journal, { ...journal,
          receipts: [...journal.receipts.filter(item => item.id !== id), { ...receipt, id, confirmed: true }] });
      });
    },
    // Only settle durable acknowledgements. Never send pending messages on mount.
    async recoverConfirmed(owner: string, recipient: string, finalize: (draft: ChatDraftBinding) => Promise<unknown>, isCurrent: () => boolean) {
      const key = storageKey(owner, recipient);
      return mutate(key, async () => {
        if (!isCurrent()) return;
        let journal = await read(key, owner, recipient);
        for (const receipt of journal.receipts) {
          if (!isCurrent()) return;
          if (!receipt.confirmed) continue;
          if (receipt.draft) await finalize({ ...receipt.draft });
          if (!isCurrent()) return;
          journal = await write(key, owner, recipient, journal, { messages: journal.messages.filter(item => item.id !== receipt.id),
            receipts: journal.receipts.filter(item => item.id !== receipt.id) }, isCurrent);
        }
      });
    },
    async complete(owner: string, recipient: string, id: string) {
      const key = storageKey(owner, recipient);
      return mutate(key, async () => {
        const journal = await read(key, owner, recipient);
        if (!journal.messages.some(item => item.id === id)) return;
        const receipt = journal.receipts.find(item => item.id === id);
        if (receipt?.draft && !receipt.confirmed) return unreadable();
        await write(key, owner, recipient, journal, { messages: journal.messages.filter(item => item.id !== id),
          receipts: journal.receipts.filter(item => item.id !== id) });
      });
    },
  };
}

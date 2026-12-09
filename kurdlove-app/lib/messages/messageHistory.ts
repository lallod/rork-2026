import type { LiveMessage, SupabaseMessageRow } from "@/lib/api/social";
import { toLiveUserId } from "@/lib/api/userIds";

function fail(): never {
  throw new Error("Could not load messages. Try again.");
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail();
  return value as Record<string, unknown>;
}

function id(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

function date(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
}

function optional(row: Record<string, unknown>, fields: string[], check: (value: unknown) => boolean) {
  if (fields.some(field => row[field] != null && !check(row[field]))) fail();
}

function list(value: unknown, limit: number): unknown[] {
  if (!Array.isArray(value) || value.length > limit) return fail();
  return Array.from(value);
}

function shared(row: Record<string, unknown>, prefix: "snake" | "camel", textMetadata = false) {
  const [type, entityId, title, image, meta] = prefix === "snake"
    ? ["shared_entity_type", "shared_entity_id", "shared_entity_title", "shared_entity_image", "shared_entity_meta"]
    : ["sharedEntityType", "sharedEntityId", "sharedEntityTitle", "sharedEntityImage", "sharedEntityMeta"];
  optional(row, [entityId], id);
  optional(row, [title, image], value => typeof value === "string");
  if (row[meta] != null && !(textMetadata && typeof row[meta] === "string")) record(row[meta]);
  if (row[type] == null) {
    if (row[entityId] != null || row[title] != null || row[image] != null) fail();
  } else if (!["service", "event", "profile", "post"].includes(row[type] as string) || !id(row[entityId])) fail();
}

function common(row: Record<string, unknown>, textField: string, timeField: string, typeField: string, seen: Set<string>) {
  if (!id(row.id) || seen.has(row.id) || typeof row[textField] !== "string" || !date(row[timeField])
    || !["text", "image", "voice", "gif"].includes(row[typeField] as string)
    || row.deleted_at != null || row.deletedAt != null) fail();
  seen.add(row.id);
}

function chronological<T>(rows: T[], time: (row: T) => string, rowId: (row: T) => string): T[] {
  return rows.slice().sort((a, b) => compareMessageTimes(time(a), time(b))
    || (rowId(a) < rowId(b) ? -1 : rowId(a) > rowId(b) ? 1 : 0));
}

export function compareMessageTimes(a: string, b: string): number {
  const seconds = Math.floor(Date.parse(a) / 1000) - Math.floor(Date.parse(b) / 1000);
  // PostgreSQL timestamps retain microseconds; Date.parse alone loses that ordering.
  const fraction = (value: string) => Number((value.match(/\.(\d+)/)?.[1] ?? "").padEnd(9, "0"));
  return seconds || fraction(a) - fraction(b);
}

export type MessageHistoryCursor = { id: string; createdAt: string; conversationId: string };

export function requireMessageHistoryCursor(value: MessageHistoryCursor): MessageHistoryCursor {
  const row = record(value);
  if (!id(row.id) || !id(row.conversationId) || !date(row.createdAt)
    || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(row.id) || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(row.conversationId)
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(row.createdAt)) fail();
  return { id: row.id, createdAt: row.createdAt, conversationId: row.conversationId };
}

export function requireHistoryMessageId(value: string): string {
  if (!id(value) || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)) fail();
  return value;
}

export function requireSyntheticHistoryCursor(value: MessageHistoryCursor, recipientId: string): MessageHistoryCursor {
  if (value.conversationId !== `ai-chat:${recipientId}`) fail();
  requireMessageHistoryCursor({ ...value, conversationId: recipientId });
  return { id: value.id, createdAt: value.createdAt, conversationId: value.conversationId };
}

export function requireOlderHistoryRows(rows: SupabaseMessageRow[], before?: MessageHistoryCursor): SupabaseMessageRow[] {
  if (before && rows.some(row => compareMessageTimes(row.created_at, before.createdAt) > 0
    || (compareMessageTimes(row.created_at, before.createdAt) === 0 && row.id >= before.id))) fail();
  return rows;
}

export function requireHistoryConversationIds(value: unknown, limit: number, allowed?: string[]): string[] {
  const seen = new Set<string>();
  for (const item of list(value, limit)) {
    const row = record(item);
    if (!id(row.conversation_id) || seen.has(row.conversation_id) || (allowed && !allowed.includes(row.conversation_id))) fail();
    seen.add(row.conversation_id);
  }
  return [...seen];
}

export function requireHistoryParticipants(value: unknown, conversationId: string, ownerId: string, expectedRecipient?: string): string {
  const rows = list(value, 2).map(record);
  if (!id(conversationId) || !id(ownerId) || rows.length !== 2
    || rows.some(row => row.conversation_id !== conversationId || !id(row.user_id))
    || new Set(rows.map(row => row.user_id)).size !== 2
    || !rows.some(row => row.user_id === ownerId)) fail();
  const recipient = rows.find(row => row.user_id !== ownerId)!.user_id as string;
  if (expectedRecipient !== undefined && recipient !== expectedRecipient) fail();
  return recipient;
}

export function requireSupabaseHistoryRows(value: unknown, ownerId: string, recipientId: string, conversationId: string, limit: number): SupabaseMessageRow[] {
  const seen = new Set<string>();
  const rows = list(value, limit).map(item => {
    const row = record(item);
    common(row, "body", "created_at", "message_type", seen);
    if (row.conversation_id !== conversationId || (row.sender_id !== ownerId && row.sender_id !== recipientId)) fail();
    optional(row, ["read_at"], date);
    optional(row, ["client_message_id", "media_asset_id"], id);
    optional(row, ["media_uri"], value => typeof value === "string");
    shared(row, "snake");
    return { ...row } as SupabaseMessageRow;
  });
  return chronological(rows, row => row.created_at, row => row.id);
}

export function requireSyntheticHistoryRows(value: unknown, ownerId: string, recipientId: string, limit: number): Record<string, unknown>[] {
  const seen = new Set<string>();
  const rows = list(value, limit).map(item => {
    const envelope = record(item);
    const row = record(Object.hasOwn(envelope, "message") ? envelope.message : envelope);
    common(row, "text", "createdAt", "type", seen);
    if (row.senderId !== ownerId || row.recipientId !== recipientId || row.conversationId !== `ai-chat:${recipientId}` || row.read !== true) fail();
    optional(row, ["mediaAssetId", "clientMessageId"], id);
    optional(row, ["mediaUri"], value => typeof value === "string");
    shared(row, "camel", true);
    return { ...row };
  });
  return chronological(rows, row => row.createdAt as string, row => row.id as string);
}

export function requireSyntheticHistoryPage(value: unknown, ownerId: string, recipientId: string, limit: number,
  before?: MessageHistoryCursor, messageId?: string): { rows: Record<string, unknown>[]; hasMore: boolean } {
  const page = record(value);
  const rows = requireSyntheticHistoryRows(page.messages, ownerId, recipientId, messageId ? 1 : limit);
  if (typeof page.hasMore !== "boolean" || (page.hasMore && (messageId || rows.length !== limit))) fail();
  if (rows.some(row => (messageId && row.id !== messageId) || (before
    && (compareMessageTimes(row.createdAt as string, before.createdAt) > 0
      || (compareMessageTimes(row.createdAt as string, before.createdAt) === 0 && (row.id as string) >= before.id))))) fail();
  return { rows, hasMore: page.hasMore };
}

export function completeLegacySyntheticPage(value: unknown, ownerId: string, recipientId: string, limit: number,
  before?: MessageHistoryCursor, messageId?: string): { rows: Record<string, unknown>[]; hasMore: boolean } {
  const rows = requireSyntheticHistoryRows(value, ownerId, recipientId, 500);
  // The old endpoint returns the oldest 500, so a full result cannot prove completeness.
  if (rows.length === 500) throw new Error("This chat needs a server update to load its full history.");
  const selected = rows.filter(row => (!messageId || row.id === messageId) && (!before
    || compareMessageTimes(row.createdAt as string, before.createdAt) < 0
    || (compareMessageTimes(row.createdAt as string, before.createdAt) === 0 && (row.id as string) < before.id)));
  return { rows: selected.slice(-limit), hasMore: selected.length > limit };
}

function apiParticipant(value: unknown): string {
  if (!id(value) || value === "me" || value === "self") return fail();
  const unprefixed = value.replace(/^api-person-/, "");
  if (!id(unprefixed) || unprefixed === "me" || unprefixed === "self") return fail();
  return toLiveUserId(unprefixed);
}

export function requireApiHistoryRows(value: unknown, ownerId: string, recipientId: string, limit: number): LiveMessage[] {
  const owner = apiParticipant(ownerId), recipient = apiParticipant(recipientId), seen = new Set<string>();
  const rows = list(value, limit).map(item => {
    const row = record(item);
    common(row, "text", "createdAt", "type", seen);
    const sender = apiParticipant(row.senderId), target = apiParticipant(row.recipientId);
    if (!((sender === owner && target === recipient) || (sender === recipient && target === owner)) || typeof row.read !== "boolean") fail();
    optional(row, ["conversationId", "clientMessageId"], id);
    optional(row, ["mediaUri"], value => typeof value === "string");
    let shares = 0;
    for (const kind of ["Service", "Event", "Profile", "Post"]) {
      const entityId = `shared${kind}Id`, name = `shared${kind}Name`, image = `shared${kind}Image`;
      optional(row, [entityId], id);
      optional(row, [name, image], value => typeof value === "string");
      if (row[entityId] != null) shares++;
      else if (row[name] != null || row[image] != null) fail();
    }
    if (shares > 1) fail();
    return { ...row, senderId: sender, recipientId: target } as unknown as LiveMessage;
  });
  return chronological(rows, row => row.createdAt, row => row.id);
}

export function requireApiHistoryId(value: unknown): string {
  if (!id(value) || value.length > 160 || /[\u0000-\u001f\u007f]/.test(value)) fail();
  return value;
}

export function requireApiHistoryCursor(value: MessageHistoryCursor, recipientId: string): MessageHistoryCursor {
  const row = record(value);
  if (row.conversationId !== apiParticipant(recipientId) || !date(row.createdAt)
    || new Date(row.createdAt).toISOString() !== row.createdAt) fail();
  return { id: requireApiHistoryId(row.id), createdAt: row.createdAt, conversationId: row.conversationId as string };
}

export function requireApiHistoryPage(value: unknown, ownerId: string, recipientId: string, limit: number,
  before?: MessageHistoryCursor, messageId?: string): { messages: LiveMessage[]; hasMore: boolean } {
  const page = record(value);
  const peer = apiParticipant(recipientId);
  if (page.userId !== apiParticipant(ownerId) || page.recipientId !== peer || typeof page.hasMore !== "boolean") fail();
  const messages = requireApiHistoryRows(page.data, ownerId, recipientId, messageId ? 1 : limit);
  if (page.hasMore && (messageId || messages.length !== limit)) fail();
  for (const message of messages) {
    requireApiHistoryId(message.id);
    if (new Date(message.createdAt).toISOString() !== message.createdAt
      || (messageId && message.id !== messageId) || (before && (compareMessageTimes(message.createdAt, before.createdAt) > 0
        || (compareMessageTimes(message.createdAt, before.createdAt) === 0 && message.id >= before.id)))) fail();
  }
  // The API addresses a thread by peer, not by the optional Prisma conversation ID.
  return { messages: messages.map(message => ({ ...message, conversationId: peer })), hasMore: page.hasMore };
}

export function requireHistoryReadReceipts(value: unknown, messages: SupabaseMessageRow[], ownerId: string, recipientId: string): Set<string> {
  const byId = new Map(messages.map(message => [message.id, message])), seen = new Set<string>(), read = new Set<string>();
  for (const item of list(value, messages.length * 2)) {
    const row = record(item), message = byId.get(row.message_id as string);
    const key = JSON.stringify([row.message_id, row.user_id]);
    if (!message || !date(row.read_at) || (row.user_id !== ownerId && row.user_id !== recipientId) || seen.has(key)) fail();
    seen.add(key);
    // A sender reading their own message is not a recipient read receipt.
    if (row.user_id !== message.sender_id) read.add(message.id);
  }
  return read;
}

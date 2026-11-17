import { withPublicationAccount } from "./publicationAccount";
import { isEventHostId } from "./eventHosting";

export type EventUpdateCursor = { at: string; id: string };
export type EventUpdate = { id: string; updateId: string; message: string; createdAt: string; recipientCount: number | null };
export type EventUpdatesPage = { eventId: string; viewerId: string; ownerId: string; title: string; eligibleCount: number; canSend: boolean; items: EventUpdate[]; nextCursor: EventUpdateCursor | null };
export type EventUpdateRequest = { id: string; message: string };
export type EventUpdateReceipt = { id: string; eventId: string; senderId: string; message: string; createdAt: string; recipientCount: number };
const record = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const date = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && [...v].length <= 1000;
const invalid = () => new Error("Invalid event update response");
export class EventUpdateRejectedError extends Error {
  constructor() { super("Event update was not sent."); }
}

export function validateEventUpdatesPage(v: unknown, eventId: string, userId: string, before: EventUpdateCursor | null): EventUpdatesPage {
  if (!record(v) || v.eventId !== eventId || v.viewerId !== userId || !isEventHostId(v.ownerId)
    || typeof v.title !== "string" || !count(v.eligibleCount) || typeof v.canSend !== "boolean"
    || (v.canSend && (v.ownerId !== userId || v.eligibleCount < 1))
    || (v.ownerId !== userId && v.eligibleCount !== 0) || !Array.isArray(v.items) || v.items.length > 30) throw invalid();
  let previous = before;
  const seen = new Set<string>();
  for (const item of v.items) {
    if (!record(item) || !isEventHostId(item.id) || !isEventHostId(item.updateId) || !date(item.createdAt) || !text(item.message)
      || seen.has(item.updateId) || (v.ownerId === userId ? !count(item.recipientCount) || item.recipientCount < 1 || item.id !== item.updateId : item.recipientCount !== null)
      || (previous && (Date.parse(item.createdAt) > Date.parse(previous.at) || (item.createdAt === previous.at && item.id >= previous.id)))) throw invalid();
    seen.add(item.updateId); previous = { at: item.createdAt, id: item.id };
  }
  if (v.nextCursor !== null && (!record(v.nextCursor) || v.items.length !== 30 || v.nextCursor.at !== previous?.at || v.nextCursor.id !== previous?.id)) throw invalid();
  return v as EventUpdatesPage;
}

export function validateEventUpdateReceipt(v: unknown, eventId: string, userId: string, request: EventUpdateRequest): EventUpdateReceipt {
  if (!record(v) || v.id !== request.id || v.eventId !== eventId || v.senderId !== userId || v.message !== request.message
    || !date(v.createdAt) || !count(v.recipientCount) || v.recipientCount < 1) throw invalid();
  return v as EventUpdateReceipt;
}

export async function fetchEventUpdates(eventId: string, userId: string, before: EventUpdateCursor | null = null): Promise<EventUpdatesPage> {
  if (!isEventHostId(eventId) || !isEventHostId(userId) || (before && (!date(before.at) || !isEventHostId(before.id)))) throw invalid();
  return withPublicationAccount(userId, async account => {
    const result = await account.client.rpc("get_event_updates", { p_event_id: eventId, p_before_at: before?.at ?? null, p_before_id: before?.id ?? null });
    account.assertCurrent();
    if (result.error) throw result.error;
    return validateEventUpdatesPage(result.data, eventId, account.userId, before);
  });
}

export async function sendEventUpdate(eventId: string, userId: string, request: EventUpdateRequest): Promise<EventUpdateReceipt> {
  if (!isEventHostId(eventId) || !isEventHostId(userId) || !isEventHostId(request.id) || !text(request.message) || request.message !== request.message.trim()) throw invalid();
  return withPublicationAccount(userId, async account => {
    let writeError: unknown;
    try {
      const result = await account.client.rpc("send_event_update", { p_event_id: eventId, p_request_id: request.id, p_message: request.message });
      writeError = result.error;
    } catch (error) { writeError = error; }
    account.assertCurrent();
    // Read the exact receipt after a lost reply. Retrying the same request cannot create another announcement.
    const result = await account.client.rpc("get_event_update_receipt", { p_event_id: eventId, p_request_id: request.id });
    account.assertCurrent();
    if (result.error) throw result.error;
    if (result.data !== null) return validateEventUpdateReceipt(result.data, eventId, account.userId, request);
    if (record(writeError) && ["42501", "22023", "PT409", "PT429"].includes(writeError.code as string)) throw new EventUpdateRejectedError();
    throw writeError ?? invalid();
  });
}

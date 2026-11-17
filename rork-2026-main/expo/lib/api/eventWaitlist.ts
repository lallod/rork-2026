import * as Crypto from "expo-crypto";
import { withPublicationAccount } from "./publicationAccount";
import { isEventHostId } from "./eventHosting";

export type WaitlistAction = "join" | "leave" | "admit" | "remove";
export type WaitlistTarget = { userId: string; createdAt: string | null; revision: number };
export type WaitlistEntry = WaitlistTarget & { eventId: string; createdAt: string; status: string; joinedAt: string | null; actionId: string | null; actorId: string | null; action: WaitlistAction | null };
export type WaitlistGuest = WaitlistTarget & { createdAt: string; joinedAt: string; name: string | null; available: boolean };
export type WaitlistCursor = { joinedAt: string; userId: string };
export type EventWaitlistPage = { eventId: string; viewerId: string; ownerId: string; title: string; status: "pending" | "approved"; capacity: number | null; going: number; waiting: number; open: boolean; canJoin: boolean; own: WaitlistEntry | null; position: number | null; headId: string | null; guests: WaitlistGuest[]; nextCursor: WaitlistCursor | null };
const record = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const date = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const action = (v: unknown): v is WaitlistAction => ["join", "leave", "admit", "remove"].includes(v as string);
const invalid = () => new Error("Invalid event waitlist response");
export class EventWaitlistConflictError extends Error {
  constructor() { super("Waitlist changed. Refresh and try again."); }
}
export function validateWaitlistEntry(v: unknown, eventId: string, userId: string): WaitlistEntry {
  if (!record(v) || v.eventId !== eventId || v.userId !== userId || !date(v.createdAt) || !count(v.revision)
    || typeof v.status !== "string" || !v.status || (v.joinedAt !== null && !date(v.joinedAt))
    || (v.status === "waitlisted" && !date(v.joinedAt)) || (v.status !== "waitlisted" && v.joinedAt !== null)
    || (v.actionId !== null && !isEventHostId(v.actionId)) || (v.actorId !== null && !isEventHostId(v.actorId))
    || (v.action !== null && !action(v.action))) throw invalid();
  return v as WaitlistEntry;
}
export function validateEventWaitlistPage(v: unknown, eventId: string, userId: string, after: WaitlistCursor | null): EventWaitlistPage {
  if (!record(v) || v.eventId !== eventId || v.viewerId !== userId || !isEventHostId(v.ownerId)
    || typeof v.title !== "string" || !["pending", "approved"].includes(v.status as string)
    || !count(v.going) || !count(v.waiting) || (v.capacity !== null && (!count(v.capacity) || v.capacity < 1))
    || typeof v.open !== "boolean" || typeof v.canJoin !== "boolean" || (v.status === "pending" && v.open)
    || !Array.isArray(v.guests) || v.guests.length > 30 || v.guests.length > v.waiting
    || (v.position !== null && (!count(v.position) || v.position < 1 || v.position > v.waiting))
    || (v.headId !== null && !isEventHostId(v.headId))) throw invalid();
  const own = v.own === null ? null : validateWaitlistEntry(v.own, eventId, userId);
  if (own?.status !== "waitlisted" && v.position !== null) throw invalid();
  if (v.ownerId !== userId && (v.guests.length || v.headId !== null || v.nextCursor !== null)) throw invalid();
  if (v.canJoin && (v.ownerId === userId || !v.open || v.capacity === null || ["going", "waitlisted"].includes(own?.status ?? ""))) throw invalid();
  const seen = new Set<string>(); let previous = after;
  for (const guest of v.guests) {
    if (!record(guest) || !isEventHostId(guest.userId) || !date(guest.createdAt) || !date(guest.joinedAt)
      || !count(guest.revision) || typeof guest.available !== "boolean" || (guest.name !== null && typeof guest.name !== "string")
      || (!guest.available && guest.name !== null) || seen.has(guest.userId)
      || (previous && (Date.parse(guest.joinedAt) < Date.parse(previous.joinedAt)
        || (guest.joinedAt === previous.joinedAt && guest.userId <= previous.userId)))) throw invalid();
    seen.add(guest.userId); previous = { joinedAt: guest.joinedAt, userId: guest.userId };
  }
  if (v.nextCursor !== null && (!record(v.nextCursor) || v.guests.length !== 30
    || v.nextCursor.userId !== previous?.userId || v.nextCursor.joinedAt !== previous?.joinedAt)) throw invalid();
  return v as EventWaitlistPage;
}
export async function fetchEventWaitlist(eventId: string, userId: string, after: WaitlistCursor | null = null): Promise<EventWaitlistPage> {
  if (!isEventHostId(eventId) || !isEventHostId(userId) || (after && (!isEventHostId(after.userId) || !date(after.joinedAt)))) throw invalid();
  return withPublicationAccount(userId, async account => {
    const result = await account.client.rpc("get_event_waitlist", { p_event_id: eventId, p_after_joined_at: after?.joinedAt ?? null, p_after_user_id: after?.userId ?? null });
    account.assertCurrent();
    if (result.error) throw result.error;
    return validateEventWaitlistPage(result.data, eventId, account.userId, after);
  });
}
export async function setEventWaitlist(eventId: string, userId: string, target: WaitlistTarget, desired: WaitlistAction): Promise<void> {
  if (!isEventHostId(eventId) || !isEventHostId(userId) || !isEventHostId(target.userId) || !count(target.revision)
    || target.revision >= 2147483647 || (target.createdAt !== null && !date(target.createdAt)) || !action(desired)
    || (target.createdAt === null && (desired !== "join" || target.revision !== 0))
    || (["join", "leave"].includes(desired) ? target.userId !== userId : target.userId === userId)) throw invalid();
  const actionId = Crypto.randomUUID();
  return withPublicationAccount(userId, async account => {
    let writeError: unknown;
    try {
      const result = await account.client.rpc("set_event_waitlist", { p_event_id: eventId, p_user_id: target.userId,
        p_created_at: target.createdAt, p_expected_revision: target.revision, p_action: desired, p_action_id: actionId });
      writeError = result.error;
    } catch (error) { writeError = error; }
    account.assertCurrent();
    // Confirm the exact stored action once; a missing acknowledgement never resends a mutation.
    const result = await account.client.rpc("get_event_waitlist_entry", { p_event_id: eventId, p_user_id: target.userId });
    account.assertCurrent();
    if (result.error) throw result.error;
    const saved = result.data === null ? null : validateWaitlistEntry(result.data, eventId, target.userId);
    const status = desired === "join" ? "waitlisted" : desired === "admit" ? "going" : "not_going";
    if (saved && (target.createdAt === null || saved.createdAt === target.createdAt) && saved.revision === target.revision + 1
      && saved.actionId === actionId && saved.actorId === account.userId && saved.action === desired && saved.status === status) return;
    if (record(writeError) && ["PT409", "P0001"].includes(writeError.code as string)) throw new EventWaitlistConflictError();
    throw writeError ?? invalid();
  });
}

import * as Crypto from "expo-crypto";
import { withPublicationAccount } from "./publicationAccount";

export type EventGuest = { userId: string; name: string | null; createdAt: string; checkedInAt: string | null; revision: number; available: boolean };
export type EventHostPage = { eventId: string; ownerId: string; title: string; status: "pending" | "approved"; capacity: number | null; going: number; checkedIn: number; guests: EventGuest[]; nextCursor: string | null };
export const isEventHostId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const date = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const invalid = () => new Error("Invalid event attendance response");

export class EventAttendanceConflictError extends Error {
  constructor() { super("Attendance changed. Refresh and try again."); }
}

export function validateEventHostPage(value: unknown, eventId: string, ownerId: string, after: string | null): EventHostPage {
  if (!record(value) || value.eventId !== eventId || value.ownerId !== ownerId || typeof value.title !== "string"
    || !["pending", "approved"].includes(value.status as string) || !count(value.going) || !count(value.checkedIn)
    || value.checkedIn > value.going || (value.capacity !== null && (!count(value.capacity) || value.capacity < 1))
    || !Array.isArray(value.guests) || value.guests.length > 30 || value.guests.length > value.going
    || (value.nextCursor !== null && !isEventHostId(value.nextCursor))) throw invalid();
  let previous = after;
  for (const guest of value.guests) {
    if (!record(guest) || !isEventHostId(guest.userId) || (previous !== null && guest.userId <= previous)
      || (guest.name !== null && typeof guest.name !== "string") || !date(guest.createdAt)
      || (guest.checkedInAt !== null && !date(guest.checkedInAt)) || !count(guest.revision)
      || typeof guest.available !== "boolean" || (!guest.available && guest.name !== null && guest.userId !== ownerId)) throw invalid();
    previous = guest.userId;
  }
  if (value.nextCursor !== null && (value.guests.length !== 30 || value.nextCursor !== previous)) throw invalid();
  return value as EventHostPage;
}

export async function fetchEventHostAttendance(eventId: string, ownerId: string, after: string | null = null): Promise<EventHostPage> {
  if (!isEventHostId(eventId) || !isEventHostId(ownerId) || (after !== null && !isEventHostId(after))) throw invalid();
  return withPublicationAccount(ownerId, async account => {
    const result = await account.client.rpc("get_event_host_attendance", { p_event_id: eventId, p_after_user_id: after });
    account.assertCurrent();
    if (result.error) throw result.error;
    return validateEventHostPage(result.data, eventId, account.userId, after);
  });
}

export async function setEventGuestCheckin(eventId: string, ownerId: string, guest: EventGuest, checkedIn: boolean): Promise<void> {
  if (!isEventHostId(eventId) || !isEventHostId(ownerId) || !isEventHostId(guest.userId) || guest.userId === ownerId
    || !date(guest.createdAt) || !count(guest.revision) || guest.revision >= 2147483647 || typeof checkedIn !== "boolean") throw invalid();
  const actionId = Crypto.randomUUID();
  return withPublicationAccount(ownerId, async account => {
    let writeError: unknown;
    try {
      const result = await account.client.rpc("set_event_guest_checkin", {
        p_event_id: eventId, p_user_id: guest.userId, p_created_at: guest.createdAt,
        p_expected_revision: guest.revision, p_checked_in: checkedIn, p_action_id: actionId,
      });
      writeError = result.error;
    } catch (error) { writeError = error; }
    account.assertCurrent();
    // A lost write reply is not a failed write. Confirm its exact receipt once, never resend.
    const result = await account.client.rpc("get_event_host_guest", { p_event_id: eventId, p_user_id: guest.userId });
    account.assertCurrent();
    if (result.error) throw result.error;
    const saved = result.data;
    if (record(saved) && saved.eventId === eventId && saved.ownerId === account.userId && saved.userId === guest.userId
      && saved.createdAt === guest.createdAt && saved.actionId === actionId && saved.revision === guest.revision + 1
      && (checkedIn ? date(saved.checkedInAt) : saved.checkedInAt === null)) return;
    if (record(writeError) && writeError.code === "PT409") throw new EventAttendanceConflictError();
    throw writeError ?? invalid();
  });
}

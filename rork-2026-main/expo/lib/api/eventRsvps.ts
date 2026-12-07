import type { Event } from "@/types/domain";
import { withPublicationAccount, type PublicationAccount } from "./publicationAccount";

export type EventRsvpConfirmation = Pick<Event, "id" | "isRsvp" | "attendees">;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const invalid = () => new Error("Invalid live event RSVP payload");

export function confirmEventRsvp(value: unknown, eventId: string, desired: boolean): EventRsvpConfirmation {
  if (typeof eventId !== "string" || !eventId || typeof desired !== "boolean"
    || !value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  const result = value as Record<string, unknown>;
  if (result.id !== eventId || result.isRsvp !== desired || typeof result.attendees !== "number"
    || !Number.isSafeInteger(result.attendees) || result.attendees < (desired ? 1 : 0)) throw invalid();
  return { id: eventId, isRsvp: desired, attendees: result.attendees };
}

async function requireAvailableEvent(account: PublicationAccount, eventId: string) {
  account.assertCurrent();
  const result = await account.client.from("events").select("id,status,deleted_at")
    .eq("id", eventId).eq("status", "approved").is("deleted_at", null).maybeSingle();
  account.assertCurrent();
  if (result.error) throw result.error;
  if (!result.data || result.data.id !== eventId || result.data.status !== "approved" || result.data.deleted_at !== null) {
    throw new Error("Event is not available");
  }
}

export async function setSupabaseEventRsvp(eventId: string, desired: boolean, expectedUserId: string): Promise<EventRsvpConfirmation> {
  if (typeof eventId !== "string" || !UUID.test(eventId) || typeof desired !== "boolean") throw invalid();
  return withPublicationAccount(expectedUserId, async (account) => {
    await requireAvailableEvent(account, eventId);
    let writeError: unknown;
    try {
      const result = desired
        ? await account.client.from("event_rsvps").upsert({ event_id: eventId, user_id: account.userId, status: "going" }, { onConflict: "event_id,user_id" })
        : await account.client.from("event_rsvps").delete().eq("event_id", eventId).eq("user_id", account.userId);
      writeError = result.error;
    } catch (error) { writeError = error; }
    account.assertCurrent();

    // A lost response may follow a committed write. Read once without replaying it.
    const own = await account.client.from("event_rsvps").select("event_id,user_id,status")
      .eq("event_id", eventId).eq("user_id", account.userId).maybeSingle();
    account.assertCurrent();
    if (own.error) throw own.error;
    const confirmed = desired
      ? own.data?.event_id === eventId && own.data.user_id === account.userId && own.data.status === "going"
      : own.data === null;
    if (!confirmed) throw writeError ?? invalid();

    const summary = await account.client.rpc("get_event_rsvp_summaries", { requested_event_ids: [eventId] });
    account.assertCurrent();
    if (summary.error) throw summary.error;
    if (!Array.isArray(summary.data) || summary.data.length !== 1) throw invalid();
    const row = summary.data[0];
    if (!row || typeof row !== "object" || Array.isArray(row) || row.event_id !== eventId
      || row.current_status !== (desired ? "going" : null)) throw invalid();
    const count = typeof row.going_count === "string" && /^(0|[1-9]\d*)$/.test(row.going_count)
      ? Number(row.going_count) : row.going_count;
    const result = confirmEventRsvp({ id: eventId, isRsvp: desired, attendees: count }, eventId, desired);
    await requireAvailableEvent(account, eventId);
    return result;
  });
}

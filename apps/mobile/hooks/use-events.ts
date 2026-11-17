import { useQuery } from "@tanstack/react-query";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { fetchEvents } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";

export function useEvents() {
  const city = useAppStore((state) => state.city);
  const draftedEvents = useAppStore((state) => state.draftedEvents);
  const rsvpedEventIds = useAppStore((state) => state.rsvpedEventIds);

  const query = useQuery({
    queryKey: ["events", city],
    queryFn: fetchEvents
  });

  return {
    ...query,
    data: [...(ALLOW_LOCAL_DATA_FALLBACK ? draftedEvents : []), ...(query.data ?? [])]
      .filter((event, index, events) => events.findIndex((item) => item.id === event.id) === index)
      .map((event) => ({ ...event, isRsvp: event.isRsvp || (ALLOW_LOCAL_DATA_FALLBACK && rsvpedEventIds.includes(event.id)) }))
  };
}

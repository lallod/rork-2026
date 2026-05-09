import { useQuery } from "@tanstack/react-query";
import { fetchEvents } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";

export function useEvents() {
  const city = useAppStore((state) => state.city);
  const draftedEvents = useAppStore((state) => state.draftedEvents);

  const query = useQuery({
    queryKey: ["events", city],
    queryFn: fetchEvents
  });

  return {
    ...query,
    data: [...draftedEvents, ...(query.data ?? [])].filter((event, index, events) => events.findIndex((item) => item.id === event.id) === index)
  };
}

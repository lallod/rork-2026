import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { handleToggleSavedEntry } from "@/services/actions";
import { fetchEventDetail } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";
import { getEventStatusBadges } from "@/lib/status-badges";

export function useEventDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const setModerationTarget = useAppStore((state) => state.setModerationTarget);
  const savedEntries = useAppStore((state) => state.savedEntries);
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const draftedEvents = useAppStore((state) => state.draftedEvents);

  const eventQuery = useQuery({
    queryKey: ["event-detail", id],
    queryFn: () => fetchEventDetail(id!),
    enabled: !!id
  });

  const event = eventQuery.data;
  const isSaved = event ? savedEntries.some((item) => item.entityType === "event" && item.entityId === event.id) : false;
  const eventBadges = event
    ? getEventStatusBadges(event, {
        city,
        country,
        savedEventIds: savedEntries.filter((item) => item.entityType === "event").map((item) => item.entityId),
        draftedEventIds: draftedEvents.map((item) => item.id)
      })
    : [];

  function toggleSaveEvent() {
    if (!event) {
      return;
    }

    void handleToggleSavedEntry({ userId: "self", entityType: "event", entityId: event.id });
  }

  function reportEvent() {
    if (!event) {
      return;
    }

    setModerationTarget({ entityType: "event", entityId: event.id, label: event.title });
    router.push("/moderation/report");
  }

  return {
    event,
    eventBadges,
    eventQuery,
    id,
    isSaved,
    reportEvent,
    toggleSaveEvent
  };
}

import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { handleToggleEventRsvp, handleToggleSavedEntry } from "@/services/actions";
import { fetchEventDetail } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";
import { getEventStatusBadges } from "@/lib/status-badges";
import { useSavedItems } from "@/hooks/use-saved-items";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";

export function useEventDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const setModerationTarget = useAppStore((state) => state.setModerationTarget);
  const { data: visibleSavedItems } = useSavedItems();
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const draftedEvents = useAppStore((state) => state.draftedEvents);
  const rsvpedEventIds = useAppStore((state) => state.rsvpedEventIds);

  const eventQuery = useQuery({
    queryKey: ["event-detail", id],
    queryFn: () => fetchEventDetail(id!),
    enabled: !!id
  });

  const localDraftEvent = ALLOW_LOCAL_DATA_FALLBACK && id ? draftedEvents.find((item) => item.id === id) : undefined;
  const resolvedEvent = localDraftEvent ?? eventQuery.data;
  const isLocalRsvp = Boolean(ALLOW_LOCAL_DATA_FALLBACK && resolvedEvent && rsvpedEventIds.includes(resolvedEvent.id));
  const event = resolvedEvent
    ? {
        ...resolvedEvent,
        isRsvp: resolvedEvent.isRsvp || isLocalRsvp,
        attendees: !resolvedEvent.isRsvp && isLocalRsvp ? resolvedEvent.attendees + 1 : resolvedEvent.attendees
      }
    : undefined;
  const savedEventIds = visibleSavedItems?.filter((item) => item.entityType === "event").map((item) => item.entityId) ?? [];
  const isSaved = event ? savedEventIds.includes(event.id) : false;
  const eventBadges = event
    ? getEventStatusBadges(event, {
        city,
        country,
        savedEventIds,
        draftedEventIds: ALLOW_LOCAL_DATA_FALLBACK ? draftedEvents.map((item) => item.id) : []
      })
    : [];

  function toggleSaveEvent() {
    if (!event) {
      return;
    }

    void handleToggleSavedEntry({ userId: "self", entityType: "event", entityId: event.id });
  }

  function toggleRsvpEvent() {
    if (!event) {
      return;
    }

    void handleToggleEventRsvp(event.id, !event.isRsvp);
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
    toggleRsvpEvent,
    toggleSaveEvent
  };
}

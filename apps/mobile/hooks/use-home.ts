import { useQuery } from "@tanstack/react-query";
import { getEventById } from "@/constants/mock-data";
import { isBlockedFeedPost, isBlockedQuestion } from "@/lib/blocked-content";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { fetchHome } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";
import type { EventItem, ServiceItem } from "@/types";

function mergeLocalEvents(events: EventItem[], draftedEvents: EventItem[], rsvpedEventIds: string[]) {
  const rsvpedSeededEvents = rsvpedEventIds
    .map((eventId) => getEventById(eventId))
    .filter((event): event is EventItem => Boolean(event));

  return [...draftedEvents, ...rsvpedSeededEvents, ...events]
    .filter((event, index, allEvents) => allEvents.findIndex((item) => item.id === event.id) === index)
    .map((event) => ({ ...event, isRsvp: event.isRsvp || rsvpedEventIds.includes(event.id) }));
}

function mergeLocalServices(services: ServiceItem[], draftedServices: ServiceItem[]) {
  return [...draftedServices, ...services].filter((service, index, allServices) => allServices.findIndex((item) => item.id === service.id) === index);
}

export function useHome() {
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const purpose = useAppStore((state) => state.onboardingPurpose);
  const blockedUserIds = useAppStore((state) => state.blockedUserIds);
  const draftedEvents = useAppStore((state) => state.draftedEvents);
  const draftedServices = useAppStore((state) => state.draftedServices);
  const rsvpedEventIds = useAppStore((state) => state.rsvpedEventIds);

  const query = useQuery({
    queryKey: ["home", city, country, purpose],
    queryFn: fetchHome
  });

  return {
    ...query,
    data: query.data
      ? {
          ...query.data,
          nearYouQuestion:
            query.data.nearYouQuestion && !isBlockedQuestion(blockedUserIds, query.data.nearYouQuestion)
              ? query.data.nearYouQuestion
              : undefined,
          recommendedServices: ALLOW_LOCAL_DATA_FALLBACK
            ? mergeLocalServices(query.data.recommendedServices, draftedServices)
            : query.data.recommendedServices,
          upcomingEvents: ALLOW_LOCAL_DATA_FALLBACK
            ? mergeLocalEvents(query.data.upcomingEvents, draftedEvents, rsvpedEventIds)
            : query.data.upcomingEvents,
          communityFeed: query.data.communityFeed.filter((item) => !isBlockedFeedPost(blockedUserIds, item))
        }
      : query.data
  };
}

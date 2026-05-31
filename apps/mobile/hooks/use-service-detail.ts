import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { handleToggleSavedEntry } from "@/services/actions";
import { fetchServiceDetail } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";
import { getServiceStatusBadges } from "@/lib/status-badges";

export function useServiceDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const setModerationTarget = useAppStore((state) => state.setModerationTarget);
  const savedEntries = useAppStore((state) => state.savedEntries);
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const draftedServices = useAppStore((state) => state.draftedServices);
  const pushLocalNotification = useAppStore((state) => state.pushLocalNotification);

  const serviceQuery = useQuery({
    queryKey: ["service-detail", id],
    queryFn: () => fetchServiceDetail(id!),
    enabled: !!id
  });

  const service = serviceQuery.data;
  const isSaved = service ? savedEntries.some((item) => item.entityType === "service" && item.entityId === service.id) : false;
  const serviceBadges = service
    ? getServiceStatusBadges(service, {
        city,
        country,
        savedServiceIds: savedEntries.filter((item) => item.entityType === "service").map((item) => item.entityId),
        draftedServiceIds: draftedServices.map((item) => item.id)
      })
    : [];

  function toggleSaveService() {
    if (!service) {
      return;
    }

    void handleToggleSavedEntry({ userId: "self", entityType: "service", entityId: service.id });
  }

  function reportService() {
    if (!service) {
      return;
    }

    setModerationTarget({ entityType: "service", entityId: service.id, label: service.name });
    router.push("/moderation/report");
  }

  function contactService() {
    if (!service) {
      return;
    }

    pushLocalNotification({
      type: "service",
      entityType: "service",
      entityId: service.id,
      title: `Message started: ${service.name}`,
      body: `Your conversation with ${service.name} is ready in messages.`
    });
    router.push({ pathname: "/messages/service-contact", params: { serviceId: service.id } });
  }

  return {
    contactService,
    id,
    isSaved,
    reportService,
    service,
    serviceBadges,
    serviceQuery,
    toggleSaveService
  };
}

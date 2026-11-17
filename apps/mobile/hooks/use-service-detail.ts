import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { handleToggleSavedEntry } from "@/services/actions";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { showAppAlert } from "@/lib/ui-alerts";
import { createServiceReview, fetchServiceDetail, fetchServiceReviews } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";
import { getServiceStatusBadges } from "@/lib/status-badges";
import { appQueryClient } from "@/services/query-client";
import { useSavedItems } from "@/hooks/use-saved-items";

export function useServiceDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const setModerationTarget = useAppStore((state) => state.setModerationTarget);
  const { data: visibleSavedItems } = useSavedItems();
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const draftedServices = useAppStore((state) => state.draftedServices);
  const pushLocalNotification = useAppStore((state) => state.pushLocalNotification);
  const [reviewBody, setReviewBody] = useState("");
  const [reviewRating, setReviewRating] = useState(5);

  const serviceQuery = useQuery({
    queryKey: ["service-detail", id],
    queryFn: () => fetchServiceDetail(id!),
    enabled: !!id
  });
  const reviewsQuery = useQuery({
    queryKey: ["service-reviews", id],
    queryFn: () => fetchServiceReviews(id!),
    enabled: !!id
  });
  const reviewMutation = useMutation({
    mutationFn: () => createServiceReview(id!, { rating: reviewRating, body: reviewBody }),
    onSuccess: async () => {
      setReviewBody("");
      await Promise.all([
        appQueryClient.invalidateQueries({ queryKey: ["service-reviews", id] }),
        appQueryClient.invalidateQueries({ queryKey: ["service-detail", id] }),
        appQueryClient.invalidateQueries({ queryKey: ["services"] })
      ]);
    },
    onError: (error) => {
      showAppAlert("Could not publish review", error instanceof Error && error.message.trim() ? error.message : "Check your connection and try again.");
    }
  });

  const localDraftService = ALLOW_LOCAL_DATA_FALLBACK && id ? draftedServices.find((item) => item.id === id) : undefined;
  const service = localDraftService ?? serviceQuery.data;
  const reviews = reviewsQuery.data ?? [];
  const canSubmitReview = !!service && reviewBody.trim().length >= 6 && !reviewMutation.isPending;
  const savedServiceIds = visibleSavedItems?.filter((item) => item.entityType === "service").map((item) => item.entityId) ?? [];
  const isSaved = service ? savedServiceIds.includes(service.id) : false;
  const serviceBadges = service
    ? getServiceStatusBadges(service, {
        city,
        country,
        savedServiceIds,
        draftedServiceIds: ALLOW_LOCAL_DATA_FALLBACK ? draftedServices.map((item) => item.id) : []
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

    if (ALLOW_LOCAL_DATA_FALLBACK) {
      pushLocalNotification({
        type: "service",
        entityType: "service",
        entityId: service.id,
        title: `Message started: ${service.name}`,
        body: `Your conversation with ${service.name} is ready in messages.`
      });
    }
    router.push({ pathname: "/messages/service-contact", params: { serviceId: service.id } });
  }

  function submitReview() {
    if (!canSubmitReview) {
      return;
    }

    reviewMutation.mutate();
  }

  return {
    canSubmitReview,
    contactService,
    id,
    isSaved,
    reportService,
    reviewBody,
    reviewMutation,
    reviewRating,
    reviews,
    reviewsQuery,
    service,
    serviceBadges,
    serviceQuery,
    setReviewBody,
    setReviewRating,
    submitReview,
    toggleSaveService
  };
}

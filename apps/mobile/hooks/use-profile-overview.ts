import { useCallback, useMemo } from "react";
import { useRouter } from "expo-router";
import { isNotificationEnabled } from "@/lib/user-preferences";
import { normalizeEntityRoute } from "@/lib/entity-resolution";
import { useSavedItems } from "@/hooks/use-saved-items";
import { useAppStore } from "@/store/app-store";

const profileTabs = [
  { id: "activity", label: "Activity" },
  { id: "saved", label: "Saved" },
  { id: "preferences", label: "Preferences" }
] as const;

export { profileTabs };

export function useProfileOverview() {
  const router = useRouter();
  const profile = useAppStore((state) => state.profile);
  const language = useAppStore((state) => state.language);
  const notificationPreferences = useAppStore((state) => state.notificationPreferences);
  const draftedPosts = useAppStore((state) => state.draftedPosts);
  const draftedQuestions = useAppStore((state) => state.draftedQuestions);
  const draftedEvents = useAppStore((state) => state.draftedEvents);
  const draftedServices = useAppStore((state) => state.draftedServices);
  const localNotifications = useAppStore((state) => state.localNotifications);
  const savedEntries = useAppStore((state) => state.savedEntries);
  const { data: savedItems, isLoading: isSavedLoading } = useSavedItems();
  const openEntityRoute = useCallback((route: string | undefined, id: string | undefined) => {
    const pathname = normalizeEntityRoute(route);
    if (!pathname || !id) {
      return;
    }

    router.push({ pathname: pathname as never, params: { id } });
  }, [router]);

  const activityCards = useMemo(
    () => [
      { id: "posts", label: "Posts", value: draftedPosts.length },
      { id: "questions", label: "Questions", value: draftedQuestions.length },
      { id: "events", label: "Events", value: draftedEvents.length },
      { id: "saved", label: "Saved", value: savedEntries.length }
    ],
    [draftedEvents.length, draftedPosts.length, draftedQuestions.length, savedEntries.length]
  );

  const recentActivity = useMemo(
    () =>
      [
        ...draftedPosts.slice(0, 2).map((item) => ({
          id: item.id,
          title: item.caption,
          meta: "Community post",
          entityType: "post" as const,
          entityId: item.id,
          onPress: () => router.push({ pathname: "/post/[id]", params: { id: item.id } })
        })),
        ...draftedQuestions.slice(0, 2).map((item) => ({
          id: item.id,
          title: item.title,
          meta: "Question",
          entityType: "question" as const,
          entityId: item.id,
          onPress: () => router.push({ pathname: "/question/[id]", params: { id: item.id } })
        })),
        ...draftedEvents.slice(0, 1).map((item) => ({
          id: item.id,
          title: item.title,
          meta: "Event",
          entityType: "event" as const,
          entityId: item.id,
          onPress: () => router.push({ pathname: "/event/[id]", params: { id: item.id } })
        })),
        ...draftedServices.slice(0, 1).map((item) => ({
          id: item.id,
          title: item.name,
          meta: "Service",
          entityType: "service" as const,
          entityId: item.id,
          onPress: () => router.push({ pathname: "/service/[id]", params: { id: item.id } })
        }))
      ].slice(0, 4),
    [draftedEvents, draftedPosts, draftedQuestions, draftedServices, router]
  );

  const resolvedSavedItems = useMemo(
    () =>
      (savedItems ?? []).slice(0, 6).map((item) => ({
        ...item,
        title: item.entityTitle ?? "Saved item",
        onPress: () => openEntityRoute(item.route, item.entityId)
      })),
    [openEntityRoute, savedItems]
  );

  const recentSignals = useMemo(
    () =>
      localNotifications.filter((item) => isNotificationEnabled(item, notificationPreferences)).slice(0, 4).map((item) => {
        const onPress = () => {
          if (item.entityType === "question" && item.entityId) {
            router.push({ pathname: "/question/[id]", params: { id: item.entityId } });
            return;
          }
          if (item.entityType === "event" && item.entityId) {
            router.push({ pathname: "/event/[id]", params: { id: item.entityId } });
            return;
          }
          if (item.entityType === "service" && item.entityId) {
            router.push({ pathname: "/service/[id]", params: { id: item.entityId } });
            return;
          }
          if (item.entityType === "post" && item.entityId) {
            router.push({ pathname: "/post/[id]", params: { id: item.entityId } });
            return;
          }
          if (item.entityType === "profile" && item.entityId) {
            router.push({ pathname: "/person/[id]", params: { id: item.entityId } });
          }
        };

        return {
          ...item,
          onPress
        };
      }),
    [localNotifications, notificationPreferences, router]
  );

  return {
    activityCards,
    draftedEvents,
    draftedPosts,
    draftedQuestions,
    draftedServices,
    isSavedLoading,
    language,
    profile,
    recentActivity,
    recentSignals,
    resolvedSavedItems,
    savedEntries
  };
}

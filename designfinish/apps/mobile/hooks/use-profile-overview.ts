import { useCallback, useMemo } from "react";
import { useRouter } from "expo-router";
import { normalizeEntityRoute } from "@/lib/entity-resolution";
import { useNotifications } from "@/hooks/use-notifications";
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
  const draftedPosts = useAppStore((state) => state.draftedPosts);
  const draftedQuestions = useAppStore((state) => state.draftedQuestions);
  const draftedEvents = useAppStore((state) => state.draftedEvents);
  const draftedServices = useAppStore((state) => state.draftedServices);
  const { data: visibleNotifications } = useNotifications();
  const { data: savedItems, isLoading: isSavedLoading } = useSavedItems();
  const visibleSavedCount = savedItems?.length ?? 0;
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
      { id: "saved", label: "Saved", value: visibleSavedCount }
    ],
    [draftedEvents.length, draftedPosts.length, draftedQuestions.length, visibleSavedCount]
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
      (visibleNotifications ?? []).slice(0, 4).map((resolvedItem) => {
        const onPress = () => {
          if (resolvedItem.route && resolvedItem.entityId) {
            router.push({ pathname: resolvedItem.route as never, params: { id: resolvedItem.entityId } });
          }
        };

        return {
          ...resolvedItem,
          onPress
        };
      }),
    [router, visibleNotifications]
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
    resolvedSavedItems
  };
}

import { useCallback, useMemo } from "react";
import { useRouter } from "expo-router";
import { normalizeEntityRoute } from "@/lib/entity-resolution";
import { useNotifications } from "@/hooks/use-notifications";
import { useSavedItems } from "@/hooks/use-saved-items";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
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

  const visibleDraftedPosts = ALLOW_LOCAL_DATA_FALLBACK ? draftedPosts : [];
  const visibleDraftedQuestions = ALLOW_LOCAL_DATA_FALLBACK ? draftedQuestions : [];
  const visibleDraftedEvents = ALLOW_LOCAL_DATA_FALLBACK ? draftedEvents : [];
  const visibleDraftedServices = ALLOW_LOCAL_DATA_FALLBACK ? draftedServices : [];

  const activityCards = useMemo(
    () => [
      { id: "posts", label: "Posts", value: visibleDraftedPosts.length },
      { id: "questions", label: "Questions", value: visibleDraftedQuestions.length },
      { id: "events", label: "Events", value: visibleDraftedEvents.length },
      { id: "saved", label: "Saved", value: visibleSavedCount }
    ],
    [visibleDraftedEvents.length, visibleDraftedPosts.length, visibleDraftedQuestions.length, visibleSavedCount]
  );

  const recentActivity = useMemo(
    () =>
      [
        ...visibleDraftedPosts.slice(0, 2).map((item) => ({
          id: item.id,
          title: item.caption,
          meta: "Community post",
          entityType: "post" as const,
          entityId: item.id,
          onPress: () => router.push({ pathname: "/post/[id]", params: { id: item.id } })
        })),
        ...visibleDraftedQuestions.slice(0, 2).map((item) => ({
          id: item.id,
          title: item.title,
          meta: "Question",
          entityType: "question" as const,
          entityId: item.id,
          onPress: () => router.push({ pathname: "/question/[id]", params: { id: item.id } })
        })),
        ...visibleDraftedEvents.slice(0, 1).map((item) => ({
          id: item.id,
          title: item.title,
          meta: "Event",
          entityType: "event" as const,
          entityId: item.id,
          onPress: () => router.push({ pathname: "/event/[id]", params: { id: item.id } })
        })),
        ...visibleDraftedServices.slice(0, 1).map((item) => ({
          id: item.id,
          title: item.name,
          meta: "Service",
          entityType: "service" as const,
          entityId: item.id,
          onPress: () => router.push({ pathname: "/service/[id]", params: { id: item.id } })
        }))
      ].slice(0, 4),
    [visibleDraftedEvents, visibleDraftedPosts, visibleDraftedQuestions, visibleDraftedServices, router]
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
    draftedEvents: visibleDraftedEvents,
    draftedPosts: visibleDraftedPosts,
    draftedQuestions: visibleDraftedQuestions,
    draftedServices: visibleDraftedServices,
    isSavedLoading,
    language,
    profile,
    recentActivity,
    recentSignals,
    resolvedSavedItems
  };
}

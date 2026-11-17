import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ALLOW_DEMO_TOOLS } from "@/lib/demo-access";
import { resumeDemoScenarioSession } from "@/lib/demo-session";
import { normalizeEntityRoute } from "@/lib/entity-resolution";
import { fetchDemoInspector } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";
import { useNotifications } from "@/hooks/use-notifications";
import { useSavedItems } from "@/hooks/use-saved-items";

const scenarioLabels = {
  "fresh-user": "Fresh user",
  "busy-community": "Busy community",
  "events-heavy": "Events-heavy city",
  "services-heavy": "Services-heavy city"
} as const;

export function useDemoInspectorControls() {
  const router = useRouter();
  const activeDemoScenario = useAppStore((state) => state.activeDemoScenario);
  const presenterMode = useAppStore((state) => state.presenterMode);
  const draftedPostsCount = useAppStore((state) => state.draftedPosts.length);
  const draftedCommentsCount = useAppStore((state) => state.draftedPostComments.length);
  const draftedQuestionsCount = useAppStore((state) => state.draftedQuestions.length);
  const draftedAnswersCount = useAppStore((state) => state.draftedAnswers.length);
  const draftedEventsCount = useAppStore((state) => state.draftedEvents.length);
  const draftedServicesCount = useAppStore((state) => state.draftedServices.length);
  const localNotificationsCount = useAppStore((state) => state.localNotifications.length);
  const savedEntriesCount = useAppStore((state) => state.savedEntries.length);
  const { data: visibleNotifications } = useNotifications();
  const { data: visibleSavedItems } = useSavedItems();

  const inspectorQuery = useQuery({
    queryKey: ["demo-inspector"],
    queryFn: fetchDemoInspector,
    enabled: ALLOW_DEMO_TOOLS
  });

  const scenarioLabel = activeDemoScenario ? scenarioLabels[activeDemoScenario] : "Custom session";

  function openResolvedRoute(route: string | undefined, id: string | undefined) {
    const resolvedRoute = normalizeEntityRoute(route);
    if (!resolvedRoute || !id) {
      return;
    }

    router.push({ pathname: resolvedRoute as never, params: { id } });
  }

  function openStaticRoute(pathname: string, id: string) {
    router.push({ pathname: pathname as never, params: { id } });
  }

  function refreshInspector() {
    if (!ALLOW_DEMO_TOOLS) {
      return;
    }

    void inspectorQuery.refetch();
  }

  function openSnapshot() {
    router.push("/settings/snapshot");
  }

  function resumeScenario(presenter = false) {
    if (!ALLOW_DEMO_TOOLS) {
      return;
    }

    if (!activeDemoScenario) {
      return;
    }

    void (async () => {
      const route = await resumeDemoScenarioSession(activeDemoScenario, presenter);
      router.replace(route);
    })();
  }

  const diffMetrics = inspectorQuery.data
    ? [
        { key: "posts", backend: inspectorQuery.data.feedPosts.length, local: draftedPostsCount },
        { key: "comments", backend: 0, local: draftedCommentsCount },
        { key: "questions", backend: inspectorQuery.data.questions.length, local: draftedQuestionsCount },
        { key: "answers", backend: 0, local: draftedAnswersCount },
        { key: "events", backend: inspectorQuery.data.events.length, local: draftedEventsCount },
        { key: "services", backend: inspectorQuery.data.services.length, local: draftedServicesCount },
        { key: "visible notifications", backend: visibleNotifications?.length ?? inspectorQuery.data.notifications.length, local: localNotificationsCount },
        { key: "visible saves", backend: visibleSavedItems?.length ?? inspectorQuery.data.savedItems.length, local: savedEntriesCount }
      ]
    : [];

  return {
    activeDemoScenario,
    diffMetrics,
    inspectorQuery,
    openResolvedRoute,
    openSnapshot,
    openStaticRoute,
    presenterMode,
    refreshInspector,
    resumeScenario,
    scenarioLabel,
    visibleNotifications,
    visibleSavedItems
  };
}

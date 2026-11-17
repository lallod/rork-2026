import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ALLOW_DEMO_TOOLS } from "@/lib/demo-access";
import { resumeDemoScenarioSession } from "@/lib/demo-session";
import { normalizeEntityRoute, resolveNotification, resolveSavedEntry } from "@/lib/entity-resolution";
import { shareAppMessage } from "@/lib/share";
import { fetchDemoInspector, getApiStatus } from "@/services/mock-api";
import { useAuthStore } from "@/store/auth-store";
import { useAppStore } from "@/store/app-store";
import { useNotifications } from "@/hooks/use-notifications";
import { useSavedItems } from "@/hooks/use-saved-items";

const scenarioLabels = {
  "fresh-user": "Fresh user",
  "busy-community": "Busy community",
  "events-heavy": "Events-heavy city",
  "services-heavy": "Services-heavy city"
} as const;

export function useDemoSnapshotControls() {
  const router = useRouter();
  const authUser = useAuthStore((state) => state.user);
  const activeDemoScenario = useAppStore((state) => state.activeDemoScenario);
  const presenterMode = useAppStore((state) => state.presenterMode);
  const language = useAppStore((state) => state.language);
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const onboardingPurpose = useAppStore((state) => state.onboardingPurpose);
  const selectedInterestIds = useAppStore((state) => state.selectedInterestIds);
  const localNotifications = useAppStore((state) => state.localNotifications);
  const draftedPosts = useAppStore((state) => state.draftedPosts);
  const draftedPostComments = useAppStore((state) => state.draftedPostComments);
  const draftedQuestions = useAppStore((state) => state.draftedQuestions);
  const draftedAnswers = useAppStore((state) => state.draftedAnswers);
  const draftedEvents = useAppStore((state) => state.draftedEvents);
  const draftedServices = useAppStore((state) => state.draftedServices);
  const savedEntries = useAppStore((state) => state.savedEntries);
  const likedPostIds = useAppStore((state) => state.likedPostIds);
  const followedProfileIds = useAppStore((state) => state.followedProfileIds);
  const connectedProfileIds = useAppStore((state) => state.connectedProfileIds);
  const reports = useAppStore((state) => state.reports);
  const recentSearches = useAppStore((state) => state.recentSearches);
  const { data: visibleNotifications } = useNotifications();
  const { data: visibleSavedItems } = useSavedItems();
  const appState = useMemo(() => ({
    activeDemoScenario,
    presenterMode,
    language,
    city,
    country,
    onboardingPurpose,
    selectedInterestIds,
    localNotifications,
    draftedPosts,
    draftedPostComments,
    draftedQuestions,
    draftedAnswers,
    draftedEvents,
    draftedServices,
    savedEntries,
    likedPostIds,
    followedProfileIds,
    connectedProfileIds,
    reports,
    recentSearches
  }), [
    activeDemoScenario,
    city,
    connectedProfileIds,
    country,
    draftedAnswers,
    draftedEvents,
    draftedPostComments,
    draftedPosts,
    draftedQuestions,
    draftedServices,
    followedProfileIds,
    language,
    likedPostIds,
    localNotifications,
    onboardingPurpose,
    presenterMode,
    recentSearches,
    reports,
    savedEntries,
    selectedInterestIds
  ]);

  const inspectorQuery = useQuery({
    queryKey: ["demo-inspector"],
    queryFn: fetchDemoInspector,
    enabled: ALLOW_DEMO_TOOLS
  });

  const apiStatusQuery = useQuery({
    queryKey: ["demo-api-status"],
    queryFn: getApiStatus,
    enabled: ALLOW_DEMO_TOOLS
  });

  const snapshotPayload = {
    generatedAt: new Date().toISOString(),
    session: {
      user: authUser
        ? {
            uid: authUser.uid,
            email: authUser.email,
            displayName: authUser.displayName,
            onboardingComplete: authUser.onboardingComplete
          }
        : null,
      scenario: appState.activeDemoScenario ? scenarioLabels[appState.activeDemoScenario] : "Custom session",
      filters: {
        language: appState.language,
        city: appState.city,
        country: appState.country,
        purpose: appState.onboardingPurpose
      },
      selectedInterestIds: appState.selectedInterestIds
    },
    backend: apiStatusQuery.data
      ? {
          mode: apiStatusQuery.data.modeLabel,
          reachable: apiStatusQuery.data.reachable,
          configured: apiStatusQuery.data.configured,
          service: apiStatusQuery.data.service,
          timestamp: apiStatusQuery.data.timestamp ?? null,
          demoStoreFile: apiStatusQuery.data.demoStoreFile ?? null,
          counts: apiStatusQuery.data.counts ?? null
        }
      : null,
    inspector: inspectorQuery.data ?? null,
    visibleState: {
      notifications: (visibleNotifications ?? []).map((item) => ({
        id: item.id,
        type: item.type,
        entityId: item.entityId ?? null,
        title: item.entityTitle ?? item.title,
        entityMeta: item.entityMeta ?? null,
        route: item.route ?? null,
        read: item.read
      })),
      savedItems: (visibleSavedItems ?? []).map((item) => ({
        id: item.id,
        entityType: item.entityType,
        entityId: item.entityId,
        entityTitle: item.entityTitle ?? null,
        entityMeta: item.entityMeta ?? null,
        route: item.route ?? null
      }))
    },
    localOverrides: {
      posts: appState.draftedPosts.map((item) => ({ id: item.id, caption: item.caption })),
      comments: appState.draftedPostComments.map((item) => ({ id: item.id, postId: item.postId, body: item.body })),
      questions: appState.draftedQuestions.map((item) => ({ id: item.id, title: item.title })),
      answers: appState.draftedAnswers.map((item) => ({ id: item.id, questionId: item.questionId, body: item.body })),
      events: appState.draftedEvents.map((item) => ({ id: item.id, title: item.title })),
      services: appState.draftedServices.map((item) => ({ id: item.id, name: item.name })),
      notifications: appState.localNotifications.map((item) => {
        const resolved = resolveNotification(item);
        return {
          id: item.id,
          type: item.type,
          entityId: item.entityId ?? null,
          title: resolved.entityTitle ?? item.title,
          entityMeta: resolved.entityMeta ?? null,
          route: resolved.route ?? null
        };
      }),
      savedEntries: appState.savedEntries.map((item) => {
        const resolved = resolveSavedEntry(item);
        return {
          id: item.id,
          entityType: item.entityType,
          entityId: item.entityId,
          entityTitle: resolved.entityTitle ?? null,
          entityMeta: resolved.entityMeta ?? null,
          route: resolved.route ?? null
        };
      }),
      likes: appState.likedPostIds,
      follows: appState.followedProfileIds,
      connects: appState.connectedProfileIds,
      reports: appState.reports,
      searches: appState.recentSearches
    }
  };

  const snapshotString = JSON.stringify(snapshotPayload, null, 2);
  const isLoading = inspectorQuery.isLoading || apiStatusQuery.isLoading;
  const primaryRoute =
    appState.activeDemoScenario === "events-heavy"
      ? { route: "/events", label: "Open events" }
      : appState.activeDemoScenario === "services-heavy"
        ? { route: "/services", label: "Open services" }
        : { route: "/", label: "Open home" };
  const latestResolvedSave = snapshotPayload.visibleState.savedItems[0] ?? snapshotPayload.localOverrides.savedEntries[0] ?? null;
  const latestResolvedNotification = snapshotPayload.visibleState.notifications[0] ?? snapshotPayload.localOverrides.notifications[0] ?? null;

  async function handleShareSnapshot() {
    await shareAppMessage({
      title: "KurdLove Demo Snapshot",
      message: snapshotString
    });
  }

  function openSnapshotRoute(route: string | null | undefined, id?: string | null) {
    if (!route) {
      return;
    }

    const entityRoute = normalizeEntityRoute(route);
    if (entityRoute && id) {
      router.push({ pathname: entityRoute as never, params: { id } });
      return;
    }

    if (route.includes("[id]")) {
      return;
    }

    router.push(route as never);
  }

  function refreshSnapshot() {
    if (!ALLOW_DEMO_TOOLS) {
      return;
    }

    void inspectorQuery.refetch();
    void apiStatusQuery.refetch();
  }

  function openInspector() {
    router.push("/settings/inspector");
  }

  function resumeScenario(presenter = false) {
    if (!ALLOW_DEMO_TOOLS) {
      return;
    }

    const scenario = appState.activeDemoScenario;
    if (!scenario) {
      return;
    }

    void (async () => {
      const route = await resumeDemoScenarioSession(scenario, presenter);
      router.replace(route);
    })();
  }

  return {
    appState,
    handleShareSnapshot,
    inspectorQuery,
    isLoading,
    latestResolvedNotification,
    latestResolvedSave,
    openInspector,
    openSnapshotRoute,
    primaryRoute,
    refreshSnapshot,
    resumeScenario,
    snapshotPayload,
    snapshotString
  };
}

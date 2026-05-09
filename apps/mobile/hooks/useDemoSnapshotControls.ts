import { Share } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { resumeDemoScenarioSession } from "@/lib/demo-session";
import { resolveNotification, resolveSavedEntry } from "@/lib/entity-resolution";
import { fetchDemoInspector, getApiStatus } from "@/services/mock-api";
import { useAuthStore } from "@/store/auth-store";
import { useAppStore } from "@/store/app-store";

const scenarioLabels = {
  "fresh-user": "Fresh user",
  "busy-community": "Busy community",
  "events-heavy": "Events-heavy city",
  "services-heavy": "Services-heavy city"
} as const;

export function useDemoSnapshotControls() {
  const router = useRouter();
  const authUser = useAuthStore((state) => state.user);
  const appState = useAppStore((state) => ({
    activeDemoScenario: state.activeDemoScenario,
    presenterMode: state.presenterMode,
    language: state.language,
    city: state.city,
    country: state.country,
    onboardingPurpose: state.onboardingPurpose,
    selectedInterestIds: state.selectedInterestIds,
    localNotifications: state.localNotifications,
    draftedPosts: state.draftedPosts,
    draftedPostComments: state.draftedPostComments,
    draftedQuestions: state.draftedQuestions,
    draftedAnswers: state.draftedAnswers,
    draftedEvents: state.draftedEvents,
    draftedServices: state.draftedServices,
    savedEntries: state.savedEntries,
    likedPostIds: state.likedPostIds,
    followedProfileIds: state.followedProfileIds,
    connectedProfileIds: state.connectedProfileIds,
    reports: state.reports,
    recentSearches: state.recentSearches
  }));

  const inspectorQuery = useQuery({
    queryKey: ["demo-inspector"],
    queryFn: fetchDemoInspector
  });

  const apiStatusQuery = useQuery({
    queryKey: ["demo-api-status"],
    queryFn: getApiStatus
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
      ? { route: "/(tabs)/events", label: "Open events" }
      : appState.activeDemoScenario === "services-heavy"
        ? { route: "/(tabs)/services", label: "Open services" }
        : { route: "/(tabs)", label: "Open home" };
  const latestResolvedSave = snapshotPayload.localOverrides.savedEntries[0] ?? null;
  const latestResolvedNotification = snapshotPayload.localOverrides.notifications[0] ?? null;

  async function handleShareSnapshot() {
    await Share.share({
      title: "Hevra Demo Snapshot",
      message: snapshotString
    });
  }

  function openSnapshotRoute(route: string | null | undefined, id?: string | null) {
    if (!route) {
      return;
    }

    if (route.includes("[id]") && id) {
      router.push({ pathname: route as never, params: { id } });
      return;
    }

    router.push(route as never);
  }

  function refreshSnapshot() {
    void inspectorQuery.refetch();
    void apiStatusQuery.refetch();
  }

  function openInspector() {
    router.push("/settings/inspector");
  }

  function resumeScenario(presenter = false) {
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

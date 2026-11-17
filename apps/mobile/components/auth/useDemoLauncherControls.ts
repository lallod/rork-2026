import { useRouter } from "expo-router";
import { resumeDemoScenarioSession } from "@/lib/demo-session";
import { refreshDemoQueries, resetDemoEnvironment } from "@/lib/demo-tools";
import { confirmAppAction } from "@/lib/ui-alerts";
import { applyDemoPreset } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";

type DemoFlow = "community" | "events" | "services";
type DemoPreset = "fresh-user" | "busy-community" | "events-heavy" | "services-heavy";

function getInternalDemoRoute(route: string) {
  if (route === "/" || route === "/(tabs)") {
    return "/(tabs)";
  }

  if (route.startsWith("/(tabs)/")) {
    return route;
  }

  if (["/ask", "/services", "/events", "/people", "/profile"].includes(route)) {
    return `/(tabs)${route}`;
  }

  return route;
}

function replaceDemoRoute(router: ReturnType<typeof useRouter>, route: string) {
  const internalRoute = getInternalDemoRoute(route);

  if (internalRoute === "/(tabs)") {
    router.replace("/(tabs)");
    return;
  }

  router.replace("/(tabs)");
  setTimeout(() => {
    router.replace(internalRoute as never);
  }, 120);
}

export function useDemoLauncherControls(refreshLauncherApiStatus: () => Promise<void>) {
  const router = useRouter();
  const applyDemoScenario = useAppStore((state) => state.applyDemoScenario);
  const setLastDemoSummary = useAppStore((state) => state.setLastDemoSummary);
  const setPresenterMode = useAppStore((state) => state.setPresenterMode);

  async function launchDemoMode(flow: DemoFlow, presenter = false) {
    const scenario =
      flow === "events" ? "events-heavy" : flow === "services" ? "services-heavy" : "busy-community";
    const route = await resumeDemoScenarioSession(scenario, presenter);
    replaceDemoRoute(router, route);
  }

  async function applyQuickPreset(preset: DemoPreset) {
    await applyDemoPreset(preset);
    applyDemoScenario(preset);
    setLastDemoSummary(null);
    setPresenterMode(false);
    await refreshDemoQueries();
    await refreshLauncherApiStatus();
  }

  function openPresetDestination(preset: DemoPreset) {
    void (async () => {
      const route = await resumeDemoScenarioSession(preset, false);
      replaceDemoRoute(router, route);
    })();
  }

  function restartLastDemo(flow: DemoFlow, presenterMode: boolean) {
    void launchDemoMode(flow, presenterMode);
  }

  function openLastDemoDestination(
    scenario: DemoPreset | "custom",
    presenterMode: boolean,
    lastRoute?: string | null
  ) {
    void (async () => {
      const nextScenario = scenario === "custom" ? "busy-community" : scenario;
      const route = await resumeDemoScenarioSession(nextScenario, presenterMode);
      replaceDemoRoute(router, lastRoute ?? route);
    })();
  }

  function handleResetTools() {
    confirmAppAction(
      "Reset session tools?",
      "This clears the local guided session, presenter mode, last session summary, and refreshes launcher status data.",
      "Reset",
      () => {
        void (async () => {
          await resetDemoEnvironment(false);
          setLastDemoSummary(null);
          await refreshLauncherApiStatus();
          router.replace("/");
        })();
      }
    );
  }

  return {
    applyQuickPreset,
    handleResetTools,
    launchDemoMode,
    openLastDemoDestination,
    openPresetDestination,
    restartLastDemo
  };
}

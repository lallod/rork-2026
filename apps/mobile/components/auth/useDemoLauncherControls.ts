import { Alert } from "react-native";
import { useRouter } from "expo-router";
import { resumeDemoScenarioSession } from "@/lib/demo-session";
import { refreshDemoQueries, resetDemoEnvironment } from "@/lib/demo-tools";
import { applyDemoPreset } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";

type DemoFlow = "community" | "events" | "services";
type DemoPreset = "fresh-user" | "busy-community" | "events-heavy" | "services-heavy";

export function useDemoLauncherControls(refreshLauncherApiStatus: () => Promise<void>) {
  const router = useRouter();
  const applyDemoScenario = useAppStore((state) => state.applyDemoScenario);
  const setLastDemoSummary = useAppStore((state) => state.setLastDemoSummary);
  const setPresenterMode = useAppStore((state) => state.setPresenterMode);

  async function launchDemoMode(flow: DemoFlow, presenter = false) {
    const scenario =
      flow === "events" ? "events-heavy" : flow === "services" ? "services-heavy" : "busy-community";
    const route = await resumeDemoScenarioSession(scenario, presenter);
    router.replace(route);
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
      router.replace(route);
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
      router.replace((lastRoute ?? route) as never);
    })();
  }

  function handleResetTools() {
    Alert.alert(
      "Reset demo tools?",
      "This clears the local demo session, presenter mode, last demo summary, and refreshes preview data on the launcher.",
      [
        {
          text: "Cancel",
          style: "cancel"
        },
        {
          text: "Reset",
          style: "destructive",
          onPress: () => {
            void (async () => {
              await resetDemoEnvironment(false);
              setLastDemoSummary(null);
              await refreshLauncherApiStatus();
              router.replace("/");
            })();
          }
        }
      ]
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

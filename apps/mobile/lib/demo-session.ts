import { applyDemoPreset } from "@/services/mock-api";
import { appQueryClient } from "@/services/query-client";
import { useAppStore } from "@/store/app-store";
import { useAuthStore } from "@/store/auth-store";
import type { DemoScenario } from "@/types";

type DemoFlow = "community" | "events" | "services";
type LaunchableScenario = Exclude<DemoScenario, null>;

export function getFlowFromScenario(scenario: LaunchableScenario): DemoFlow {
  if (scenario === "events-heavy") {
    return "events";
  }

  if (scenario === "services-heavy") {
    return "services";
  }

  return "community";
}

export function getRouteFromScenario(scenario: LaunchableScenario) {
  if (scenario === "events-heavy") {
    return "/(tabs)/events" as const;
  }

  if (scenario === "services-heavy") {
    return "/(tabs)/services" as const;
  }

  return "/(tabs)" as const;
}

function getHostNameFromFlow(flow: DemoFlow, presenter: boolean) {
  if (presenter) {
    return "KurdLove Presenter";
  }

  if (flow === "events") {
    return "KurdLove Events Host";
  }

  if (flow === "services") {
    return "KurdLove Services Host";
  }

  return "KurdLove Demo Host";
}

async function refreshPrimaryQueries() {
  await Promise.all([
    appQueryClient.invalidateQueries({ queryKey: ["home"], refetchType: "active" }),
    appQueryClient.invalidateQueries({ queryKey: ["questions"], refetchType: "active" }),
    appQueryClient.invalidateQueries({ queryKey: ["services"], refetchType: "active" }),
    appQueryClient.invalidateQueries({ queryKey: ["events"], refetchType: "active" }),
    appQueryClient.invalidateQueries({ queryKey: ["people"], refetchType: "active" }),
    appQueryClient.invalidateQueries({ queryKey: ["notifications"], refetchType: "active" }),
    appQueryClient.invalidateQueries({ queryKey: ["saved-items"], refetchType: "active" })
  ]);
}

export async function resumeDemoScenarioSession(scenario: LaunchableScenario, presenter = false) {
  const flow = getFlowFromScenario(scenario);
  await applyDemoPreset(scenario);
  useAppStore.getState().applyDemoScenario(scenario);
  useAppStore.getState().setPresenterMode(presenter);
  useAppStore.getState().startDemoGuide(flow);
  useAuthStore.getState().startDemoSession(getHostNameFromFlow(flow, presenter));
  await refreshPrimaryQueries();
  return getRouteFromScenario(scenario);
}

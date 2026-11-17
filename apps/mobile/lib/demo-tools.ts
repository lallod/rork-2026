import { router } from "expo-router";
import { getApiStatus, resetDemoData } from "@/services/mock-api";
import { appQueryClient } from "@/services/query-client";
import { useAppStore } from "@/store/app-store";
import { useAuthStore } from "@/store/auth-store";

export async function refreshDemoQueries() {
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

export async function fetchDemoApiStatus() {
  return getApiStatus();
}

export async function reseedBackendDemo() {
  await resetDemoData();
  await refreshDemoQueries();
  return fetchDemoApiStatus();
}

export async function syncLocalDemoFromBackend() {
  useAppStore.getState().clearLocalDemoActivity();
  await refreshDemoQueries();
  return fetchDemoApiStatus();
}

export async function resetDemoEnvironment(redirectToLauncher = true) {
  await resetDemoData();
  useAppStore.getState().resetDemoState();
  useAuthStore.getState().resetDemoSession();
  appQueryClient.clear();

  if (redirectToLauncher) {
    router.replace("/");
  }
}

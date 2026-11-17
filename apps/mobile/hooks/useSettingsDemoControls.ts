import { useEffect, useState } from "react";
import { router } from "expo-router";
import { useNotifications } from "@/hooks/use-notifications";
import { ALLOW_DEMO_TOOLS } from "@/lib/demo-access";
import { resumeDemoScenarioSession } from "@/lib/demo-session";
import { fetchDemoApiStatus, refreshDemoQueries, reseedBackendDemo, resetDemoEnvironment, syncLocalDemoFromBackend } from "@/lib/demo-tools";
import { confirmAppAction } from "@/lib/ui-alerts";
import { applyDemoPreset, createPost, createQuestion } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";

type ApiStatusState = {
  configured: boolean;
  reachable: boolean;
  service: string;
  modeLabel: string;
  timestamp?: string;
  demoStoreFile?: string;
  counts?: Record<string, number> | null;
};

type DemoScenarioPreset = "fresh-user" | "busy-community" | "events-heavy" | "services-heavy";
type DemoWalkthroughFlow = "community" | "events" | "services";

export function useSettingsDemoControls() {
  const [isResetting, setIsResetting] = useState(false);
  const [isCheckingApi, setIsCheckingApi] = useState(false);
  const [isReseedingBackend, setIsReseedingBackend] = useState(false);
  const [isSyncingLocal, setIsSyncingLocal] = useState(false);
  const [isRunningDevAction, setIsRunningDevAction] = useState(false);
  const [isRunningWalkthrough, setIsRunningWalkthrough] = useState(false);
  const [isApplyingPreset, setIsApplyingPreset] = useState(false);
  const [apiStatus, setApiStatus] = useState<ApiStatusState | null>(null);

  const city = useAppStore((state) => state.city);
  const applyDemoScenario = useAppStore((state) => state.applyDemoScenario);
  const addDraftPost = useAppStore((state) => state.addDraftPost);
  const addDraftQuestion = useAppStore((state) => state.addDraftQuestion);
  const pushLocalNotification = useAppStore((state) => state.pushLocalNotification);
  const markAllNotificationsRead = useAppStore((state) => state.markAllNotificationsRead);
  const notificationsQuery = useNotifications();

  useEffect(() => {
    if (!ALLOW_DEMO_TOOLS) {
      return;
    }

    void refreshApiStatus();
  }, []);

  async function refreshApiStatus() {
    if (!ALLOW_DEMO_TOOLS) {
      return;
    }

    if (isCheckingApi) {
      return;
    }

    setIsCheckingApi(true);

    try {
      const status = await fetchDemoApiStatus();
      setApiStatus(status);
    } finally {
      setIsCheckingApi(false);
    }
  }

  async function performReset() {
    if (!ALLOW_DEMO_TOOLS) {
      return;
    }

    if (isResetting) {
      return;
    }

    setIsResetting(true);

    try {
      await resetDemoEnvironment(false);
    } finally {
      setIsResetting(false);
      router.replace("/");
    }
  }

  async function handleReseedBackend() {
    if (!ALLOW_DEMO_TOOLS) {
      return;
    }

    if (isReseedingBackend) {
      return;
    }

    setIsReseedingBackend(true);

    try {
      const status = await reseedBackendDemo();
      setApiStatus(status);
    } finally {
      setIsReseedingBackend(false);
    }
  }

  async function handleSyncFromBackend() {
    if (!ALLOW_DEMO_TOOLS) {
      return;
    }

    if (isSyncingLocal) {
      return;
    }

    setIsSyncingLocal(true);

    try {
      const status = await syncLocalDemoFromBackend();
      setApiStatus(status);
    } finally {
      setIsSyncingLocal(false);
    }
  }

  function handleResetDemo() {
    if (!ALLOW_DEMO_TOOLS) {
      return;
    }

    confirmAppAction(
      "Reset demo data?",
      "This clears local onboarding choices, saved items, activity, profile edits, and session data on this device.",
      "Reset",
      () => {
        void performReset();
      }
    );
  }

  async function runDeveloperAction(action: "post" | "question" | "notification" | "mark-read") {
    if (!ALLOW_DEMO_TOOLS) {
      return;
    }

    if (isRunningDevAction) {
      return;
    }

    setIsRunningDevAction(true);

    try {
      if (action === "post") {
        const post = await createPost({
          caption: `Developer demo post from ${city}. KurdLove refresh is active across Home and Profile.`,
          mediaUrl: undefined
        });
        addDraftPost(post);
      }

      if (action === "question") {
        const question = await createQuestion({
          title: `Developer check-in for ${city}`,
          body: "What feels strongest in the current KurdLove demo: Home, Ask, Events, Services, or People?",
          categoryLabel: "Community"
        });
        addDraftQuestion(question);
      }

      if (action === "notification") {
        pushLocalNotification({
          type: "event",
          entityType: "event",
          entityId: "dev-signal",
          title: "Developer signal sent",
          body: "Settings triggered a live demo notification for testing."
        });
      }

      if (action === "mark-read") {
        markAllNotificationsRead(notificationsQuery.data ?? []);
      }

      await refreshDemoQueries();
    } finally {
      setIsRunningDevAction(false);
    }
  }

  async function handleApplyScenario(scenario: DemoScenarioPreset) {
    if (!ALLOW_DEMO_TOOLS) {
      return;
    }

    if (isApplyingPreset) {
      return;
    }

    setIsApplyingPreset(true);

    try {
      await applyDemoPreset(scenario);
      applyDemoScenario(scenario);
      await refreshApiStatus();
      await refreshDemoQueries();
    } finally {
      setIsApplyingPreset(false);
    }
  }

  async function runDemoWalkthrough(flow: DemoWalkthroughFlow) {
    if (!ALLOW_DEMO_TOOLS) {
      return;
    }

    if (isRunningWalkthrough) {
      return;
    }

    setIsRunningWalkthrough(true);

    try {
      const scenario =
        flow === "events" ? "events-heavy" : flow === "services" ? "services-heavy" : "busy-community";
      const route = await resumeDemoScenarioSession(scenario, false);
      await refreshApiStatus();
      router.replace(route);
    } finally {
      setIsRunningWalkthrough(false);
    }
  }

  return {
    apiStatus,
    handleApplyScenario,
    handleReseedBackend,
    handleResetDemo,
    handleSyncFromBackend,
    isApplyingPreset,
    isCheckingApi,
    isReseedingBackend,
    isResetting,
    isRunningDevAction,
    isRunningWalkthrough,
    isSyncingLocal,
    refreshApiStatus,
    runDemoWalkthrough,
    runDeveloperAction
  };
}

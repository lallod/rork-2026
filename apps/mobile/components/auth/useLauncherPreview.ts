import { useCallback, useEffect, useState } from "react";
import { useFocusEffect } from "expo-router";
import { getApiStatus } from "@/services/mock-api";
import { appQueryClient } from "@/services/query-client";

export type LauncherApiStatus = {
  reachable: boolean;
  counts: Record<string, number> | null;
  timestamp?: string;
};

export function useLauncherPreview() {
  const [apiStatus, setApiStatus] = useState<LauncherApiStatus | null>(null);

  const refreshLauncherApiStatus = useCallback(async () => {
    try {
      const status = await getApiStatus();
      setApiStatus({
        reachable: status.reachable,
        counts: status.counts ?? null,
        timestamp: status.timestamp
      });
    } catch {
      setApiStatus((current) => current ?? { reachable: false, counts: null });
    }
  }, []);

  useEffect(() => {
    void refreshLauncherApiStatus();
  }, [refreshLauncherApiStatus]);

  useFocusEffect(
    useCallback(() => {
      void refreshLauncherApiStatus();
    }, [refreshLauncherApiStatus])
  );

  useEffect(() => {
    const unsubscribe = appQueryClient.getQueryCache().subscribe(() => {
      void refreshLauncherApiStatus();
    });

    return unsubscribe;
  }, [refreshLauncherApiStatus]);

  const dataModeLabel = apiStatus?.reachable ? "API counts" : "Demo preview";
  const lastUpdatedLabel = apiStatus?.timestamp
    ? new Date(apiStatus.timestamp).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit"
      })
    : null;
  const previewFootnote = apiStatus?.reachable
    ? lastUpdatedLabel
      ? `Live backend counts updated ${lastUpdatedLabel}`
      : "Live backend counts are active"
    : "Showing curated demo preview until API counts are reachable";

  return {
    apiStatus,
    dataModeLabel,
    lastUpdatedLabel,
    previewFootnote,
    refreshLauncherApiStatus
  };
}

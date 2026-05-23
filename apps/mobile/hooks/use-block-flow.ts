import { useEffect, useState } from "react";
import { router } from "expo-router";
import { appQueryClient } from "@/services/query-client";
import { useAppStore } from "@/store/app-store";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function useBlockFlow() {
  const moderationTarget = useAppStore((state) => state.moderationTarget);
  const blockUser = useAppStore((state) => state.blockUser);
  const setModerationTarget = useAppStore((state) => state.setModerationTarget);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [didSucceed, setDidSucceed] = useState(false);
  const activeTargetKey = moderationTarget ? `${moderationTarget.entityType}:${moderationTarget.entityId}` : "";

  useEffect(() => {
    setIsSubmitting(false);
    setDidSucceed(false);
  }, [activeTargetKey]);

  async function submitBlock() {
    if (!moderationTarget || isSubmitting) {
      return;
    }

    setIsSubmitting(true);

    try {
      blockUser(moderationTarget.entityId);
      await Promise.all([
        appQueryClient.invalidateQueries({ queryKey: ["people"] }),
        appQueryClient.invalidateQueries({ queryKey: ["saved-items"] }),
        appQueryClient.invalidateQueries({ queryKey: ["notifications"] }),
        appQueryClient.invalidateQueries({ queryKey: ["home"] })
      ]);
      setDidSucceed(true);
      await delay(700);
      setModerationTarget(null);
      router.replace("/(tabs)/profile");
    } finally {
      setIsSubmitting(false);
    }
  }

  return {
    didSucceed,
    isSubmitting,
    moderationTarget,
    submitBlock
  };
}

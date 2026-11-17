import { useEffect, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { showAppAlert } from "@/lib/ui-alerts";
import { appQueryClient } from "@/services/query-client";
import { useAppStore } from "@/store/app-store";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function formatFallbackLabel(entityId: string) {
  return `profile ${entityId}`;
}

export function useBlockFlow() {
  const params = useLocalSearchParams<{
    entityType?: string;
    entityId?: string;
    targetType?: string;
    targetId?: string;
    userId?: string;
    label?: string;
    name?: string;
  }>();
  const storedModerationTarget = useAppStore((state) => state.moderationTarget);
  const blockUser = useAppStore((state) => state.blockUser);
  const setModerationTarget = useAppStore((state) => state.setModerationTarget);
  const entityType = firstParam(params.entityType) ?? firstParam(params.targetType) ?? "profile";
  const entityId = firstParam(params.entityId) ?? firstParam(params.targetId) ?? firstParam(params.userId);
  const routeLabel = firstParam(params.label) ?? firstParam(params.name);
  const moderationTarget = storedModerationTarget ?? (entityId
    ? {
        entityType,
        entityId,
        label: routeLabel ?? formatFallbackLabel(entityId)
      }
    : null);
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
      router.replace("/profile");
    } catch (error) {
      showAppAlert("Could not block profile", error instanceof Error && error.message.trim() ? error.message : "Try again from the profile screen.");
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

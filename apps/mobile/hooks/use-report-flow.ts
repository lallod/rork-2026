import { useEffect, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { submitReportAction } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const reportReasons = ["Spam", "Harassment", "Unsafe content", "False information"] as const;

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function formatFallbackLabel(entityType: string, entityId: string) {
  return `${entityType.replace(/[-_]+/g, " ")} ${entityId}`.trim();
}

export function useReportFlow() {
  const params = useLocalSearchParams<{
    entityType?: string;
    entityId?: string;
    targetType?: string;
    targetId?: string;
    label?: string;
  }>();
  const storedModerationTarget = useAppStore((state) => state.moderationTarget);
  const setModerationTarget = useAppStore((state) => state.setModerationTarget);
  const entityType = firstParam(params.entityType) ?? firstParam(params.targetType);
  const entityId = firstParam(params.entityId) ?? firstParam(params.targetId);
  const routeLabel = firstParam(params.label);
  const moderationTarget = storedModerationTarget ?? (entityType && entityId
    ? {
        entityType,
        entityId,
        label: routeLabel ?? formatFallbackLabel(entityType, entityId)
      }
    : null);
  const [reason, setReason] = useState<(typeof reportReasons)[number]>(reportReasons[0]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [didSucceed, setDidSucceed] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const activeTargetKey = moderationTarget ? `${moderationTarget.entityType}:${moderationTarget.entityId}` : "";

  useEffect(() => {
    setReason(reportReasons[0]);
    setIsSubmitting(false);
    setDidSucceed(false);
    setSubmitError(null);
  }, [activeTargetKey]);

  async function submitReport() {
    if (!moderationTarget || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      await submitReportAction(moderationTarget, reason);
      setDidSucceed(true);
      await delay(700);
      setModerationTarget(null);
      router.replace("/profile");
    } catch (error) {
      setSubmitError(error instanceof Error && error.message.trim() ? error.message : "Could not submit this report.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return {
    didSucceed,
    isSubmitting,
    moderationTarget,
    reason,
    setReason,
    submitError,
    submitReport
  };
}

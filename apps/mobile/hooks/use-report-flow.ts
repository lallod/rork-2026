import { useEffect, useState } from "react";
import { router } from "expo-router";
import { submitReportAction } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const reportReasons = ["Spam", "Harassment", "Unsafe content", "False information"] as const;

export function useReportFlow() {
  const moderationTarget = useAppStore((state) => state.moderationTarget);
  const setModerationTarget = useAppStore((state) => state.setModerationTarget);
  const [reason, setReason] = useState<(typeof reportReasons)[number]>(reportReasons[0]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [didSucceed, setDidSucceed] = useState(false);
  const activeTargetKey = moderationTarget ? `${moderationTarget.entityType}:${moderationTarget.entityId}` : "";

  useEffect(() => {
    setReason(reportReasons[0]);
    setIsSubmitting(false);
    setDidSucceed(false);
  }, [activeTargetKey]);

  async function submitReport() {
    if (!moderationTarget || isSubmitting) {
      return;
    }

    setIsSubmitting(true);

    try {
      await submitReportAction(moderationTarget, reason);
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
    reason,
    setReason,
    submitReport
  };
}

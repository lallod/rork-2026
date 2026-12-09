import { retryLocalEventRecoveryDeletions } from "@/lib/events/localEventRecovery";
import { retryLiveEventRecoveryDeletions } from "@/lib/events/liveEventRecovery";
import { retryLiveServiceRecoveryDeletions } from "@/lib/services/liveServiceRecovery";
import { retryServiceMediaEditRecoveryDeletions } from "@/lib/services/serviceMediaEditRecovery";
import { retryReportRecoveryDeletions } from "@/lib/moderation/reportRecovery";
import { retryStoryRecoveryDeletions } from "@/lib/stories/storyPublicationJournal";
import { retryVerificationRecoveryDeletions } from "@/lib/supabase/verificationAttempt";
import { retryChatDraftDeletions } from "@/lib/messages/chatDraft";
import { retryMessageOutboxDeletions } from "@/lib/messages/messageOutbox";
import { retryOnboardingDraftDeletions } from "@/lib/onboarding/onboardingDraft";
import { retryCameraInterruptionDeletions } from "@/lib/media/cameraInterruption";
import { checkLocalRecoveryCleanup } from "./localCleanupStatus";

export function retryDeviceRecoveryCleanup() {
  return checkLocalRecoveryCleanup(async () => {
    const results = await Promise.allSettled([
      retryLocalEventRecoveryDeletions(),
      retryLiveEventRecoveryDeletions(),
      retryLiveServiceRecoveryDeletions(),
      retryServiceMediaEditRecoveryDeletions(),
      retryReportRecoveryDeletions(),
      retryStoryRecoveryDeletions(),
      retryVerificationRecoveryDeletions(),
      retryChatDraftDeletions(),
      retryMessageOutboxDeletions(),
      retryOnboardingDraftDeletions(),
      retryCameraInterruptionDeletions(),
    ]);
    return results.every(result => result.status === "fulfilled" && result.value === true);
  });
}

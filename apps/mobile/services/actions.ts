import { getEventById, getPersonById, getPostById, getQuestionById, getServiceById } from "@/constants/mock-data";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { showAppAlert } from "@/lib/ui-alerts";
import { saveEntityAction, toggleEventRsvpAction, toggleProfileConnectAction, toggleProfileFollowAction, togglePostLikeAction } from "@/services/mock-api";
import { appQueryClient } from "@/services/query-client";
import { useAppStore } from "@/store/app-store";
import type { SavedEntry } from "@/types";

export async function handleTogglePostLike(postId: string) {
  try {
    await togglePostLikeAction(postId);
    await Promise.all([
      appQueryClient.invalidateQueries({ queryKey: ["home"] }),
      appQueryClient.invalidateQueries({ queryKey: ["post-detail", postId] }),
      appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
    ]);
  } catch (error) {
    showAppAlert("Could not update like", error instanceof Error && error.message.trim() ? error.message : "Try again in a moment.");
  }
}

export async function handleToggleProfileFollow(profileId: string) {
  try {
    await toggleProfileFollowAction(profileId);
    await Promise.all([
      appQueryClient.invalidateQueries({ queryKey: ["people"] }),
      appQueryClient.invalidateQueries({ queryKey: ["person-detail", profileId] }),
      appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
    ]);
  } catch (error) {
    showAppAlert("Could not update follow", error instanceof Error && error.message.trim() ? error.message : "Try again in a moment.");
  }
}

export async function handleToggleProfileConnect(profileId: string) {
  try {
    await toggleProfileConnectAction(profileId);
    await Promise.all([
      appQueryClient.invalidateQueries({ queryKey: ["people"] }),
      appQueryClient.invalidateQueries({ queryKey: ["person-detail", profileId] }),
      appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
    ]);
  } catch (error) {
    showAppAlert("Could not update connection", error instanceof Error && error.message.trim() ? error.message : "Try again in a moment.");
  }
}

export async function handleToggleEventRsvp(eventId: string, isRsvp: boolean) {
  try {
    await toggleEventRsvpAction(eventId, isRsvp);
    await Promise.all([
      appQueryClient.invalidateQueries({ queryKey: ["events"] }),
      appQueryClient.invalidateQueries({ queryKey: ["event-detail", eventId] }),
      appQueryClient.invalidateQueries({ queryKey: ["home"] }),
      appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
    ]);
  } catch (error) {
    showAppAlert("Could not update RSVP", error instanceof Error && error.message.trim() ? error.message : "Try again in a moment.");
  }
}

export async function handleToggleSavedEntry(entry: Omit<SavedEntry, "id" | "createdAt">) {
  try {
    const state = useAppStore.getState();
    const result = await saveEntityAction(entry);

    if (result.saved && ALLOW_LOCAL_DATA_FALLBACK) {
      let label = getPersonById(entry.entityId)?.profile.name ?? "this person";

      if (entry.entityType === "question") {
        label = state.draftedQuestions.find((item) => item.id === entry.entityId)?.title ?? getQuestionById(entry.entityId)?.title ?? "this question";
      } else if (entry.entityType === "event") {
        label = state.draftedEvents.find((item) => item.id === entry.entityId)?.title ?? getEventById(entry.entityId)?.title ?? "this event";
      } else if (entry.entityType === "service") {
        label = state.draftedServices.find((item) => item.id === entry.entityId)?.name ?? getServiceById(entry.entityId)?.name ?? "this service";
      } else if (entry.entityType === "post") {
        label = state.draftedPosts.find((item) => item.id === entry.entityId)?.caption ?? getPostById(entry.entityId)?.caption ?? "this post";
      }

      state.pushLocalNotification({
        type: entry.entityType === "event" ? "event" : entry.entityType === "service" ? "service" : entry.entityType === "post" ? "post" : "follow",
        entityType:
          entry.entityType === "person" || entry.entityType === "profile"
            ? "profile"
            : entry.entityType === "question"
              ? "question"
              : entry.entityType === "event"
                ? "event"
                : entry.entityType === "post"
                  ? "post"
                  : "service",
        entityId: entry.entityId,
        title: "Saved for later",
        body: `"${label}" is now in your saved list.`
      });
    }

    await Promise.all([
      appQueryClient.invalidateQueries({ queryKey: ["saved-items"] }),
      appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
    ]);
  } catch (error) {
    showAppAlert("Could not update saved item", error instanceof Error && error.message.trim() ? error.message : "Try again in a moment.");
  }
}

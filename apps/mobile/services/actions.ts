import { getEventById, getPersonById, getQuestionById, getServiceById } from "@/constants/mock-data";
import { saveEntityAction, toggleProfileConnectAction, toggleProfileFollowAction, togglePostLikeAction } from "@/services/mock-api";
import { appQueryClient } from "@/services/query-client";
import { useAppStore } from "@/store/app-store";
import type { SavedEntry } from "@/types";

export async function handleTogglePostLike(postId: string) {
  await togglePostLikeAction(postId);
  await Promise.all([
    appQueryClient.invalidateQueries({ queryKey: ["home"] }),
    appQueryClient.invalidateQueries({ queryKey: ["post-detail", postId] }),
    appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
  ]);
}

export async function handleToggleProfileFollow(profileId: string) {
  await toggleProfileFollowAction(profileId);
  await Promise.all([
    appQueryClient.invalidateQueries({ queryKey: ["people"] }),
    appQueryClient.invalidateQueries({ queryKey: ["person-detail", profileId] }),
    appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
  ]);
}

export async function handleToggleProfileConnect(profileId: string) {
  await toggleProfileConnectAction(profileId);
  await Promise.all([
    appQueryClient.invalidateQueries({ queryKey: ["people"] }),
    appQueryClient.invalidateQueries({ queryKey: ["person-detail", profileId] }),
    appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
  ]);
}

export async function handleToggleSavedEntry(entry: Omit<SavedEntry, "id" | "createdAt">) {
  const state = useAppStore.getState();
  const exists = state.savedEntries.some((item) => item.entityType === entry.entityType && item.entityId === entry.entityId);
  await saveEntityAction(entry);

  if (!exists) {
    const label =
      entry.entityType === "question"
        ? state.draftedQuestions.find((item) => item.id === entry.entityId)?.title ?? getQuestionById(entry.entityId)?.title ?? "this question"
        : entry.entityType === "event"
          ? state.draftedEvents.find((item) => item.id === entry.entityId)?.title ?? getEventById(entry.entityId)?.title ?? "this event"
          : entry.entityType === "service"
            ? state.draftedServices.find((item) => item.id === entry.entityId)?.name ?? getServiceById(entry.entityId)?.name ?? "this service"
            : getPersonById(entry.entityId)?.profile.name ?? "this person";

    state.pushLocalNotification({
      type: entry.entityType === "event" ? "event" : entry.entityType === "service" ? "service" : "follow",
      entityType:
        entry.entityType === "person" || entry.entityType === "profile"
          ? "profile"
          : entry.entityType === "question"
            ? "question"
            : entry.entityType === "event"
              ? "event"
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
}

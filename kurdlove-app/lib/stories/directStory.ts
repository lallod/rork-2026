import { randomUUID } from "expo-crypto";
import { router } from "expo-router";
import type { QueryClient } from "@tanstack/react-query";

import { createLiveStory, fetchLiveStory } from "@/lib/api/social";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { fetchLocalStories, prependLocalStory } from "@/lib/feed/localFeed";
import { uploadImageReferences } from "@/lib/media/uploadMedia";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import type { Story } from "@/types/domain";
import { clearStoryPublication, retainStoryPublication, type StoryPublicationRecord } from "./storyPublicationJournal";
import { resolveStoryPublication } from "./storyPublicationRecovery";
import { resumeDirectStoryUpload } from "./storyUploadRecovery";

export type DirectStoryUser = {
  avatar: string;
  id: string;
  name: string;
};

type DirectStoryMode = "local" | "live";

export type DirectStoryAttempt = {
  requestId: string;
  userId: string;
  mode: DirectStoryMode;
  uri: string;
  uploaded?: { url: string; id?: string };
  uploadAssetId?: string;
  publicationStarted: boolean;
  savedStoryId?: string;
  pending?: Promise<void>;
  recovery?: StoryPublicationRecord;
};

export function createDirectStoryAttempt(userId: string, mode: DirectStoryMode, uri: string): DirectStoryAttempt {
  return { requestId: randomUUID(), userId, mode, uri, publicationStarted: false };
}

export function restoreDirectStoryAttempt(record: StoryPublicationRecord): DirectStoryAttempt {
  return { requestId: record.requestId, userId: record.userId, mode: "live", uri: "",
    uploaded: record.version === 1 ? { id: record.mediaAssetId, url: "" } : undefined,
    uploadAssetId: record.version === 2 ? record.mediaAssetId : undefined, publicationStarted: true, recovery: record };
}

type CreateDirectStoryInput = {
  currentUser: DirectStoryUser;
  dataSourceMode: DirectStoryMode;
  liveCurrentUserId: string;
  queryClient: QueryClient;
  uri: string;
  attempt: DirectStoryAttempt;
  isCurrent: () => boolean;
  preserveImageReferences?: (references: readonly string[]) => void;
  beforeNavigate?: () => void;
};

export async function createDirectStoryFromUri(input: CreateDirectStoryInput): Promise<void> {
  const { attempt, liveCurrentUserId, dataSourceMode, uri, isCurrent } = input;
  if (!isCurrent() || !liveCurrentUserId || attempt.userId !== liveCurrentUserId
    || attempt.mode !== dataSourceMode || attempt.uri !== uri) throw new Error("Not signed in");
  if (attempt.recovery && (attempt.mode !== "live" || attempt.recovery.userId !== attempt.userId
    || attempt.recovery.requestId !== attempt.requestId || attempt.recovery.mediaAssetId !== (attempt.uploaded?.id ?? attempt.uploadAssetId))) {
    throw new Error("Could not restore story");
  }
  if (attempt.pending) return attempt.pending;
  if (dataSourceMode === "live" && !isSupabaseAuthEnabled() && attempt.publicationStarted && !attempt.savedStoryId) {
    throw new Error("Could not confirm publication");
  }
  const pending = publishStory(input);
  attempt.pending = pending;
  try { await pending; }
  finally { if (attempt.pending === pending) attempt.pending = undefined; }
}

async function publishStory({
  currentUser,
  dataSourceMode,
  liveCurrentUserId,
  queryClient,
  uri,
  attempt,
  isCurrent,
  preserveImageReferences,
  beforeNavigate,
}: CreateDirectStoryInput): Promise<void> {
  const assertCurrent = () => { if (!isCurrent()) throw new Error("Not signed in"); };
  assertCurrent();

  if (!attempt.savedStoryId && !attempt.uploaded) {
    let uploaded: DirectStoryAttempt["uploaded"] = { url: uri };
    if (dataSourceMode === "live") {
      if (isSupabaseAuthEnabled()) {
        attempt.uploadAssetId ??= randomUUID();
        attempt.recovery ??= await retainStoryPublication(liveCurrentUserId, attempt.requestId, attempt.uploadAssetId, 2);
        assertCurrent();
        attempt.savedStoryId = await resolveStoryPublication(attempt.recovery, true) ?? undefined;
        assertCurrent();
        if (!attempt.savedStoryId) uploaded = await resumeDirectStoryUpload(attempt.recovery, uri, isCurrent);
      } else {
        const references = await uploadImageReferences([uri]);
        if (!references[0]) throw new Error("Could not upload media");
        uploaded = { url: references[0] };
      }
    }
    assertCurrent();
    if (!attempt.savedStoryId) attempt.uploaded = uploaded;
  }

  if (!attempt.savedStoryId) {
    const mediaUrl = attempt.uploaded!.url;
    const mediaAssetId = attempt.uploaded!.id;
    assertCurrent();
    if (dataSourceMode === "live" && isSupabaseAuthEnabled()) {
      if (!mediaAssetId) throw new Error("Could not upload media");
      attempt.recovery ??= await retainStoryPublication(liveCurrentUserId, attempt.requestId, mediaAssetId);
      assertCurrent();
      attempt.savedStoryId = await resolveStoryPublication(attempt.recovery) ?? undefined;
      assertCurrent();
    }
    attempt.publicationStarted = true;
    if (attempt.savedStoryId) {
      // Recovery found the original published row; never recreate it.
    } else if (dataSourceMode === "live") {
      if (!mediaAssetId) preserveImageReferences?.([mediaUrl]);
      attempt.savedStoryId = await createLiveStory({ userId: liveCurrentUserId, clientActionId: attempt.requestId, caption: "", mediaUrl, mediaAssetId });
    } else {
      const story: Story = {
        id: `local-story-${attempt.requestId}`,
        userAvatar: currentUser.avatar,
        userId: liveCurrentUserId,
        userName: "Your Story",
        seen: false,
        hasNew: true,
        isOwn: true,
        imageUrl: mediaUrl,
        caption: "",
      };

      preserveImageReferences?.([mediaUrl]);
      await prependLocalStory(story);
      attempt.savedStoryId = story.id;
    }
  }

  assertCurrent();
  if (attempt.recovery) {
    // A failed local cleanup must not turn an acknowledged write into a failed publication.
    await clearStoryPublication(attempt.recovery).catch(() => undefined);
    assertCurrent();
  }
  // Once acknowledged, display/cache failures must never repeat the creation write.
  const storyId = attempt.savedStoryId;
  try {
    if (dataSourceMode === "live") {
      const story = await fetchLiveStory(storyId);
      assertCurrent();
      if (story.id !== storyId || !isSameLiveUserId(story.userId, liveCurrentUserId)) throw new Error("Could not load story");
      queryClient.setQueryData(queryKeys.stories.detail(story.id), story);
      assertCurrent();
      await queryClient.invalidateQueries({ queryKey: queryKeys.stories.live, refetchType: "none" });
    } else {
      const stories = await fetchLocalStories();
      assertCurrent();
      const story = stories.find(item => item.id === storyId && isSameLiveUserId(item.userId, liveCurrentUserId));
      if (!story) throw new Error("Could not load story");
      queryClient.setQueryData<Story[]>(queryKeys.stories.localDrafts, stories);
      assertCurrent();
      queryClient.setQueryData(queryKeys.stories.localDetail(story.id), story);
    }
  } catch {
    assertCurrent();
  }
  assertCurrent();
  beforeNavigate?.();
  assertCurrent();
  router.replace({ pathname: "/story-viewer", params: { storyId } });
}

import type { Story } from "@/types/domain";

type TimedStory = Pick<Story, "id" | "createdAt" | "expiresAt">;
const STORY_LIFETIME_MS = 24 * 60 * 60 * 1000;

export function storyExpiresAt(story: TimedStory): number {
  if (story.id.startsWith("ai:")) return Number.POSITIVE_INFINITY;
  // Older query-cache entries only contain the creation time.
  const expiresAt = story.expiresAt !== undefined
    ? Date.parse(story.expiresAt)
    : Date.parse(story.createdAt ?? "") + STORY_LIFETIME_MS;
  return Number.isFinite(expiresAt) ? expiresAt : 0;
}

export function isStoryExpired(story: TimedStory, now: number): boolean {
  return storyExpiresAt(story) <= now;
}

export function nextStoryExpiry(stories: readonly TimedStory[], now: number): number {
  return stories.reduce((next, story) => {
    const expiresAt = storyExpiresAt(story);
    return expiresAt > now ? Math.min(next, expiresAt) : next;
  }, Number.POSITIVE_INFINITY);
}

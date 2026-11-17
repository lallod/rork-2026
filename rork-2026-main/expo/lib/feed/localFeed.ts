import { createLocalFeedStore } from "@/lib/feed/localFeedStorage";
import type { Post, Story } from "@/types/domain";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";

const LOCAL_FEED_POSTS_STORAGE_KEY = "kurdlove_local_feed_posts";
const LOCAL_STORIES_STORAGE_KEY = "kurdlove_local_stories";

function validId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isReaction(value: unknown): value is Post["reactions"][number] {
  if (!value || typeof value !== "object") {
    return false;
  }

  const reaction = value as Partial<Post["reactions"][number]>;
  return validId(reaction.type) && isCount(reaction.count);
}

function isLocalPost(value: unknown): value is Post {
  if (!value || typeof value !== "object") {
    return false;
  }

  const post = value as Partial<Post>;
  return validId(post.id)
    && validId(post.userId)
    && typeof post.userName === "string"
    && typeof post.userAvatar === "string"
    && typeof post.userVerified === "boolean"
    && typeof post.userPremium === "boolean"
    && typeof post.content === "string"
    && (typeof post.media === "undefined" || typeof post.media === "string")
    && (typeof post.mediaUrls === "undefined" || isStringArray(post.mediaUrls))
    && isStringArray(post.hashtags)
    && isCount(post.likes)
    && isCount(post.comments)
    && isCount(post.shares)
    && Array.isArray(post.reactions)
    && post.reactions.every(isReaction)
    && typeof post.timeAgo === "string"
    && typeof post.saved === "boolean"
    && typeof post.liked === "boolean";
}

function getPostMedia(post: Post) {
  return post.mediaUrls?.length ? post.mediaUrls : post.media ? [post.media] : [];
}

function getLocalPostDedupeKey(post: Post) {
  return JSON.stringify([
    post.userId,
    post.content.trim().replace(/\s+/g, " ").toLowerCase(),
    getPostMedia(post).map((uri) => uri.trim().toLowerCase()),
  ]);
}

function dedupeLocalFeedPosts(posts: Post[]) {
  const seen = new Set<string>();
  return posts.filter((post) => {
    const key = getLocalPostDedupeKey(post);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function normalizeDedupeText(value?: string) {
  return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function getLocalStoryDedupeKey(story: Story) {
  return JSON.stringify([
    story.userId,
    normalizeDedupeText(story.caption),
    normalizeDedupeText(story.imageUrl),
  ]);
}

function dedupeLocalStories(stories: Story[]) {
  const seen = new Set<string>();
  return stories.filter((story) => {
    const key = getLocalStoryDedupeKey(story);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function isLocalStory(value: unknown): value is Story {
  if (!value || typeof value !== "object") {
    return false;
  }

  const story = value as Partial<Story>;
  return validId(story.id)
    && validId(story.userId)
    && typeof story.userName === "string"
    && typeof story.userAvatar === "string"
    && typeof story.seen === "boolean"
    && typeof story.hasNew === "boolean"
    && typeof story.isOwn === "boolean"
    && (typeof story.imageUrl === "undefined" || typeof story.imageUrl === "string")
    && (typeof story.caption === "undefined" || typeof story.caption === "string");
}

function assertCollection<T extends { id: string }>(value: unknown, valid: (item: unknown) => item is T): asserts value is T[] {
  if (!Array.isArray(value) || !value.every(valid)) throw new Error("LOCAL_FEED_COLLECTION_INVALID");
  if (new Set(value.map(item => item.id)).size !== value.length) throw new Error("LOCAL_FEED_DUPLICATE_ID");
}

function assertPosts(value: unknown): asserts value is Post[] { assertCollection(value, isLocalPost); }
function assertStories(value: unknown): asserts value is Story[] { assertCollection(value, isLocalStory); }

const postsStore = createLocalFeedStore(LOCAL_FEED_POSTS_STORAGE_KEY, assertPosts);
const storiesStore = createLocalFeedStore(LOCAL_STORIES_STORAGE_KEY, assertStories);

export async function fetchLocalFeedPosts(): Promise<Post[]> {
  return postsStore.run(posts => dedupeLocalFeedPosts(posts.filter((post) => !isLocalQaArtifactText(post.id, post.content, post.hashtags.join(" ")))));
}

export async function fetchLocalFeedPost(postId: string): Promise<Post | null> {
  if (!postId) {
    return null;
  }

  return postsStore.run(posts => posts.find((post) => post.id === postId) ?? null);
}

export async function saveLocalFeedPosts(posts: Post[]) {
  const snapshot = postsStore.snapshot(posts);
  await postsStore.run((_rows, save) => save(snapshot));
}

export async function prependLocalFeedPost(post: Post) {
  const [snapshot] = postsStore.snapshot([post]);
  return postsStore.run(async (posts, save) => {
    const existing = posts.find(item => item.id === snapshot.id);
    if (existing) {
      if (existing.userId !== snapshot.userId || existing.content !== snapshot.content || existing.media !== snapshot.media
        || JSON.stringify(getPostMedia(existing)) !== JSON.stringify(getPostMedia(snapshot))) {
        throw new Error("LOCAL_POST_ID_CONFLICT");
      }
      return posts;
    }
    const nextPosts = [snapshot, ...posts];
    await save(nextPosts);
    return nextPosts;
  });
}

export async function removeLocalFeedPost(postId: string, ownerId?: string) {
  if (!validId(postId) || !validId(ownerId)) throw new Error("LOCAL_POST_DELETE_INVALID");
  return postsStore.run(async (posts, save) => {
    const existing = posts.find(item => item.id === postId);
    if (!existing) return posts;
    if (!isSameLiveUserId(existing.userId, ownerId)) {
      throw new Error("LOCAL_POST_OWNER_MISMATCH");
    }
    const nextPosts = posts.filter(item => item.id !== postId);
    await save(nextPosts);
    return nextPosts;
  });
}

export async function fetchLocalStories(): Promise<Story[]> {
  return storiesStore.run(stories => dedupeLocalStories(stories.filter((story) => !isLocalQaArtifactText(story.id, story.caption))));
}

export async function fetchLocalStory(storyId: string): Promise<Story | null> {
  if (!storyId) {
    return null;
  }

  return storiesStore.run(stories => stories.find((story) => story.id === storyId) ?? null);
}

export async function saveLocalStories(stories: Story[]) {
  const snapshot = storiesStore.snapshot(stories);
  await storiesStore.run((_rows, save) => save(snapshot));
}

export async function prependLocalStory(story: Story) {
  const [snapshot] = storiesStore.snapshot([story]);
  return storiesStore.run(async (stories, save) => {
    const existing = stories.find(item => item.id === snapshot.id);
    if (existing) {
      if (existing.userId !== snapshot.userId || existing.caption !== snapshot.caption || existing.imageUrl !== snapshot.imageUrl) {
        throw new Error("LOCAL_STORY_ID_CONFLICT");
      }
      return stories;
    }
    const nextStories = [snapshot, ...stories];
    await save(nextStories);
    return nextStories;
  });
}

export async function removeLocalStory(storyId: string, ownerId?: string) {
  if (!validId(storyId) || !validId(ownerId)) throw new Error("LOCAL_STORY_DELETE_INVALID");
  return storiesStore.run(async (stories, save) => {
    const existing = stories.find(item => item.id === storyId);
    if (!existing) return stories;
    if (!isSameLiveUserId(existing.userId, ownerId)) {
      throw new Error("LOCAL_STORY_OWNER_MISMATCH");
    }
    const nextStories = stories.filter(item => item.id !== storyId);
    await save(nextStories);
    return nextStories;
  });
}

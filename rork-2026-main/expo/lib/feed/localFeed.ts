import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Post } from "@/mocks/posts";
import type { Story } from "@/mocks/stories";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";

const LOCAL_FEED_POSTS_STORAGE_KEY = "kurdlove_local_feed_posts";
const LOCAL_STORIES_STORAGE_KEY = "kurdlove_local_stories";

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isReaction(value: unknown): value is Post["reactions"][number] {
  if (!value || typeof value !== "object") {
    return false;
  }

  const reaction = value as Partial<Post["reactions"][number]>;
  return typeof reaction.type === "string" && typeof reaction.count === "number";
}

function isLocalPost(value: unknown): value is Post {
  if (!value || typeof value !== "object") {
    return false;
  }

  const post = value as Partial<Post>;
  return typeof post.id === "string"
    && typeof post.userId === "string"
    && typeof post.userName === "string"
    && typeof post.userAvatar === "string"
    && typeof post.userVerified === "boolean"
    && typeof post.userPremium === "boolean"
    && typeof post.content === "string"
    && (typeof post.media === "undefined" || typeof post.media === "string")
    && isStringArray(post.hashtags)
    && typeof post.likes === "number"
    && typeof post.comments === "number"
    && typeof post.shares === "number"
    && Array.isArray(post.reactions)
    && post.reactions.every(isReaction)
    && typeof post.timeAgo === "string"
    && typeof post.saved === "boolean"
    && typeof post.liked === "boolean";
}

function getLocalPostDedupeKey(post: Post) {
  return [
    post.userId,
    post.content.trim().replace(/\s+/g, " ").toLowerCase(),
    post.media?.trim().toLowerCase() ?? "",
  ].join("|");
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
  return [
    story.userId,
    normalizeDedupeText(story.caption),
    normalizeDedupeText(story.imageUrl),
  ].join("|");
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
  return typeof story.id === "string"
    && typeof story.userId === "string"
    && typeof story.userName === "string"
    && typeof story.userAvatar === "string"
    && typeof story.seen === "boolean"
    && typeof story.hasNew === "boolean"
    && typeof story.isOwn === "boolean"
    && (typeof story.imageUrl === "undefined" || typeof story.imageUrl === "string")
    && (typeof story.caption === "undefined" || typeof story.caption === "string");
}

async function readLocalFeedPosts(): Promise<Post[]> {
  const rawValue = await AsyncStorage.getItem(LOCAL_FEED_POSTS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed) && parsed.every(isLocalPost)) {
      return parsed;
    }
  } catch {
    return [];
  }

  return [];
}

export async function fetchLocalFeedPosts(): Promise<Post[]> {
  const posts = await readLocalFeedPosts();
  return dedupeLocalFeedPosts(posts.filter((post) => !isLocalQaArtifactText(post.id, post.content, post.hashtags.join(" "))));
}

export async function fetchLocalFeedPost(postId: string): Promise<Post | null> {
  if (!postId) {
    return null;
  }

  const posts = await readLocalFeedPosts();
  return posts.find((post) => post.id === postId) ?? null;
}

export async function saveLocalFeedPosts(posts: Post[]) {
  await AsyncStorage.setItem(LOCAL_FEED_POSTS_STORAGE_KEY, JSON.stringify(posts));
}

export async function prependLocalFeedPost(post: Post) {
  const postDedupeKey = getLocalPostDedupeKey(post);
  const currentPosts = (await readLocalFeedPosts()).filter((item) => (
    !isLocalQaArtifactText(item.id, item.content, item.hashtags.join(" "))
    && item.id !== post.id
    && getLocalPostDedupeKey(item) !== postDedupeKey
  ));
  const nextPosts = [
    post,
    ...currentPosts,
  ];
  await saveLocalFeedPosts(nextPosts);
  return nextPosts;
}

async function readLocalStories(): Promise<Story[]> {
  const rawValue = await AsyncStorage.getItem(LOCAL_STORIES_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed) && parsed.every(isLocalStory)) {
      return parsed;
    }
  } catch {
    return [];
  }

  return [];
}

export async function fetchLocalStories(): Promise<Story[]> {
  const stories = await readLocalStories();
  return dedupeLocalStories(stories.filter((story) => !isLocalQaArtifactText(story.id, story.caption)));
}

export async function fetchLocalStory(storyId: string): Promise<Story | null> {
  if (!storyId) {
    return null;
  }

  const stories = await readLocalStories();
  return stories.find((story) => story.id === storyId) ?? null;
}

export async function saveLocalStories(stories: Story[]) {
  await AsyncStorage.setItem(LOCAL_STORIES_STORAGE_KEY, JSON.stringify(stories));
}

export async function prependLocalStory(story: Story) {
  const storyDedupeKey = getLocalStoryDedupeKey(story);
  const currentStories = (await readLocalStories()).filter((item) => (
    !isLocalQaArtifactText(item.id, item.caption)
    && item.id !== story.id
    && getLocalStoryDedupeKey(item) !== storyDedupeKey
  ));
  const nextStories = [
    story,
    ...currentStories,
  ].slice(0, 5);
  await saveLocalStories(nextStories);
  return nextStories;
}

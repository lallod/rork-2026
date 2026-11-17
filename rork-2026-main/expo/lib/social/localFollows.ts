import { assertSocialId, createLocalSocialStore } from "./localSocialStorage";

const LOCAL_FOLLOWS_STORAGE_KEY = "kurdlove_local_profile_follows";

type LocalFollow = {
  userId: string;
  profileId: string;
  following: boolean;
  updatedAt: string;
};

function isLocalFollow(value: unknown): value is LocalFollow {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const follow = value as Partial<LocalFollow>;
  return typeof follow.userId === "string"
    && typeof follow.profileId === "string"
    && typeof follow.following === "boolean"
    && typeof follow.updatedAt === "string" && Number.isFinite(Date.parse(follow.updatedAt));
}

const store = createLocalSocialStore<LocalFollow>(LOCAL_FOLLOWS_STORAGE_KEY, (value) => {
  if (!Array.isArray(value)) throw new Error("LOCAL_FOLLOWS_INVALID");
  const targets = new Set<string>();
  for (const item of value) {
    if (!isLocalFollow(item)) throw new Error("LOCAL_FOLLOWS_INVALID");
    assertSocialId(item.userId);
    assertSocialId(item.profileId);
    const target = JSON.stringify([item.userId, item.profileId]);
    if (targets.has(target)) throw new Error("LOCAL_FOLLOWS_DUPLICATE");
    targets.add(target);
  }
  return value;
});

export async function fetchLocalFollowIds(userId: string): Promise<string[]> {
  assertSocialId(userId);
  const follows = await store.read();
  return follows
    .filter((follow) => follow.userId === userId && follow.following)
    .map((follow) => follow.profileId);
}

export async function saveLocalFollowState(userId: string, profileId: string, following: boolean) {
  assertSocialId(userId);
  assertSocialId(profileId);
  if (typeof following !== "boolean") throw new Error("LOCAL_FOLLOWS_INVALID");
  return store.update((follows) => {
    const existing = follows.find((item) => item.userId === userId && item.profileId === profileId);
    const next = existing?.following === following ? follows : [{
      ...existing, userId, profileId, following, updatedAt: new Date().toISOString(),
    }, ...follows.filter((item) => item !== existing)];
    return { items: next, result: next.filter((item) => item.userId === userId && item.following).map((item) => item.profileId) };
  });
}

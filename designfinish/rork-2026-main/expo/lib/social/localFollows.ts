import AsyncStorage from "@react-native-async-storage/async-storage";

const LOCAL_FOLLOWS_STORAGE_KEY = "kurdlove_local_profile_follows";

type LocalFollow = {
  userId: string;
  profileId: string;
  following: boolean;
  updatedAt: string;
};

function isLocalFollow(value: unknown): value is LocalFollow {
  if (!value || typeof value !== "object") {
    return false;
  }

  const follow = value as Partial<LocalFollow>;
  return typeof follow.userId === "string"
    && typeof follow.profileId === "string"
    && typeof follow.following === "boolean"
    && typeof follow.updatedAt === "string";
}

async function readStoredFollows() {
  const rawValue = await AsyncStorage.getItem(LOCAL_FOLLOWS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(isLocalFollow);
    }
  } catch {
    return [];
  }

  return [];
}

async function saveStoredFollows(follows: LocalFollow[]) {
  await AsyncStorage.setItem(LOCAL_FOLLOWS_STORAGE_KEY, JSON.stringify(follows));
}

export async function fetchLocalFollowIds(userId: string): Promise<string[]> {
  const follows = await readStoredFollows();
  return follows
    .filter((follow) => follow.userId === userId && follow.following)
    .map((follow) => follow.profileId);
}

export async function saveLocalFollowState(userId: string, profileId: string, following: boolean) {
  const follows = await readStoredFollows();
  const nextFollow: LocalFollow = {
    userId,
    profileId,
    following,
    updatedAt: new Date().toISOString(),
  };
  const nextFollows = [
    nextFollow,
    ...follows.filter((follow) => !(follow.userId === userId && follow.profileId === profileId)),
  ];
  await saveStoredFollows(nextFollows);
  return fetchLocalFollowIds(userId);
}

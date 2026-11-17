import { assertSocialId, createLocalSocialStore } from "./localSocialStorage";

const LOCAL_DATING_ACTIONS_STORAGE_KEY = "kurdlove_local_dating_actions";

export type LocalDatingActionType = "like" | "superlike" | "pass";

export type LocalDatingAction = {
  userId: string;
  profileId: string;
  action: LocalDatingActionType;
  createdAt: string;
  isSynthetic?: boolean;
};

function isLocalDatingAction(value: unknown): value is LocalDatingAction {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const action = value as Partial<LocalDatingAction>;
  return typeof action.userId === "string"
    && typeof action.profileId === "string"
    && (action.action === "like" || action.action === "superlike" || action.action === "pass")
    && typeof action.createdAt === "string" && Number.isFinite(Date.parse(action.createdAt))
    && (action.isSynthetic === undefined || typeof action.isSynthetic === "boolean");
}

const store = createLocalSocialStore<LocalDatingAction>(LOCAL_DATING_ACTIONS_STORAGE_KEY, (value) => {
  if (!Array.isArray(value)) throw new Error("LOCAL_DATING_ACTIONS_INVALID");
  const targets = new Set<string>();
  for (const item of value) {
    if (!isLocalDatingAction(item)) throw new Error("LOCAL_DATING_ACTIONS_INVALID");
    assertSocialId(item.userId);
    assertSocialId(item.profileId);
    const target = JSON.stringify([item.userId, item.profileId]);
    if (targets.has(target)) throw new Error("LOCAL_DATING_ACTIONS_DUPLICATE");
    targets.add(target);
  }
  return value;
});

export async function fetchLocalDatingActions(userId: string): Promise<LocalDatingAction[]> {
  assertSocialId(userId);
  const actions = await store.read();
  return actions.filter((action) => action.userId === userId);
}

export async function saveLocalDatingAction(userId: string, profileId: string, action: LocalDatingActionType) {
  assertSocialId(userId);
  assertSocialId(profileId);
  if (action !== "like" && action !== "superlike" && action !== "pass") throw new Error("LOCAL_DATING_ACTIONS_INVALID");
  return store.update((actions) => {
    const existing = actions.find((item) => item.userId === userId && item.profileId === profileId);
    const nextActions = existing?.action === action ? actions : [{
      ...existing, userId, profileId, action, createdAt: new Date().toISOString(),
    }, ...actions.filter((item) => item !== existing)];
    return { items: nextActions, result: nextActions.filter((item) => item.userId === userId) };
  });
}

export async function removeLocalDatingAction(userId: string, profileId: string) {
  assertSocialId(userId);
  assertSocialId(profileId);
  return store.update((actions) => {
    const next = actions.filter((item) => !(item.userId === userId && item.profileId === profileId));
    return { items: next.length === actions.length ? actions : next, result: next.filter((item) => item.userId === userId) };
  });
}

export async function clearLocalDatingActions(userId: string) {
  assertSocialId(userId);
  return store.update((actions) => {
    const next = actions.filter((item) => item.userId !== userId);
    return { items: next.length === actions.length ? actions : next, result: [] as LocalDatingAction[] };
  });
}

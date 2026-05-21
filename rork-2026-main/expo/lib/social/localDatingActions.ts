import AsyncStorage from "@react-native-async-storage/async-storage";

const LOCAL_DATING_ACTIONS_STORAGE_KEY = "kurdlove_local_dating_actions";

export type LocalDatingActionType = "like" | "superlike" | "pass";

export type LocalDatingAction = {
  userId: string;
  profileId: string;
  action: LocalDatingActionType;
  createdAt: string;
};

function isLocalDatingAction(value: unknown): value is LocalDatingAction {
  if (!value || typeof value !== "object") {
    return false;
  }

  const action = value as Partial<LocalDatingAction>;
  return typeof action.userId === "string"
    && typeof action.profileId === "string"
    && (action.action === "like" || action.action === "superlike" || action.action === "pass")
    && typeof action.createdAt === "string";
}

async function readStoredActions() {
  const rawValue = await AsyncStorage.getItem(LOCAL_DATING_ACTIONS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(isLocalDatingAction);
    }
  } catch {
    return [];
  }

  return [];
}

async function saveStoredActions(actions: LocalDatingAction[]) {
  await AsyncStorage.setItem(LOCAL_DATING_ACTIONS_STORAGE_KEY, JSON.stringify(actions));
}

export async function fetchLocalDatingActions(userId: string): Promise<LocalDatingAction[]> {
  const actions = await readStoredActions();
  return actions.filter((action) => action.userId === userId);
}

export async function saveLocalDatingAction(userId: string, profileId: string, action: LocalDatingActionType) {
  const actions = await readStoredActions();
  const nextAction: LocalDatingAction = {
    userId,
    profileId,
    action,
    createdAt: new Date().toISOString(),
  };
  const nextActions = [
    nextAction,
    ...actions.filter((item) => !(item.userId === userId && item.profileId === profileId)),
  ];
  await saveStoredActions(nextActions);
  return nextActions.filter((item) => item.userId === userId);
}

export async function removeLocalDatingAction(userId: string, profileId: string) {
  const actions = await readStoredActions();
  const nextActions = actions.filter((item) => !(item.userId === userId && item.profileId === profileId));
  await saveStoredActions(nextActions);
  return nextActions.filter((item) => item.userId === userId);
}

export async function clearLocalDatingActions(userId: string) {
  const actions = await readStoredActions();
  const nextActions = actions.filter((item) => item.userId !== userId);
  await saveStoredActions(nextActions);
  return [];
}

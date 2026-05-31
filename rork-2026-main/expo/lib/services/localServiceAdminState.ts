import AsyncStorage from "@react-native-async-storage/async-storage";

export type LocalServiceAdminAction = "featured" | "reviewed";
export type LocalServiceAdminState = Record<string, Partial<Record<LocalServiceAdminAction, boolean>>>;

const LOCAL_SERVICE_ADMIN_STATE_STORAGE_KEY = "kurdlove_local_service_admin_state";
const ADMIN_ACTIONS = new Set<LocalServiceAdminAction>(["featured", "reviewed"]);

function isValidProviderState(value: unknown): value is Partial<Record<LocalServiceAdminAction, boolean>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  return Object.entries(value).every(([key, item]) => ADMIN_ACTIONS.has(key as LocalServiceAdminAction) && typeof item === "boolean");
}

function isLocalServiceAdminState(value: unknown): value is LocalServiceAdminState {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  return Object.entries(value).every(([providerId, providerState]) => (
    typeof providerId === "string" && isValidProviderState(providerState)
  ));
}

export function mergeLocalServiceAdminState(...states: LocalServiceAdminState[]): LocalServiceAdminState {
  return states.reduce<LocalServiceAdminState>((merged, state) => {
    Object.entries(state).forEach(([providerId, providerState]) => {
      merged[providerId] = {
        ...(merged[providerId] ?? {}),
        ...providerState,
      };
    });
    return merged;
  }, {});
}

export async function fetchLocalServiceAdminState(): Promise<LocalServiceAdminState> {
  const rawValue = await AsyncStorage.getItem(LOCAL_SERVICE_ADMIN_STATE_STORAGE_KEY);
  if (!rawValue) {
    return {};
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (isLocalServiceAdminState(parsed)) {
      return parsed;
    }
  } catch {
    return {};
  }

  return {};
}

export async function saveLocalServiceAdminState(state: LocalServiceAdminState) {
  await AsyncStorage.setItem(LOCAL_SERVICE_ADMIN_STATE_STORAGE_KEY, JSON.stringify(state));
}

export async function updateLocalServiceAdminState(providerId: string, action: LocalServiceAdminAction) {
  const currentState = await fetchLocalServiceAdminState();
  const nextState = mergeLocalServiceAdminState(currentState, {
    [providerId]: { [action]: true },
  });

  await saveLocalServiceAdminState(nextState);
  return nextState;
}

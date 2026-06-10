import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ProfileVisibility, UserProfile } from "@/mocks/users";

export type LocalAdminProfileOverride = Pick<UserProfile, "verified" | "profileVisibility" | "online"> & {
  role?: UserProfile["role"];
  accountStatus?: UserProfile["accountStatus"];
};
export type LocalAdminProfileState = Record<string, Partial<LocalAdminProfileOverride>>;

const LOCAL_ADMIN_PROFILE_STATE_STORAGE_KEY = "kurdlove_local_admin_profile_state";
const PROFILE_VISIBILITIES = new Set<ProfileVisibility>(["everyone", "premium", "none"]);
const PROFILE_ROLES = new Set<NonNullable<UserProfile["role"]>>(["member", "organization", "business", "admin"]);
const ACCOUNT_STATUSES = new Set<NonNullable<UserProfile["accountStatus"]>>(["active", "suspended"]);

function isProfileOverride(value: unknown): value is Partial<LocalAdminProfileOverride> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const item = value as Partial<LocalAdminProfileOverride>;
  return (typeof item.verified === "undefined" || typeof item.verified === "boolean")
    && (typeof item.online === "undefined" || typeof item.online === "boolean")
    && (typeof item.profileVisibility === "undefined" || PROFILE_VISIBILITIES.has(item.profileVisibility))
    && (typeof item.role === "undefined" || PROFILE_ROLES.has(item.role))
    && (typeof item.accountStatus === "undefined" || ACCOUNT_STATUSES.has(item.accountStatus));
}

function isLocalAdminProfileState(value: unknown): value is LocalAdminProfileState {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  return Object.entries(value).every(([profileId, override]) => (
    typeof profileId === "string" && isProfileOverride(override)
  ));
}

export function mergeLocalAdminProfileState(...states: LocalAdminProfileState[]): LocalAdminProfileState {
  return states.reduce<LocalAdminProfileState>((merged, state) => {
    Object.entries(state).forEach(([profileId, override]) => {
      merged[profileId] = {
        ...(merged[profileId] ?? {}),
        ...override,
      };
    });
    return merged;
  }, {});
}

export async function fetchLocalAdminProfileState(): Promise<LocalAdminProfileState> {
  const rawValue = await AsyncStorage.getItem(LOCAL_ADMIN_PROFILE_STATE_STORAGE_KEY);
  if (!rawValue) {
    return {};
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (isLocalAdminProfileState(parsed)) {
      return parsed;
    }
  } catch {
    return {};
  }

  return {};
}

export async function saveLocalAdminProfileState(state: LocalAdminProfileState) {
  await AsyncStorage.setItem(LOCAL_ADMIN_PROFILE_STATE_STORAGE_KEY, JSON.stringify(state));
}

export async function updateLocalAdminProfileState(profileId: string, override: Partial<LocalAdminProfileOverride>) {
  const currentState = await fetchLocalAdminProfileState();
  const nextState = mergeLocalAdminProfileState(currentState, {
    [profileId]: override,
  });
  await saveLocalAdminProfileState(nextState);
  return nextState;
}

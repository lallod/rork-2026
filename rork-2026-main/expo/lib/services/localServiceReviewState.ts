import { createPrivateLocalStore, isPrivateLocalId } from "@/lib/storage/privateLocalRecord";

export type LocalServiceReviewAction = "featured" | "reviewed";
export type LocalServiceReviewState = Record<string, Partial<Record<LocalServiceReviewAction, boolean>>>;

const LOCAL_SERVICE_REVIEW_STATE_STORAGE_KEY = "kurdlove_local_service_review_state";
const REVIEW_ACTIONS = new Set<LocalServiceReviewAction>(["featured", "reviewed"]);

function isValidProviderState(value: unknown): value is Partial<Record<LocalServiceReviewAction, boolean>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  return Object.entries(value).every(([key, item]) => !REVIEW_ACTIONS.has(key as LocalServiceReviewAction) || typeof item === "boolean");
}

function isLocalServiceReviewState(value: unknown): value is LocalServiceReviewState {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  return Object.entries(value).every(([providerId, providerState]) => (
    isPrivateLocalId(providerId) && isValidProviderState(providerState)
  ));
}

function assertReviewState(value: unknown): asserts value is LocalServiceReviewState {
  if (!isLocalServiceReviewState(value)) throw new Error("LOCAL_SERVICE_REVIEW_STATE_INVALID");
}

const store = createPrivateLocalStore<LocalServiceReviewState>(LOCAL_SERVICE_REVIEW_STATE_STORAGE_KEY, assertReviewState, () => ({}));

export function mergeLocalServiceReviewState(...states: LocalServiceReviewState[]): LocalServiceReviewState {
  return states.reduce<LocalServiceReviewState>((merged, state) => {
    assertReviewState(state);
    Object.entries(state).forEach(([providerId, providerState]) => {
      merged[providerId] = {
        ...(merged[providerId] ?? {}),
        ...providerState,
      };
    });
    return merged;
  }, Object.create(null) as LocalServiceReviewState);
}

export async function fetchLocalServiceReviewState(): Promise<LocalServiceReviewState> {
  return store.run(state => state);
}

export async function saveLocalServiceReviewState(state: LocalServiceReviewState) {
  const snapshot = store.snapshot(state);
  await store.run((_, save) => save(snapshot));
}

export async function updateLocalServiceReviewState(providerId: string, action: LocalServiceReviewAction) {
  if (!isPrivateLocalId(providerId) || !REVIEW_ACTIONS.has(action)) throw new Error("LOCAL_SERVICE_REVIEW_ACTION_INVALID");
  return store.run(async (current, save) => {
    const ownState = Object.prototype.hasOwnProperty.call(current, providerId) ? current[providerId] : undefined;
    if (ownState?.[action] === true) return current;
    const next = mergeLocalServiceReviewState(current, { [providerId]: { [action]: true } });
    await save(next);
    return next;
  });
}

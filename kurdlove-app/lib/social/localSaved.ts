import type { LiveSavedItem } from "@/lib/api/social";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";
import { toLiveUserId } from "@/lib/api/userIds";
import { createLocalSocialStore } from "./localSocialStorage";

const LOCAL_SAVED_ITEMS_STORAGE_KEY = "kurdlove_local_saved_items";
const ENTITY_TYPES = ["post", "question", "service", "event", "profile", "person"] as const;
export type SavedEntityType = typeof ENTITY_TYPES[number];
type StoredSavedItem = LiveSavedItem & { userId?: string };

export interface LocalSavedItemPayload {
  entityType: SavedEntityType;
  entityId: string;
  userId: string;
  entityTitle?: string;
  entityMeta?: string;
  route?: string;
}

function assertId(value: unknown): asserts value is string {
  if (typeof value !== "string" || !value.trim() || value !== value.trim()) {
    throw new Error("LOCAL_SAVED_ID_INVALID");
  }
}

function canonicalEntityId(type: string, id: string) {
  if (type !== "person" && type !== "profile") return id;
  const profileId = id.replace(/^api-person-/, "");
  assertId(profileId);
  return toLiveUserId(profileId);
}

export function isLocalSavedTarget(item: LiveSavedItem, type: SavedEntityType, id: string) {
  return item.entityType === type && canonicalEntityId(type, item.entityId) === canonicalEntityId(type, id);
}

function assertTarget(value: LocalSavedItemPayload) {
  assertId(value.userId);
  assertId(value.entityId);
  if (!ENTITY_TYPES.includes(value.entityType)) throw new Error("LOCAL_SAVED_TYPE_INVALID");
  assertId(canonicalEntityId(value.entityType, value.entityId));
  for (const key of ["entityTitle", "entityMeta", "route"] as const) {
    if (value[key] !== undefined && typeof value[key] !== "string") throw new Error("LOCAL_SAVED_INVALID");
  }
}

function visible(item: LiveSavedItem) {
  return !isLocalQaArtifactText(item.id, item.entityId, item.entityTitle, item.entityMeta, item.route);
}

function ownedItems(items: StoredSavedItem[], userId: string) {
  return items.filter((item) => item.userId === userId && visible(item));
}

const store = createLocalSocialStore<StoredSavedItem>(LOCAL_SAVED_ITEMS_STORAGE_KEY, (parsed) => {
  if (!Array.isArray(parsed)) throw new Error("LOCAL_SAVED_INVALID");
  const ids = new Set<string>();
  const targets = new Set<string>();
  for (const item of parsed) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("LOCAL_SAVED_INVALID");
    assertId(item.id);
    // Legacy unowned rows remain intact but are never assigned to the current account.
    assertTarget({ ...item, userId: item.userId === undefined ? "legacy-unowned" : item.userId });
    if (typeof item.createdAt !== "string" || !Number.isFinite(Date.parse(item.createdAt))) {
      throw new Error("LOCAL_SAVED_DATE_INVALID");
    }
    const target = JSON.stringify([item.userId ?? null, item.entityType, canonicalEntityId(item.entityType, item.entityId)]);
    if (ids.has(item.id) || targets.has(target)) throw new Error("LOCAL_SAVED_DUPLICATE");
    ids.add(item.id);
    targets.add(target);
  }
  return parsed;
});

function checkSignal(signal?: AbortSignal) {
  if (signal?.aborted) throw new Error("LOCAL_SAVED_READ_ABORTED");
}

export async function fetchLocalSavedItems(userId: string, signal?: AbortSignal): Promise<LiveSavedItem[]> {
  assertId(userId);
  checkSignal(signal);
  const items = await store.read(() => checkSignal(signal));
  checkSignal(signal);
  return ownedItems(items, userId);
}

export async function setLocalSavedItem(payload: LocalSavedItemPayload, saved: boolean): Promise<{ saved: boolean; items: LiveSavedItem[] }> {
  assertTarget(payload);
  if (typeof saved !== "boolean") throw new Error("LOCAL_SAVED_STATE_INVALID");
  const target = { ...payload, entityId: payload.entityType === "profile" || payload.entityType === "person"
    ? payload.entityId.replace(/^api-person-/, "") : payload.entityId };
  if (saved && !visible({ ...target, id: "local-saved", createdAt: new Date().toISOString() })) {
    throw new Error("LOCAL_SAVED_TARGET_HIDDEN");
  }
  return store.update((items) => {
    const existing = items.find((item) => item.userId === target.userId && isLocalSavedTarget(item, target.entityType, target.entityId));
    if (Boolean(existing) === saved) return { items, result: { saved, items: ownedItems(items, target.userId) } };
    const next = saved ? [{
      ...target,
      id: `local-saved-${encodeURIComponent(JSON.stringify([target.userId, target.entityType, canonicalEntityId(target.entityType, target.entityId)]))}`,
      createdAt: new Date().toISOString(),
    }, ...items] : items.filter((item) => item !== existing);
    if (saved && items.some((item) => item.id === next[0].id)) throw new Error("LOCAL_SAVED_DUPLICATE");
    return { items: next, result: { saved, items: ownedItems(next, target.userId) } };
  });
}

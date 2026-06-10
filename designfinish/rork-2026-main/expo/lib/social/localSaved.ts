import AsyncStorage from "@react-native-async-storage/async-storage";
import type { LiveSavedItem } from "@/lib/api/social";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";
import { mockEvents } from "@/mocks/events";
import { mockPosts } from "@/mocks/posts";
import { mockQuestions } from "@/mocks/questions";
import { serviceProviders } from "@/mocks/services";

const LOCAL_SAVED_ITEMS_STORAGE_KEY = "kurdlove_local_saved_items";

type SavedEntityType = "post" | "question" | "service" | "event" | "profile" | "person";

interface ToggleLocalSavedItemPayload {
  entityType: SavedEntityType;
  entityId: string;
  userId: string;
  entityTitle?: string;
  entityMeta?: string;
  route?: string;
}

function getPrefixedEntityLookupIds(input: string, prefix: string) {
  const baseId = input.replace(/-page-\d+$/, "");
  const prefixedId = /^\d+$/.test(baseId) ? `${prefix}${baseId}` : null;
  return Array.from(new Set([input, baseId, prefixedId].filter(Boolean))) as string[];
}

function canonicalLocalSavedEntityId(entityType: SavedEntityType, entityId: string) {
  if (entityType === "post") {
    const lookupIds = getPrefixedEntityLookupIds(entityId, "p");
    return mockPosts.find((item) => lookupIds.includes(item.id))?.id ?? entityId;
  }
  if (entityType === "question") {
    const lookupIds = getPrefixedEntityLookupIds(entityId, "q");
    return mockQuestions.find((item) => lookupIds.includes(item.id))?.id ?? entityId;
  }
  if (entityType === "service") {
    const lookupIds = Array.from(new Set([
      ...getPrefixedEntityLookupIds(entityId, "s"),
      ...getPrefixedEntityLookupIds(entityId, "p"),
    ]));
    return serviceProviders.find((item) => lookupIds.includes(item.id))?.id ?? entityId;
  }
  if (entityType === "event") {
    const lookupIds = getPrefixedEntityLookupIds(entityId, "e");
    return mockEvents.find((item) => lookupIds.includes(item.id))?.id ?? entityId;
  }
  if (entityType === "person" || entityType === "profile") {
    return entityId.replace(/^api-person-/, "").replace(/^(\d+)$/, "u$1");
  }
  return entityId;
}

function isSameSavedTarget(item: LiveSavedItem & { userId?: string }, payload: ToggleLocalSavedItemPayload) {
  return item.userId === payload.userId
    && item.entityType === payload.entityType
    && canonicalLocalSavedEntityId(item.entityType as SavedEntityType, item.entityId) === canonicalLocalSavedEntityId(payload.entityType, payload.entityId);
}

function isSavedItem(value: unknown): value is LiveSavedItem & { userId?: string } {
  if (!value || typeof value !== "object") {
    return false;
  }

  const item = value as Partial<LiveSavedItem> & { userId?: unknown };
  return typeof item.id === "string"
    && typeof item.entityType === "string"
    && typeof item.entityId === "string"
    && typeof item.createdAt === "string"
    && (typeof item.userId === "undefined" || typeof item.userId === "string")
    && (typeof item.entityTitle === "undefined" || typeof item.entityTitle === "string")
    && (typeof item.entityMeta === "undefined" || typeof item.entityMeta === "string")
    && (typeof item.route === "undefined" || typeof item.route === "string");
}

async function readStoredSavedItems(): Promise<Array<LiveSavedItem & { userId?: string }>> {
  const rawValue = await AsyncStorage.getItem(LOCAL_SAVED_ITEMS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(isSavedItem);
    }
  } catch {
    return [];
  }

  return [];
}

async function saveStoredSavedItems(items: Array<LiveSavedItem & { userId?: string }>) {
  await AsyncStorage.setItem(LOCAL_SAVED_ITEMS_STORAGE_KEY, JSON.stringify(items));
}

export async function fetchLocalSavedItems(userId: string): Promise<LiveSavedItem[]> {
  const items = await readStoredSavedItems();
  return items.filter((item) => item.userId === userId && !isLocalQaArtifactText(
    item.id,
    item.entityId,
    item.entityTitle,
    item.entityMeta,
    item.route,
  ));
}

export async function toggleLocalSavedItem(payload: ToggleLocalSavedItemPayload): Promise<{ saved: boolean; items: LiveSavedItem[] }> {
  const items = await readStoredSavedItems();
  const canonicalEntityId = canonicalLocalSavedEntityId(payload.entityType, payload.entityId);
  const existingItem = items.find((item) => isSameSavedTarget(item, payload));
  const nextItems = existingItem
    ? items.filter((item) => item.id !== existingItem.id)
    : [
      {
        id: `local-saved-${payload.entityType}-${canonicalEntityId}-${Date.now()}`,
        userId: payload.userId,
        entityType: payload.entityType,
        entityId: canonicalEntityId,
        entityTitle: payload.entityTitle,
        entityMeta: payload.entityMeta,
        route: payload.route,
        createdAt: new Date().toISOString(),
      },
      ...items,
    ];

  await saveStoredSavedItems(nextItems);
  return {
    saved: !existingItem,
    items: nextItems.filter((item) => item.userId === payload.userId),
  };
}

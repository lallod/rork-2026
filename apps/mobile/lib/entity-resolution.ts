import { getEventById, getPersonById, getPostById, getQuestionById, getServiceById } from "@/constants/mock-data";
import type { AppNotification, EntityRoute, ResolvedAppNotification, ResolvedSavedEntry, SavedEntry } from "@/types";

function getEntityResolution(entityType?: string, entityId?: string): { entityTitle?: string; entityMeta?: string; route?: EntityRoute } {
  if (!entityType || !entityId) {
    return {};
  }

  if (entityType === "question") {
    return {
      entityTitle: getQuestionById(entityId)?.title ?? "Question",
      entityMeta: "Question",
      route: "/question/[id]"
    };
  }

  if (entityType === "event") {
    return {
      entityTitle: getEventById(entityId)?.title ?? "Event",
      entityMeta: "Event",
      route: "/event/[id]"
    };
  }

  if (entityType === "service") {
    return {
      entityTitle: getServiceById(entityId)?.name ?? "Service",
      entityMeta: "Service",
      route: "/service/[id]"
    };
  }

  if (entityType === "person" || entityType === "profile") {
    return {
      entityTitle: getPersonById(entityId)?.profile.name ?? "Person",
      entityMeta: "Person",
      route: "/person/[id]"
    };
  }

  if (entityType === "post") {
    return {
      entityTitle: getPostById(entityId)?.caption ?? "Post",
      entityMeta: "Post",
      route: "/post/[id]"
    };
  }

  return {};
}

export function resolveSavedEntry(entry: SavedEntry | ResolvedSavedEntry): ResolvedSavedEntry {
  const resolved = getEntityResolution(entry.entityType, entry.entityId);
  return {
    ...resolved,
    ...entry,
    entityTitle: (entry as ResolvedSavedEntry).entityTitle ?? resolved.entityTitle,
    entityMeta: (entry as ResolvedSavedEntry).entityMeta ?? resolved.entityMeta,
    route: (entry as ResolvedSavedEntry).route ?? resolved.route
  };
}

export function resolveNotification(item: AppNotification | ResolvedAppNotification): ResolvedAppNotification {
  const resolved = getEntityResolution(item.entityType, item.entityId);
  return {
    ...resolved,
    ...item,
    entityTitle: (item as ResolvedAppNotification).entityTitle ?? resolved.entityTitle,
    entityMeta: (item as ResolvedAppNotification).entityMeta ?? resolved.entityMeta,
    route: (item as ResolvedAppNotification).route ?? resolved.route
  };
}

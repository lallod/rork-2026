import { getEventById, getPersonById, getPostById, getQuestionById, getServiceById } from "@/constants/mock-data";
import type { AppNotification, EntityRoute, ResolvedAppNotification, ResolvedSavedEntry, SavedEntry } from "@/types";

const entityRoutes = new Set<EntityRoute>(["/question/[id]", "/service/[id]", "/event/[id]", "/person/[id]", "/post/[id]"]);

const legacyEntityRoutes: Record<string, EntityRoute> = {
  "/question-detail": "/question/[id]",
  "/event-detail": "/event/[id]",
  "/service-profile": "/service/[id]",
  "/user-profile": "/person/[id]",
  "/post-detail": "/post/[id]"
};

const savedEntityTypes = new Set<SavedEntry["entityType"]>(["question", "service", "event", "person", "profile", "post"]);
const notificationTypes = new Set<AppNotification["type"]>([
  "answer",
  "follow",
  "connect",
  "event",
  "service",
  "like",
  "comment",
  "question",
  "post"
]);
const notificationEntityTypes = new Set<NonNullable<AppNotification["entityType"]>>(["question", "event", "service", "profile", "post"]);

type SavedEntryLike = Omit<SavedEntry, "entityType" | "userId"> & {
  entityType?: string;
  entityTitle?: string;
  entityMeta?: string;
  route?: string;
  userId?: string;
};

type NotificationLike = Omit<AppNotification, "type" | "entityType"> & {
  entityType?: string;
  entityTitle?: string;
  entityMeta?: string;
  route?: string;
  type?: string;
};

export function normalizeEntityRoute(route?: string): EntityRoute | undefined {
  if (!route) {
    return undefined;
  }

  if (entityRoutes.has(route as EntityRoute)) {
    return route as EntityRoute;
  }

  return legacyEntityRoutes[route];
}

function normalizeSavedEntityType(value: unknown): SavedEntry["entityType"] | undefined {
  if (value === "profile") {
    return "person";
  }

  if (savedEntityTypes.has(value as SavedEntry["entityType"])) {
    return value as SavedEntry["entityType"];
  }

  return undefined;
}

function normalizeNotificationType(value: unknown): AppNotification["type"] {
  if (notificationTypes.has(value as AppNotification["type"])) {
    return value as AppNotification["type"];
  }

  return "post";
}

function normalizeNotificationEntityType(value: unknown): AppNotification["entityType"] | undefined {
  if (value === "person") {
    return "profile";
  }

  if (notificationEntityTypes.has(value as NonNullable<AppNotification["entityType"]>)) {
    return value as AppNotification["entityType"];
  }

  return undefined;
}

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

export function resolveSavedEntry(entry: SavedEntry | ResolvedSavedEntry | SavedEntryLike): ResolvedSavedEntry {
  const entityType = normalizeSavedEntityType(entry.entityType);
  const normalizedEntry = {
    ...entry,
    entityType: entityType ?? "post",
    userId: entry.userId ?? "self"
  } as SavedEntry;
  const resolved = entityType ? getEntityResolution(entityType, normalizedEntry.entityId) : {};
  return {
    ...resolved,
    ...normalizedEntry,
    entityTitle: (entry as ResolvedSavedEntry).entityTitle ?? resolved.entityTitle,
    entityMeta: (entry as ResolvedSavedEntry).entityMeta ?? resolved.entityMeta,
    route: resolved.route ?? normalizeEntityRoute((entry as SavedEntryLike).route)
  };
}

export function resolveNotification(item: AppNotification | ResolvedAppNotification | NotificationLike): ResolvedAppNotification {
  const normalizedItem = {
    ...item,
    entityType: normalizeNotificationEntityType(item.entityType),
    type: normalizeNotificationType(item.type)
  } as AppNotification;
  const resolved = getEntityResolution(normalizedItem.entityType, normalizedItem.entityId);
  return {
    ...resolved,
    ...normalizedItem,
    entityTitle: (item as ResolvedAppNotification).entityTitle ?? resolved.entityTitle,
    entityMeta: (item as ResolvedAppNotification).entityMeta ?? resolved.entityMeta,
    route: resolved.route ?? normalizeEntityRoute((item as NotificationLike).route)
  };
}

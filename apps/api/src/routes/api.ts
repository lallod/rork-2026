import { Request, Response, Router } from "express";
import { createToken, getRequestUser, hashPassword, requireAuth, verifyPassword, type AuthUser } from "../lib/auth.js";
import { getDemoStore, getDemoStoreFilePath, mutateDemoStore, mutateDemoStoreAtomically, resetDemoStore, saveDemoStore } from "../lib/demo-store.js";
import { MessageAttemptConflict, messageAttemptId, parseMessageClientId, requireSameMessageContent, saveMessageAttempt } from "../lib/message-send.js";
import { isDatabaseConfigured, isPreviewMembershipCheckoutAllowed } from "../lib/env.js";
import { initialEvents, initialFeedPosts, initialMemberships, initialMessageRequests, initialMessages, initialNotifications, initialProfiles, initialQuestions, initialSavedItems, initialServiceReviews, initialServices } from "../lib/mock-data.js";
import { getPrisma, withDatabase } from "../lib/prisma.js";
import { sortEventsByRelevance, sortFeedByRelevance, sortProfilesByRelevance, sortQuestionsByRelevance, sortServicesByRelevance } from "../lib/relevance.js";
import { getPublicMediaUrl, MediaUploadError, saveMediaUpload } from "../lib/media-storage.js";
import { listPushDevices, normalizePushDeviceInput, normalizePushToken, PushDeviceError, removePushDevice, removePushDevicesForUser, upsertPushDevice } from "../lib/push-devices.js";
import { sendExpoPushNotifications } from "../lib/expo-push.js";
import { isGoogleAuthConfigured, verifyGoogleIdToken } from "../lib/google-auth.js";
import type { FeedPost, Locale, Question, Service } from "@kurdlove/shared";
import type { AccountStatus, Prisma } from "@prisma/client";

export const apiRouter = Router();

const MAX_SERVICE_GALLERY_IMAGES = 8;
const MAX_SERVICE_OFFERINGS = 20;
const MAX_SERVICE_SUBCATEGORIES = 20;
const MAX_SERVICE_TAGS = 20;
const MAX_SHORT_TEXT_LENGTH = 160;
const MAX_MEDIUM_TEXT_LENGTH = 1000;
const MAX_LONG_TEXT_LENGTH = 4000;
const HIDDEN_ACCOUNT_STATUSES: AccountStatus[] = ["INCOMPLETE_PROFILE", "SUSPENDED", "BANNED", "DELETED"];
const MIN_PROFILE_AGE = 18;
const MAX_PROFILE_AGE = 100;

type DatabaseClient = NonNullable<ReturnType<typeof getPrisma>>;

const routerMethods = ["get", "post", "patch", "put", "delete"] as const;
type RouterMethod = typeof routerMethods[number];
type ApiRouter = ReturnType<typeof Router>;
type RouteHandler = (req: Request, res: Response, next: (error?: unknown) => void) => unknown;
type MutableRouter = Record<RouterMethod, (...args: unknown[]) => ApiRouter>;

function isPromiseLike(value: unknown): value is Promise<unknown> {
  return typeof value === "object"
    && value !== null
    && "catch" in value
    && typeof (value as { catch?: unknown }).catch === "function";
}

function wrapAsyncHandler(handler: RouteHandler): RouteHandler {
  return (req: Request, res: Response, next: (error?: unknown) => void) => {
    try {
      const result = handler(req, res, next);
      if (isPromiseLike(result)) {
        void result.catch(next);
      }
    } catch (error) {
      next(error);
    }
  };
}

function wrapRouterAsyncHandlers(router: ApiRouter) {
  const mutableRouter = router as unknown as MutableRouter;

  routerMethods.forEach((method) => {
    const original = mutableRouter[method].bind(router);

    mutableRouter[method] = (...args: unknown[]) => {
      const wrappedArgs = args.map((arg, index) => {
        if (index === 0 || typeof arg !== "function") {
          return arg;
        }

        return wrapAsyncHandler(arg as RouteHandler);
      });

      return original(...wrappedArgs);
    };
  });
}

wrapRouterAsyncHandlers(apiRouter);

function nowIso() {
  return new Date().toISOString();
}

function formatRelativeShort(value: string) {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) {
    return "Now";
  }

  const minutes = Math.max(1, Math.round((Date.now() - timestamp) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

function formatEventDateLabel(input: unknown) {
  const date = typeof input === "string" || input instanceof Date
    ? new Date(input)
    : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const safeDate = Number.isNaN(date.getTime())
    ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    : date;

  return safeDate.toLocaleDateString("en-GB", { day: "2-digit", month: "long" });
}

function formatEventTimeLabel(input: unknown) {
  const date = typeof input === "string" || input instanceof Date
    ? new Date(input)
    : null;

  if (!date || Number.isNaN(date.getTime())) {
    return "7:00 PM";
  }

  return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
}

function getApiFutureEventStartsAt(daysFromNow: number, hour = 18) {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  date.setHours(hour, 0, 0, 0);
  return date;
}

function formatEventDisplayDate(dateLabel: string, startsAt?: string | Date | null) {
  if (dateLabel.includes(",")) {
    return dateLabel;
  }

  const date = typeof startsAt === "string" || startsAt instanceof Date
    ? new Date(startsAt)
    : null;
  const year = date && !Number.isNaN(date.getTime())
    ? date.getFullYear()
    : new Date().getFullYear();

  return `${dateLabel}, ${year}`;
}

function parseEventStartsAt(input: unknown) {
  if (typeof input !== "string" && !(input instanceof Date)) {
    return null;
  }

  const date = new Date(input);
  return Number.isNaN(date.getTime())
    ? null
    : date;
}

function isFutureEventDate(date: Date) {
  return date.getTime() > Date.now();
}

function normalizeUserId(input: unknown) {
  if (typeof input !== "string" || !input.length || input === "self" || input === "me") {
    return "u1";
  }

  return normalizeLegacyNumericUserId(input);
}

function normalizeParticipantId(input: string) {
  const normalizedInput = input.replace(/^api-person-/, "");
  return normalizeLegacyNumericUserId(normalizedInput);
}

function normalizeRequestedProfileId(input: string, authUser?: AuthUser | null) {
  if ((input === "me" || input === "self") && authUser?.userId) {
    return authUser.userId;
  }

  return normalizeParticipantId(input);
}

function getFeedPostLookupIds(input: string) {
  const baseId = input.replace(/-page-\d+$/, "");
  const prefixedId = /^\d+$/.test(baseId) ? `p${baseId}` : null;
  return Array.from(new Set([input, baseId, prefixedId].filter(Boolean))) as string[];
}

function getPrefixedEntityLookupIds(input: string, prefix: string) {
  const baseId = input.replace(/-page-\d+$/, "");
  const prefixedId = /^\d+$/.test(baseId) ? `${prefix}${baseId}` : null;
  return Array.from(new Set([input, baseId, prefixedId].filter(Boolean))) as string[];
}

function participantIdsMatch(left: string, right: string) {
  return normalizeParticipantId(left) === normalizeParticipantId(right);
}

function getConversationParticipantIds(firstUserId: string, secondUserId: string) {
  const first = normalizeParticipantId(firstUserId);
  const second = normalizeParticipantId(secondUserId);
  return first.localeCompare(second) <= 0 ? [first, second] as const : [second, first] as const;
}

function participantListIncludes(ids: string[] | null | undefined, targetId: string) {
  return (ids ?? []).some((id) => participantIdsMatch(id, targetId));
}

function getProfileBlockConflict(
  actorBlockedProfileIds: string[] | null | undefined,
  targetBlockedProfileIds: string[] | null | undefined,
  actorId: string,
  targetId: string
) {
  if (participantListIncludes(actorBlockedProfileIds, targetId)) {
    return "You blocked this profile. Unblock them before interacting.";
  }
  if (participantListIncludes(targetBlockedProfileIds, actorId)) {
    return "This profile is not available for this interaction.";
  }
  return null;
}

function canRequesterSeeProfile(
  requesterId: string,
  profileId: string,
  requesterHiddenProfileIds?: string[] | null,
  requesterBlockedProfileIds?: string[] | null,
  profileBlockedRequesterIds?: string[] | null
) {
  if (participantIdsMatch(requesterId, profileId)) {
    return true;
  }
  if (participantListIncludes(requesterHiddenProfileIds, profileId)) {
    return false;
  }
  if (participantListIncludes(requesterBlockedProfileIds, profileId)) {
    return false;
  }
  if (participantListIncludes(profileBlockedRequesterIds, requesterId)) {
    return false;
  }
  return true;
}

function normalizeLiveUserId(input: string) {
  return normalizeLegacyNumericUserId(input);
}

function normalizeLegacyNumericUserId(input: string) {
  if (!/^\d+$/.test(input)) {
    return input;
  }

  return `u${Number(input) + 1}`;
}

function toLegacyDisplayUserId(input: string) {
  const match = input.match(/^u(\d+)$/);
  if (!match) {
    return input;
  }

  const numericId = Number(match[1]);
  return numericId <= 1 ? input : String(numericId - 1);
}

function trimmedString(input: unknown) {
  return typeof input === "string" ? input.trim() : "";
}

function normalizeDatingAction(input: unknown) {
  const action = trimmedString(input).toLowerCase();
  return action === "like" || action === "superlike" || action === "pass" ? action : null;
}

function isTooLong(value: string, maxLength: number) {
  return value.length > maxLength;
}

const AUTH_PASSWORD_MAX_LENGTH = 256;

function isValidEmail(value: string) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function normalizeLimitedStringList(input: unknown, maxItems: number, maxLength: number) {
  if (!Array.isArray(input)) {
    return [];
  }

  const seen = new Set<string>();
  const items: string[] = [];
  for (const value of input.slice(0, maxItems * 4)) {
    if (items.length >= maxItems) {
      break;
    }
    if (typeof value !== "string") {
      continue;
    }
    const trimmed = value.trim().slice(0, maxLength);
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) {
      continue;
    }
    seen.add(key);
    items.push(trimmed);
  }

  return items;
}

function parseListLimit(input: unknown, fallback = 50, max = 100, options: { strict?: boolean } = {}) {
  if (options.strict) {
    if (input === undefined) return fallback;
    if (typeof input !== "string" || !/^[1-9]\d*$/.test(input)) return 0;
    const value = Number(input);
    return Number.isInteger(value) && value <= max ? value : 0;
  }
  const rawValue = Array.isArray(input) ? input[0] : input;
  const parsed = typeof rawValue === "string" ? Number(rawValue) : Number.NaN;
  if (!Number.isInteger(parsed) || parsed < 1) {
    return fallback;
  }

  return Math.min(parsed, max);
}

function parseListOffset(input: unknown, max = 5000) {
  const rawValue = Array.isArray(input) ? input[0] : input;
  const parsed = typeof rawValue === "string" ? Number(rawValue) : Number.NaN;
  if (!Number.isInteger(parsed) || parsed < 0) {
    return 0;
  }

  return Math.min(parsed, max);
}

function isPlainObject(input: unknown): input is Record<string, unknown> {
  return Boolean(input && typeof input === "object" && !Array.isArray(input));
}

function rejectNonObjectBody(req: Request, res: Response) {
  if (req.body !== undefined && req.body !== null && !isPlainObject(req.body)) {
    res.status(400).json({ message: "Request body must be an object" });
    return true;
  }

  return false;
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function normalizeRole(role?: string | null) {
  const lower = String(role ?? "MEMBER").toLowerCase();
  if (lower === "organization") return "organization";
  if (lower === "business") return "business";
  if (lower === "admin") return "admin";
  return "member";
}

function sharedRoleToDbRole(role?: string | null): "MEMBER" | "ORGANIZATION" | "BUSINESS" | "ADMIN" {
  const normalized = normalizeRole(role);
  if (normalized === "organization") return "ORGANIZATION";
  if (normalized === "business") return "BUSINESS";
  if (normalized === "admin") return "ADMIN";
  return "MEMBER";
}

function getSeedEmail(profileId: string) {
  return profileId === "u1" ? "demo@kurdlove.app" : `${profileId}@demo.kurdlove.app`;
}

function getPreviewAdminUser(req: Request, authUser?: AuthUser | null): AuthUser | null {
  if (process.env.NODE_ENV === "production") {
    return null;
  }

  const previewRole = String(req.header("x-kurdlove-preview-role") ?? req.header("x-hevra-preview-role") ?? "").toLowerCase();
  if (previewRole !== "admin" && previewRole !== "super_admin") {
    return null;
  }

  return {
    userId: authUser?.userId ?? "preview-admin",
    email: authUser?.email ?? "preview-admin@kurdlove.local",
    role: "ADMIN"
  };
}

async function requireAdminRequest(req: Request, res: Response) {
  const authUser = getRequestUser(req);
  const db = getPrisma();

  if (authUser && db) {
    try {
      const userStatus = await db.user.findUnique({
        where: { id: authUser.userId },
        select: { accountStatus: true }
      });
      if (!userStatus || userStatus.accountStatus === "DELETED" || userStatus.accountStatus === "BANNED") {
        res.status(404).json({ message: "User not found" });
        return null;
      }
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Admin user status validation failed", error)) {
        res.status(500).json({ message: "Could not validate admin access" });
        return null;
      }
    }
  }

  const previewAdminUser = getPreviewAdminUser(req, authUser);
  if (previewAdminUser) {
    return previewAdminUser;
  }

  if (!authUser) {
    res.status(401).json({ message: "Authentication required" });
    return null;
  }

  if (String(authUser.role).toUpperCase() !== "ADMIN") {
    res.status(403).json({ message: "Admin access required" });
    return null;
  }

  if (db) {
    try {
      const user = await db.user.findUnique({
        where: { id: authUser.userId },
        select: {
          id: true,
          email: true,
          role: true,
          accountStatus: true
        }
      });

      if (!user) {
        res.status(404).json({ message: "User not found" });
        return null;
      }

      if (user.role !== "ADMIN") {
        res.status(403).json({ message: "Admin access required" });
        return null;
      }

      if (user.accountStatus === "SUSPENDED" || user.accountStatus === "BANNED" || user.accountStatus === "DELETED") {
        res.status(403).json({ message: "Admin access disabled" });
        return null;
      }

      return {
        userId: user.id,
        email: user.email,
        role: user.role
      };
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Admin user validation failed", error)) {
        res.status(500).json({ message: "Could not validate admin access" });
        return null;
      }
    }
  }

  const demoAdminProfile = getDemoStore().profiles.find((profile) => participantIdsMatch(profile.id, authUser.userId));
  if (!demoAdminProfile) {
    res.status(404).json({ message: "User not found" });
    return null;
  }

  if (normalizeRole(demoAdminProfile.role) !== "admin") {
    res.status(403).json({ message: "Admin access required" });
    return null;
  }

  if ((demoAdminProfile as { accountStatus?: string }).accountStatus === "suspended") {
    res.status(403).json({ message: "Admin access disabled" });
    return null;
  }

  return authUser;
}

function requireDevelopmentRequest(res: Response) {
  if (process.env.NODE_ENV === "production") {
    res.status(404).json({ message: "Not found" });
    return false;
  }

  return true;
}

function isProductionDatabaseAuthoritative() {
  return process.env.NODE_ENV === "production" && isDatabaseConfigured();
}

function shouldUseDemoFallbackOnDatabaseError(label: string, error: unknown) {
  const renderedError = error instanceof Error ? error.message : error;
  if (process.env.NODE_ENV === "production") {
    console.warn(`[database] ${label}`, renderedError);
    return false;
  }

  console.warn(`[database] ${label}; using demo store`, renderedError);
  return true;
}

function isPrismaUniqueConstraintError(error: unknown) {
  return Boolean(error && typeof error === "object" && "code" in error && String(error.code) === "P2002");
}

function rejectUnauthenticatedProduction(authUser: AuthUser | null, res: Response) {
  const method = res.req?.method?.toUpperCase();
  const isMutation = method === "POST" || method === "PATCH" || method === "PUT" || method === "DELETE";

  if ((process.env.NODE_ENV === "production" || isMutation) && !authUser) {
    res.status(401).json({ message: "Authentication required" });
    return true;
  }

  return false;
}

function requireAuthenticatedUser(req: Request, res: Response) {
  const authUser = getRequestUser(req);
  if (!authUser) {
    res.status(401).json({ message: "Authentication required" });
    return null;
  }

  return authUser;
}

async function syncDatabaseBlocksFromSettings(db: DatabaseClient, blockerId: string, blockedProfileIds?: string[]) {
  if (!blockedProfileIds) {
    return;
  }

  const nextBlockedIds = Array.from(new Set(blockedProfileIds
    .map((id) => normalizeLiveUserId(id))
    .filter((id) => id.length > 0 && !participantIdsMatch(id, blockerId))));

  const existingActiveBlocks = await db.block.findMany({
    where: { blockerId, status: "ACTIVE" },
    select: { id: true, blockedId: true }
  });
  const existingActiveBlockedIds = new Set(existingActiveBlocks.map((block) => block.blockedId));
  const nextBlockedIdSet = new Set(nextBlockedIds);
  const removedBlockIds = existingActiveBlocks
    .filter((block) => !nextBlockedIdSet.has(block.blockedId))
    .map((block) => block.id);
  const addedBlockedIds = nextBlockedIds.filter((blockedId) => !existingActiveBlockedIds.has(blockedId));

  await db.$transaction([
    ...(removedBlockIds.length > 0
      ? [db.block.updateMany({
        where: { id: { in: removedBlockIds } },
        data: { status: "REMOVED", deletedAt: new Date() }
      })]
      : []),
    ...addedBlockedIds.map((blockedId) => db.block.create({
      data: {
        blockerId,
        blockedId,
        status: "ACTIVE"
      }
    }))
  ]);
}

async function createAdminActionLog(
  db: DatabaseClient,
  actorId: string | null | undefined,
  action: string,
  entityType: string,
  entityId?: string | null,
  metadata: Record<string, unknown> = {}
) {
  await db.adminAction.create({
    data: {
      actorId: actorId || null,
      action,
      entityType,
      entityId: entityId ?? null,
      metadata: metadata as Prisma.InputJsonValue
    }
  });
}

async function requireActiveDatabaseUser(db: DatabaseClient, userId: string, res: Response) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, accountStatus: true } });
  if (!user || user.accountStatus === "DELETED" || user.accountStatus === "BANNED") {
    res.status(404).json({ message: "User not found" });
    return null;
  }
  return user;
}

async function collectOwnedEntityIdsForAccountDelete(db: DatabaseClient, userId: string) {
  const [posts, questions, services, events] = await Promise.all([
    db.post.findMany({ where: { authorId: userId }, select: { id: true } }),
    db.question.findMany({ where: { authorId: userId }, select: { id: true } }),
    db.service.findMany({ where: { ownerId: userId }, select: { id: true } }),
    db.event.findMany({ where: { organizerId: userId }, select: { id: true } }),
  ]);

  return {
    postIds: posts.map((item) => item.id),
    questionIds: questions.map((item) => item.id),
    serviceIds: services.map((item) => item.id),
    eventIds: events.map((item) => item.id),
  };
}

async function deleteDatabaseAccount(db: DatabaseClient, userId: string) {
  const owned = await collectOwnedEntityIdsForAccountDelete(db, userId);

  return db.$transaction(async (tx) => {
    const deletedAt = new Date();
    const softDeletedUser = await tx.user.updateMany({
      where: { id: userId, accountStatus: { not: "DELETED" } },
      data: { accountStatus: "DELETED", deletedAt },
    });

    if (softDeletedUser.count !== 1) {
      return {
        deleted: false,
        referencesRemoved: 0,
        profileReferencesRemoved: 0,
        owned,
      };
    }

    const settingsReferencingDeletedUser = await tx.userSettings.findMany({
      where: {
        OR: [
          { hiddenProfileIds: { has: userId } },
          { blockedProfileIds: { has: userId } },
        ],
      },
      select: {
        userId: true,
        hiddenProfileIds: true,
        blockedProfileIds: true,
      },
    });
    const profileReferenceIdsRemoved = settingsReferencingDeletedUser.reduce((total, settings) => {
      const hiddenReferences = settings.hiddenProfileIds.filter((id) => participantIdsMatch(id, userId)).length;
      const blockedReferences = settings.blockedProfileIds.filter((id) => participantIdsMatch(id, userId)).length;
      return total + hiddenReferences + blockedReferences;
    }, 0);
    const profileReferenceUpdates = settingsReferencingDeletedUser.map((settings) => tx.userSettings.update({
      where: { userId: settings.userId },
      data: {
        hiddenProfileIds: settings.hiddenProfileIds.filter((id) => !participantIdsMatch(id, userId)),
        blockedProfileIds: settings.blockedProfileIds.filter((id) => !participantIdsMatch(id, userId)),
      },
    }));

    await Promise.all([
      tx.userSettings.updateMany({ where: { userId }, data: { profileVisibility: "none", hiddenProfileIds: [], blockedProfileIds: [] } }),
      ...profileReferenceUpdates,
      tx.profilePhoto.updateMany({ where: { userId }, data: { status: "HIDDEN", deletedAt } }),
      tx.mediaAsset.updateMany({ where: { ownerId: userId }, data: { status: "HIDDEN", deletedAt } }),
      tx.post.updateMany({ where: { authorId: userId }, data: { status: "HIDDEN" } }),
      tx.postComment.updateMany({ where: { authorId: userId }, data: { status: "HIDDEN" } }),
      tx.question.updateMany({ where: { authorId: userId }, data: { status: "HIDDEN" } }),
      tx.answer.updateMany({ where: { authorId: userId }, data: { status: "HIDDEN" } }),
      tx.service.updateMany({ where: { ownerId: userId }, data: { status: "HIDDEN", listingStatus: "removed" } }),
      tx.serviceProvider.updateMany({
        where: { ownerId: userId },
        data: { status: "HIDDEN", listingStatus: "removed", deletedAt },
      }),
      tx.serviceListing.updateMany({ where: { ownerId: userId }, data: { status: "removed" } }),
      tx.serviceReview.updateMany({ where: { authorId: userId }, data: { status: "HIDDEN" } }),
      tx.event.updateMany({ where: { organizerId: userId }, data: { status: "HIDDEN" } }),
      tx.block.updateMany({
        where: {
          status: "ACTIVE",
          OR: [{ blockerId: userId }, { blockedId: userId }],
        },
        data: { status: "REMOVED", deletedAt },
      }),
      tx.pushDevice.deleteMany({ where: { userId } }),
    ]);

    const cleanupOperations: Promise<{ count: number }>[] = [
      tx.notification.deleteMany({ where: { entityType: "profile", entityId: userId } }),
      tx.savedItem.deleteMany({ where: { entityType: "PROFILE", entityId: userId } }),
    ];

    if (owned.postIds.length > 0) {
      cleanupOperations.push(
        tx.notification.deleteMany({ where: { entityType: "post", entityId: { in: owned.postIds } } }),
        tx.savedItem.deleteMany({ where: { entityType: "POST", entityId: { in: owned.postIds } } }),
      );
      await tx.message.updateMany({
        where: { sharedPostId: { in: owned.postIds } },
        data: {
          sharedPostId: null,
          sharedPostName: null,
          sharedPostImage: null,
        },
      });
    }

    if (owned.questionIds.length > 0) {
      cleanupOperations.push(
        tx.notification.deleteMany({ where: { entityType: "question", entityId: { in: owned.questionIds } } }),
        tx.savedItem.deleteMany({ where: { entityType: "QUESTION", entityId: { in: owned.questionIds } } }),
      );
    }

    if (owned.serviceIds.length > 0) {
      cleanupOperations.push(
        tx.notification.deleteMany({ where: { entityType: "service", entityId: { in: owned.serviceIds } } }),
        tx.savedItem.deleteMany({ where: { entityType: "SERVICE", entityId: { in: owned.serviceIds } } }),
      );
      await tx.message.updateMany({
        where: { sharedServiceId: { in: owned.serviceIds } },
        data: {
          sharedServiceId: null,
          sharedServiceName: null,
          sharedServiceImage: null,
        },
      });
    }

    if (owned.eventIds.length > 0) {
      cleanupOperations.push(
        tx.notification.deleteMany({ where: { entityType: "event", entityId: { in: owned.eventIds } } }),
        tx.savedItem.deleteMany({ where: { entityType: "EVENT", entityId: { in: owned.eventIds } } }),
      );
      await tx.message.updateMany({
        where: { sharedEventId: { in: owned.eventIds } },
        data: {
          sharedEventId: null,
          sharedEventName: null,
          sharedEventImage: null,
        },
      });
    }

    await tx.message.updateMany({
      where: { sharedProfileId: userId },
      data: {
        sharedProfileId: null,
        sharedProfileName: null,
        sharedProfileImage: null,
      },
    });

    const cleanupCounts = await Promise.all(cleanupOperations);

    return {
      deleted: true,
      referencesRemoved: cleanupCounts.reduce((total, item) => total + item.count, 0),
      profileReferencesRemoved: profileReferenceIdsRemoved,
      owned,
    };
  });
}

function deleteDemoAccount(userId: string) {
  return mutateDemoStore((store) => {
    const ownedPostIds = store.feedPosts.filter((item) => item.authorId === userId).map((item) => item.id);
    const ownedQuestionIds = store.questions.filter((item) => item.authorId === userId).map((item) => item.id);
    const ownedServiceIds = store.services.filter((item) => item.ownerId === userId).map((item) => item.id);
    const ownedEventIds = store.events.filter((item) => item.organizerId === userId).map((item) => item.id);
    const ownedPostIdSet = new Set(ownedPostIds);
    const ownedQuestionIdSet = new Set(ownedQuestionIds);
    const ownedServiceIdSet = new Set(ownedServiceIds);
    const ownedEventIdSet = new Set(ownedEventIds);
    const beforeProfiles = store.profiles.length;
    const beforeAuthUsers = store.authUsers.length;

    store.authUsers = store.authUsers.filter((item) => item.id !== userId);
    store.profiles = store.profiles.filter((item) => item.id !== userId);
    store.userPreferences = store.userPreferences.filter((item) => item.userId !== userId);
    store.memberships = store.memberships.filter((item) => item.userId !== userId);
    store.feedPosts = store.feedPosts.filter((item) => item.authorId !== userId);
    store.postComments = store.postComments.filter((item) => item.authorId !== userId && !ownedPostIdSet.has(item.postId));
    store.messages = store.messages
      .filter((item) => item.senderId !== userId && item.recipientId !== userId)
      .map((item) => ({
        ...item,
        sharedProfileId: item.sharedProfileId === userId ? undefined : item.sharedProfileId,
        sharedProfileName: item.sharedProfileId === userId ? undefined : item.sharedProfileName,
        sharedProfileImage: item.sharedProfileId === userId ? undefined : item.sharedProfileImage,
        sharedServiceId: item.sharedServiceId && ownedServiceIdSet.has(item.sharedServiceId) ? undefined : item.sharedServiceId,
        sharedServiceName: item.sharedServiceId && ownedServiceIdSet.has(item.sharedServiceId) ? undefined : item.sharedServiceName,
        sharedServiceImage: item.sharedServiceId && ownedServiceIdSet.has(item.sharedServiceId) ? undefined : item.sharedServiceImage,
        sharedEventId: item.sharedEventId && ownedEventIdSet.has(item.sharedEventId) ? undefined : item.sharedEventId,
        sharedEventName: item.sharedEventId && ownedEventIdSet.has(item.sharedEventId) ? undefined : item.sharedEventName,
        sharedEventImage: item.sharedEventId && ownedEventIdSet.has(item.sharedEventId) ? undefined : item.sharedEventImage,
        sharedPostId: item.sharedPostId && ownedPostIdSet.has(item.sharedPostId) ? undefined : item.sharedPostId,
        sharedPostName: item.sharedPostId && ownedPostIdSet.has(item.sharedPostId) ? undefined : item.sharedPostName,
        sharedPostImage: item.sharedPostId && ownedPostIdSet.has(item.sharedPostId) ? undefined : item.sharedPostImage,
      }));
    store.messageRequests = store.messageRequests.filter((item) => item.userId !== userId && item.recipientId !== userId);
    store.questions = store.questions.filter((item) => item.authorId !== userId);
    store.answers = store.answers.filter((item) => item.authorId !== userId && !ownedQuestionIdSet.has(item.questionId));
    store.services = store.services.filter((item) => item.ownerId !== userId);
    store.serviceReviews = store.serviceReviews.filter((item) => item.authorId !== userId && !ownedServiceIdSet.has(item.serviceId));
    store.events = store.events.filter((item) => item.organizerId !== userId);
    store.savedItems = store.savedItems.filter((item) => (
      item.userId !== userId
      && !(item.entityType === "profile" && item.entityId === userId)
      && !(item.entityType === "person" && item.entityId === userId)
      && !(item.entityType === "post" && ownedPostIdSet.has(item.entityId))
      && !(item.entityType === "question" && ownedQuestionIdSet.has(item.entityId))
      && !(item.entityType === "service" && ownedServiceIdSet.has(item.entityId))
      && !(item.entityType === "event" && ownedEventIdSet.has(item.entityId))
    ));
    store.notifications = store.notifications.filter((item) => (
      item.userId !== userId
      && !(item.entityType === "profile" && item.entityId === userId)
      && !(item.entityType === "post" && item.entityId && ownedPostIdSet.has(item.entityId))
      && !(item.entityType === "question" && item.entityId && ownedQuestionIdSet.has(item.entityId))
      && !(item.entityType === "service" && item.entityId && ownedServiceIdSet.has(item.entityId))
      && !(item.entityType === "event" && item.entityId && ownedEventIdSet.has(item.entityId))
    ));
    store.reports = store.reports.filter((item) => (
      item.reporterId !== userId
      && !(item.entityType === "profile" && item.entityId === userId)
      && !(item.entityType === "post" && ownedPostIdSet.has(item.entityId))
      && !(item.entityType === "question" && ownedQuestionIdSet.has(item.entityId))
      && !(item.entityType === "service" && ownedServiceIdSet.has(item.entityId))
      && !(item.entityType === "event" && ownedEventIdSet.has(item.entityId))
    ));
    store.userPreferences = store.userPreferences.map((item) => ({
      ...item,
      hiddenProfileIds: item.hiddenProfileIds?.filter((id) => id !== userId),
      blockedProfileIds: item.blockedProfileIds?.filter((id) => id !== userId),
    }));

    return {
      deleted: store.profiles.length < beforeProfiles || store.authUsers.length < beforeAuthUsers,
      owned: {
        postIds: ownedPostIds,
        questionIds: ownedQuestionIds,
        serviceIds: ownedServiceIds,
        eventIds: ownedEventIds,
      },
    };
  });
}

function isMutationRequest(req: Request) {
  const method = req.method.toUpperCase();
  return method === "POST" || method === "PATCH" || method === "PUT" || method === "DELETE";
}

function isDevelopmentOnlyRequest(req: Request) {
  return req.path === "/dev/cleanup-smoke"
    || req.path === "/demo/reset"
    || req.path === "/demo/preset"
    || req.path === "/demo/summary"
    || req.path === "/demo/inspector"
    || req.path === "/moderation/check-text";
}

function isPublicMutationRequest(req: Request) {
  if (req.method.toUpperCase() !== "POST") {
    return false;
  }

  return req.path === "/auth/register"
    || req.path === "/auth/login"
    || (process.env.NODE_ENV !== "production" && (
      req.path === "/dev/cleanup-smoke"
      || req.path === "/demo/reset"
      || req.path === "/demo/preset"
      || req.path === "/moderation/check-text"
    ));
}

function isPublicReadRequest(req: Request) {
  if (req.method.toUpperCase() !== "GET") {
    return false;
  }

  return req.path === "/health"
    || (process.env.NODE_ENV !== "production" && (
      req.path === "/demo/summary"
      || req.path === "/demo/inspector"
    ));
}

apiRouter.use((req: Request, res: Response, next: () => void) => {
  if (process.env.NODE_ENV === "production" && isDevelopmentOnlyRequest(req)) {
    res.status(404).json({ message: "Not found" });
    return;
  }

  next();
});

apiRouter.use((req: Request, res: Response, next: () => void) => {
  const shouldRequireAuth = isMutationRequest(req)
    ? !isPublicMutationRequest(req)
    : process.env.NODE_ENV === "production" && !isPublicReadRequest(req);

  if (!shouldRequireAuth) {
    return next();
  }

  const authUser = getRequestUser(req);
  if (authUser || getPreviewAdminUser(req, authUser)) {
    return next();
  }

  return res.status(401).json({ message: "Authentication required" });
});

apiRouter.use((req: Request, res: Response, next: () => void) => {
  if (!isMutationRequest(req)) {
    return next();
  }

  if (rejectNonObjectBody(req, res)) {
    return;
  }

  return next();
});

function getOptionalViewerId(req: Request, authUser: AuthUser | null) {
  if (authUser) {
    return authUser.userId;
  }

  if (process.env.NODE_ENV === "production") {
    return null;
  }

  const requestedUserId = trimmedString(req.query.userId);
  return requestedUserId ? normalizeUserId(requestedUserId) : null;
}

type ProfileVisibility = "everyone" | "premium" | "none";

const defaultUserNotifications: Record<string, boolean> = {
  Push: true,
  Email: false,
  Sounds: true,
  "Read receipts": true,
  "Online status": true
};

function normalizeProfileVisibility(value: unknown): ProfileVisibility {
  if (value === "premium" || value === "none") {
    return value;
  }

  return "everyone";
}

function normalizeLanguage(value: unknown) {
  const language = trimmedString(value);
  if (!language) {
    return "English";
  }

  const canonicalLanguages: Record<string, string> = {
    english: "English",
    kurdish: "Kurdish",
    norwegian: "Norwegian",
    arabic: "Arabic",
    sorani: "Sorani",
    kurmanji: "Kurmanji"
  };

  return canonicalLanguages[language.toLowerCase()] ?? language;
}

function normalizeLocale(value: unknown): Locale {
  const normalized = trimmedString(value).toLowerCase();
  const supportedLocales: Locale[] = ["kurmanji", "sorani", "english", "norwegian", "swedish"];
  return supportedLocales.includes(normalized as Locale) ? normalized as Locale : "english";
}

function normalizeNotifications(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...defaultUserNotifications };
  }

  const next = { ...defaultUserNotifications };
  Object.entries(value as Record<string, unknown>).forEach(([key, enabled]) => {
    const normalizedValue = normalizeBooleanPreference(enabled);
    if (normalizedValue !== null) {
      next[key] = normalizedValue;
    }
  });
  return next;
}

function normalizeBooleanPreference(value: unknown): boolean | null {
  if (typeof value === "boolean") {
    return value;
  }

  if (typeof value === "number") {
    if (value === 1) return true;
    if (value === 0) return false;
    return null;
  }

  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["1", "true", "yes", "on"].includes(normalized)) return true;
    if (["0", "false", "no", "off"].includes(normalized)) return false;
  }

  return null;
}

function normalizeNotificationUpdates(value: unknown): Partial<Record<string, boolean>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .map(([key, enabled]) => [key, normalizeBooleanPreference(enabled)] as const)
      .filter((entry): entry is readonly [string, boolean] => entry[1] !== null)
  );
}

function dbSettingsToPreference(settings: {
  userId: string;
  preferredLanguage?: string | null;
  city?: string | null;
  notificationsOn?: boolean | null;
  notifications?: unknown;
  profileVisibility?: string | null;
  ageRange?: string | null;
  distance?: string | null;
  genderPreference?: string | null;
  intent?: string | null;
  region?: string | null;
  verifiedOnly?: boolean | null;
  onlineOnly?: boolean | null;
  withPhotosOnly?: boolean | null;
  hiddenProfileIds?: string[] | null;
  blockedProfileIds?: string[] | null;
}) {
  const notifications = normalizeNotifications(settings.notifications);
  return {
    userId: settings.userId,
    language: normalizeLanguage(settings.preferredLanguage),
    city: settings.city ?? "",
    profileVisibility: normalizeProfileVisibility(settings.profileVisibility),
    ageRange: settings.ageRange ?? "24-34",
    distance: settings.distance ?? "Worldwide",
    genderPreference: settings.genderPreference ?? "Everyone",
    intent: settings.intent ?? "Any",
    region: settings.region ?? "All",
    verifiedOnly: Boolean(settings.verifiedOnly),
    onlineOnly: Boolean(settings.onlineOnly),
    withPhotosOnly: settings.withPhotosOnly ?? true,
    notifications: {
      ...notifications,
      Push: settings.notificationsOn ?? notifications.Push
    },
    hiddenProfileIds: settings.hiddenProfileIds ?? [],
    blockedProfileIds: settings.blockedProfileIds ?? [],
    updatedAt: nowIso()
  };
}

type MembershipPlan = "free" | "premium" | "gold";
type MembershipStatus = "inactive" | "active" | "restored" | "cancelled";

function normalizeMembershipPlan(value: unknown): MembershipPlan {
  if (value === "premium" || value === "gold") {
    return value;
  }

  return "free";
}

function normalizeMembershipStatus(value: unknown): MembershipStatus {
  if (value === "active" || value === "restored" || value === "cancelled") {
    return value;
  }

  return "inactive";
}

function dbMembershipToShared(membership: {
  id: string;
  userId: string;
  plan: string;
  status: string;
  renewsAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: membership.id,
    userId: membership.userId,
    plan: normalizeMembershipPlan(membership.plan),
    status: normalizeMembershipStatus(membership.status),
    renewsAt: membership.renewsAt?.toISOString(),
    createdAt: membership.createdAt.toISOString(),
    updatedAt: membership.updatedAt.toISOString()
  };
}

function hasActivePaidMembership(membership?: { plan?: string | null; status?: string | null } | null) {
  if (!membership) {
    return false;
  }

  const plan = normalizeMembershipPlan(membership.plan);
  const status = normalizeMembershipStatus(membership.status);
  return plan !== "free" && (status === "active" || status === "restored");
}

function normalizeMessageType(value?: string | null): "text" | "voice" | "image" | "gif" {
  if (value === "voice" || value === "image" || value === "gif") {
    return value;
  }

  return "text";
}

function normalizeMessageRequestStatus(value?: string | null): "pending" | "accepted" | "declined" {
  if (value === "accepted" || value === "declined") {
    return value;
  }

  return "pending";
}

function dbMessageToShared(message: {
  id: string;
  senderId: string;
  recipientId: string;
  text: string;
  sharedServiceId?: string | null;
  sharedServiceName?: string | null;
  sharedServiceImage?: string | null;
  sharedEventId?: string | null;
  sharedEventName?: string | null;
  sharedEventImage?: string | null;
  sharedProfileId?: string | null;
  sharedProfileName?: string | null;
  sharedProfileImage?: string | null;
  sharedPostId?: string | null;
  sharedPostName?: string | null;
  sharedPostImage?: string | null;
  type?: string | null;
  mediaUri?: string | null;
  isRead: boolean;
  createdAt: Date;
}) {
  return {
    id: message.id,
    senderId: message.senderId,
    recipientId: message.recipientId,
    text: message.text,
    sharedServiceId: message.sharedServiceId ?? undefined,
    sharedServiceName: message.sharedServiceName ?? undefined,
    sharedServiceImage: message.sharedServiceImage ?? undefined,
    sharedEventId: message.sharedEventId ?? undefined,
    sharedEventName: message.sharedEventName ?? undefined,
    sharedEventImage: message.sharedEventImage ?? undefined,
    sharedProfileId: message.sharedProfileId ?? undefined,
    sharedProfileName: message.sharedProfileName ?? undefined,
    sharedProfileImage: message.sharedProfileImage ?? undefined,
    sharedPostId: message.sharedPostId ?? undefined,
    sharedPostName: message.sharedPostName ?? undefined,
    sharedPostImage: message.sharedPostImage ?? undefined,
    createdAt: message.createdAt.toISOString(),
    read: message.isRead,
    type: normalizeMessageType(message.type),
    mediaUri: message.mediaUri ?? undefined
  } as ReturnType<typeof getDemoStore>["messages"][number];
}

function areReadReceiptsEnabled(settings?: { notifications?: unknown } | null) {
  return normalizeNotifications(settings?.notifications)["Read receipts"];
}

function dbMessageToSharedForViewer(
  message: Parameters<typeof dbMessageToShared>[0],
  viewerId: string,
  readReceiptVisibilityByRecipientId: Map<string, boolean>
) {
  const sharedMessage = dbMessageToShared(message);
  if (participantIdsMatch(message.senderId, viewerId)) {
    const recipientReadReceiptsEnabled = readReceiptVisibilityByRecipientId.get(normalizeParticipantId(message.recipientId)) ?? true;
    sharedMessage.read = message.isRead && recipientReadReceiptsEnabled;
  }
  return sharedMessage;
}

function getMessageSharedEntityRefs(message: {
  sharedServiceId?: string | null;
  sharedEventId?: string | null;
  sharedProfileId?: string | null;
  sharedPostId?: string | null;
}) {
  return [
    message.sharedServiceId ? { entityType: "service", entityId: message.sharedServiceId } : null,
    message.sharedEventId ? { entityType: "event", entityId: message.sharedEventId } : null,
    message.sharedProfileId ? { entityType: "profile", entityId: message.sharedProfileId } : null,
    message.sharedPostId ? { entityType: "post", entityId: message.sharedPostId } : null
  ].filter((item): item is { entityType: EntityPreviewType; entityId: string } => Boolean(item));
}

function stripHiddenMessageSharedPreviews<T extends {
  sharedServiceId?: string | null;
  sharedServiceName?: string | null;
  sharedServiceImage?: string | null;
  sharedEventId?: string | null;
  sharedEventName?: string | null;
  sharedEventImage?: string | null;
  sharedProfileId?: string | null;
  sharedProfileName?: string | null;
  sharedProfileImage?: string | null;
  sharedPostId?: string | null;
  sharedPostName?: string | null;
  sharedPostImage?: string | null;
}>(message: T, visibleEntityKeys: Set<string>) {
  const serviceVisible = !message.sharedServiceId || visibleEntityKeys.has(entityPreviewKey("service", message.sharedServiceId));
  const eventVisible = !message.sharedEventId || visibleEntityKeys.has(entityPreviewKey("event", message.sharedEventId));
  const profileVisible = !message.sharedProfileId || visibleEntityKeys.has(entityPreviewKey("profile", message.sharedProfileId));
  const postVisible = !message.sharedPostId || visibleEntityKeys.has(entityPreviewKey("post", message.sharedPostId));

  return {
    ...message,
    sharedServiceId: serviceVisible ? message.sharedServiceId ?? undefined : undefined,
    sharedServiceName: serviceVisible ? message.sharedServiceName ?? undefined : undefined,
    sharedServiceImage: serviceVisible ? message.sharedServiceImage ?? undefined : undefined,
    sharedEventId: eventVisible ? message.sharedEventId ?? undefined : undefined,
    sharedEventName: eventVisible ? message.sharedEventName ?? undefined : undefined,
    sharedEventImage: eventVisible ? message.sharedEventImage ?? undefined : undefined,
    sharedProfileId: profileVisible ? message.sharedProfileId ?? undefined : undefined,
    sharedProfileName: profileVisible ? message.sharedProfileName ?? undefined : undefined,
    sharedProfileImage: profileVisible ? message.sharedProfileImage ?? undefined : undefined,
    sharedPostId: postVisible ? message.sharedPostId ?? undefined : undefined,
    sharedPostName: postVisible ? message.sharedPostName ?? undefined : undefined,
    sharedPostImage: postVisible ? message.sharedPostImage ?? undefined : undefined
  };
}

function getVisibleDemoMessageSharedEntityKeys(viewerId: string, messages: {
  sharedServiceId?: string | null;
  sharedEventId?: string | null;
  sharedProfileId?: string | null;
  sharedPostId?: string | null;
}[]) {
  const visibleKeys = new Set<string>();
  messages.flatMap(getMessageSharedEntityRefs).forEach((entity) => {
    const ownerId = getDemoEntityOwnerProfileId(entity.entityType, entity.entityId);
    if (!isVisibleDemoEntityRef(entity.entityType, entity.entityId) || (ownerId && !canDemoRequesterInteractWithProfileOwner(viewerId, ownerId))) {
      return;
    }
    visibleKeys.add(entityPreviewKey(entity.entityType, entity.entityId));
  });
  return visibleKeys;
}

function areDemoReadReceiptsEnabled(userId: string) {
  const preference = getDemoStore().userPreferences.find((item) => participantIdsMatch(item.userId, userId));
  return normalizeNotifications(preference?.notifications)["Read receipts"];
}

function demoMessageToSharedForViewer<T extends { senderId: string; recipientId: string; read: boolean }>(message: T, viewerId: string) {
  if (!participantIdsMatch(message.senderId, viewerId)) {
    return message;
  }

  return {
    ...message,
    read: message.read && areDemoReadReceiptsEnabled(message.recipientId)
  };
}

function dbMessageRequestToShared(request: {
  id: string;
  userId: string;
  recipientId: string;
  name: string;
  avatar: string;
  message: string;
  status: string;
  createdAt: Date;
}) {
  return {
    id: request.id,
    userId: request.userId,
    recipientId: request.recipientId,
    name: request.name,
    avatar: request.avatar,
    message: request.message,
    createdAt: request.createdAt.toISOString(),
    status: normalizeMessageRequestStatus(request.status)
  } as ReturnType<typeof getDemoStore>["messageRequests"][number];
}

function nextDbRole(role?: string | null) {
  const current = String(role ?? "MEMBER").toUpperCase();
  if (current === "MEMBER") return "BUSINESS";
  if (current === "BUSINESS") return "ORGANIZATION";
  if (current === "ORGANIZATION") return "ADMIN";
  return "MEMBER";
}

function nextSharedRole(role?: string | null) {
  const current = normalizeRole(role);
  if (current === "member") return "business";
  if (current === "business") return "organization";
  if (current === "organization") return "admin";
  return "member";
}

const VALID_PROFILE_GENDERS = new Set(["male", "female", "non-binary"]);
const DEFAULT_PROFILE_INTERESTS = ["Community", "Culture", "Music"];

function normalizeProfileGender(value: unknown) {
  const normalized = String(value ?? "").trim().toLowerCase();
  return VALID_PROFILE_GENDERS.has(normalized) ? normalized as "male" | "female" | "non-binary" : null;
}

function parseBirthDate(value: unknown): Date | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) {
    return undefined;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0, 0));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return undefined;
  }
  return date;
}

function calculateAgeFromBirthDate(birthDate: Date, now = new Date()) {
  let age = now.getUTCFullYear() - birthDate.getUTCFullYear();
  const monthDelta = now.getUTCMonth() - birthDate.getUTCMonth();
  if (monthDelta < 0 || (monthDelta === 0 && now.getUTCDate() < birthDate.getUTCDate())) {
    age -= 1;
  }
  return age;
}

function getValidBirthDate(value: unknown) {
  const birthDate = parseBirthDate(value);
  if (!birthDate) {
    return undefined;
  }
  const age = calculateAgeFromBirthDate(birthDate);
  if (age < MIN_PROFILE_AGE || age > MAX_PROFILE_AGE) {
    return undefined;
  }
  return { birthDate, age };
}

function getValidAge(value: unknown) {
  const requestedAge = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(requestedAge) && requestedAge >= MIN_PROFILE_AGE && requestedAge <= MAX_PROFILE_AGE ? requestedAge : undefined;
}

function getValidCoordinate(value: unknown, min: number, max: number) {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

function ensureProfileInterests(interests?: string[] | null) {
  const cleanInterests = (interests ?? [])
    .map((item) => item.trim())
    .filter((item, index, all) => item.length > 0 && all.indexOf(item) === index);

  return cleanInterests;
}

function uniqueCleanStrings(values?: unknown[] | null) {
  return Array.from(new Set((values ?? [])
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)));
}

function compactRecord(record: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => {
    if (value === undefined || value === null) return false;
    if (typeof value === "string") return value.trim().length > 0;
    if (Array.isArray(value)) return value.length > 0;
    return true;
  }));
}

function dbKurdishCultureInfoToRecord(info?: {
  dialect?: string | null;
  region?: string | null;
  origin?: string | null;
  hometown?: string | null;
  tribe?: string | null;
  traditionalDance?: string | null;
  favoriteFood?: string | null;
  favoriteMusic?: string | null;
  values?: string[] | null;
  newrozCelebration?: string | null;
  heroes?: string[] | null;
  motherTongueLevel?: string | null;
  otherLanguages?: string[] | null;
  diasporaGeneration?: string | null;
  connectionToHomeland?: string | null;
} | null) {
  if (!info) return undefined;
  const record = compactRecord({
    dialect: info.dialect,
    region: info.region,
    origin: info.origin,
    hometown: info.hometown,
    tribe: info.tribe,
    traditionalDance: info.traditionalDance,
    favoriteFood: info.favoriteFood,
    favoriteMusic: info.favoriteMusic,
    values: info.values ?? [],
    newrozCelebration: info.newrozCelebration,
    heroes: info.heroes ?? [],
    motherTongueLevel: info.motherTongueLevel,
    otherLanguages: info.otherLanguages ?? [],
    diasporaGeneration: info.diasporaGeneration,
    connectionToHomeland: info.connectionToHomeland
  });
  return Object.keys(record).length > 0 ? record : undefined;
}

function dbDatingPreferenceToRecord(info?: {
  lookingFor?: string | null;
  relationshipStatus?: string | null;
  minAge?: number | null;
  maxAge?: number | null;
  maxDistanceKm?: number | null;
  genderPreference?: string | null;
  heightCm?: number | null;
  bodyType?: string | null;
  smoking?: string | null;
  drinking?: string | null;
  religion?: string | null;
  religiousLevel?: string | null;
  wantsChildren?: string | null;
  familyOriented?: string | null;
  loveLanguage?: string | null;
  dealbreakers?: string[] | null;
  idealDate?: string | null;
  greenFlags?: string[] | null;
} | null) {
  if (!info) return undefined;
  const record = compactRecord({
    lookingFor: info.lookingFor,
    relationshipStatus: info.relationshipStatus,
    minAge: info.minAge,
    maxAge: info.maxAge,
    maxDistanceKm: info.maxDistanceKm,
    genderPreference: info.genderPreference,
    heightCm: info.heightCm,
    bodyType: info.bodyType,
    smoking: info.smoking,
    drinking: info.drinking,
    religion: info.religion,
    religiousLevel: info.religiousLevel,
    wantsChildren: info.wantsChildren,
    familyOriented: info.familyOriented,
    loveLanguage: info.loveLanguage,
    dealbreakers: info.dealbreakers ?? [],
    idealDate: info.idealDate,
    greenFlags: info.greenFlags ?? []
  });
  return Object.keys(record).length > 0 ? record : undefined;
}

function getStructuredProfilePhotos(user: {
  profilePhotos?: Array<{ url: string; status?: string | null; isPrimary?: boolean | null; sortOrder?: number | null }> | null;
  profile?: { photos?: string[] | null; avatarUrl?: string | null } | null;
}) {
  const activeProfilePhotos = (user.profilePhotos ?? [])
    .filter((photo) => photo.status !== "HIDDEN" && photo.status !== "REMOVED")
    .sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)) || (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    .map((photo) => photo.url)
    .filter(Boolean);
  if (activeProfilePhotos.length > 0) {
    return Array.from(new Set(activeProfilePhotos));
  }
  return Array.from(new Set([...(user.profile?.photos ?? []), user.profile?.avatarUrl].filter((item): item is string => Boolean(item))));
}

function normalizeKurdishCultureInput(value: Record<string, unknown>) {
  return {
    dialect: typeof value.dialect === "string" ? value.dialect.trim() || undefined : undefined,
    region: typeof value.region === "string" ? value.region.trim() || undefined : undefined,
    origin: typeof value.origin === "string" ? value.origin.trim() || undefined : undefined,
    hometown: typeof value.hometown === "string" ? value.hometown.trim() || undefined : undefined,
    tribe: typeof value.tribe === "string" ? value.tribe.trim() || undefined : undefined,
    traditionalDance: Array.isArray(value.traditionalDance) ? uniqueCleanStrings(value.traditionalDance).join(", ") || undefined : typeof value.traditionalDance === "string" ? value.traditionalDance.trim() || undefined : undefined,
    favoriteFood: Array.isArray(value.favoriteKurdishFood) ? uniqueCleanStrings(value.favoriteKurdishFood).join(", ") || undefined : typeof value.favoriteFood === "string" ? value.favoriteFood.trim() || undefined : undefined,
    favoriteMusic: Array.isArray(value.favoriteKurdishMusic) ? uniqueCleanStrings(value.favoriteKurdishMusic).join(", ") || undefined : typeof value.favoriteMusic === "string" ? value.favoriteMusic.trim() || undefined : undefined,
    values: uniqueCleanStrings(Array.isArray(value.values) ? value.values : Array.isArray(value.kurdishValues) ? value.kurdishValues : []),
    newrozCelebration: typeof value.newrozCelebration === "string" ? value.newrozCelebration.trim() || undefined : undefined,
    heroes: uniqueCleanStrings(Array.isArray(value.heroes) ? value.heroes : Array.isArray(value.kurdishHeroes) ? value.kurdishHeroes : []),
    motherTongueLevel: typeof value.motherTongueLevel === "string" ? value.motherTongueLevel.trim() || undefined : undefined,
    otherLanguages: uniqueCleanStrings(Array.isArray(value.otherLanguages) ? value.otherLanguages : []),
    diasporaGeneration: typeof value.diasporaGeneration === "string" ? value.diasporaGeneration.trim() || undefined : undefined,
    connectionToHomeland: typeof value.connectionToHomeland === "string" ? value.connectionToHomeland.trim() || undefined : undefined
  };
}

function normalizeDatingPreferenceInput(value: Record<string, unknown>) {
  const numberField = (field: unknown) => {
    const parsed = Number(field);
    return Number.isFinite(parsed) ? Math.round(parsed) : undefined;
  };
  return {
    lookingFor: typeof value.lookingFor === "string" ? value.lookingFor.trim() || undefined : undefined,
    relationshipStatus: typeof value.relationshipStatus === "string" ? value.relationshipStatus.trim() || undefined : undefined,
    minAge: value.minAge === undefined ? undefined : numberField(value.minAge),
    maxAge: value.maxAge === undefined ? undefined : numberField(value.maxAge),
    maxDistanceKm: value.maxDistanceKm === undefined ? undefined : numberField(value.maxDistanceKm),
    genderPreference: typeof value.genderPreference === "string" ? value.genderPreference.trim() || undefined : undefined,
    heightCm: value.heightCm === undefined ? undefined : numberField(value.heightCm),
    bodyType: typeof value.bodyType === "string" ? value.bodyType.trim() || undefined : undefined,
    smoking: typeof value.smoking === "string" ? value.smoking.trim() || undefined : undefined,
    drinking: typeof value.drinking === "string" ? value.drinking.trim() || undefined : undefined,
    religion: typeof value.religion === "string" ? value.religion.trim() || undefined : undefined,
    religiousLevel: typeof value.religiousLevel === "string" ? value.religiousLevel.trim() || undefined : undefined,
    wantsChildren: typeof value.wantsChildren === "string" ? value.wantsChildren.trim() || undefined : undefined,
    familyOriented: typeof value.familyOriented === "string" ? value.familyOriented.trim() || undefined : undefined,
    loveLanguage: typeof value.loveLanguage === "string" ? value.loveLanguage.trim() || undefined : undefined,
    dealbreakers: uniqueCleanStrings(Array.isArray(value.dealbreakers) ? value.dealbreakers : []),
    idealDate: typeof value.idealDate === "string" ? value.idealDate.trim() || undefined : undefined,
    greenFlags: uniqueCleanStrings(Array.isArray(value.greenFlags) ? value.greenFlags : [])
  };
}

function dbUserToSharedProfile(user: {
  id: string;
  displayName: string;
  role: string;
  accountStatus?: AccountStatus | null;
  profilePhotos?: Array<{ url: string; status?: string | null; isPrimary?: boolean | null; sortOrder?: number | null }> | null;
  kurdishCultureInfo?: Parameters<typeof dbKurdishCultureInfoToRecord>[0];
  datingPreference?: Parameters<typeof dbDatingPreferenceToRecord>[0];
  profile?: {
    bio?: string | null;
    age?: number | null;
    aboutMe?: string | null;
    avatarUrl?: string | null;
    city?: string | null;
    country?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    origin?: string | null;
    hometown?: string | null;
    gender?: string | null;
    occupation?: string | null;
    education?: string | null;
    interests?: string[] | null;
    photos?: string[] | null;
    kurdishCulture?: unknown;
    dating?: unknown;
    isVerified?: boolean | null;
  } | null;
  settings?: {
    preferredLanguage?: string | null;
    secondaryLanguages?: string[] | null;
    profileVisibility?: string | null;
    notifications?: unknown;
  } | null;
}) {
  const preferredLanguage = normalizeLanguage(user.settings?.preferredLanguage);
  const secondaryLanguages = (user.settings?.secondaryLanguages ?? []).map(normalizeLanguage);
  const notificationSettings = normalizeNotifications(user.settings?.notifications);
  const profilePhotos = getStructuredProfilePhotos(user);
  const structuredKurdishCulture = dbKurdishCultureInfoToRecord(user.kurdishCultureInfo);
  const structuredDating = dbDatingPreferenceToRecord(user.datingPreference);

  return {
    id: user.id,
    name: user.displayName,
    city: user.profile?.city ?? "",
    country: user.profile?.country ?? "",
    latitude: user.profile?.latitude ?? undefined,
    longitude: user.profile?.longitude ?? undefined,
    origin: user.profile?.origin ?? "",
    gender: normalizeProfileGender(user.profile?.gender) ?? undefined,
    languages: [preferredLanguage, ...secondaryLanguages].filter(Boolean),
    bio: user.profile?.bio ?? "",
    age: user.profile?.age ?? undefined,
    aboutMe: user.profile?.aboutMe ?? undefined,
    hometown: user.profile?.hometown ?? undefined,
    interests: ensureProfileInterests(user.profile?.interests),
    role: normalizeRole(user.role),
    avatar: user.profile?.avatarUrl ?? profilePhotos[0] ?? "",
    photos: profilePhotos,
    occupation: user.profile?.occupation ?? null,
    education: user.profile?.education ?? null,
    kurdishCulture: structuredKurdishCulture ?? (isPlainRecord(user.profile?.kurdishCulture) ? user.profile?.kurdishCulture : undefined),
    dating: structuredDating ?? (isPlainRecord(user.profile?.dating) ? user.profile?.dating : undefined),
    profileVisibility: normalizeProfileVisibility(user.settings?.profileVisibility),
    accountStatus: user.accountStatus === "INCOMPLETE_PROFILE" ? "incomplete" : user.accountStatus === "SUSPENDED" ? "suspended" : "active",
    onlineStatusVisible: notificationSettings["Online status"],
    verified: Boolean(user.profile?.isVerified)
  } as ReturnType<typeof getDemoStore>["profiles"][number];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function toPrismaJsonRecord(value: unknown): Prisma.InputJsonValue | undefined {
  if (!isPlainRecord(value)) {
    return undefined;
  }

  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function isProfileOnboardingComplete(input?: unknown) {
  const profile = input && typeof input === "object" ? input as {
    profile?: {
      bio?: string | null;
      aboutMe?: string | null;
      city?: string | null;
      country?: string | null;
      photos?: string[] | null;
      kurdishCulture?: unknown;
      dating?: unknown;
    } | null;
    profilePhotos?: Parameters<typeof getStructuredProfilePhotos>[0]["profilePhotos"];
    kurdishCultureInfo?: Parameters<typeof dbKurdishCultureInfoToRecord>[0];
    datingPreference?: Parameters<typeof dbDatingPreferenceToRecord>[0];
    bio?: string | null;
    aboutMe?: string | null;
    city?: string | null;
    country?: string | null;
    photos?: string[] | null;
    kurdishCulture?: unknown;
    dating?: unknown;
  } : null;
  const profileLike = profile?.profile ?? profile;
  const photos = profile?.profilePhotos
    ? getStructuredProfilePhotos(profile as Parameters<typeof getStructuredProfilePhotos>[0])
    : profileLike?.photos ?? [];
  const kurdishCulture = profile?.kurdishCultureInfo
    ? dbKurdishCultureInfoToRecord(profile.kurdishCultureInfo)
    : profileLike?.kurdishCulture;
  const dating = profile?.datingPreference
    ? dbDatingPreferenceToRecord(profile.datingPreference)
    : profileLike?.dating;

  return Boolean(
    profileLike?.bio?.trim()
    && profileLike.aboutMe?.trim()
    && profileLike.city?.trim()
    && profileLike.country?.trim()
    && photos.length > 0
    && isPlainRecord(kurdishCulture)
    && Object.keys(kurdishCulture).length > 0
    && isPlainRecord(dating)
    && Object.keys(dating).length > 0
  );
}

function getDbUserByUserOrProfileIdWhere(id: string) {
  const normalizedId = normalizeParticipantId(id);
  const lookupIds = Array.from(new Set([id, normalizedId]));
  return {
    OR: [
      { id: { in: lookupIds } },
      { profile: { id: { in: lookupIds } } }
    ]
  };
}

function dbStatusToShared(status?: string | null) {
  const lower = String(status ?? "PUBLISHED").toLowerCase();
  if (lower === "hidden") return "hidden";
  if (lower === "reported") return "reported";
  return "published";
}

function sharedStatusToDb(status?: string | null): "PUBLISHED" | "HIDDEN" | "REPORTED" {
  const lower = String(status ?? "published").toLowerCase();
  if (lower === "hidden") return "HIDDEN";
  if (lower === "reported") return "REPORTED";
  return "PUBLISHED";
}

function normalizePostVisibility(input?: string | null) {
  const lower = String(input ?? "Public").trim().toLowerCase();
  if (lower === "followers") return "Followers";
  if (lower === "private") return "Private";
  return "Public";
}

function dbPostVisibilityWhere(viewerId?: string | null) {
  const publicVisibility = { visibility: "Public" };
  if (!viewerId) {
    return publicVisibility;
  }

  return {
    OR: [
      publicVisibility,
      { authorId: viewerId },
      { visibility: "Followers", author: { followers: { some: { followerId: viewerId } } } }
    ]
  };
}

function dbPostNotHiddenByViewerWhere(viewerId?: string | null) {
  return viewerId ? { hiddenBy: { none: { userId: viewerId } } } : {};
}

function dbPostToShared(post: {
  id: string;
  authorId: string;
  caption: string;
  mediaUrl?: string | null;
  mediaType?: string | null;
  visibility?: string | null;
  city?: string | null;
  country?: string | null;
  language: string;
  createdAt: Date;
  _count?: {
    comments?: number;
    likes?: number;
  };
}) {
  const store = getDemoStore();
  const localMetrics = store.feedPosts.find((item) => item.id === post.id);
  const commentCount = store.postComments.filter((item) => item.postId === post.id).length;

  return {
    id: post.id,
    authorId: post.authorId,
    caption: post.caption,
    mediaUrl: post.mediaUrl ?? undefined,
    likes: post._count?.likes ?? localMetrics?.likes ?? 0,
    comments: post._count?.comments ?? Math.max(localMetrics?.comments ?? 0, commentCount),
    createdAt: post.createdAt.toISOString(),
    type: post.mediaType === "video" ? "video" : post.mediaType === "image" ? "image" : "status",
    visibility: normalizePostVisibility(post.visibility),
    city: post.city ?? "",
    country: post.country ?? "",
    language: post.language
  } as ReturnType<typeof getDemoStore>["feedPosts"][number];
}

function dbStoryToShared(story: {
  id: string;
  authorId: string;
  caption?: string | null;
  mediaUrl?: string | null;
  createdAt: Date;
  author?: Parameters<typeof dbUserToSharedProfile>[0] | null;
  likes?: { userId: string }[];
}, viewerId?: string | null) {
  const authorProfile = story.author ? dbUserToSharedProfile(story.author) : null;
  const isOwn = Boolean(viewerId && normalizeParticipantId(story.authorId) === normalizeParticipantId(viewerId));

  return {
    id: story.id,
    userId: story.authorId,
    userName: isOwn ? "Your Story" : authorProfile?.name ?? "Story",
    userAvatar: authorProfile?.avatar ?? "",
    seen: false,
    hasNew: true,
    isOwn,
    imageUrl: story.mediaUrl ?? authorProfile?.photos?.[0] ?? authorProfile?.avatar,
    caption: story.caption ?? undefined,
    liked: viewerId ? Boolean(story.likes?.some((like) => normalizeParticipantId(like.userId) === normalizeParticipantId(viewerId))) : false,
    createdAt: story.createdAt.toISOString()
  };
}

function dbPostCommentToShared(comment: {
  id: string;
  postId: string;
  authorId: string;
  body: string;
  likes: number;
  status: string;
  createdAt: Date;
  author?: Parameters<typeof dbUserToSharedProfile>[0] | null;
}) {
  return {
    id: comment.id,
    postId: comment.postId,
    authorId: comment.authorId,
    body: comment.body,
    likes: comment.likes,
    status: dbStatusToShared(comment.status),
    createdAt: comment.createdAt.toISOString(),
    author: comment.author ? dbUserToSharedProfile(comment.author) : undefined
  };
}

function dbServiceToShared(service: {
  id: string;
  ownerId: string;
  name: string;
  category: string;
  description: string;
  city?: string | null;
  country?: string | null;
  language: string;
  profileImageUrl?: string | null;
  coverImageUrl?: string | null;
  galleryImageUrls?: string[] | null;
  servicesOffered?: unknown;
  tags?: string[] | null;
  subcategories?: string[] | null;
  priceIndication?: string | null;
  listingPeriod?: string | null;
  listingStatus?: string | null;
  isVerified: boolean;
  status: string;
  reviews?: { rating: number; status: string }[];
  reviewSummary?: { count: number; averageRating: number | null };
}) {
  const publishedReviews = service.reviews?.filter((review) => dbStatusToShared(review.status) === "published") ?? [];
  const hasLiveReviewSource = typeof service.reviewSummary?.count === "number" || publishedReviews.length > 0;
  const liveReviewCount = typeof service.reviewSummary?.count === "number" ? service.reviewSummary.count : publishedReviews.length;
  const liveReviewTotal = typeof service.reviewSummary?.count === "number"
    ? (service.reviewSummary.averageRating ?? 0) * service.reviewSummary.count
    : publishedReviews.reduce((sum, review) => sum + review.rating, 0);
  const reviewCount = hasLiveReviewSource ? liveReviewCount : 0;
  const rating = reviewCount > 0
    ? Number((liveReviewTotal / reviewCount).toFixed(1))
    : 0;

  return {
    id: service.id,
    ownerId: service.ownerId,
    name: service.name,
    category: service.category,
    description: service.description,
    city: service.city ?? "",
    country: service.country ?? "",
    language: service.language,
    rating,
    reviews: reviewCount,
    subcategories: service.subcategories ?? [],
    priceIndication: service.priceIndication ?? "",
    listingPeriod: service.listingPeriod === "day" || service.listingPeriod === "week" || service.listingPeriod === "month" || service.listingPeriod === "year" ? service.listingPeriod : undefined,
    listingStatus: service.listingStatus === "pending_payment" ? "pending_payment" : "active_preview",
    profileImageUrl: service.profileImageUrl ?? "",
    coverImageUrl: service.coverImageUrl ?? "",
    galleryImageUrls: service.galleryImageUrls ?? [],
    servicesOffered: Array.isArray(service.servicesOffered) ? service.servicesOffered as { name: string; price: string; duration?: string }[] : [],
    tags: service.tags ?? [],
    verified: service.isVerified,
    status: dbStatusToShared(service.status)
  } as ReturnType<typeof getDemoStore>["services"][number];
}

type DbServiceForShared = Parameters<typeof dbServiceToShared>[0];
type ApiPrismaClient = NonNullable<ReturnType<typeof getPrisma>>;

async function canDbRequesterInteractWithProfileOwner(db: ApiPrismaClient, requesterId: string, ownerId: string, ownerBlockedProfileIds?: string[] | null) {
  const requesterSettings = await db.userSettings.findUnique({
    where: { userId: requesterId },
    select: { hiddenProfileIds: true, blockedProfileIds: true }
  });
  return canRequesterSeeProfile(
    requesterId,
    ownerId,
    requesterSettings?.hiddenProfileIds,
    requesterSettings?.blockedProfileIds,
    ownerBlockedProfileIds
  );
}

function canDemoRequesterInteractWithProfileOwner(requesterId: string, ownerId: string) {
  const store = getDemoStore();
  const requesterPreference = store.userPreferences.find((preference) => participantIdsMatch(preference.userId, requesterId));
  const ownerPreference = store.userPreferences.find((preference) => participantIdsMatch(preference.userId, ownerId));
  return canRequesterSeeProfile(
    requesterId,
    ownerId,
    requesterPreference?.hiddenProfileIds,
    requesterPreference?.blockedProfileIds,
    ownerPreference?.blockedProfileIds
  );
}

async function withServiceReviewSummaries(db: ApiPrismaClient, services: DbServiceForShared[]) {
  const serviceIds = services.map((service) => service.id);
  if (serviceIds.length === 0) {
    return services;
  }

  const reviewSummaries = await db.serviceReview.groupBy({
    by: ["serviceId"],
    where: {
      serviceId: { in: serviceIds },
      status: "PUBLISHED",
      author: publicDbUserRelationWhere()
    },
    _avg: { rating: true },
    _count: { _all: true }
  });
  const summariesByServiceId = new Map(reviewSummaries.map((summary) => [
    summary.serviceId,
    {
      count: typeof summary._count === "object" ? summary._count._all ?? 0 : 0,
      averageRating: summary._avg?.rating ?? null
    }
  ]));

  return services.map((service) => ({
    ...service,
    reviewSummary: summariesByServiceId.get(service.id)
  }));
}

function dbServiceReviewToShared(review: {
  id: string;
  serviceId: string;
  authorId: string;
  rating: number;
  body: string;
  createdAt: Date;
  status: string;
  author?: Parameters<typeof dbUserToSharedProfile>[0] | null;
}) {
  const sharedReview = {
    id: review.id,
    serviceId: review.serviceId,
    authorId: review.authorId,
    rating: review.rating,
    body: review.body,
    createdAt: review.createdAt.toISOString(),
    status: dbStatusToShared(review.status)
  } as ReturnType<typeof getDemoStore>["serviceReviews"][number];

  return {
    ...sharedReview,
    author: review.author ? dbUserToSharedProfile(review.author) : undefined
  };
}

function dbEventToShared(event: {
  id: string;
  organizerId: string;
  title: string;
  description: string;
  category: string;
  city?: string | null;
  country?: string | null;
  language: string;
  coverImageUrl?: string | null;
  startsAt: Date;
  status: string;
  organizer?: Parameters<typeof dbUserToSharedProfile>[0] | null;
  _count?: { attendees?: number };
}) {
  const liveAttendees = event._count?.attendees ?? 0;
  const organizer = event.organizer ? dbUserToSharedProfile(event.organizer) : undefined;

  return {
    id: event.id,
    organizerId: event.organizerId,
    title: event.title,
    description: event.description,
    category: event.category,
    city: event.city ?? "",
    country: event.country ?? "",
    language: event.language,
    dateLabel: formatEventDateLabel(event.startsAt),
    startsAt: event.startsAt.toISOString(),
    timeLabel: formatEventTimeLabel(event.startsAt),
    attendees: liveAttendees,
    coverImage: event.coverImageUrl ?? "",
    organizer: organizer?.name ?? "",
    organizerAvatar: organizer?.avatar ?? "",
    status: dbStatusToShared(event.status)
  } as ReturnType<typeof getDemoStore>["events"][number];
}

function dbQuestionToShared(question: {
  id: string;
  authorId: string;
  title: string;
  body: string;
  category: string;
  city?: string | null;
  country?: string | null;
  language: string;
  isAnonymous: boolean;
  status: string;
  createdAt: Date;
  answers?: unknown[];
  _count?: { answers?: number };
}) {
  return {
    id: question.id,
    authorId: question.authorId,
    title: question.title,
    body: question.body,
    category: question.category,
    city: question.city ?? "",
    country: question.country ?? "",
    language: question.language,
    answersCount: question._count?.answers ?? question.answers?.length ?? 0,
    createdAt: question.createdAt.toISOString(),
    isAnonymous: question.isAnonymous,
    status: dbStatusToShared(question.status)
  } as ReturnType<typeof getDemoStore>["questions"][number];
}

function dbAnswerToShared(answer: {
  id: string;
  questionId: string;
  authorId: string;
  body: string;
  isBest: boolean;
  status: string;
  createdAt: Date;
}) {
  return {
    id: answer.id,
    questionId: answer.questionId,
    authorId: answer.authorId,
    body: answer.body,
    likes: 0,
    createdAt: answer.createdAt.toISOString(),
    isBestAnswer: answer.isBest,
    status: dbStatusToShared(answer.status)
  } as ReturnType<typeof getDemoStore>["answers"][number];
}

function dbSavedItemToShared(saved: {
  id: string;
  userId: string;
  entityType: string;
  entityId: string;
  createdAt: Date;
}) {
  const entityType = saved.entityType.toLowerCase() === "profile" ? "person" : saved.entityType.toLowerCase();
  return {
    id: saved.id,
    userId: saved.userId,
    entityType,
    entityId: saved.entityId,
    createdAt: saved.createdAt.toISOString()
  } as ReturnType<typeof getDemoStore>["savedItems"][number];
}

function dbNotificationToShared(notification: {
  id: string;
  userId: string;
  type: string;
  entityType?: string | null;
  entityId?: string | null;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: Date;
}) {
  return {
    id: notification.id,
    userId: notification.userId,
    type: notification.type.toLowerCase(),
    entityType: notification.entityType?.toLowerCase(),
    entityId: notification.entityId ?? undefined,
    title: notification.title,
    body: notification.body,
    createdAt: notification.createdAt.toISOString(),
    read: notification.isRead
  } as ReturnType<typeof getDemoStore>["notifications"][number];
}

function pushDeviceToResponse(device: {
  token: string;
  platform?: string | null;
  deviceName?: string | null;
  updatedAt: string | Date;
}) {
  return {
    platform: device.platform ?? undefined,
    deviceName: device.deviceName ?? undefined,
    tokenPreview: device.token.length > 24 ? `${device.token.slice(0, 16)}...${device.token.slice(-6)}` : device.token,
    updatedAt: device.updatedAt instanceof Date ? device.updatedAt.toISOString() : device.updatedAt
  };
}

function toDbSavedItemType(entityType: string) {
  const upper = entityType.toUpperCase();
  if (upper === "PERSON" || upper === "PROFILE") {
    return "PROFILE" as const;
  }
  if (upper === "POST" || upper === "QUESTION" || upper === "SERVICE" || upper === "EVENT") {
    return upper as "POST" | "QUESTION" | "SERVICE" | "EVENT";
  }
  return null;
}

function toSharedSavedEntityType(entityType: string) {
  const normalizedType = entityType.toLowerCase();
  if (normalizedType === "profile" || normalizedType === "person") {
    return "person" as const;
  }
  return normalizedType as "post" | "question" | "service" | "event" | "person";
}

function getCanonicalSavedEntityId(entityType: string, entityId: string) {
  const sharedType = toSharedSavedEntityType(entityType);
  if (sharedType === "person") {
    return normalizeParticipantId(entityId);
  }

  const store = getDemoStore();
  if (sharedType === "post") {
    const lookupIds = getPrefixedEntityLookupIds(entityId, "p");
    const lookupIdSet = new Set(lookupIds);
    return store.feedPosts.find((item) => lookupIdSet.has(item.id))?.id ?? entityId;
  }

  if (sharedType === "question") {
    const lookupIds = getPrefixedEntityLookupIds(entityId, "q");
    const lookupIdSet = new Set(lookupIds);
    return store.questions.find((item) => lookupIdSet.has(item.id))?.id ?? entityId;
  }

  if (sharedType === "service") {
    return findDemoServiceByIdOrLegacyProviderId(entityId)?.id ?? entityId;
  }

  if (sharedType === "event") {
    const lookupIds = getPrefixedEntityLookupIds(entityId, "e");
    const lookupIdSet = new Set(lookupIds);
    return store.events.find((item) => lookupIdSet.has(item.id))?.id ?? entityId;
  }

  return entityId;
}

function getSavedEntityKey(entityType: string, entityId: string) {
  const sharedType = toSharedSavedEntityType(entityType);
  return `${sharedType}:${getCanonicalSavedEntityId(sharedType, entityId)}`;
}

function isSameSavedTarget(item: { userId: string; entityType: string; entityId: string }, userId: string, entityType: string, entityId: string) {
  return item.userId === userId && getSavedEntityKey(item.entityType, item.entityId) === getSavedEntityKey(entityType, entityId);
}

type SavedUpdateResult = {
  statusCode: number;
  data: unknown;
};

const savedUpdateInFlight = new Map<string, Promise<SavedUpdateResult>>();

function getSavedUpdateKey(userId: string, entityType: string, entityId: string) {
  return `${userId}\u0000${entityType}\u0000${entityId}`;
}

function runCoalescedSavedUpdate(key: string, update: () => Promise<SavedUpdateResult>) {
  const inFlightUpdate = savedUpdateInFlight.get(key);
  if (inFlightUpdate) {
    return inFlightUpdate;
  }

  const updatePromise = update().finally(() => {
    savedUpdateInFlight.delete(key);
  });
  savedUpdateInFlight.set(key, updatePromise);
  return updatePromise;
}

type DbNotificationType = "ANSWER" | "FOLLOW" | "CONNECT" | "EVENT" | "SERVICE" | "LIKE" | "COMMENT" | "QUESTION" | "POST";

type DatabaseNotificationInput = {
  userId: string;
  type: DbNotificationType;
  entityType?: string | null;
  entityId?: string | null;
  title: string;
  body: string;
};

function toDbNotificationType(type: string): DbNotificationType {
  const upper = type.toUpperCase();
  if (upper === "ANSWER" || upper === "FOLLOW" || upper === "CONNECT" || upper === "EVENT" || upper === "SERVICE" || upper === "LIKE" || upper === "COMMENT" || upper === "QUESTION" || upper === "POST") {
    return upper;
  }

  return "POST";
}

async function deliverDatabaseNotificationPush(db: DatabaseClient, notification: DatabaseNotificationInput) {
  const settings = await db.userSettings.findUnique({
    where: { userId: notification.userId },
    select: { notificationsOn: true, notifications: true },
  });
  const notificationSettings = normalizeNotifications(settings?.notifications);
  if (settings?.notificationsOn === false || notificationSettings.Push === false) {
    return;
  }

  const devices = await db.pushDevice.findMany({
    where: { userId: notification.userId },
    select: { token: true },
    take: 20,
  });
  await sendExpoPushNotifications(devices, notification);
}

async function createDatabaseNotification(db: DatabaseClient, data: DatabaseNotificationInput) {
  const notification = await db.notification.create({ data });
  void deliverDatabaseNotificationPush(db, {
    userId: notification.userId,
    type: notification.type,
    entityType: notification.entityType,
    entityId: notification.entityId,
    title: notification.title,
    body: notification.body,
  }).catch(() => undefined);
  return notification;
}

const legacyRorkServiceProviderNamesById = new Map([
  ["p1", "Narin Glow Studio"],
  ["p2", "Azad Barber Lounge"],
  ["p3", "Lana Hair & Lashes"],
  ["p4", "Rezan Photo Stories"],
  ["p5", "Nordic Date Ideas"],
  ["p6", "Zagros Coaching"],
  ["p7", "Sora Nail Atelier"],
  ["p8", "Roya Brow Bar"],
  ["p9", "Mira Lash Room"],
  ["p10", "Calm Hands Massage"],
  ["p11", "Avin Wedding Studio"],
  ["p12", "Roj Event Collective"],
  ["p13", "Dilan Makeup House"],
  ["p14", "Ava Aesthetic Clinic"],
  ["p15", "Silk Hair Removal"],
  ["p16", "Sipan Foot Care"],
  ["p17", "Zerin Face Studio"],
  ["p18", "Kurdish-Norwegian Translation"]
]);

function findDemoServiceByIdOrLegacyProviderId(serviceId: string) {
  const store = getDemoStore();
  const lookupIds = getPrefixedEntityLookupIds(serviceId, "s");
  const lookupIdSet = new Set(lookupIds);
  const directService = store.services.find((item) => lookupIdSet.has(item.id));
  if (directService) return directService;

  const legacyProviderName = legacyRorkServiceProviderNamesById.get(serviceId);
  if (!legacyProviderName) return undefined;

  return store.services.find((item) => item.name === legacyProviderName);
}

function demoEntityExists(entityType: string, entityId: string) {
  const store = getDemoStore();
  if (entityType === "post") {
    const lookupIds = getPrefixedEntityLookupIds(entityId, "p");
    const lookupIdSet = new Set(lookupIds);
    return store.feedPosts.some((item) => lookupIdSet.has(item.id));
  }
  if (entityType === "question") {
    const lookupIds = getPrefixedEntityLookupIds(entityId, "q");
    const lookupIdSet = new Set(lookupIds);
    return store.questions.some((item) => lookupIdSet.has(item.id));
  }
  if (entityType === "service") return Boolean(findDemoServiceByIdOrLegacyProviderId(entityId));
  if (entityType === "event") {
    const lookupIds = getPrefixedEntityLookupIds(entityId, "e");
    const lookupIdSet = new Set(lookupIds);
    return store.events.some((item) => lookupIdSet.has(item.id));
  }
  if (entityType === "person" || entityType === "profile") return Boolean(findDemoProfileById(entityId));
  return false;
}

function normalizeReportEntityType(input: unknown) {
  const entityType = String(input ?? "post").toLowerCase();
  if (entityType === "person") return "profile";
  if (entityType === "post" || entityType === "question" || entityType === "service" || entityType === "event" || entityType === "profile") {
    return entityType;
  }
  return null;
}

function demoReportTargetExists(entityType: string, entityId: string) {
  if (entityType === "profile") {
    const lookupIds = [entityId, normalizeParticipantId(entityId), entityId.replace(/^u/, "")];
    const lookupIdSet = new Set(lookupIds);
    return getDemoStore().profiles.some((item) => lookupIdSet.has(item.id) || lookupIdSet.has(item.id.replace(/^u/, "")));
  }
  return demoEntityExists(entityType, entityId);
}

function getCanonicalDemoEntityId(entityType: string, entityId: string) {
  const store = getDemoStore();
  if (entityType === "profile") return findDemoProfileById(entityId)?.id ?? normalizeParticipantId(entityId);
  if (entityType === "post") {
    const lookupIds = getPrefixedEntityLookupIds(entityId, "p");
    const lookupIdSet = new Set(lookupIds);
    return store.feedPosts.find((item) => lookupIdSet.has(item.id))?.id ?? entityId;
  }
  if (entityType === "question") {
    const lookupIds = getPrefixedEntityLookupIds(entityId, "q");
    const lookupIdSet = new Set(lookupIds);
    return store.questions.find((item) => lookupIdSet.has(item.id))?.id ?? entityId;
  }
  if (entityType === "service") return findDemoServiceByIdOrLegacyProviderId(entityId)?.id ?? entityId;
  if (entityType === "event") {
    const lookupIds = getPrefixedEntityLookupIds(entityId, "e");
    const lookupIdSet = new Set(lookupIds);
    return store.events.find((item) => lookupIdSet.has(item.id))?.id ?? entityId;
  }
  return entityId;
}

function findDemoProfileById(profileId: string) {
  const lookupIds = [profileId, normalizeParticipantId(profileId), profileId.replace(/^u/, "")];
  const lookupIdSet = new Set(lookupIds);
  return getDemoStore().profiles.find((item) => lookupIdSet.has(item.id) || lookupIdSet.has(item.id.replace(/^u/, "")));
}

function getDemoReportTargetOwnerId(entityType: string, entityId: string) {
  const store = getDemoStore();
  if (entityType === "profile") return findDemoProfileById(entityId)?.id ?? null;
  if (entityType === "post") {
    const lookupIds = getPrefixedEntityLookupIds(entityId, "p");
    const lookupIdSet = new Set(lookupIds);
    return store.feedPosts.find((item) => lookupIdSet.has(item.id))?.authorId ?? null;
  }
  if (entityType === "question") {
    const lookupIds = getPrefixedEntityLookupIds(entityId, "q");
    const lookupIdSet = new Set(lookupIds);
    return store.questions.find((item) => lookupIdSet.has(item.id))?.authorId ?? null;
  }
  if (entityType === "service") return findDemoServiceByIdOrLegacyProviderId(entityId)?.ownerId ?? null;
  if (entityType === "event") {
    const lookupIds = getPrefixedEntityLookupIds(entityId, "e");
    const lookupIdSet = new Set(lookupIds);
    return store.events.find((item) => lookupIdSet.has(item.id))?.organizerId ?? null;
  }
  return null;
}

function isAllowedSelfProfileModerationRequest(entityType: string, reason: string) {
  if (entityType !== "profile") {
    return false;
  }

  const normalizedReason = reason.trim().toLowerCase();
  return normalizedReason === "verification request" || normalizedReason === "account deletion request";
}

function createNotification(
  input: Omit<ReturnType<typeof getDemoStore>["notifications"][number], "id" | "createdAt" | "read" | "userId"> & { userId?: string }
) {
  const store = getDemoStore();
  const item = {
    id: `n-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    userId: normalizeUserId(input.userId),
    createdAt: nowIso(),
    read: false,
    ...input
  };
  store.notifications.unshift(item);
  saveDemoStore();
  return item;
}

function createNotificationOnce(
  input: Omit<ReturnType<typeof getDemoStore>["notifications"][number], "id" | "createdAt" | "read" | "userId"> & { userId?: string }
) {
  const userId = normalizeUserId(input.userId);
  const store = getDemoStore();
  const existing = store.notifications.some((item) => (
    item.userId === userId
    && item.type === input.type
    && item.entityType === input.entityType
    && item.entityId === input.entityId
    && item.title === input.title
    && !item.read
  ));
  if (existing) {
    return null;
  }

  return createNotification({ ...input, userId });
}

type DemoFeedPostWithLikeState = ReturnType<typeof getDemoStore>["feedPosts"][number] & { likedBy?: string[] };
type DemoPostCommentWithLikeState = ReturnType<typeof getDemoStore>["postComments"][number] & { likedBy?: string[] };

function getDemoLikedBy(item: { likedBy?: string[] }) {
  const likedBy = item.likedBy;
  return Array.isArray(likedBy) ? likedBy.map(normalizeUserId) : [];
}

function getDemoPostLikedBy(post: ReturnType<typeof getDemoStore>["feedPosts"][number]) {
  return getDemoLikedBy(post as DemoFeedPostWithLikeState);
}

function getDemoCommentLikedBy(comment: ReturnType<typeof getDemoStore>["postComments"][number]) {
  return getDemoLikedBy(comment as DemoPostCommentWithLikeState);
}

function isDemoPostLikedBy(post: ReturnType<typeof getDemoStore>["feedPosts"][number], userId?: string | null) {
  if (!userId) {
    return false;
  }
  const normalizedUserId = normalizeUserId(userId);
  return getDemoPostLikedBy(post).some((likedUserId) => participantIdsMatch(likedUserId, normalizedUserId));
}

function isDemoCommentLikedBy(comment: ReturnType<typeof getDemoStore>["postComments"][number], userId?: string | null) {
  if (!userId) {
    return false;
  }
  const normalizedUserId = normalizeUserId(userId);
  return getDemoCommentLikedBy(comment).some((likedUserId) => participantIdsMatch(likedUserId, normalizedUserId));
}

function setDemoLikeState(item: { likes: number; likedBy?: string[] }, userId: string, liked: boolean) {
  const normalizedUserId = normalizeUserId(userId);
  const likedBy = getDemoLikedBy(item);
  const alreadyLiked = likedBy.some((likedUserId) => participantIdsMatch(likedUserId, normalizedUserId));

  if (liked && !alreadyLiked) {
    item.likedBy = [normalizedUserId, ...likedBy];
    item.likes += 1;
    return true;
  }

  if (!liked && alreadyLiked) {
    item.likedBy = likedBy.filter((likedUserId) => !participantIdsMatch(likedUserId, normalizedUserId));
    item.likes = Math.max(0, item.likes - 1);
    return true;
  }

  return false;
}

function setDemoPostLikeState(post: ReturnType<typeof getDemoStore>["feedPosts"][number], userId: string, liked: boolean) {
  return setDemoLikeState(post as DemoFeedPostWithLikeState, userId, liked);
}

function setDemoCommentLikeState(comment: ReturnType<typeof getDemoStore>["postComments"][number], userId: string, liked: boolean) {
  return setDemoLikeState(comment as DemoPostCommentWithLikeState, userId, liked);
}

function applyDemoPresetToStore(
  scenario: "fresh-user" | "busy-community" | "events-heavy" | "services-heavy"
) {
  const store = resetDemoStore();

  if (scenario === "fresh-user") {
    saveDemoStore();
    return store;
  }

  if (scenario === "busy-community") {
    store.feedPosts.unshift({
      id: `preset-post-${Date.now()}`,
      authorId: "u2",
      caption: "Stockholm is moving fast this week. Founder breakfast, language night, and a cultural planning session are all filling up.",
      type: "status",
      likes: 24,
      comments: 7,
      city: "Stockholm",
      country: "Sweden",
      language: "english",
      createdAt: nowIso()
    });
    store.questions.unshift({
      id: `preset-question-${Date.now()}`,
      authorId: "u2",
      title: "Who is free for a Kurdish builder meetup this Thursday in Stockholm?",
      body: "I want to gather founders, organizers, and creatives for a tight working session.",
      category: "Business",
      city: "Stockholm",
      country: "Sweden",
      language: "english",
      answersCount: 3,
      createdAt: nowIso(),
      status: "published"
    });
    store.savedItems.unshift({
      id: `preset-save-${Date.now()}`,
      userId: "u1",
      entityType: "event",
      entityId: "e2",
      createdAt: nowIso()
    });
    store.notifications.unshift({
      id: `preset-notification-${Date.now()}`,
      userId: "u1",
      type: "follow",
      entityType: "profile",
      entityId: "u2",
      title: "Azad followed your activity",
      body: "Your Stockholm community activity is starting to draw attention.",
      createdAt: nowIso(),
      read: false
    });
  }

  if (scenario === "events-heavy") {
    const communityDinnerStartsAt = getApiFutureEventStartsAt(10);
    const familyPicnicStartsAt = getApiFutureEventStartsAt(17);
    store.events.unshift(
      {
        id: `preset-event-${Date.now()}-1`,
        organizerId: "u3",
        title: "Women in Community Dinner",
        description: "An intimate dinner and conversation night for Kurdish women organizers and builders.",
        category: "Community",
        city: "Oslo",
        country: "Norway",
        language: "norwegian",
        dateLabel: formatEventDateLabel(communityDinnerStartsAt),
        startsAt: communityDinnerStartsAt.toISOString(),
        attendees: 42,
        coverImage: store.events[0]?.coverImage ?? "",
        status: "published"
      },
      {
        id: `preset-event-${Date.now()}-2`,
        organizerId: "u3",
        title: "Sunday Family Picnic",
        description: "Food, games, and relaxed conversation for Kurdish families by the water.",
        category: "Family",
        city: "Oslo",
        country: "Norway",
        language: "norwegian",
        dateLabel: formatEventDateLabel(familyPicnicStartsAt),
        startsAt: familyPicnicStartsAt.toISOString(),
        attendees: 73,
        coverImage: store.events[0]?.coverImage ?? "",
        status: "published"
      }
    );
    store.notifications.unshift({
      id: `preset-notification-${Date.now()}`,
      userId: "u1",
      type: "event",
      entityType: "event",
      entityId: "e1",
      title: "Oslo events are surging",
      body: "This week is packed with local Kurdish gatherings and family moments.",
      createdAt: nowIso(),
      read: false
    });
  }

  if (scenario === "services-heavy") {
    store.services.unshift({
      id: `preset-service-${Date.now()}`,
      ownerId: "u3",
      name: "KurdLove Family Support Desk",
      category: "Translator",
      description: "Practical help with forms, translation, and local systems for new families in Copenhagen.",
      city: "Copenhagen",
      country: "Denmark",
      language: "english",
      rating: 4.8,
      reviews: 12,
      verified: true,
      status: "published"
    });
    store.savedItems.unshift({
      id: `preset-save-${Date.now()}`,
      userId: "u1",
      entityType: "service",
      entityId: "s3",
      createdAt: nowIso()
    });
    store.notifications.unshift({
      id: `preset-notification-${Date.now()}`,
      userId: "u1",
      type: "service",
      entityType: "service",
      entityId: "s3",
      title: "Trusted services are trending",
      body: "Copenhagen is showing strong demand for Kurdish translation and legal help.",
      createdAt: nowIso(),
      read: false
    });
  }

  saveDemoStore();
  return store;
}

function enrichFeedPost(post: ReturnType<typeof getDemoStore>["feedPosts"][number]) {
  const store = getDemoStore();
  return {
    ...post,
    comments: getVisibleDemoCommentCount(post.id),
    author: store.profiles.find((profile) => profile.id === post.authorId)
  };
}

function enrichPostComment(comment: ReturnType<typeof getDemoStore>["postComments"][number]) {
  const store = getDemoStore();
  return {
    ...comment,
    author: store.profiles.find((profile) => profile.id === comment.authorId)
  };
}

function enrichServiceReview(review: ReturnType<typeof getDemoStore>["serviceReviews"][number]) {
  const store = getDemoStore();
  return {
    ...review,
    author: store.profiles.find((profile) => profile.id === review.authorId)
  };
}

function enrichQuestion(question: ReturnType<typeof getDemoStore>["questions"][number]) {
  const store = getDemoStore();
  const author = store.profiles.find((profile) => profile.id === question.authorId);
  return {
    ...question,
    answersCount: store.answers.filter((answer) => answer.questionId === question.id && isPublicDemoAnswer(answer)).length,
    author
  };
}

function isPublicSharedProfile(profile?: ReturnType<typeof getDemoStore>["profiles"][number] | null) {
  const profileState = profile as (ReturnType<typeof getDemoStore>["profiles"][number] & { accountStatus?: string }) | undefined | null;
  return Boolean(profileState && profileState.role !== "admin" && (!profileState.accountStatus || profileState.accountStatus === "active") && profileState.profileVisibility !== "none");
}

function publicDbUserWhere() {
  return {
    role: { not: "ADMIN" as const },
    accountStatus: { notIn: HIDDEN_ACCOUNT_STATUSES },
    OR: [
      { settings: { is: null } },
      { settings: { is: { profileVisibility: { not: "none" as const } } } }
    ]
  };
}

function publicDbUserRelationWhere() {
  return { is: publicDbUserWhere() };
}

function publicServiceOwnerDbWhere() {
  return publicDbUserWhere();
}

function publicServiceOwnerRelationWhere() {
  return { is: publicServiceOwnerDbWhere() };
}

function isPublicDemoProfileId(profileId: string) {
  const profile = getDemoStore().profiles.find((item) => item.id === profileId);
  return isPublicSharedProfile(profile);
}

function isAvailableDemoAccountId(userId: string) {
  const profile = getDemoStore().profiles.find((item) => item.id === userId) as
    (ReturnType<typeof getDemoStore>["profiles"][number] & { accountStatus?: string }) | undefined;
  return Boolean(profile && !["deleted", "banned"].includes(profile.accountStatus ?? "active"));
}

function isPublicDemoServiceOwnerId(profileId: string) {
  const profile = getDemoStore().profiles.find((item) => item.id === profileId);
  return isPublicSharedProfile(profile);
}

function isPublicDemoFeedPost(post: ReturnType<typeof getDemoStore>["feedPosts"][number]) {
  const status = (post as { status?: string | null }).status;
  return (!status || status === "published") && isPublicDemoProfileId(post.authorId);
}

function canDemoRequesterSeeFeedPost(viewerId: string | undefined, post: ReturnType<typeof getDemoStore>["feedPosts"][number]) {
  if (!isPublicDemoFeedPost(post)) {
    return false;
  }

  const visibility = normalizePostVisibility((post as { visibility?: string | null }).visibility);
  if (visibility === "Public") {
    return true;
  }

  if (typeof viewerId !== "string") {
    return false;
  }

  if (participantIdsMatch(viewerId, post.authorId)) {
    return true;
  }

  if (visibility !== "Followers") {
    return false;
  }

  return getDemoStore().profileFollows.some((follow) => (
    participantIdsMatch(follow.followerId, viewerId)
    && participantIdsMatch(follow.followingId, post.authorId)
  ));
}

function isPublicDemoPostComment(comment: ReturnType<typeof getDemoStore>["postComments"][number]) {
  return comment.status === "published" && isPublicDemoProfileId(comment.authorId);
}

function getVisibleDemoCommentCount(postId: string) {
  return getDemoStore().postComments.filter((comment) => comment.postId === postId && isPublicDemoPostComment(comment)).length;
}

function isPublicDemoService(service: ReturnType<typeof getDemoStore>["services"][number]) {
  return service.status === "published"
    && typeof service.ownerId === "string"
    && isPublicDemoServiceOwnerId(service.ownerId);
}

function isPublicDemoEvent(event: ReturnType<typeof getDemoStore>["events"][number]) {
  return event.status === "published" && typeof event.organizerId === "string" && isPublicDemoProfileId(event.organizerId);
}

function isPublicDemoQuestion(question: ReturnType<typeof getDemoStore>["questions"][number]) {
  return question.status === "published" && isPublicDemoProfileId(question.authorId);
}

function isPublicDemoAnswer(answer: ReturnType<typeof getDemoStore>["answers"][number]) {
  return answer.status === "published" && isPublicDemoProfileId(answer.authorId);
}

function isVisibleDemoEntityRef(entityType?: string | null, entityId?: string | null) {
  const ref = normalizeEntityPreviewRef(entityType, entityId);
  if (!ref) {
    return true;
  }

  const store = getDemoStore();
  const lookupIds = getEntityPreviewLookupIds(ref);
  const lookupIdSet = new Set(lookupIds);
  if (ref.type === "question") {
    const question = store.questions.find((item) => lookupIdSet.has(item.id));
    return Boolean(question && isPublicDemoQuestion(question));
  }
  if (ref.type === "event") {
    const event = store.events.find((item) => lookupIdSet.has(item.id));
    return Boolean(event && isPublicDemoEvent(event));
  }
  if (ref.type === "service") {
    const service = lookupIds.map((id) => findDemoServiceByIdOrLegacyProviderId(id)).find(Boolean);
    return Boolean(service && isPublicDemoService(service));
  }
  if (ref.type === "profile") {
    return isPublicDemoProfileId(ref.id);
  }
  if (ref.type === "post") {
    const post = store.feedPosts.find((item) => lookupIdSet.has(item.id));
    return Boolean(post && isPublicDemoFeedPost(post));
  }

  return false;
}

function getDemoEntityOwnerProfileId(entityType?: string | null, entityId?: string | null) {
  const ref = normalizeEntityPreviewRef(entityType, entityId);
  if (!ref) {
    return null;
  }

  const store = getDemoStore();
  const lookupIds = getEntityPreviewLookupIds(ref);
  const lookupIdSet = new Set(lookupIds);
  if (ref.type === "question") {
    return store.questions.find((item) => lookupIdSet.has(item.id))?.authorId ?? null;
  }
  if (ref.type === "event") {
    return store.events.find((item) => lookupIdSet.has(item.id))?.organizerId ?? null;
  }
  if (ref.type === "service") {
    return lookupIds.map((id) => findDemoServiceByIdOrLegacyProviderId(id)).find(Boolean)?.ownerId ?? null;
  }
  if (ref.type === "profile") {
    return normalizeParticipantId(ref.id);
  }
  if (ref.type === "post") {
    return store.feedPosts.find((item) => lookupIdSet.has(item.id))?.authorId ?? null;
  }

  return null;
}

function resolveEntityPreview(entityType?: string, entityId?: string) {
  const store = getDemoStore();

  if (!entityType || !entityId) {
    return {};
  }
  if (!isVisibleDemoEntityRef(entityType, entityId)) {
    return {};
  }

  if (entityType === "question") {
    const questionRef = normalizeEntityPreviewRef(entityType, entityId);
    const questionLookupIds = questionRef ? getEntityPreviewLookupIds(questionRef) : [entityId];
    const questionLookupIdSet = new Set(questionLookupIds);
    const question = store.questions.find((item) => questionLookupIdSet.has(item.id));
    return { entityTitle: question?.title ?? "Question", entityMeta: "Question", route: "/question-detail" };
  }

  if (entityType === "event") {
    const eventRef = normalizeEntityPreviewRef(entityType, entityId);
    const eventLookupIds = eventRef ? getEntityPreviewLookupIds(eventRef) : [entityId];
    const eventLookupIdSet = new Set(eventLookupIds);
    const event = store.events.find((item) => eventLookupIdSet.has(item.id));
    return { entityTitle: event?.title ?? "Event", entityMeta: "Event", route: "/event-detail" };
  }

  if (entityType === "service") {
    const serviceRef = normalizeEntityPreviewRef(entityType, entityId);
    const serviceLookupIds = serviceRef ? getEntityPreviewLookupIds(serviceRef) : [entityId];
    const service = serviceLookupIds.map((id) => findDemoServiceByIdOrLegacyProviderId(id)).find(Boolean);
    return { entityTitle: service?.name ?? "Service", entityMeta: "Service", route: "/service-profile" };
  }

  if (entityType === "profile" || entityType === "person") {
    const profile = findDemoProfileById(entityId);
    return { entityTitle: profile?.name ?? "Person", entityMeta: "Person", entityAvatar: profile?.avatar, route: "/user-profile" };
  }

  if (entityType === "post") {
    const postRef = normalizeEntityPreviewRef(entityType, entityId);
    const postLookupIds = postRef ? getEntityPreviewLookupIds(postRef) : [entityId];
    const postLookupIdSet = new Set(postLookupIds);
    const post = store.feedPosts.find((item) => postLookupIdSet.has(item.id));
    return { entityTitle: post?.caption ?? "Post", entityMeta: "Post", route: "/post-detail" };
  }

  return {};
}

type EntityPreview = {
  entityTitle?: string;
  entityMeta?: string;
  entityAvatar?: string;
  route?: string;
};

type EntityPreviewType = "question" | "event" | "service" | "profile" | "post";

function normalizeEntityPreviewRef(entityType?: string | null, entityId?: string | null): { type: EntityPreviewType; id: string } | null {
  const normalizedEntityType = String(entityType ?? "").toLowerCase();
  if (!normalizedEntityType || !entityId) {
    return null;
  }

  if (normalizedEntityType === "profile" || normalizedEntityType === "person") {
    return { type: "profile", id: normalizeParticipantId(entityId) };
  }

  if (normalizedEntityType === "question" || normalizedEntityType === "event" || normalizedEntityType === "service" || normalizedEntityType === "post") {
    return { type: normalizedEntityType, id: entityId };
  }

  return null;
}

function getEntityPreviewLookupIds(ref: { type: EntityPreviewType; id: string }) {
  if (ref.type === "post") {
    return getFeedPostLookupIds(ref.id);
  }
  if (ref.type === "question") {
    return getPrefixedEntityLookupIds(ref.id, "q");
  }
  if (ref.type === "event") {
    return getPrefixedEntityLookupIds(ref.id, "e");
  }
  if (ref.type === "service") {
    return getPrefixedEntityLookupIds(ref.id, "s");
  }
  return [ref.id];
}

function entityPreviewKey(entityType?: string | null, entityId?: string | null) {
  const ref = normalizeEntityPreviewRef(entityType, entityId);
  return ref ? `${ref.type}:${ref.id}` : "";
}

async function resolveDbEntityPreviews(
  db: NonNullable<ReturnType<typeof getPrisma>>,
  entities: { entityType?: string | null; entityId?: string | null }[]
) {
  const idsByType = {
    question: new Set<string>(),
    event: new Set<string>(),
    service: new Set<string>(),
    profile: new Set<string>(),
    post: new Set<string>()
  };
  const previews = new Map<string, EntityPreview>();
  const previewAliasesByResolvedKey = new Map<string, Set<string>>();

  entities.forEach((entity) => {
    const ref = normalizeEntityPreviewRef(entity.entityType, entity.entityId);
    if (!ref) {
      return;
    }
    const requestKey = `${ref.type}:${ref.id}`;
    getEntityPreviewLookupIds(ref).forEach((id) => {
      idsByType[ref.type].add(id);
      const resolvedKey = `${ref.type}:${id}`;
      const aliases = previewAliasesByResolvedKey.get(resolvedKey) ?? new Set<string>();
      aliases.add(requestKey);
      previewAliasesByResolvedKey.set(resolvedKey, aliases);
    });
  });

  const setEntityPreview = (key: string, preview: EntityPreview) => {
    previews.set(key, preview);
    previewAliasesByResolvedKey.get(key)?.forEach((aliasKey) => {
      previews.set(aliasKey, preview);
    });
  };

  const [questions, events, services, profileUsers, posts] = await Promise.all([
    db.question.findMany({ where: { id: { in: Array.from(idsByType.question) }, status: "PUBLISHED", author: publicDbUserRelationWhere() }, select: { id: true, title: true } }),
    db.event.findMany({ where: { id: { in: Array.from(idsByType.event) }, status: "PUBLISHED", organizer: publicDbUserRelationWhere() }, select: { id: true, title: true } }),
    db.service.findMany({ where: { id: { in: Array.from(idsByType.service) }, status: "PUBLISHED", owner: publicServiceOwnerRelationWhere() }, select: { id: true, name: true } }),
    db.user.findMany({ where: { AND: [{ id: { in: Array.from(idsByType.profile) } }, publicDbUserWhere()] }, include: { profile: true, settings: true } }),
    db.post.findMany({ where: { id: { in: Array.from(idsByType.post) }, status: "PUBLISHED", author: publicDbUserRelationWhere() }, select: { id: true, caption: true } })
  ]);

  questions.forEach((question) => {
    setEntityPreview(`question:${question.id}`, { entityTitle: question.title, entityMeta: "Question", route: "/question-detail" });
  });
  events.forEach((event) => {
    setEntityPreview(`event:${event.id}`, { entityTitle: event.title, entityMeta: "Event", route: "/event-detail" });
  });
  services.forEach((service) => {
    setEntityPreview(`service:${service.id}`, { entityTitle: service.name, entityMeta: "Service", route: "/service-profile" });
  });
  profileUsers.forEach((user) => {
    const profile = dbUserToSharedProfile(user);
    setEntityPreview(`profile:${user.id}`, { entityTitle: profile.name, entityMeta: "Person", entityAvatar: profile.avatar, route: "/user-profile" });
  });
  posts.forEach((post) => {
    setEntityPreview(`post:${post.id}`, { entityTitle: post.caption, entityMeta: "Post", route: "/post-detail" });
  });

  return previews;
}

async function canDbRequesterSeeEntityRef(
  db: NonNullable<ReturnType<typeof getPrisma>>,
  requesterId: string,
  entityType?: string | null,
  entityId?: string | null
) {
  const ref = normalizeEntityPreviewRef(entityType, entityId);
  if (!ref) {
    return true;
  }

  const lookupIds = getEntityPreviewLookupIds(ref);
  let owner: { id: string; settings?: { blockedProfileIds: string[] } | null } | null = null;
  if (ref.type === "question") {
    const question = await db.question.findFirst({
      where: { id: { in: lookupIds }, status: "PUBLISHED", author: publicDbUserRelationWhere() },
      select: { authorId: true, author: { select: { settings: { select: { blockedProfileIds: true } } } } }
    });
    owner = question ? { id: question.authorId, settings: question.author?.settings } : null;
  } else if (ref.type === "event") {
    const event = await db.event.findFirst({
      where: { id: { in: lookupIds }, status: "PUBLISHED", organizer: publicDbUserRelationWhere() },
      select: { organizerId: true, organizer: { select: { settings: { select: { blockedProfileIds: true } } } } }
    });
    owner = event ? { id: event.organizerId, settings: event.organizer?.settings } : null;
  } else if (ref.type === "service") {
    const service = await db.service.findFirst({
      where: { id: { in: lookupIds }, status: "PUBLISHED", owner: publicServiceOwnerRelationWhere() },
      select: { ownerId: true, owner: { select: { settings: { select: { blockedProfileIds: true } } } } }
    });
    owner = service ? { id: service.ownerId, settings: service.owner?.settings } : null;
  } else if (ref.type === "profile") {
    const user = await db.user.findFirst({
      where: { id: normalizeParticipantId(ref.id), ...publicDbUserWhere() },
      select: { id: true, settings: { select: { blockedProfileIds: true } } }
    });
    owner = user;
  } else if (ref.type === "post") {
    const post = await db.post.findFirst({
      where: { id: { in: lookupIds }, status: "PUBLISHED", ...dbPostVisibilityWhere(requesterId), ...dbPostNotHiddenByViewerWhere(requesterId), author: publicDbUserRelationWhere() },
      select: { authorId: true, author: { select: { settings: { select: { blockedProfileIds: true } } } } }
    });
    owner = post ? { id: post.authorId, settings: post.author?.settings } : null;
  }

  if (!owner) {
    return false;
  }

  return canDbRequesterInteractWithProfileOwner(db, requesterId, owner.id, owner.settings?.blockedProfileIds);
}

async function getVisibleDbEntityPreviewKeys(
  db: NonNullable<ReturnType<typeof getPrisma>>,
  requesterId: string,
  entities: { entityType?: string | null; entityId?: string | null }[]
) {
  const idsByType = {
    question: new Set<string>(),
    event: new Set<string>(),
    service: new Set<string>(),
    profile: new Set<string>(),
    post: new Set<string>()
  };
  const aliasesByResolvedKey = new Map<string, Set<string>>();

  entities.forEach((entity) => {
    const ref = normalizeEntityPreviewRef(entity.entityType, entity.entityId);
    if (!ref) {
      return;
    }

    const requestKey = `${ref.type}:${ref.id}`;
    getEntityPreviewLookupIds(ref).forEach((id) => {
      idsByType[ref.type].add(id);
      const resolvedKey = `${ref.type}:${id}`;
      const aliases = aliasesByResolvedKey.get(resolvedKey) ?? new Set<string>();
      aliases.add(requestKey);
      aliasesByResolvedKey.set(resolvedKey, aliases);
    });
  });

  const requesterSettings = await db.userSettings.findUnique({
    where: { userId: requesterId },
    select: { hiddenProfileIds: true, blockedProfileIds: true }
  });
  const visibleKeys = new Set<string>();

  const setVisible = (resolvedKey: string, ownerId: string, ownerBlockedProfileIds?: string[] | null) => {
    if (!canRequesterSeeProfile(
      requesterId,
      ownerId,
      requesterSettings?.hiddenProfileIds,
      requesterSettings?.blockedProfileIds,
      ownerBlockedProfileIds
    )) {
      return;
    }

    visibleKeys.add(resolvedKey);
    aliasesByResolvedKey.get(resolvedKey)?.forEach((aliasKey) => {
      visibleKeys.add(aliasKey);
    });
  };

  const [questions, events, services, profiles, posts] = await Promise.all([
    db.question.findMany({
      where: { id: { in: Array.from(idsByType.question) }, status: "PUBLISHED", author: publicDbUserRelationWhere() },
      select: { id: true, authorId: true, author: { select: { settings: { select: { blockedProfileIds: true } } } } }
    }),
    db.event.findMany({
      where: { id: { in: Array.from(idsByType.event) }, status: "PUBLISHED", organizer: publicDbUserRelationWhere() },
      select: { id: true, organizerId: true, organizer: { select: { settings: { select: { blockedProfileIds: true } } } } }
    }),
    db.service.findMany({
      where: { id: { in: Array.from(idsByType.service) }, status: "PUBLISHED", owner: publicServiceOwnerRelationWhere() },
      select: { id: true, ownerId: true, owner: { select: { settings: { select: { blockedProfileIds: true } } } } }
    }),
    db.user.findMany({
      where: { id: { in: Array.from(idsByType.profile) }, ...publicDbUserWhere() },
      select: { id: true, settings: { select: { blockedProfileIds: true } } }
    }),
    db.post.findMany({
      where: { id: { in: Array.from(idsByType.post) }, status: "PUBLISHED", ...dbPostVisibilityWhere(requesterId), ...dbPostNotHiddenByViewerWhere(requesterId), author: publicDbUserRelationWhere() },
      select: { id: true, authorId: true, author: { select: { settings: { select: { blockedProfileIds: true } } } } }
    })
  ]);

  questions.forEach((question) => {
    setVisible(`question:${question.id}`, question.authorId, question.author?.settings?.blockedProfileIds);
  });
  events.forEach((event) => {
    setVisible(`event:${event.id}`, event.organizerId, event.organizer?.settings?.blockedProfileIds);
  });
  services.forEach((service) => {
    setVisible(`service:${service.id}`, service.ownerId, service.owner?.settings?.blockedProfileIds);
  });
  profiles.forEach((profile) => {
    setVisible(`profile:${profile.id}`, profile.id, profile.settings?.blockedProfileIds);
  });
  posts.forEach((post) => {
    setVisible(`post:${post.id}`, post.authorId, post.author?.settings?.blockedProfileIds);
  });

  return visibleKeys;
}

function getResolvedEntityPreview(previews: Map<string, EntityPreview>, entityType?: string | null, entityId?: string | null) {
  const key = entityPreviewKey(entityType, entityId);
  if (!key) {
    return {};
  }

  return previews.get(key) ?? {};
}

function hasResolvedEntityPreview(previews: Map<string, EntityPreview>, entityType?: string | null, entityId?: string | null) {
  const key = entityPreviewKey(entityType, entityId);
  return !key || previews.has(key);
}

function dedupeSavedItems<T extends { entityType: string; entityId: string }>(items: T[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = getSavedEntityKey(item.entityType, item.entityId);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

type CoordinateProfile = { latitude?: unknown; longitude?: unknown };

function getProfileCoordinates(profile?: CoordinateProfile | null) {
  const latitude = typeof profile?.latitude === "number" && Number.isFinite(profile.latitude) ? profile.latitude : undefined;
  const longitude = typeof profile?.longitude === "number" && Number.isFinite(profile.longitude) ? profile.longitude : undefined;
  return latitude === undefined || longitude === undefined ? undefined : { latitude, longitude };
}

function getDistanceKm(
  from?: { latitude: number; longitude: number },
  to?: { latitude: number; longitude: number }
) {
  if (!from || !to) return undefined;
  const toRadians = (value: number) => value * Math.PI / 180;
  const earthRadiusKm = 6371;
  const latitudeDelta = toRadians(to.latitude - from.latitude);
  const longitudeDelta = toRadians(to.longitude - from.longitude);
  const fromLatitude = toRadians(from.latitude);
  const toLatitude = toRadians(to.latitude);
  const a = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusKm * c;
}

function formatDistanceKm(distanceKm?: number) {
  if (distanceKm === undefined || !Number.isFinite(distanceKm)) return "";
  if (distanceKm < 1) return "<1 km";
  return `${Math.round(distanceKm).toLocaleString("en-US")} km`;
}

function toRorkProfile(profile: ReturnType<typeof getDemoStore>["profiles"][number], index = 0, selfId = "u1", selfCoordinates?: { latitude: number; longitude: number }) {
  const isSelf = profile.id === selfId;
  const profileExtra = profile as typeof profile & { age?: number; hometown?: string; aboutMe?: string; kurdishCulture?: Record<string, unknown>; dating?: Record<string, unknown> };
  const profileLocation = profile as typeof profile & CoordinateProfile;
  const gender = normalizeProfileGender((profile as { gender?: unknown }).gender) ?? "";
  const isOnline = false;
  const profileAge = typeof profileExtra.age === "number" && Number.isFinite(profileExtra.age) ? profileExtra.age : undefined;
  const profilePhotos = (profile.photos ?? []).filter((photo) => typeof photo === "string" && photo.trim().length > 0);
  const displayPhotos = profilePhotos.length ? profilePhotos : profile.avatar?.trim() ? [profile.avatar] : [];
  const kurdishCulture = isPlainRecord(profileExtra.kurdishCulture) ? profileExtra.kurdishCulture : {};
  const dating = isPlainRecord(profileExtra.dating) ? profileExtra.dating : {};
  const location = [profile.city, profile.country].map((part) => part?.trim()).filter(Boolean).join(", ");
  const profileCoordinates = getProfileCoordinates(profileLocation);
  const distanceKm = getDistanceKm(selfCoordinates, profileCoordinates);
  return {
    id: isSelf ? "me" : toLegacyDisplayUserId(profile.id),
    name: profile.name,
    age: profileAge ?? 0,
    gender,
    location,
    latitude: profileLocation.latitude,
    longitude: profileLocation.longitude,
    region: profile.origin,
    hometown: profileExtra.hometown ?? "",
    bio: profile.bio,
    aboutMe: profileExtra.aboutMe ?? profile.bio,
    avatar: profile.avatar,
    photos: displayPhotos,
    verified: Boolean(profile.verified),
    premium: false,
    online: isOnline,
    lastActive: isOnline ? "Now" : "Recently",
    interests: profile.interests,
    distance: isSelf ? "0 km" : formatDistanceKm(distanceKm),
    compatibility: isSelf ? 100 : 0,
    occupation: profile.occupation ?? "",
    education: profile.education ?? "",
    role: profile.role,
    accountStatus: profile.profileVisibility === "none" ? "suspended" : (profile as typeof profile & { accountStatus?: string }).accountStatus === "incomplete" ? "incomplete" : "active",
    zodiacSign: "",
    personalityType: "",
    profileVisibility: profile.profileVisibility ?? "everyone",
    kurdishCulture: {
      dialect: "",
      traditionalDance: [],
      favoriteKurdishFood: [],
      favoriteKurdishMusic: [],
      kurdishValues: [],
      motherTongueLevel: "",
      otherLanguages: profile.languages,
      ...kurdishCulture
    },
    dating: {
      lookingFor: "",
      relationshipStatus: "",
      smoking: "",
      drinking: "",
      religion: "",
      religiousLevel: "",
      wantsChildren: "",
      familyOriented: false,
      loveLanguage: "",
      greenFlags: [],
      ...dating
    }
  };
}

function toCurrentRorkProfile(profile: ReturnType<typeof getDemoStore>["profiles"][number], selfId: string, options?: { premium?: boolean }) {
  const profileExtra = profile as typeof profile & { age?: number; birthDate?: string };
  const profileAge = typeof profileExtra.age === "number" && Number.isFinite(profileExtra.age) ? profileExtra.age : 0;
  const profilePhotos = Array.isArray(profile.photos) ? profile.photos.filter((photo) => typeof photo === "string" && photo.trim().length > 0) : [];

  return {
    ...toRorkProfile(profile, 0, selfId),
    id: selfId,
    age: profileAge,
    birthDate: profileExtra.birthDate,
    photos: profilePhotos,
    premium: Boolean(options?.premium)
  };
}

function normalizeRorkServiceCategory(categoryValue: string) {
  const category = categoryValue.toLowerCase().replace(/[\s-]+/g, "_");
  const supportedCategories = new Set([
    "date_ideas",
    "beauty_selfcare",
    "photographers",
    "wedding",
    "events",
    "online",
    "coaching",
    "hair",
    "brows",
    "lashes",
    "nails",
    "barber",
    "feet",
    "face",
    "wellness",
    "makeup",
    "hair_removal",
    "massage",
    "aesthetic"
  ]);

  if (supportedCategories.has(category)) return category;
  if (category.includes("barber")) return "barber";
  if (category.includes("photo")) return "photographers";
  if (category.includes("wedding")) return "wedding";
  if (category.includes("event")) return "events";
  if (category.includes("beauty") || category.includes("selfcare") || category.includes("self_care")) return "beauty_selfcare";
  if (category.includes("massage")) return "massage";
  if (category.includes("coaching")) return "coaching";
  if (category.includes("hair_removal") || category.includes("wax")) return "hair_removal";
  if (category.includes("aesthetic") || category.includes("botox") || category.includes("filler")) return "aesthetic";

  return "online";
}

function toRorkServiceProvider(service: ReturnType<typeof getDemoStore>["services"][number]) {
  const rawCategory = service.category || "online";
  const category = normalizeRorkServiceCategory(rawCategory);
  const categoryDefinition = getRorkServiceCategories().find((item) => item.id === category);
  const categoryDefaults = categoryDefinition?.subcategories ?? [];
  const subcategories = service.subcategories?.length
    ? service.subcategories
    : categoryDefaults.length > 0
      ? categoryDefaults
      : [rawCategory];
  const categoryTag = normalizeSearchText(rawCategory).replace(/\s+/g, "") || "service";
  const cityTag = normalizeSearchText(service.city).replace(/\s+/g, "") || "online";
  const tags = service.tags?.length ? service.tags : [`#${categoryTag}`, `#${cityTag}`];
  const isFeaturedByAdmin = hasServiceAdminTag(tags, "featured");
  const isReviewedByAdmin = hasServiceAdminTag(tags, "reviewed");
  return {
    id: service.id,
    ownerId: service.ownerId,
    businessName: service.name,
    category,
    subcategories,
    location: service.city ?? "Online",
    bio: service.description,
    profileImage: service.profileImageUrl ?? "",
    coverImage: service.coverImageUrl ?? "",
    gallery: service.galleryImageUrls ?? [],
    servicesOffered: service.servicesOffered ?? [],
    priceIndication: service.priceIndication ?? "",
    listingPeriod: service.listingPeriod === "day" || service.listingPeriod === "week" || service.listingPeriod === "month" || service.listingPeriod === "year" ? service.listingPeriod : undefined,
    listingStatus: service.listingStatus === "pending_payment" ? "pending_payment" : "active_preview",
    rating: service.rating,
    reviews: service.reviews,
    verified: Boolean(service.verified),
    featured: Boolean(service.verified) || isFeaturedByAdmin,
    trending: service.reviews > 20,
    adminReviewed: isReviewedByAdmin,
    tags,
    audience: categoryDefinition?.audience ?? "all"
  };
}

function normalizeServiceAdminTag(value: string) {
  return `#${value.toLowerCase().replace(/^#+/, "")}`;
}

function hasServiceAdminTag(tags: string[] | undefined, value: string) {
  const normalizedTag = normalizeServiceAdminTag(value);
  return Boolean(tags?.some((tag) => normalizeServiceAdminTag(tag) === normalizedTag));
}

function withServiceAdminTag(tags: string[] | undefined, value: string) {
  const normalizedTag = normalizeServiceAdminTag(value);
  const currentTags = tags ?? [];
  if (currentTags.some((tag) => normalizeServiceAdminTag(tag) === normalizedTag)) {
    return currentTags;
  }
  return [...currentTags, normalizedTag];
}

function getRorkServiceCategories() {
  return [
    { id: "all", label: "All", audience: "all", subcategories: [] },
    { id: "date_ideas", label: "Date Places", audience: "men", subcategories: ["Romantic cafes", "Dinner spots", "Activity dates", "Weekend ideas"] },
    { id: "beauty_selfcare", label: "Beauty / Self-care", audience: "women", subcategories: ["Hair", "Brows", "Lashes", "Nails", "Feet", "Face", "Wellness", "Makeup", "Hair Removal", "Massage", "Aesthetic Beauty"] },
    { id: "photographers", label: "Photographers", audience: "all", subcategories: ["Portraits", "Couples", "Engagement", "Events"] },
    { id: "wedding", label: "Wedding Services", audience: "all", subcategories: ["Hair", "Makeup", "Photography", "Decoration"] },
    { id: "events", label: "Event Services", audience: "all", subcategories: ["Decor", "DJ", "Catering", "Planning"] },
    { id: "online", label: "Online Services", audience: "all", subcategories: ["Coaching", "Design", "Consulting", "Lessons"] },
    { id: "hair", label: "Hair", audience: "women", subcategories: ["Haircut", "Coloring", "Styling", "Extensions", "Keratin"] },
    { id: "brows", label: "Brows", audience: "women", subcategories: ["Brow lift", "Microblading", "Henna brows", "Threading"] },
    { id: "lashes", label: "Lashes", audience: "women", subcategories: ["Lash extensions", "Lash refill", "Lash lift"] },
    { id: "nails", label: "Nails", audience: "women", subcategories: ["Gel nails", "Acrylic nails", "Manicure", "Pedicure"] },
    { id: "barber", label: "Barber", audience: "men", subcategories: ["Haircut", "Beard trim", "Fade", "Grooming"] },
    { id: "feet", label: "Feet", audience: "women", subcategories: ["Pedicure", "Foot care", "Spa treatment"] },
    { id: "face", label: "Face", audience: "women", subcategories: ["Facial", "Skin care", "Cleanse", "Glow treatment"] },
    { id: "wellness", label: "Wellness", audience: "all", subcategories: ["Facial cleanse", "Self-care", "Relaxation", "Skin care"] },
    { id: "makeup", label: "Makeup", audience: "women", subcategories: ["Daily glam", "Wedding makeup", "Event makeup"] },
    { id: "hair_removal", label: "Hair Removal", audience: "women", subcategories: ["Waxing", "Threading", "Laser"] },
    { id: "massage", label: "Massage", audience: "all", subcategories: ["Sports massage", "Deep tissue", "Hot stone", "Couples massage"] },
    { id: "aesthetic", label: "Aesthetic Beauty", audience: "women", subcategories: ["Fillers", "Botox", "Teeth whitening", "Permanent makeup"] },
    { id: "coaching", label: "Coaching", audience: "men", subcategories: ["Dating coaching", "Fitness coaching", "Confidence"] }
  ];
}

const SERVICE_FILTER_EQUIVALENTS: Partial<Record<string, string[]>> = {
  aesthetic: ["aesthetic_beauty"],
  aesthetic_beauty: ["aesthetic"],
  face: ["facial", "facial_cleanse", "skin_care", "skin_glow", "cleanse", "glow_treatment"],
  facial: ["face", "facial_cleanse"],
  cleanse: ["facial_cleanse"],
  dinner_spots: ["romantic_cafes", "activity_dates", "weekend_ideas"],
  glow_treatment: ["skin_glow"],
  photographer: ["photographers", "photography"],
  photographers: ["photographer", "photography"],
  photography: ["photographer", "photographers"],
};

const AGGREGATE_SERVICE_CATEGORY_IDS = new Set(["beauty_selfcare", "wedding", "events", "online"]);

function normalizeSearchText(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase().replace(/^#+/, "") : "";
}

function normalizeServiceTagFilter(value: unknown) {
  const normalizedValue = normalizeSearchText(value);
  return normalizedValue ? `#${normalizedValue}` : undefined;
}

function resolveDatabaseServiceTagFilter(tagFilter?: string, searchFilter?: string) {
  if (tagFilter) {
    return normalizeServiceTagFilter(tagFilter);
  }

  return searchFilter?.trim().startsWith("#") ? normalizeServiceTagFilter(searchFilter) : undefined;
}

function getCaseInsensitiveContainsFilter(value?: string) {
  const normalizedValue = normalizeSearchText(value);
  return normalizedValue ? { contains: normalizedValue, mode: "insensitive" as const } : undefined;
}

function getCaseInsensitiveRawContainsFilter(value?: string) {
  const normalizedValue = typeof value === "string" ? value.trim().toLowerCase() : "";
  return normalizedValue ? { contains: normalizedValue, mode: "insensitive" as const } : undefined;
}

function searchValueIncludes(value: unknown, query: string) {
  return normalizeSearchText(value).includes(query);
}

function matchesMarketplaceFieldFilter(values: unknown[], filter?: string) {
  const normalizedFilter = normalizeSearchText(filter);
  if (!normalizedFilter) return true;

  return values.some((value) => searchValueIncludes(value, normalizedFilter));
}

function normalizeServiceFilterValue(value: string) {
  return normalizeSearchText(value).replace(/[\s-]+/g, "_");
}

function expandServiceFilterValue(value: string) {
  const normalizedValue = normalizeServiceFilterValue(value);
  return [normalizedValue, ...(SERVICE_FILTER_EQUIVALENTS[normalizedValue] ?? [])];
}

function hasCompatibleServiceFilterValue(values: string[], target: string) {
  const targetValues = new Set(expandServiceFilterValue(target));
  return values.some((value) => expandServiceFilterValue(value).some((key) => targetValues.has(key)));
}

function resolveServiceCategoryFilter(value?: string) {
  if (!value) return undefined;

  const normalizedValue = normalizeServiceFilterValue(value);
  if (!normalizedValue || normalizedValue === "all") return undefined;

  const categoryIds = new Set(getRorkServiceCategories().map((category) => category.id));
  if (categoryIds.has(normalizedValue)) return normalizedValue;

  const resolvedCategory = normalizeRorkServiceCategory(value);
  if (categoryIds.has(resolvedCategory) && (resolvedCategory !== "online" || normalizedValue.includes("online"))) {
    return resolvedCategory;
  }

  return undefined;
}

function serviceMatchesMarketplaceFilters(service: Service, filters: { city?: string; country?: string; category?: string; subcategory?: string; query?: string; tag?: string }) {
  const normalizedCategory = normalizeRorkServiceCategory(service.category);
  const serviceCategoryValues = [
    normalizedCategory,
    service.category,
  ];
  const serviceValues = [
    ...serviceCategoryValues,
    ...(service.subcategories ?? []),
  ];
  const categoryFilter = resolveServiceCategoryFilter(filters.category);

  if (!matchesMarketplaceFieldFilter([service.city, `${service.city}, ${service.country}`], filters.city)) {
    return false;
  }

  if (!matchesMarketplaceFieldFilter([service.country], filters.country)) {
    return false;
  }

  if (categoryFilter) {
    const categoryDefinition = getRorkServiceCategories().find((category) => category.id === categoryFilter);
    const matchesDirectCategory = normalizedCategory === categoryFilter || hasCompatibleServiceFilterValue(serviceCategoryValues, categoryFilter);
    const matchesAggregateCategory = AGGREGATE_SERVICE_CATEGORY_IDS.has(categoryFilter)
      && Boolean(categoryDefinition?.subcategories.some((subcategory) => hasCompatibleServiceFilterValue(serviceValues, subcategory)));

    if (!matchesDirectCategory && !matchesAggregateCategory) {
      return false;
    }
  }

  if (filters.subcategory && !hasCompatibleServiceFilterValue(serviceValues, filters.subcategory)) {
    return false;
  }

  const rawQuery = filters.tag || filters.query;
  const normalizedQuery = normalizeSearchText(rawQuery);
  if (!normalizedQuery) {
    return true;
  }

  const isHashtagQuery = Boolean(filters.tag) || rawQuery?.trim().startsWith("#");
  const tags = service.tags ?? [];
  if (isHashtagQuery) {
    return tags.some((tag) => normalizeSearchText(tag) === normalizedQuery);
  }

  return [
    service.name,
    service.description,
    service.city,
    service.country,
    service.category,
    ...(service.subcategories ?? []),
    ...(service.servicesOffered ?? []).map((item) => item.name),
    ...tags,
  ].some((value) => searchValueIncludes(value, normalizedQuery));
}

function filterServicesForMarketplace(services: Service[], filters: { city?: string; country?: string; category?: string; subcategory?: string; query?: string; tag?: string; limit: number; offset?: number }) {
  const offset = filters.offset ?? 0;
  return sortServicesByRelevance(services, filters.city)
    .filter((service) => serviceMatchesMarketplaceFilters(service, filters))
    .slice(offset, offset + filters.limit);
}

type ServiceMarketplaceFilters = {
  city?: string;
  category?: string;
  subcategory?: string;
  query?: string;
  tag?: string;
};

async function getFilteredDbServicesForMarketplace(
  db: ApiPrismaClient,
  viewerId: string | null,
  filters: ServiceMarketplaceFilters,
  limit: number,
  offset = 0
) {
  const resolvedCategoryFilter = resolveServiceCategoryFilter(filters.category);
  const databaseCategoryFilter = resolvedCategoryFilter && !AGGREGATE_SERVICE_CATEGORY_IDS.has(resolvedCategoryFilter) ? resolvedCategoryFilter : undefined;
  const databaseTagFilter = resolveDatabaseServiceTagFilter(filters.tag, filters.query);
  const hasInMemoryFilters = Boolean((filters.category && !databaseCategoryFilter) || filters.subcategory || filters.query || filters.tag);
  const viewerSettings = viewerId
    ? await db.userSettings.findUnique({ where: { userId: viewerId }, select: { hiddenProfileIds: true, blockedProfileIds: true } })
    : null;
  const services = await db.service.findMany({
    where: {
      status: "PUBLISHED",
      owner: publicServiceOwnerRelationWhere(),
      category: databaseCategoryFilter ? { equals: databaseCategoryFilter, mode: "insensitive" } : undefined,
      city: filters.city ? { equals: filters.city, mode: "insensitive" } : undefined,
      tags: databaseTagFilter ? { has: databaseTagFilter } : undefined
    },
    include: { owner: { include: { profile: true, settings: true } } },
    orderBy: { createdAt: "desc" },
    take: Math.min(offset + getUnfilteredMarketplaceTake(limit, hasInMemoryFilters), 5000)
  });
  const visibleServices = services.filter((service) => !viewerId || canRequesterSeeProfile(
    viewerId,
    service.ownerId,
    viewerSettings?.hiddenProfileIds,
    viewerSettings?.blockedProfileIds,
    service.owner?.settings?.blockedProfileIds
  ));
  const servicesWithReviewSummaries = await withServiceReviewSummaries(db, visibleServices);
  return filterServicesForMarketplace(servicesWithReviewSummaries.map(dbServiceToShared), {
    city: filters.city,
    category: filters.category,
    subcategory: filters.subcategory,
    query: filters.query,
    tag: filters.tag,
    limit,
    offset
  });
}

function filterEventsForMarketplace(
  events: ReturnType<typeof getDemoStore>["events"],
  filters: { city?: string; category?: string; query?: string; limit: number; offset?: number }
) {
  const categoryFilter = normalizeSearchText(filters.category);
  const queryFilter = normalizeSearchText(filters.query);
  const offset = filters.offset ?? 0;
  return sortEventsByRelevance(events, filters.city)
    .filter((event) => {
      const matchesCity = matchesMarketplaceFieldFilter([event.city, `${event.city}, ${event.country}`], filters.city);
      const matchesCategory = !categoryFilter || normalizeSearchText(event.category) === categoryFilter;
      const matchesQuery = !queryFilter || [
        event.title,
        event.description,
        event.category,
        event.city,
        event.country,
      ].some((value) => searchValueIncludes(value, queryFilter));
      return matchesCity && matchesCategory && matchesQuery;
    })
    .slice(offset, offset + filters.limit);
}

function getUnfilteredMarketplaceTake(limit: number, hasFilters: boolean) {
  const multiplier = hasFilters ? 10 : 3;
  const minimum = hasFilters ? 200 : 60;
  const maximum = hasFilters ? 1000 : 300;
  return Math.min(Math.max(limit * multiplier, minimum), maximum);
}

function filterQuestionsForMarketplace(
  questions: Question[],
  filters: { city?: string; language?: string; category?: string; query?: string; limit: number; offset?: number }
) {
  const categoryFilter = normalizeSearchText(filters.category);
  const queryFilter = normalizeSearchText(filters.query);
  const offset = filters.offset ?? 0;
  return sortQuestionsByRelevance(questions, filters.city, filters.language)
    .filter((question) => {
      const matchesCity = matchesMarketplaceFieldFilter([question.city, `${question.city}, ${question.country}`], filters.city);
      const matchesLanguage = matchesMarketplaceFieldFilter([question.language], filters.language);
      const matchesCategory = !categoryFilter || normalizeSearchText(question.category) === categoryFilter;
      const matchesQuery = !queryFilter || [
        question.title,
        question.body,
        question.category,
        question.city,
        question.language,
      ].some((value) => searchValueIncludes(value, queryFilter));
      return matchesCity && matchesLanguage && matchesCategory && matchesQuery;
    })
    .slice(offset, offset + filters.limit);
}

function postHasExactHashtag(post: FeedPost, tag: string) {
  const normalizedTag = tag.trim().toLowerCase().replace(/^#+/, "");
  if (!normalizedTag) return true;

  return Array.from(post.caption.matchAll(/#([\p{L}\p{N}_]+)/gu))
    .some((match) => match[1].toLowerCase() === normalizedTag);
}

function filterFeedForMarketplace(
  posts: FeedPost[],
  filters: { city?: string; country?: string; query?: string; tag?: string; limit: number; offset?: number }
) {
  const rawQuery = filters.tag || filters.query;
  const normalizedQuery = normalizeSearchText(rawQuery);
  const isHashtagQuery = Boolean(filters.tag) || rawQuery?.trim().startsWith("#");
  const offset = filters.offset ?? 0;
  return sortFeedByRelevance(posts, filters.city, filters.country)
    .filter((post) => {
      if (!matchesMarketplaceFieldFilter([post.city, `${post.city}, ${post.country}`], filters.city)) return false;
      if (!matchesMarketplaceFieldFilter([post.country], filters.country)) return false;
      if (!normalizedQuery) return true;
      if (isHashtagQuery) return postHasExactHashtag(post, normalizedQuery);

      return [
        post.caption,
        post.city,
        post.country,
        post.language,
      ].some((value) => searchValueIncludes(value, normalizedQuery));
    })
    .slice(offset, offset + filters.limit);
}

function toRorkEvent(event: ReturnType<typeof getDemoStore>["events"][number] & { isRsvp?: boolean; timeLabel?: string; organizer?: string; organizerAvatar?: string }) {
  return {
    id: event.id,
    organizerId: event.organizerId,
    title: event.title,
    description: event.description,
    cover: event.coverImage,
    date: formatEventDisplayDate(event.dateLabel, event.startsAt),
    time: event.timeLabel ?? "7:00 PM",
    location: `${event.city} community venue`,
    city: event.city,
    attendees: event.attendees,
    maxAttendees: Math.max(event.attendees + 40, 120),
    organizer: event.organizer ?? "",
    organizerAvatar: event.organizerAvatar ?? "",
    category: event.category === "Culture" ? "Cultural" : event.category,
    isRsvp: Boolean(event.isRsvp),
    price: "Free",
    status: event.status
  };
}

apiRouter.get("/health", async (_req: Request, res: Response) => {
  let databaseReachable = false;

  try {
    databaseReachable = Boolean(await withDatabase(async (db) => {
      await db.$queryRaw`SELECT 1`;
      return true;
    }));
  } catch {
    databaseReachable = false;
  }

  const databaseConfigured = isDatabaseConfigured();
  const status = databaseConfigured && !databaseReachable ? "degraded" : "ok";
  const publicHealth = {
    status,
    service: "kurdlove-api",
    timestamp: new Date().toISOString()
  };

  if (process.env.NODE_ENV === "production") {
    res.status(status === "ok" ? 200 : 503).json(publicHealth);
    return;
  }

  res.status(status === "ok" ? 200 : 503).json({
    ...publicHealth,
    databaseConfigured,
    databaseReachable,
    ...(process.env.NODE_ENV !== "production" ? { demoStoreFile: getDemoStoreFilePath() } : {})
  });
});

apiRouter.post("/auth/register", async (req: Request, res: Response) => {
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  const displayName = String(req.body?.displayName ?? req.body?.name ?? "").trim();
  const gender = normalizeProfileGender(req.body?.gender);
  const requestedBirthDate = Object.prototype.hasOwnProperty.call(req.body ?? {}, "birthDate") ? getValidBirthDate(req.body?.birthDate) : undefined;
  const age = requestedBirthDate?.age ?? (req.body?.age !== undefined ? getValidAge(req.body?.age) : undefined);
  const rawPhotoUrl = String(req.body?.photoUrl ?? req.body?.avatarUrl ?? "").trim();
  const photoUrl = rawPhotoUrl.length > 0 && /^https?:\/\/\S+$/i.test(rawPhotoUrl) ? rawPhotoUrl : "";

  if (!isValidEmail(email) || password.length < 8 || password.length > AUTH_PASSWORD_MAX_LENGTH) {
    return res.status(400).json({ message: "Valid email and password between 8 and 256 characters are required" });
  }

  if (displayName.length < 2) {
    return res.status(400).json({ message: "Display name is required" });
  }

  if (!gender) {
    return res.status(400).json({ message: "Gender is required" });
  }

  if (Object.prototype.hasOwnProperty.call(req.body ?? {}, "birthDate") && !requestedBirthDate) {
    return res.status(400).json({ message: "Birthday must make the user between 18 and 100 years old" });
  }

  if (req.body?.age !== undefined && age === undefined) {
    return res.status(400).json({ message: "Age must be between 18 and 100" });
  }

  if (rawPhotoUrl && !photoUrl) {
    return res.status(400).json({ message: "Profile photo URL must start with http:// or https://" });
  }

  const db = getPrisma();

  if (db) {
    try {
      const user = await db.user.create({
        data: {
          email,
          passwordHash: hashPassword(password),
          displayName,
          accountStatus: "INCOMPLETE_PROFILE",
          profile: {
            create: {
              bio: "",
              age,
              birthDate: requestedBirthDate?.birthDate,
              avatarUrl: photoUrl || undefined,
              city: "",
              country: "",
              origin: "",
              gender,
              occupation: "",
              education: "",
              interests: [],
              photos: photoUrl ? [photoUrl] : [],
              kurdishCulture: {},
              dating: {},
              isVerified: false
            }
          },
          profilePhotos: photoUrl
            ? {
              create: [{
                url: photoUrl,
                storageKey: null,
                sortOrder: 0,
                isPrimary: true,
                status: "ACTIVE"
              }]
            }
            : undefined,
          mediaAssets: photoUrl
            ? {
              create: [{
                url: photoUrl,
                storageKey: null,
                entityType: "profile",
                entityId: null,
                purpose: "profile_photo",
                status: "PUBLISHED"
              }]
            }
            : undefined,
          kurdishCultureInfo: {
            create: {
              values: [],
              heroes: [],
              otherLanguages: []
            }
          },
          datingPreference: {
            create: {
              dealbreakers: [],
              greenFlags: []
            }
          },
          settings: {
            create: {
              preferredLanguage: "English",
              secondaryLanguages: [],
              city: "",
              notifications: defaultUserNotifications,
              notificationsOn: true,
              profileVisibility: "everyone",
              ageRange: "24-34",
              distance: "Worldwide",
              genderPreference: "Everyone",
              intent: "Any",
              region: "All",
              verifiedOnly: false,
              onlineOnly: false,
              withPhotosOnly: true,
              hiddenProfileIds: [],
              blockedProfileIds: []
            }
          }
        },
        include: { profile: true, profilePhotos: true, kurdishCultureInfo: true, datingPreference: true, settings: true }
      });
      if (photoUrl) {
        await db.mediaAsset.updateMany({
          where: { ownerId: user.id, entityType: "profile", entityId: null },
          data: { entityId: user.id }
        });
      }
      const token = createToken({ userId: user.id, email: user.email, role: user.role });
      return res.status(201).json({
        token,
        user: {
          id: user.id,
          email: user.email,
          displayName: user.displayName,
          role: normalizeRole(user.role),
          onboardingComplete: false
        }
      });
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
      if (code === "P2002") {
        return res.status(409).json({ message: "Email is already registered" });
      }
      if (!shouldUseDemoFallbackOnDatabaseError("Registration failed", error)) {
        return res.status(500).json({ message: "Could not register account" });
      }
    }
  }

  const demoUserId = `u-demo-${Date.now()}`;
  const demoStore = getDemoStore();
  if (demoStore.authUsers.some((user) => user.email === email)) {
    return res.status(409).json({ message: "Email is already registered" });
  }

  mutateDemoStore((store) => {
    store.authUsers.unshift({
      id: demoUserId,
      email,
      passwordHash: hashPassword(password),
      displayName,
      createdAt: nowIso()
    });
    store.profiles.unshift({
      id: demoUserId,
      name: displayName,
      city: "",
      country: "",
      origin: "",
      languages: ["english"],
      bio: "",
      interests: [],
      role: "member",
      verified: false,
      profileVisibility: "everyone",
      gender,
      avatar: photoUrl,
      photos: photoUrl ? [photoUrl] : [],
      accountStatus: "incomplete",
      kurdishCulture: {},
      dating: {},
      age,
      birthDate: requestedBirthDate?.birthDate.toISOString().slice(0, 10)
    } as ReturnType<typeof getDemoStore>["profiles"][number]);
    store.userPreferences.unshift({
      userId: demoUserId,
      language: "English",
      city: "",
      profileVisibility: "everyone",
      ageRange: "24-34",
      distance: "Worldwide",
      genderPreference: "Everyone",
      intent: "Any",
      notifications: defaultUserNotifications,
      hiddenProfileIds: [],
      blockedProfileIds: [],
      updatedAt: nowIso()
    });
  });

  return res.status(201).json({
    token: createToken({ userId: demoUserId, email, role: "MEMBER" }),
    user: {
      id: demoUserId,
      email,
      displayName,
      role: "member",
      onboardingComplete: false
    }
  });
});

apiRouter.post("/auth/google", async (req: Request, res: Response) => {
  const idToken = String(req.body?.idToken ?? "").trim();
  if (!idToken) {
    return res.status(400).json({ message: "Google ID token is required" });
  }

  if (!isGoogleAuthConfigured()) {
    return res.status(503).json({ message: "Google sign-in is not configured" });
  }

  let googleUser: Awaited<ReturnType<typeof verifyGoogleIdToken>>;
  try {
    googleUser = await verifyGoogleIdToken(idToken);
  } catch (error) {
    const message = error instanceof Error && /configured/i.test(error.message)
      ? "Google sign-in is not configured"
      : "Invalid Google sign-in token";
    return res.status(message.includes("configured") ? 503 : 401).json({ message });
  }

  if (!googleUser.emailVerified) {
    return res.status(401).json({ message: "Google account email must be verified" });
  }

  const db = getPrisma();
  if (!db) {
    return res.status(503).json({ message: "Google sign-in requires the database" });
  }

  try {
    const existingIdentity = await db.authIdentity.findUnique({
      where: {
        provider_providerUserId: {
          provider: "google",
          providerUserId: googleUser.providerUserId
        }
      },
      include: {
        user: { include: { profile: true, profilePhotos: true, kurdishCultureInfo: true, datingPreference: true, settings: true } }
      }
    });

    let user = existingIdentity?.user ?? null;
    if (!user) {
      const existingEmailUser = await db.user.findUnique({
        where: { email: googleUser.email },
        include: { profile: true, profilePhotos: true, kurdishCultureInfo: true, datingPreference: true, settings: true }
      });

      if (existingEmailUser) {
        await db.authIdentity.create({
          data: {
            userId: existingEmailUser.id,
            provider: "google",
            providerUserId: googleUser.providerUserId,
            email: googleUser.email,
            emailVerified: googleUser.emailVerified
          }
        });
        user = existingEmailUser;
      } else {
        user = await db.user.create({
          data: {
            email: googleUser.email,
            passwordHash: null,
            displayName: googleUser.displayName,
            accountStatus: "INCOMPLETE_PROFILE",
            authIdentities: {
              create: {
                provider: "google",
                providerUserId: googleUser.providerUserId,
                email: googleUser.email,
                emailVerified: googleUser.emailVerified
              }
            },
            profile: {
              create: {
                bio: "",
                avatarUrl: googleUser.avatarUrl,
                city: "",
                country: "",
                origin: "",
                occupation: "",
                education: "",
                interests: [],
                photos: googleUser.avatarUrl ? [googleUser.avatarUrl] : [],
                kurdishCulture: {},
                dating: {},
                isVerified: false
              }
            },
            profilePhotos: googleUser.avatarUrl
              ? {
                create: [{
                  url: googleUser.avatarUrl,
                  storageKey: null,
                  sortOrder: 0,
                  isPrimary: true,
                  status: "ACTIVE"
                }]
              }
              : undefined,
            mediaAssets: googleUser.avatarUrl
              ? {
                create: [{
                  url: googleUser.avatarUrl,
                  storageKey: null,
                  entityType: "profile",
                  entityId: null,
                  purpose: "profile_photo",
                  status: "PUBLISHED"
                }]
              }
              : undefined,
            kurdishCultureInfo: {
              create: {
                values: [],
                heroes: [],
                otherLanguages: []
              }
            },
            datingPreference: {
              create: {
                dealbreakers: [],
                greenFlags: []
              }
            },
            settings: {
              create: {
                preferredLanguage: "English",
                secondaryLanguages: [],
                city: "",
                notifications: defaultUserNotifications,
                notificationsOn: true,
                profileVisibility: "everyone",
                ageRange: "24-34",
                distance: "Worldwide",
                genderPreference: "Everyone",
                intent: "Any",
                region: "All",
                verifiedOnly: false,
                onlineOnly: false,
                withPhotosOnly: true,
                hiddenProfileIds: [],
                blockedProfileIds: []
              }
            }
          },
          include: { profile: true, profilePhotos: true, kurdishCultureInfo: true, datingPreference: true, settings: true }
        });

        if (googleUser.avatarUrl) {
          await db.mediaAsset.updateMany({
            where: { ownerId: user.id, entityType: "profile", entityId: null },
            data: { entityId: user.id }
          });
        }
      }
    }

    if (user.accountStatus === "DELETED" || user.accountStatus === "BANNED") {
      return res.status(401).json({ message: "Invalid Google sign-in" });
    }

    return res.json({
      token: createToken({ userId: user.id, email: user.email, role: user.role }),
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        role: normalizeRole(user.role),
        onboardingComplete: isProfileOnboardingComplete(user)
      }
    });
  } catch (error) {
    if (isPrismaUniqueConstraintError(error)) {
      return res.status(409).json({ message: "Google account is already linked" });
    }
    if (!shouldUseDemoFallbackOnDatabaseError("Google sign-in failed", error)) {
      return res.status(500).json({ message: "Could not sign in with Google" });
    }
    return res.status(503).json({ message: "Google sign-in requires the database" });
  }
});

apiRouter.post("/auth/login", async (req: Request, res: Response) => {
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  const db = getPrisma();

  if (!isValidEmail(email) || !password || password.length > AUTH_PASSWORD_MAX_LENGTH) {
    return res.status(400).json({ message: "Valid email and password are required" });
  }

  if (db) {
    try {
      const user = await db.user.findUnique({ where: { email }, include: { profile: true, profilePhotos: true, kurdishCultureInfo: true, datingPreference: true, settings: true } });
      if (!user || !verifyPassword(password, user.passwordHash)) {
        return res.status(401).json({ message: "Invalid email or password" });
      }
      if (user.accountStatus === "DELETED" || user.accountStatus === "BANNED") {
        return res.status(401).json({ message: "Invalid email or password" });
      }

      const profileComplete = isProfileOnboardingComplete(user);
      return res.json({
        token: createToken({ userId: user.id, email: user.email, role: user.role }),
        user: {
          id: user.id,
          email: user.email,
          displayName: user.displayName,
          role: normalizeRole(user.role),
          onboardingComplete: profileComplete
        }
      });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Login failed", error)) {
        return res.status(500).json({ message: "Could not sign in" });
      }
    }
  }

  const store = getDemoStore();
  const demoAuthUser = email ? store.authUsers.find((user) => user.email === email) : undefined;
  if (demoAuthUser) {
    if (!verifyPassword(password, demoAuthUser.passwordHash)) {
      return res.status(401).json({ message: "Invalid email or password" });
    }
    const demoProfile = store.profiles.find((profile) => profile.id === demoAuthUser.id);
    return res.json({
      token: createToken({ userId: demoAuthUser.id, email: demoAuthUser.email, role: "MEMBER" }),
      user: {
        id: demoAuthUser.id,
        email: demoAuthUser.email,
        displayName: demoProfile?.name ?? demoAuthUser.displayName,
        role: normalizeRole(demoProfile?.role),
        onboardingComplete: isProfileOnboardingComplete(demoProfile)
      }
    });
  }

  const seededProfile = store.profiles.find((profile) => getSeedEmail(profile.id) === email);
  if (!seededProfile || password !== "password123") {
    return res.status(401).json({ message: "Invalid email or password" });
  }
  const demoEmail = email;
  return res.json({
    token: createToken({ userId: seededProfile.id, email: demoEmail, role: "MEMBER" }),
    user: {
      id: seededProfile.id,
      email: demoEmail,
      displayName: seededProfile.name,
      role: normalizeRole(seededProfile.role),
      onboardingComplete: true
    }
  });
});

apiRouter.get("/auth/me", requireAuth, async (_req: Request, res: Response) => {
  const authUser = res.locals.authUser as AuthUser;
  const user = await withDatabase((db) => db.user.findUnique({
    where: { id: authUser.userId },
    include: { profile: true, profilePhotos: true, kurdishCultureInfo: true, datingPreference: true, settings: true }
  }));

  if (!user && process.env.NODE_ENV !== "production") {
    const store = getDemoStore();
    const profile = store.profiles.find((item) => item.id === authUser.userId);
    if (profile) {
      return res.json({
        user: {
          id: authUser.userId,
          email: authUser.email,
          displayName: profile.name,
          role: normalizeRole(profile.role),
          onboardingComplete: isProfileOnboardingComplete(profile),
          profile
        }
      });
    }
  }

  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }
  if (user.accountStatus === "DELETED" || user.accountStatus === "BANNED") {
    return res.status(404).json({ message: "User not found" });
  }
  const dbUser = user as Parameters<typeof dbUserToSharedProfile>[0] & { email: string };

  const profileComplete = isProfileOnboardingComplete(dbUser);

  return res.json({
    user: {
      id: dbUser.id,
      email: dbUser.email,
      displayName: dbUser.displayName,
      role: normalizeRole(dbUser.role),
      onboardingComplete: profileComplete,
      profile: dbUserToSharedProfile(dbUser)
    }
  });
});

apiRouter.delete("/account", requireAuth, async (_req: Request, res: Response) => {
  const authUser = res.locals.authUser as AuthUser;
  const db = getPrisma();

  if (db) {
    try {
      const deletion = await deleteDatabaseAccount(db, authUser.userId);
      if (!deletion.deleted) {
        return res.status(404).json({ message: "User not found" });
      }

      return res.json({
        data: {
          deleted: true,
          userId: authUser.userId,
          referencesRemoved: deletion.referencesRemoved,
          profileReferencesRemoved: deletion.profileReferencesRemoved,
        },
      });
    } catch (error) {
      console.warn("[account] Account deletion failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not delete account" });
    }
  }

  const removedPushDevices = await removePushDevicesForUser(authUser.userId);
  const deletion = deleteDemoAccount(authUser.userId);
  if (!deletion.deleted) {
    return res.status(404).json({ message: "User not found" });
  }

  return res.json({
    data: {
      deleted: true,
      userId: authUser.userId,
      referencesRemoved: removedPushDevices,
      profileReferencesRemoved: 0,
    },
  });
});

apiRouter.post("/media", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const db = getPrisma();
  let shouldCheckDemoUser = !db;
  if (db) {
    try {
      const user = await db.user.findUnique({ where: { id: authUser.userId }, select: { id: true, accountStatus: true } });
      if (!user || user.accountStatus === "DELETED" || user.accountStatus === "BANNED") {
        return res.status(404).json({ message: "User not found" });
      }
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Media upload user lookup failed", error)) {
        return res.status(500).json({ message: "Could not upload media" });
      }
      shouldCheckDemoUser = true;
    }
  }

  if (shouldCheckDemoUser && !isAvailableDemoAccountId(authUser.userId)) {
    return res.status(404).json({ message: "User not found" });
  }

  try {
    const upload = await saveMediaUpload({
      ownerId: authUser.userId,
      dataUrl: req.body?.dataUrl,
      base64: req.body?.base64,
      mimeType: req.body?.mimeType
    });
    const mediaUrl = getPublicMediaUrl(req, upload.relativePath);
    const mediaAsset = db
      ? await db.mediaAsset.create({
        data: {
          ownerId: authUser.userId,
          url: mediaUrl,
          storageKey: upload.relativePath,
          mimeType: upload.mimeType,
          byteSize: upload.bytes,
          entityType: typeof req.body?.entityType === "string" ? req.body.entityType.slice(0, 80) : null,
          entityId: typeof req.body?.entityId === "string" ? req.body.entityId.slice(0, 120) : null,
          purpose: typeof req.body?.purpose === "string" ? req.body.purpose.slice(0, 80) : "upload",
          status: "PUBLISHED"
        }
      })
      : null;

    return res.status(201).json({
      media: {
        id: mediaAsset?.id,
        bytes: upload.bytes,
        mimeType: upload.mimeType,
        url: mediaUrl
      }
    });
  } catch (error) {
    if (error instanceof MediaUploadError) {
      return res.status(error.statusCode).json({ message: error.message });
    }

    return res.status(500).json({ message: "Could not upload media" });
  }
});

apiRouter.get("/push/devices", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const db = getPrisma();
  let shouldCheckDemoUser = !db;
  if (db) {
    try {
      const user = await db.user.findUnique({ where: { id: authUser.userId }, select: { id: true, accountStatus: true } });
      if (!user || user.accountStatus === "DELETED" || user.accountStatus === "BANNED") {
        return res.status(404).json({ message: "User not found" });
      }

      const devices = await db.pushDevice.findMany({
        where: { userId: authUser.userId },
        orderBy: { updatedAt: "desc" },
        take: 20
      });
      return res.json({ data: devices.map(pushDeviceToResponse) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Push device lookup failed", error)) {
        return res.status(500).json({ message: "Could not list push devices" });
      }
      shouldCheckDemoUser = true;
    }
  }

  if (shouldCheckDemoUser && !isAvailableDemoAccountId(authUser.userId)) {
    return res.status(404).json({ message: "User not found" });
  }

  const devices = await listPushDevices(authUser.userId);
  return res.json({ data: devices.map(pushDeviceToResponse) });
});

apiRouter.post("/push/devices", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  try {
    const normalizedDevice = normalizePushDeviceInput({
      userId: authUser.userId,
      token: req.body?.token,
      platform: req.body?.platform,
      deviceName: req.body?.deviceName
    });

    const db = getPrisma();
    if (db) {
      try {
        const user = await db.user.findUnique({ where: { id: authUser.userId }, select: { id: true, accountStatus: true } });
        if (!user || user.accountStatus === "DELETED" || user.accountStatus === "BANNED") {
          return res.status(404).json({ message: "User not found" });
        }

        await db.pushDevice.deleteMany({
          where: {
            token: normalizedDevice.token,
            NOT: { userId: normalizedDevice.userId }
          }
        });

        const existingDevice = await db.pushDevice.findFirst({
          where: {
            userId: normalizedDevice.userId,
            token: normalizedDevice.token
          },
          select: { id: true }
        });
        const device = existingDevice
          ? await db.pushDevice.update({
            where: { id: existingDevice.id },
            data: {
              platform: normalizedDevice.platform,
              deviceName: normalizedDevice.deviceName
            }
          })
          : await db.pushDevice.create({ data: normalizedDevice });
        return res.status(201).json({ data: pushDeviceToResponse(device) });
      } catch (error) {
        if (!shouldUseDemoFallbackOnDatabaseError("Push device registration failed", error)) {
          return res.status(500).json({ message: "Could not save push device" });
        }
      }
    }

    if (!isAvailableDemoAccountId(authUser.userId)) {
      return res.status(404).json({ message: "User not found" });
    }

    const device = await upsertPushDevice(normalizedDevice);
    return res.status(201).json({ data: pushDeviceToResponse(device) });
  } catch (error) {
    if (error instanceof PushDeviceError) {
      return res.status(error.statusCode).json({ message: error.message });
    }

    return res.status(500).json({ message: "Could not save push device" });
  }
});

apiRouter.post("/push/devices/remove", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  try {
    const token = normalizePushToken(req.body?.token);
    const db = getPrisma();
    let shouldCheckDemoUser = !db;
    if (db) {
      try {
        const user = await db.user.findUnique({ where: { id: authUser.userId }, select: { id: true, accountStatus: true } });
        if (!user || user.accountStatus === "DELETED" || user.accountStatus === "BANNED") {
          return res.status(404).json({ message: "User not found" });
        }

        const result = await db.pushDevice.deleteMany({ where: { userId: authUser.userId, token } });
        return res.json({ data: { removed: result.count > 0 } });
      } catch (error) {
        if (!shouldUseDemoFallbackOnDatabaseError("Push device removal failed", error)) {
          return res.status(500).json({ message: "Could not remove push device" });
        }
        shouldCheckDemoUser = true;
      }
    }

    if (shouldCheckDemoUser && !isAvailableDemoAccountId(authUser.userId)) {
      return res.status(404).json({ message: "User not found" });
    }

    const removed = await removePushDevice(authUser.userId, token);
    return res.json({ data: { removed } });
  } catch (error) {
    if (error instanceof PushDeviceError) {
      return res.status(error.statusCode).json({ message: error.message });
    }

    return res.status(500).json({ message: "Could not remove push device" });
  }
});

apiRouter.get("/current-user", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const user = await withDatabase((db) => db.user.findUnique({
    where: { id: authUser.userId },
    include: { profile: true, profilePhotos: true, kurdishCultureInfo: true, datingPreference: true, settings: true, memberships: true }
  }));

  if (user) {
    if (user.accountStatus === "DELETED" || user.accountStatus === "BANNED") {
      return res.status(404).json({ message: "User not found" });
    }
    const profile = dbUserToSharedProfile(user as Parameters<typeof dbUserToSharedProfile>[0]) as ReturnType<typeof dbUserToSharedProfile> & { birthDate?: string };
    profile.birthDate = user.profile?.birthDate?.toISOString().slice(0, 10);
    return res.json({
      user: toCurrentRorkProfile(
        profile,
        authUser.userId,
        { premium: hasActivePaidMembership(user.memberships[0]) }
      )
    });
  }

  const store = getDemoStore();
  const demoProfile = store.profiles.find((item) => item.id === authUser.userId);
  if (demoProfile) {
    const demoMembership = store.memberships.find((item) => item.userId === authUser.userId);
    return res.json({ user: toCurrentRorkProfile(demoProfile, authUser.userId, { premium: hasActivePaidMembership(demoMembership) }) });
  }

  return res.status(404).json({ message: "User not found" });
});

apiRouter.patch("/current-user", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const hasProfileUpdate = [
    "name",
    "age",
    "birthDate",
    "bio",
    "aboutMe",
    "avatar",
    "location",
    "gender",
    "interests",
    "occupation",
    "education",
    "region",
    "hometown",
    "latitude",
    "longitude",
    "photos",
    "kurdishCulture",
    "dating",
    "profileVisibility"
  ].some((key) => Object.prototype.hasOwnProperty.call(req.body ?? {}, key));

  if (!hasProfileUpdate) {
    return res.status(400).json({ message: "Profile update is required" });
  }

  const nextDisplayName = typeof req.body?.name === "string" ? req.body.name.trim() : undefined;
  if (typeof req.body?.name === "string" && nextDisplayName.length < 2) {
    return res.status(400).json({ message: "Display name must be at least 2 characters" });
  }
  const requestedBirthDate = Object.prototype.hasOwnProperty.call(req.body ?? {}, "birthDate") ? getValidBirthDate(req.body?.birthDate) : undefined;
  const requestedAge = requestedBirthDate?.age ?? (req.body?.age === undefined ? undefined : Number(req.body.age));
  if (Object.prototype.hasOwnProperty.call(req.body ?? {}, "birthDate") && !requestedBirthDate) {
    return res.status(400).json({ message: "Birthday must make the user between 18 and 100 years old" });
  }
  if (requestedAge !== undefined && (!Number.isFinite(requestedAge) || requestedAge < MIN_PROFILE_AGE || requestedAge > MAX_PROFILE_AGE)) {
    return res.status(400).json({ message: "Age must be between 18 and 100" });
  }
  const requestedLatitude = getValidCoordinate(req.body?.latitude, -90, 90);
  const requestedLongitude = getValidCoordinate(req.body?.longitude, -180, 180);
  if (requestedLatitude === null || requestedLongitude === null) {
    return res.status(400).json({ message: "Location coordinates are invalid" });
  }
  const profileStringFields = ["name", "bio", "aboutMe", "avatar", "location", "gender", "occupation", "education", "region", "hometown"] as const;
  const invalidStringField = profileStringFields.find((field) => Object.prototype.hasOwnProperty.call(req.body ?? {}, field) && typeof req.body?.[field] !== "string");
  if (invalidStringField) {
    return res.status(400).json({ message: `${invalidStringField} must be a string` });
  }
  if (Object.prototype.hasOwnProperty.call(req.body ?? {}, "interests") && !Array.isArray(req.body?.interests)) {
    return res.status(400).json({ message: "Interests must be an array of strings" });
  }
  if (Object.prototype.hasOwnProperty.call(req.body ?? {}, "photos") && !Array.isArray(req.body?.photos)) {
    return res.status(400).json({ message: "Photos must be an array of image URLs" });
  }
  if (Object.prototype.hasOwnProperty.call(req.body ?? {}, "kurdishCulture") && !isPlainRecord(req.body?.kurdishCulture)) {
    return res.status(400).json({ message: "Kurdish culture must be an object" });
  }
  if (Object.prototype.hasOwnProperty.call(req.body ?? {}, "dating") && !isPlainRecord(req.body?.dating)) {
    return res.status(400).json({ message: "Dating info must be an object" });
  }
  const requestedProfileVisibility = Object.prototype.hasOwnProperty.call(req.body ?? {}, "profileVisibility")
    ? normalizeProfileVisibility(req.body?.profileVisibility)
    : undefined;
  const invalidInterest = Array.isArray(req.body?.interests)
    ? req.body.interests.find((item: unknown) => typeof item !== "string")
    : undefined;
  if (invalidInterest !== undefined) {
    return res.status(400).json({ message: "Interests must be an array of strings" });
  }
  const invalidPhoto = Array.isArray(req.body?.photos)
    ? req.body.photos.find((item: unknown) => typeof item !== "string")
    : undefined;
  if (invalidPhoto !== undefined) {
    return res.status(400).json({ message: "Photos must be an array of image URLs" });
  }
  const requestedAvatar = typeof req.body?.avatar === "string" ? req.body.avatar.trim() : "";
  const requestedPhotos: string[] = Array.isArray(req.body?.photos)
    ? (req.body.photos as string[]).map((item) => item.trim()).filter(Boolean)
    : [];
  const invalidPhotoUrl = [requestedAvatar, ...requestedPhotos].filter(Boolean).find((item) => !isHttpUrl(item));
  if (invalidPhotoUrl) {
    return res.status(400).json({ message: "Profile image URLs must start with http:// or https://" });
  }

  const db = getPrisma();
  if (db) {
    try {
      const existingUser = await db.user.findUnique({ where: { id: authUser.userId }, select: { accountStatus: true } });
      if (!existingUser || existingUser.accountStatus === "DELETED" || existingUser.accountStatus === "BANNED") {
        return res.status(404).json({ message: "User not found" });
      }
      const location = typeof req.body?.location === "string"
        ? req.body.location.split(",").map((part: string) => part.trim())
        : [];
      const nextCity = location[0] || undefined;
      const nextCountry = location[1] || undefined;
      const avatarUrl = requestedAvatar || undefined;
      const gender = normalizeProfileGender(req.body?.gender);
      const interests: string[] | undefined = Array.isArray(req.body?.interests)
        ? Array.from(new Set((req.body.interests as string[]).map((item) => item.trim()).filter(Boolean)))
        : undefined;
      const photos: string[] | undefined = Array.isArray(req.body?.photos)
        ? Array.from(new Set(requestedPhotos))
        : undefined;
      const profileMediaUrls = photos ?? (avatarUrl ? [avatarUrl] : undefined);
      const kurdishCulture = isPlainRecord(req.body?.kurdishCulture) ? req.body.kurdishCulture : undefined;
      const dating = isPlainRecord(req.body?.dating) ? req.body.dating : undefined;
      const kurdishCultureData = kurdishCulture ? normalizeKurdishCultureInput(kurdishCulture) : undefined;
      const datingPreferenceData = dating ? normalizeDatingPreferenceInput(dating) : undefined;
      const user = await db.user.update({
        where: { id: authUser.userId },
        data: {
          displayName: nextDisplayName,
          profile: {
            upsert: {
              create: {
                bio: req.body?.bio ?? "",
                age: requestedAge !== undefined ? Math.round(requestedAge) : undefined,
                birthDate: requestedBirthDate?.birthDate,
                aboutMe: typeof req.body?.aboutMe === "string" ? req.body.aboutMe : "",
                avatarUrl,
                city: nextCity ?? "",
                country: nextCountry ?? "",
                latitude: requestedLatitude ?? undefined,
                longitude: requestedLongitude ?? undefined,
                origin: typeof req.body?.region === "string" ? req.body.region : "",
                hometown: typeof req.body?.hometown === "string" ? req.body.hometown : undefined,
                gender: gender ?? undefined,
                occupation: typeof req.body?.occupation === "string" ? req.body.occupation : "",
                education: typeof req.body?.education === "string" ? req.body.education : "",
                interests: ensureProfileInterests(interests),
                photos: photos ?? (avatarUrl ? [avatarUrl] : []),
                kurdishCulture,
                dating
              },
              update: {
                bio: req.body?.bio,
                age: requestedAge !== undefined ? Math.round(requestedAge) : undefined,
                birthDate: requestedBirthDate?.birthDate,
                aboutMe: typeof req.body?.aboutMe === "string" ? req.body.aboutMe : undefined,
                avatarUrl,
                city: nextCity,
                country: nextCountry,
                latitude: requestedLatitude ?? undefined,
                longitude: requestedLongitude ?? undefined,
                origin: typeof req.body?.region === "string" ? req.body.region : undefined,
                hometown: typeof req.body?.hometown === "string" ? req.body.hometown : undefined,
                gender: gender ?? undefined,
                occupation: typeof req.body?.occupation === "string" ? req.body.occupation : undefined,
                education: typeof req.body?.education === "string" ? req.body.education : undefined,
                interests: interests ? ensureProfileInterests(interests) : undefined,
                photos,
                kurdishCulture,
                dating
              }
            }
          },
          profilePhotos: photos
            ? {
              updateMany: {
                where: { status: "ACTIVE" },
                data: { status: "REMOVED" as const, deletedAt: new Date() }
              },
              create: photos.map((url, index) => ({
                url,
                storageKey: null,
                sortOrder: index,
                isPrimary: index === 0,
                status: "ACTIVE" as const
              }))
            }
            : undefined,
          kurdishCultureInfo: kurdishCultureData
            ? {
              upsert: {
                create: kurdishCultureData,
                update: kurdishCultureData
              }
            }
            : undefined,
          datingPreference: datingPreferenceData
            ? {
              upsert: {
                create: datingPreferenceData,
                update: datingPreferenceData
              }
            }
            : undefined,
          settings: requestedProfileVisibility
            ? {
              upsert: {
                create: {
                  preferredLanguage: "English",
                  secondaryLanguages: [],
                  city: "",
                  notifications: defaultUserNotifications,
                  notificationsOn: true,
                  profileVisibility: requestedProfileVisibility,
                  ageRange: "24-34",
                  distance: "Worldwide",
                  genderPreference: "Everyone",
                  intent: "Any",
                  region: "All",
                  verifiedOnly: false,
                  onlineOnly: false,
                  withPhotosOnly: true,
                  hiddenProfileIds: [],
                  blockedProfileIds: []
                },
                update: { profileVisibility: requestedProfileVisibility }
              }
            }
            : undefined
        },
        include: { profile: true, profilePhotos: true, kurdishCultureInfo: true, datingPreference: true, settings: true, memberships: true }
      });

      if (profileMediaUrls) {
        const deletedAt = new Date();
        await db.mediaAsset.updateMany({
          where: { ownerId: authUser.userId, entityType: "profile", status: "PUBLISHED" },
          data: { status: "HIDDEN", deletedAt }
        });
        const nextProfileMediaUrls = uniqueCleanStrings(profileMediaUrls);
        if (nextProfileMediaUrls.length > 0) {
          await db.mediaAsset.createMany({
            data: nextProfileMediaUrls.map((url, index) => ({
              ownerId: authUser.userId,
              url,
              entityType: "profile",
              entityId: authUser.userId,
              purpose: index === 0 ? "profile_photo_primary" : "profile_photo",
              status: "PUBLISHED" as const
            }))
          });
        }
      }

      const nextAccountStatus = isProfileOnboardingComplete(user) ? "ACTIVE" : "INCOMPLETE_PROFILE";
      const accountSyncedUser = user.accountStatus === nextAccountStatus
        ? user
        : await db.user.update({
          where: { id: authUser.userId },
          data: { accountStatus: nextAccountStatus },
          include: { profile: true, profilePhotos: true, kurdishCultureInfo: true, datingPreference: true, settings: true, memberships: true }
        });

      const updated = dbUserToSharedProfile(accountSyncedUser) as ReturnType<typeof dbUserToSharedProfile> & { birthDate?: string };
      updated.birthDate = accountSyncedUser.profile?.birthDate?.toISOString().slice(0, 10);
      return res.json({ user: toCurrentRorkProfile(updated, authUser.userId, { premium: hasActivePaidMembership(accountSyncedUser.memberships[0]) }) });
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
      if (code === "P2025") {
        return res.status(404).json({ message: "User not found" });
      }
      if (!shouldUseDemoFallbackOnDatabaseError("Current user update failed", error)) {
        return res.status(500).json({ message: "Could not update current user" });
      }
    }
  }

  const targetUserId = authUser.userId;
  if (!isPublicDemoProfileId(targetUserId)) {
    return res.status(404).json({ message: "User not found" });
  }

  const updated = mutateDemoStore((store) => {
    const profile = store.profiles.find((item) => item.id === targetUserId);
    if (!profile) {
      return null;
    }
    const profileExtra = profile as typeof profile & { age?: number; birthDate?: string; aboutMe?: string; gender?: "male" | "female" | "non-binary"; hometown?: string; kurdishCulture?: Record<string, unknown>; dating?: Record<string, unknown> };
    profile.name = nextDisplayName ?? profile.name;
    if (requestedAge !== undefined) {
      profileExtra.age = Math.round(requestedAge);
    }
    if (requestedBirthDate) {
      profileExtra.birthDate = requestedBirthDate.birthDate.toISOString().slice(0, 10);
    }
    profile.bio = req.body?.bio ?? profile.bio;
    if (typeof req.body?.aboutMe === "string") {
      profileExtra.aboutMe = req.body.aboutMe;
    }
    if (typeof req.body?.avatar === "string") {
      profile.avatar = req.body.avatar;
    }
    if (typeof req.body?.location === "string") {
      const [city, country] = req.body.location.split(",").map((part: string) => part.trim());
      profile.city = city || profile.city;
      profile.country = country || profile.country;
    }
    if (Array.isArray(req.body?.interests)) {
      profile.interests = req.body.interests;
    }
    const nextGender = normalizeProfileGender(req.body?.gender);
    if (nextGender) {
      profileExtra.gender = nextGender;
    }
    if (typeof req.body?.occupation === "string") {
      profile.occupation = req.body.occupation;
    }
    if (typeof req.body?.education === "string") {
      profile.education = req.body.education;
    }
    if (typeof req.body?.region === "string") {
      profile.origin = req.body.region;
    }
    if (typeof req.body?.hometown === "string") {
      profileExtra.hometown = req.body.hometown;
    }
    if (Array.isArray(req.body?.photos)) {
      profile.photos = req.body.photos;
    }
    if (isPlainRecord(req.body?.kurdishCulture)) {
      profileExtra.kurdishCulture = req.body.kurdishCulture;
    }
    if (isPlainRecord(req.body?.dating)) {
      profileExtra.dating = req.body.dating;
    }
    if (req.body?.profileVisibility === "everyone" || req.body?.profileVisibility === "premium" || req.body?.profileVisibility === "none") {
      profile.profileVisibility = req.body.profileVisibility;
    }
    return profile;
  });
  if (!updated) {
    return res.status(404).json({ message: "User not found" });
  }

  const store = getDemoStore();
  const targetMembership = store.memberships.find((item) => item.userId === targetUserId);
  res.json({ user: toCurrentRorkProfile(updated, targetUserId, { premium: hasActivePaidMembership(targetMembership) }) });
});

apiRouter.get("/membership", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = authUser.userId;
  const db = getPrisma();
  if (db) {
    try {
      const user = await requireActiveDatabaseUser(db, userId, res);
      if (!user) {
        return;
      }

      const membership = await db.membership.findUnique({ where: { userId } });
      if (membership) {
        return res.json({ membership: dbMembershipToShared(membership) });
      }

      const now = nowIso();
      return res.json({
        membership: {
          id: `membership-${userId}`,
          userId,
          plan: "free",
          status: "inactive",
          createdAt: now,
          updatedAt: now
        }
      });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Membership lookup failed", error)) {
        return res.status(500).json({ message: "Could not load membership" });
      }
    }
  }

  if (!isPublicDemoProfileId(userId)) {
    return res.status(404).json({ message: "User not found" });
  }

  const store = getDemoStore();
  const existing = store.memberships.find((item) => item.userId === userId);
  const now = nowIso();

  return res.json({
    membership: existing ?? {
      id: `membership-${userId}`,
      userId,
      plan: "free",
      status: "inactive",
      createdAt: now,
      updatedAt: now
    }
  });
});

apiRouter.post("/membership/checkout", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = authUser.userId;
  const requestedPlan = req.body?.plan === "premium" || req.body?.plan === "gold" ? req.body.plan : null;
  if (!requestedPlan) {
    return res.status(400).json({ message: "Membership plan is required" });
  }
  const db = getPrisma();
  let shouldCheckDemoUser = !db;
  if (db) {
    try {
      const user = await requireActiveDatabaseUser(db, userId, res);
      if (!user) {
        return;
      }
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Membership checkout user lookup failed", error)) {
        return res.status(500).json({ message: "Could not update membership" });
      }
      shouldCheckDemoUser = true;
    }
  }

  if (shouldCheckDemoUser && !isPublicDemoProfileId(userId)) {
    return res.status(404).json({ message: "User not found" });
  }

  if (!isPreviewMembershipCheckoutAllowed()) {
    return res.status(503).json({ message: "Membership checkout is not configured. Connect a payment provider before activating paid plans." });
  }

  const now = nowIso();
  const renewsAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

  if (db) {
    try {
      const membership = await db.membership.upsert({
        where: { userId },
        create: {
          userId,
          plan: requestedPlan,
          status: "active",
          renewsAt: new Date(renewsAt)
        },
        update: {
          plan: requestedPlan,
          status: "active",
          renewsAt: new Date(renewsAt)
        }
      });
      await db.paymentTransaction.create({
        data: {
          userId,
          membershipId: membership.id,
          provider: "preview",
          providerRef: `preview-checkout-${membership.id}-${Date.now()}`,
          purpose: "membership",
          amountMinor: 0,
          currency: "NOK",
          status: "succeeded",
          metadata: {
            plan: requestedPlan,
            preview: true
          } as Prisma.InputJsonValue
        }
      });
      return res.status(201).json({ membership: dbMembershipToShared(membership) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Membership checkout failed", error)) {
        return res.status(500).json({ message: "Could not update membership" });
      }
    }
  }

  if (!isPublicDemoProfileId(userId)) {
    return res.status(404).json({ message: "User not found" });
  }

  const membership = mutateDemoStore((store) => {
    const existing = store.memberships.find((item) => item.userId === userId);
    if (existing) {
      existing.plan = requestedPlan;
      existing.status = "active";
      existing.renewsAt = renewsAt;
      existing.updatedAt = now;
      return existing;
    }

    const created = {
      id: `membership-${userId}`,
      userId,
      plan: requestedPlan,
      status: "active" as const,
      renewsAt,
      createdAt: now,
      updatedAt: now
    };
    store.memberships.unshift(created);
    return created;
  });

  return res.status(201).json({ membership });
});

apiRouter.post("/membership/restore", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }
  if (rejectNonObjectBody(req, res)) {
    return;
  }

  const userId = authUser.userId;
  const db = getPrisma();
  let shouldCheckDemoUser = !db;
  if (db) {
    try {
      const user = await requireActiveDatabaseUser(db, userId, res);
      if (!user) {
        return;
      }
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Membership restore user lookup failed", error)) {
        return res.status(500).json({ message: "Could not restore membership" });
      }
      shouldCheckDemoUser = true;
    }
  }

  if (shouldCheckDemoUser && !isPublicDemoProfileId(userId)) {
    return res.status(404).json({ message: "User not found" });
  }

  if (!isPreviewMembershipCheckoutAllowed()) {
    return res.status(503).json({ message: "Membership restore is not configured. Connect a payment provider before restoring paid plans." });
  }

  const now = nowIso();
  const renewsAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

  if (db) {
    try {
      const existing = await db.membership.findUnique({ where: { userId } });
      const membership = await db.membership.upsert({
        where: { userId },
        create: {
          userId,
          plan: "premium",
          status: "restored",
          renewsAt: new Date(renewsAt)
        },
        update: {
          plan: existing?.plan && existing.plan !== "free" ? existing.plan : "premium",
          status: "restored",
          renewsAt: new Date(renewsAt)
        }
      });
      await db.paymentTransaction.create({
        data: {
          userId,
          membershipId: membership.id,
          provider: "preview",
          providerRef: `preview-restore-${membership.id}-${Date.now()}`,
          purpose: "membership_restore",
          amountMinor: 0,
          currency: "NOK",
          status: "succeeded",
          metadata: {
            plan: membership.plan,
            preview: true
          } as Prisma.InputJsonValue
        }
      });
      return res.json({ membership: dbMembershipToShared(membership) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Membership restore failed", error)) {
        return res.status(500).json({ message: "Could not restore membership" });
      }
    }
  }

  if (!isPublicDemoProfileId(userId)) {
    return res.status(404).json({ message: "User not found" });
  }

  const membership = mutateDemoStore((store) => {
    const existing = store.memberships.find((item) => item.userId === userId);
    if (existing) {
      existing.plan = existing.plan === "free" ? "premium" : existing.plan;
      existing.status = "restored";
      existing.renewsAt = renewsAt;
      existing.updatedAt = now;
      return existing;
    }

    const created = {
      id: `membership-${userId}`,
      userId,
      plan: "premium" as const,
      status: "restored" as const,
      renewsAt,
      createdAt: now,
      updatedAt: now
    };
    store.memberships.unshift(created);
    return created;
  });

  return res.json({ membership });
});

apiRouter.get("/profiles", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const limit = parseListLimit(req.query.limit);
  const selfProfileId = authUser?.userId ?? "u1";
  const dbProfiles = await withDatabase(async (db) => {
    const [selfUser, users] = await Promise.all([
      authUser ? db.user.findUnique({
        where: { id: authUser.userId },
        include: { profile: true, settings: true }
      }) : Promise.resolve(null),
      db.user.findMany({
        where: {
          ...publicDbUserWhere(),
          id: authUser ? { not: authUser.userId } : undefined
        },
        include: { profile: true, settings: true },
        orderBy: { createdAt: "desc" },
        take: limit
      })
    ]);
    const selfCoordinates = selfUser ? getProfileCoordinates(dbUserToSharedProfile(selfUser as Parameters<typeof dbUserToSharedProfile>[0]) as CoordinateProfile) : undefined;

    return (users as Parameters<typeof dbUserToSharedProfile>[0][])
      .map((user, index) => toRorkProfile(dbUserToSharedProfile(user), index, selfProfileId, selfCoordinates))
      .filter((profile) => profile.id !== "me");
  });

  if (dbProfiles) {
    return res.json({ profiles: dbProfiles });
  }

  const store = getDemoStore();
  const profiles = store.profiles
    .filter((profile) => !participantIdsMatch(profile.id, selfProfileId))
    .slice(0, limit)
    .map((profile, index) => toRorkProfile(profile, index, selfProfileId, getProfileCoordinates(store.profiles.find((item) => participantIdsMatch(item.id, selfProfileId)) as CoordinateProfile | undefined)));
  return res.json({ profiles });
});

apiRouter.post("/posts", async (req: Request, res: Response) => {
  if (Object.prototype.hasOwnProperty.call(req.body ?? {}, "media") && !Array.isArray(req.body?.media)) {
    return res.status(400).json({ message: "Post media must be an array of URLs" });
  }
  const invalidMediaItem = Array.isArray(req.body?.media)
    ? req.body.media.find((item: unknown) => typeof item !== "string")
    : undefined;
  if (invalidMediaItem !== undefined) {
    return res.status(400).json({ message: "Post media must be an array of URLs" });
  }
  const media = Array.isArray(req.body?.media)
    ? Array.from(new Set((req.body.media as string[]).map((item) => item.trim()).filter(Boolean)))
    : [];
  const invalidMediaUrl = media.find((item) => !isHttpUrl(item));
  if (invalidMediaUrl) {
    return res.status(400).json({ message: "Post media URLs must start with http:// or https://" });
  }
  const location = typeof req.body?.location === "string" ? req.body.location.split(",").map((part: string) => part.trim()) : [];
  const requestedTags = Array.isArray(req.body?.tags) ? req.body.tags.filter((item: unknown) => typeof item === "string") as string[] : [];
  const content = trimmedString(req.body?.content);
  if (!content && media.length === 0) {
    return res.status(400).json({ message: "Post content or media is required" });
  }
  const visibility = normalizePostVisibility(trimmedString(req.body?.visibility) || "Public");

  const contentTagKeys = new Set(Array.from(content.matchAll(/#([\p{L}\p{N}_]+)/gu)).map((match) => match[1].toLowerCase()));
  const seenRequestedTags = new Set<string>();
  const tags = requestedTags
    .map((tag) => tag.replace(/^#+/, "").trim())
    .filter(Boolean)
    .filter((tag) => {
      const key = tag.toLowerCase();
      if (contentTagKeys.has(key) || seenRequestedTags.has(key)) {
        return false;
      }
      seenRequestedTags.add(key);
      return true;
  });
  const tagSuffix = tags.length > 0 ? `\n\n${tags.map((tag) => `#${tag.replace(/^#+/, "")}`).join(" ")}` : "";
  const caption = content ? `${content}${tagSuffix}` : tagSuffix.trim();
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const requestUserId = authUser.userId;
  const db = getPrisma();

  if (db) {
    const authorId = authUser.userId;

    try {
      const user = await db.user.findFirst({
        where: { id: authorId, ...publicDbUserWhere() },
        select: { id: true, settings: { select: { preferredLanguage: true } } }
      });
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      const postLanguage = normalizeLocale(user.settings?.preferredLanguage);

      const post = await db.$transaction(async (tx) => {
        const post = await tx.post.create({
          data: {
            authorId,
            caption,
            mediaUrl: media[0],
            mediaType: media[0] ? "image" : "status",
            visibility,
            city: location[0] || null,
            country: location[1] || null,
            language: postLanguage,
            status: "PUBLISHED"
          }
        });
        if (media[0]) {
          await tx.mediaAsset.create({
            data: {
              ownerId: authorId,
              url: media[0],
              entityType: "post",
              entityId: post.id,
              purpose: "post_media",
              status: "PUBLISHED"
            }
          });
        }
        return post;
      });
      return res.status(201).json({ postId: post.id });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Legacy post creation failed", error)) {
        return res.status(500).json({ message: "Could not create post" });
      }
    }
  }

  const demoAuthorId = requestUserId;
  if (!isPublicDemoProfileId(demoAuthorId)) {
    return res.status(404).json({ message: "User not found" });
  }

  const createdPost = mutateDemoStore((store) => {
    const item = {
      id: `p-new-${Date.now()}`,
      authorId: demoAuthorId,
      caption,
      mediaUrl: media[0],
      type: media[0] ? "image" as const : "status" as const,
      visibility,
      likes: 0,
      comments: 0,
      city: location[0] || "",
      country: location[1] || "",
      language: "english" as const,
      createdAt: nowIso()
    };
    store.feedPosts.unshift(item);
    return item;
  });

  return res.status(201).json({ postId: createdPost.id });
});

apiRouter.get("/stories", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const viewerId = getOptionalViewerId(req, authUser);
  const db = getPrisma();
  if (db) {
    try {
      const stories = await db.story.findMany({
        where: {
          status: "PUBLISHED",
          expiresAt: { gt: new Date() },
          author: publicDbUserRelationWhere(),
          NOT: viewerId ? { author: { settings: { is: { blockedProfileIds: { has: normalizeLiveUserId(viewerId) } } } } } : undefined
        },
        include: {
          author: { include: { profile: true, settings: true } },
          likes: viewerId ? { where: { userId: viewerId }, select: { userId: true } } : { select: { userId: true }, take: 0 }
        },
        orderBy: { createdAt: "desc" },
        take: parseListLimit(req.query.limit)
      });

      return res.json({ data: stories.map((story) => dbStoryToShared(story, viewerId)) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Stories list failed", error)) {
        return res.status(500).json({ message: "Could not load stories" });
      }
    }
  }

  return res.json({ data: [] });
});

apiRouter.post("/stories", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const caption = trimmedString(req.body?.caption ?? req.body?.content);
  const mediaUrl = trimmedString(req.body?.mediaUrl ?? req.body?.imageUrl);
  if (!caption && !mediaUrl) {
    return res.status(400).json({ message: "Story caption or media is required" });
  }
  if (caption && isTooLong(caption, MAX_MEDIUM_TEXT_LENGTH)) {
    return res.status(400).json({ message: `Story caption must be ${MAX_MEDIUM_TEXT_LENGTH} characters or less` });
  }
  if (mediaUrl && !isHttpUrl(mediaUrl)) {
    return res.status(400).json({ message: "Story media URL must start with http:// or https://" });
  }

  const db = getPrisma();
  if (db) {
    const authorId = authUser.userId;

    try {
      const user = await db.user.findFirst({ where: { id: authorId, ...publicDbUserWhere() }, select: { id: true } });
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      const story = await db.$transaction(async (tx) => {
        const story = await tx.story.create({
          data: {
            authorId,
            caption: caption || null,
            mediaUrl: mediaUrl || null,
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            status: "PUBLISHED"
          }
        });
        if (mediaUrl) {
          await tx.mediaAsset.create({
            data: {
              ownerId: authorId,
              url: mediaUrl,
              entityType: "story",
              entityId: story.id,
              purpose: "story_media",
              status: "PUBLISHED"
            }
          });
        }
        return story;
      });

      return res.status(201).json({ storyId: story.id });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Story creation failed", error)) {
        return res.status(500).json({ message: "Could not create story" });
      }
    }
  }

  return res.status(503).json({ message: "Live story persistence is unavailable" });
});

apiRouter.get("/stories/:storyId", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const storyId = trimmedString(req.params.storyId);
  const viewerId = getOptionalViewerId(req, authUser);
  const db = getPrisma();
  if (db) {
    try {
      const story = await db.story.findFirst({
        where: {
          id: storyId,
          status: "PUBLISHED",
          expiresAt: { gt: new Date() },
          author: publicDbUserRelationWhere(),
          NOT: viewerId ? { author: { settings: { is: { blockedProfileIds: { has: normalizeLiveUserId(viewerId) } } } } } : undefined
        },
        include: {
          author: { include: { profile: true, settings: true } },
          likes: viewerId ? { where: { userId: viewerId }, select: { userId: true } } : { select: { userId: true }, take: 0 }
        }
      });

      if (!story) {
        return res.status(404).json({ message: "Story not found" });
      }

      return res.json({ data: dbStoryToShared(story, viewerId) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Story detail failed", error)) {
        return res.status(500).json({ message: "Could not load story" });
      }
    }
  }

  return res.status(404).json({ message: "Story not found" });
});

apiRouter.delete("/stories/:storyId", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const storyId = trimmedString(req.params.storyId);
  const db = getPrisma();
  if (db) {
    try {
      const story = await db.story.findUnique({ where: { id: storyId }, select: { id: true, authorId: true } });
      if (!story) {
        return res.status(404).json({ message: "Story not found" });
      }
      if (normalizeParticipantId(story.authorId) !== normalizeParticipantId(authUser.userId)) {
        return res.status(403).json({ message: "Only the story owner can delete this story" });
      }

      await db.$transaction(async (tx) => {
        const deletedAt = new Date();
        await tx.story.update({ where: { id: storyId }, data: { status: "HIDDEN" } });
        await tx.mediaAsset.updateMany({
          where: { entityType: "story", entityId: storyId },
          data: { status: "HIDDEN", deletedAt }
        });
      });
      return res.json({ data: { storyId, deleted: true } });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Story delete failed", error)) {
        return res.status(500).json({ message: "Could not delete story" });
      }
    }
  }

  return res.status(503).json({ message: "Live story deletion is unavailable" });
});

apiRouter.get("/stories/:storyId/like", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const viewerId = getOptionalViewerId(req, authUser);
  if (!viewerId) {
    return res.json({ data: { storyId: trimmedString(req.params.storyId), liked: false } });
  }

  const storyId = trimmedString(req.params.storyId);
  const db = getPrisma();
  if (db) {
    try {
      const like = await db.storyLike.findUnique({ where: { storyId_userId: { storyId, userId: viewerId } }, select: { id: true } });
      return res.json({ data: { storyId, liked: Boolean(like) } });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Story like read failed", error)) {
        return res.status(500).json({ message: "Could not load story like" });
      }
    }
  }

  return res.json({ data: { storyId, liked: false } });
});

apiRouter.post("/stories/:storyId/like", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const storyId = trimmedString(req.params.storyId);
  const actorId = authUser.userId;
  const requestedLiked = typeof req.body?.liked === "boolean" ? req.body.liked : undefined;
  const db = getPrisma();
  if (db) {
    try {
      const [story, actor] = await Promise.all([
        db.story.findFirst({ where: { id: storyId, status: "PUBLISHED", expiresAt: { gt: new Date() }, author: publicDbUserRelationWhere() }, select: { id: true, authorId: true } }),
        db.user.findFirst({ where: { id: actorId, ...publicDbUserWhere() }, select: { id: true } })
      ]);
      if (!story) {
        return res.status(404).json({ message: "Story not found" });
      }
      if (!actor) {
        return res.status(404).json({ message: "User not found" });
      }

      const existing = await db.storyLike.findUnique({ where: { storyId_userId: { storyId, userId: actorId } }, select: { id: true } });
      const nextLiked = requestedLiked ?? !existing;
      if (nextLiked && !existing) {
        await db.storyLike.create({ data: { storyId, userId: actorId } });
      }
      if (!nextLiked && existing) {
        await db.storyLike.delete({ where: { id: existing.id } });
      }

      return res.json({ data: { storyId, liked: nextLiked, actorId } });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Story like failed", error)) {
        return res.status(500).json({ message: "Could not update story like" });
      }
    }
  }

  return res.status(503).json({ message: "Live story like is unavailable" });
});

async function sendMessage(req: Request, res: Response, requireAttemptId: boolean) {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const clientMessageId = parseMessageClientId(req.body?.clientMessageId);
  if ((requireAttemptId || req.body?.clientMessageId !== undefined) && !clientMessageId) {
    return res.status(400).json({ message: "A valid message attempt ID is required" });
  }
  const senderId = normalizeLiveUserId(authUser.userId);
  const attemptId = messageAttemptId(senderId, clientMessageId);
  const recipientValue = trimmedString(req.body?.recipientId);
  const messageText = trimmedString(req.body?.text);
  if (!recipientValue) {
    return res.status(400).json({ message: "Message recipient is required" });
  }
  const requestedSharedServiceId = trimmedString(req.body?.sharedServiceId) || undefined;
  const sharedServiceName = trimmedString(req.body?.sharedServiceName) || undefined;
  const sharedServiceImage = trimmedString(req.body?.sharedServiceImage) || undefined;
  const requestedSharedEventId = trimmedString(req.body?.sharedEventId) || undefined;
  const sharedEventName = trimmedString(req.body?.sharedEventName) || undefined;
  const sharedEventImage = trimmedString(req.body?.sharedEventImage) || undefined;
  const sharedProfileId = trimmedString(req.body?.sharedProfileId) || undefined;
  const sharedProfileName = trimmedString(req.body?.sharedProfileName) || undefined;
  const sharedProfileImage = trimmedString(req.body?.sharedProfileImage) || undefined;
  const requestedSharedPostId = trimmedString(req.body?.sharedPostId) || undefined;
  const sharedPostName = trimmedString(req.body?.sharedPostName) || undefined;
  const sharedPostImage = trimmedString(req.body?.sharedPostImage) || undefined;
  const mediaUri = trimmedString(req.body?.mediaUri) || undefined;
  const sharedPreviewNames = [sharedServiceName, sharedEventName, sharedProfileName, sharedPostName].filter((item): item is string => Boolean(item));
  const sharedPreviewUrls = [sharedServiceImage, sharedEventImage, sharedProfileImage, sharedPostImage, mediaUri].filter((item): item is string => Boolean(item));
  if (isTooLong(messageText, MAX_LONG_TEXT_LENGTH)) {
    return res.status(400).json({ message: `Message text must be ${MAX_LONG_TEXT_LENGTH} characters or less` });
  }
  if (sharedPreviewNames.some((item) => isTooLong(item, MAX_SHORT_TEXT_LENGTH))) {
    return res.status(400).json({ message: `Shared preview names must be ${MAX_SHORT_TEXT_LENGTH} characters or less` });
  }
  if (sharedPreviewUrls.some((item) => isTooLong(item, MAX_LONG_TEXT_LENGTH))) {
    return res.status(400).json({ message: `Shared preview and media URLs must be ${MAX_LONG_TEXT_LENGTH} characters or less` });
  }
  const invalidSharedImageUrl = [sharedServiceImage, sharedEventImage, sharedProfileImage, sharedPostImage]
    .filter((item): item is string => Boolean(item))
    .find((item) => !isHttpUrl(item));
  if (invalidSharedImageUrl) {
    return res.status(400).json({ message: "Shared preview image URLs must start with http:// or https://" });
  }
  if (mediaUri && !isHttpUrl(mediaUri)) {
    return res.status(400).json({ message: "Message media URL must start with http:// or https://" });
  }

  const recipientId = normalizeLiveUserId(recipientValue);
  if (normalizeParticipantId(senderId) === normalizeParticipantId(recipientId)) {
    return res.status(400).json({ message: "Message recipient must be different from sender" });
  }

  const messageType = normalizeMessageType(trimmedString(req.body?.type));
  if (!messageText && !requestedSharedServiceId && !requestedSharedEventId && !sharedProfileId && !requestedSharedPostId && !mediaUri) {
    return res.status(400).json({ message: "Message text, media, shared service, shared event, shared profile or shared post is required" });
  }
  const messageBody = messageText || (mediaUri && messageType === "image" ? "Shared an image" : mediaUri && messageType === "voice" ? "Voice message" : requestedSharedPostId ? "Shared a post" : sharedProfileId ? "Shared a profile" : requestedSharedEventId ? "Shared an event" : "Shared a service");
  const db = getPrisma();
  if (isDatabaseConfigured() && !db) {
    return res.status(503).json({ message: "Message delivery is temporarily unavailable" });
  }

  if (db) {
    try {
      const sharedServiceLookupIds = requestedSharedServiceId ? getPrefixedEntityLookupIds(requestedSharedServiceId, "s") : [];
      const sharedServiceLegacyName = requestedSharedServiceId ? legacyRorkServiceProviderNamesById.get(requestedSharedServiceId) : undefined;
      const sharedEventLookupIds = requestedSharedEventId ? getPrefixedEntityLookupIds(requestedSharedEventId, "e") : [];
      const sharedPostLookupIds = requestedSharedPostId ? getFeedPostLookupIds(requestedSharedPostId) : [];
      const [sender, recipient, sharedService, sharedEvent, sharedProfile, sharedPost, senderSettings, recipientSettings] = await Promise.all([
        db.user.findFirst({ where: { id: senderId, ...publicDbUserWhere() }, select: { id: true } }),
        db.user.findFirst({ where: { id: recipientId, ...publicDbUserWhere() }, select: { id: true } }),
        requestedSharedServiceId ? db.service.findFirst({
          where: {
            status: "PUBLISHED",
            owner: publicServiceOwnerRelationWhere(),
            ...(sharedServiceLegacyName
              ? { OR: [{ id: { in: sharedServiceLookupIds } }, { name: sharedServiceLegacyName }] }
              : { id: { in: sharedServiceLookupIds } })
          },
          select: { id: true }
        }) : Promise.resolve(null),
        requestedSharedEventId ? db.event.findFirst({ where: { id: { in: sharedEventLookupIds }, status: "PUBLISHED", organizer: publicDbUserRelationWhere() }, select: { id: true } }) : Promise.resolve(null),
        sharedProfileId ? db.user.findFirst({ where: { AND: [getDbUserByUserOrProfileIdWhere(sharedProfileId), publicDbUserWhere()] }, select: { id: true } }) : Promise.resolve({ id: null }),
        requestedSharedPostId ? db.post.findFirst({
          where: {
            id: { in: sharedPostLookupIds },
            status: "PUBLISHED",
            author: publicDbUserRelationWhere(),
            AND: [dbPostVisibilityWhere(senderId), dbPostNotHiddenByViewerWhere(senderId), dbPostVisibilityWhere(recipientId), dbPostNotHiddenByViewerWhere(recipientId)]
          },
          select: { id: true }
        }) : Promise.resolve(null),
        db.userSettings.findUnique({ where: { userId: senderId }, select: { blockedProfileIds: true } }),
        db.userSettings.findUnique({ where: { userId: recipientId }, select: { blockedProfileIds: true, notifications: true } })
      ]);
      const sharedServiceId = sharedService?.id;
      const sharedEventId = sharedEvent?.id;
      const sharedPostId = sharedPost?.id;

      if (!sender) {
        return res.status(404).json({ message: "Message sender not found" });
      }

      if (!recipient) {
        return res.status(404).json({ message: "Message recipient not found" });
      }

      if (requestedSharedServiceId && !sharedService) {
        return res.status(404).json({ message: "Shared service not found" });
      }

      if (requestedSharedEventId && !sharedEvent) {
        return res.status(404).json({ message: "Shared event not found" });
      }

      if (sharedProfileId && !sharedProfile) {
        return res.status(404).json({ message: "Shared profile not found" });
      }

      if (requestedSharedPostId && !sharedPost) {
        return res.status(404).json({ message: "Shared post not found" });
      }

      if (participantListIncludes(senderSettings?.blockedProfileIds, recipientId)) {
        return res.status(403).json({ message: "You blocked this user. Unblock them before sending a message." });
      }

      if (participantListIncludes(recipientSettings?.blockedProfileIds, senderId)) {
        return res.status(403).json({ message: "This user cannot receive messages from this account." });
      }

      const { message, created } = await saveMessageAttempt(db, attemptId, {
          senderId,
          recipientId,
          text: messageBody,
          sharedServiceId,
          sharedServiceName,
          sharedServiceImage,
          sharedEventId,
          sharedEventName,
          sharedEventImage,
          sharedProfileId: sharedProfile?.id ?? undefined,
          sharedProfileName,
          sharedProfileImage,
          sharedPostId,
          sharedPostName,
          sharedPostImage,
          type: messageType,
          mediaUri,
      });
      const sharedNotificationType = sharedServiceId ? "SERVICE" : sharedEventId ? "EVENT" : sharedPostId ? "POST" : "CONNECT";
      const sharedEntityType = sharedServiceId ? "service" : sharedEventId ? "event" : sharedPostId ? "post" : "profile";
      const sharedEntityId = sharedServiceId ?? sharedEventId ?? sharedPostId ?? sharedProfile?.id ?? senderId;
      if (created) await createDatabaseNotification(db, {
        userId: recipientId,
        type: sharedNotificationType,
        entityType: sharedEntityType,
        entityId: sharedEntityId,
        title: sharedServiceId ? "Service shared" : sharedEventId ? "Event shared" : sharedPostId ? "Post shared" : sharedProfileId ? "Profile shared" : "New message",
        body: messageBody
      }).catch(() => null);
      const data = dbMessageToSharedForViewer(message, senderId, new Map([[recipientId, areReadReceiptsEnabled(recipientSettings)]]));
      return res.status(created ? 201 : 200).json({ messageId: message.id, data: { ...data, ...(clientMessageId ? { clientMessageId } : {}) } });
    } catch (error) {
      if (error instanceof MessageAttemptConflict) return res.status(409).json({ message: error.message });
      return res.status(500).json({ message: "Could not save message" });
    }
  }

  const demoStore = getDemoStore();
  const sharedServiceId = requestedSharedServiceId ? getCanonicalDemoEntityId("service", requestedSharedServiceId) : undefined;
  const sharedEventId = requestedSharedEventId ? getCanonicalDemoEntityId("event", requestedSharedEventId) : undefined;
  const sharedPostId = requestedSharedPostId ? getCanonicalDemoEntityId("post", requestedSharedPostId) : undefined;
  if (!isPublicDemoProfileId(senderId)) {
    return res.status(404).json({ message: "Message sender not found" });
  }
  if (!isPublicDemoProfileId(recipientId)) {
    return res.status(404).json({ message: "Message recipient not found" });
  }
  if (sharedServiceId && !isVisibleDemoEntityRef("service", sharedServiceId)) {
    return res.status(404).json({ message: "Shared service not found" });
  }
  if (sharedEventId && !isVisibleDemoEntityRef("event", sharedEventId)) {
    return res.status(404).json({ message: "Shared event not found" });
  }
  if (sharedProfileId && !isVisibleDemoEntityRef("profile", normalizeLiveUserId(sharedProfileId))) {
    return res.status(404).json({ message: "Shared profile not found" });
  }
  if (sharedPostId) {
    const sharedDemoPostLookupIds = getFeedPostLookupIds(sharedPostId);
    const sharedDemoPostLookupIdSet = new Set(sharedDemoPostLookupIds);
    const sharedDemoPost = demoStore.feedPosts.find((item) => sharedDemoPostLookupIdSet.has(item.id));
    if (!sharedDemoPost || !canDemoRequesterSeeFeedPost(senderId, sharedDemoPost) || !canDemoRequesterSeeFeedPost(recipientId, sharedDemoPost)) {
      return res.status(404).json({ message: "Shared post not found" });
    }
  }

  const senderPreference = demoStore.userPreferences.find((item) => participantIdsMatch(item.userId, senderId));
  const recipientPreference = demoStore.userPreferences.find((item) => participantIdsMatch(item.userId, recipientId));
  if (participantListIncludes(senderPreference?.blockedProfileIds, recipientId)) {
    return res.status(403).json({ message: "You blocked this user. Unblock them before sending a message." });
  }

  if (participantListIncludes(recipientPreference?.blockedProfileIds, senderId)) {
    return res.status(403).json({ message: "This user cannot receive messages from this account." });
  }

  const item = {
      id: attemptId,
      senderId,
      recipientId,
      text: messageBody,
      sharedServiceId,
      sharedServiceName,
      sharedServiceImage,
      sharedEventId,
      sharedEventName,
      sharedEventImage,
      sharedProfileId: sharedProfileId ? normalizeLiveUserId(sharedProfileId) : undefined,
      sharedProfileName,
      sharedProfileImage,
      sharedPostId,
      sharedPostName,
      sharedPostImage,
      createdAt: nowIso(),
      read: false,
      type: messageType,
      mediaUri
  };
  const existing = demoStore.messages.find(row => row.id === attemptId);
  if (existing) {
    try { requireSameMessageContent(existing, item); }
    catch (error) {
      if (error instanceof MessageAttemptConflict) return res.status(409).json({ message: error.message });
      throw error;
    }
    return res.status(200).json({ messageId: existing.id, data: { ...demoMessageToSharedForViewer(existing, senderId), ...(clientMessageId ? { clientMessageId } : {}) } });
  }
  const message = mutateDemoStoreAtomically(store => {
    store.messages.push(item);
    store.notifications.unshift({
    id: `n-${attemptId}`, createdAt: item.createdAt, read: false,
    type: sharedServiceId ? "service" : sharedEventId ? "event" : sharedPostId ? "post" : "connect",
    entityType: sharedServiceId ? "service" : sharedEventId ? "event" : sharedPostId ? "post" : "profile",
    entityId: sharedServiceId ?? sharedEventId ?? sharedPostId ?? (sharedProfileId ? normalizeLiveUserId(sharedProfileId) : senderId),
    title: sharedServiceId ? "Service shared" : sharedEventId ? "Event shared" : sharedPostId ? "Post shared" : sharedProfileId ? "Profile shared" : "New message",
    body: messageBody,
    userId: recipientId
    });
    return item;
  });
  res.status(201).json({ messageId: message.id, data: { ...message, ...(clientMessageId ? { clientMessageId } : {}) } });
}

apiRouter.post("/messages", requireAuth, (req: Request, res: Response) => sendMessage(req, res, false));
apiRouter.post("/messages/send", requireAuth, (req: Request, res: Response) => sendMessage(req, res, true));

apiRouter.post("/dev/cleanup-smoke", async (req: Request, res: Response) => {
  if (!requireDevelopmentRequest(res)) {
    return;
  }
  if (rejectNonObjectBody(req, res)) {
    return;
  }

  const testTextPatterns = [
    "Smoke test",
    "smoke",
    "Media contract",
    "QA ",
    "QA-",
    "API scan",
    "API comment scan",
    "comment scan",
    "API question scan",
    "API message scan",
    "Codex live metrics",
    "Should fail",
    "Automated QA",
    "Runtime QA",
    "Runtime report QA",
    "runtime check",
    "Runtime feedback QA",
    "Mobile QA report",
    "Account deletion request",
    "normalization scan",
    "Automated",
    "Where should we meet after Newroz",
    "Where can families meet this weekend",
    "Looking for a calm local place",
    "Test User",
    "New User ",
    "New User Flow",
    "Profile smoke",
    "Profile Flow",
    "Codex Remaining QA",
    "Codex Service QA",
    "Codex Profile Flow",
    "Edit Flow User",
    "Flow User",
    "Frontend Clean User",
    "Clean User",
    "Nora Baran",
    "Rojin Amedi",
    "Profile Exclude User",
    "Share Auth User",
    "Profile Scan",
    "Scan User",
    "Route Scan User",
    "Nav Scan User",
    "Hashtag Scan User",
    "Comments Scan User",
    "Settings Scan User",
    "Login Return",
    "Profile Login",
    "Delete Confirm User",
    "Logout Confirm User",
    "Delete User",
    "Logout User",
    "Saved User",
    "Fresh Profile",
    "CRUD Audit",
    "Codex Auth",
    "Codex User",
    "Codex Route QA",
    "Codex Flow",
    "CodexFlow",
    "Codex Wellness",
    "Codex Culture Night",
    "Contract",
    "Debug",
    "Playwright",
    "feedback QA",
    "backend normalization check",
    "Shared an image",
    "Voice message",
    "Hello from QA",
    "imgsmoke",
    "QA image post",
    "Looks great",
    "hellooooo",
    "A small update from Shilan:",
    "A small update from Roshna:",
    "Where can I find good Kurdish food",
    "Test Culture Night",
    "Arian Daily Wellness",
    "Daily Paid Test",
    "Test Wellness",
    "Daily wellness",
    "Want to try",
    "I found something you might like.",
    "Useful community note",
    "Premium self-care services for dates, events and everyday confidence.",
    "Temporary market",
    "Runtime comment",
    "Runtime report detail",
    "Runtime smoke",
    "Email Cleanup Probe",
    "Sunday community coffee",
    "Small community meetup",
    "Community dinner planning for this weekend with music and food",
    "Familietreff i Oslo med musikk",
    "Kveldstur i Oslo med kaffe og kurdisk musikk"
  ];
  const requestCleanupMarkers = [req.body?.marker, ...(Array.isArray(req.body?.markers) ? req.body.markers : [])]
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter((value) => value.length >= 6 && value.length <= 120);
  const requestCleanupEmails = [req.body?.email, ...(Array.isArray(req.body?.emails) ? req.body.emails : [])]
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value.includes("@") && value.length <= 254);
  const cleanupTextPatterns = [...testTextPatterns, ...requestCleanupMarkers];
  const isTestText = (value?: string | null) => {
    const normalized = value?.toLowerCase() ?? "";
    return cleanupTextPatterns.some((pattern) => normalized.includes(pattern.toLowerCase()));
  };
  const contentContainsWhere = (fields: string[]) => ({
    OR: cleanupTextPatterns.flatMap((pattern) => fields.map((field) => ({
      [field]: { contains: pattern, mode: "insensitive" as const }
    })))
  });
  const dbRemoved = await withDatabase(async (db) => {
    const testUsers = await db.user.findMany({
      where: {
        OR: [
          ...(requestCleanupEmails.length > 0 ? [{ email: { in: requestCleanupEmails } }] : []),
          ...cleanupTextPatterns.map((pattern) => ({ displayName: { contains: pattern, mode: "insensitive" as const } })),
          ...requestCleanupMarkers.map((marker) => ({ email: { contains: marker.toLowerCase() } })),
          { email: { contains: "playwright-" } },
          { email: { contains: "playwright-edit-" } },
          { email: { contains: "share-auth-" } },
          { email: { contains: "crud.audit" } },
          { email: { contains: "codex-auth-" } },
          { AND: [{ email: { startsWith: "codex" } }, { email: { endsWith: "@example.com" } }] },
          { email: { contains: "codex-smoke-" } },
          { email: { contains: "codex-user-" } },
          { email: { contains: "codex-debug-" } },
          { email: { contains: "codex-route-" } },
          { email: { contains: "codex-flow-" } },
          { email: { contains: "remaining-ui-" } },
          { email: { contains: "profile-flow-" } },
          { email: { contains: "email-cleanup-" } },
          { email: { contains: "codex-service-flow-" } },
          { email: { contains: "contract-" } },
          { email: { contains: "debug-" } },
          { AND: [{ email: { startsWith: "route-" } }, { email: { endsWith: "@example.com" } }] },
          { AND: [{ email: { startsWith: "scan-" } }, { email: { endsWith: "@example.com" } }] },
          { AND: [{ email: { startsWith: "nav-" } }, { email: { endsWith: "@example.com" } }] },
          { AND: [{ email: { startsWith: "hashtag-" } }, { email: { endsWith: "@example.com" } }] },
          { AND: [{ email: { startsWith: "comments-" } }, { email: { endsWith: "@example.com" } }] },
          { AND: [{ email: { startsWith: "flow-" } }, { email: { endsWith: "@example.com" } }] },
          { AND: [{ email: { startsWith: "settings-" } }, { email: { endsWith: "@example.com" } }] },
          { email: { contains: "browsercheck" } },
          { email: { contains: "profilecheck" } },
          { email: { contains: "api-profile-exclude-" } },
          { AND: [{ email: { startsWith: "api." } }, { email: { endsWith: "@kurdlove.test" } }] },
          { AND: [{ email: { startsWith: "new-user-" } }, { email: { endsWith: "@kurdlove.test" } }] },
          { AND: [{ email: { startsWith: "new-user-" } }, { email: { endsWith: "@example.com" } }] },
          { AND: [{ email: { startsWith: "newuser-" } }, { email: { endsWith: "@example.com" } }] },
          { AND: [{ email: { startsWith: "profile-smoke-" } }, { email: { endsWith: "@example.com" } }] },
          { AND: [{ email: { startsWith: "security-" } }, { email: { endsWith: "@example.com" } }] },
          { AND: [{ email: { startsWith: "validation-" } }, { email: { endsWith: "@example.com" } }] },
          { email: { contains: "smoke-register-" } },
          { email: { contains: "qa-onboarding-" } },
          { AND: [{ email: { contains: "qa-" } }, { email: { endsWith: "@example.com" } }] },
          { email: { contains: "automated-qa-" } },
          { email: { contains: "member-test-" } },
          { AND: [{ email: { contains: "member-" } }, { email: { endsWith: "@kurdlove.local" } }] }
        ]
      },
      select: { id: true }
    });
    const testUserIds = testUsers.map((user) => user.id);

    if (testUserIds.length > 0) {
      const testQuestions = await db.question.findMany({ where: { authorId: { in: testUserIds } }, select: { id: true } });
      const testPosts = await db.post.findMany({ where: { authorId: { in: testUserIds } }, select: { id: true } });
      const testServices = await db.service.findMany({ where: { ownerId: { in: testUserIds } }, select: { id: true, providerId: true } });
      const testEvents = await db.event.findMany({ where: { organizerId: { in: testUserIds } }, select: { id: true } });
      const testPostIds = testPosts.map((post) => post.id);
      const testServiceIds = testServices.map((service) => service.id);
      const testServiceProviderIds = testServices.map((service) => service.providerId).filter((id): id is string => Boolean(id));
      await db.postCommentLike.deleteMany({ where: { OR: [{ userId: { in: testUserIds } }, { comment: { postId: { in: testPostIds } } }] } });
      await Promise.all([
        db.postLike.deleteMany({ where: { OR: [{ userId: { in: testUserIds } }, { postId: { in: testPostIds } }] } }),
        db.postComment.deleteMany({ where: { OR: [{ authorId: { in: testUserIds } }, { postId: { in: testPostIds } }] } })
      ]);
      await db.serviceReview.deleteMany({ where: { OR: [{ authorId: { in: testUserIds } }, { serviceId: { in: testServiceIds } }] } });
      await Promise.all([
        db.mediaAsset.deleteMany({ where: { OR: [{ ownerId: { in: testUserIds } }, { entityType: "service", entityId: { in: testServiceIds } }] } }),
        db.profile.deleteMany({ where: { userId: { in: testUserIds } } }),
        db.userSettings.deleteMany({ where: { userId: { in: testUserIds } } }),
        db.membership.deleteMany({ where: { userId: { in: testUserIds } } }),
        db.messageRequest.deleteMany({ where: { OR: [{ userId: { in: testUserIds } }, { recipientId: { in: testUserIds } }] } }),
        db.message.deleteMany({ where: { OR: [{ senderId: { in: testUserIds } }, { recipientId: { in: testUserIds } }] } }),
        db.profileConnection.deleteMany({ where: { OR: [{ actorId: { in: testUserIds } }, { targetId: { in: testUserIds } }] } }),
        db.profileFollow.deleteMany({ where: { OR: [{ followerId: { in: testUserIds } }, { followingId: { in: testUserIds } }] } }),
        db.notification.deleteMany({ where: { userId: { in: testUserIds } } }),
        db.report.deleteMany({ where: { reporterId: { in: testUserIds } } }),
        db.savedItem.deleteMany({ where: { OR: [
          { userId: { in: testUserIds } },
          { entityType: "POST", entityId: { in: testPosts.map((post) => post.id) } },
          { entityType: "QUESTION", entityId: { in: testQuestions.map((question) => question.id) } },
          { entityType: "SERVICE", entityId: { in: testServiceIds } },
          { entityType: "EVENT", entityId: { in: testEvents.map((event) => event.id) } }
        ] } }),
        db.eventAttendee.deleteMany({ where: { OR: [{ userId: { in: testUserIds } }, { eventId: { in: testEvents.map((event) => event.id) } }] } }),
        db.post.deleteMany({ where: { authorId: { in: testUserIds } } }),
        db.answer.deleteMany({ where: { OR: [{ authorId: { in: testUserIds } }, { questionId: { in: testQuestions.map((question) => question.id) } }] } }),
        db.question.deleteMany({ where: { authorId: { in: testUserIds } } }),
        db.serviceProvider.deleteMany({ where: { OR: [{ ownerId: { in: testUserIds } }, { id: { in: testServiceProviderIds } }] } }),
        db.service.deleteMany({ where: { ownerId: { in: testUserIds } } }),
        db.event.deleteMany({ where: { organizerId: { in: testUserIds } } })
      ]);
    }

    const servicesByContent = await db.service.findMany({
      where: contentContainsWhere(["name", "description"]),
      select: { id: true, name: true, description: true }
    }).then((items) => items.filter((item) => isTestText(item.name) || isTestText(item.description)));
    const serviceIdsByContent = servicesByContent.map((service) => service.id);
    const serviceProvidersByContent = await db.serviceProvider.findMany({
      where: contentContainsWhere(["businessName", "bio"]),
      select: { id: true, businessName: true, bio: true }
    }).then((items) => items.filter((item) => isTestText(item.businessName) || isTestText(item.bio)));
    const serviceProviderIdsByContent = serviceProvidersByContent.map((provider) => provider.id);
    const postsByContent = await db.post.findMany({
      where: contentContainsWhere(["caption"]),
      select: { id: true, caption: true }
    }).then((items) => items.filter((item) => isTestText(item.caption)));
    const postIdsByContent = postsByContent.map((post) => post.id);
    const storiesByContent = await db.story.findMany({
      where: contentContainsWhere(["caption"]),
      select: { id: true, caption: true }
    }).then((items) => items.filter((item) => isTestText(item.caption)));
    const storyIdsByContent = storiesByContent.map((story) => story.id);
    const questionsByContent = await db.question.findMany({
      where: contentContainsWhere(["title", "body"]),
      select: { id: true, title: true, body: true }
    }).then((items) => items.filter((item) => isTestText(item.title) || isTestText(item.body)));
    const questionIdsByContent = questionsByContent.map((question) => question.id);
    const eventsByContent = await db.event.findMany({
      where: contentContainsWhere(["title", "description"]),
      select: { id: true, title: true, description: true }
    }).then((items) => items.filter((item) => isTestText(item.title) || isTestText(item.description)));
    const eventIdsByContent = eventsByContent.map((event) => event.id);
    const postCommentsByContent = await db.postComment.findMany({
      where: contentContainsWhere(["body"]),
      select: { id: true, body: true }
    }).then((items) => items.filter((item) => isTestText(item.body)));
    const postCommentIdsByContent = postCommentsByContent.map((comment) => comment.id);
    const answersByContent = await db.answer.findMany({
      where: contentContainsWhere(["body"]),
      select: { id: true, body: true }
    }).then((items) => items.filter((item) => isTestText(item.body)));
    const answerIdsByContent = answersByContent.map((answer) => answer.id);
    const serviceReviewsByContent = await db.serviceReview.findMany({
      where: contentContainsWhere(["body"]),
      select: { id: true, body: true }
    }).then((items) => items.filter((item) => isTestText(item.body)));
    const serviceReviewIdsByContent = serviceReviewsByContent.map((review) => review.id);
    const notificationsByContent = await db.notification.findMany({
      where: {
        OR: [
          ...contentContainsWhere(["title", "body"]).OR,
          { title: "Follow saved" },
          { title: "Connection started", entityType: null }
        ]
      },
      select: { id: true, title: true, body: true, entityType: true }
    }).then((items) => items.filter((item) => (
      isTestText(item.title)
      || isTestText(item.body)
      || item.title === "Follow saved"
      || (item.title === "Connection started" && !item.entityType)
    )));
    const notificationIdsByContent = notificationsByContent.map((notification) => notification.id);
    const reportsByContent = await db.report.findMany({
      where: contentContainsWhere(["reason"]),
      select: { id: true, reason: true }
    }).then((items) => items.filter((item) => isTestText(item.reason)));
    const reportIdsByContent = reportsByContent.map((report) => report.id);
    const messagesByContent = await db.message.findMany({
      where: contentContainsWhere(["text"]),
      select: { id: true, text: true }
    }).then((items) => items.filter((item) => isTestText(item.text)));
    const messageIdsByContent = messagesByContent.map((message) => message.id);
    const messageRequestsByContent = await db.messageRequest.findMany({
      where: contentContainsWhere(["name", "message"]),
      select: { id: true, name: true, message: true }
    }).then((items) => items.filter((item) => isTestText(item.name) || isTestText(item.message)));
    const messageRequestIdsByContent = messageRequestsByContent.map((request) => request.id);
    const seedMembershipBeforeCleanup = await db.membership.findUnique({
      where: { userId: "u1" },
      select: { plan: true, status: true, renewsAt: true }
    });
    const seedMembershipNeedsReset = Boolean(
      !seedMembershipBeforeCleanup
      || (
        seedMembershipBeforeCleanup.plan !== "free"
        || seedMembershipBeforeCleanup.status !== "inactive"
        || seedMembershipBeforeCleanup.renewsAt
      )
    );
    const seedSettingsBeforeCleanup = await db.userSettings.findUnique({
      where: { userId: "u1" },
      select: {
        preferredLanguage: true,
        city: true,
        notificationsOn: true,
        notifications: true,
        profileVisibility: true,
        ageRange: true,
        distance: true,
        genderPreference: true,
        intent: true,
        region: true,
        verifiedOnly: true,
        onlineOnly: true,
        withPhotosOnly: true,
        hiddenProfileIds: true,
        blockedProfileIds: true
      }
    });
    const seedSettingsNeedsReset = Boolean(
      !seedSettingsBeforeCleanup
      || seedSettingsBeforeCleanup.preferredLanguage !== "English"
      || seedSettingsBeforeCleanup.city !== "Oslo, Norway"
      || seedSettingsBeforeCleanup.notificationsOn !== true
      || JSON.stringify(normalizeNotifications(seedSettingsBeforeCleanup.notifications)) !== JSON.stringify(defaultUserNotifications)
      || seedSettingsBeforeCleanup.profileVisibility !== "everyone"
      || seedSettingsBeforeCleanup.ageRange !== "24-34"
      || seedSettingsBeforeCleanup.distance !== "Worldwide"
      || seedSettingsBeforeCleanup.genderPreference !== "Everyone"
      || seedSettingsBeforeCleanup.intent !== "Any"
      || seedSettingsBeforeCleanup.region !== "All"
      || seedSettingsBeforeCleanup.verifiedOnly !== false
      || seedSettingsBeforeCleanup.onlineOnly !== false
      || seedSettingsBeforeCleanup.withPhotosOnly !== true
      || seedSettingsBeforeCleanup.hiddenProfileIds.length > 0
      || seedSettingsBeforeCleanup.blockedProfileIds.length > 0
    );
    const seedNotificationsBeforeCleanup = await db.notification.findMany({
      where: { userId: "u1" },
      select: { id: true, type: true, entityType: true, entityId: true, title: true, body: true, isRead: true }
    });
    const expectedSeedNotifications = initialNotifications.map((notification) => ({
      id: notification.id,
      type: toDbNotificationType(notification.type),
      entityType: notification.entityType,
      entityId: notification.entityId,
      title: notification.title,
      body: notification.body,
      isRead: Boolean(notification.read)
    }));
    const seedNotificationsNeedReset = JSON.stringify(seedNotificationsBeforeCleanup.sort((left, right) => left.id.localeCompare(right.id))) !== JSON.stringify(expectedSeedNotifications.sort((left, right) => left.id.localeCompare(right.id)));
    const seedSavedItemsBeforeCleanup = await db.savedItem.findMany({
      where: { userId: "u1" },
      select: { id: true, entityType: true, entityId: true }
    });
    const expectedSeedSavedItems = initialSavedItems.map((item) => ({
      id: item.id,
      entityType: toDbSavedItemType(item.entityType) ?? "POST",
      entityId: item.entityId
    }));
    const seedSavedItemsNeedReset = JSON.stringify(seedSavedItemsBeforeCleanup.sort((left, right) => left.id.localeCompare(right.id))) !== JSON.stringify(expectedSeedSavedItems.sort((left, right) => left.id.localeCompare(right.id)));
    const seedMessageRequestIds = initialMessageRequests.map((request) => request.id);
    const seedMessageRequestsBeforeCleanup = await db.messageRequest.findMany({
      where: { id: { in: seedMessageRequestIds } },
      select: { id: true, userId: true, recipientId: true, name: true, avatar: true, message: true, status: true }
    });
    const expectedSeedMessageRequests = initialMessageRequests.map((request) => ({
      id: request.id,
      userId: request.userId,
      recipientId: request.recipientId,
      name: request.name,
      avatar: request.avatar,
      message: request.message,
      status: request.status
    }));
    const seedMessageRequestsNeedReset = JSON.stringify(seedMessageRequestsBeforeCleanup.sort((left, right) => left.id.localeCompare(right.id))) !== JSON.stringify(expectedSeedMessageRequests.sort((left, right) => left.id.localeCompare(right.id)));
    const seedRequestMessageWhere = initialMessageRequests.map((request) => ({
      senderId: request.userId,
      recipientId: request.recipientId,
      text: request.message
    }));
    const seedRequestMessagesBeforeCleanup = seedRequestMessageWhere.length > 0
      ? await db.message.count({ where: { OR: seedRequestMessageWhere } })
      : 0;
    const seedLiveMessageIds = initialMessages.map((message) => message.id);
    const seedProfileIds = initialProfiles.map((profile) => profile.id);
    const seedPeerIds = seedProfileIds.filter((id) => id !== "u1");
    const seedConversationWhere = seedPeerIds.length > 0
      ? [
        { senderId: "u1", recipientId: { in: seedPeerIds } },
        { senderId: { in: seedPeerIds }, recipientId: "u1" }
      ]
      : [];
    const seedLiveMessageResetWhere = {
      OR: [
        { id: { in: seedLiveMessageIds } },
        ...seedConversationWhere,
        ...seedRequestMessageWhere
      ]
    };
    const seedMessagesBeforeCleanup = await db.message.findMany({
      where: seedLiveMessageResetWhere,
      select: {
        id: true,
        senderId: true,
        recipientId: true,
        text: true,
        sharedServiceId: true,
        sharedServiceName: true,
        sharedServiceImage: true,
        sharedEventId: true,
        sharedEventName: true,
        sharedEventImage: true,
        sharedProfileId: true,
        sharedProfileName: true,
        sharedProfileImage: true,
        sharedPostId: true,
        sharedPostName: true,
        sharedPostImage: true,
        type: true,
        isRead: true
      }
    });
    const expectedSeedMessages = initialMessages.map((message) => ({
      id: message.id,
      senderId: message.senderId,
      recipientId: message.recipientId,
      text: message.text,
      sharedServiceId: message.sharedServiceId ?? null,
      sharedServiceName: message.sharedServiceName ?? null,
      sharedServiceImage: message.sharedServiceImage ?? null,
      sharedEventId: message.sharedEventId ?? null,
      sharedEventName: message.sharedEventName ?? null,
      sharedEventImage: message.sharedEventImage ?? null,
      sharedProfileId: message.sharedProfileId ?? null,
      sharedProfileName: message.sharedProfileName ?? null,
      sharedProfileImage: message.sharedProfileImage ?? null,
      sharedPostId: message.sharedPostId ?? null,
      sharedPostName: message.sharedPostName ?? null,
      sharedPostImage: message.sharedPostImage ?? null,
      type: message.type,
      isRead: Boolean(message.read)
    }));
    const seedMessagesNeedReset = JSON.stringify(seedMessagesBeforeCleanup.sort((left, right) => left.id.localeCompare(right.id))) !== JSON.stringify(expectedSeedMessages.sort((left, right) => left.id.localeCompare(right.id)));
    const seedEventIds = initialEvents.map((event) => event.id);
    const seedEventAttendeesBeforeCleanup = await db.eventAttendee.count({
      where: { userId: "u1", eventId: { in: seedEventIds } }
    });
    const expectedSeedEvents = initialEvents.map((event, index) => ({
      id: event.id,
      organizerId: event.organizerId ?? "u1",
      title: event.title,
      description: event.description,
      category: event.category,
      city: event.city,
      country: event.country,
      language: event.language,
      coverImageUrl: event.coverImage,
      startsAt: new Date(event.startsAt ?? getApiFutureEventStartsAt(14 + index * 7, index % 2 === 0 ? 17 : 18)).toISOString(),
      status: sharedStatusToDb(event.status)
    }));
    const seedEventsBeforeCleanup = await db.event.findMany({
      where: { id: { in: seedEventIds } },
      select: {
        id: true,
        organizerId: true,
        title: true,
        description: true,
        category: true,
        city: true,
        country: true,
        language: true,
        coverImageUrl: true,
        startsAt: true,
        status: true
      }
    });
    const seedEventsBeforeComparable = seedEventsBeforeCleanup.map((event) => ({
      ...event,
      startsAt: event.startsAt.toISOString()
    }));
    const seedEventsNeedReset = JSON.stringify(seedEventsBeforeComparable.sort((left, right) => left.id.localeCompare(right.id))) !== JSON.stringify(expectedSeedEvents.sort((left, right) => left.id.localeCompare(right.id)));
    const seedPostIds = initialFeedPosts.map((post) => post.id);
    const seedPostLikesBeforeCleanup = await db.postLike.count({
      where: { userId: "u1", postId: { in: seedPostIds } }
    });
    const seedProfileFollowsBeforeCleanup = await db.profileFollow.count({
      where: { OR: [{ followerId: "u1" }, { followingId: "u1" }] }
    });
    const seedProfileConnectionsBeforeCleanup = await db.profileConnection.count({
      where: { OR: [{ actorId: "u1" }, { targetId: "u1" }] }
    });
    const expectedSeedProfiles = initialProfiles.map((profile) => ({
      id: profile.id,
      email: getSeedEmail(profile.id),
      displayName: profile.name,
      role: sharedRoleToDbRole(profile.role),
      bio: profile.bio,
      age: null,
      aboutMe: null,
      avatarUrl: profile.avatar,
      city: profile.city,
      country: profile.country,
      origin: profile.origin,
      hometown: null,
      gender: null,
      occupation: profile.occupation ?? null,
      education: profile.education ?? null,
      interests: profile.interests,
      photos: profile.photos ?? [],
      isVerified: Boolean(profile.verified)
    }));
    const seedProfilesBeforeCleanup = await db.user.findMany({
      where: { id: { in: expectedSeedProfiles.map((profile) => profile.id) } },
      select: {
        id: true,
        email: true,
        displayName: true,
        role: true,
        profile: {
          select: {
            bio: true,
            age: true,
            aboutMe: true,
            avatarUrl: true,
            city: true,
            country: true,
            origin: true,
            hometown: true,
            gender: true,
            occupation: true,
            education: true,
            interests: true,
            photos: true,
            isVerified: true
          }
        }
      }
    });
    const seedProfilesBeforeComparable = seedProfilesBeforeCleanup.map((user) => ({
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      bio: user.profile?.bio ?? null,
      age: user.profile?.age ?? null,
      aboutMe: user.profile?.aboutMe ?? null,
      avatarUrl: user.profile?.avatarUrl ?? null,
      city: user.profile?.city ?? null,
      country: user.profile?.country ?? null,
      origin: user.profile?.origin ?? null,
      hometown: user.profile?.hometown ?? null,
      gender: user.profile?.gender ?? null,
      occupation: user.profile?.occupation ?? null,
      education: user.profile?.education ?? null,
      interests: user.profile?.interests ?? [],
      photos: user.profile?.photos ?? [],
      isVerified: Boolean(user.profile?.isVerified)
    }));
    const seedProfilesNeedReset = JSON.stringify(seedProfilesBeforeComparable.sort((left, right) => left.id.localeCompare(right.id))) !== JSON.stringify(expectedSeedProfiles.sort((left, right) => left.id.localeCompare(right.id)));
    const seedServiceIds = initialServices.map((service) => service.id);
    const seedServiceReviewsBeforeCleanup = await db.serviceReview.findMany({
      where: { serviceId: { in: seedServiceIds } },
      select: { id: true, serviceId: true, authorId: true, rating: true, body: true, status: true }
    });
    const expectedSeedServiceReviews = initialServiceReviews.map((review) => ({
      id: review.id,
      serviceId: review.serviceId,
      authorId: review.authorId,
      rating: review.rating,
      body: review.body,
      status: sharedStatusToDb(review.status)
    }));
    const seedServiceReviewsNeedReset = JSON.stringify(seedServiceReviewsBeforeCleanup.sort((left, right) => left.id.localeCompare(right.id))) !== JSON.stringify(expectedSeedServiceReviews.sort((left, right) => left.id.localeCompare(right.id)));
    const postCommentLikes = await db.postCommentLike.deleteMany({
      where: {
        OR: [
          { comment: { postId: { in: postIdsByContent } } },
          { commentId: { in: postCommentIdsByContent } }
        ]
      }
    });
    const [postLikes, postComments, answers, eventAttendees, serviceReviews, savedItems, mediaAssets] = await Promise.all([
      db.postLike.deleteMany({ where: { postId: { in: postIdsByContent } } }),
      db.postComment.deleteMany({
        where: {
          OR: [
            { postId: { in: postIdsByContent } },
            { id: { in: postCommentIdsByContent } }
          ]
        }
      }),
      db.answer.deleteMany({
        where: {
          OR: [
            { questionId: { in: questionIdsByContent } },
            { id: { in: answerIdsByContent } }
          ]
        }
      }),
      db.eventAttendee.deleteMany({ where: { eventId: { in: eventIdsByContent } } }),
      db.serviceReview.deleteMany({
        where: {
          OR: [
            { id: { in: serviceReviewIdsByContent } },
            { serviceId: { in: serviceIdsByContent } }
          ]
        }
      }),
      db.savedItem.deleteMany({
        where: {
          OR: [
            { entityType: "POST", entityId: { in: postIdsByContent } },
            { entityType: "QUESTION", entityId: { in: questionIdsByContent } },
            { entityType: "SERVICE", entityId: { in: serviceIdsByContent } },
            { entityType: "EVENT", entityId: { in: eventIdsByContent } }
          ]
        }
      }),
      db.mediaAsset.deleteMany({
        where: {
          OR: [
            { entityType: "post", entityId: { in: postIdsByContent } },
            { entityType: "service", entityId: { in: serviceIdsByContent } },
            { entityType: "story", entityId: { in: storyIdsByContent } },
            { entityType: "event", entityId: { in: eventIdsByContent } },
            { url: { contains: "smoke", mode: "insensitive" } }
          ]
        }
      })
    ]);

    const [posts, notifications, reports, services, serviceProviders, messages, messageRequests, questions, events, users] = await Promise.all([
      db.post.deleteMany({
        where: { id: { in: postIdsByContent } }
      }),
      db.story.deleteMany({
        where: { id: { in: storyIdsByContent } }
      }),
      db.notification.deleteMany({
        where: { id: { in: notificationIdsByContent } }
      }),
      db.report.deleteMany({
        where: { id: { in: reportIdsByContent } }
      }),
      db.service.deleteMany({
        where: {
          id: { in: serviceIdsByContent }
        }
      }),
      db.serviceProvider.deleteMany({
        where: { id: { in: serviceProviderIdsByContent } }
      }),
      db.message.deleteMany({
        where: { id: { in: messageIdsByContent } }
      }),
      db.messageRequest.deleteMany({
        where: { id: { in: messageRequestIdsByContent } }
      }),
      db.question.deleteMany({
        where: { id: { in: questionIdsByContent } }
      }),
      db.event.deleteMany({
        where: { id: { in: eventIdsByContent } }
      }),
      db.user.deleteMany({ where: { id: { in: testUserIds } } })
    ]);

    await Promise.all([
      db.membership.upsert({
        where: { userId: "u1" },
        create: {
          id: initialMemberships[0]?.id ?? "membership-u1",
          userId: "u1",
          plan: "free",
          status: "inactive",
          renewsAt: null
        },
        update: { plan: "free", status: "inactive", renewsAt: null }
      }),
      db.userSettings.upsert({
        where: { userId: "u1" },
        create: {
          userId: "u1",
          preferredLanguage: "English",
          secondaryLanguages: [],
          city: "Oslo, Norway",
          notificationsOn: true,
          notifications: defaultUserNotifications,
          profileVisibility: "everyone",
          ageRange: "24-34",
          distance: "Worldwide",
          genderPreference: "Everyone",
          intent: "Any",
          region: "All",
          verifiedOnly: false,
          onlineOnly: false,
          withPhotosOnly: true,
          hiddenProfileIds: [],
          blockedProfileIds: []
        },
        update: {
          preferredLanguage: "English",
          secondaryLanguages: [],
          city: "Oslo, Norway",
          country: null,
          notificationsOn: true,
          notifications: defaultUserNotifications,
          profileVisibility: "everyone",
          ageRange: "24-34",
          distance: "Worldwide",
          genderPreference: "Everyone",
          intent: "Any",
          region: "All",
          verifiedOnly: false,
          onlineOnly: false,
          withPhotosOnly: true,
          hiddenProfileIds: [],
          blockedProfileIds: []
        }
      }),
      db.notification.deleteMany({ where: { userId: "u1" } }).then(async () => db.notification.createMany({
        data: initialNotifications.map((notification) => ({
          id: notification.id,
          userId: notification.userId,
          type: toDbNotificationType(notification.type),
          entityType: notification.entityType,
          entityId: notification.entityId,
          title: notification.title,
          body: notification.body,
          isRead: Boolean(notification.read),
          createdAt: new Date(notification.createdAt)
        }))
      })),
      db.savedItem.deleteMany({ where: { userId: "u1" } }).then(async () => db.savedItem.createMany({
        data: initialSavedItems.map((item) => ({
          id: item.id,
          userId: item.userId,
          entityType: toDbSavedItemType(item.entityType) ?? "POST",
          entityId: item.entityId,
          createdAt: new Date(item.createdAt)
        }))
      })),
      db.message.deleteMany({ where: seedLiveMessageResetWhere }).then(async () => {
        for (const message of initialMessages) {
          const [participantAId, participantBId] = getConversationParticipantIds(message.senderId, message.recipientId);
          const conversation = await db.conversation.upsert({
            where: { participantAId_participantBId: { participantAId, participantBId } },
            update: {
              status: "active",
              lastMessageAt: new Date(message.createdAt)
            },
            create: {
              participantAId,
              participantBId,
              status: "active",
              lastMessageAt: new Date(message.createdAt)
            }
          });

          await db.message.create({
            data: {
              id: message.id,
              conversationId: conversation.id,
              senderId: message.senderId,
              recipientId: message.recipientId,
              text: message.text,
              sharedServiceId: message.sharedServiceId,
              sharedServiceName: message.sharedServiceName,
              sharedServiceImage: message.sharedServiceImage,
              sharedEventId: message.sharedEventId,
              sharedEventName: message.sharedEventName,
              sharedEventImage: message.sharedEventImage,
              sharedProfileId: message.sharedProfileId,
              sharedProfileName: message.sharedProfileName,
              sharedProfileImage: message.sharedProfileImage,
              sharedPostId: message.sharedPostId,
              sharedPostName: message.sharedPostName,
              sharedPostImage: message.sharedPostImage,
              type: message.type,
              isRead: Boolean(message.read),
              createdAt: new Date(message.createdAt)
            }
          });
        }
      }),
      db.messageRequest.deleteMany({ where: { id: { in: seedMessageRequestIds } } }).then(async () => db.messageRequest.createMany({
        data: initialMessageRequests.map((request) => ({
          id: request.id,
          userId: request.userId,
          recipientId: request.recipientId,
          name: request.name,
          avatar: request.avatar,
          message: request.message,
          status: request.status,
          createdAt: new Date(request.createdAt)
        }))
      })),
      db.eventAttendee.deleteMany({ where: { userId: "u1", eventId: { in: seedEventIds } } }).then(async () => {
        const seedEventAttendees = initialEvents
          .filter((event) => (event.organizerId ?? "u1") !== "u1")
          .map((event) => ({ eventId: event.id, userId: "u1", status: "going" as const }));

        if (seedEventAttendees.length === 0) {
          return { count: 0 };
        }

        return await db.eventAttendee.createMany({
          data: seedEventAttendees,
          skipDuplicates: true,
        });
      }),
      db.postLike.deleteMany({ where: { userId: "u1", postId: { in: seedPostIds } } }),
      db.profileFollow.deleteMany({ where: { OR: [{ followerId: "u1" }, { followingId: "u1" }] } }),
      db.profileConnection.deleteMany({ where: { OR: [{ actorId: "u1" }, { targetId: "u1" }] } }),
      Promise.all(initialProfiles.map((profile) => db.user.upsert({
        where: { id: profile.id },
        update: {
          email: getSeedEmail(profile.id),
          passwordHash: hashPassword("password123"),
          displayName: profile.name,
          role: sharedRoleToDbRole(profile.role),
          accountStatus: "ACTIVE",
          deletedAt: null,
          profile: {
            upsert: {
              create: {
                bio: profile.bio,
                age: null,
                aboutMe: null,
                avatarUrl: profile.avatar,
                city: profile.city,
                country: profile.country,
                origin: profile.origin,
                hometown: null,
                gender: null,
                occupation: profile.occupation,
                education: profile.education,
                interests: profile.interests,
                photos: profile.photos ?? [],
                kurdishCulture: toPrismaJsonRecord((profile as { kurdishCulture?: unknown }).kurdishCulture),
                dating: toPrismaJsonRecord((profile as { dating?: unknown }).dating),
                isVerified: Boolean(profile.verified)
              },
              update: {
                bio: profile.bio,
                age: null,
                aboutMe: null,
                avatarUrl: profile.avatar,
                city: profile.city,
                country: profile.country,
                origin: profile.origin,
                hometown: null,
                gender: null,
                occupation: profile.occupation,
                education: profile.education,
                interests: profile.interests,
                photos: profile.photos ?? [],
                kurdishCulture: toPrismaJsonRecord((profile as { kurdishCulture?: unknown }).kurdishCulture),
                dating: toPrismaJsonRecord((profile as { dating?: unknown }).dating),
                isVerified: Boolean(profile.verified)
              }
            }
          }
        },
        create: {
          id: profile.id,
          email: getSeedEmail(profile.id),
          passwordHash: hashPassword("password123"),
          displayName: profile.name,
          role: sharedRoleToDbRole(profile.role),
          accountStatus: "ACTIVE",
          deletedAt: null,
          profile: {
            create: {
              bio: profile.bio,
              avatarUrl: profile.avatar,
              city: profile.city,
              country: profile.country,
              origin: profile.origin,
              occupation: profile.occupation,
              education: profile.education,
              interests: profile.interests,
              photos: profile.photos ?? [],
              kurdishCulture: toPrismaJsonRecord((profile as { kurdishCulture?: unknown }).kurdishCulture),
              dating: toPrismaJsonRecord((profile as { dating?: unknown }).dating),
              isVerified: Boolean(profile.verified)
            }
          }
        }
      }))).then(async () => {
        await Promise.all(initialEvents.map((event, index) => {
          const startsAt = new Date(event.startsAt ?? getApiFutureEventStartsAt(14 + index * 7, index % 2 === 0 ? 17 : 18));
          return db.event.upsert({
            where: { id: event.id },
            update: {
              organizerId: event.organizerId ?? "u1",
              title: event.title,
              description: event.description,
              category: event.category,
              city: event.city,
              country: event.country,
              language: event.language,
              coverImageUrl: event.coverImage,
              startsAt,
              status: sharedStatusToDb(event.status)
            },
            create: {
              id: event.id,
              organizerId: event.organizerId ?? "u1",
              title: event.title,
              description: event.description,
              category: event.category,
              city: event.city,
              country: event.country,
              language: event.language,
              coverImageUrl: event.coverImage,
              startsAt,
              status: sharedStatusToDb(event.status)
            }
          });
        }));

        await Promise.all(initialServices.map((service) => {
          const serviceData = {
            ownerId: service.ownerId ?? "u1",
            name: service.name,
            category: service.category,
            description: service.description,
            city: service.city,
            country: service.country,
            language: service.language,
            profileImageUrl: service.profileImageUrl,
            coverImageUrl: service.coverImageUrl,
            galleryImageUrls: service.galleryImageUrls ?? [],
            servicesOffered: service.servicesOffered ?? undefined,
            tags: service.tags ?? [],
            subcategories: service.subcategories ?? [],
            priceIndication: service.priceIndication,
            listingPeriod: service.listingPeriod,
            isVerified: Boolean(service.verified),
            status: sharedStatusToDb(service.status)
          };

          return db.service.upsert({
            where: { id: service.id },
            update: serviceData,
            create: {
              id: service.id,
              ...serviceData
            }
          });
        }));
      }),
      db.serviceReview.deleteMany({ where: { serviceId: { in: seedServiceIds } } }).then(async () => db.serviceReview.createMany({
        data: initialServiceReviews.map((review) => ({
          id: review.id,
          serviceId: review.serviceId,
          authorId: review.authorId,
          rating: review.rating,
          body: review.body,
          status: sharedStatusToDb(review.status),
          createdAt: new Date(review.createdAt)
        }))
      }))
    ]);

    return {
      feedPosts: posts.count,
      postLikes: postLikes.count,
      postCommentLikes: postCommentLikes.count,
      postComments: postComments.count,
      answers: answers.count,
      eventAttendees: eventAttendees.count,
      notifications: notifications.count,
      reports: reports.count,
      serviceReviews: serviceReviews.count,
      savedItems: savedItems.count,
      mediaAssets: mediaAssets.count,
      services: services.count,
      serviceProviders: serviceProviders.count,
      messages: messages.count,
      messageRequests: messageRequests.count,
      questions: questions.count,
      events: events.count,
      users: users.count,
      membershipResets: seedMembershipNeedsReset ? 1 : 0,
      settingsResets: seedSettingsNeedsReset ? 1 : 0,
      notificationResets: seedNotificationsNeedReset ? 1 : 0,
      savedItemResets: seedSavedItemsNeedReset ? 1 : 0,
      messageRequestResets: seedMessageRequestsNeedReset ? 1 : 0,
      requestMessageResets: seedRequestMessagesBeforeCleanup,
      liveMessageResets: seedMessagesNeedReset ? 1 : 0,
      eventRsvpResets: seedEventAttendeesBeforeCleanup,
      seedEventResets: seedEventsNeedReset ? 1 : 0,
      postLikeResets: seedPostLikesBeforeCleanup,
      profileResets: seedProfilesNeedReset ? 1 : 0,
      profileFollowResets: seedProfileFollowsBeforeCleanup,
      profileConnectionResets: seedProfileConnectionsBeforeCleanup,
      serviceReviewResets: seedServiceReviewsNeedReset ? 1 : 0
    };
  });

  const removed = mutateDemoStore((store) => {
    const beforeMessages = store.messages.length;
    const beforeMessageRequests = store.messageRequests.length;
    const beforeFeedPosts = store.feedPosts.length;
    const beforeNotifications = store.notifications.length;
    const beforeSavedItems = store.savedItems.length;
    const beforePostComments = store.postComments.length;
    const beforeReports = store.reports.length;
    const beforeProfiles = store.profiles.length;
    const beforeServices = store.services.length;
    const beforeServiceReviews = store.serviceReviews.length;
    const beforeQuestions = store.questions.length;
    const beforeAnswers = store.answers.length;
    const beforeEvents = store.events.length;
    const seedMembership = store.memberships.find((membership) => membership.userId === "u1");
    const defaultSeedMembership: ReturnType<typeof getDemoStore>["memberships"][number] = {
      ...(initialMemberships[0] ?? {
        id: "membership-u1",
        userId: "u1",
        createdAt: nowIso(),
        updatedAt: nowIso()
      }),
      plan: "free",
      status: "inactive",
      renewsAt: undefined,
      updatedAt: nowIso()
    };
    const membershipWasReset = Boolean(!seedMembership || seedMembership.plan !== "free" || seedMembership.status !== "inactive" || seedMembership.renewsAt);
    if (seedMembership) {
      Object.assign(seedMembership, defaultSeedMembership);
    } else {
      store.memberships.push(defaultSeedMembership);
    }
    const defaultSeedPreference: ReturnType<typeof getDemoStore>["userPreferences"][number] = {
      userId: "u1",
      language: "English",
      city: "Oslo, Norway",
      profileVisibility: "everyone",
      ageRange: "24-34",
      distance: "Worldwide",
      genderPreference: "Everyone",
      intent: "Any",
      region: "All",
      verifiedOnly: false,
      onlineOnly: false,
      withPhotosOnly: true,
      notifications: { ...defaultUserNotifications },
      hiddenProfileIds: [],
      blockedProfileIds: [],
      updatedAt: nowIso()
    };
    const seedPreference = store.userPreferences.find((preference) => preference.userId === "u1");
    const preferenceComparable = (preference: ReturnType<typeof getDemoStore>["userPreferences"][number]) => ({
      userId: preference.userId,
      language: preference.language,
      city: preference.city,
      profileVisibility: preference.profileVisibility,
      ageRange: preference.ageRange,
      distance: preference.distance,
      genderPreference: preference.genderPreference ?? "Everyone",
      intent: preference.intent,
      region: preference.region,
      verifiedOnly: preference.verifiedOnly,
      onlineOnly: preference.onlineOnly,
      withPhotosOnly: preference.withPhotosOnly,
      notifications: normalizeNotifications(preference.notifications),
      hiddenProfileIds: preference.hiddenProfileIds ?? [],
      blockedProfileIds: preference.blockedProfileIds ?? []
    });
    const settingsWasReset = !seedPreference || JSON.stringify(preferenceComparable({
      ...defaultSeedPreference,
      ...seedPreference,
      notifications: normalizeNotifications(seedPreference.notifications),
      hiddenProfileIds: seedPreference.hiddenProfileIds ?? [],
      blockedProfileIds: seedPreference.blockedProfileIds ?? []
    })) !== JSON.stringify(preferenceComparable(defaultSeedPreference));
    if (seedPreference) {
      Object.assign(seedPreference, defaultSeedPreference);
    } else {
      store.userPreferences.push(defaultSeedPreference);
    }
    const notificationComparable = (notification: ReturnType<typeof getDemoStore>["notifications"][number]) => ({
      id: notification.id,
      userId: notification.userId,
      type: notification.type,
      entityType: notification.entityType,
      entityId: notification.entityId,
      title: notification.title,
      body: notification.body,
      read: notification.read
    });
    const sortedById = <T extends { id: string }>(items: T[]) => [...items].sort((left, right) => left.id.localeCompare(right.id));
    const expectedSeedNotifications = initialNotifications.map((notification) => ({ ...notification }));
    const seedNotifications = store.notifications.filter((notification) => notification.userId === "u1");
    const notificationsWereReset = JSON.stringify(sortedById(seedNotifications.map(notificationComparable))) !== JSON.stringify(sortedById(expectedSeedNotifications.map(notificationComparable)));
    const savedItemComparable = (item: ReturnType<typeof getDemoStore>["savedItems"][number]) => ({
      id: item.id,
      userId: item.userId,
      entityType: item.entityType,
      entityId: item.entityId
    });
    const expectedSeedSavedItems = initialSavedItems.map((item) => ({ ...item }));
    const seedSavedItems = store.savedItems.filter((item) => item.userId === "u1");
    const savedItemsWereReset = JSON.stringify(sortedById(seedSavedItems.map(savedItemComparable))) !== JSON.stringify(sortedById(expectedSeedSavedItems.map(savedItemComparable)));
    const profileComparable = (profile: ReturnType<typeof getDemoStore>["profiles"][number]) => ({
      id: profile.id,
      name: profile.name,
      city: profile.city,
      country: profile.country,
      origin: profile.origin,
      languages: profile.languages,
      bio: profile.bio,
      interests: profile.interests,
      role: profile.role,
      avatar: profile.avatar,
      photos: profile.photos ?? [],
      occupation: profile.occupation ?? null,
      education: profile.education ?? null,
      verified: Boolean(profile.verified),
      profileVisibility: profile.profileVisibility ?? "everyone"
    });
    const seedProfileIdsSet = new Set(initialProfiles.map((profile) => profile.id));
    const expectedSeedProfiles = initialProfiles.map((profile) => ({ ...profile }));
    const seedProfiles = store.profiles.filter((profile) => seedProfileIdsSet.has(profile.id));
    const profilesWereReset = JSON.stringify(sortedById(seedProfiles.map(profileComparable))) !== JSON.stringify(sortedById(expectedSeedProfiles.map(profileComparable)));
    const messageRequestComparable = (request: ReturnType<typeof getDemoStore>["messageRequests"][number]) => ({
      id: request.id,
      userId: request.userId,
      recipientId: request.recipientId,
      name: request.name,
      avatar: request.avatar,
      message: request.message,
      status: request.status
    });
    const seedMessageRequestIds = new Set(initialMessageRequests.map((request) => request.id));
    const expectedSeedMessageRequests = initialMessageRequests.map((request) => ({ ...request }));
    const seedMessageRequests = store.messageRequests.filter((request) => seedMessageRequestIds.has(request.id));
    const messageRequestsWereReset = JSON.stringify(sortedById(seedMessageRequests.map(messageRequestComparable))) !== JSON.stringify(sortedById(expectedSeedMessageRequests.map(messageRequestComparable)));
    const seedRequestMessageKeys = new Set(initialMessageRequests.map((request) => `${request.userId}\u0000${request.recipientId}\u0000${request.message}`));
    const requestMessagesWereReset = store.messages.some((message) => seedRequestMessageKeys.has(`${message.senderId}\u0000${message.recipientId}\u0000${message.text}`));
    const seedProfileIds = new Set(initialProfiles.map((profile) => profile.id));
    const seedPeerIds = new Set([...seedProfileIds].filter((id) => id !== "u1"));
    const seedLiveMessageIds = new Set(initialMessages.map((message) => message.id));
    const isSeedConversationMessage = (message: ReturnType<typeof getDemoStore>["messages"][number]) => (
      seedLiveMessageIds.has(message.id)
      || (message.senderId === "u1" && seedPeerIds.has(message.recipientId))
      || (seedPeerIds.has(message.senderId) && message.recipientId === "u1")
      || seedRequestMessageKeys.has(`${message.senderId}\u0000${message.recipientId}\u0000${message.text}`)
    );
    const seedMessageComparable = (message: ReturnType<typeof getDemoStore>["messages"][number]) => ({
      id: message.id,
      senderId: message.senderId,
      recipientId: message.recipientId,
      text: message.text,
      sharedServiceId: message.sharedServiceId,
      sharedServiceName: message.sharedServiceName,
      sharedServiceImage: message.sharedServiceImage,
      sharedEventId: message.sharedEventId,
      sharedEventName: message.sharedEventName,
      sharedEventImage: message.sharedEventImage,
      sharedProfileId: message.sharedProfileId,
      sharedProfileName: message.sharedProfileName,
      sharedProfileImage: message.sharedProfileImage,
      sharedPostId: message.sharedPostId,
      sharedPostName: message.sharedPostName,
      sharedPostImage: message.sharedPostImage,
      type: message.type,
      read: Boolean(message.read)
    });
    const expectedSeedMessages = initialMessages.map((message) => ({ ...message }));
    const seedLiveMessages = store.messages.filter(isSeedConversationMessage);
    const liveMessagesWereReset = JSON.stringify(sortedById(seedLiveMessages.map(seedMessageComparable))) !== JSON.stringify(sortedById(expectedSeedMessages.map(seedMessageComparable)));
    const seedPostById = new Map(initialFeedPosts.map((post) => [post.id, post]));
    const seedPostsWereReset = store.feedPosts.some((post) => {
      const seedPost = seedPostById.get(post.id);
      return Boolean(seedPost && (post.likes !== seedPost.likes || post.comments !== seedPost.comments));
    });
    const seedQuestionById = new Map(initialQuestions.map((question) => [question.id, question]));
    const seedQuestionsWereReset = store.questions.some((question) => {
      const seedQuestion = seedQuestionById.get(question.id);
      return Boolean(seedQuestion && question.answersCount !== seedQuestion.answersCount);
    });
    const seedEventById = new Map(initialEvents.map((event) => [event.id, event]));
    const seedEventsWereReset = store.events.some((event) => {
      const seedEvent = seedEventById.get(event.id);
      const hasRsvp = "isRsvp" in event && Boolean(event.isRsvp);
      return Boolean(seedEvent && (event.attendees !== seedEvent.attendees || event.status !== seedEvent.status || hasRsvp));
    });
    const seedServiceById = new Map(initialServices.map((service) => [service.id, service]));
    const seedServicesWereReset = store.services.some((service) => {
      const seedService = seedServiceById.get(service.id);
      return Boolean(seedService && (service.rating !== seedService.rating || service.reviews !== seedService.reviews));
    });
    const serviceReviewComparable = (review: ReturnType<typeof getDemoStore>["serviceReviews"][number]) => ({
      id: review.id,
      serviceId: review.serviceId,
      authorId: review.authorId,
      rating: review.rating,
      body: review.body,
      status: review.status
    });
    const seedServiceIds = new Set(initialServices.map((service) => service.id));
    const expectedSeedServiceReviews = initialServiceReviews.map((review) => ({ ...review }));
    const seedServiceReviews = store.serviceReviews.filter((review) => seedServiceIds.has(review.serviceId));
    const serviceReviewsWereReset = JSON.stringify(sortedById(seedServiceReviews.map(serviceReviewComparable))) !== JSON.stringify(sortedById(expectedSeedServiceReviews.map(serviceReviewComparable)));
    const testPostIds = new Set(
      store.feedPosts
        .filter((post) => isTestText(post.caption))
        .map((post) => post.id)
    );
    const testServiceIds = new Set(
      store.services
        .filter((service) => isTestText(service.name) || isTestText(service.description))
        .map((service) => service.id)
    );
    const testQuestionIds = new Set(
      store.questions
        .filter((question) => isTestText(question.title) || isTestText(question.body))
        .map((question) => question.id)
    );
    const testEventIds = new Set(
      store.events
        .filter((event) => isTestText(event.title) || isTestText(event.description))
        .map((event) => event.id)
    );
    const cleanupAuthUserIds = new Set(
      store.authUsers
        .filter((user) => (
          requestCleanupEmails.includes(user.email.toLowerCase())
          || requestCleanupMarkers.some((marker) => user.email.toLowerCase().includes(marker.toLowerCase()))
          || isTestText(user.email)
          || isTestText(user.displayName)
        ))
        .map((user) => user.id)
    );

    store.authUsers = store.authUsers.filter((user) => !cleanupAuthUserIds.has(user.id));
    store.messages = store.messages.filter((message) => !isTestText(message.text) && !cleanupAuthUserIds.has(message.senderId) && !cleanupAuthUserIds.has(message.recipientId));
    store.messages = store.messages.filter((message) => !isSeedConversationMessage(message));
    store.feedPosts = store.feedPosts.filter((post) => !isTestText(post.caption));
    store.notifications = store.notifications.filter((notification) => !isTestText(notification.title) && !isTestText(notification.body));
    store.notifications = store.notifications.filter((notification) => notification.title !== "Follow saved" && !(notification.title === "Connection started" && !notification.entityType));
    store.savedItems = store.savedItems.filter((item) => !(
      (item.entityType === "post" && testPostIds.has(item.entityId))
      || (item.entityType === "question" && testQuestionIds.has(item.entityId))
      || (item.entityType === "service" && testServiceIds.has(item.entityId))
      || (item.entityType === "event" && testEventIds.has(item.entityId))
    ));
    store.postComments = store.postComments.filter((comment) => !isTestText(comment.body));
    store.reports = store.reports.filter((report) => !isTestText(report.reason));
    store.userPreferences = store.userPreferences.filter((preferences) => !cleanupAuthUserIds.has(preferences.userId));
    store.memberships = store.memberships.filter((membership) => !cleanupAuthUserIds.has(membership.userId));
    store.messageRequests = store.messageRequests.filter((request) => !cleanupAuthUserIds.has(request.userId) && !cleanupAuthUserIds.has(request.recipientId));
    store.profiles = store.profiles.filter((profile) => !isTestText(profile.name) && !cleanupAuthUserIds.has(profile.id));
    store.profiles = [
      ...expectedSeedProfiles.map((profile) => ({ ...profile })),
      ...store.profiles.filter((profile) => !seedProfileIdsSet.has(profile.id))
    ];
    store.serviceReviews = store.serviceReviews.filter((review) => !isTestText(review.body) && !testServiceIds.has(review.serviceId));
    store.services = store.services.filter((service) => !testServiceIds.has(service.id));
    store.services = store.services.map((service) => {
      const seedService = seedServiceById.get(service.id);
      return seedService ? { ...seedService } : service;
    });
    store.serviceReviews = [
      ...expectedSeedServiceReviews.map((review) => ({ ...review })),
      ...store.serviceReviews.filter((review) => !seedServiceIds.has(review.serviceId))
    ];
    store.answers = store.answers.filter((answer) => !isTestText(answer.body) && !testQuestionIds.has(answer.questionId));
    store.questions = store.questions.filter((question) => !testQuestionIds.has(question.id));
    store.events = store.events.filter((event) => !testEventIds.has(event.id));
    store.feedPosts = store.feedPosts.map((post) => {
      const seedPost = seedPostById.get(post.id);
      return seedPost ? { ...seedPost } : { ...post, comments: store.postComments.filter((comment) => comment.postId === post.id).length };
    });
    store.questions = store.questions.map((question) => {
      const seedQuestion = seedQuestionById.get(question.id);
      return seedQuestion ? { ...seedQuestion } : { ...question, answersCount: store.answers.filter((answer) => answer.questionId === question.id).length };
    });
    store.events = store.events.map((event) => {
      const seedEvent = seedEventById.get(event.id);
      return seedEvent ? { ...seedEvent } : event;
    });
    store.notifications = [
      ...expectedSeedNotifications.map((notification) => ({ ...notification })),
      ...store.notifications.filter((notification) => notification.userId !== "u1")
    ];
    store.savedItems = [
      ...expectedSeedSavedItems.map((item) => ({ ...item })),
      ...store.savedItems.filter((item) => item.userId !== "u1")
    ];
    store.messageRequests = [
      ...expectedSeedMessageRequests.map((request) => ({ ...request })),
      ...store.messageRequests.filter((request) => !seedMessageRequestIds.has(request.id))
    ];
    store.messages = [
      ...expectedSeedMessages.map((message) => ({ ...message })),
      ...store.messages
    ];

    return {
      messages: Math.max(0, beforeMessages - store.messages.length),
      messageRequests: beforeMessageRequests - store.messageRequests.length,
      feedPosts: beforeFeedPosts - store.feedPosts.length,
      notifications: Math.max(0, beforeNotifications - store.notifications.length),
      savedItems: Math.max(0, beforeSavedItems - store.savedItems.length),
      postComments: beforePostComments - store.postComments.length,
      reports: beforeReports - store.reports.length,
      profiles: beforeProfiles - store.profiles.length,
      serviceReviews: beforeServiceReviews - store.serviceReviews.length,
      services: beforeServices - store.services.length,
      answers: beforeAnswers - store.answers.length,
      questions: beforeQuestions - store.questions.length,
      events: beforeEvents - store.events.length,
      membershipResets: membershipWasReset ? 1 : 0,
      settingsResets: settingsWasReset ? 1 : 0,
      notificationResets: notificationsWereReset ? 1 : 0,
      savedItemResets: savedItemsWereReset ? 1 : 0,
      profileResets: profilesWereReset ? 1 : 0,
      messageRequestResets: messageRequestsWereReset ? 1 : 0,
      requestMessageResets: requestMessagesWereReset ? 1 : 0,
      liveMessageResets: liveMessagesWereReset ? 1 : 0,
      seedPostMetricResets: seedPostsWereReset ? 1 : 0,
      seedQuestionMetricResets: seedQuestionsWereReset ? 1 : 0,
      seedEventResets: seedEventsWereReset ? 1 : 0,
      seedServiceMetricResets: seedServicesWereReset ? 1 : 0,
      serviceReviewResets: serviceReviewsWereReset ? 1 : 0
    };
  });

  res.json({ status: "ok", removed, dbRemoved });
});

apiRouter.get("/messages/conversations", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = authUser.userId;
  const normalizedUserId = normalizeParticipantId(userId);
  const limit = parseListLimit(req.query.limit, 100, 500);
  const messageWindowLimit = Math.min(Math.max(limit * 40, limit), 2000);
  const db = getPrisma();

  if (db) {
    try {
      const currentUser = await db.user.findFirst({ where: { id: normalizedUserId, ...publicDbUserWhere() }, select: { id: true } });
      if (!currentUser) {
        return res.status(404).json({ message: "Message user not found" });
      }

      const messages = await db.message.findMany({
        where: { OR: [{ senderId: normalizedUserId }, { recipientId: normalizedUserId }] },
        orderBy: { createdAt: "desc" },
        take: messageWindowLimit
      });
      const otherUserIds = Array.from(new Set(messages.map((message) => message.senderId === normalizedUserId ? message.recipientId : message.senderId)));
      const [requesterSettings, users] = await Promise.all([
        db.userSettings.findUnique({ where: { userId: normalizedUserId }, select: { hiddenProfileIds: true, blockedProfileIds: true } }),
        db.user.findMany({
        where: { id: { in: otherUserIds }, ...publicDbUserWhere() },
        include: { profile: true, settings: true }
        })
      ]);
      const visibleUsers = users.filter((user) => canRequesterSeeProfile(
        normalizedUserId,
        user.id,
        requesterSettings?.hiddenProfileIds,
        requesterSettings?.blockedProfileIds,
        user.settings?.blockedProfileIds
      ));
      const usersById = new Map(visibleUsers.map((user) => [user.id, dbUserToSharedProfile(user as Parameters<typeof dbUserToSharedProfile>[0])]));
      const conversationsByUser = new Map<string, {
        id: string;
        userId: string;
        userName: string;
        userAvatar: string;
        lastMessage: string;
        lastMessageTime: string;
        unreadCount: number;
        online: boolean;
        isTyping: boolean;
        muted: boolean;
        verified: boolean;
        createdAt: string;
      }>();
      const unreadCountsBySender = new Map<string, number>();

      messages.forEach((message) => {
        if (message.recipientId !== normalizedUserId || message.isRead) {
          return;
        }
        unreadCountsBySender.set(message.senderId, (unreadCountsBySender.get(message.senderId) ?? 0) + 1);
      });

      messages.forEach((message) => {
        const otherUserId = message.senderId === normalizedUserId ? message.recipientId : message.senderId;
        if (otherUserId === normalizedUserId || conversationsByUser.has(otherUserId)) {
          return;
        }
        const profile = usersById.get(otherUserId);
        if (!profile) {
          return;
        }
        const rorkProfile = toRorkProfile(profile, conversationsByUser.size, normalizedUserId);
        conversationsByUser.set(otherUserId, {
          id: `conversation-${otherUserId}`,
          userId: otherUserId,
          userName: profile?.name ?? "Community member",
          userAvatar: profile?.avatar ?? "",
          lastMessage: message.text,
          lastMessageTime: formatRelativeShort(message.createdAt.toISOString()),
          unreadCount: unreadCountsBySender.get(otherUserId) ?? 0,
          online: rorkProfile.online,
          isTyping: false,
          muted: false,
          verified: Boolean(profile?.verified),
          createdAt: message.createdAt.toISOString()
        });
      });

      return res.json({ data: Array.from(conversationsByUser.values()).slice(0, limit) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Conversation lookup failed", error)) {
        return res.status(500).json({ message: "Could not load conversations" });
      }
    }
  }

  const store = getDemoStore();
  if (!isPublicDemoProfileId(normalizedUserId)) {
    return res.status(404).json({ message: "Message user not found" });
  }

  const conversationsByUser = new Map<string, {
    id: string;
    userId: string;
    userName: string;
    userAvatar: string;
    lastMessage: string;
    lastMessageTime: string;
    unreadCount: number;
    online: boolean;
    isTyping: boolean;
    muted: boolean;
    verified: boolean;
    createdAt: string;
  }>();
  const normalizedMessages = store.messages.map((message) => ({
    ...message,
    normalizedSenderId: normalizeParticipantId(message.senderId),
    normalizedRecipientId: normalizeParticipantId(message.recipientId)
  }));
  const profilesById = new Map(store.profiles.map((profile) => [normalizeParticipantId(profile.id), profile]));
  const unreadCountsBySender = new Map<string, number>();

  normalizedMessages.forEach((message) => {
    if (message.normalizedRecipientId !== normalizedUserId || message.read) {
      return;
    }
    unreadCountsBySender.set(message.normalizedSenderId, (unreadCountsBySender.get(message.normalizedSenderId) ?? 0) + 1);
  });

  normalizedMessages
    .filter((message) => {
      return message.normalizedSenderId === normalizedUserId || message.normalizedRecipientId === normalizedUserId;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit)
    .forEach((message) => {
      const otherUserId = message.normalizedSenderId === normalizedUserId ? message.normalizedRecipientId : message.normalizedSenderId;
      if (otherUserId === normalizedUserId || conversationsByUser.has(otherUserId)) {
        return;
      }

       if (!isPublicDemoProfileId(otherUserId) || !canDemoRequesterInteractWithProfileOwner(normalizedUserId, otherUserId)) {
         return;
       }

      const profile = profilesById.get(otherUserId);
      const rorkProfile = profile ? toRorkProfile(profile, conversationsByUser.size, normalizedUserId) : null;
      conversationsByUser.set(otherUserId, {
        id: `conversation-${otherUserId}`,
        userId: otherUserId,
        userName: profile?.name ?? "Community member",
        userAvatar: profile?.avatar ?? "",
        lastMessage: message.text,
        lastMessageTime: formatRelativeShort(message.createdAt),
        unreadCount: unreadCountsBySender.get(otherUserId) ?? 0,
        online: rorkProfile?.online ?? false,
        isTyping: false,
        muted: false,
        verified: Boolean(profile?.verified),
        createdAt: message.createdAt
      });
    });

  return res.json({ data: Array.from(conversationsByUser.values()).slice(0, limit) });
});

apiRouter.get("/messages/:recipientId/history", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const validId = (value: unknown): value is string => typeof value === "string" && value.length > 0
    && value.length <= 160 && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
  const userId = normalizeParticipantId(authUser.userId);
  const recipientId = normalizeParticipantId(req.params.recipientId);
  const { beforeId, beforeCreatedAt, messageId } = req.query;
  const limit = parseListLimit(req.query.limit, 200, 200, { strict: true });
  const before = typeof beforeCreatedAt === "string" ? new Date(beforeCreatedAt) : null;
  if (!validId(recipientId) || recipientId === "me" || recipientId === "self" || recipientId === userId
    || limit < 1 || limit > 200 || (messageId !== undefined && !validId(messageId))
    || ((beforeId !== undefined || beforeCreatedAt !== undefined)
      && (!validId(beforeId) || !before || !Number.isFinite(before.getTime()) || before.toISOString() !== beforeCreatedAt))
    || (messageId !== undefined && beforeId !== undefined)) {
    return res.status(400).json({ message: "Invalid message history request" });
  }
  const db = getPrisma();
  if (db) {
    try {
      const [sender, recipient] = await Promise.all([
        db.user.findFirst({ where: { id: userId, ...publicDbUserWhere() }, select: { id: true, settings: { select: { notifications: true } } } }),
        db.user.findFirst({ where: { id: recipientId, ...publicDbUserWhere() }, select: { id: true, settings: { select: { notifications: true, blockedProfileIds: true } } } }),
      ]);
      if (!sender || !recipient || !await canDbRequesterInteractWithProfileOwner(db, userId, recipientId, recipient.settings?.blockedProfileIds)) {
        return res.status(404).json({ message: "Message recipient not found" });
      }
      const where: Prisma.MessageWhereInput = { AND: [
        { OR: [{ senderId: userId, recipientId }, { senderId: recipientId, recipientId: userId },
          { senderId: authUser.userId, recipientId: req.params.recipientId }, { senderId: req.params.recipientId, recipientId: authUser.userId }] },
        ...(typeof messageId === "string" ? [{ id: messageId }] : []),
        ...(before && typeof beforeId === "string" ? [{ OR: [{ createdAt: { lt: before } }, { createdAt: before, id: { lt: beforeId } }] }] : []),
      ] };
      const found = await db.message.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: messageId ? 1 : limit + 1 });
      const messages = found.slice(0, limit).reverse();
      const visibility = new Map([[userId, areReadReceiptsEnabled(sender.settings)], [recipientId, areReadReceiptsEnabled(recipient.settings)]]);
      const visibleKeys = await getVisibleDbEntityPreviewKeys(db, userId, messages.flatMap(getMessageSharedEntityRefs));
      return res.json({ userId, recipientId, hasMore: !messageId && found.length > limit,
        data: messages.map(message => stripHiddenMessageSharedPreviews(dbMessageToSharedForViewer(message, userId, visibility), visibleKeys)) });
    } catch (error) {
      console.error("Message history lookup failed", error);
      return res.status(500).json({ message: "Could not load messages" });
    }
  }
  if (!isPublicDemoProfileId(userId) || !isPublicDemoProfileId(recipientId) || !canDemoRequesterInteractWithProfileOwner(userId, recipientId)) {
    return res.status(404).json({ message: "Message recipient not found" });
  }
  const found = getDemoStore().messages.filter(message =>
    ((participantIdsMatch(message.senderId, userId) && participantIdsMatch(message.recipientId, recipientId))
      || (participantIdsMatch(message.senderId, recipientId) && participantIdsMatch(message.recipientId, userId)))
    && (messageId === undefined || message.id === messageId)
    && (!before || new Date(message.createdAt).getTime() < before.getTime()
      || (new Date(message.createdAt).getTime() === before.getTime() && message.id < (beforeId as string))))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  const messages = found.slice(0, messageId ? 1 : limit).reverse();
  const visibleKeys = getVisibleDemoMessageSharedEntityKeys(userId, messages);
  return res.json({ userId, recipientId, hasMore: !messageId && found.length > limit,
    data: messages.map(message => stripHiddenMessageSharedPreviews({ ...demoMessageToSharedForViewer(message, userId), createdAt: new Date(message.createdAt).toISOString() }, visibleKeys)) });
});

apiRouter.get("/messages/:recipientId", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = authUser.userId;
  const recipientId = req.params.recipientId;
  const normalizedRecipientId = normalizeParticipantId(recipientId);
  const limit = parseListLimit(req.query.limit, 100, 500);
  const db = getPrisma();

  if (db) {
    try {
      const normalizedUserId = normalizeParticipantId(userId);
      const [sender, recipient] = await Promise.all([
        db.user.findFirst({ where: { id: normalizedUserId, ...publicDbUserWhere() }, select: { id: true, settings: { select: { notifications: true } } } }),
        db.user.findFirst({ where: { id: normalizedRecipientId, ...publicDbUserWhere() }, select: { id: true, settings: { select: { notifications: true, blockedProfileIds: true } } } })
      ]);
      if (!sender) {
        return res.status(404).json({ message: "Message user not found" });
      }
      if (!recipient) {
        return res.status(404).json({ message: "Message recipient not found" });
      }

      if (!await canDbRequesterInteractWithProfileOwner(db, normalizedUserId, normalizedRecipientId, recipient.settings?.blockedProfileIds)) {
        return res.status(404).json({ message: "Message recipient not found" });
      }

      const messages = await db.message.findMany({
        where: {
          OR: [
            { senderId: normalizedUserId, recipientId: normalizedRecipientId },
            { senderId: normalizedRecipientId, recipientId: normalizedUserId },
            { senderId: userId, recipientId },
            { senderId: recipientId, recipientId: userId }
          ]
        },
        orderBy: { createdAt: "desc" },
        take: limit
      });
      const readReceiptVisibilityByRecipientId = new Map([
        [normalizeParticipantId(sender.id), areReadReceiptsEnabled(sender.settings)],
        [normalizeParticipantId(recipient.id), areReadReceiptsEnabled(recipient.settings)]
      ]);
      const visibleSharedEntityKeys = await getVisibleDbEntityPreviewKeys(db, normalizedUserId, messages.flatMap(getMessageSharedEntityRefs));
      return res.json({
        data: messages.reverse().map((message) => stripHiddenMessageSharedPreviews(
          dbMessageToSharedForViewer(message, normalizedUserId, readReceiptVisibilityByRecipientId),
          visibleSharedEntityKeys
        ))
      });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Message thread lookup failed", error)) {
        return res.status(500).json({ message: "Could not load messages" });
      }
    }
  }

  const normalizedUserId = normalizeParticipantId(userId);
  if (!isPublicDemoProfileId(normalizedUserId)) {
    return res.status(404).json({ message: "Message user not found" });
  }
  if (!isPublicDemoProfileId(normalizedRecipientId)) {
    return res.status(404).json({ message: "Message recipient not found" });
  }
  if (!canDemoRequesterInteractWithProfileOwner(normalizedUserId, normalizedRecipientId)) {
    return res.status(404).json({ message: "Message recipient not found" });
  }

  const storeMessages = getDemoStore().messages;

  const messages = storeMessages
    .filter((item) => {
      return (participantIdsMatch(item.senderId, normalizedUserId) && participantIdsMatch(item.recipientId, normalizedRecipientId))
        || (participantIdsMatch(item.senderId, normalizedRecipientId) && participantIdsMatch(item.recipientId, normalizedUserId));
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-limit);
  const visibleSharedEntityKeys = getVisibleDemoMessageSharedEntityKeys(normalizedUserId, messages);

  return res.json({
    data: messages.map((message) => stripHiddenMessageSharedPreviews(
      demoMessageToSharedForViewer(message, normalizedUserId),
      visibleSharedEntityKeys
    ))
  });
});

apiRouter.post("/messages/:recipientId/read", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const userId = normalizeParticipantId(authUser.userId);
  const recipientId = normalizeParticipantId(req.params.recipientId);
  const requested = req.body?.messageIds;
  if (!recipientId || recipientId === userId || !Array.isArray(requested) || requested.length > 200
    || Array.from(requested).some(id => typeof id !== "string" || !id.trim() || id !== id.trim() || id.length > 160)) {
    return res.status(400).json({ message: "Valid message IDs are required" });
  }
  const messageIds: string[] = Array.from(new Set(requested));
  const db = getPrisma();
  if (db) {
    try {
      const [user, recipient] = await Promise.all([
        db.user.findFirst({ where: { id: userId, ...publicDbUserWhere() }, select: { id: true } }),
        db.user.findFirst({ where: { id: recipientId, ...publicDbUserWhere() }, select: { id: true, settings: { select: { blockedProfileIds: true } } } }),
      ]);
      if (!user) return res.status(404).json({ message: "Message user not found" });
      if (!recipient || !await canDbRequesterInteractWithProfileOwner(db, userId, recipientId, recipient.settings?.blockedProfileIds)) {
        return res.status(404).json({ message: "Message recipient not found" });
      }
      if (!messageIds.length) return res.json({ data: { userId, recipientId, messageIds: [] } });
      const where = { id: { in: messageIds }, senderId: recipientId, recipientId: userId };
      await db.message.updateMany({ where: { ...where, isRead: false }, data: { isRead: true } });
      const confirmed = await db.message.findMany({ where: { ...where, isRead: true }, select: { id: true }, take: messageIds.length });
      return res.json({ data: { userId, recipientId, messageIds: confirmed.map(message => message.id) } });
    } catch (error) {
      // A lost write acknowledgement must never fall back to an unrelated demo store.
      console.error("Message read acknowledgement failed", error);
      return res.status(500).json({ message: "Could not mark messages as read" });
    }
  }
  if (!isPublicDemoProfileId(userId)) return res.status(404).json({ message: "Message user not found" });
  if (!isPublicDemoProfileId(recipientId) || !canDemoRequesterInteractWithProfileOwner(userId, recipientId)) {
    return res.status(404).json({ message: "Message recipient not found" });
  }
  const requestedIds = new Set(messageIds);
  const confirmed = mutateDemoStore(store => {
    const incoming = store.messages.filter(message => requestedIds.has(message.id)
      && participantIdsMatch(message.senderId, recipientId) && participantIdsMatch(message.recipientId, userId));
    incoming.forEach(message => { message.read = true; });
    return incoming.map(message => message.id);
  });
  return res.json({ data: { userId, recipientId, messageIds: confirmed } });
});

apiRouter.get("/message-requests", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = authUser.userId;
  const limit = parseListLimit(req.query.limit);
  const db = getPrisma();
  let shouldCheckDemoUser = !db;

  if (db) {
    try {
      const currentUser = await db.user.findFirst({ where: { id: userId, ...publicDbUserWhere() }, select: { id: true } });
      if (!currentUser) {
        return res.status(404).json({ message: "Message user not found" });
      }

      const [requesterSettings, requests] = await Promise.all([
        db.userSettings.findUnique({ where: { userId }, select: { hiddenProfileIds: true, blockedProfileIds: true } }),
        db.messageRequest.findMany({
        where: { recipientId: userId, status: "pending", user: publicDbUserRelationWhere() },
        include: { user: { select: { settings: { select: { blockedProfileIds: true } } } } },
        orderBy: { createdAt: "desc" },
        take: getUnfilteredMarketplaceTake(limit, true)
        })
      ]);
      const visibleRequests = requests.filter((request) => canRequesterSeeProfile(
        userId,
        request.userId,
        requesterSettings?.hiddenProfileIds,
        requesterSettings?.blockedProfileIds,
        request.user?.settings?.blockedProfileIds
      ));
      return res.json({ data: visibleRequests.slice(0, limit).map(dbMessageRequestToShared) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Message request lookup failed", error)) {
        return res.status(500).json({ message: "Could not load message requests" });
      }
      shouldCheckDemoUser = true;
    }
  }

  if (shouldCheckDemoUser && !isPublicDemoProfileId(userId)) {
    return res.status(404).json({ message: "Message user not found" });
  }

  const store = getDemoStore();
  const requests = store.messageRequests
    .filter((item) => participantIdsMatch(item.recipientId, userId) && item.status === "pending")
    .filter((item) => canDemoRequesterInteractWithProfileOwner(userId, item.userId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);

  return res.json({ data: requests });
});

apiRouter.post("/message-requests/:requestId/:action", async (req: Request, res: Response) => {
  const action = req.params.action === "accept" ? "accepted" : req.params.action === "decline" ? "declined" : null;
  if (!action) {
    return res.status(400).json({ message: "Invalid message request action" });
  }
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const requestActorId = authUser.userId;
  const db = getPrisma();

  if (db) {
    try {
      const request = await db.messageRequest.findFirst({
        where: { id: req.params.requestId, user: publicDbUserRelationWhere() },
        include: { user: { select: { settings: { select: { blockedProfileIds: true } } } } }
      });
      if (!request) {
        return res.status(404).json({ message: "Message request not found" });
      }
      if (request.recipientId !== requestActorId) {
        return res.status(403).json({ message: "Message request does not belong to this user" });
      }
      if (!await canDbRequesterInteractWithProfileOwner(db, requestActorId, request.userId, request.user?.settings?.blockedProfileIds)) {
        return res.status(404).json({ message: "Message request not found" });
      }
      const updated = await db.messageRequest.update({
        where: { id: req.params.requestId },
        data: { status: action }
      });
      if (action === "accepted") {
        const existingMessage = await db.message.findFirst({
          where: {
            senderId: request.userId,
            recipientId: request.recipientId,
            text: request.message
          },
          select: { id: true }
        });
        if (!existingMessage) {
          const [participantAId, participantBId] = getConversationParticipantIds(request.userId, request.recipientId);
          const conversation = await db.conversation.upsert({
            where: {
              participantAId_participantBId: {
                participantAId,
                participantBId
              }
            },
            update: {
              status: "active",
              lastMessageAt: request.createdAt
            },
            create: {
              participantAId,
              participantBId,
              status: "active",
              lastMessageAt: request.createdAt
            }
          });
          await db.message.create({
            data: {
              conversationId: conversation.id,
              senderId: request.userId,
              recipientId: request.recipientId,
              text: request.message,
              createdAt: request.createdAt,
              isRead: false,
              type: "text"
            }
          });
        }
      }
      return res.json({ data: dbMessageRequestToShared(updated) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Message request update failed", error)) {
        return res.status(500).json({ message: "Could not update message request" });
      }
    }
  }

  if (!isPublicDemoProfileId(requestActorId)) {
    return res.status(404).json({ message: "Message request user not found" });
  }

  const updated = mutateDemoStore((store) => {
    const request = store.messageRequests.find((item) => item.id === req.params.requestId);
    if (!request) {
      return null;
    }
    if (!participantIdsMatch(request.recipientId, requestActorId)) {
      return "forbidden";
    }
    if (!canDemoRequesterInteractWithProfileOwner(requestActorId, request.userId)) {
      return "hidden";
    }

    request.status = action;
    if (action === "accepted") {
      const messageExists = store.messages.some((item) => item.senderId === request.userId && item.recipientId === request.recipientId && item.text === request.message);
      if (!messageExists) {
        store.messages.push({
          id: `m-request-${Date.now()}`,
          senderId: request.userId,
          recipientId: request.recipientId,
          text: request.message,
          createdAt: request.createdAt,
          read: false,
          type: "text"
        });
      }
    }

    return request;
  });

  if (updated === "forbidden") {
    return res.status(403).json({ message: "Message request does not belong to this user" });
  }

  if (updated === "hidden") {
    return res.status(404).json({ message: "Message request not found" });
  }

  if (!updated) {
    return res.status(404).json({ message: "Message request not found" });
  }

  res.json({ data: updated });
});

function getOrCreateUserPreference(userId: string) {
  const defaultNotifications = {
    Push: true,
    Email: false,
    Sounds: true,
    "Read receipts": true,
    "Online status": true
  };

  return mutateDemoStore((store) => {
    const existing = store.userPreferences.find((item) => item.userId === userId);
    if (existing) {
      existing.notifications = { ...defaultNotifications, ...existing.notifications };
      return existing;
    }

    const created = {
      userId,
      language: "English",
      city: "Oslo, Norway",
      profileVisibility: "everyone" as const,
      ageRange: "24-34",
      distance: "Worldwide",
      genderPreference: "Everyone",
      intent: "Any",
      region: "All",
      verifiedOnly: false,
      onlineOnly: false,
      withPhotosOnly: true,
      notifications: {
        ...defaultNotifications
      },
      hiddenProfileIds: [],
      blockedProfileIds: [],
      updatedAt: nowIso()
    };
    store.userPreferences.push(created);
    return created;
  });
}

apiRouter.get("/settings/preferences", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = authUser.userId;
  const db = getPrisma();

  if (db) {
    try {
      const user = await db.user.findUnique({
        where: { id: userId },
        include: { settings: true }
      });
      if (!user || user.accountStatus === "DELETED" || user.accountStatus === "BANNED") {
        return res.status(404).json({ message: "User not found" });
      }

      const settings = user.settings ?? await db.userSettings.create({
        data: {
          userId,
          preferredLanguage: "English",
          secondaryLanguages: [],
          city: "Oslo, Norway",
          notifications: defaultUserNotifications,
          notificationsOn: true,
          profileVisibility: "everyone",
          ageRange: "24-34",
          distance: "Worldwide",
          genderPreference: "Everyone",
          intent: "Any",
          region: "All",
          verifiedOnly: false,
          onlineOnly: false,
          withPhotosOnly: true,
          hiddenProfileIds: [],
          blockedProfileIds: []
        }
      });

      return res.json({ data: dbSettingsToPreference(settings) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Settings preference lookup failed", error)) {
        return res.status(500).json({ message: "Could not load settings preferences" });
      }
    }
  }

  if (!isPublicDemoProfileId(userId)) {
    return res.status(404).json({ message: "User not found" });
  }

  res.json({ data: getOrCreateUserPreference(userId) });
});

apiRouter.patch("/settings/preferences", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = authUser.userId;
  const hasNotificationUpdate = req.body?.notifications
    && typeof req.body.notifications === "object"
    && Object.keys(req.body.notifications).length > 0;
  const hasPreferenceUpdate = [
    "language",
    "city",
    "profileVisibility",
    "ageRange",
    "distance",
    "genderPreference",
    "intent",
    "region",
    "verifiedOnly",
    "onlineOnly",
    "withPhotosOnly",
    "hiddenProfileIds",
    "blockedProfileIds"
  ].some((key) => Object.prototype.hasOwnProperty.call(req.body ?? {}, key)) || Boolean(hasNotificationUpdate);

  if (!hasPreferenceUpdate) {
    return res.status(400).json({ message: "Settings update is required" });
  }

  const db = getPrisma();

  if (db) {
    try {
      const user = await requireActiveDatabaseUser(db, userId, res);
      if (!user) {
        return;
      }

      const notificationsOn = req.body?.notifications && typeof req.body.notifications === "object" && "Push" in req.body.notifications
        ? Boolean(req.body.notifications.Push)
        : undefined;

      const existing = await db.userSettings.findUnique({ where: { userId } });
      const existingNotifications = normalizeNotifications(existing?.notifications);
      const nextNotifications = req.body?.notifications && typeof req.body.notifications === "object"
        ? { ...existingNotifications, ...normalizeNotificationUpdates(req.body.notifications) }
        : existingNotifications;
      const hiddenProfileIds: string[] | undefined = Array.isArray(req.body?.hiddenProfileIds)
        ? Array.from(new Set(req.body.hiddenProfileIds.filter((id: unknown): id is string => typeof id === "string")))
        : undefined;
      const blockedProfileIds: string[] | undefined = Array.isArray(req.body?.blockedProfileIds)
        ? Array.from(new Set(req.body.blockedProfileIds.filter((id: unknown): id is string => typeof id === "string")))
        : undefined;

      const settings = await db.userSettings.upsert({
        where: { userId },
        create: {
          userId,
          preferredLanguage: typeof req.body?.language === "string" ? req.body.language : "English",
          secondaryLanguages: [],
          city: typeof req.body?.city === "string" ? req.body.city : "",
          notificationsOn: typeof notificationsOn === "boolean" ? notificationsOn : nextNotifications.Push,
          notifications: nextNotifications,
          profileVisibility: normalizeProfileVisibility(req.body?.profileVisibility),
          ageRange: typeof req.body?.ageRange === "string" ? req.body.ageRange : "24-34",
          distance: typeof req.body?.distance === "string" ? req.body.distance : "Worldwide",
          genderPreference: typeof req.body?.genderPreference === "string" ? req.body.genderPreference : "Everyone",
          intent: typeof req.body?.intent === "string" ? req.body.intent : "Any",
          region: typeof req.body?.region === "string" ? req.body.region : "All",
          verifiedOnly: typeof req.body?.verifiedOnly === "boolean" ? req.body.verifiedOnly : false,
          onlineOnly: typeof req.body?.onlineOnly === "boolean" ? req.body.onlineOnly : false,
          withPhotosOnly: typeof req.body?.withPhotosOnly === "boolean" ? req.body.withPhotosOnly : true,
          hiddenProfileIds: hiddenProfileIds ?? [],
          blockedProfileIds: blockedProfileIds ?? []
        },
        update: {
          preferredLanguage: typeof req.body?.language === "string" ? req.body.language : undefined,
          city: typeof req.body?.city === "string" ? req.body.city : undefined,
          notificationsOn,
          notifications: req.body?.notifications && typeof req.body.notifications === "object" ? nextNotifications : undefined,
          profileVisibility: req.body?.profileVisibility === "everyone" || req.body?.profileVisibility === "premium" || req.body?.profileVisibility === "none" ? req.body.profileVisibility : undefined,
          ageRange: typeof req.body?.ageRange === "string" ? req.body.ageRange : undefined,
          distance: typeof req.body?.distance === "string" ? req.body.distance : undefined,
          genderPreference: typeof req.body?.genderPreference === "string" ? req.body.genderPreference : undefined,
          intent: typeof req.body?.intent === "string" ? req.body.intent : undefined,
          region: typeof req.body?.region === "string" ? req.body.region : undefined,
          verifiedOnly: typeof req.body?.verifiedOnly === "boolean" ? req.body.verifiedOnly : undefined,
          onlineOnly: typeof req.body?.onlineOnly === "boolean" ? req.body.onlineOnly : undefined,
          withPhotosOnly: typeof req.body?.withPhotosOnly === "boolean" ? req.body.withPhotosOnly : undefined,
          hiddenProfileIds,
          blockedProfileIds
        }
      });

      if (settings.profileVisibility === "everyone" || settings.profileVisibility === "premium" || settings.profileVisibility === "none") {
        mutateDemoStore((store) => {
          const profile = store.profiles.find((item) => item.id === userId);
          if (profile) {
            profile.profileVisibility = normalizeProfileVisibility(settings.profileVisibility);
          }
          return profile;
        });
      }

      await syncDatabaseBlocksFromSettings(db, userId, blockedProfileIds);

      return res.json({ data: dbSettingsToPreference(settings) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Settings preference update failed", error)) {
        return res.status(500).json({ message: "Could not update settings preferences" });
      }
    }
  }

  if (!isPublicDemoProfileId(userId)) {
    return res.status(404).json({ message: "User not found" });
  }

  const updated = mutateDemoStore((store) => {
    let preference = store.userPreferences.find((item) => item.userId === userId);
    if (!preference) {
      preference = {
        userId,
        language: "English",
        city: "Oslo, Norway",
        profileVisibility: "everyone" as const,
        ageRange: "24-34",
        distance: "Worldwide",
        genderPreference: "Everyone",
        intent: "Any",
        region: "All",
        verifiedOnly: false,
        onlineOnly: false,
        withPhotosOnly: true,
        notifications: {
          Push: true,
          Email: false,
          Sounds: true,
          "Read receipts": true,
          "Online status": true
        },
        hiddenProfileIds: [],
        blockedProfileIds: [],
        updatedAt: nowIso()
      };
      store.userPreferences.push(preference);
    }

    if (typeof req.body?.language === "string") preference.language = req.body.language;
    if (typeof req.body?.city === "string") preference.city = req.body.city;
    if (req.body?.profileVisibility === "everyone" || req.body?.profileVisibility === "premium" || req.body?.profileVisibility === "none") {
      preference.profileVisibility = req.body.profileVisibility;
      const profile = store.profiles.find((item) => item.id === userId);
      if (profile) {
        profile.profileVisibility = req.body.profileVisibility;
      }
    }
    if (typeof req.body?.ageRange === "string") preference.ageRange = req.body.ageRange;
    if (typeof req.body?.distance === "string") preference.distance = req.body.distance;
    if (typeof req.body?.genderPreference === "string") preference.genderPreference = req.body.genderPreference;
    if (typeof req.body?.intent === "string") preference.intent = req.body.intent;
    if (typeof req.body?.region === "string") preference.region = req.body.region;
    if (typeof req.body?.verifiedOnly === "boolean") preference.verifiedOnly = req.body.verifiedOnly;
    if (typeof req.body?.onlineOnly === "boolean") preference.onlineOnly = req.body.onlineOnly;
    if (typeof req.body?.withPhotosOnly === "boolean") preference.withPhotosOnly = req.body.withPhotosOnly;
    if (req.body?.notifications && typeof req.body.notifications === "object") {
      preference.notifications = { "Online status": true, ...preference.notifications, ...normalizeNotificationUpdates(req.body.notifications) };
    }
    if (Array.isArray(req.body?.hiddenProfileIds)) {
      const hiddenProfileIds: string[] = req.body.hiddenProfileIds.filter((id: unknown): id is string => typeof id === "string");
      preference.hiddenProfileIds = Array.from(new Set(hiddenProfileIds));
    }
    if (Array.isArray(req.body?.blockedProfileIds)) {
      const blockedProfileIds: string[] = req.body.blockedProfileIds.filter((id: unknown): id is string => typeof id === "string");
      preference.blockedProfileIds = Array.from(new Set(blockedProfileIds));
    }
    preference.updatedAt = nowIso();
    return preference;
  });

  res.json({ data: updated });
});

apiRouter.get("/home", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const viewerId = getOptionalViewerId(req, authUser);
  const city = typeof req.query.city === "string" && req.query.city.trim().length > 0 ? req.query.city.trim() : undefined;
  const country = typeof req.query.country === "string" && req.query.country.trim().length > 0 ? req.query.country.trim() : undefined;

  const dbHome = await withDatabase(async (db) => {
    const [services, events, posts, questions, viewerProfile] = await Promise.all([
      db.service.findMany({
        where: { status: "PUBLISHED", owner: publicServiceOwnerRelationWhere() },
        orderBy: { createdAt: "desc" },
        take: 30
      }),
      db.event.findMany({
        where: { status: "PUBLISHED", organizer: publicDbUserRelationWhere() },
        include: { _count: { select: { attendees: true } } },
        orderBy: { startsAt: "asc" },
        take: 30
      }),
      db.post.findMany({
        where: { status: "PUBLISHED", ...dbPostVisibilityWhere(viewerId), ...dbPostNotHiddenByViewerWhere(viewerId), author: publicDbUserRelationWhere() },
        include: {
          author: { include: { profile: true, settings: true } },
          _count: { select: { comments: true, likes: true } }
        },
        orderBy: { createdAt: "desc" },
        take: 50
      }),
      db.question.findMany({
        where: { status: "PUBLISHED", author: publicDbUserRelationWhere() },
        include: { _count: { select: { answers: true } } },
        orderBy: { createdAt: "desc" },
        take: 30
      }),
      viewerId
        ? db.profile.findUnique({ where: { userId: viewerId }, select: { gender: true, interests: true } })
        : Promise.resolve(null)
    ]);

    const dbServices = (await withServiceReviewSummaries(db, services)).map(dbServiceToShared);
    const dbEvents = events.map(dbEventToShared);
    const dbFeed = posts.map((post) => ({
      ...dbPostToShared(post),
      author: post.author ? dbUserToSharedProfile(post.author) : undefined
    }));
    const dbQuestions = questions.map(dbQuestionToShared);
    const sortedQuestions = sortQuestionsByRelevance(dbQuestions, city);
    const nearYouQuestion = (city ? sortedQuestions.find((item) => item.city === city) : undefined) ?? sortedQuestions[0] ?? null;

    return {
      nearYouQuestion,
      recommendedServices: sortServicesByRelevance(dbServices, city, viewerProfile ?? undefined).slice(0, 6),
      upcomingEvents: sortEventsByRelevance(dbEvents, city).slice(0, 6),
      communityFeed: sortFeedByRelevance(dbFeed, city, country).slice(0, 8)
    };
  });

  if (dbHome) {
    return res.json({ data: dbHome });
  }

  const store = getDemoStore();
  const publicStoreServices = store.services.filter(isPublicDemoService);
  const publicStoreEvents = store.events.filter(isPublicDemoEvent);
  const publicStoreFeedPosts = store.feedPosts.filter(isPublicDemoFeedPost);
  const publicStoreQuestions = store.questions.filter(isPublicDemoQuestion);
  const viewerProfile = viewerId ? store.profiles.find((profile) => profile.id === viewerId) : undefined;
  const recommendedServices = sortServicesByRelevance(publicStoreServices, city, viewerProfile).slice(0, 6);
  const upcomingEvents = sortEventsByRelevance(publicStoreEvents, city).slice(0, 6);
  const communityFeed = sortFeedByRelevance(publicStoreFeedPosts, city, country).map(enrichFeedPost).slice(0, 8);
  const sortedQuestions = sortQuestionsByRelevance(publicStoreQuestions, city);
  const nearYouQuestion = enrichQuestion((city ? sortedQuestions.find((item) => item.city === city) : undefined) ?? sortedQuestions[0]);

  res.json({
    data: {
      nearYouQuestion,
      recommendedServices,
      upcomingEvents,
      communityFeed
    }
  });
});

apiRouter.get("/profiles/discover", async (req: Request, res: Response) => {
  const store = getDemoStore();
  const authUser = getRequestUser(req);
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const language = req.query.language;
  const city = req.query.city;
  const cityFilter = typeof city === "string" && city.trim().length > 0 ? city.trim() : undefined;
  const languageFilter = typeof language === "string" && language.trim().length > 0 ? language.trim() : undefined;
  const limit = parseListLimit(req.query.limit);

  const dbProfiles = await withDatabase(async (db) => {
    const users = await db.user.findMany({
      where: {
        AND: [
          publicDbUserWhere(),
          {
            id: authUser ? { not: authUser.userId } : undefined,
            profile: cityFilter ? { city: { equals: cityFilter, mode: "insensitive" } } : undefined
          }
        ]
      },
      include: { profile: true, settings: true },
      orderBy: { createdAt: "desc" },
      take: limit
    });
    return sortProfilesByRelevance(
      users.map(dbUserToSharedProfile),
      cityFilter,
      languageFilter
    );
  });

  if (dbProfiles) {
    return res.json({ data: dbProfiles });
  }

  const filtered = sortProfilesByRelevance(
    store.profiles.filter((profile) => isPublicSharedProfile(profile) && !participantIdsMatch(authUser?.userId ?? "", profile.id)),
    cityFilter,
    languageFilter
  ).slice(0, limit);

  return res.json({ data: filtered });
});

apiRouter.get("/profiles/:id", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const selfProfileId = authUser?.userId ?? "u1";
  const profileId = normalizeRequestedProfileId(req.params.id, authUser);
  const dbProfile = await withDatabase(async (db) => {
    const user = await db.user.findFirst({
      where: getDbUserByUserOrProfileIdWhere(profileId),
      include: { profile: true, settings: true }
    });
    return user ? dbUserToSharedProfile(user) : null;
  });

  if (dbProfile) {
    if (!participantIdsMatch(selfProfileId, dbProfile.id) && !isPublicSharedProfile(dbProfile)) {
      return res.status(404).json({ message: "Profile not found" });
    }
    const isOwnProfile = participantIdsMatch(selfProfileId, dbProfile.id);
    return res.json({ data: isOwnProfile ? toCurrentRorkProfile(dbProfile, selfProfileId) : toRorkProfile(dbProfile, 0, selfProfileId) });
  }

  if (isProductionDatabaseAuthoritative()) {
    return res.status(404).json({ message: "Profile not found" });
  }

  const lookupIds = [req.params.id, profileId, profileId.replace(/^u/, ""), req.params.id.replace(/^api-person-/, "").replace(/^u/, "")];
  const lookupIdSet = new Set(lookupIds);
  const store = getDemoStore();
  const profile = store.profiles.find((item) => lookupIdSet.has(item.id) || lookupIdSet.has(item.id.replace(/^u/, "")));
  if (!profile || (!participantIdsMatch(selfProfileId, profile.id) && !isPublicSharedProfile(profile))) {
    return res.status(404).json({ message: "Profile not found" });
  }

  const isOwnProfile = participantIdsMatch(selfProfileId, profile.id);
  return res.json({ data: isOwnProfile ? toCurrentRorkProfile(profile, selfProfileId) : toRorkProfile(profile, store.profiles.findIndex((item) => item.id === profile.id), selfProfileId) });
});

apiRouter.get("/profiles/:id/social", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const profileId = normalizeRequestedProfileId(req.params.id, authUser);
  const requestedMode = req.query.mode;
  const mode = requestedMode === "following" || requestedMode === "connections" ? requestedMode : "followers";
  const limit = parseListLimit(req.query.limit);
  const db = getPrisma();
  const requesterId = authUser?.userId ?? "u1";

  if (db) {
    try {
      const [profileExists, requesterSettings] = await Promise.all([
        db.user.findFirst({
          where: getDbUserByUserOrProfileIdWhere(profileId),
          include: { profile: true, settings: true }
        }),
        db.userSettings.findUnique({
          where: { userId: requesterId },
          select: { hiddenProfileIds: true, blockedProfileIds: true }
        })
      ]);
      if (!profileExists) {
        return res.status(404).json({ message: "Profile not found" });
      }
      const ownerProfile = dbUserToSharedProfile(profileExists);
      if (!participantIdsMatch(requesterId, ownerProfile.id) && !isPublicSharedProfile(ownerProfile)) {
        return res.status(404).json({ message: "Profile not found" });
      }

      const ownerId = profileExists.id;
      const socialIds = mode === "connections"
        ? (await db.profileConnection.findMany({
          where: { actorId: ownerId },
          orderBy: { createdAt: "desc" },
          select: { targetId: true },
          take: limit
        })).map((connection) => connection.targetId)
        : (await db.profileFollow.findMany({
          where: mode === "followers" ? { followingId: ownerId } : { followerId: ownerId },
          orderBy: { createdAt: "desc" },
          select: { followerId: true, followingId: true },
          take: limit
        })).map((follow) => mode === "followers" ? follow.followerId : follow.followingId);
      const users = socialIds.length > 0
        ? await db.user.findMany({
          where: { id: { in: socialIds }, ...publicDbUserWhere() },
          include: { profile: true, settings: true }
        })
        : [];
      const usersById = new Map(users.map((user) => [user.id, user]));
      const profilesById = new Map(users.map((user) => [user.id, dbUserToSharedProfile(user)]));
      const profiles = socialIds
        .map((id) => {
          const user = usersById.get(id);
          const profile = profilesById.get(id);
          if (!user || !profile) {
            return null;
          }
          return canRequesterSeeProfile(
            requesterId,
            profile.id,
            requesterSettings?.hiddenProfileIds,
            requesterSettings?.blockedProfileIds,
            user.settings?.blockedProfileIds
          )
            ? profile
            : null;
        })
        .filter((profile): profile is NonNullable<typeof profile> => Boolean(profile))
        .map((profile, index) => toRorkProfile(profile, index, "__social-list__"));

      return res.json({ data: profiles });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Profile social lookup failed", error)) {
        return res.status(500).json({ message: "Could not load profile social list" });
      }
    }
  }

  const profile = findDemoProfileById(req.params.id);
  if (!profile || (!participantIdsMatch(requesterId, profile.id) && !isPublicSharedProfile(profile))) {
    return res.status(404).json({ message: "Profile not found" });
  }

  const store = getDemoStore();
  const preferenceByUserId = new Map(store.userPreferences.map((preference) => [normalizeParticipantId(preference.userId), preference]));
  const requesterPreference = preferenceByUserId.get(normalizeParticipantId(requesterId));
  const socialIds = mode === "connections"
    ? store.profileConnections
      .filter((connection) => participantIdsMatch(connection.actorId, profile.id))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((connection) => connection.targetId)
    : store.profileFollows
      .filter((follow) => mode === "followers"
        ? participantIdsMatch(follow.followingId, profile.id)
        : participantIdsMatch(follow.followerId, profile.id))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((follow) => mode === "followers" ? follow.followerId : follow.followingId);

  const demoProfiles = socialIds
    .map((socialId) => store.profiles.find((item) => participantIdsMatch(item.id, socialId)))
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .filter((item) => {
      const profilePreference = preferenceByUserId.get(normalizeParticipantId(item.id));
      return (
        isPublicSharedProfile(item)
        && !participantIdsMatch(item.id, profile.id)
        && canRequesterSeeProfile(
          requesterId,
          item.id,
          requesterPreference?.hiddenProfileIds,
          requesterPreference?.blockedProfileIds,
          profilePreference?.blockedProfileIds
        )
      );
    })
    .slice(0, limit)
    .map((item, index) => toRorkProfile(item, index, "__social-list__"));
  return res.json({ data: demoProfiles });
});

apiRouter.post("/profiles/:id/follow", async (req: Request, res: Response) => {
  const store = getDemoStore();
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const targetId = normalizeRequestedProfileId(req.params.id, authUser);
  const actorId = authUser.userId;
  const following = req.body?.following;
  if (typeof following !== "boolean") {
    return res.status(400).json({ message: "Follow state is required" });
  }
  if (participantIdsMatch(actorId, targetId)) {
    return res.status(400).json({ message: "Users cannot follow themselves" });
  }

  const db = getPrisma();

  if (db) {
    try {
      const [target, actor, actorSettings, targetSettings] = await Promise.all([
        db.user.findFirst({ where: { AND: [getDbUserByUserOrProfileIdWhere(targetId), publicDbUserWhere()] }, select: { id: true, displayName: true } }),
        db.user.findFirst({ where: { id: actorId, ...publicDbUserWhere() }, select: { id: true, displayName: true } }),
        db.userSettings.findUnique({ where: { userId: actorId }, select: { blockedProfileIds: true } }),
        db.user.findFirst({ where: getDbUserByUserOrProfileIdWhere(targetId), select: { settings: { select: { blockedProfileIds: true } } } })
      ]);

      if (!target) {
        return res.status(404).json({ message: "Profile not found" });
      }

      if (!actor) {
        return res.status(404).json({ message: "Actor not found" });
      }
      if (participantIdsMatch(actor.id, target.id)) {
        return res.status(400).json({ message: "Users cannot follow themselves" });
      }

      const blockConflict = getProfileBlockConflict(actorSettings?.blockedProfileIds, targetSettings?.settings?.blockedProfileIds, actor.id, target.id);
      if (following && blockConflict) {
        return res.status(403).json({ message: blockConflict });
      }

      if (following) {
        const existingFollow = await db.profileFollow.findUnique({
          where: { followerId_followingId: { followerId: actor.id, followingId: target.id } },
          select: { id: true }
        });
        await db.profileFollow.upsert({
          where: { followerId_followingId: { followerId: actor.id, followingId: target.id } },
          update: {},
          create: { followerId: actor.id, followingId: target.id }
        });
        if (!existingFollow) {
          await createDatabaseNotification(db, {
            userId: target.id,
            type: "FOLLOW",
            entityType: "profile",
            entityId: actor.id,
            title: "New follower",
            body: `${actor.displayName} followed you.`
          });
        }
      } else {
        await db.profileFollow.deleteMany({ where: { followerId: actor.id, followingId: target.id } });
      }

      return res.status(201).json({
        data: {
          profileId: target.id,
          following,
          actorId: actor.id
        }
      });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Profile follow failed", error)) {
        return res.status(500).json({ message: "Could not update follow" });
      }
    }
  }

  const target = findDemoProfileById(req.params.id);
  const actor = findDemoProfileById(actorId);

  if (!target || !isPublicSharedProfile(target)) {
    return res.status(404).json({ message: "Profile not found" });
  }
  if (!actor || !isPublicSharedProfile(actor)) {
    return res.status(404).json({ message: "Actor not found" });
  }

  const actorPreference = store.userPreferences.find((item) => participantIdsMatch(item.userId, actorId));
  const targetPreference = store.userPreferences.find((item) => participantIdsMatch(item.userId, target.id));
  const blockConflict = getProfileBlockConflict(actorPreference?.blockedProfileIds, targetPreference?.blockedProfileIds, actorId, target.id);
  if (following && blockConflict) {
    return res.status(403).json({ message: blockConflict });
  }

  mutateDemoStore((store) => {
    store.profileFollows = store.profileFollows.filter((item) => (
      !participantIdsMatch(item.followerId, actorId) || !participantIdsMatch(item.followingId, target.id)
    ));
    if (following) {
      store.profileFollows.unshift({
        id: `follow-${normalizeParticipantId(actorId)}-${normalizeParticipantId(target.id)}`,
        followerId: actorId,
        followingId: target.id,
        createdAt: new Date().toISOString()
      });
    }
  });

  if (following) {
    createNotificationOnce({
      type: "follow",
      entityType: "profile",
      entityId: actor?.id ?? actorId,
      title: "New follower",
      body: `${actor?.name ?? "A member"} followed you.`,
      userId: target.id
    });
  }

  res.status(201).json({
    data: {
      profileId: target.id,
      following,
      actorId
    }
  });
});

apiRouter.post("/profiles/:id/connect", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }
  if (rejectNonObjectBody(req, res)) {
    return;
  }

  const targetId = normalizeRequestedProfileId(req.params.id, authUser);
  const actorId = authUser.userId;
  const connected = req.body?.connected !== false;
  if (participantIdsMatch(actorId, targetId)) {
    return res.status(400).json({ message: "Users cannot connect with themselves" });
  }
  const db = getPrisma();

  if (db) {
    try {
      const [target, actor, actorSettings, targetSettings] = await Promise.all([
        db.user.findFirst({ where: { AND: [getDbUserByUserOrProfileIdWhere(targetId), publicDbUserWhere()] }, select: { id: true, displayName: true } }),
        db.user.findFirst({ where: { id: actorId, ...publicDbUserWhere() }, select: { id: true, displayName: true } }),
        db.userSettings.findUnique({ where: { userId: actorId }, select: { blockedProfileIds: true } }),
        db.user.findFirst({ where: getDbUserByUserOrProfileIdWhere(targetId), select: { settings: { select: { blockedProfileIds: true } } } })
      ]);

      if (!target) {
        return res.status(404).json({ message: "Profile not found" });
      }

      if (!actor) {
        return res.status(404).json({ message: "Actor not found" });
      }
      if (participantIdsMatch(actor.id, target.id)) {
        return res.status(400).json({ message: "Users cannot connect with themselves" });
      }

      const blockConflict = getProfileBlockConflict(actorSettings?.blockedProfileIds, targetSettings?.settings?.blockedProfileIds, actor.id, target.id);
      if (connected && blockConflict) {
        return res.status(403).json({ message: blockConflict });
      }

      if (!connected) {
        await Promise.all([
          db.profileConnection.deleteMany({ where: { actorId: actor.id, targetId: target.id } }),
          db.notification.deleteMany({
            where: {
              userId: target.id,
              type: "CONNECT",
              entityType: "profile",
              entityId: actor.id
            }
          })
        ]);
        return res.status(201).json({
          data: {
            profileId: target.id,
            connected: false,
            actorId: actor.id
          }
        });
      }

      const existingConnection = await db.profileConnection.findUnique({
        where: { actorId_targetId: { actorId: actor.id, targetId: target.id } },
        select: { id: true }
      });
      await db.profileConnection.upsert({
        where: { actorId_targetId: { actorId: actor.id, targetId: target.id } },
        update: {},
        create: { actorId: actor.id, targetId: target.id }
      });
      if (!existingConnection) {
        await createDatabaseNotification(db, {
          userId: target.id,
          type: "CONNECT",
          entityType: "profile",
          entityId: actor.id,
          title: "Connection started",
          body: `${actor.displayName} connected with you.`
        });
      }

      return res.status(201).json({
        data: {
          profileId: target.id,
          connected: true,
          actorId: actor.id
        }
      });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Profile connect failed", error)) {
        return res.status(500).json({ message: "Could not update connection" });
      }
    }
  }

  const target = findDemoProfileById(req.params.id);
  const actor = findDemoProfileById(actorId);

  if (!target || !isPublicSharedProfile(target)) {
    return res.status(404).json({ message: "Profile not found" });
  }
  if (!actor || !isPublicSharedProfile(actor)) {
    return res.status(404).json({ message: "Actor not found" });
  }

  const store = getDemoStore();
  const actorPreference = store.userPreferences.find((item) => participantIdsMatch(item.userId, actorId));
  const targetPreference = store.userPreferences.find((item) => participantIdsMatch(item.userId, target.id));
  const blockConflict = getProfileBlockConflict(actorPreference?.blockedProfileIds, targetPreference?.blockedProfileIds, actorId, target.id);
  if (connected && blockConflict) {
    return res.status(403).json({ message: blockConflict });
  }

  mutateDemoStore((store) => {
    store.profileConnections = store.profileConnections.filter((item) => (
      !participantIdsMatch(item.actorId, actorId) || !participantIdsMatch(item.targetId, target.id)
    ));
    if (connected) {
      store.profileConnections.unshift({
        id: `connection-${normalizeParticipantId(actorId)}-${normalizeParticipantId(target.id)}`,
        actorId,
        targetId: target.id,
        createdAt: new Date().toISOString()
      });
    }
  });

  if (!connected) {
    res.status(201).json({
      data: {
        profileId: target.id,
        connected: false,
        actorId
      }
    });
    return;
  }

  createNotificationOnce({
    type: "connect",
    entityType: "profile",
    entityId: actor?.id ?? actorId,
    title: "Connection started",
    body: `${actor?.name ?? "A member"} connected with you.`,
    userId: target.id
  });

  res.status(201).json({
    data: {
      profileId: target.id,
      connected: true,
      actorId
    }
  });
});

apiRouter.get("/dating-actions", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = authUser.userId;
  const db = getPrisma();

  if (db) {
    try {
      const actions = await db.datingAction.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        select: { userId: true, targetId: true, action: true, createdAt: true }
      });
      return res.json({
        data: actions.map((action) => ({
          userId: action.userId,
          profileId: action.targetId,
          action: action.action,
          createdAt: action.createdAt.toISOString()
        }))
      });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Dating actions list failed", error)) {
        return res.status(500).json({ message: "Could not load dating actions" });
      }
    }
  }

  const store = getDemoStore();
  const preference = getOrCreateUserPreference(userId);
  const connectionActions = store.profileConnections
    .filter((item) => participantIdsMatch(item.actorId, userId))
    .map((item) => ({
      userId,
      profileId: item.targetId,
      action: "like",
      createdAt: item.createdAt
    }));
  const passActions = (preference.hiddenProfileIds ?? []).map((profileId) => ({
    userId,
    profileId,
    action: "pass",
    createdAt: nowIso()
  }));

  return res.json({ data: [...connectionActions, ...passActions] });
});

apiRouter.post("/dating-actions", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }
  if (rejectNonObjectBody(req, res)) {
    return;
  }

  const userId = authUser.userId;
  const targetInput = trimmedString(req.body?.profileId ?? req.body?.targetId);
  const action = normalizeDatingAction(req.body?.action);

  if (!targetInput || !action) {
    return res.status(400).json({ message: "profileId and action are required" });
  }

  const targetId = normalizeRequestedProfileId(targetInput, authUser);
  if (participantIdsMatch(userId, targetId)) {
    return res.status(400).json({ message: "Users cannot swipe on themselves" });
  }

  const db = getPrisma();
  if (db) {
    try {
      const [actor, target, actorSettings, targetSettings] = await Promise.all([
        db.user.findFirst({ where: { id: userId, ...publicDbUserWhere() }, select: { id: true } }),
        db.user.findFirst({ where: { AND: [getDbUserByUserOrProfileIdWhere(targetId), publicDbUserWhere()] }, select: { id: true } }),
        db.userSettings.findUnique({ where: { userId }, select: { blockedProfileIds: true } }),
        db.user.findFirst({ where: getDbUserByUserOrProfileIdWhere(targetId), select: { settings: { select: { blockedProfileIds: true } } } })
      ]);

      if (!actor) {
        return res.status(404).json({ message: "User not found" });
      }
      if (!target) {
        return res.status(404).json({ message: "Profile not found" });
      }
      if (participantIdsMatch(actor.id, target.id)) {
        return res.status(400).json({ message: "Users cannot swipe on themselves" });
      }

      const blockConflict = getProfileBlockConflict(actorSettings?.blockedProfileIds, targetSettings?.settings?.blockedProfileIds, actor.id, target.id);
      if (blockConflict) {
        return res.status(403).json({ message: blockConflict });
      }

      const savedAction = await db.datingAction.upsert({
        where: { userId_targetId: { userId: actor.id, targetId: target.id } },
        update: { action },
        create: { userId: actor.id, targetId: target.id, action },
        select: { userId: true, targetId: true, action: true, createdAt: true }
      });

      return res.status(201).json({
        data: {
          userId: savedAction.userId,
          profileId: savedAction.targetId,
          action: savedAction.action,
          createdAt: savedAction.createdAt.toISOString()
        }
      });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Dating action save failed", error)) {
        return res.status(500).json({ message: "Could not save dating action" });
      }
    }
  }

  const target = findDemoProfileById(targetId);
  if (!target || !isPublicSharedProfile(target)) {
    return res.status(404).json({ message: "Profile not found" });
  }

  if (action === "like" || action === "superlike") {
    mutateDemoStore((store) => {
      store.profileConnections = store.profileConnections.filter((item) => (
        !participantIdsMatch(item.actorId, userId) || !participantIdsMatch(item.targetId, target.id)
      ));
      store.profileConnections.unshift({
        id: `connection-${normalizeParticipantId(userId)}-${normalizeParticipantId(target.id)}`,
        actorId: userId,
        targetId: target.id,
        createdAt: nowIso()
      });
    });
  }

  return res.status(201).json({
    data: {
      userId,
      profileId: target.id,
      action,
      createdAt: nowIso()
    }
  });
});

apiRouter.delete("/dating-actions/:id", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = authUser.userId;
  const targetId = normalizeRequestedProfileId(req.params.id, authUser);
  const db = getPrisma();

  if (db) {
    try {
      const target = await db.user.findFirst({ where: getDbUserByUserOrProfileIdWhere(targetId), select: { id: true } });
      if (!target) {
        return res.status(404).json({ message: "Profile not found" });
      }
      await db.datingAction.deleteMany({ where: { userId, targetId: target.id } });
      return res.status(200).json({ data: { userId, profileId: target.id, removed: true } });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Dating action delete failed", error)) {
        return res.status(500).json({ message: "Could not remove dating action" });
      }
    }
  }

  mutateDemoStore((store) => {
    store.profileConnections = store.profileConnections.filter((item) => (
      !participantIdsMatch(item.actorId, userId) || !participantIdsMatch(item.targetId, targetId)
    ));
  });

  return res.status(200).json({ data: { userId, profileId: targetId, removed: true } });
});

apiRouter.delete("/dating-actions", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = authUser.userId;
  const db = getPrisma();

  if (db) {
    try {
      await db.datingAction.deleteMany({ where: { userId } });
      return res.status(200).json({ data: { userId, removed: true } });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Dating actions clear failed", error)) {
        return res.status(500).json({ message: "Could not clear dating actions" });
      }
    }
  }

  mutateDemoStore((store) => {
    store.profileConnections = store.profileConnections.filter((item) => !participantIdsMatch(item.actorId, userId));
  });

  return res.status(200).json({ data: { userId, removed: true } });
});

apiRouter.get("/feed", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const viewerId = getOptionalViewerId(req, authUser);
  const limit = parseListLimit(req.query.limit);
  const offset = parseListOffset(req.query.offset);
  const city = req.query.city;
  const country = req.query.country;
  const cityFilter = typeof city === "string" && city.trim().length > 0 ? city.trim() : undefined;
  const countryFilter = typeof country === "string" && country.trim().length > 0 ? country.trim() : undefined;
  const searchFilter = typeof req.query.query === "string" ? req.query.query : typeof req.query.q === "string" ? req.query.q : undefined;
  const tagFilter = typeof req.query.tag === "string" ? req.query.tag : undefined;
  const authorIdFilter = typeof req.query.authorId === "string" && req.query.authorId.trim().length > 0 ? normalizeUserId(req.query.authorId.trim()) : undefined;
  const likedOnly = req.query.likedOnly === "true" || req.query.liked === "true";
  const hasInMemoryFeedFilters = Boolean(searchFilter || tagFilter);
  const databaseTextSearchFilter = tagFilter || searchFilter?.trim().startsWith("#")
    ? undefined
    : getCaseInsensitiveContainsFilter(searchFilter);
  const databaseHashtagSearchFilter = tagFilter
    ? getCaseInsensitiveRawContainsFilter(`#${normalizeSearchText(tagFilter)}`)
    : searchFilter?.trim().startsWith("#")
      ? getCaseInsensitiveRawContainsFilter(`#${normalizeSearchText(searchFilter)}`)
      : undefined;

  if (likedOnly && !viewerId) {
    return res.json({ data: [] });
  }

  const dbFeed = await withDatabase(async (db) => {
    const useDatabasePagination = !hasInMemoryFeedFilters && !viewerId;
    const viewerSettings = viewerId
      ? await db.userSettings.findUnique({ where: { userId: viewerId }, select: { hiddenProfileIds: true, blockedProfileIds: true } })
      : null;
    const posts = await db.post.findMany({
      where: {
        status: "PUBLISHED",
        ...dbPostVisibilityWhere(viewerId),
        ...dbPostNotHiddenByViewerWhere(viewerId),
        authorId: authorIdFilter,
        author: publicDbUserRelationWhere(),
        likes: likedOnly && viewerId ? { some: { userId: viewerId } } : undefined,
        city: cityFilter ? { equals: cityFilter, mode: "insensitive" } : undefined,
        country: countryFilter ? { equals: countryFilter, mode: "insensitive" } : undefined,
        AND: databaseTextSearchFilter ? [{
          OR: [
            { caption: databaseTextSearchFilter },
            { city: databaseTextSearchFilter },
            { country: databaseTextSearchFilter },
            { language: databaseTextSearchFilter }
          ]
        }] : databaseHashtagSearchFilter ? [{
          caption: databaseHashtagSearchFilter
        }] : undefined
      },
      include: {
        author: { include: { profile: true, settings: true } },
        _count: { select: { comments: true, likes: true } }
      },
      orderBy: { createdAt: "desc" },
      skip: useDatabasePagination ? offset : undefined,
      take: useDatabasePagination ? limit : Math.min(offset + getUnfilteredMarketplaceTake(limit, hasInMemoryFeedFilters || Boolean(viewerId)), 5000)
    });
    const postAuthorBlockedIdsByPostId = new Map(posts.map((post) => [post.id, post.author?.settings?.blockedProfileIds]));
    const visiblePosts = posts.map((post) => ({
        ...dbPostToShared(post),
        author: post.author ? dbUserToSharedProfile(post.author) : undefined
      }))
      .filter((post) => (
        isPublicSharedProfile(post.author)
        && (!viewerId || canRequesterSeeProfile(
          viewerId,
          post.authorId,
          viewerSettings?.hiddenProfileIds,
          viewerSettings?.blockedProfileIds,
          postAuthorBlockedIdsByPostId.get(post.id)
        ))
      ));
    const filteredPosts = filterFeedForMarketplace(
      visiblePosts,
      { city: cityFilter, country: countryFilter, query: searchFilter, tag: tagFilter, limit, offset: useDatabasePagination ? 0 : offset }
    );

    const postIds = filteredPosts.map((post) => post.id);
    const [visibleCommentGroups, likedPosts, savedPosts] = postIds.length > 0
      ? await Promise.all([
        db.postComment.groupBy({
          by: ["postId"],
          where: { postId: { in: postIds }, status: "PUBLISHED", author: publicDbUserRelationWhere() },
          _count: { _all: true }
        }),
        viewerId ? db.postLike.findMany({
          where: { userId: viewerId, postId: { in: postIds } },
          select: { postId: true }
        }) : Promise.resolve([]),
        viewerId ? db.savedItem.findMany({
          where: { userId: viewerId, entityType: "POST", entityId: { in: postIds } },
          select: { entityId: true }
        }) : Promise.resolve([])
      ])
      : [[], [], []];
    const visibleCommentCounts = new Map(visibleCommentGroups.map((group) => [group.postId, group._count._all]));
    const likedPostIds = new Set(likedPosts.map((item) => item.postId));
    const savedPostIds = new Set(savedPosts.map((item) => item.entityId));

    return filteredPosts.map((post) => ({
      ...post,
      comments: visibleCommentCounts.get(post.id) ?? 0,
      liked: likedPostIds.has(post.id),
      saved: savedPostIds.has(post.id)
    }));
  });

  if (dbFeed) {
    return res.json({ data: dbFeed });
  }

  const store = getDemoStore();
  const feed = filterFeedForMarketplace(store.feedPosts
    .filter((post) => canDemoRequesterSeeFeedPost(viewerId ?? undefined, post))
    .filter((post) => !authorIdFilter || participantIdsMatch(post.authorId, authorIdFilter))
    .filter((post) => !likedOnly || isDemoPostLikedBy(post, viewerId))
    .filter((post) => !viewerId || canDemoRequesterInteractWithProfileOwner(viewerId, post.authorId))
    .map(enrichFeedPost), {
    city: cityFilter,
    country: countryFilter,
    query: searchFilter,
    tag: tagFilter,
    limit,
    offset
  }).map((post) => ({
    ...post,
    liked: isDemoPostLikedBy(post, viewerId),
    saved: viewerId ? store.savedItems.some((item) => item.userId === viewerId && item.entityType === "post" && item.entityId === post.id) : false
  }));

  return res.json({ data: feed });
});

apiRouter.get("/feed/hidden", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = normalizeLiveUserId(authUser.userId);
  const db = getPrisma();
  if (!db) {
    return res.json({ data: [] });
  }

  try {
    const user = await requireActiveDatabaseUser(db, userId, res);
    if (!user) {
      return;
    }

    const hiddenPosts = await db.postHide.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      select: { postId: true }
    });
    return res.json({ data: hiddenPosts.map((item) => item.postId) });
  } catch (error) {
    if (!shouldUseDemoFallbackOnDatabaseError("Hidden feed lookup failed", error)) {
      return res.status(500).json({ message: "Could not load hidden posts" });
    }
  }

  return res.json({ data: [] });
});

apiRouter.post("/feed/:id/hide", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = normalizeLiveUserId(authUser.userId);
  const postLookupIds = getFeedPostLookupIds(req.params.id);
  const db = getPrisma();
  if (!db) {
    return res.status(503).json({ message: "Database required to hide posts" });
  }

  try {
    const user = await requireActiveDatabaseUser(db, userId, res);
    if (!user) {
      return;
    }

    const post = await db.post.findFirst({
      where: { id: { in: postLookupIds }, status: "PUBLISHED", ...dbPostVisibilityWhere(userId), author: publicDbUserRelationWhere() },
      select: { id: true, authorId: true, author: { select: { settings: { select: { blockedProfileIds: true } } } } }
    });
    if (!post) {
      return res.status(404).json({ message: "Post not found" });
    }

    const requesterSettings = await db.userSettings.findUnique({ where: { userId }, select: { hiddenProfileIds: true, blockedProfileIds: true } });
    if (!canRequesterSeeProfile(userId, post.authorId, requesterSettings?.hiddenProfileIds, requesterSettings?.blockedProfileIds, post.author?.settings?.blockedProfileIds)) {
      return res.status(404).json({ message: "Post not found" });
    }

    await db.postHide.upsert({
      where: { userId_postId: { userId, postId: post.id } },
      update: {},
      create: { userId, postId: post.id }
    });
    return res.status(200).json({ data: { postId: post.id, hidden: true } });
  } catch (error) {
    if (!shouldUseDemoFallbackOnDatabaseError("Post hide failed", error)) {
      return res.status(500).json({ message: "Could not hide post" });
    }
  }

  return res.status(503).json({ message: "Database required to hide posts" });
});

apiRouter.delete("/feed/:id/hide", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = normalizeLiveUserId(authUser.userId);
  const postLookupIds = getFeedPostLookupIds(req.params.id);
  const db = getPrisma();
  if (!db) {
    return res.status(503).json({ message: "Database required to unhide posts" });
  }

  try {
    const user = await requireActiveDatabaseUser(db, userId, res);
    if (!user) {
      return;
    }

    const deleted = await db.postHide.deleteMany({
      where: { userId, postId: { in: postLookupIds } }
    });
    return res.status(200).json({ data: { postId: req.params.id, hidden: false, removed: deleted.count > 0 } });
  } catch (error) {
    if (!shouldUseDemoFallbackOnDatabaseError("Post unhide failed", error)) {
      return res.status(500).json({ message: "Could not unhide post" });
    }
  }

  return res.status(503).json({ message: "Database required to unhide posts" });
});

apiRouter.get("/feed/:id", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const viewerId = getOptionalViewerId(req, authUser);
  const postLookupIds = getFeedPostLookupIds(req.params.id);
  let dbPostMatched = false;

  const dbPost = await withDatabase(async (db) => {
    const post = await db.post.findFirst({
      where: { id: { in: postLookupIds }, ...dbPostVisibilityWhere(viewerId), ...dbPostNotHiddenByViewerWhere(viewerId) },
      include: {
        author: { include: { profile: true, settings: true } },
        _count: { select: { comments: true, likes: true } }
      }
    });

    if (!post || post.status !== "PUBLISHED") {
      return null;
    }
    dbPostMatched = true;

    const author = post.author ? dbUserToSharedProfile(post.author) : undefined;
    if (!isPublicSharedProfile(author)) {
      return null;
    }
    const viewerSettings = viewerId
      ? await db.userSettings.findUnique({ where: { userId: viewerId }, select: { hiddenProfileIds: true, blockedProfileIds: true } })
      : null;
    if (viewerId && !canRequesterSeeProfile(
      viewerId,
      post.authorId,
      viewerSettings?.hiddenProfileIds,
      viewerSettings?.blockedProfileIds,
      post.author?.settings?.blockedProfileIds
    )) {
      return null;
    }

    const [visibleCommentCount, likedPost, savedPost] = await Promise.all([
      db.postComment.count({
        where: { postId: post.id, status: "PUBLISHED", author: publicDbUserRelationWhere() }
      }),
      viewerId
        ? db.postLike.findUnique({ where: { postId_userId: { postId: post.id, userId: viewerId } }, select: { id: true } })
        : Promise.resolve(null),
      viewerId
        ? db.savedItem.findFirst({ where: { userId: viewerId, entityType: "POST", entityId: post.id }, select: { id: true } })
        : Promise.resolve(null)
    ]);

    return {
      ...dbPostToShared(post),
      author,
      comments: visibleCommentCount,
      liked: Boolean(likedPost),
      saved: Boolean(savedPost)
    };
  });

  if (dbPost) {
    return res.json({ data: dbPost });
  }
  if (dbPostMatched) {
    return res.status(404).json({ message: "Post not found" });
  }

  if (isProductionDatabaseAuthoritative()) {
    return res.status(404).json({ message: "Post not found" });
  }

  const store = getDemoStore();
  const postLookupIdSet = new Set(postLookupIds);
  const post = store.feedPosts.find((item) => postLookupIdSet.has(item.id));
  if (!post || !canDemoRequesterSeeFeedPost(viewerId ?? undefined, post)) {
    return res.status(404).json({ message: "Post not found" });
  }
  if (viewerId) {
    const viewerPreference = store.userPreferences.find((preference) => participantIdsMatch(preference.userId, viewerId));
    const authorPreference = store.userPreferences.find((preference) => participantIdsMatch(preference.userId, post.authorId));
    if (!canRequesterSeeProfile(viewerId, post.authorId, viewerPreference?.hiddenProfileIds, viewerPreference?.blockedProfileIds, authorPreference?.blockedProfileIds)) {
      return res.status(404).json({ message: "Post not found" });
    }
  }

  return res.json({
    data: {
      ...enrichFeedPost(post),
      liked: isDemoPostLikedBy(post, viewerId),
      saved: viewerId ? store.savedItems.some((item) => item.userId === viewerId && item.entityType === "post" && item.entityId === post.id) : false
    }
  });
});

apiRouter.get("/feed/:id/comments", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const viewerId = getOptionalViewerId(req, authUser);
  const limit = parseListLimit(req.query.limit);
  const postLookupIds = getFeedPostLookupIds(req.params.id);

  const dbComments = await withDatabase(async (db) => {
    const post = await db.post.findFirst({
      where: { id: { in: postLookupIds }, ...dbPostVisibilityWhere(viewerId), ...dbPostNotHiddenByViewerWhere(viewerId) },
      include: { author: { include: { profile: true, settings: true } } }
    });
    const postAuthor = post?.author ? dbUserToSharedProfile(post.author) : undefined;
    if (!post || post.status !== "PUBLISHED" || !isPublicSharedProfile(postAuthor)) {
      return [];
    }
    const viewerSettings = viewerId
      ? await db.userSettings.findUnique({ where: { userId: viewerId }, select: { hiddenProfileIds: true, blockedProfileIds: true } })
      : null;
    if (viewerId && !canRequesterSeeProfile(
      viewerId,
      post.authorId,
      viewerSettings?.hiddenProfileIds,
      viewerSettings?.blockedProfileIds,
      post.author?.settings?.blockedProfileIds
    )) {
      return [];
    }

    const comments = (await db.postComment.findMany({
      where: { postId: post.id, status: "PUBLISHED" },
      include: { author: { include: { profile: true, settings: true } } },
      orderBy: { createdAt: "desc" },
      take: limit
    })).filter((comment) => (
      isPublicSharedProfile(comment.author ? dbUserToSharedProfile(comment.author) : undefined)
      && (!viewerId || canRequesterSeeProfile(
        viewerId,
        comment.authorId,
        viewerSettings?.hiddenProfileIds,
        viewerSettings?.blockedProfileIds,
        comment.author?.settings?.blockedProfileIds
      ))
    ));

    const commentIds = comments.map((comment) => comment.id);
    const likedCommentIds = viewerId && commentIds.length > 0
      ? new Set((await db.postCommentLike.findMany({
        where: { userId: viewerId, commentId: { in: commentIds } },
        select: { commentId: true }
      })).map((like) => like.commentId))
      : new Set<string>();

    return comments.map((comment) => ({
      ...dbPostCommentToShared(comment),
      liked: likedCommentIds.has(comment.id)
    }));
  });

  if (dbComments) {
    return res.json({ data: dbComments });
  }

  const postLookupIdSet = new Set(postLookupIds);
  const store = getDemoStore();
  const demoPost = store.feedPosts.find((item) => postLookupIdSet.has(item.id));
  if (!demoPost || !isPublicDemoFeedPost(demoPost)) {
    return res.json({ data: [] });
  }
  if (viewerId && !canDemoRequesterInteractWithProfileOwner(viewerId, demoPost.authorId)) {
    return res.json({ data: [] });
  }

  res.json({
    data: store.postComments
      .filter((item) => item.postId === demoPost.id)
      .filter(isPublicDemoPostComment)
      .filter((item) => !viewerId || canDemoRequesterInteractWithProfileOwner(viewerId, item.authorId))
      .slice(0, limit)
      .map((comment) => ({
        ...enrichPostComment(comment),
        liked: isDemoCommentLikedBy(comment, viewerId)
      }))
  });
});

apiRouter.post("/feed", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const authorId = authUser.userId;
  const caption = trimmedString(req.body?.caption);
  const mediaUrl = trimmedString(req.body?.mediaUrl) || null;
  if (Object.prototype.hasOwnProperty.call(req.body ?? {}, "mediaUrl") && typeof req.body?.mediaUrl !== "string") {
    return res.status(400).json({ message: "Post media URL must be a string" });
  }
  if (mediaUrl && !isHttpUrl(mediaUrl)) {
    return res.status(400).json({ message: "Post media URL must start with http:// or https://" });
  }
  if (!caption && !mediaUrl) {
    return res.status(400).json({ message: "Post caption or media is required" });
  }
  const postType = typeof req.body?.type === "string" && req.body.type.trim().length > 0 ? req.body.type.trim() : "status";
  const visibility = normalizePostVisibility(trimmedString(req.body?.visibility) || "Public");
  const city = typeof req.body?.city === "string" && req.body.city.trim().length > 0 ? req.body.city.trim() : null;
  const country = typeof req.body?.country === "string" && req.body.country.trim().length > 0 ? req.body.country.trim() : null;
  const requestedLanguage = typeof req.body?.language === "string" && req.body.language.trim().length > 0 ? req.body.language.trim() : undefined;

  const db = getPrisma();

  if (db) {
    try {
      const user = await db.user.findFirst({
        where: { id: authorId, ...publicDbUserWhere() },
        select: { id: true, settings: { select: { preferredLanguage: true } } }
      });
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      const language = requestedLanguage ? normalizeLocale(requestedLanguage) : normalizeLocale(user.settings?.preferredLanguage);

      const created = await db.$transaction(async (tx) => {
        const created = await tx.post.create({
          data: {
            authorId,
            caption,
            mediaUrl,
            mediaType: postType,
            visibility,
            city,
            country,
            language,
            status: "PUBLISHED"
          }
        });
        if (mediaUrl) {
          await tx.mediaAsset.create({
            data: {
              ownerId: authorId,
              url: mediaUrl,
              entityType: "post",
              entityId: created.id,
              purpose: "post_media",
              status: "PUBLISHED"
            }
          });
        }
        return created;
      });
      return res.status(201).json({ data: dbPostToShared(created) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Feed post creation failed", error)) {
        return res.status(500).json({ message: "Could not create post" });
      }
    }
  }

  if (!isPublicDemoProfileId(authorId)) {
    return res.status(404).json({ message: "User not found" });
  }

  const createdPost = mutateDemoStore((store) => {
    const item = {
      id: `p-new-${Date.now()}`,
      authorId,
      caption,
      mediaUrl: mediaUrl ?? undefined,
      type: postType,
      visibility,
      likes: 0,
      comments: 0,
      city: city ?? "",
      country: country ?? "",
      language: requestedLanguage ? normalizeLocale(requestedLanguage) : "english" as const,
      createdAt: nowIso()
    };
    store.feedPosts.unshift(item);
    return item;
  });

  createNotification({
    type: "post",
    entityType: "post",
    entityId: createdPost.id,
    title: "Post published",
    body: `${createdPost.caption.slice(0, 72)}${createdPost.caption.length > 72 ? "..." : ""}`,
    userId: authorId
  });

  res.status(201).json({ data: createdPost });
});

apiRouter.delete("/feed/:id", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const authorId = authUser.userId;
  const postLookupIds = getFeedPostLookupIds(req.params.id);
  const db = getPrisma();

  if (db) {
    try {
      const post = await db.post.findFirst({
        where: { id: { in: postLookupIds } },
        select: { id: true, authorId: true, status: true }
      });

      if (!post || post.status !== "PUBLISHED") {
        return res.status(404).json({ message: "Post not found" });
      }
      if (!participantIdsMatch(post.authorId, authorId)) {
        return res.status(403).json({ message: "Only the post owner can delete this post" });
      }

      await db.$transaction(async (tx) => {
        const deletedAt = new Date();
        await tx.post.update({ where: { id: post.id }, data: { status: "HIDDEN" } });
        await tx.postComment.updateMany({
          where: { postId: post.id, status: "PUBLISHED" },
          data: { status: "HIDDEN" }
        });
        await tx.mediaAsset.updateMany({
          where: { entityType: "post", entityId: post.id },
          data: { status: "HIDDEN", deletedAt }
        });
      });
      return res.json({ data: { postId: post.id, deleted: true } });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Feed post deletion failed", error)) {
        return res.status(500).json({ message: "Could not delete post" });
      }
    }
  }

  const deleted = mutateDemoStore((store) => {
    const postLookupIdSet = new Set(postLookupIds);
    const post = store.feedPosts.find((item) => postLookupIdSet.has(item.id));
    if (!post || !isPublicDemoFeedPost(post)) return null;
    if (!participantIdsMatch(post.authorId, authorId)) return "forbidden";
    (post as { status?: string }).status = "hidden";
    return post.id;
  });

  if (!deleted) {
    return res.status(404).json({ message: "Post not found" });
  }
  if (deleted === "forbidden") {
    return res.status(403).json({ message: "Only the post owner can delete this post" });
  }

  return res.json({ data: { postId: deleted, deleted: true } });
});

apiRouter.post("/feed/:id/comments", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const authorId = authUser.userId;
  const body = trimmedString(req.body?.body);
  if (!body) {
    return res.status(400).json({ message: "Comment body is required" });
  }
  if (isTooLong(body, MAX_MEDIUM_TEXT_LENGTH)) {
    return res.status(400).json({ message: `Comment body must be ${MAX_MEDIUM_TEXT_LENGTH} characters or less` });
  }
  const postLookupIds = getFeedPostLookupIds(req.params.id);

  const db = getPrisma();
  if (db) {
    try {
      const [post, author] = await Promise.all([
        db.post.findFirst({
          where: { id: { in: postLookupIds }, status: "PUBLISHED", ...dbPostVisibilityWhere(authorId), ...dbPostNotHiddenByViewerWhere(authorId), author: publicDbUserRelationWhere() },
          select: { id: true, authorId: true, caption: true, author: { select: { settings: { select: { blockedProfileIds: true } } } } }
        }),
        db.user.findFirst({ where: { id: authorId, ...publicDbUserWhere() }, select: { id: true } })
      ]);

      if (!post) {
        return res.status(404).json({ message: "Post not found" });
      }

      if (!author) {
        return res.status(404).json({ message: "Comment author not found" });
      }
      if (!await canDbRequesterInteractWithProfileOwner(db, author.id, post.authorId, post.author?.settings?.blockedProfileIds)) {
        return res.status(404).json({ message: "Post not found" });
      }

      const created = await db.postComment.create({
        data: {
          postId: post.id,
          authorId,
          body,
          status: "PUBLISHED"
        },
        include: { author: { include: { profile: true, settings: true } } }
      });

      if (post.authorId !== authorId) {
        await createDatabaseNotification(db, {
          userId: post.authorId,
          type: "COMMENT",
          entityType: "post",
          entityId: post.id,
          title: "New comment",
          body: `${body.slice(0, 72)}${body.length > 72 ? "..." : ""}`
        });
      }

      return res.status(201).json({ data: dbPostCommentToShared(created) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Feed comment creation failed", error)) {
        return res.status(500).json({ message: "Could not create comment" });
      }
    }
  }

  const postLookupIdSet = new Set(postLookupIds);
  const store = getDemoStore();
  const demoPost = store.feedPosts.find((item) => postLookupIdSet.has(item.id));

  if (!demoPost || !isPublicDemoFeedPost(demoPost)) {
    return res.status(404).json({ message: "Post not found" });
  }
  if (!isPublicDemoProfileId(authorId)) {
    return res.status(404).json({ message: "Comment author not found" });
  }
  if (!canDemoRequesterInteractWithProfileOwner(authorId, demoPost.authorId)) {
    return res.status(404).json({ message: "Post not found" });
  }

  const createdCommentResult = mutateDemoStore((store) => {
    const item = {
      id: `pc-new-${Date.now()}`,
      postId: demoPost.id,
      authorId,
      body,
      likes: 0,
      createdAt: nowIso(),
      status: "published" as const
    };
    store.postComments.unshift(item);
    let post = store.feedPosts.find((existing) => existing.id === demoPost.id);
    if (post) {
      post.comments += 1;
    }
    return { item, post };
  });
  const createdComment = createdCommentResult.item;
  const post = createdCommentResult.post;
  if (post && post.authorId !== authorId) {
    createNotification({
      type: "comment",
      entityType: "post",
      entityId: post.id,
      title: "New comment",
      body: `${createdComment.body.slice(0, 72)}${createdComment.body.length > 72 ? "..." : ""}`,
      userId: post.authorId
    });
  }

  res.status(201).json({
    data: createdComment
  });
});

apiRouter.delete("/feed/:postId/comments/:commentId", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const authorId = authUser.userId;
  const postLookupIds = getFeedPostLookupIds(req.params.postId);
  const commentLookupIds = Array.from(new Set([
    ...getPrefixedEntityLookupIds(req.params.commentId, "pc"),
    ...getPrefixedEntityLookupIds(req.params.commentId, "c")
  ]));
  const db = getPrisma();

  if (db) {
    try {
      const comment = await db.postComment.findFirst({
        where: {
          id: { in: commentLookupIds },
          postId: { in: postLookupIds },
          status: "PUBLISHED",
          post: { is: { status: "PUBLISHED" } }
        },
        select: { id: true, postId: true, authorId: true, status: true }
      });

      if (!comment) {
        return res.status(404).json({ message: "Comment not found" });
      }
      if (!participantIdsMatch(comment.authorId, authorId)) {
        return res.status(403).json({ message: "Only the comment owner can delete this comment" });
      }

      await db.postComment.update({ where: { id: comment.id }, data: { status: "HIDDEN" } });
      return res.json({ data: { commentId: comment.id, postId: comment.postId, deleted: true } });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Feed comment deletion failed", error)) {
        return res.status(500).json({ message: "Could not delete comment" });
      }
    }
  }

  const deleted = mutateDemoStore((store) => {
    const postLookupIdSet = new Set(postLookupIds);
    const commentLookupIdSet = new Set(commentLookupIds);
    const comment = store.postComments.find((item) => commentLookupIdSet.has(item.id) && postLookupIdSet.has(item.postId));
    const post = comment ? store.feedPosts.find((item) => item.id === comment.postId) : undefined;
    if (!comment || !post || !isPublicDemoPostComment(comment) || !isPublicDemoFeedPost(post)) return null;
    if (!participantIdsMatch(comment.authorId, authorId)) return "forbidden";
    (comment as { status?: string }).status = "hidden";
    post.comments = getVisibleDemoCommentCount(post.id);
    return { commentId: comment.id, postId: post.id };
  });

  if (!deleted) {
    return res.status(404).json({ message: "Comment not found" });
  }
  if (deleted === "forbidden") {
    return res.status(403).json({ message: "Only the comment owner can delete this comment" });
  }

  return res.json({ data: { ...deleted, deleted: true } });
});

apiRouter.post("/feed/:postId/comments/:commentId/like", async (req: Request, res: Response) => {
  const liked = req.body?.liked;
  if (typeof liked !== "boolean") {
    return res.status(400).json({ message: "Comment like state is required" });
  }

  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const actorId = authUser.userId;
  const postLookupIds = getFeedPostLookupIds(req.params.postId);
  const db = getPrisma();

  if (db) {
    try {
      const [comment, actor] = await Promise.all([
        db.postComment.findFirst({
          where: {
            id: req.params.commentId,
            postId: { in: postLookupIds },
            status: "PUBLISHED",
            author: publicDbUserRelationWhere(),
            post: { is: { status: "PUBLISHED", ...dbPostVisibilityWhere(actorId), ...dbPostNotHiddenByViewerWhere(actorId), author: publicDbUserRelationWhere() } }
          },
          select: {
            id: true,
            postId: true,
            likes: true,
            post: { select: { authorId: true, author: { select: { settings: { select: { blockedProfileIds: true } } } } } }
          }
        }),
        db.user.findFirst({ where: { id: actorId, ...publicDbUserWhere() }, select: { id: true } })
      ]);

      const postLookupIdSet = new Set(postLookupIds);
      if (!comment || !postLookupIdSet.has(comment.postId)) {
        return res.status(404).json({ message: "Comment not found" });
      }

      if (!actor) {
        return res.status(404).json({ message: "Comment like actor not found" });
      }
      if (!await canDbRequesterInteractWithProfileOwner(db, actor.id, comment.post.authorId, comment.post.author?.settings?.blockedProfileIds)) {
        return res.status(404).json({ message: "Comment not found" });
      }

      if (liked) {
        await db.postCommentLike.upsert({
          where: { commentId_userId: { commentId: comment.id, userId: actor.id } },
          update: {},
          create: { commentId: comment.id, userId: actor.id }
        });
      } else {
        await db.postCommentLike.deleteMany({ where: { commentId: comment.id, userId: actor.id } });
      }

      const nextLikes = await db.postCommentLike.count({ where: { commentId: comment.id } });
      const updated = await db.postComment.update({
        where: { id: comment.id },
        data: { likes: nextLikes },
        select: { id: true, likes: true }
      });

      return res.status(201).json({
        data: {
          commentId: updated.id,
          liked,
          likes: updated.likes,
          actorId
        }
      });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Comment like failed", error)) {
        return res.status(500).json({ message: "Could not update comment like" });
      }
    }
  }

  const postLookupIdSet = new Set(postLookupIds);
  const updatedComment = mutateDemoStore((store) => {
    const comment = store.postComments.find((item) => item.id === req.params.commentId && postLookupIdSet.has(item.postId));
    const post = comment ? store.feedPosts.find((item) => item.id === comment.postId) : undefined;
    if (!comment || !post || !isPublicDemoPostComment(comment) || !isPublicDemoFeedPost(post) || !isPublicDemoProfileId(actorId)) {
      return null;
    }
    if (!canDemoRequesterInteractWithProfileOwner(actorId, post.authorId)) {
      return null;
    }

    setDemoCommentLikeState(comment, actorId, liked);
    return comment;
  });

  if (!updatedComment) {
    return res.status(404).json({ message: "Comment not found" });
  }

  return res.status(201).json({
    data: {
      commentId: updatedComment.id,
      liked,
      likes: updatedComment.likes,
      actorId
    }
  });
});

apiRouter.post("/feed/:id/like", async (req: Request, res: Response) => {
  const liked = req.body?.liked;
  if (typeof liked !== "boolean") {
    return res.status(400).json({ message: "Like state is required" });
  }

  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = authUser.userId;
  const postLookupIds = getFeedPostLookupIds(req.params.id);
  const db = getPrisma();

  if (db) {
    try {
      const [post, user] = await Promise.all([
        db.post.findFirst({
          where: { id: { in: postLookupIds }, status: "PUBLISHED", ...dbPostVisibilityWhere(userId), ...dbPostNotHiddenByViewerWhere(userId), author: publicDbUserRelationWhere() },
          select: { id: true, authorId: true, caption: true, author: { select: { settings: { select: { blockedProfileIds: true } } } } }
        }),
        db.user.findFirst({ where: { id: userId, ...publicDbUserWhere() }, select: { id: true } })
      ]);

      if (!post) {
        return res.status(404).json({ message: "Post not found" });
      }

      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      if (!await canDbRequesterInteractWithProfileOwner(db, user.id, post.authorId, post.author?.settings?.blockedProfileIds)) {
        return res.status(404).json({ message: "Post not found" });
      }

      const existingLike = await db.postLike.findUnique({
        where: { postId_userId: { postId: post.id, userId } },
        select: { id: true }
      });
      if (liked) {
        await db.postLike.upsert({
          where: { postId_userId: { postId: post.id, userId } },
          update: {},
          create: { postId: post.id, userId }
        });

        if (!existingLike && post.authorId !== userId) {
          await createDatabaseNotification(db, {
            userId: post.authorId,
            type: "LIKE",
            entityType: "post",
            entityId: post.id,
            title: "Post liked",
            body: `${post.caption.slice(0, 72)}${post.caption.length > 72 ? "..." : ""}`
          });
        }
      } else {
        await db.postLike.deleteMany({ where: { postId: post.id, userId } });
      }

      return res.status(201).json({
        data: {
          postId: post.id,
          liked,
          actorId: userId
        }
      });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Feed like failed", error)) {
        return res.status(500).json({ message: "Could not update post like" });
      }
    }
  }

  const postLookupIdSet = new Set(postLookupIds);
  const store = getDemoStore();
  const demoPost = store.feedPosts.find((existing) => postLookupIdSet.has(existing.id));
  if (!demoPost || !isPublicDemoFeedPost(demoPost) || !isPublicDemoProfileId(userId)) {
    return res.status(404).json({ message: "Post not found" });
  }
  if (!canDemoRequesterInteractWithProfileOwner(userId, demoPost.authorId)) {
    return res.status(404).json({ message: "Post not found" });
  }

  const post = mutateDemoStore((store) => {
    let item = store.feedPosts.find((existing) => existing.id === demoPost.id);
    if (item) {
      setDemoPostLikeState(item, userId, liked);
    }
    return item;
  });

  if (post && liked && isDemoPostLikedBy(post, userId) && post.authorId !== userId) {
    createNotificationOnce({
      type: "like",
      entityType: "post",
      entityId: post.id,
      title: "Post liked",
      body: `${post.caption.slice(0, 72)}${post.caption.length > 72 ? "..." : ""}`,
      userId: post.authorId
    });
  }

  res.status(201).json({
    data: {
      postId: demoPost.id,
      liked,
      actorId: userId
    }
  });
});

apiRouter.get("/questions", async (req: Request, res: Response) => {
  const store = getDemoStore();
  const authUser = getRequestUser(req);
  const viewerId = getOptionalViewerId(req, authUser);
  const city = req.query.city;
  const language = req.query.language;
  const cityFilter = typeof city === "string" && city.trim().length > 0 ? city.trim() : undefined;
  const languageFilter = typeof language === "string" && language.trim().length > 0 ? language.trim() : undefined;
  const categoryFilter = typeof req.query.category === "string" ? req.query.category : undefined;
  const searchFilter = typeof req.query.query === "string" ? req.query.query : typeof req.query.q === "string" ? req.query.q : undefined;
  const limit = parseListLimit(req.query.limit);
  const offset = parseListOffset(req.query.offset);
  const hasInMemoryQuestionFilters = Boolean(categoryFilter || searchFilter);
  const databaseSearchFilter = getCaseInsensitiveContainsFilter(searchFilter);

  const dbQuestions = await withDatabase(async (db) => {
    const viewerSettings = viewerId
      ? await db.userSettings.findUnique({ where: { userId: viewerId }, select: { hiddenProfileIds: true, blockedProfileIds: true } })
      : null;
    const questions = await db.question.findMany({
      where: {
        status: "PUBLISHED",
        author: publicDbUserRelationWhere(),
        category: categoryFilter ? { equals: categoryFilter, mode: "insensitive" } : undefined,
        city: cityFilter ? { equals: cityFilter, mode: "insensitive" } : undefined,
        language: languageFilter ? { equals: languageFilter, mode: "insensitive" } : undefined,
        OR: databaseSearchFilter ? [
          { title: databaseSearchFilter },
          { body: databaseSearchFilter },
          { category: databaseSearchFilter },
          { city: databaseSearchFilter },
          { language: databaseSearchFilter }
        ] : undefined
      },
      include: {
        author: { include: { profile: true, settings: true } },
        _count: { select: { answers: true } }
      },
      orderBy: { createdAt: "desc" },
      take: Math.min(offset + getUnfilteredMarketplaceTake(limit, hasInMemoryQuestionFilters || Boolean(viewerId)), 5000)
    });

    const questionAuthorBlockedIdsByQuestionId = new Map(questions.map((question) => [question.id, question.author?.settings?.blockedProfileIds]));
    const visibleQuestions = questions.map((question) => ({
        ...dbQuestionToShared(question),
        author: question.author ? dbUserToSharedProfile(question.author) : undefined
      }))
      .filter((question) => (
        question.status === "published"
        && isPublicSharedProfile(question.author)
        && (!viewerId || canRequesterSeeProfile(
          viewerId,
          question.authorId,
          viewerSettings?.hiddenProfileIds,
          viewerSettings?.blockedProfileIds,
          questionAuthorBlockedIdsByQuestionId.get(question.id)
        ))
      ));
    const visibleQuestionIds = visibleQuestions.map((question) => question.id);
    const visibleAnswerCounts = new Map<string, number>();
    if (visibleQuestionIds.length > 0 && !viewerId) {
      const visibleAnswerGroups = await db.answer.groupBy({
        by: ["questionId"],
        where: { questionId: { in: visibleQuestionIds }, status: "PUBLISHED", author: publicDbUserRelationWhere() },
        _count: { _all: true }
      });
      visibleAnswerGroups.forEach((group) => {
        visibleAnswerCounts.set(group.questionId, group._count._all);
      });
    } else if (visibleQuestionIds.length > 0 && viewerId) {
      const excludedAnswerAuthorIds = Array.from(new Set([
        ...(viewerSettings?.hiddenProfileIds ?? []),
        ...(viewerSettings?.blockedProfileIds ?? []),
      ]));
      const visibleAnswerGroups = await db.answer.groupBy({
        by: ["questionId"],
        where: {
          questionId: { in: visibleQuestionIds },
          status: "PUBLISHED",
          author: {
            is: {
              ...publicDbUserWhere(),
              id: excludedAnswerAuthorIds.length > 0 ? { notIn: excludedAnswerAuthorIds } : undefined,
              NOT: { settings: { is: { blockedProfileIds: { has: viewerId } } } },
            },
          },
        },
        _count: { _all: true },
      });
      visibleAnswerGroups.forEach((group) => {
        visibleAnswerCounts.set(group.questionId, group._count._all);
      });
    }

    return filterQuestionsForMarketplace(
      visibleQuestions.map((question) => ({
        ...question,
        answersCount: visibleAnswerCounts.get(question.id) ?? 0
      })),
      { city: cityFilter, language: languageFilter, category: categoryFilter, query: searchFilter, limit, offset }
    );
  });

  if (dbQuestions) {
    return res.json({ data: dbQuestions });
  }

  const filtered = filterQuestionsForMarketplace(
    store.questions
      .filter(isPublicDemoQuestion)
      .filter((question) => !viewerId || canDemoRequesterInteractWithProfileOwner(viewerId, question.authorId))
      .map(enrichQuestion),
    { city: cityFilter, language: languageFilter, category: categoryFilter, query: searchFilter, limit, offset }
  );

  return res.json({ data: filtered });
});

apiRouter.get("/questions/:id", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const viewerId = getOptionalViewerId(req, authUser);
  const questionLookupIds = getPrefixedEntityLookupIds(req.params.id, "q");
  let dbQuestionMatched = false;
  const dbQuestion = await withDatabase(async (db) => {
    const question = await db.question.findFirst({
      where: { id: { in: questionLookupIds } },
      include: {
        author: { include: { profile: true, settings: true } },
        _count: { select: { answers: true } }
      }
    });
    if (!question) {
      return null;
    }
    dbQuestionMatched = true;

    const sharedQuestion = {
      ...dbQuestionToShared(question),
      author: question.author ? dbUserToSharedProfile(question.author) : undefined
    };
    if (sharedQuestion.status !== "published" || !isPublicSharedProfile(sharedQuestion.author)) {
      return null;
    }
    const viewerSettings = viewerId
      ? await db.userSettings.findUnique({ where: { userId: viewerId }, select: { hiddenProfileIds: true, blockedProfileIds: true } })
      : null;
    if (viewerId && !canRequesterSeeProfile(
      viewerId,
      question.authorId,
      viewerSettings?.hiddenProfileIds,
      viewerSettings?.blockedProfileIds,
      question.author?.settings?.blockedProfileIds
    )) {
      return null;
    }

    const excludedAnswerAuthorIds = viewerId
      ? Array.from(new Set([...(viewerSettings?.hiddenProfileIds ?? []), ...(viewerSettings?.blockedProfileIds ?? [])].map(normalizeLiveUserId)))
      : [];
    const visibleAnswerCount = await db.answer.count({
      where: {
        questionId: question.id,
        status: "PUBLISHED",
        authorId: excludedAnswerAuthorIds.length > 0 ? { notIn: excludedAnswerAuthorIds } : undefined,
        author: publicDbUserRelationWhere(),
        NOT: viewerId ? { author: { settings: { is: { blockedProfileIds: { has: normalizeLiveUserId(viewerId) } } } } } : undefined
      }
    });

    return { ...sharedQuestion, answersCount: visibleAnswerCount };
  });

  if (dbQuestion) {
    return res.json({ data: dbQuestion });
  }
  if (dbQuestionMatched) {
    return res.status(404).json({ message: "Question not found" });
  }

  if (isProductionDatabaseAuthoritative()) {
    return res.status(404).json({ message: "Question not found" });
  }

  const questionLookupIdSet = new Set(questionLookupIds);
  const store = getDemoStore();
  const question = store.questions.find((item) => questionLookupIdSet.has(item.id));
  if (!question || !isPublicDemoQuestion(question)) {
    return res.status(404).json({ message: "Question not found" });
  }
  if (viewerId) {
    const viewerPreference = store.userPreferences.find((preference) => participantIdsMatch(preference.userId, viewerId));
    const authorPreference = store.userPreferences.find((preference) => participantIdsMatch(preference.userId, question.authorId));
    if (!canRequesterSeeProfile(viewerId, question.authorId, viewerPreference?.hiddenProfileIds, viewerPreference?.blockedProfileIds, authorPreference?.blockedProfileIds)) {
      return res.status(404).json({ message: "Question not found" });
    }
  }

  return res.json({ data: enrichQuestion(question) });
});

apiRouter.get("/questions/:id/answers", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const viewerId = getOptionalViewerId(req, authUser);
  const limit = parseListLimit(req.query.limit);
  const questionLookupIds = getPrefixedEntityLookupIds(req.params.id, "q");

  const dbAnswers = await withDatabase(async (db) => {
    const question = await db.question.findFirst({
      where: { id: { in: questionLookupIds } },
      include: { author: { include: { profile: true, settings: true } } }
    });
    const sharedQuestionAuthor = question?.author ? dbUserToSharedProfile(question.author) : undefined;
    if (!question || dbStatusToShared(question.status) !== "published" || !isPublicSharedProfile(sharedQuestionAuthor)) {
      return [];
    }
    const viewerSettings = viewerId
      ? await db.userSettings.findUnique({ where: { userId: viewerId }, select: { hiddenProfileIds: true, blockedProfileIds: true } })
      : null;
    if (viewerId && !canRequesterSeeProfile(
      viewerId,
      question.authorId,
      viewerSettings?.hiddenProfileIds,
      viewerSettings?.blockedProfileIds,
      question.author?.settings?.blockedProfileIds
    )) {
      return [];
    }

    const answers = await db.answer.findMany({
      where: { questionId: question.id, status: "PUBLISHED" },
      include: { author: { include: { profile: true, settings: true } } },
      orderBy: [{ isBest: "desc" }, { createdAt: "asc" }],
      take: limit
    });
    return answers
      .filter((answer) => (
        isPublicSharedProfile(answer.author ? dbUserToSharedProfile(answer.author) : undefined)
        && (!viewerId || canRequesterSeeProfile(
          viewerId,
          answer.authorId,
          viewerSettings?.hiddenProfileIds,
          viewerSettings?.blockedProfileIds,
          answer.author?.settings?.blockedProfileIds
        ))
      ))
      .map(dbAnswerToShared);
  });

  if (dbAnswers) {
    return res.json({ data: dbAnswers });
  }

  const questionLookupIdSet = new Set(questionLookupIds);
  const store = getDemoStore();
  const demoQuestion = store.questions.find((item) => questionLookupIdSet.has(item.id));
  if (!demoQuestion || !isPublicDemoQuestion(demoQuestion)) {
    return res.json({ data: [] });
  }
  if (viewerId && !canDemoRequesterInteractWithProfileOwner(viewerId, demoQuestion.authorId)) {
    return res.json({ data: [] });
  }

  const profilesById = new Map(store.profiles.map((profile) => [normalizeParticipantId(profile.id), profile]));
  return res.json({
    data: store.answers
      .filter((item) => item.questionId === demoQuestion.id)
      .filter(isPublicDemoAnswer)
      .filter((item) => !viewerId || canDemoRequesterInteractWithProfileOwner(viewerId, item.authorId))
      .slice(0, limit)
      .map((answer) => ({
        ...answer,
        author: profilesById.get(normalizeParticipantId(answer.authorId))
      }))
  });
});

apiRouter.post("/questions", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const authorId = authUser.userId;
  const title = trimmedString(req.body?.title);
  const body = trimmedString(req.body?.body);
  const city = trimmedString(req.body?.city);
  const category = trimmedString(req.body?.category) || "Community";
  const country = trimmedString(req.body?.country) || null;
  const requestedLanguage = trimmedString(req.body?.language);
  if (!title || body.length < 10 || !city) {
    return res.status(400).json({ message: "Question title, body and city are required" });
  }
  if (
    isTooLong(title, MAX_SHORT_TEXT_LENGTH)
    || isTooLong(category, MAX_SHORT_TEXT_LENGTH)
    || isTooLong(city, MAX_SHORT_TEXT_LENGTH)
    || isTooLong(country ?? "", MAX_SHORT_TEXT_LENGTH)
    || isTooLong(requestedLanguage ?? "", MAX_SHORT_TEXT_LENGTH)
    || isTooLong(body, MAX_LONG_TEXT_LENGTH)
  ) {
    return res.status(400).json({ message: `Question title, category, city, country and language must be ${MAX_SHORT_TEXT_LENGTH} characters or less and body must be ${MAX_LONG_TEXT_LENGTH} characters or less` });
  }

  const db = getPrisma();

  if (db) {
    try {
      const author = await db.user.findFirst({
        where: { id: authorId, ...publicDbUserWhere() },
        select: { id: true, settings: { select: { preferredLanguage: true } } }
      });
      if (!author) {
        return res.status(404).json({ message: "Question author not found" });
      }
      const language = requestedLanguage ? normalizeLocale(requestedLanguage) : normalizeLocale(author.settings?.preferredLanguage);

      const question = await db.question.create({
        data: {
          authorId,
          title,
          body,
          category,
          city,
          country,
          language,
          isAnonymous: Boolean(req.body?.isAnonymous),
          status: "PUBLISHED"
        },
        include: { _count: { select: { answers: true } } }
      });
      return res.status(201).json({ data: dbQuestionToShared(question) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Question creation failed", error)) {
        return res.status(500).json({ message: "Could not create question" });
      }
    }
  }

  if (!isPublicDemoProfileId(authorId)) {
    return res.status(404).json({ message: "Question author not found" });
  }

  const createdQuestion = mutateDemoStore((store) => {
    const item = {
      id: `q-new-${Date.now()}`,
      authorId,
      title,
      body,
      category,
      city,
      country: country ?? "",
      language: requestedLanguage ? normalizeLocale(requestedLanguage) : "english" as const,
      answersCount: 0,
      createdAt: nowIso(),
      status: "published" as const
    };
    store.questions.unshift(item);
    return item;
  });
  createNotification({
    type: "question",
    entityType: "question",
    entityId: createdQuestion.id,
    title: "Question published",
    body: createdQuestion.title,
    userId: authorId
  });

  res.status(201).json({
    data: createdQuestion
  });
});

apiRouter.delete("/questions/:id", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const authorId = authUser.userId;
  const questionLookupIds = getPrefixedEntityLookupIds(req.params.id, "q");
  const db = getPrisma();

  if (db) {
    try {
      const question = await db.question.findFirst({
        where: { id: { in: questionLookupIds } },
        select: { id: true, authorId: true, status: true }
      });

      if (!question || question.status !== "PUBLISHED") {
        return res.status(404).json({ message: "Question not found" });
      }
      if (!participantIdsMatch(question.authorId, authorId)) {
        return res.status(403).json({ message: "Only the question owner can delete this question" });
      }

      await db.$transaction(async (tx) => {
        await tx.question.update({ where: { id: question.id }, data: { status: "HIDDEN" } });
        await tx.answer.updateMany({
          where: { questionId: question.id, status: "PUBLISHED" },
          data: { status: "HIDDEN" }
        });
      });
      return res.json({ data: { questionId: question.id, deleted: true } });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Question deletion failed", error)) {
        return res.status(500).json({ message: "Could not delete question" });
      }
    }
  }

  const deleted = mutateDemoStore((store) => {
    const questionLookupIdSet = new Set(questionLookupIds);
    const question = store.questions.find((item) => questionLookupIdSet.has(item.id));
    if (!question || !isPublicDemoQuestion(question)) return null;
    if (!participantIdsMatch(question.authorId, authorId)) return "forbidden";
    question.status = "hidden";
    return question.id;
  });

  if (!deleted) {
    return res.status(404).json({ message: "Question not found" });
  }
  if (deleted === "forbidden") {
    return res.status(403).json({ message: "Only the question owner can delete this question" });
  }

  return res.json({ data: { questionId: deleted, deleted: true } });
});

apiRouter.post("/questions/:id/answers", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const authorId = authUser.userId;
  const body = trimmedString(req.body?.body);
  const questionLookupIds = getPrefixedEntityLookupIds(req.params.id, "q");
  const db = getPrisma();

  if (body.length <= 8) {
    return res.status(400).json({ message: "Answer must be at least 9 characters" });
  }
  if (isTooLong(body, MAX_LONG_TEXT_LENGTH)) {
    return res.status(400).json({ message: `Answer must be ${MAX_LONG_TEXT_LENGTH} characters or less` });
  }

  if (db) {
    try {
      const [question, author] = await Promise.all([
        db.question.findFirst({
          where: { id: { in: questionLookupIds }, status: "PUBLISHED", author: publicDbUserRelationWhere() },
          select: { id: true, title: true, authorId: true, author: { select: { settings: { select: { blockedProfileIds: true } } } } }
        }),
        db.user.findFirst({ where: { id: authorId, ...publicDbUserWhere() }, select: { id: true } })
      ]);

      if (!question) {
        return res.status(404).json({ message: "Question not found" });
      }

      if (!author) {
        return res.status(404).json({ message: "Answer author not found" });
      }
      if (!await canDbRequesterInteractWithProfileOwner(db, author.id, question.authorId, question.author?.settings?.blockedProfileIds)) {
        return res.status(404).json({ message: "Question not found" });
      }

      const answer = await db.answer.create({
        data: {
          questionId: question.id,
          authorId,
          body,
          status: "PUBLISHED"
        }
      });

      if (question.authorId !== authorId) {
        await createDatabaseNotification(db, {
          userId: question.authorId,
          type: "ANSWER",
          entityType: "question",
          entityId: question.id,
          title: "New answer",
          body: question.title
        });
      }

      return res.status(201).json({ data: dbAnswerToShared(answer) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Answer create failed", error)) {
        return res.status(500).json({ message: "Could not create answer" });
      }
    }
  }

  const questionLookupIdSet = new Set(questionLookupIds);
  const createdAnswerResult = mutateDemoStore((store) => {
    const question = store.questions.find((existing) => questionLookupIdSet.has(existing.id));
    if (!question || !isPublicDemoQuestion(question) || !isPublicDemoProfileId(authorId)) {
      return null;
    }
    if (!canDemoRequesterInteractWithProfileOwner(authorId, question.authorId)) {
      return null;
    }

    const item = {
      id: `a-new-${Date.now()}`,
      questionId: question.id,
      authorId,
      body,
      likes: 0,
      createdAt: nowIso(),
      status: "published" as const
    };
    store.answers.unshift(item);
    question.answersCount += 1;
    return { answer: item, question };
  });

  if (!createdAnswerResult) {
    return res.status(404).json({ message: "Question not found" });
  }

  const { answer: createdAnswer, question } = createdAnswerResult;
  if (question && question.authorId !== authorId) {
    createNotification({
      type: "answer",
      entityType: "question",
      entityId: question.id,
      title: "New answer",
      body: question.title,
      userId: question.authorId
    });
  }

  res.status(201).json({
    data: createdAnswer
  });
});

apiRouter.delete("/questions/:questionId/answers/:answerId", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const authorId = authUser.userId;
  const questionLookupIds = getPrefixedEntityLookupIds(req.params.questionId, "q");
  const answerLookupIds = getPrefixedEntityLookupIds(req.params.answerId, "a");
  const db = getPrisma();

  if (db) {
    try {
      const answer = await db.answer.findFirst({
        where: {
          id: { in: answerLookupIds },
          question: { id: { in: questionLookupIds }, status: "PUBLISHED" }
        },
        select: { id: true, authorId: true, questionId: true, status: true }
      });

      if (!answer || answer.status !== "PUBLISHED") {
        return res.status(404).json({ message: "Answer not found" });
      }
      if (!participantIdsMatch(answer.authorId, authorId)) {
        return res.status(403).json({ message: "Only the answer owner can delete this answer" });
      }

      await db.answer.update({ where: { id: answer.id }, data: { status: "HIDDEN" } });
      return res.json({ data: { answerId: answer.id, questionId: answer.questionId, deleted: true } });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Answer deletion failed", error)) {
        return res.status(500).json({ message: "Could not delete answer" });
      }
    }
  }

  const deleted = mutateDemoStore((store) => {
    const questionLookupIdSet = new Set(questionLookupIds);
    const answerLookupIdSet = new Set(answerLookupIds);
    const question = store.questions.find((item) => questionLookupIdSet.has(item.id));
    const answer = store.answers.find((item) => answerLookupIdSet.has(item.id) && item.questionId === question?.id);
    if (!question || !isPublicDemoQuestion(question) || !answer || !isPublicDemoAnswer(answer)) return null;
    if (!participantIdsMatch(answer.authorId, authorId)) return "forbidden";
    answer.status = "hidden";
    question.answersCount = store.answers.filter((item) => item.questionId === question.id && isPublicDemoAnswer(item)).length;
    return { answerId: answer.id, questionId: question.id };
  });

  if (!deleted) {
    return res.status(404).json({ message: "Answer not found" });
  }
  if (deleted === "forbidden") {
    return res.status(403).json({ message: "Only the answer owner can delete this answer" });
  }

  return res.json({ data: { ...deleted, deleted: true } });
});

apiRouter.get("/services", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const viewerId = getOptionalViewerId(req, authUser);
  const city = req.query.city;
  const cityFilter = typeof city === "string" && city.trim().length > 0 ? city.trim() : undefined;
  const limit = parseListLimit(req.query.limit);
  const offset = parseListOffset(req.query.offset);
  const categoryFilter = typeof req.query.category === "string" ? req.query.category : undefined;
  const subcategoryFilter = typeof req.query.subcategory === "string" ? req.query.subcategory : undefined;
  const searchFilter = typeof req.query.query === "string" ? req.query.query : typeof req.query.q === "string" ? req.query.q : undefined;
  const tagFilter = typeof req.query.tag === "string" ? req.query.tag : undefined;
  const dbServices = await withDatabase(async (db) => {
    return getFilteredDbServicesForMarketplace(db, viewerId, {
      city: cityFilter,
      category: categoryFilter,
      subcategory: subcategoryFilter,
      query: searchFilter,
      tag: tagFilter
    }, limit, offset);
  });

  if (dbServices) {
    return res.json({ data: dbServices, providers: dbServices.map(toRorkServiceProvider) });
  }

  const store = getDemoStore();
  const filtered = filterServicesForMarketplace(store.services
    .filter(isPublicDemoService)
    .filter((service) => !viewerId || (typeof service.ownerId === "string" && canDemoRequesterInteractWithProfileOwner(viewerId, service.ownerId))), {
    city: cityFilter,
    category: categoryFilter,
    subcategory: subcategoryFilter,
    query: searchFilter,
    tag: tagFilter,
    limit,
    offset
  });
  return res.json({ data: filtered, providers: filtered.map(toRorkServiceProvider) });
});

apiRouter.get("/services/providers", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const viewerId = getOptionalViewerId(req, authUser);
  const limit = parseListLimit(req.query.limit);
  const offset = parseListOffset(req.query.offset);
  const city = req.query.city;
  const cityFilter = typeof city === "string" && city.trim().length > 0 ? city.trim() : undefined;
  const categoryFilter = typeof req.query.category === "string" ? req.query.category : undefined;
  const subcategoryFilter = typeof req.query.subcategory === "string" ? req.query.subcategory : undefined;
  const searchFilter = typeof req.query.query === "string" ? req.query.query : typeof req.query.q === "string" ? req.query.q : undefined;
  const tagFilter = typeof req.query.tag === "string" ? req.query.tag : undefined;
  const dbProviders = await withDatabase(async (db) => {
    return (await getFilteredDbServicesForMarketplace(db, viewerId, {
      city: cityFilter,
      category: categoryFilter,
      subcategory: subcategoryFilter,
      query: searchFilter,
      tag: tagFilter
    }, limit, offset)).map(toRorkServiceProvider);
  });

  if (dbProviders) {
    return res.json({ providers: dbProviders });
  }

  const store = getDemoStore();
  const providers = filterServicesForMarketplace(store.services
    .filter(isPublicDemoService)
    .filter((service) => !viewerId || (typeof service.ownerId === "string" && canDemoRequesterInteractWithProfileOwner(viewerId, service.ownerId))), {
    city: cityFilter,
    category: categoryFilter,
    subcategory: subcategoryFilter,
    query: searchFilter,
    tag: tagFilter,
    limit,
    offset
  }).map(toRorkServiceProvider);
  return res.json({ providers });
});

apiRouter.get("/services/providers/:id", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const viewerId = getOptionalViewerId(req, authUser);
  let dbProviderMatched = false;
  const dbProvider = await withDatabase(async (db) => {
    const legacyProviderName = legacyRorkServiceProviderNamesById.get(req.params.id);
    const serviceLookupIds = getPrefixedEntityLookupIds(req.params.id, "s");
    const service = await db.service.findFirst({
      where: {
        status: "PUBLISHED",
        owner: publicServiceOwnerRelationWhere(),
        ...(legacyProviderName
          ? { OR: [{ id: { in: serviceLookupIds } }, { name: legacyProviderName }] }
          : { id: { in: serviceLookupIds } })
      },
      include: { owner: { include: { profile: true, settings: true } } }
    });
    if (service) {
      dbProviderMatched = true;
    }
    const viewerSettings = viewerId
      ? await db.userSettings.findUnique({ where: { userId: viewerId }, select: { hiddenProfileIds: true, blockedProfileIds: true } })
      : null;
    if (service && viewerId && !canRequesterSeeProfile(
      viewerId,
      service.ownerId,
      viewerSettings?.hiddenProfileIds,
      viewerSettings?.blockedProfileIds,
      service.owner?.settings?.blockedProfileIds
    )) {
      return null;
    }
    const [serviceWithReviewSummary] = service ? await withServiceReviewSummaries(db, [service]) : [];
    return serviceWithReviewSummary ? toRorkServiceProvider(dbServiceToShared(serviceWithReviewSummary)) : null;
  });

  if (dbProvider) {
    return res.json({ provider: dbProvider });
  }
  if (dbProviderMatched) {
    return res.status(404).json({ message: "Service provider not found" });
  }

  if (isProductionDatabaseAuthoritative()) {
    return res.status(404).json({ message: "Service provider not found" });
  }

  const service = findDemoServiceByIdOrLegacyProviderId(req.params.id);
  if (!service || !isPublicDemoService(service)) {
    return res.status(404).json({ message: "Service provider not found" });
  }
  if (viewerId) {
    const store = getDemoStore();
    const ownerId = typeof service.ownerId === "string" ? service.ownerId : null;
    const viewerPreference = store.userPreferences.find((preference) => participantIdsMatch(preference.userId, viewerId));
    const ownerPreference = ownerId ? store.userPreferences.find((preference) => participantIdsMatch(preference.userId, ownerId)) : undefined;
    if (ownerId && !canRequesterSeeProfile(viewerId, ownerId, viewerPreference?.hiddenProfileIds, viewerPreference?.blockedProfileIds, ownerPreference?.blockedProfileIds)) {
      return res.status(404).json({ message: "Service provider not found" });
    }
  }

  return res.json({ provider: toRorkServiceProvider(service) });
});

apiRouter.get("/services/categories", (_req: Request, res: Response) => {
  res.json({ categories: getRorkServiceCategories() });
});

apiRouter.post("/services/providers", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const businessName = trimmedString(req.body?.businessName);
  const category = trimmedString(req.body?.category);
  const bio = trimmedString(req.body?.bio);
  const location = trimmedString(req.body?.location);
  const [locationCityRaw, locationCountryRaw] = location.split(",").map((part: string) => part.trim());
  const serviceCity = locationCityRaw || location;
  const serviceCountry = locationCountryRaw || null;
  const subcategories = normalizeLimitedStringList(req.body?.subcategories, MAX_SERVICE_SUBCATEGORIES, 80);
  const rawServicesOffered: Array<{ name: string; price?: string; duration?: string }> = Array.isArray(req.body?.servicesOffered)
    ? req.body.servicesOffered
      .slice(0, MAX_SERVICE_OFFERINGS)
      .filter((item: unknown): item is { name: string; price?: string; duration?: string } => Boolean(item) && typeof item === "object" && typeof (item as { name?: unknown }).name === "string")
    : [];
  const firstServicePrice = rawServicesOffered.find((item) => typeof item.price === "string" && item.price.trim().length > 0)?.price?.trim().slice(0, 80);
  const priceIndication = typeof req.body?.priceIndication === "string" && req.body.priceIndication.trim().length > 0
    ? req.body.priceIndication.trim().slice(0, 80)
    : firstServicePrice ?? "450 - 1200 NOK";
  const listingPeriod = req.body?.listingPeriod === "day" || req.body?.listingPeriod === "week" || req.body?.listingPeriod === "month" || req.body?.listingPeriod === "year"
    ? req.body.listingPeriod
    : "week";
  const profileImageUrl = typeof req.body?.profileImageUrl === "string" && req.body.profileImageUrl.trim().length > 0 ? req.body.profileImageUrl.trim() : null;
  const coverImageUrl = typeof req.body?.coverImageUrl === "string" && req.body.coverImageUrl.trim().length > 0 ? req.body.coverImageUrl.trim() : null;
  const galleryImageUrls = normalizeLimitedStringList(req.body?.galleryImageUrls, MAX_SERVICE_GALLERY_IMAGES, 1000);
  const tags = normalizeLimitedStringList(req.body?.tags, MAX_SERVICE_TAGS, 80);
  const servicesOffered = rawServicesOffered
    .map((item: { name: string; price?: string; duration?: string }) => ({
      name: item.name.trim().slice(0, 120),
      price: typeof item.price === "string" && item.price.trim().length > 0 ? item.price.trim().slice(0, 80) : priceIndication,
      duration: typeof item.duration === "string" && item.duration.trim().length > 0 ? item.duration.trim().slice(0, 40) : undefined
    }))
    .filter((item: { name: string; price: string; duration?: string }) => item.name.length > 0);
  if (!businessName || !category || !bio || !location || subcategories.length === 0 || servicesOffered.length === 0) {
    return res.status(400).json({ message: "Provider name, category, subcategories, location, bio and services are required" });
  }
  if (
    isTooLong(businessName, MAX_SHORT_TEXT_LENGTH)
    || isTooLong(category, MAX_SHORT_TEXT_LENGTH)
    || isTooLong(location, MAX_SHORT_TEXT_LENGTH)
    || isTooLong(bio, MAX_LONG_TEXT_LENGTH)
  ) {
    return res.status(400).json({ message: `Provider name, category and location must be ${MAX_SHORT_TEXT_LENGTH} characters or less and bio must be ${MAX_LONG_TEXT_LENGTH} characters or less` });
  }
  const invalidServiceImageUrl = [profileImageUrl, coverImageUrl, ...galleryImageUrls]
    .filter((item): item is string => Boolean(item))
    .find((item) => !isHttpUrl(item));
  if (invalidServiceImageUrl) {
    return res.status(400).json({ message: "Service image URLs must start with http:// or https://" });
  }

  const db = getPrisma();
  const ownerId = authUser.userId;

  if (db) {
    try {
      const owner = await db.user.findFirst({
        where: { id: ownerId, ...publicServiceOwnerDbWhere() },
        select: { id: true, settings: { select: { preferredLanguage: true } } }
      });
      if (!owner) {
        return res.status(404).json({ message: "User not found" });
      }
      const serviceLanguage = normalizeLocale(owner.settings?.preferredLanguage);

      const { service } = await db.$transaction(async (tx) => {
        const provider = await tx.serviceProvider.create({
          data: {
            ownerId,
            businessName,
            category,
            bio,
            city: serviceCity,
            country: serviceCountry,
            profileImageUrl,
            coverImageUrl,
            galleryImageUrls,
            tags,
            isVerified: false,
            listingStatus: "pending_payment",
            status: "PUBLISHED"
          }
        });
        const service = await tx.service.create({
          data: {
            ownerId,
            providerId: provider.id,
            name: businessName,
            category,
            description: bio,
            city: serviceCity,
            country: serviceCountry,
            language: serviceLanguage,
            profileImageUrl,
            coverImageUrl,
            galleryImageUrls,
            servicesOffered,
            tags,
            subcategories,
            priceIndication,
            listingPeriod,
            listingStatus: "pending_payment" as const,
            isVerified: false,
            status: "PUBLISHED"
          }
        });
        const serviceListing = await tx.serviceListing.create({
          data: {
            serviceId: service.id,
            ownerId,
            period: listingPeriod,
            status: "pending_payment",
            startsAt: null,
            expiresAt: null
          }
        });
        const serviceImageUrls = uniqueCleanStrings([
          profileImageUrl,
          coverImageUrl,
          ...galleryImageUrls
        ]);
        if (serviceImageUrls.length > 0) {
          await tx.mediaAsset.createMany({
            data: serviceImageUrls.map((url, index) => ({
              ownerId,
              url,
              entityType: "service",
              entityId: service.id,
              purpose: index === 0 ? "profile_image" : index === 1 ? "cover_image" : "gallery_image",
              status: "PUBLISHED" as const
            }))
          });
        }
        await tx.paymentTransaction.create({
          data: {
            userId: ownerId,
            serviceId: service.id,
            serviceListingId: serviceListing.id,
            provider: "preview",
            providerRef: `preview-service-listing-${serviceListing.id}`,
            purpose: "service_listing",
            amountMinor: 0,
            currency: "NOK",
            status: "pending",
            metadata: {
              period: listingPeriod,
              preview: true
            } as Prisma.InputJsonValue
          }
        });

        return { provider, service, serviceListing };
      });
      const sharedService = {
        ...dbServiceToShared(service)
      };

      mutateDemoStore((store) => {
        const existingIndex = store.services.findIndex((item) => item.id === sharedService.id);
        if (existingIndex >= 0) {
          store.services[existingIndex] = { ...store.services[existingIndex], ...sharedService };
        } else {
          store.services.unshift(sharedService);
        }
        return sharedService;
      });
      return res.status(201).json({ provider: toRorkServiceProvider(sharedService) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Service provider creation failed", error)) {
        return res.status(500).json({ message: "Could not create service provider" });
      }
    }
  }

  if (!isPublicDemoServiceOwnerId(ownerId)) {
    return res.status(404).json({ message: "User not found" });
  }

  const createdService = mutateDemoStore((store) => {
    const item = {
      id: `s-new-${Date.now()}`,
      ownerId,
      name: businessName,
      category,
      description: bio,
      city: serviceCity,
      country: serviceCountry ?? "",
      language: "english" as const,
      rating: 5,
      reviews: 0,
      subcategories,
      priceIndication,
      listingPeriod,
      listingStatus: "pending_payment" as const,
      profileImageUrl: profileImageUrl ?? undefined,
      coverImageUrl: coverImageUrl ?? undefined,
      galleryImageUrls,
      servicesOffered,
      tags,
      verified: false,
      status: "published" as const
    };
    store.services.unshift(item);
    return item;
  });

  return res.status(201).json({ provider: toRorkServiceProvider(createdService) });
});

apiRouter.delete("/services/providers/:id", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const ownerId = authUser.userId;
  const serviceLookupIds = getPrefixedEntityLookupIds(req.params.id, "s");
  const legacyProviderName = legacyRorkServiceProviderNamesById.get(req.params.id);
  const db = getPrisma();

  if (db) {
    try {
      const service = await db.service.findFirst({
        where: legacyProviderName
          ? { OR: [{ id: { in: serviceLookupIds } }, { name: legacyProviderName }] }
          : { id: { in: serviceLookupIds } },
        select: { id: true, ownerId: true, providerId: true, status: true }
      });

      if (!service || service.status !== "PUBLISHED") {
        return res.status(404).json({ message: "Service provider not found" });
      }
      if (!participantIdsMatch(service.ownerId, ownerId)) {
        return res.status(403).json({ message: "Only the service owner can remove this provider profile" });
      }

      await db.$transaction(async (tx) => {
        const deletedAt = new Date();
        await tx.service.update({
          where: { id: service.id },
          data: { status: "HIDDEN", listingStatus: "removed" }
        });
        await tx.serviceListing.updateMany({
          where: { serviceId: service.id, ownerId },
          data: { status: "removed" }
        });
        await tx.serviceReview.updateMany({
          where: { serviceId: service.id, status: "PUBLISHED" },
          data: { status: "HIDDEN" }
        });
        await tx.mediaAsset.updateMany({
          where: { entityType: "service", entityId: service.id },
          data: { status: "HIDDEN", deletedAt }
        });
        if (service.providerId) {
          await tx.serviceProvider.updateMany({
            where: { id: service.providerId, ownerId },
            data: { status: "HIDDEN", listingStatus: "removed", deletedAt }
          });
        }
      });
      return res.json({ data: { providerId: service.id, deleted: true } });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Service provider delete failed", error)) {
        return res.status(500).json({ message: "Could not remove service provider" });
      }
    }
  }

  const removed = mutateDemoStore((store) => {
    const serviceLookupIdSet = new Set(serviceLookupIds);
    const service = store.services.find((item) => serviceLookupIdSet.has(item.id))
      ?? (legacyProviderName ? store.services.find((item) => item.name === legacyProviderName) : undefined);
    if (!service || !isPublicDemoService(service)) return null;
    if (!participantIdsMatch(service.ownerId ?? "", ownerId)) return "forbidden";
    service.status = "hidden";
    return service.id;
  });

  if (!removed) {
    return res.status(404).json({ message: "Service provider not found" });
  }
  if (removed === "forbidden") {
    return res.status(403).json({ message: "Only the service owner can remove this provider profile" });
  }

  return res.json({ data: { providerId: removed, deleted: true } });
});

apiRouter.get("/services/providers/:id/reviews", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const viewerId = getOptionalViewerId(req, authUser);
  const limit = parseListLimit(req.query.limit);
  const serviceLookupIds = getPrefixedEntityLookupIds(req.params.id, "s");

  const dbReviews = await withDatabase(async (db) => {
    const legacyProviderName = legacyRorkServiceProviderNamesById.get(req.params.id);
    const service = legacyProviderName
      ? await db.service.findFirst({
        where: { name: legacyProviderName, status: "PUBLISHED", owner: publicServiceOwnerRelationWhere() },
        select: { id: true, ownerId: true, owner: { select: { settings: { select: { blockedProfileIds: true } } } } }
      })
      : null;
    const serviceIds = service ? [service.id] : serviceLookupIds;
    const publicService = service ?? await db.service.findFirst({
      where: { id: { in: serviceIds }, status: "PUBLISHED", owner: publicServiceOwnerRelationWhere() },
      select: { id: true, ownerId: true, owner: { select: { settings: { select: { blockedProfileIds: true } } } } }
    });
    if (!publicService) {
      return [];
    }
    const viewerSettings = viewerId
      ? await db.userSettings.findUnique({ where: { userId: viewerId }, select: { hiddenProfileIds: true, blockedProfileIds: true } })
      : null;
    if (viewerId && !canRequesterSeeProfile(
      viewerId,
      publicService.ownerId,
      viewerSettings?.hiddenProfileIds,
      viewerSettings?.blockedProfileIds,
      publicService.owner?.settings?.blockedProfileIds
    )) {
      return [];
    }
    const reviews = await db.serviceReview.findMany({
      where: { serviceId: publicService.id, status: "PUBLISHED", author: publicDbUserRelationWhere() },
      include: { author: { include: { profile: true, settings: true } } },
      orderBy: { createdAt: "desc" },
      take: viewerId ? getUnfilteredMarketplaceTake(limit, true) : limit
    });
    return reviews
      .filter((review) => !viewerId || canRequesterSeeProfile(
        viewerId,
        review.authorId,
        viewerSettings?.hiddenProfileIds,
        viewerSettings?.blockedProfileIds,
        review.author?.settings?.blockedProfileIds
      ))
      .slice(0, limit)
      .map(dbServiceReviewToShared);
  });

  if (dbReviews) {
    return res.json({ reviews: dbReviews });
  }

  const demoService = findDemoServiceByIdOrLegacyProviderId(req.params.id);
  if (!demoService || !isPublicDemoService(demoService)) {
    return res.json({ reviews: [] });
  }
  if (viewerId && typeof demoService.ownerId === "string" && !canDemoRequesterInteractWithProfileOwner(viewerId, demoService.ownerId)) {
    return res.json({ reviews: [] });
  }
  const reviews = getDemoStore().serviceReviews
    .filter((item) => item.serviceId === demoService.id && item.status === "published" && isPublicDemoProfileId(item.authorId))
    .filter((item) => !viewerId || canDemoRequesterInteractWithProfileOwner(viewerId, item.authorId))
    .slice(0, limit)
    .map(enrichServiceReview);

  return res.json({ reviews });
});

apiRouter.post("/services/providers/:id/reviews", async (req: Request, res: Response) => {
  const rating = Number(req.body?.rating);
  const body = trimmedString(req.body?.body) || trimmedString(req.body?.comment);
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const authorId = authUser.userId;
  const serviceLookupIds = getPrefixedEntityLookupIds(req.params.id, "s");

  if (!body || body.length < 4) {
    return res.status(400).json({ message: "Review body must be at least 4 characters" });
  }
  if (isTooLong(body, MAX_MEDIUM_TEXT_LENGTH)) {
    return res.status(400).json({ message: `Review body must be ${MAX_MEDIUM_TEXT_LENGTH} characters or less` });
  }

  if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ message: "Review rating must be between 1 and 5" });
  }

  const db = getPrisma();
  if (db) {
    try {
      const legacyProviderName = legacyRorkServiceProviderNamesById.get(req.params.id);
      const [service, author] = await Promise.all([
        db.service.findFirst({
          where: legacyProviderName
            ? { status: "PUBLISHED", owner: publicServiceOwnerRelationWhere(), OR: [{ id: { in: serviceLookupIds } }, { name: legacyProviderName }] }
            : { id: { in: serviceLookupIds }, status: "PUBLISHED", owner: publicServiceOwnerRelationWhere() },
          select: { id: true, ownerId: true, owner: { select: { settings: { select: { blockedProfileIds: true } } } } }
        }),
        db.user.findFirst({ where: { id: authorId, ...publicDbUserWhere() }, select: { id: true } })
      ]);

      if (!service) {
        return res.status(404).json({ message: "Service provider not found" });
      }

      if (!author) {
        return res.status(404).json({ message: "Review author not found" });
      }
      if (!await canDbRequesterInteractWithProfileOwner(db, author.id, service.ownerId, service.owner?.settings?.blockedProfileIds)) {
        return res.status(404).json({ message: "Service provider not found" });
      }

      if (participantIdsMatch(service.ownerId, authorId)) {
        return res.status(400).json({ message: "You cannot review your own service listing" });
      }

      const normalizedRating = Number.isFinite(rating) ? Math.min(Math.max(Math.round(rating), 1), 5) : 5;
      const reviewIdentity = { serviceId: service.id, authorId };
      const existingReview = await db.serviceReview.findUnique({
        where: { serviceId_authorId: reviewIdentity },
        include: { author: { include: { profile: true, settings: true } } }
      });
      if (existingReview) {
        const updatedReview = await db.serviceReview.update({
          where: { serviceId_authorId: reviewIdentity },
          data: {
            rating: normalizedRating,
            body,
            status: "PUBLISHED"
          },
          include: { author: { include: { profile: true, settings: true } } }
        });

        return res.json({ review: dbServiceReviewToShared(updatedReview) });
      }

      let review;
      try {
        review = await db.serviceReview.create({
          data: {
            serviceId: service.id,
            authorId,
            rating: normalizedRating,
            body,
            status: "PUBLISHED"
          },
          include: { author: { include: { profile: true, settings: true } } }
        });
      } catch (error) {
        if (!isPrismaUniqueConstraintError(error)) {
          throw error;
        }

        const updatedReview = await db.serviceReview.update({
          where: { serviceId_authorId: reviewIdentity },
          data: {
            rating: normalizedRating,
            body,
            status: "PUBLISHED"
          },
          include: { author: { include: { profile: true, settings: true } } }
        });

        return res.json({ review: dbServiceReviewToShared(updatedReview) });
      }

      await createDatabaseNotification(db, {
        userId: service.ownerId,
        type: "SERVICE",
        entityType: "service",
        entityId: service.id,
        title: "New service review",
        body: `${body.slice(0, 72)}${body.length > 72 ? "..." : ""}`
      });

      const dbReview = dbServiceReviewToShared(review);
      return res.status(201).json({ review: dbReview });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Service review create failed", error)) {
        return res.status(500).json({ message: "Could not create service review" });
      }
    }
  }

  const createdReview = mutateDemoStore((store) => {
    const serviceLookupIds = getPrefixedEntityLookupIds(req.params.id, "s");
    const serviceLookupIdSet = new Set(serviceLookupIds);
    const legacyProviderName = legacyRorkServiceProviderNamesById.get(req.params.id);
    const service = store.services.find((existing) => serviceLookupIdSet.has(existing.id))
      ?? (legacyProviderName ? store.services.find((existing) => existing.name === legacyProviderName) : undefined);
    if (!service || !isPublicDemoService(service) || !isPublicDemoProfileId(authorId)) {
      return null;
    }
    if (typeof service.ownerId === "string" && !canDemoRequesterInteractWithProfileOwner(authorId, service.ownerId)) {
      return null;
    }
    if (service.ownerId && participantIdsMatch(service.ownerId, authorId)) {
      return "self-review";
    }

    const normalizedRating = Number.isFinite(rating) ? Math.min(Math.max(Math.round(rating), 1), 5) : 5;
    const existingReview = store.serviceReviews.find((review) => review.serviceId === service.id && participantIdsMatch(review.authorId, authorId));
    if (existingReview) {
      existingReview.rating = normalizedRating;
      existingReview.body = body;
      existingReview.status = "published";
      existingReview.createdAt = nowIso();
      const publishedReviews = store.serviceReviews.filter((review) => review.serviceId === service.id && review.status === "published");
      service.reviews = publishedReviews.length;
      service.rating = publishedReviews.length > 0
        ? Number((publishedReviews.reduce((sum, review) => sum + review.rating, 0) / publishedReviews.length).toFixed(1))
        : 5;
      return existingReview;
    }

    const item = {
      id: `sr-new-${Date.now()}`,
      serviceId: service.id,
      authorId,
      rating: normalizedRating,
      body,
      createdAt: nowIso(),
      status: "published" as const
    };
    store.serviceReviews.unshift(item);
    const nextReviewCount = service.reviews + 1;
    service.rating = Number((((service.rating * service.reviews) + item.rating) / nextReviewCount).toFixed(1));
    service.reviews = nextReviewCount;
    return item;
  });

  if (createdReview === "self-review") {
    return res.status(400).json({ message: "You cannot review your own service listing" });
  }

  if (!createdReview) {
    return res.status(404).json({ message: "Service provider not found" });
  }

  const store = getDemoStore();
  const reviewedService = store.services.find((service) => service.id === createdReview.serviceId);
  if (reviewedService?.ownerId) {
    createNotification({
      type: "service",
      entityType: "service",
      entityId: reviewedService.id,
      title: "New service review",
      body: `${createdReview.body.slice(0, 72)}${createdReview.body.length > 72 ? "..." : ""}`,
      userId: reviewedService.ownerId
    });
  }

  return res.status(201).json({ review: enrichServiceReview(createdReview) });
});

apiRouter.delete("/services/providers/:id/reviews/:reviewId", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const authorId = authUser.userId;
  const serviceLookupIds = getPrefixedEntityLookupIds(req.params.id, "s");
  const reviewLookupIds = getPrefixedEntityLookupIds(req.params.reviewId, "sr");
  const db = getPrisma();

  if (db) {
    try {
      const legacyProviderName = legacyRorkServiceProviderNamesById.get(req.params.id);
      const review = await db.serviceReview.findFirst({
        where: {
          id: { in: reviewLookupIds },
          service: legacyProviderName
            ? { status: "PUBLISHED", owner: publicServiceOwnerRelationWhere(), OR: [{ id: { in: serviceLookupIds } }, { name: legacyProviderName }] }
            : { id: { in: serviceLookupIds }, status: "PUBLISHED", owner: publicServiceOwnerRelationWhere() }
        },
        select: { id: true, authorId: true, serviceId: true, status: true }
      });

      if (!review || review.status !== "PUBLISHED") {
        return res.status(404).json({ message: "Service review not found" });
      }
      if (!participantIdsMatch(review.authorId, authorId)) {
        return res.status(403).json({ message: "Only the review owner can delete this review" });
      }

      await db.serviceReview.update({ where: { id: review.id }, data: { status: "HIDDEN" } });
      return res.json({ data: { reviewId: review.id, serviceId: review.serviceId, deleted: true } });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Service review deletion failed", error)) {
        return res.status(500).json({ message: "Could not delete service review" });
      }
    }
  }

  const deleted = mutateDemoStore((store) => {
    const serviceLookupIdSet = new Set(serviceLookupIds);
    const reviewLookupIdSet = new Set(reviewLookupIds);
    const legacyProviderName = legacyRorkServiceProviderNamesById.get(req.params.id);
    const service = store.services.find((existing) => serviceLookupIdSet.has(existing.id))
      ?? (legacyProviderName ? store.services.find((existing) => existing.name === legacyProviderName) : undefined);
    const review = store.serviceReviews.find((item) => reviewLookupIdSet.has(item.id) && item.serviceId === service?.id);
    if (!service || !isPublicDemoService(service) || !review || review.status !== "published") return null;
    if (!participantIdsMatch(review.authorId, authorId)) return "forbidden";
    review.status = "hidden";
    const publishedReviews = store.serviceReviews.filter((item) => item.serviceId === service.id && item.status === "published");
    service.reviews = publishedReviews.length;
    service.rating = publishedReviews.length > 0
      ? Number((publishedReviews.reduce((sum, item) => sum + item.rating, 0) / publishedReviews.length).toFixed(1))
      : 5;
    return { reviewId: review.id, serviceId: service.id };
  });

  if (!deleted) {
    return res.status(404).json({ message: "Service review not found" });
  }
  if (deleted === "forbidden") {
    return res.status(403).json({ message: "Only the review owner can delete this review" });
  }

  return res.json({ data: { ...deleted, deleted: true } });
});

apiRouter.get("/services/:id", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const viewerId = getOptionalViewerId(req, authUser);
  let dbServiceMatched = false;
  const dbService = await withDatabase(async (db) => {
    const legacyProviderName = legacyRorkServiceProviderNamesById.get(req.params.id);
    const serviceLookupIds = getPrefixedEntityLookupIds(req.params.id, "s");
    const service = await db.service.findFirst({
      where: {
        status: "PUBLISHED",
        owner: publicServiceOwnerRelationWhere(),
        ...(legacyProviderName
          ? { OR: [{ id: { in: serviceLookupIds } }, { name: legacyProviderName }] }
          : { id: { in: serviceLookupIds } })
      },
      include: { owner: { include: { profile: true, settings: true } } }
    });
    if (service) {
      dbServiceMatched = true;
    }
    const viewerSettings = viewerId
      ? await db.userSettings.findUnique({ where: { userId: viewerId }, select: { hiddenProfileIds: true, blockedProfileIds: true } })
      : null;
    if (service && viewerId && !canRequesterSeeProfile(
      viewerId,
      service.ownerId,
      viewerSettings?.hiddenProfileIds,
      viewerSettings?.blockedProfileIds,
      service.owner?.settings?.blockedProfileIds
    )) {
      return null;
    }
    const [serviceWithReviewSummary] = service ? await withServiceReviewSummaries(db, [service]) : [];
    return serviceWithReviewSummary ? dbServiceToShared(serviceWithReviewSummary) : null;
  });

  if (dbService) {
    return res.json({ data: dbService });
  }
  if (dbServiceMatched) {
    return res.status(404).json({ message: "Service not found" });
  }

  if (isProductionDatabaseAuthoritative()) {
    return res.status(404).json({ message: "Service not found" });
  }

  const service = findDemoServiceByIdOrLegacyProviderId(req.params.id);
  if (!service || !isPublicDemoService(service)) {
    return res.status(404).json({ message: "Service not found" });
  }
  if (viewerId) {
    const store = getDemoStore();
    const ownerId = typeof service.ownerId === "string" ? service.ownerId : null;
    const viewerPreference = store.userPreferences.find((preference) => participantIdsMatch(preference.userId, viewerId));
    const ownerPreference = ownerId ? store.userPreferences.find((preference) => participantIdsMatch(preference.userId, ownerId)) : undefined;
    if (ownerId && !canRequesterSeeProfile(viewerId, ownerId, viewerPreference?.hiddenProfileIds, viewerPreference?.blockedProfileIds, ownerPreference?.blockedProfileIds)) {
      return res.status(404).json({ message: "Service not found" });
    }
  }

  return res.json({ data: service });
});

apiRouter.post("/services", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const ownerId = authUser.userId;
  const name = trimmedString(req.body?.name);
  const category = trimmedString(req.body?.category);
  const description = trimmedString(req.body?.description);
  const city = trimmedString(req.body?.city);
  const country = trimmedString(req.body?.country) || null;
  const requestedLanguage = trimmedString(req.body?.language);
  if (!name || !category || !description || !city) {
    return res.status(400).json({ message: "Service name, category, description and city are required" });
  }
  if (
    isTooLong(name, MAX_SHORT_TEXT_LENGTH)
    || isTooLong(category, MAX_SHORT_TEXT_LENGTH)
    || isTooLong(city, MAX_SHORT_TEXT_LENGTH)
    || isTooLong(country ?? "", MAX_SHORT_TEXT_LENGTH)
    || isTooLong(requestedLanguage ?? "", MAX_SHORT_TEXT_LENGTH)
    || isTooLong(description, MAX_LONG_TEXT_LENGTH)
  ) {
    return res.status(400).json({ message: `Service name, category and city must be ${MAX_SHORT_TEXT_LENGTH} characters or less and description must be ${MAX_LONG_TEXT_LENGTH} characters or less` });
  }

  const db = getPrisma();

  if (db) {
    try {
      const owner = await db.user.findFirst({
        where: { id: ownerId, ...publicServiceOwnerDbWhere() },
        select: { id: true, settings: { select: { preferredLanguage: true } } }
      });
      if (!owner) {
        return res.status(404).json({ message: "User not found" });
      }
      const language = requestedLanguage ? normalizeLocale(requestedLanguage) : normalizeLocale(owner.settings?.preferredLanguage);

      const service = await db.service.create({
        data: {
          ownerId,
          name,
          category,
          description,
          city,
          country,
          language,
          isVerified: false,
          status: "PUBLISHED"
        }
      });
      return res.status(201).json({ data: dbServiceToShared(service) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Service creation failed", error)) {
        return res.status(500).json({ message: "Could not create service" });
      }
    }
  }

  if (!isPublicDemoServiceOwnerId(ownerId)) {
    return res.status(404).json({ message: "User not found" });
  }

  const createdService = mutateDemoStore((store) => {
    const item = {
      id: `s-new-${Date.now()}`,
      ownerId,
      name,
      category,
      description,
      city,
      country: country ?? "",
      language: requestedLanguage ? normalizeLocale(requestedLanguage) : "english" as const,
      rating: 5,
      reviews: 0,
      verified: false,
      status: "published" as const
    };
    store.services.unshift(item);
    return item;
  });
  createNotification({
    type: "service",
    entityType: "service",
    entityId: createdService.id,
    title: "Service published",
    body: createdService.name,
    userId: ownerId
  });

  res.status(201).json({
    data: createdService
  });
});

apiRouter.get("/events", async (req: Request, res: Response) => {
  const city = req.query.city;
  const cityFilter = typeof city === "string" && city.trim().length > 0 ? city.trim() : undefined;
  const categoryFilter = typeof req.query.category === "string" ? req.query.category : undefined;
  const searchFilter = typeof req.query.query === "string" ? req.query.query : typeof req.query.q === "string" ? req.query.q : undefined;
  const includeHidden = req.query.includeHidden === "true" || req.query.admin === "true";
  if (includeHidden && !(await requireAdminRequest(req, res))) {
    return;
  }

  const authUser = getRequestUser(req);
  const userId = getOptionalViewerId(req, authUser);
  const limit = parseListLimit(req.query.limit);
  const offset = parseListOffset(req.query.offset);
  const take = Math.min(offset + getUnfilteredMarketplaceTake(limit, Boolean(categoryFilter || searchFilter || includeHidden || userId)), 5000);
  const databaseSearchFilter = getCaseInsensitiveContainsFilter(searchFilter);
  const dbEvents = await withDatabase(async (db) => {
    const viewerSettings = userId
      ? await db.userSettings.findUnique({ where: { userId }, select: { hiddenProfileIds: true, blockedProfileIds: true } })
      : null;
    const events = await db.event.findMany({
      where: {
        status: includeHidden ? undefined : "PUBLISHED",
        organizer: includeHidden ? undefined : publicDbUserRelationWhere(),
        category: categoryFilter ? { equals: categoryFilter, mode: "insensitive" } : undefined,
        city: cityFilter ? { equals: cityFilter, mode: "insensitive" } : undefined,
        OR: databaseSearchFilter ? [
          { title: databaseSearchFilter },
          { description: databaseSearchFilter },
          { category: databaseSearchFilter },
          { city: databaseSearchFilter },
          { country: databaseSearchFilter }
        ] : undefined
      },
      include: { organizer: { include: { profile: true, settings: true } }, _count: { select: { attendees: true } } },
      orderBy: { startsAt: "asc" },
      take
    });
    const rsvpedEventIds = userId
      ? new Set((await db.eventAttendee.findMany({
        where: { userId, eventId: { in: events.map((event) => event.id) } },
        select: { eventId: true }
      })).map((attendee) => attendee.eventId))
      : new Set<string>();
    return filterEventsForMarketplace(
      events
        .filter((event) => includeHidden || !userId || canRequesterSeeProfile(
          userId,
          event.organizerId,
          viewerSettings?.hiddenProfileIds,
          viewerSettings?.blockedProfileIds,
          event.organizer?.settings?.blockedProfileIds
        ))
        .map((event) => ({ ...dbEventToShared(event), isRsvp: rsvpedEventIds.has(event.id) })),
      { city: cityFilter, category: categoryFilter, query: searchFilter, limit, offset }
    );
  });

  if (dbEvents) {
    return res.json({ data: dbEvents, events: dbEvents.map(toRorkEvent) });
  }

  const store = getDemoStore();
  const filtered = filterEventsForMarketplace(
    store.events
      .filter((event) => includeHidden || isPublicDemoEvent(event))
      .filter((event) => includeHidden || !userId || (typeof event.organizerId === "string" && canDemoRequesterInteractWithProfileOwner(userId, event.organizerId))),
    { city: cityFilter, category: categoryFilter, query: searchFilter, limit, offset }
  );
  return res.json({ data: filtered, events: filtered.map(toRorkEvent) });
});

apiRouter.patch("/events/:id/rsvp", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const rsvpUserId = authUser.userId;
  const isRsvp = req.body?.isRsvp;
  if (typeof isRsvp !== "boolean") {
    return res.status(400).json({ message: "RSVP state is required" });
  }
  const eventLookupIds = getPrefixedEntityLookupIds(req.params.id, "e");

  const db = getPrisma();

  if (db) {
    try {
      const [eventExists, userExists] = await Promise.all([
        db.event.findFirst({
          where: { id: { in: eventLookupIds }, status: "PUBLISHED", organizer: publicDbUserRelationWhere() },
          select: { id: true, organizerId: true, organizer: { select: { settings: { select: { blockedProfileIds: true } } } } }
        }),
        db.user.findFirst({ where: { id: rsvpUserId, ...publicDbUserWhere() }, select: { id: true } })
      ]);

      if (!eventExists) {
        return res.status(404).json({ message: "Event not found" });
      }

      if (!userExists) {
        return res.status(404).json({ message: "User not found" });
      }
      if (!await canDbRequesterInteractWithProfileOwner(db, userExists.id, eventExists.organizerId, eventExists.organizer?.settings?.blockedProfileIds)) {
        return res.status(404).json({ message: "Event not found" });
      }

      if (participantIdsMatch(eventExists.organizerId, rsvpUserId)) {
        return res.status(400).json({ message: "Event organizer cannot RSVP to their own event" });
      }

      if (isRsvp) {
        await db.eventAttendee.upsert({
          where: { eventId_userId: { eventId: eventExists.id, userId: rsvpUserId } },
          update: { status: "going" },
          create: { eventId: eventExists.id, userId: rsvpUserId, status: "going" }
        });
      } else {
        await db.eventAttendee.deleteMany({ where: { eventId: eventExists.id, userId: rsvpUserId } });
      }

      const event = await db.event.findUnique({
        where: { id: eventExists.id },
        include: { organizer: { include: { profile: true, settings: true } }, _count: { select: { attendees: true } } }
      });
      if (!event) {
        return res.status(404).json({ message: "Event not found" });
      }

      const dbEvent = dbEventToShared(event);
      return res.json({ event: { ...toRorkEvent(dbEvent), isRsvp } });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Event RSVP failed", error)) {
        return res.status(500).json({ message: "Could not update RSVP" });
      }
    }
  }

  const updated = mutateDemoStore((store) => {
    const eventLookupIdSet = new Set(eventLookupIds);
    const event = store.events.find((item) => eventLookupIdSet.has(item.id));
    if (!event || !isPublicDemoEvent(event) || !isPublicDemoProfileId(rsvpUserId)) return null;
    if (typeof event.organizerId === "string" && !canDemoRequesterInteractWithProfileOwner(rsvpUserId, event.organizerId)) return null;
    if (participantIdsMatch(event.organizerId ?? "", rsvpUserId)) {
      return "self-rsvp";
    }
    const wasRsvp = Boolean(event.isRsvp);
    if (wasRsvp !== isRsvp) {
      event.attendees = isRsvp ? event.attendees + 1 : Math.max(0, event.attendees - 1);
    }
    event.isRsvp = isRsvp;
    return event;
  });

  if (!updated) {
    return res.status(404).json({ message: "Event not found" });
  }

  if (updated === "self-rsvp") {
    return res.status(400).json({ message: "Event organizer cannot RSVP to their own event" });
  }

  return res.json({ event: { ...toRorkEvent(updated), isRsvp } });
});

apiRouter.delete("/events/:id", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const organizerId = authUser.userId;
  const eventLookupIds = getPrefixedEntityLookupIds(req.params.id, "e");
  const db = getPrisma();

  if (db) {
    try {
      const event = await db.event.findFirst({
        where: { id: { in: eventLookupIds } },
        select: { id: true, organizerId: true, status: true }
      });
      if (!event || event.status !== "PUBLISHED") {
        return res.status(404).json({ message: "Event not found" });
      }
      if (!participantIdsMatch(event.organizerId, organizerId)) {
        return res.status(403).json({ message: "Only the event organizer can remove this event" });
      }

      await db.$transaction(async (tx) => {
        const deletedAt = new Date();
        await tx.event.update({ where: { id: event.id }, data: { status: "HIDDEN" } });
        await tx.mediaAsset.updateMany({
          where: { entityType: "event", entityId: event.id },
          data: { status: "HIDDEN", deletedAt }
        });
      });
      return res.json({ data: { eventId: event.id, deleted: true } });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Event delete failed", error)) {
        return res.status(500).json({ message: "Could not remove event" });
      }
    }
  }

  const removed = mutateDemoStore((store) => {
    const eventLookupIdSet = new Set(eventLookupIds);
    const event = store.events.find((item) => eventLookupIdSet.has(item.id));
    if (!event || !isPublicDemoEvent(event)) return null;
    if (!participantIdsMatch(event.organizerId ?? "", organizerId)) return "forbidden";
    event.status = "hidden";
    return event.id;
  });

  if (!removed) {
    return res.status(404).json({ message: "Event not found" });
  }
  if (removed === "forbidden") {
    return res.status(403).json({ message: "Only the event organizer can remove this event" });
  }

  return res.json({ data: { eventId: removed, deleted: true } });
});

apiRouter.get("/events/:id", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const userId = getOptionalViewerId(req, authUser);
  const eventLookupIds = getPrefixedEntityLookupIds(req.params.id, "e");
  let dbEventMatched = false;
  const dbEvent = await withDatabase(async (db) => {
    const event = await db.event.findFirst({
      where: { id: { in: eventLookupIds } },
      include: { organizer: { include: { profile: true, settings: true } }, _count: { select: { attendees: true } } }
    });
    if (!event || event.status !== "PUBLISHED") {
      return null;
    }
    dbEventMatched = true;
    const organizer = await db.user.findFirst({ where: { id: event.organizerId, ...publicDbUserWhere() }, select: { id: true } });
    if (!organizer) {
      return null;
    }
    const [viewerSettings, organizerSettings] = userId
      ? await Promise.all([
        db.userSettings.findUnique({ where: { userId }, select: { hiddenProfileIds: true, blockedProfileIds: true } }),
        db.userSettings.findUnique({ where: { userId: event.organizerId }, select: { blockedProfileIds: true } })
      ])
      : [null, null];
    if (userId && !canRequesterSeeProfile(
      userId,
      event.organizerId,
      viewerSettings?.hiddenProfileIds,
      viewerSettings?.blockedProfileIds,
      organizerSettings?.blockedProfileIds
    )) {
      return null;
    }
    const isRsvp = userId
      ? await db.eventAttendee.count({ where: { eventId: event.id, userId } }).then((count) => count > 0)
      : false;
    return { ...dbEventToShared(event), isRsvp };
  });

  if (dbEvent) {
    const event = toRorkEvent(dbEvent);
    return res.json({ data: event, event });
  }
  if (dbEventMatched) {
    return res.status(404).json({ message: "Event not found" });
  }

  if (isProductionDatabaseAuthoritative()) {
    return res.status(404).json({ message: "Event not found" });
  }

  const eventLookupIdSet = new Set(eventLookupIds);
  const store = getDemoStore();
  const event = store.events.find((item) => eventLookupIdSet.has(item.id));
  if (!event || !isPublicDemoEvent(event)) {
    return res.status(404).json({ message: "Event not found" });
  }
  if (userId) {
    const organizerId = typeof event.organizerId === "string" ? event.organizerId : null;
    const viewerPreference = store.userPreferences.find((preference) => participantIdsMatch(preference.userId, userId));
    const organizerPreference = organizerId ? store.userPreferences.find((preference) => participantIdsMatch(preference.userId, organizerId)) : undefined;
    if (organizerId && !canRequesterSeeProfile(userId, organizerId, viewerPreference?.hiddenProfileIds, viewerPreference?.blockedProfileIds, organizerPreference?.blockedProfileIds)) {
      return res.status(404).json({ message: "Event not found" });
    }
  }

  const payload = toRorkEvent(event);
  return res.json({ data: payload, event: payload });
});

apiRouter.post("/events", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const organizerId = authUser.userId;
  const title = trimmedString(req.body?.title);
  const description = trimmedString(req.body?.description);
  const city = trimmedString(req.body?.city);
  const category = trimmedString(req.body?.category) || "Community";
  const country = trimmedString(req.body?.country) || null;
  const requestedLanguage = trimmedString(req.body?.language);
  const language = requestedLanguage ? normalizeLocale(requestedLanguage) : undefined;
  const coverImageUrl = trimmedString(req.body?.coverImageUrl);
  const startsAt = parseEventStartsAt(req.body?.startsAt);
  if (!title || !description || !city) {
    return res.status(400).json({ message: "Event title, description and city are required" });
  }
  if (
    isTooLong(title, MAX_SHORT_TEXT_LENGTH)
    || isTooLong(category, MAX_SHORT_TEXT_LENGTH)
    || isTooLong(city, MAX_SHORT_TEXT_LENGTH)
    || isTooLong(country ?? "", MAX_SHORT_TEXT_LENGTH)
    || isTooLong(language ?? "", MAX_SHORT_TEXT_LENGTH)
    || isTooLong(description, MAX_LONG_TEXT_LENGTH)
  ) {
    return res.status(400).json({ message: `Event title, category, city, country and language must be ${MAX_SHORT_TEXT_LENGTH} characters or less and description must be ${MAX_LONG_TEXT_LENGTH} characters or less` });
  }
  if (!startsAt) {
    return res.status(400).json({ message: "Valid event date and time are required" });
  }
  if (!isFutureEventDate(startsAt)) {
    return res.status(400).json({ message: "Event date and time must be in the future" });
  }
  if (coverImageUrl && !isHttpUrl(coverImageUrl)) {
    return res.status(400).json({ message: "Event cover image URL must start with http:// or https://" });
  }

  const db = getPrisma();

  if (db) {
    try {
      const organizer = await db.user.findFirst({
        where: { id: organizerId, ...publicDbUserWhere() },
        select: { id: true, settings: { select: { preferredLanguage: true } } }
      });
      if (!organizer) {
        return res.status(404).json({ message: "User not found" });
      }
      const eventLanguage = language ?? normalizeLocale(organizer.settings?.preferredLanguage);

      const event = await db.$transaction(async (tx) => {
        const event = await tx.event.create({
          data: {
            organizerId,
            title,
            description,
            category,
            city,
            country,
            language: eventLanguage,
            coverImageUrl: coverImageUrl || null,
            startsAt,
            status: "PUBLISHED"
          },
          include: { organizer: { include: { profile: true, settings: true } }, _count: { select: { attendees: true } } }
        });
        if (coverImageUrl) {
          await tx.mediaAsset.create({
            data: {
              ownerId: organizerId,
              url: coverImageUrl,
              entityType: "event",
              entityId: event.id,
              purpose: "cover_image",
              status: "PUBLISHED"
            }
          });
        }
        return event;
      });
      const sharedEvent = dbEventToShared(event);
      return res.status(201).json({ data: sharedEvent, event: toRorkEvent(sharedEvent) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Event creation failed", error)) {
        return res.status(500).json({ message: "Could not create event" });
      }
    }
  }

  if (!isPublicDemoProfileId(organizerId)) {
    return res.status(404).json({ message: "User not found" });
  }

  const createdEvent = mutateDemoStore((store) => {
    const item = {
      id: `e-new-${Date.now()}`,
      organizerId,
      title,
      description,
      category,
      city,
      country: country ?? "",
      language: language ?? "english" as const,
      dateLabel: formatEventDateLabel(startsAt),
      startsAt: startsAt.toISOString(),
      timeLabel: formatEventTimeLabel(startsAt),
      attendees: 1,
      coverImage: (coverImageUrl || store.events[0]?.coverImage) ?? "",
      status: "published" as const
    };
    store.events.unshift(item);
    return item;
  });
  createNotification({
    type: "event",
    entityType: "event",
    entityId: createdEvent.id,
    title: "Event published",
    body: createdEvent.title,
    userId: organizerId
  });

  res.status(201).json({
    data: createdEvent,
    event: toRorkEvent(createdEvent)
  });
});

apiRouter.get("/saved", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = authUser.userId;
  const limit = parseListLimit(req.query.limit);

  const dbSaved = await withDatabase(async (db) => {
    const currentUser = await db.user.findFirst({ where: { id: userId, ...publicDbUserWhere() }, select: { id: true } });
    if (!currentUser) {
      return "__USER_NOT_FOUND__" as const;
    }

    const items = await db.savedItem.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: getUnfilteredMarketplaceTake(limit, true)
    });

    const idsByType = items.reduce((acc, item) => {
      acc[item.entityType].push(item.entityId);
      return acc;
    }, {
      POST: [] as string[],
      QUESTION: [] as string[],
      SERVICE: [] as string[],
      EVENT: [] as string[],
      PROFILE: [] as string[]
    });

    const [posts, questions, services, events, profileUsers, requesterSettings] = await Promise.all([
      db.post.findMany({ where: { id: { in: idsByType.POST }, status: "PUBLISHED", ...dbPostVisibilityWhere(userId), ...dbPostNotHiddenByViewerWhere(userId), author: publicDbUserRelationWhere() }, select: { id: true, caption: true, authorId: true, author: { select: { settings: { select: { blockedProfileIds: true } } } } } }),
      db.question.findMany({ where: { id: { in: idsByType.QUESTION }, status: "PUBLISHED", author: publicDbUserRelationWhere() }, select: { id: true, title: true, authorId: true, author: { select: { settings: { select: { blockedProfileIds: true } } } } } }),
      db.service.findMany({ where: { id: { in: idsByType.SERVICE }, status: "PUBLISHED", owner: publicServiceOwnerRelationWhere() }, select: { id: true, name: true, ownerId: true, owner: { select: { settings: { select: { blockedProfileIds: true } } } } } }),
      db.event.findMany({ where: { id: { in: idsByType.EVENT }, status: "PUBLISHED", organizer: publicDbUserRelationWhere() }, select: { id: true, title: true, organizerId: true, organizer: { select: { settings: { select: { blockedProfileIds: true } } } } } }),
      db.user.findMany({ where: { AND: [{ OR: [{ id: { in: idsByType.PROFILE } }, { profile: { id: { in: idsByType.PROFILE } } }] }, publicDbUserWhere()] }, include: { profile: true, settings: true } }),
      db.userSettings.findUnique({ where: { userId }, select: { hiddenProfileIds: true, blockedProfileIds: true } })
    ]);

    const postById = new Map(posts.map((item) => [item.id, item]));
    const questionById = new Map(questions.map((item) => [item.id, item]));
    const serviceById = new Map(services.map((item) => [item.id, item]));
    const eventById = new Map(events.map((item) => [item.id, item]));
    const profileUserById = new Map<string, (typeof profileUsers)[number]>();
    profileUsers.forEach((item) => {
      profileUserById.set(item.id, item);
      if (item.profile?.id) {
        profileUserById.set(item.profile.id, item);
      }
    });

    const itemsWithPreviews = items.map((item) => {
      const sharedItem = dbSavedItemToShared(item);
      if (item.entityType === "POST") {
        const post = postById.get(item.entityId);
        if (post && !canRequesterSeeProfile(userId, post.authorId, requesterSettings?.hiddenProfileIds, requesterSettings?.blockedProfileIds, post.author?.settings?.blockedProfileIds)) {
          return null;
        }
        return post ? { ...sharedItem, entityTitle: post.caption ?? "Post", entityMeta: "Post", route: "/post-detail" } : null;
      }
      if (item.entityType === "QUESTION") {
        const question = questionById.get(item.entityId);
        if (question && !canRequesterSeeProfile(userId, question.authorId, requesterSettings?.hiddenProfileIds, requesterSettings?.blockedProfileIds, question.author?.settings?.blockedProfileIds)) {
          return null;
        }
        return question ? { ...sharedItem, entityTitle: question.title ?? "Question", entityMeta: "Question", route: "/question-detail" } : null;
      }
      if (item.entityType === "SERVICE") {
        const service = serviceById.get(item.entityId);
        if (service && !canRequesterSeeProfile(userId, service.ownerId, requesterSettings?.hiddenProfileIds, requesterSettings?.blockedProfileIds, service.owner?.settings?.blockedProfileIds)) {
          return null;
        }
        return service ? { ...sharedItem, entityTitle: service.name ?? "Service", entityMeta: "Service", route: "/service-profile" } : null;
      }
      if (item.entityType === "EVENT") {
        const event = eventById.get(item.entityId);
        if (event && !canRequesterSeeProfile(userId, event.organizerId, requesterSettings?.hiddenProfileIds, requesterSettings?.blockedProfileIds, event.organizer?.settings?.blockedProfileIds)) {
          return null;
        }
        return event ? { ...sharedItem, entityTitle: event.title ?? "Event", entityMeta: "Event", route: "/event-detail" } : null;
      }
      if (item.entityType === "PROFILE") {
        const profileUser = profileUserById.get(item.entityId) ?? profileUserById.get(normalizeParticipantId(item.entityId));
        if (!profileUser) return null;
        if (!canRequesterSeeProfile(
          userId,
          profileUser.id,
          requesterSettings?.hiddenProfileIds,
          requesterSettings?.blockedProfileIds,
          profileUser.settings?.blockedProfileIds
        )) {
          return null;
        }
        const profile = dbUserToSharedProfile(profileUser);
        return { ...sharedItem, entityTitle: profile.name, entityMeta: "Person", entityAvatar: profile.avatar, route: "/user-profile" };
      }

      return sharedItem;
    });

    return dedupeSavedItems(itemsWithPreviews.filter((item): item is NonNullable<typeof item> => Boolean(item))).slice(0, limit);
  });

  if (dbSaved === "__USER_NOT_FOUND__") {
    return res.status(404).json({ message: "User not found" });
  }

  if (dbSaved) {
    return res.json({ data: dbSaved });
  }

  if (!isPublicDemoProfileId(userId)) {
    return res.status(404).json({ message: "User not found" });
  }

  const store = getDemoStore();
  const preferenceByUserId = new Map(store.userPreferences.map((preference) => [normalizeParticipantId(preference.userId), preference]));
  const requesterPreference = preferenceByUserId.get(normalizeParticipantId(userId));

  return res.json({
    data: dedupeSavedItems(store.savedItems
      .filter((item) => item.userId === userId)
      .filter((item) => isVisibleDemoEntityRef(item.entityType, item.entityId))
      .filter((item) => {
        const ownerProfileId = getDemoEntityOwnerProfileId(item.entityType, item.entityId);
        if (!ownerProfileId) {
          return true;
        }
        const targetPreference = preferenceByUserId.get(normalizeParticipantId(ownerProfileId));
        return canRequesterSeeProfile(
          userId,
          ownerProfileId,
          requesterPreference?.hiddenProfileIds,
          requesterPreference?.blockedProfileIds,
          targetPreference?.blockedProfileIds
        );
      })
      .slice(0, limit)
      .map((item) => ({
        ...item,
        ...resolveEntityPreview(item.entityType, item.entityId)
      })))
  });
});

apiRouter.post("/saved", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = authUser.userId;
  const entityType = trimmedString(req.body?.entityType).toLowerCase();
  const entityId = trimmedString(req.body?.entityId);
  if (!entityType || !entityId) {
    return res.status(400).json({ message: "Saved item type and target are required" });
  }

  const dbType = toDbSavedItemType(entityType);

  if (!dbType) {
    return res.status(400).json({ message: "Unsupported saved item type" });
  }
  const savedEntityType = toSharedSavedEntityType(entityType);

  const db = getPrisma();
  if (db) {
    try {
      const currentUser = await requireActiveDatabaseUser(db, userId, res);
      if (!currentUser) {
        return;
      }
      let savedEntityId = entityId;
      const savedEntityLookupIds = new Set<string>([entityId, savedEntityId]);
      let entityExists = 0;
      let savedEntityOwnerId: string | null = null;
      let savedEntityOwnerSettings: { blockedProfileIds: string[] } | null | undefined;
      if (dbType === "SERVICE") {
        const serviceLookupIds = getPrefixedEntityLookupIds(entityId, "s");
        serviceLookupIds.forEach((id) => savedEntityLookupIds.add(id));
        const legacyProviderName = legacyRorkServiceProviderNamesById.get(entityId);
        const serviceTarget = await db.service.findFirst({
          where: legacyProviderName
            ? { status: "PUBLISHED", owner: publicServiceOwnerRelationWhere(), OR: [{ id: { in: serviceLookupIds } }, { name: legacyProviderName }] }
            : { id: { in: serviceLookupIds }, status: "PUBLISHED", owner: publicServiceOwnerRelationWhere() },
          select: { id: true, ownerId: true, owner: { select: { settings: { select: { blockedProfileIds: true } } } } }
        });
        if (serviceTarget) {
          savedEntityId = serviceTarget.id;
          savedEntityLookupIds.add(serviceTarget.id);
          savedEntityOwnerId = serviceTarget.ownerId;
          savedEntityOwnerSettings = serviceTarget.owner?.settings;
          entityExists = 1;
        }
      } else if (dbType === "POST") {
        const postLookupIds = getPrefixedEntityLookupIds(entityId, "p");
        postLookupIds.forEach((id) => savedEntityLookupIds.add(id));
        const postTarget = await db.post.findFirst({
          where: { id: { in: postLookupIds }, status: "PUBLISHED", ...dbPostVisibilityWhere(userId), ...dbPostNotHiddenByViewerWhere(userId), author: publicDbUserRelationWhere() },
          select: { id: true, authorId: true, author: { select: { settings: { select: { blockedProfileIds: true } } } } }
        });
        if (postTarget) {
          savedEntityId = postTarget.id;
          savedEntityLookupIds.add(postTarget.id);
          savedEntityOwnerId = postTarget.authorId;
          savedEntityOwnerSettings = postTarget.author?.settings;
          entityExists = 1;
        }
      } else if (dbType === "QUESTION") {
        const questionLookupIds = getPrefixedEntityLookupIds(entityId, "q");
        questionLookupIds.forEach((id) => savedEntityLookupIds.add(id));
        const questionTarget = await db.question.findFirst({
          where: { id: { in: questionLookupIds }, status: "PUBLISHED", author: publicDbUserRelationWhere() },
          select: { id: true, authorId: true, author: { select: { settings: { select: { blockedProfileIds: true } } } } }
        });
        if (questionTarget) {
          savedEntityId = questionTarget.id;
          savedEntityLookupIds.add(questionTarget.id);
          savedEntityOwnerId = questionTarget.authorId;
          savedEntityOwnerSettings = questionTarget.author?.settings;
          entityExists = 1;
        }
      } else if (dbType === "EVENT") {
        const eventLookupIds = getPrefixedEntityLookupIds(entityId, "e");
        eventLookupIds.forEach((id) => savedEntityLookupIds.add(id));
        const eventTarget = await db.event.findFirst({
          where: { id: { in: eventLookupIds }, status: "PUBLISHED", organizer: publicDbUserRelationWhere() },
          select: { id: true, organizerId: true, organizer: { select: { settings: { select: { blockedProfileIds: true } } } } }
        });
        if (eventTarget) {
          savedEntityId = eventTarget.id;
          savedEntityLookupIds.add(eventTarget.id);
          savedEntityOwnerId = eventTarget.organizerId;
          savedEntityOwnerSettings = eventTarget.organizer?.settings;
          entityExists = 1;
        }
      } else {
        const profileTarget = await db.user.findFirst({
          where: { AND: [getDbUserByUserOrProfileIdWhere(savedEntityId), publicDbUserWhere()] },
          select: { id: true, settings: { select: { blockedProfileIds: true } } }
        });
        if (profileTarget) {
          savedEntityId = profileTarget.id;
          savedEntityLookupIds.add(profileTarget.id);
          entityExists = 1;
          savedEntityOwnerId = profileTarget.id;
          savedEntityOwnerSettings = profileTarget.settings;
        }
      }

      const user = await db.user.findUnique({ where: { id: userId }, select: { id: true } });

      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      if (!entityExists) {
        return res.status(404).json({ message: "Saved item target not found" });
      }

      const savedUpdate = await runCoalescedSavedUpdate(getSavedUpdateKey(userId, dbType, savedEntityId), async () => {
        const existingItems = await db.savedItem.findMany({
          where: { userId, entityType: dbType, entityId: { in: Array.from(savedEntityLookupIds) } },
          orderBy: { createdAt: "desc" }
        });
        const existing = existingItems[0];
        if (existing) {
          await db.savedItem.deleteMany({ where: { id: { in: existingItems.map((item) => item.id) } } });
          return {
            statusCode: 200,
            data: {
              ...dbSavedItemToShared(existing),
              removed: true
            }
          };
        }

        if (savedEntityOwnerId) {
          const requesterSettings = await db.userSettings.findUnique({
            where: { userId },
            select: { hiddenProfileIds: true, blockedProfileIds: true }
          });
          if (!canRequesterSeeProfile(
            userId,
            savedEntityOwnerId,
            requesterSettings?.hiddenProfileIds,
            requesterSettings?.blockedProfileIds,
            savedEntityOwnerSettings?.blockedProfileIds
          )) {
            return {
              statusCode: 404,
              data: null
            };
          }
        }

        try {
          const created = await db.savedItem.create({
            data: { userId, entityType: dbType, entityId: savedEntityId }
          });
          return { statusCode: 201, data: dbSavedItemToShared(created) };
        } catch (error) {
          const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
          if (code !== "P2002") {
            throw error;
          }

          const concurrentSavedItem = await db.savedItem.findFirst({
            where: { userId, entityType: dbType, entityId: savedEntityId },
            orderBy: { createdAt: "desc" }
          });
          if (!concurrentSavedItem) {
            throw error;
          }
          return { statusCode: 200, data: dbSavedItemToShared(concurrentSavedItem) };
        }
      });

      if (!savedUpdate.data) {
        return res.status(savedUpdate.statusCode).json({ message: "Saved item target not found" });
      }

      return res.status(savedUpdate.statusCode).json({ data: savedUpdate.data });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Saved item update failed", error)) {
        return res.status(500).json({ message: "Could not update saved item" });
      }
    }
  }

  if (!isPublicDemoProfileId(userId)) {
    return res.status(404).json({ message: "User not found" });
  }

  const result = mutateDemoStore((store) => {
    const canonicalEntityId = getCanonicalSavedEntityId(savedEntityType, entityId);
    const existingItems = store.savedItems.filter((item) => isSameSavedTarget(item, userId, savedEntityType, entityId));
    const existing = existingItems[0];

    if (existing) {
      store.savedItems = store.savedItems.filter((item) => !isSameSavedTarget(item, userId, savedEntityType, entityId));
      return {
        statusCode: 200,
        data: {
          ...existing,
          removed: true
        }
      };
    }

    if (!isVisibleDemoEntityRef(savedEntityType, entityId)) {
      return {
        statusCode: 404,
        data: null
      };
    }

    const savedEntityOwnerId = getDemoEntityOwnerProfileId(savedEntityType, canonicalEntityId);
    if (savedEntityOwnerId) {
      const requesterPreference = store.userPreferences.find((preference) => participantIdsMatch(preference.userId, userId));
      const targetPreference = store.userPreferences.find((preference) => participantIdsMatch(preference.userId, savedEntityOwnerId));
      if (!canRequesterSeeProfile(
        userId,
        savedEntityOwnerId,
        requesterPreference?.hiddenProfileIds,
        requesterPreference?.blockedProfileIds,
        targetPreference?.blockedProfileIds
      )) {
        return {
          statusCode: 404,
          data: null
        };
      }
    }

    const createdSavedItem = {
      id: `saved-new-${Date.now()}`,
      userId,
      entityType: savedEntityType,
      entityId: canonicalEntityId,
      createdAt: nowIso()
    };
    store.savedItems.unshift(createdSavedItem);

    return {
      statusCode: 201,
      data: createdSavedItem
    };
  });

  if (!result.data) {
    return res.status(result.statusCode).json({ message: "Saved item target not found" });
  }

  res.status(result.statusCode).json({ data: result.data });
});

apiRouter.get("/notifications", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = authUser.userId;
  const limit = parseListLimit(req.query.limit);
  const db = getPrisma();
  let shouldCheckDemoUser = !db;

  if (db) {
    try {
      const user = await requireActiveDatabaseUser(db, userId, res);
      if (!user) {
        return;
      }

      const notifications = await db.notification.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: getUnfilteredMarketplaceTake(limit, true)
      });
      const previews = await resolveDbEntityPreviews(db, notifications);
      const visibleEntityKeys = await getVisibleDbEntityPreviewKeys(db, userId, notifications);
      const visibleNotifications = notifications.filter((notification) => (
        hasResolvedEntityPreview(previews, notification.entityType, notification.entityId)
        && (!entityPreviewKey(notification.entityType, notification.entityId) || visibleEntityKeys.has(entityPreviewKey(notification.entityType, notification.entityId)))
      ));
      return res.json({
        data: visibleNotifications
          .map((notification) => ({
            ...dbNotificationToShared(notification),
            ...getResolvedEntityPreview(previews, notification.entityType, notification.entityId)
          }))
          .slice(0, limit)
      });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Notification lookup failed", error)) {
        return res.status(500).json({ message: "Could not load notifications" });
      }
      shouldCheckDemoUser = true;
    }
  }

  if (shouldCheckDemoUser && !isPublicDemoProfileId(userId)) {
    return res.status(404).json({ message: "User not found" });
  }

  const store = getDemoStore();
  return res.json({
    data: store.notifications
      .filter((item) => item.userId === userId)
      .filter((item) => isVisibleDemoEntityRef(item.entityType, item.entityId))
      .filter((item) => {
        const ownerId = getDemoEntityOwnerProfileId(item.entityType, item.entityId);
        return !ownerId || canDemoRequesterInteractWithProfileOwner(userId, ownerId);
      })
      .slice(0, limit)
      .map((item) => ({
        ...item,
        ...resolveEntityPreview(item.entityType, item.entityId)
      }))
  });
});

apiRouter.post("/notifications/read", async (req: Request, res: Response) => {
  if (rejectNonObjectBody(req, res)) {
    return;
  }

  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const userId = authUser.userId;
  const hasNotificationId = Object.prototype.hasOwnProperty.call(req.body ?? {}, "notificationId");
  if (hasNotificationId && typeof req.body?.notificationId !== "string") {
    return res.status(400).json({ message: "Notification id must be a string" });
  }

  const notificationId = hasNotificationId ? trimmedString(req.body.notificationId) : null;
  if (hasNotificationId && !notificationId) {
    return res.status(400).json({ message: "Notification id must not be empty" });
  }
  const limit = parseListLimit(req.body?.limit);
  const db = getPrisma();

  if (db) {
    try {
      const user = await requireActiveDatabaseUser(db, userId, res);
      if (!user) {
        return;
      }

      if (notificationId) {
        const updateResult = await db.notification.updateMany({ where: { id: notificationId, userId }, data: { isRead: true } });
        if (updateResult.count === 0) {
          return res.status(404).json({ message: "Notification not found" });
        }
      } else {
        await db.notification.updateMany({ where: { userId }, data: { isRead: true } });
      }

      const notifications = await db.notification.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: getUnfilteredMarketplaceTake(limit, true)
      });
      const previews = await resolveDbEntityPreviews(db, notifications);
      const visibleEntityKeys = await getVisibleDbEntityPreviewKeys(db, userId, notifications);
      const visibleNotifications = notifications.filter((notification) => (
        hasResolvedEntityPreview(previews, notification.entityType, notification.entityId)
        && (!entityPreviewKey(notification.entityType, notification.entityId) || visibleEntityKeys.has(entityPreviewKey(notification.entityType, notification.entityId)))
      ));
      return res.json({
        data: visibleNotifications
          .map((notification) => ({
          ...dbNotificationToShared(notification),
          ...getResolvedEntityPreview(previews, notification.entityType, notification.entityId)
        }))
        .slice(0, limit)
      });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Notification read update failed", error)) {
        return res.status(500).json({ message: "Could not update notifications" });
      }
    }
  }

  if (!isPublicDemoProfileId(userId)) {
    return res.status(404).json({ message: "User not found" });
  }

  const notifications = mutateDemoStore((store) => {
    let matched = false;
    store.notifications.forEach((item) => {
      if (item.userId !== userId) {
        return;
      }
      if (!notificationId || item.id === notificationId) {
        item.read = true;
        matched = true;
      }
    });

      return {
        matched,
        data: store.notifications
          .filter((item) => item.userId === userId)
          .filter((item) => isVisibleDemoEntityRef(item.entityType, item.entityId))
          .filter((item) => {
            const ownerId = getDemoEntityOwnerProfileId(item.entityType, item.entityId);
            return !ownerId || canDemoRequesterInteractWithProfileOwner(userId, ownerId);
          })
          .slice(0, limit)
          .map((item) => ({
          ...item,
          ...resolveEntityPreview(item.entityType, item.entityId)
        }))
    };
  });

  if (notificationId && !notifications.matched) {
    return res.status(404).json({ message: "Notification not found" });
  }

  res.json({ data: notifications.data });
});

apiRouter.post("/reports", async (req: Request, res: Response) => {
  const authUser = requireAuthenticatedUser(req, res);
  if (!authUser) {
    return;
  }

  const requestReporterId = authUser.userId;
  const entityType = normalizeReportEntityType(req.body?.entityType);
  const entityId = String(req.body?.entityId ?? "").trim();
  const reason = String(req.body?.reason ?? "").trim();

  if (!entityType) {
    return res.status(400).json({ message: "Unsupported report target type" });
  }

  if (!entityId) {
    return res.status(400).json({ message: "Report target is required" });
  }

  if (reason.length < 3) {
    return res.status(400).json({ message: "Report reason is required" });
  }
  if (isTooLong(reason, MAX_MEDIUM_TEXT_LENGTH)) {
    return res.status(400).json({ message: `Report reason must be ${MAX_MEDIUM_TEXT_LENGTH} characters or less` });
  }

  const db = getPrisma();
  if (db) {
    try {
      const reporter = await requireActiveDatabaseUser(db, requestReporterId, res);
      if (!reporter) {
        return;
      }

      const normalizedEntityId = entityId;
      let reportEntityId = normalizedEntityId;
      let targetExists = false;
      let targetOwnerId: string | null = null;

      if (entityType === "service") {
        const legacyProviderName = legacyRorkServiceProviderNamesById.get(entityId);
        const serviceLookupIds = getPrefixedEntityLookupIds(normalizedEntityId, "s");
        const serviceTarget = await db.service.findFirst({
          where: legacyProviderName
            ? { status: "PUBLISHED", owner: publicServiceOwnerRelationWhere(), OR: [{ id: { in: serviceLookupIds } }, { name: legacyProviderName }] }
            : { id: { in: serviceLookupIds }, status: "PUBLISHED", owner: publicServiceOwnerRelationWhere() },
          select: { id: true, ownerId: true }
        });
        if (serviceTarget) {
          reportEntityId = serviceTarget.id;
          targetExists = true;
          targetOwnerId = serviceTarget.ownerId;
        }
      } else {
        if (entityType === "post") {
          const postLookupIds = getPrefixedEntityLookupIds(normalizedEntityId, "p");
          const target = await db.post.findFirst({
            where: {
              id: { in: postLookupIds },
              status: "PUBLISHED",
              ...dbPostVisibilityWhere(requestReporterId),
              ...dbPostNotHiddenByViewerWhere(requestReporterId),
              author: publicDbUserRelationWhere()
            },
            select: { id: true, authorId: true }
          });
          targetExists = Boolean(target);
          reportEntityId = target?.id ?? reportEntityId;
          targetOwnerId = target?.authorId ?? null;
        } else if (entityType === "question") {
          const questionLookupIds = getPrefixedEntityLookupIds(normalizedEntityId, "q");
          const target = await db.question.findFirst({
            where: { id: { in: questionLookupIds }, status: "PUBLISHED", author: publicDbUserRelationWhere() },
            select: { id: true, authorId: true }
          });
          targetExists = Boolean(target);
          reportEntityId = target?.id ?? reportEntityId;
          targetOwnerId = target?.authorId ?? null;
        } else if (entityType === "event") {
          const eventLookupIds = getPrefixedEntityLookupIds(normalizedEntityId, "e");
          const target = await db.event.findFirst({
            where: { id: { in: eventLookupIds }, status: "PUBLISHED", organizer: publicDbUserRelationWhere() },
            select: { id: true, organizerId: true }
          });
          targetExists = Boolean(target);
          reportEntityId = target?.id ?? reportEntityId;
          targetOwnerId = target?.organizerId ?? null;
        } else {
          const target = await db.user.findFirst({ where: { AND: [getDbUserByUserOrProfileIdWhere(normalizedEntityId), publicDbUserWhere()] }, select: { id: true } });
          targetExists = Boolean(target);
          reportEntityId = target?.id ?? reportEntityId;
          targetOwnerId = target?.id ?? null;
        }
      }

      const fallbackTargetOwnerId = !targetExists ? getDemoReportTargetOwnerId(entityType, entityId) : null;
      const targetExistsInFallbackStore = Boolean(fallbackTargetOwnerId);

      if (!targetExists && !targetExistsInFallbackStore) {
        return res.status(404).json({ message: "Report target not found" });
      }

      const resolvedTargetOwnerId = targetOwnerId ?? fallbackTargetOwnerId;
      if (resolvedTargetOwnerId && !await canDbRequesterInteractWithProfileOwner(db, requestReporterId, resolvedTargetOwnerId)) {
        return res.status(404).json({ message: "Report target not found" });
      }

      if (resolvedTargetOwnerId && participantIdsMatch(resolvedTargetOwnerId, requestReporterId) && !isAllowedSelfProfileModerationRequest(entityType, reason)) {
        return res.status(400).json({ message: "You cannot report your own content" });
      }

      const existingOpenReport = await db.report.findFirst({
        where: {
          reporterId: requestReporterId,
          entityType,
          entityId: reportEntityId,
          reason,
          status: { in: ["open", "reviewing"] }
        },
        orderBy: { createdAt: "desc" }
      });
      if (existingOpenReport) {
        return res.json({ data: existingOpenReport });
      }

      const report = await db.report.create({
        data: {
          reporterId: requestReporterId,
          entityType,
          entityId: reportEntityId,
          reason,
          status: "open"
        }
      });

      return res.status(201).json({ data: report });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Report create failed", error)) {
        return res.status(500).json({ message: "Could not create report" });
      }
    }
  }

  if (!demoReportTargetExists(entityType, entityId) || !isVisibleDemoEntityRef(entityType, entityId)) {
    return res.status(404).json({ message: "Report target not found" });
  }

  if (!isPublicDemoProfileId(requestReporterId)) {
    return res.status(404).json({ message: "Reporter not found" });
  }

  const demoTargetOwnerId = getDemoReportTargetOwnerId(entityType, entityId);
  if (demoTargetOwnerId && !canDemoRequesterInteractWithProfileOwner(requestReporterId, demoTargetOwnerId)) {
    return res.status(404).json({ message: "Report target not found" });
  }

  if (demoTargetOwnerId && participantIdsMatch(demoTargetOwnerId, requestReporterId) && !isAllowedSelfProfileModerationRequest(entityType, reason)) {
    return res.status(400).json({ message: "You cannot report your own content" });
  }

  const reportEntityType = entityType as "post" | "question" | "service" | "event" | "profile";
  const normalizedReportEntityId = getCanonicalDemoEntityId(entityType, entityId);
  const createdReport = mutateDemoStore((store) => {
    const existingOpenReport = store.reports.find((item) => (
      item.reporterId === requestReporterId
      && item.entityType === reportEntityType
      && item.entityId === normalizedReportEntityId
      && item.reason === reason
      && (item.status === "open" || item.status === "reviewing")
    ));
    if (existingOpenReport) {
      return existingOpenReport;
    }

    const item = {
      id: `r-new-${Date.now()}`,
      reporterId: requestReporterId,
      entityType: reportEntityType,
      entityId: normalizedReportEntityId,
      reason,
      status: "open" as const
    };
    store.reports.unshift(item);
    return item;
  });

  res.status(201).json({ data: createdReport });
});

apiRouter.get("/reports", async (req: Request, res: Response) => {
  if (!(await requireAdminRequest(req, res))) {
    return;
  }

  const limit = parseListLimit(req.query.limit);
  const dbReports = await withDatabase((db) => db.report.findMany({ orderBy: { createdAt: "desc" }, take: limit }));

  if (dbReports) {
    return res.json({ data: dbReports });
  }

  return res.json({ data: getDemoStore().reports.slice(0, limit) });
});

apiRouter.patch("/admin/users/:id", async (req: Request, res: Response) => {
  const adminUser = await requireAdminRequest(req, res);
  if (!adminUser) {
    return;
  }

  const db = getPrisma();
  const requestedUserId = normalizeUserId(req.params.id);
  const action = typeof req.body?.action === "string" ? req.body.action : "";

  if (action !== "verify" && action !== "suspend" && action !== "role") {
    return res.status(400).json({ message: "Unsupported admin user action" });
  }

  if (db) {
    try {
      const existing = await db.user.findFirst({
        where: { OR: [{ id: requestedUserId }, { id: req.params.id }, { id: `u${req.params.id}` }] },
        include: { profile: true, settings: true }
      });

      if (!existing) {
        return res.status(404).json({ message: "User not found" });
      }

      if ((action === "role" || action === "suspend") && participantIdsMatch(existing.id, adminUser.userId)) {
        return res.status(400).json({ message: "Admins cannot change their own role or suspension status" });
      }

      if (action === "verify") {
        const updated = await db.user.update({
          where: { id: existing.id },
          data: {
            profile: {
              upsert: {
                create: { isVerified: true },
                update: { isVerified: true }
              }
            }
          },
          include: { profile: true, settings: true }
        });
        return res.json({ user: toRorkProfile(dbUserToSharedProfile(updated), 0, adminUser.userId) });
      }

      if (action === "suspend") {
        const isCurrentlySuspended = normalizeProfileVisibility(existing.settings?.profileVisibility) === "none";
        const nextVisibility = isCurrentlySuspended ? "everyone" : "none";
        const updated = await db.user.update({
          where: { id: existing.id },
          data: {
            settings: {
              upsert: {
                create: {
                  preferredLanguage: "English",
                  secondaryLanguages: [],
                  profileVisibility: nextVisibility
                },
                update: { profileVisibility: nextVisibility }
              }
            }
          },
          include: { profile: true, settings: true }
        });
        return res.json({ user: toRorkProfile(dbUserToSharedProfile(updated), 0, adminUser.userId) });
      }

      if (action === "role") {
        const role = typeof req.body?.role === "string" ? req.body.role.toUpperCase() : nextDbRole(existing.role);
        const nextRole = role === "ADMIN" || role === "BUSINESS" || role === "ORGANIZATION" ? role : "MEMBER";
        const updated = await db.user.update({
          where: { id: existing.id },
          data: {
            role: nextRole,
            ...(nextRole === "ADMIN"
              ? {
                settings: {
                  upsert: {
                    create: {
                      preferredLanguage: "English",
                      secondaryLanguages: [],
                      peopleDiscoveryOn: false,
                      profileVisibility: "none"
                    },
                    update: {
                      peopleDiscoveryOn: false,
                      profileVisibility: "none"
                    }
                  }
                }
              }
              : {})
          },
          include: { profile: true, settings: true }
        });
        return res.json({ user: toRorkProfile(dbUserToSharedProfile(updated), 0, adminUser.userId) });
      }

      return res.json({ user: toRorkProfile(dbUserToSharedProfile(existing), 0, adminUser.userId) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Admin user update failed", error)) {
        return res.status(500).json({ message: "Could not update user" });
      }
    }
  }

  if ((action === "role" || action === "suspend") && participantIdsMatch(requestedUserId, adminUser.userId)) {
    return res.status(400).json({ message: "Admins cannot change their own role or suspension status" });
  }

  const updated = mutateDemoStore((store) => {
    const profile = store.profiles.find((item) => item.id === requestedUserId || item.id === req.params.id || item.id === `u${req.params.id}`);
    if (!profile) return null;
    if (action === "verify") profile.verified = true;
    if (action === "suspend") {
      const isCurrentlySuspended = profile.profileVisibility === "none";
      profile.profileVisibility = isCurrentlySuspended ? "everyone" : "none";
    }
    if (action === "role") profile.role = typeof req.body?.role === "string" ? normalizeRole(req.body.role) : nextSharedRole(profile.role);
    return profile;
  });

  if (!updated) {
    return res.status(404).json({ message: "User not found" });
  }

  return res.json({ user: toRorkProfile(updated, 0, adminUser.userId) });
});

apiRouter.patch("/admin/moderation/:id", async (req: Request, res: Response) => {
  const adminUser = await requireAdminRequest(req, res);
  if (!adminUser) {
    return;
  }

  const db = getPrisma();
  const action = typeof req.body?.action === "string" ? req.body.action : "";

  if (action !== "resolve" && action !== "dismiss") {
    return res.status(400).json({ message: "Unsupported moderation action" });
  }

  const nextStatus = action === "dismiss" ? "dismissed" : "resolved";

  if (db) {
    try {
      const report = await db.report.findUnique({ where: { id: req.params.id } });
      if (!report) {
        return res.status(404).json({ message: "Moderation item not found" });
      }

      const dbReport = await db.report.update({
        where: { id: req.params.id },
        data: { status: nextStatus }
      });
      await createAdminActionLog(db, adminUser.userId, `moderation.${action}`, "report", dbReport.id, {
        previousStatus: report.status,
        nextStatus,
        entityType: dbReport.entityType,
        entityId: dbReport.entityId
      });

      return res.json({
        item: {
          id: dbReport.id,
          category: dbReport.entityType,
          title: dbReport.reason,
          target: dbReport.entityId,
          reason: dbReport.reason,
          reportedBy: dbReport.reporterId,
          reportedAt: dbReport.createdAt.toISOString(),
          severity: "medium",
          status: dbReport.status
        }
      });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Moderation update failed", error)) {
        return res.status(500).json({ message: "Could not update moderation item" });
      }
    }
  }

  const updated = mutateDemoStore((store) => {
    const report = store.reports.find((item) => item.id === req.params.id);
    if (!report) return null;
    report.status = nextStatus;
    return report;
  });

  if (!updated) {
    return res.status(404).json({ message: "Moderation item not found" });
  }

  return res.json({
    item: {
      id: updated.id,
      category: updated.entityType,
      title: updated.reason,
      target: updated.entityId,
      reason: updated.reason,
      reportedBy: updated.reporterId,
      reportedAt: nowIso(),
      severity: "medium",
      status: updated.status
    }
  });
});

apiRouter.patch("/admin/events/:id", async (req: Request, res: Response) => {
  const adminUser = await requireAdminRequest(req, res);
  if (!adminUser) {
    return;
  }

  const db = getPrisma();
  const action = typeof req.body?.action === "string" ? req.body.action : "";
  const eventLookupIds = getPrefixedEntityLookupIds(req.params.id, "e");

  if (action !== "publish" && action !== "hide") {
    return res.status(400).json({ message: "Unsupported admin event action" });
  }

  if (db) {
    try {
      const event = await db.event.findFirst({ where: { id: { in: eventLookupIds } } });
      if (!event) {
        return res.status(404).json({ message: "Event not found" });
      }

      const updated = await db.event.update({
        where: { id: event.id },
        data: { status: action === "hide" ? "HIDDEN" : "PUBLISHED" },
        include: { organizer: { include: { profile: true, settings: true } }, _count: { select: { attendees: true } } }
      });
      await createAdminActionLog(db, adminUser.userId, `event.${action}`, "event", updated.id, {
        previousStatus: event.status,
        nextStatus: updated.status
      });
      return res.json({ event: toRorkEvent(dbEventToShared(updated)) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Admin event update failed", error)) {
        return res.status(500).json({ message: "Could not update event" });
      }
    }
  }

  const updated = mutateDemoStore((store) => {
    const eventLookupIdSet = new Set(eventLookupIds);
    const event = store.events.find((item) => eventLookupIdSet.has(item.id));
    if (!event) return null;
    event.status = action === "hide" ? "hidden" : "published";
    return event;
  });

  if (!updated) {
    return res.status(404).json({ message: "Event not found" });
  }

  return res.json({ event: toRorkEvent(updated) });
});

apiRouter.patch("/admin/services/:id", async (req: Request, res: Response) => {
  const adminUser = await requireAdminRequest(req, res);
  if (!adminUser) {
    return;
  }

  const db = getPrisma();
  const action = typeof req.body?.action === "string" ? req.body.action : "";
  const serviceLookupIds = getPrefixedEntityLookupIds(req.params.id, "s");

  if (action !== "feature" && action !== "review") {
    return res.status(400).json({ message: "Unsupported admin service action" });
  }

  const adminTag = action === "feature" ? "featured" : "reviewed";

  if (db) {
    try {
      const legacyProviderName = legacyRorkServiceProviderNamesById.get(req.params.id);
      const serviceLookup: Array<{ id?: { in: string[] }; name?: string }> = [{ id: { in: serviceLookupIds } }];
      if (legacyProviderName) {
        serviceLookup.push({ name: legacyProviderName });
      }
      const service = await db.service.findFirst({
        where: { OR: serviceLookup }
      });
      if (!service) {
        return res.status(404).json({ message: "Service provider not found" });
      }

      const updated = await db.service.update({
        where: { id: service.id },
        data: {
          status: "PUBLISHED",
          tags: withServiceAdminTag(service.tags, adminTag)
        }
      });
      await createAdminActionLog(db, adminUser.userId, `service.${action}`, "service", updated.id, {
        previousStatus: service.status,
        nextStatus: updated.status,
        tag: adminTag
      });
      const [updatedWithReviewSummary] = await withServiceReviewSummaries(db, [updated]);
      return res.json({ provider: toRorkServiceProvider(dbServiceToShared(updatedWithReviewSummary)) });
    } catch (error) {
      if (!shouldUseDemoFallbackOnDatabaseError("Admin service update failed", error)) {
        return res.status(500).json({ message: "Could not update service provider" });
      }
    }
  }

  const updated = mutateDemoStore((store) => {
    const legacyProviderName = legacyRorkServiceProviderNamesById.get(req.params.id);
    const serviceLookupIdSet = new Set(serviceLookupIds);
    const service = store.services.find((item) => serviceLookupIdSet.has(item.id))
      ?? (legacyProviderName ? store.services.find((item) => item.name === legacyProviderName) : undefined);
    if (!service) return null;
    service.status = "published";
    service.tags = withServiceAdminTag(service.tags, adminTag);
    return service;
  });

  if (!updated) {
    return res.status(404).json({ message: "Service provider not found" });
  }

  return res.json({ provider: toRorkServiceProvider(updated) });
});

apiRouter.post("/demo/reset", (req: Request, res: Response) => {
  if (!requireDevelopmentRequest(res)) {
    return;
  }
  if (rejectNonObjectBody(req, res)) {
    return;
  }

  const store = resetDemoStore();
  res.status(200).json({
    data: {
      reset: true,
      counts: {
        profiles: store.profiles.length,
        feedPosts: store.feedPosts.length,
        questions: store.questions.length,
        services: store.services.length,
        serviceReviews: store.serviceReviews.length,
        events: store.events.length,
        notifications: store.notifications.length
      }
    }
  });
});

apiRouter.get("/demo/summary", (_req: Request, res: Response) => {
  if (!requireDevelopmentRequest(res)) {
    return;
  }

  const store = getDemoStore();
  res.status(200).json({
    data: {
      counts: {
        profiles: store.profiles.length,
        feedPosts: store.feedPosts.length,
        postComments: store.postComments.length,
        questions: store.questions.length,
        answers: store.answers.length,
        services: store.services.length,
        serviceReviews: store.serviceReviews.length,
        events: store.events.length,
        savedItems: store.savedItems.length,
        notifications: store.notifications.length,
        reports: store.reports.length
      }
    }
  });
});

apiRouter.get("/demo/inspector", (_req: Request, res: Response) => {
  if (!requireDevelopmentRequest(res)) {
    return;
  }

  const store = getDemoStore();

  res.status(200).json({
    data: {
      feedPosts: store.feedPosts.slice(0, 6),
      questions: store.questions.slice(0, 6),
      events: store.events.slice(0, 6),
      services: store.services.slice(0, 6),
      serviceReviews: store.serviceReviews.slice(0, 8),
      notifications: store.notifications.slice(0, 8),
      savedItems: store.savedItems.slice(0, 8)
    }
  });
});

apiRouter.post("/demo/preset", (req: Request, res: Response) => {
  if (!requireDevelopmentRequest(res)) {
    return;
  }

  const scenario = req.body?.scenario;

  if (
    scenario !== "fresh-user" &&
    scenario !== "busy-community" &&
    scenario !== "events-heavy" &&
    scenario !== "services-heavy"
  ) {
    return res.status(400).json({ message: "Unsupported demo preset" });
  }

  const store = applyDemoPresetToStore(scenario);

  return res.status(200).json({
    data: {
      scenario,
      counts: {
        profiles: store.profiles.length,
        feedPosts: store.feedPosts.length,
        postComments: store.postComments.length,
        questions: store.questions.length,
        answers: store.answers.length,
        services: store.services.length,
        serviceReviews: store.serviceReviews.length,
        events: store.events.length,
        savedItems: store.savedItems.length,
        notifications: store.notifications.length,
        reports: store.reports.length
      }
    }
  });
});

apiRouter.post("/moderation/check-text", (req: Request, res: Response) => {
  if (!requireDevelopmentRequest(res)) {
    return;
  }

  if (!isPlainObject(req.body)) {
    return res.status(400).json({ message: "Request body must be an object" });
  }

  if (typeof req.body.text !== "string" || !req.body.text.trim()) {
    return res.status(400).json({ message: "Text is required" });
  }

  const text = req.body.text;
  const flagged = /(hate|violence)/i.test(text);

  res.json({
    data: {
      flagged,
      category: flagged ? "unsafe-language" : "clean",
      confidence: flagged ? 0.93 : 0.04
    }
  });
});

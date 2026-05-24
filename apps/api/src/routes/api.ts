import { Request, Response, Router } from "express";
import { createToken, getRequestUser, hashPassword, requireAuth, verifyPassword, type AuthUser } from "../lib/auth.js";
import { getDemoStore, getDemoStoreFilePath, mutateDemoStore, resetDemoStore, saveDemoStore } from "../lib/demo-store.js";
import { isDatabaseConfigured } from "../lib/env.js";
import { initialEvents, initialFeedPosts, initialMemberships, initialMessageRequests, initialMessages, initialNotifications, initialProfiles, initialQuestions, initialSavedItems, initialServiceReviews, initialServices } from "../lib/mock-data.js";
import { getPrisma, withDatabase } from "../lib/prisma.js";
import { sortEventsByRelevance, sortFeedByRelevance, sortProfilesByRelevance, sortQuestionsByRelevance, sortServicesByRelevance } from "../lib/relevance.js";

export const apiRouter = Router();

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

function parseEventStartsAt(input: unknown) {
  if (typeof input !== "string" && !(input instanceof Date)) {
    return null;
  }

  const date = new Date(input);
  return Number.isNaN(date.getTime())
    ? null
    : date;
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

function participantIdsMatch(left: string, right: string) {
  return normalizeParticipantId(left) === normalizeParticipantId(right);
}

function participantListIncludes(ids: string[] | null | undefined, targetId: string) {
  return (ids ?? []).some((id) => participantIdsMatch(id, targetId));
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

function requireAdminRequest(req: Request, res: Response) {
  const authUser = getRequestUser(req);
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

  return authUser;
}

function requireDevelopmentRequest(res: Response) {
  if (process.env.NODE_ENV === "production") {
    res.status(404).json({ message: "Not found" });
    return false;
  }

  return true;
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

function normalizeNotifications(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...defaultUserNotifications };
  }

  const next = { ...defaultUserNotifications };
  Object.entries(value as Record<string, unknown>).forEach(([key, enabled]) => {
    next[key] = Boolean(enabled);
  });
  return next;
}

function normalizeNotificationUpdates(value: unknown): Partial<Record<string, boolean>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, enabled]) => [key, Boolean(enabled)])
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
    city: settings.city ?? "Oslo, Norway",
    profileVisibility: normalizeProfileVisibility(settings.profileVisibility),
    ageRange: settings.ageRange ?? "24-34",
    distance: settings.distance ?? "50 km",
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
  sharedEventId?: string | null;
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
    sharedEventId: message.sharedEventId ?? undefined,
    createdAt: message.createdAt.toISOString(),
    read: message.isRead,
    type: normalizeMessageType(message.type),
    mediaUri: message.mediaUri ?? undefined
  } as ReturnType<typeof getDemoStore>["messages"][number];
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

function ensureProfileInterests(interests?: string[] | null) {
  const cleanInterests = (interests ?? [])
    .map((item) => item.trim())
    .filter((item, index, all) => item.length > 0 && all.indexOf(item) === index);

  for (const fallbackInterest of DEFAULT_PROFILE_INTERESTS) {
    if (cleanInterests.length >= 3) break;
    if (!cleanInterests.includes(fallbackInterest)) {
      cleanInterests.push(fallbackInterest);
    }
  }

  return cleanInterests;
}

function dbUserToSharedProfile(user: {
  id: string;
  displayName: string;
  role: string;
  profile?: {
    bio?: string | null;
    age?: number | null;
    aboutMe?: string | null;
    avatarUrl?: string | null;
    city?: string | null;
    country?: string | null;
    origin?: string | null;
    hometown?: string | null;
    gender?: string | null;
    occupation?: string | null;
    education?: string | null;
    interests?: string[] | null;
    photos?: string[] | null;
    isVerified?: boolean | null;
  } | null;
  settings?: {
    preferredLanguage?: string | null;
    secondaryLanguages?: string[] | null;
    profileVisibility?: string | null;
  } | null;
}) {
  const preferredLanguage = normalizeLanguage(user.settings?.preferredLanguage);
  const secondaryLanguages = (user.settings?.secondaryLanguages ?? []).map(normalizeLanguage);

  return {
    id: user.id,
    name: user.displayName,
    city: user.profile?.city ?? "Oslo",
    country: user.profile?.country ?? "Norway",
    origin: user.profile?.origin ?? "Diaspora",
    gender: normalizeProfileGender(user.profile?.gender) ?? undefined,
    languages: [preferredLanguage, ...secondaryLanguages].filter(Boolean),
    bio: user.profile?.bio ?? "",
    age: user.profile?.age ?? undefined,
    aboutMe: user.profile?.aboutMe ?? undefined,
    hometown: user.profile?.hometown ?? undefined,
    interests: ensureProfileInterests(user.profile?.interests),
    role: normalizeRole(user.role),
    avatar: user.profile?.avatarUrl ?? "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=800&q=80",
    photos: user.profile?.photos ?? [],
    occupation: user.profile?.occupation ?? null,
    education: user.profile?.education ?? null,
    profileVisibility: normalizeProfileVisibility(user.settings?.profileVisibility),
    verified: Boolean(user.profile?.isVerified)
  } as ReturnType<typeof getDemoStore>["profiles"][number];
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

function dbPostToShared(post: {
  id: string;
  authorId: string;
  caption: string;
  mediaUrl?: string | null;
  mediaType?: string | null;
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
    city: post.city ?? "Oslo",
    country: post.country ?? "Norway",
    language: post.language
  } as ReturnType<typeof getDemoStore>["feedPosts"][number];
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
  isVerified: boolean;
  status: string;
  reviews?: { rating: number; status: string }[];
}) {
  const storedMetadata = getDemoStore().services.find((item) => item.id === service.id);
  const seedMetadata = initialServices.find((item) => item.id === service.id);
  const localMetadata = seedMetadata ? { ...storedMetadata, ...seedMetadata } : storedMetadata;
  const publishedReviews = service.reviews?.filter((review) => dbStatusToShared(review.status) === "published") ?? [];
  const localReviewCount = typeof localMetadata?.reviews === "number" ? localMetadata.reviews : 0;
  const reviewCount = localReviewCount + publishedReviews.length;
  const rating = reviewCount > 0
    ? Number((((localMetadata?.rating ?? 0) * localReviewCount + publishedReviews.reduce((sum, review) => sum + review.rating, 0)) / reviewCount).toFixed(1))
    : service.isVerified ? 4.9 : 5;

  return {
    id: service.id,
    ownerId: service.ownerId,
    name: service.name,
    category: service.category,
    description: service.description,
    city: service.city ?? "Oslo",
    country: service.country ?? "Norway",
    language: service.language,
    rating,
    reviews: reviewCount,
    subcategories: service.subcategories?.length ? service.subcategories : localMetadata?.subcategories,
    priceIndication: service.priceIndication ?? localMetadata?.priceIndication,
    listingPeriod: service.listingPeriod === "day" || service.listingPeriod === "week" || service.listingPeriod === "month" || service.listingPeriod === "year" ? service.listingPeriod : localMetadata?.listingPeriod,
    profileImageUrl: service.profileImageUrl ?? localMetadata?.profileImageUrl,
    coverImageUrl: service.coverImageUrl ?? localMetadata?.coverImageUrl,
    galleryImageUrls: service.galleryImageUrls?.length ? service.galleryImageUrls : localMetadata?.galleryImageUrls,
    servicesOffered: Array.isArray(service.servicesOffered) ? service.servicesOffered as { name: string; price: string; duration?: string }[] : localMetadata?.servicesOffered,
    tags: service.tags?.length ? service.tags : localMetadata?.tags,
    verified: service.isVerified,
    status: dbStatusToShared(service.status)
  } as ReturnType<typeof getDemoStore>["services"][number];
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
    author: review.author ? dbUserToSharedProfile(review.author) : getDemoStore().profiles.find((profile) => profile.id === review.authorId)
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
  _count?: { attendees?: number };
}) {
  const seedMetadata = initialEvents.find((item) => item.id === event.id);
  const liveAttendees = event._count?.attendees ?? 0;

  return {
    id: event.id,
    organizerId: event.organizerId,
    title: event.title,
    description: event.description,
    category: event.category,
    city: event.city ?? "Oslo",
    country: event.country ?? "Norway",
    language: event.language,
    dateLabel: formatEventDateLabel(event.startsAt),
    timeLabel: formatEventTimeLabel(event.startsAt),
    attendees: (seedMetadata?.attendees ?? 0) + liveAttendees,
    coverImage: event.coverImageUrl ?? "https://images.unsplash.com/photo-1511578314322-379afb476865?auto=format&fit=crop&w=1200&q=80",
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
    city: question.city ?? "Oslo",
    country: question.country ?? "Norway",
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

type DbNotificationType = "ANSWER" | "FOLLOW" | "CONNECT" | "EVENT" | "SERVICE" | "LIKE" | "COMMENT" | "QUESTION" | "POST";

function toDbNotificationType(type: string): DbNotificationType {
  const upper = type.toUpperCase();
  if (upper === "ANSWER" || upper === "FOLLOW" || upper === "CONNECT" || upper === "EVENT" || upper === "SERVICE" || upper === "LIKE" || upper === "COMMENT" || upper === "QUESTION" || upper === "POST") {
    return upper;
  }

  return "POST";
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
  ["p14", "Ava Aesthetic Clinic"]
]);

function findDemoServiceByIdOrLegacyProviderId(serviceId: string) {
  const store = getDemoStore();
  const directService = store.services.find((item) => item.id === serviceId);
  if (directService) return directService;

  const legacyProviderName = legacyRorkServiceProviderNamesById.get(serviceId);
  if (!legacyProviderName) return undefined;

  return store.services.find((item) => item.name === legacyProviderName);
}

function demoEntityExists(entityType: string, entityId: string) {
  const store = getDemoStore();
  if (entityType === "post") return store.feedPosts.some((item) => item.id === entityId);
  if (entityType === "question") return store.questions.some((item) => item.id === entityId);
  if (entityType === "service") return Boolean(findDemoServiceByIdOrLegacyProviderId(entityId));
  if (entityType === "event") return store.events.some((item) => item.id === entityId);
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
    return getDemoStore().profiles.some((item) => lookupIds.includes(item.id) || lookupIds.includes(item.id.replace(/^u/, "")));
  }
  return demoEntityExists(entityType, entityId);
}

function findDemoProfileById(profileId: string) {
  const lookupIds = [profileId, normalizeParticipantId(profileId), profileId.replace(/^u/, "")];
  return getDemoStore().profiles.find((item) => lookupIds.includes(item.id) || lookupIds.includes(item.id.replace(/^u/, "")));
}

function createNotification(
  input: Omit<ReturnType<typeof getDemoStore>["notifications"][number], "id" | "createdAt" | "read" | "userId"> & { userId?: string }
) {
  const item = {
    id: `n-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    userId: normalizeUserId(input.userId),
    createdAt: nowIso(),
    read: false,
    ...input
  };
  getDemoStore().notifications.unshift(item);
  saveDemoStore();
  return item;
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
        dateLabel: "12 April",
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
        dateLabel: "20 April",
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
  return {
    ...question,
    author: store.profiles.find((profile) => profile.id === question.authorId)
  };
}

function enrichAnswer(answer: ReturnType<typeof getDemoStore>["answers"][number]) {
  const store = getDemoStore();
  return {
    ...answer,
    author: store.profiles.find((profile) => profile.id === answer.authorId)
  };
}

function resolveEntityPreview(entityType?: string, entityId?: string) {
  const store = getDemoStore();

  if (!entityType || !entityId) {
    return {};
  }

  if (entityType === "question") {
    const question = store.questions.find((item) => item.id === entityId);
    return { entityTitle: question?.title ?? "Question", entityMeta: "Question", route: "/question-detail" };
  }

  if (entityType === "event") {
    const event = store.events.find((item) => item.id === entityId);
    return { entityTitle: event?.title ?? "Event", entityMeta: "Event", route: "/event-detail" };
  }

  if (entityType === "service") {
    const service = store.services.find((item) => item.id === entityId);
    return { entityTitle: service?.name ?? "Service", entityMeta: "Service", route: "/service-profile" };
  }

  if (entityType === "profile" || entityType === "person") {
    const profile = findDemoProfileById(entityId);
    return { entityTitle: profile?.name ?? "Person", entityMeta: "Person", entityAvatar: profile?.avatar, route: "/user-profile" };
  }

  if (entityType === "post") {
    const post = store.feedPosts.find((item) => item.id === entityId);
    return { entityTitle: post?.caption ?? "Post", entityMeta: "Post", route: "/post-detail" };
  }

  return {};
}

async function resolveDbEntityPreview(
  db: NonNullable<ReturnType<typeof getPrisma>>,
  entityType?: string | null,
  entityId?: string | null
) {
  const normalizedEntityType = String(entityType ?? "").toLowerCase();
  if (!normalizedEntityType || !entityId) {
    return {};
  }

  if (normalizedEntityType === "question") {
    const question = await db.question.findUnique({ where: { id: entityId }, select: { title: true } });
    return { entityTitle: question?.title ?? "Question", entityMeta: "Question", route: "/question-detail" };
  }

  if (normalizedEntityType === "event") {
    const event = await db.event.findUnique({ where: { id: entityId }, select: { title: true } });
    return { entityTitle: event?.title ?? "Event", entityMeta: "Event", route: "/event-detail" };
  }

  if (normalizedEntityType === "service") {
    const service = await db.service.findUnique({ where: { id: entityId }, select: { name: true } });
    return { entityTitle: service?.name ?? "Service", entityMeta: "Service", route: "/service-profile" };
  }

  if (normalizedEntityType === "profile" || normalizedEntityType === "person") {
    const profileUserId = normalizeParticipantId(entityId);
    const user = await db.user.findUnique({
      where: { id: profileUserId },
      include: { profile: true, settings: true }
    });
    if (!user) {
      return { entityTitle: "Person", entityMeta: "Person", route: "/user-profile" };
    }

    const profile = dbUserToSharedProfile(user);
    return { entityTitle: profile.name, entityMeta: "Person", entityAvatar: profile.avatar, route: "/user-profile" };
  }

  if (normalizedEntityType === "post") {
    const post = await db.post.findUnique({ where: { id: entityId }, select: { caption: true } });
    return { entityTitle: post?.caption ?? "Post", entityMeta: "Post", route: "/post-detail" };
  }

  return {};
}

function dedupeSavedItems<T extends { entityType: string; entityId: string }>(items: T[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.entityType.toLowerCase()}:${item.entityId}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

const rorkProfileDemographics: Record<string, { age: number; gender: "male" | "female" | "non-binary"; premium: boolean; online: boolean }> = {
  u1: { age: 27, gender: "female", premium: true, online: true },
  u2: { age: 29, gender: "male", premium: false, online: false },
  u3: { age: 28, gender: "non-binary", premium: true, online: true },
  u4: { age: 26, gender: "female", premium: true, online: true },
  u5: { age: 28, gender: "male", premium: false, online: false }
};
const rorkProfileDatingIntents: Record<string, "serious" | "casual" | "friendship" | "marriage" | "open"> = {
  u1: "serious",
  u2: "serious",
  u3: "friendship",
  u4: "marriage",
  u5: "casual"
};

function toRorkProfile(profile: ReturnType<typeof getDemoStore>["profiles"][number], index = 0, selfId = "u1") {
  const isSelf = profile.id === selfId;
  const demographics = rorkProfileDemographics[profile.id];
  const profileExtra = profile as typeof profile & { age?: number; hometown?: string; aboutMe?: string };
  const gender = normalizeProfileGender((profile as { gender?: unknown }).gender) ?? demographics?.gender ?? (index % 2 === 0 ? "female" : "male");
  const isOnline = demographics?.online ?? index % 2 === 0;
  const profileAge = typeof profileExtra.age === "number" && Number.isFinite(profileExtra.age) ? profileExtra.age : undefined;
  return {
    id: isSelf ? "me" : toLegacyDisplayUserId(profile.id),
    name: profile.name,
    age: profileAge ?? demographics?.age ?? (isSelf ? 27 : 26 + index),
    gender,
    location: `${profile.city}, ${profile.country}`,
    region: profile.origin,
    hometown: profileExtra.hometown ?? profile.origin,
    bio: profile.bio,
    aboutMe: profileExtra.aboutMe ?? profile.bio,
    avatar: profile.avatar,
    photos: profile.photos?.length ? profile.photos : [profile.avatar, profile.avatar],
    verified: Boolean(profile.verified),
    premium: demographics?.premium ?? (isSelf || index % 2 === 0),
    online: isOnline,
    lastActive: isOnline ? "Now" : "Recently",
    interests: profile.interests,
    distance: isSelf ? "0 km" : `${8 + index * 5} km`,
    compatibility: isSelf ? 100 : 88 - index * 4,
    occupation: profile.occupation ?? (profile.role === "organization" ? "Community Organizer" : profile.role === "business" ? "Service Provider" : "Creative Professional"),
    education: profile.education ?? "Community verified",
    role: profile.role,
    accountStatus: profile.profileVisibility === "none" ? "suspended" : "active",
    zodiacSign: "Pisces",
    personalityType: "INFJ",
    profileVisibility: profile.profileVisibility ?? "everyone",
    kurdishCulture: {
      dialect: profile.languages.includes("kurmanji") ? "Kurmanji" : "Sorani",
      tribe: profile.origin,
      traditionalDance: ["Govend"],
      favoriteKurdishFood: ["Dolma", "Biryani"],
      favoriteKurdishMusic: ["Traditional", "Modern Kurdish"],
      kurdishValues: ["Family", "Hospitality", "Community"],
      motherTongueLevel: "fluent",
      otherLanguages: profile.languages,
      diasporaGeneration: profile.country === "Norway" ? "1st" : "2nd",
      connectionToHomeland: `Connected to ${profile.origin}`
    },
    dating: {
      lookingFor: rorkProfileDatingIntents[profile.id] ?? (index % 4 === 0 ? "marriage" : index % 3 === 0 ? "casual" : "serious"),
      relationshipStatus: "single",
      height: gender === "female" ? "168 cm" : "180 cm",
      bodyType: "Athletic",
      smoking: "never",
      drinking: "socially",
      religion: "Muslim",
      religiousLevel: "moderate",
      wantsChildren: "maybe",
      familyOriented: true,
      loveLanguage: "Quality Time",
      idealDate: "Coffee, a walk, and honest conversation",
      greenFlags: ["Kind", "Family-oriented", "Ambitious"]
    }
  };
}

function toCurrentRorkProfile(profile: ReturnType<typeof getDemoStore>["profiles"][number], selfId: string) {
  return {
    ...toRorkProfile(profile, 0, selfId),
    id: selfId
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
  const category = normalizeRorkServiceCategory(service.category);
  const categoryDefinition = getRorkServiceCategories().find((item) => item.id === category);
  const categoryDefaults = categoryDefinition?.subcategories ?? [];
  const subcategories = service.subcategories?.length
    ? service.subcategories
    : categoryDefaults.length > 0
      ? categoryDefaults
      : [service.category];
  const tags = service.tags?.length ? service.tags : [`#${service.category.toLowerCase().replace(/\s+/g, "")}`, `#${service.city.toLowerCase()}`];
  const isFeaturedByAdmin = hasServiceAdminTag(tags, "featured");
  const isReviewedByAdmin = hasServiceAdminTag(tags, "reviewed");
  return {
    id: service.id,
    ownerId: service.ownerId,
    businessName: service.name,
    category,
    subcategories,
    location: service.city,
    bio: service.description,
    profileImage: service.profileImageUrl ?? "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=240&h=240&fit=crop&crop=face",
    coverImage: service.coverImageUrl ?? (category === "barber"
      ? "https://images.unsplash.com/photo-1503951914875-452162b0f3f1?w=900&h=540&fit=crop"
      : "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=900&h=540&fit=crop"),
    gallery: service.galleryImageUrls?.length ? service.galleryImageUrls : [
      "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1515377905703-c4788e51af15?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1503951914875-452162b0f3f1?w=500&h=500&fit=crop"
    ],
    servicesOffered: service.servicesOffered?.length ? service.servicesOffered : [
      { name: subcategories[0] ?? service.category, price: service.priceIndication ?? "From $45", duration: "60 min" }
    ],
    priceIndication: service.priceIndication ?? "$45 - $120",
    listingPeriod: service.listingPeriod === "day" || service.listingPeriod === "week" || service.listingPeriod === "month" || service.listingPeriod === "year" ? service.listingPeriod : undefined,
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
  return `#${value.toLowerCase().replace(/^#/, "")}`;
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
    { id: "beauty_selfcare", label: "Beauty / Self-care", audience: "women", subcategories: ["Facial cleanse", "Skin glow", "Self-care packages"] },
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

function toRorkEvent(event: ReturnType<typeof getDemoStore>["events"][number] & { isRsvp?: boolean; timeLabel?: string }) {
  const organizer = getDemoStore().profiles.find((profile) => profile.id === event.organizerId);
  const seedEvent = initialEvents.find((item) => item.id === event.id);
  const baseAttendeeCount = seedEvent?.attendees ?? event.attendees;

  return {
    id: event.id,
    organizerId: event.organizerId,
    title: event.title,
    description: event.description,
    cover: event.coverImage,
    date: event.dateLabel.includes(",") ? event.dateLabel : `${event.dateLabel}, 2026`,
    time: event.timeLabel ?? "7:00 PM",
    location: `${event.city} community venue`,
    city: event.city,
    attendees: event.attendees,
    maxAttendees: Math.max(baseAttendeeCount + 40, 120),
    organizer: organizer?.name ?? "KurdLove",
    organizerAvatar: organizer?.avatar ?? "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop&crop=face",
    category: event.category === "Culture" ? "Cultural" : event.category,
    isRsvp: Boolean(event.isRsvp),
    price: "Free",
    status: event.status
  };
}

apiRouter.get("/health", async (_req: Request, res: Response) => {
  const databaseReachable = await withDatabase(async (db) => {
    await db.$queryRaw`SELECT 1`;
    return true;
  });

  res.json({
    status: "ok",
    service: "kurdlove-api",
    timestamp: new Date().toISOString(),
    databaseConfigured: isDatabaseConfigured(),
    databaseReachable: Boolean(databaseReachable),
    demoStoreFile: getDemoStoreFilePath()
  });
});

apiRouter.post("/auth/register", async (req: Request, res: Response) => {
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  const displayName = String(req.body?.displayName ?? req.body?.name ?? "").trim();
  const gender = normalizeProfileGender(req.body?.gender);

  if (!email || !email.includes("@") || password.length < 8) {
    return res.status(400).json({ message: "Valid email and password with at least 8 characters are required" });
  }

  if (displayName.length < 2) {
    return res.status(400).json({ message: "Display name is required" });
  }

  if (!gender) {
    return res.status(400).json({ message: "Gender is required" });
  }

  const db = getPrisma();

  if (db) {
    try {
      const user = await db.user.create({
        data: {
          email,
          passwordHash: hashPassword(password),
          displayName,
          profile: {
            create: {
              bio: "",
              city: "Oslo",
              country: "Norway",
              origin: "Diaspora",
              gender,
              occupation: "",
              education: "",
              interests: DEFAULT_PROFILE_INTERESTS,
              photos: [],
              isVerified: false
            }
          },
          settings: {
            create: {
              preferredLanguage: "English",
              secondaryLanguages: [],
              city: "Oslo, Norway",
              notifications: defaultUserNotifications,
              notificationsOn: true,
              profileVisibility: "everyone",
              ageRange: "24-34",
              distance: "50 km",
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
        include: { profile: true, settings: true }
      });
      const token = createToken({ userId: user.id, email: user.email, role: user.role });
      return res.status(201).json({
        token,
        user: {
          id: user.id,
          email: user.email,
          displayName: user.displayName,
          onboardingComplete: false
        }
      });
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
      if (code === "P2002") {
        return res.status(409).json({ message: "Email is already registered" });
      }
      console.warn("[database] Registration failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not register account" });
    }
  }

  const demoUserId = `u-demo-${Date.now()}`;
  mutateDemoStore((store) => {
    store.profiles.unshift({
      id: demoUserId,
      name: displayName,
      city: "Oslo",
      country: "Norway",
      origin: "Diaspora",
      languages: ["english"],
      bio: "",
      interests: DEFAULT_PROFILE_INTERESTS,
      role: "member",
      avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=240&h=240&fit=crop&crop=face",
      verified: false,
      profileVisibility: "everyone",
      gender,
      photos: []
    } as ReturnType<typeof getDemoStore>["profiles"][number]);
    store.userPreferences.unshift({
      userId: demoUserId,
      language: "English",
      city: "Oslo, Norway",
      profileVisibility: "everyone",
      ageRange: "24-34",
      distance: "50 km",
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
      onboardingComplete: false
    }
  });
});

apiRouter.post("/auth/login", async (req: Request, res: Response) => {
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  const db = getPrisma();

  if (db) {
    try {
      const user = await db.user.findUnique({ where: { email }, include: { profile: true, settings: true } });
      if (!user || !verifyPassword(password, user.passwordHash)) {
        return res.status(401).json({ message: "Invalid email or password" });
      }

      const profileComplete = Boolean(user.profile?.bio && user.profile?.city && user.profile?.country);
      return res.json({
        token: createToken({ userId: user.id, email: user.email, role: user.role }),
        user: {
          id: user.id,
          email: user.email,
          displayName: user.displayName,
          onboardingComplete: profileComplete
        }
      });
    } catch (error) {
      console.warn("[database] Login failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not sign in" });
    }
  }

  const demoEmail = email || getSeedEmail("u1");
  return res.json({
    token: createToken({ userId: "u1", email: demoEmail, role: "MEMBER" }),
    user: {
      id: "u1",
      email: demoEmail,
      displayName: "Roshna Amin",
      onboardingComplete: true
    }
  });
});

apiRouter.get("/auth/me", requireAuth, async (_req: Request, res: Response) => {
  const authUser = res.locals.authUser as AuthUser;
  const user = await withDatabase((db) => db.user.findUnique({
    where: { id: authUser.userId },
    include: { profile: true, settings: true }
  }));

  if (!user && !isDatabaseConfigured()) {
    const profile = getDemoStore().profiles.find((item) => item.id === authUser.userId);
    if (profile) {
      return res.json({
        user: {
          id: authUser.userId,
          email: authUser.email,
          displayName: profile.name,
          onboardingComplete: Boolean(profile.bio && profile.city && profile.country),
          profile
        }
      });
    }
  }

  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }
  const dbUser = user as Parameters<typeof dbUserToSharedProfile>[0] & { email: string };

  const profileComplete = Boolean(dbUser.profile?.bio && dbUser.profile?.city && dbUser.profile?.country);

  return res.json({
    user: {
      id: dbUser.id,
      email: dbUser.email,
      displayName: dbUser.displayName,
      onboardingComplete: profileComplete,
      profile: dbUserToSharedProfile(dbUser)
    }
  });
});

apiRouter.get("/current-user", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  if (authUser) {
    const user = await withDatabase((db) => db.user.findUnique({
      where: { id: authUser.userId },
      include: { profile: true, settings: true }
    }));

    if (user) {
      return res.json({ user: toCurrentRorkProfile(dbUserToSharedProfile(user as Parameters<typeof dbUserToSharedProfile>[0]), authUser.userId) });
    }

    const demoProfile = getDemoStore().profiles.find((item) => item.id === authUser.userId);
    if (demoProfile) {
      return res.json({ user: toCurrentRorkProfile(demoProfile, authUser.userId) });
    }
  }

  const profile = getDemoStore().profiles.find((item) => item.id === "u1") ?? getDemoStore().profiles[0];
  res.json({ user: toRorkProfile(profile, 0) });
});

apiRouter.patch("/current-user", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const hasProfileUpdate = [
    "name",
    "age",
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
    "photos"
  ].some((key) => Object.prototype.hasOwnProperty.call(req.body ?? {}, key));

  if (!hasProfileUpdate) {
    return res.status(400).json({ message: "Profile update is required" });
  }

  const nextDisplayName = typeof req.body?.name === "string" ? req.body.name.trim() : undefined;
  if (typeof req.body?.name === "string" && nextDisplayName.length < 2) {
    return res.status(400).json({ message: "Display name must be at least 2 characters" });
  }
  const requestedAge = req.body?.age === undefined ? undefined : Number(req.body.age);
  if (requestedAge !== undefined && (!Number.isFinite(requestedAge) || requestedAge < 18 || requestedAge > 100)) {
    return res.status(400).json({ message: "Age must be between 18 and 100" });
  }

  if (authUser) {
    const db = getPrisma();
    if (db) {
      try {
        const location = typeof req.body?.location === "string"
          ? req.body.location.split(",").map((part: string) => part.trim())
          : [];
        const avatarUrl = typeof req.body?.avatar === "string" ? req.body.avatar : undefined;
        const gender = normalizeProfileGender(req.body?.gender);
        const interests = Array.isArray(req.body?.interests)
          ? req.body.interests.filter((item: unknown): item is string => typeof item === "string" && item.trim().length > 0)
          : undefined;
        const photos = Array.isArray(req.body?.photos)
          ? req.body.photos.filter((item: unknown): item is string => typeof item === "string" && item.trim().length > 0)
          : undefined;
        const user = await db.user.update({
          where: { id: authUser.userId },
          data: {
            displayName: nextDisplayName,
            profile: {
              upsert: {
                create: {
                  bio: req.body?.bio ?? "",
                  age: requestedAge !== undefined ? Math.round(requestedAge) : undefined,
                  aboutMe: typeof req.body?.aboutMe === "string" ? req.body.aboutMe : "",
                  avatarUrl,
                  city: location[0] ?? "Oslo",
                  country: location[1] ?? "Norway",
                  origin: typeof req.body?.region === "string" ? req.body.region : "Diaspora",
                  hometown: typeof req.body?.hometown === "string" ? req.body.hometown : undefined,
                  gender: gender ?? "female",
                  occupation: typeof req.body?.occupation === "string" ? req.body.occupation : "",
                  education: typeof req.body?.education === "string" ? req.body.education : "",
                  interests: ensureProfileInterests(interests),
                  photos: photos ?? (avatarUrl ? [avatarUrl] : [])
                },
                update: {
                  bio: req.body?.bio,
                  age: requestedAge !== undefined ? Math.round(requestedAge) : undefined,
                  aboutMe: typeof req.body?.aboutMe === "string" ? req.body.aboutMe : undefined,
                  avatarUrl,
                  city: location[0],
                  country: location[1],
                  origin: typeof req.body?.region === "string" ? req.body.region : undefined,
                  hometown: typeof req.body?.hometown === "string" ? req.body.hometown : undefined,
                  gender: gender ?? undefined,
                  occupation: typeof req.body?.occupation === "string" ? req.body.occupation : undefined,
                  education: typeof req.body?.education === "string" ? req.body.education : undefined,
                  interests: interests ? ensureProfileInterests(interests) : undefined,
                  photos
                }
              }
            }
          },
          include: { profile: true, settings: true }
        });

        const updated = dbUserToSharedProfile(user);
        return res.json({ user: toCurrentRorkProfile(updated, authUser.userId) });
      } catch (error) {
        const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
        if (code === "P2025") {
          return res.status(404).json({ message: "User not found" });
        }
        console.warn("[database] Current user update failed", error instanceof Error ? error.message : error);
        return res.status(500).json({ message: "Could not update current user" });
      }
    }
  }

  const targetUserId = authUser?.userId ?? "u1";
  const updated = mutateDemoStore((store) => {
    const profile = store.profiles.find((item) => item.id === targetUserId) ?? store.profiles.find((item) => item.id === "u1") ?? store.profiles[0];
    const profileExtra = profile as typeof profile & { age?: number; aboutMe?: string; hometown?: string };
    profile.name = nextDisplayName ?? profile.name;
    if (requestedAge !== undefined) {
      profileExtra.age = Math.round(requestedAge);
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
    if (req.body?.profileVisibility === "everyone" || req.body?.profileVisibility === "premium" || req.body?.profileVisibility === "none") {
      profile.profileVisibility = req.body.profileVisibility;
    }
    return profile;
  });

  res.json({ user: toCurrentRorkProfile(updated, targetUserId) });
});

apiRouter.get("/membership", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.query.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Membership user is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const userId = authUser?.userId ?? normalizeUserId(requestedUserId);
  const db = getPrisma();
  if (db) {
    try {
      const user = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      const membership = await db.membership.findUnique({ where: { userId } });
      if (membership) {
        return res.json({ membership: dbMembershipToShared(membership) });
      }
    } catch (error) {
      console.warn("[database] Membership lookup failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not load membership" });
    }
  }

  const existing = getDemoStore().memberships.find((item) => item.userId === userId);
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
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Membership user is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const userId = authUser?.userId ?? normalizeUserId(requestedUserId);
  const requestedPlan = req.body?.plan === "premium" || req.body?.plan === "gold" ? req.body.plan : null;
  if (!requestedPlan) {
    return res.status(400).json({ message: "Membership plan is required" });
  }

  const now = nowIso();
  const renewsAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const db = getPrisma();

  if (db) {
    try {
      const user = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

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
      return res.status(201).json({ membership: dbMembershipToShared(membership) });
    } catch (error) {
      console.warn("[database] Membership checkout failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not update membership" });
    }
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
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Membership user is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const userId = authUser?.userId ?? normalizeUserId(requestedUserId);
  const now = nowIso();
  const renewsAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const db = getPrisma();

  if (db) {
    try {
      const user = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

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
      return res.json({ membership: dbMembershipToShared(membership) });
    } catch (error) {
      console.warn("[database] Membership restore failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not restore membership" });
    }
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
  const selfProfileId = authUser?.userId ?? "u1";
  const dbProfiles = await withDatabase(async (db) => {
    const users = await db.user.findMany({
      where: {
        role: { not: "ADMIN" },
        id: authUser ? { not: authUser.userId } : undefined
      },
      include: { profile: true, settings: true },
      orderBy: { createdAt: "desc" }
    });

    return (users as Parameters<typeof dbUserToSharedProfile>[0][])
      .map((user, index) => toRorkProfile(dbUserToSharedProfile(user), index, selfProfileId))
      .filter((profile) => profile.id !== "me");
  });

  if (dbProfiles) {
    return res.json({ profiles: dbProfiles });
  }

  const profiles = getDemoStore().profiles.map((profile, index) => toRorkProfile(profile, index, selfProfileId)).filter((profile) => profile.id !== "me");
  return res.json({ profiles });
});

apiRouter.post("/posts", async (req: Request, res: Response) => {
  const media = Array.isArray(req.body?.media) ? req.body.media.filter((item: unknown) => typeof item === "string") : [];
  const location = typeof req.body?.location === "string" ? req.body.location.split(",").map((part: string) => part.trim()) : [];
  const requestedTags = Array.isArray(req.body?.tags) ? req.body.tags.filter((item: unknown) => typeof item === "string") as string[] : [];
  const content = trimmedString(req.body?.content);
  if (!content && media.length === 0) {
    return res.status(400).json({ message: "Post content or media is required" });
  }

  const contentTagKeys = new Set(Array.from(content.matchAll(/#([\p{L}\p{N}_]+)/gu)).map((match) => match[1].toLowerCase()));
  const seenRequestedTags = new Set<string>();
  const tags = requestedTags
    .map((tag) => tag.replace(/^#/, "").trim())
    .filter(Boolean)
    .filter((tag) => {
      const key = tag.toLowerCase();
      if (contentTagKeys.has(key) || seenRequestedTags.has(key)) {
        return false;
      }
      seenRequestedTags.add(key);
      return true;
  });
  const tagSuffix = tags.length > 0 ? `\n\n${tags.map((tag) => `#${tag.replace(/^#/, "")}`).join(" ")}` : "";
  const caption = content ? `${content}${tagSuffix}` : tagSuffix.trim();
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Post author is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const requestUserId = normalizeUserId(requestedUserId);
  const db = getPrisma();

  if (db) {
    const authorId = authUser?.userId ?? requestUserId;

    try {
      const user = await db.user.findUnique({ where: { id: authorId }, select: { id: true } });
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      const post = await db.post.create({
        data: {
          authorId,
          caption,
          mediaUrl: media[0],
          mediaType: media[0] ? "image" : "status",
          city: location[0] || "Oslo",
          country: location[1] || "Norway",
          language: "english",
          status: "PUBLISHED"
        }
      });
      return res.status(201).json({ postId: post.id });
    } catch (error) {
      console.warn("[database] Legacy post creation failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not create post" });
    }
  }

  const createdPost = mutateDemoStore((store) => {
    const item = {
      id: `p-new-${Date.now()}`,
      authorId: authUser?.userId ?? requestUserId,
      caption,
      mediaUrl: media[0],
      type: media[0] ? "image" as const : "status" as const,
      likes: 0,
      comments: 0,
      city: location[0] || "Oslo",
      country: location[1] || "Norway",
      language: "english" as const,
      createdAt: nowIso()
    };
    store.feedPosts.unshift(item);
    return item;
  });

  return res.status(201).json({ postId: createdPost.id });
});

apiRouter.post("/messages", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const requestedSenderId = trimmedString(req.body?.senderId);
  if (!authUser && !requestedSenderId) {
    return res.status(400).json({ message: "Message sender is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const senderId = normalizeLiveUserId(authUser?.userId ?? normalizeUserId(requestedSenderId));
  const recipientValue = trimmedString(req.body?.recipientId);
  const messageText = trimmedString(req.body?.text);
  if (!recipientValue) {
    return res.status(400).json({ message: "Message recipient is required" });
  }
  const sharedServiceId = typeof req.body?.sharedServiceId === "string" ? req.body.sharedServiceId : undefined;
  const sharedEventId = typeof req.body?.sharedEventId === "string" ? req.body.sharedEventId : undefined;
  const mediaUri = trimmedString(req.body?.mediaUri) || undefined;

  const recipientId = normalizeLiveUserId(recipientValue);
  if (normalizeParticipantId(senderId) === normalizeParticipantId(recipientId)) {
    return res.status(400).json({ message: "Message recipient must be different from sender" });
  }

  const messageType = normalizeMessageType(trimmedString(req.body?.type));
  if (!messageText && !sharedServiceId && !sharedEventId && !mediaUri) {
    return res.status(400).json({ message: "Message text, media, shared service or shared event is required" });
  }
  const messageBody = messageText || (mediaUri && messageType === "image" ? "Shared an image" : mediaUri && messageType === "voice" ? "Voice message" : sharedEventId ? "Shared an event" : "Shared a service");
  const db = getPrisma();

  if (db) {
    try {
      const [sender, recipient, sharedService, sharedEvent, senderSettings, recipientSettings] = await Promise.all([
        db.user.findUnique({ where: { id: senderId }, select: { id: true } }),
        db.user.findUnique({ where: { id: recipientId }, select: { id: true } }),
        sharedServiceId ? db.service.findUnique({ where: { id: sharedServiceId }, select: { id: true } }) : Promise.resolve({ id: null }),
        sharedEventId ? db.event.findUnique({ where: { id: sharedEventId }, select: { id: true } }) : Promise.resolve({ id: null }),
        db.userSettings.findUnique({ where: { userId: senderId }, select: { blockedProfileIds: true } }),
        db.userSettings.findUnique({ where: { userId: recipientId }, select: { blockedProfileIds: true } })
      ]);

      if (!sender) {
        return res.status(404).json({ message: "Message sender not found" });
      }

      if (!recipient) {
        return res.status(404).json({ message: "Message recipient not found" });
      }

      if (sharedServiceId && !sharedService) {
        return res.status(404).json({ message: "Shared service not found" });
      }

      if (sharedEventId && !sharedEvent) {
        return res.status(404).json({ message: "Shared event not found" });
      }

      if (participantListIncludes(senderSettings?.blockedProfileIds, recipientId)) {
        return res.status(403).json({ message: "You blocked this user. Unblock them before sending a message." });
      }

      if (participantListIncludes(recipientSettings?.blockedProfileIds, senderId)) {
        return res.status(403).json({ message: "This user cannot receive messages from this account." });
      }

      const message = await db.message.create({
        data: {
          senderId,
          recipientId,
          text: messageBody,
          sharedServiceId,
          sharedEventId,
          type: messageType,
          mediaUri,
          isRead: false
        }
      });
      const sharedNotificationType = sharedServiceId ? "SERVICE" : sharedEventId ? "EVENT" : "CONNECT";
      const sharedEntityType = sharedServiceId ? "service" : sharedEventId ? "event" : "profile";
      const sharedEntityId = sharedServiceId ?? sharedEventId ?? senderId;
      await db.notification.create({
        data: {
          userId: recipientId,
          type: sharedNotificationType,
          entityType: sharedEntityType,
          entityId: sharedEntityId,
          title: sharedServiceId ? "Service shared" : sharedEventId ? "Event shared" : "New message",
          body: messageBody
        }
      }).catch(() => null);
      return res.status(201).json({ messageId: message.id, data: dbMessageToShared(message) });
    } catch (error) {
      console.warn("[database] Message validation failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not save message" });
    }
  }

  const demoStore = getDemoStore();
  const senderPreference = demoStore.userPreferences.find((item) => participantIdsMatch(item.userId, senderId));
  const recipientPreference = demoStore.userPreferences.find((item) => participantIdsMatch(item.userId, recipientId));
  if (participantListIncludes(senderPreference?.blockedProfileIds, recipientId)) {
    return res.status(403).json({ message: "You blocked this user. Unblock them before sending a message." });
  }

  if (participantListIncludes(recipientPreference?.blockedProfileIds, senderId)) {
    return res.status(403).json({ message: "This user cannot receive messages from this account." });
  }

  const message = mutateDemoStore((store) => {
    const item = {
      id: `m-new-${Date.now()}`,
      senderId,
      recipientId,
      text: messageBody,
      sharedServiceId,
      sharedEventId,
      createdAt: nowIso(),
      read: false,
      type: messageType,
      mediaUri
    };
    store.messages.push(item);
    return item;
  });
  createNotification({
    type: sharedServiceId ? "service" : sharedEventId ? "event" : "connect",
    entityType: sharedServiceId ? "service" : sharedEventId ? "event" : "profile",
    entityId: sharedServiceId ?? sharedEventId ?? senderId,
    title: sharedServiceId ? "Service shared" : sharedEventId ? "Event shared" : "New message",
    body: messageBody,
    userId: recipientId
  });
  res.status(201).json({ messageId: message.id, data: message });
});

apiRouter.post("/dev/cleanup-smoke", async (_req: Request, res: Response) => {
  if (!requireDevelopmentRequest(res)) {
    return;
  }

  const testTextPatterns = [
    "Smoke test",
    "smoke",
    "Media contract",
    "QA ",
    "QA-",
    "API scan",
    "API question scan",
    "API message scan",
    "Codex live metrics",
    "Should fail",
    "Automated QA",
    "Runtime QA",
    "Runtime report QA",
    "Runtime feedback QA",
    "Mobile QA report",
    "Account deletion request",
    "normalization scan",
    "Automated",
    "Where should we meet after Newroz",
    "Test User",
    "Edit Flow User",
    "Profile Exclude User",
    "Share Auth User",
    "Profile Scan",
    "Scan User",
    "Codex Auth",
    "Contract",
    "Debug",
    "Playwright",
    "feedback QA",
    "backend normalization check",
    "Shared an image",
    "Voice message",
    "Hello from QA",
    "Looks great",
    "Want to try",
    "I found something you might like.",
    "Useful community note",
    "Premium self-care services for dates, events and everyday confidence."
  ];
  const isTestText = (value?: string | null) => {
    const normalized = value?.toLowerCase() ?? "";
    return testTextPatterns.some((pattern) => normalized.includes(pattern.toLowerCase()));
  };
  const dbRemoved = await withDatabase(async (db) => {
    const testUsers = await db.user.findMany({
      where: {
        OR: [
          ...testTextPatterns.map((pattern) => ({ displayName: { contains: pattern } })),
          { email: { contains: "playwright-" } },
          { email: { contains: "playwright-edit-" } },
          { email: { contains: "share-auth-" } },
          { email: { contains: "codex-auth-" } },
          { email: { contains: "contract-" } },
          { email: { contains: "debug-" } },
          { email: { contains: "api-profile-exclude-" } },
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
      const testServices = await db.service.findMany({ where: { ownerId: { in: testUserIds } }, select: { id: true } });
      const testEvents = await db.event.findMany({ where: { organizerId: { in: testUserIds } }, select: { id: true } });
      await Promise.all([
        db.postLike.deleteMany({ where: { OR: [{ userId: { in: testUserIds } }, { postId: { in: testPosts.map((post) => post.id) } }] } }),
        db.postComment.deleteMany({ where: { OR: [{ authorId: { in: testUserIds } }, { postId: { in: testPosts.map((post) => post.id) } }] } })
      ]);
      await db.serviceReview.deleteMany({ where: { OR: [{ authorId: { in: testUserIds } }, { serviceId: { in: testServices.map((service) => service.id) } }] } });
      await Promise.all([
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
          { entityType: "SERVICE", entityId: { in: testServices.map((service) => service.id) } },
          { entityType: "EVENT", entityId: { in: testEvents.map((event) => event.id) } }
        ] } }),
        db.eventAttendee.deleteMany({ where: { OR: [{ userId: { in: testUserIds } }, { eventId: { in: testEvents.map((event) => event.id) } }] } }),
        db.post.deleteMany({ where: { authorId: { in: testUserIds } } }),
        db.answer.deleteMany({ where: { OR: [{ authorId: { in: testUserIds } }, { questionId: { in: testQuestions.map((question) => question.id) } }] } }),
        db.question.deleteMany({ where: { authorId: { in: testUserIds } } }),
        db.service.deleteMany({ where: { ownerId: { in: testUserIds } } }),
        db.event.deleteMany({ where: { organizerId: { in: testUserIds } } })
      ]);
    }

    const servicesByContent = await db.service.findMany({
      select: { id: true, name: true, description: true }
    }).then((items) => items.filter((item) => isTestText(item.name) || isTestText(item.description)));
    const serviceIdsByContent = servicesByContent.map((service) => service.id);
    const postsByContent = await db.post.findMany({
      select: { id: true, caption: true }
    }).then((items) => items.filter((item) => isTestText(item.caption)));
    const postIdsByContent = postsByContent.map((post) => post.id);
    const questionsByContent = await db.question.findMany({
      select: { id: true, title: true, body: true }
    }).then((items) => items.filter((item) => isTestText(item.title) || isTestText(item.body)));
    const questionIdsByContent = questionsByContent.map((question) => question.id);
    const eventsByContent = await db.event.findMany({
      select: { id: true, title: true, description: true }
    }).then((items) => items.filter((item) => isTestText(item.title) || isTestText(item.description)));
    const eventIdsByContent = eventsByContent.map((event) => event.id);
    const postCommentsByContent = await db.postComment.findMany({
      select: { id: true, body: true }
    }).then((items) => items.filter((item) => isTestText(item.body)));
    const postCommentIdsByContent = postCommentsByContent.map((comment) => comment.id);
    const answersByContent = await db.answer.findMany({
      select: { id: true, body: true }
    }).then((items) => items.filter((item) => isTestText(item.body)));
    const answerIdsByContent = answersByContent.map((answer) => answer.id);
    const serviceReviewsByContent = await db.serviceReview.findMany({
      select: { id: true, body: true }
    }).then((items) => items.filter((item) => isTestText(item.body)));
    const serviceReviewIdsByContent = serviceReviewsByContent.map((review) => review.id);
    const notificationsByContent = await db.notification.findMany({
      select: { id: true, title: true, body: true, entityType: true }
    }).then((items) => items.filter((item) => (
      isTestText(item.title)
      || isTestText(item.body)
      || item.title === "Follow saved"
      || (item.title === "Connection started" && !item.entityType)
    )));
    const notificationIdsByContent = notificationsByContent.map((notification) => notification.id);
    const reportsByContent = await db.report.findMany({
      select: { id: true, reason: true }
    }).then((items) => items.filter((item) => isTestText(item.reason)));
    const reportIdsByContent = reportsByContent.map((report) => report.id);
    const messagesByContent = await db.message.findMany({
      select: { id: true, text: true }
    }).then((items) => items.filter((item) => isTestText(item.text)));
    const messageIdsByContent = messagesByContent.map((message) => message.id);
    const messageRequestsByContent = await db.messageRequest.findMany({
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
      || seedSettingsBeforeCleanup.distance !== "50 km"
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
        sharedEventId: true,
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
      sharedEventId: message.sharedEventId ?? null,
      type: message.type,
      isRead: Boolean(message.read)
    }));
    const seedMessagesNeedReset = JSON.stringify(seedMessagesBeforeCleanup.sort((left, right) => left.id.localeCompare(right.id))) !== JSON.stringify(expectedSeedMessages.sort((left, right) => left.id.localeCompare(right.id)));
    const seedEventIds = initialEvents.map((event) => event.id);
    const seedEventAttendeesBeforeCleanup = await db.eventAttendee.count({
      where: { userId: "u1", eventId: { in: seedEventIds } }
    });
    const expectedSeedEvents = initialEvents.map((event) => ({
      id: event.id,
      organizerId: event.organizerId ?? "u1",
      title: event.title,
      description: event.description,
      category: event.category,
      city: event.city,
      country: event.country,
      language: event.language,
      coverImageUrl: event.coverImage,
      startsAt: new Date(event.startsAt ?? "2026-06-21T18:00:00.000Z").toISOString(),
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
      avatarUrl: profile.avatar,
      city: profile.city,
      country: profile.country,
      origin: profile.origin,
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
            avatarUrl: true,
            city: true,
            country: true,
            origin: true,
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
      avatarUrl: user.profile?.avatarUrl ?? null,
      city: user.profile?.city ?? null,
      country: user.profile?.country ?? null,
      origin: user.profile?.origin ?? null,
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
    const [postLikes, postComments, answers, eventAttendees, serviceReviews, savedItems] = await Promise.all([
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
      })
    ]);

    const [posts, notifications, reports, services, messages, messageRequests, questions, events, users] = await Promise.all([
      db.post.deleteMany({
        where: { id: { in: postIdsByContent } }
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
          distance: "50 km",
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
          distance: "50 km",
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
      db.message.deleteMany({ where: seedLiveMessageResetWhere }).then(async () => db.message.createMany({
        data: initialMessages.map((message) => ({
          id: message.id,
          senderId: message.senderId,
          recipientId: message.recipientId,
          text: message.text,
          sharedServiceId: message.sharedServiceId,
          sharedEventId: message.sharedEventId,
          type: message.type,
          isRead: Boolean(message.read),
          createdAt: new Date(message.createdAt)
        }))
      })),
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
      db.eventAttendee.deleteMany({ where: { userId: "u1", eventId: { in: seedEventIds } } }),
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
          profile: {
            upsert: {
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
                isVerified: Boolean(profile.verified)
              },
              update: {
                bio: profile.bio,
                avatarUrl: profile.avatar,
                city: profile.city,
                country: profile.country,
                origin: profile.origin,
                occupation: profile.occupation,
                education: profile.education,
                interests: profile.interests,
                photos: profile.photos ?? [],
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
              isVerified: Boolean(profile.verified)
            }
          }
        }
      }))).then(async () => Promise.all(initialEvents.map((event) => {
        const startsAt = new Date(event.startsAt ?? "2026-06-21T18:00:00.000Z");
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
      }))),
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
      postComments: postComments.count,
      answers: answers.count,
      eventAttendees: eventAttendees.count,
      notifications: notifications.count,
      reports: reports.count,
      serviceReviews: serviceReviews.count,
      savedItems: savedItems.count,
      services: services.count,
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
        createdAt: "2026-03-31T10:00:00.000Z",
        updatedAt: "2026-03-31T10:00:00.000Z"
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
      distance: "50 km",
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
      sharedEventId: message.sharedEventId,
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

    store.messages = store.messages.filter((message) => !isTestText(message.text));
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
    store.profiles = store.profiles.filter((profile) => !isTestText(profile.name));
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
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.query.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Conversation user is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const userId = authUser?.userId ?? normalizeUserId(requestedUserId);
  const normalizedUserId = normalizeParticipantId(userId);
  const db = getPrisma();

  if (db) {
    try {
      const messages = await db.message.findMany({
        where: { OR: [{ senderId: normalizedUserId }, { recipientId: normalizedUserId }] },
        orderBy: { createdAt: "desc" }
      });
      const otherUserIds = Array.from(new Set(messages.map((message) => message.senderId === normalizedUserId ? message.recipientId : message.senderId)));
      const users = await db.user.findMany({
        where: { id: { in: otherUserIds } },
        include: { profile: true, settings: true }
      });
      const usersById = new Map(users.map((user) => [user.id, dbUserToSharedProfile(user as Parameters<typeof dbUserToSharedProfile>[0])]));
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
        const profile = usersById.get(otherUserId) ?? findDemoProfileById(otherUserId);
        conversationsByUser.set(otherUserId, {
          id: `conversation-${otherUserId}`,
          userId: otherUserId,
          userName: profile?.name ?? "Community member",
          userAvatar: profile?.avatar ?? "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&h=200&fit=crop&crop=face",
          lastMessage: message.text,
          lastMessageTime: formatRelativeShort(message.createdAt.toISOString()),
          unreadCount: unreadCountsBySender.get(otherUserId) ?? 0,
          online: false,
          isTyping: false,
          muted: false,
          verified: Boolean(profile?.verified),
          createdAt: message.createdAt.toISOString()
        });
      });

      return res.json({ data: Array.from(conversationsByUser.values()) });
    } catch (error) {
      console.warn("[database] Conversation lookup failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not load conversations" });
    }
  }

  const store = getDemoStore();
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
    .forEach((message) => {
      const otherUserId = message.normalizedSenderId === normalizedUserId ? message.normalizedRecipientId : message.normalizedSenderId;
      if (otherUserId === normalizedUserId || conversationsByUser.has(otherUserId)) {
        return;
      }

      const profile = store.profiles.find((item) => item.id === otherUserId);
      conversationsByUser.set(otherUserId, {
        id: `conversation-${otherUserId}`,
        userId: otherUserId,
        userName: profile?.name ?? "Community member",
        userAvatar: profile?.avatar ?? "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&h=200&fit=crop&crop=face",
        lastMessage: message.text,
        lastMessageTime: formatRelativeShort(message.createdAt),
        unreadCount: unreadCountsBySender.get(otherUserId) ?? 0,
        online: false,
        isTyping: false,
        muted: false,
        verified: Boolean(profile?.verified),
        createdAt: message.createdAt
      });
    });

  return res.json({ data: Array.from(conversationsByUser.values()) });
});

apiRouter.get("/messages/:recipientId", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.query.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Message thread user is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const userId = authUser?.userId ?? normalizeUserId(requestedUserId);
  const recipientId = req.params.recipientId;
  const normalizedRecipientId = normalizeParticipantId(recipientId);
  const db = getPrisma();

  if (db) {
    try {
      const normalizedUserId = normalizeParticipantId(userId);
      const messages = await db.message.findMany({
        where: {
          OR: [
            { senderId: normalizedUserId, recipientId: normalizedRecipientId },
            { senderId: normalizedRecipientId, recipientId: normalizedUserId },
            { senderId: userId, recipientId },
            { senderId: recipientId, recipientId: userId }
          ]
        },
        orderBy: { createdAt: "asc" }
      });
      return res.json({ data: messages.map(dbMessageToShared) });
    } catch (error) {
      console.warn("[database] Message thread lookup failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not load messages" });
    }
  }

  const messages = getDemoStore().messages
    .filter((item) => {
      const sender = item.senderId === recipientId || item.senderId === normalizedRecipientId || item.senderId === userId;
      const recipient = item.recipientId === recipientId || item.recipientId === normalizedRecipientId || item.recipientId === userId;
      return sender && recipient;
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  return res.json({ data: messages });
});

apiRouter.get("/message-requests", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.query.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Message request user is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const userId = authUser?.userId ?? normalizeUserId(requestedUserId);
  const db = getPrisma();

  if (db) {
    try {
      const requests = await db.messageRequest.findMany({
        where: { recipientId: userId, status: "pending" },
        orderBy: { createdAt: "desc" }
      });
      return res.json({ data: requests.map(dbMessageRequestToShared) });
    } catch (error) {
      console.warn("[database] Message request lookup failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not load message requests" });
    }
  }

  const requests = getDemoStore().messageRequests
    .filter((item) => item.recipientId === userId && item.status === "pending")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return res.json({ data: requests });
});

apiRouter.post("/message-requests/:requestId/:action", async (req: Request, res: Response) => {
  const action = req.params.action === "accept" ? "accepted" : req.params.action === "decline" ? "declined" : null;
  if (!action) {
    return res.status(400).json({ message: "Invalid message request action" });
  }
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Message request actor is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const requestActorId = authUser?.userId ?? normalizeUserId(requestedUserId);
  const db = getPrisma();

  if (db) {
    try {
      const request = await db.messageRequest.findUnique({ where: { id: req.params.requestId } });
      if (!request) {
        return res.status(404).json({ message: "Message request not found" });
      }
      if (request.recipientId !== requestActorId) {
        return res.status(403).json({ message: "Message request does not belong to this user" });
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
          await db.message.create({
            data: {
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
      console.warn("[database] Message request update failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not update message request" });
    }
  }

  const updated = mutateDemoStore((store) => {
    const request = store.messageRequests.find((item) => item.id === req.params.requestId);
    if (!request) {
      return null;
    }
    if (request.recipientId !== requestActorId) {
      return "forbidden";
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
      distance: "50 km",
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
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.query.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Settings user is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const userId = authUser?.userId ?? normalizeUserId(requestedUserId);
  const db = getPrisma();

  if (db) {
    try {
      const user = await db.user.findUnique({
        where: { id: userId },
        include: { settings: true }
      });
      if (!user) {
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
          distance: "50 km",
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
      console.warn("[database] Settings preference lookup failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not load settings preferences" });
    }
  }

  res.json({ data: getOrCreateUserPreference(userId) });
});

apiRouter.patch("/settings/preferences", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Settings user is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const userId = authUser?.userId ?? normalizeUserId(requestedUserId);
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
      const user = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!user) {
        return res.status(404).json({ message: "User not found" });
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
          city: typeof req.body?.city === "string" ? req.body.city : "Oslo, Norway",
          notificationsOn: typeof notificationsOn === "boolean" ? notificationsOn : nextNotifications.Push,
          notifications: nextNotifications,
          profileVisibility: normalizeProfileVisibility(req.body?.profileVisibility),
          ageRange: typeof req.body?.ageRange === "string" ? req.body.ageRange : "24-34",
          distance: typeof req.body?.distance === "string" ? req.body.distance : "50 km",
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

      return res.json({ data: dbSettingsToPreference(settings) });
    } catch (error) {
      console.warn("[database] Settings preference update failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not update settings preferences" });
    }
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
        distance: "50 km",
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
      preference.notifications = { "Online status": true, ...preference.notifications, ...req.body.notifications };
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
  const store = getDemoStore();
  const city = typeof req.query.city === "string" ? req.query.city : "Oslo";
  const country = typeof req.query.country === "string" ? req.query.country : "Norway";

  const dbHome = await withDatabase(async (db) => {
    const [services, events, posts, questions] = await Promise.all([
      db.service.findMany({
        where: { status: "PUBLISHED" },
        include: { reviews: true },
        orderBy: { createdAt: "desc" },
        take: 30
      }),
      db.event.findMany({
        where: { status: "PUBLISHED" },
        include: { _count: { select: { attendees: true } } },
        orderBy: { startsAt: "asc" },
        take: 30
      }),
      db.post.findMany({
        where: { status: "PUBLISHED" },
        include: {
          author: { include: { profile: true, settings: true } },
          _count: { select: { comments: true, likes: true } }
        },
        orderBy: { createdAt: "desc" },
        take: 50
      }),
      db.question.findMany({
        where: { status: "PUBLISHED" },
        include: { _count: { select: { answers: true } } },
        orderBy: { createdAt: "desc" },
        take: 30
      })
    ]);

    const dbServices = services.map(dbServiceToShared);
    const dbEvents = events.map(dbEventToShared);
    const dbFeed = posts.map((post) => ({
      ...dbPostToShared(post),
      author: post.author ? dbUserToSharedProfile(post.author) : undefined
    }));
    const dbQuestions = questions.map(dbQuestionToShared);
    const sortedQuestions = sortQuestionsByRelevance(dbQuestions.length ? dbQuestions : store.questions, city);
    const nearYouQuestion = enrichQuestion(sortedQuestions.find((item) => item.city === city) ?? sortedQuestions[0]);

    return {
      nearYouQuestion,
      recommendedServices: sortServicesByRelevance(dbServices.length ? dbServices : store.services, city).slice(0, 6),
      upcomingEvents: sortEventsByRelevance(dbEvents.length ? dbEvents : store.events, city).slice(0, 6),
      communityFeed: sortFeedByRelevance(dbFeed.length ? dbFeed : store.feedPosts.map(enrichFeedPost), city, country).slice(0, 8)
    };
  });

  if (dbHome) {
    return res.json({ data: dbHome });
  }

  const recommendedServices = sortServicesByRelevance(store.services, city).slice(0, 6);
  const upcomingEvents = sortEventsByRelevance(store.events, city).slice(0, 6);
  const communityFeed = sortFeedByRelevance(store.feedPosts, city, country).map(enrichFeedPost).slice(0, 8);
  const sortedQuestions = sortQuestionsByRelevance(store.questions, city);
  const nearYouQuestion = enrichQuestion(sortedQuestions.find((item) => item.city === city) ?? sortedQuestions[0]);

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
  const language = req.query.language;
  const city = req.query.city;
  const cityFilter = typeof city === "string" && city.trim().length > 0 ? city.trim() : undefined;
  const languageFilter = typeof language === "string" && language.trim().length > 0 ? language.trim() : undefined;

  const dbProfiles = await withDatabase(async (db) => {
    const users = await db.user.findMany({
      where: {
        role: { not: "ADMIN" },
        id: authUser ? { not: authUser.userId } : undefined,
        profile: cityFilter ? { city: { equals: cityFilter, mode: "insensitive" } } : undefined
      },
      include: { profile: true, settings: true },
      orderBy: { createdAt: "desc" }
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
    store.profiles.filter((profile) => profile.role !== "admin"),
    cityFilter,
    languageFilter
  );

  return res.json({ data: filtered });
});

apiRouter.get("/profiles/:id", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const selfProfileId = authUser?.userId ?? "u1";
  const profileId = normalizeParticipantId(req.params.id);
  const dbProfile = await withDatabase(async (db) => {
    const user = await db.user.findUnique({
      where: { id: profileId },
      include: { profile: true, settings: true }
    });
    return user ? dbUserToSharedProfile(user) : null;
  });

  if (dbProfile) {
    return res.json({ data: toRorkProfile(dbProfile, 0, selfProfileId) });
  }

  const lookupIds = [req.params.id, profileId, profileId.replace(/^u/, ""), req.params.id.replace(/^api-person-/, "").replace(/^u/, "")];
  const profile = getDemoStore().profiles.find((item) => lookupIds.includes(item.id) || lookupIds.includes(item.id.replace(/^u/, "")));
  if (!profile) {
    return res.status(404).json({ message: "Profile not found" });
  }

  return res.json({ data: toRorkProfile(profile, getDemoStore().profiles.findIndex((item) => item.id === profile.id), selfProfileId) });
});

apiRouter.get("/profiles/:id/social", async (req: Request, res: Response) => {
  const profileId = normalizeParticipantId(req.params.id);
  const mode = req.query.mode === "following" ? "following" : "followers";
  const db = getPrisma();

  if (db) {
    try {
      const profileExists = await db.user.findUnique({ where: { id: profileId }, select: { id: true } });
      if (!profileExists) {
        return res.status(404).json({ message: "Profile not found" });
      }

      const follows = await db.profileFollow.findMany({
        where: mode === "followers" ? { followingId: profileId } : { followerId: profileId },
        orderBy: { createdAt: "desc" },
        select: { followerId: true, followingId: true }
      });
      const socialIds = follows.map((follow) => mode === "followers" ? follow.followerId : follow.followingId);
      const users = socialIds.length > 0
        ? await db.user.findMany({
          where: { id: { in: socialIds } },
          include: { profile: true, settings: true }
        })
        : [];
      const usersById = new Map(users.map((user) => [user.id, dbUserToSharedProfile(user)]));
      const profiles = socialIds.map((id) => usersById.get(id)).filter((profile): profile is NonNullable<typeof profile> => Boolean(profile));

      return res.json({ data: profiles });
    } catch (error) {
      console.warn("[database] Profile social lookup failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not load profile social list" });
    }
  }

  const profile = findDemoProfileById(req.params.id);
  if (!profile) {
    return res.status(404).json({ message: "Profile not found" });
  }

  const demoProfiles = getDemoStore().profiles
    .filter((item) => item.role !== "admin" && item.id !== profile.id)
    .slice(0, mode === "followers" ? 18 : 12);
  return res.json({ data: demoProfiles });
});

apiRouter.post("/profiles/:id/follow", async (req: Request, res: Response) => {
  const store = getDemoStore();
  const targetId = normalizeParticipantId(req.params.id);
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Follow actor is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const actorId = authUser?.userId ?? normalizeUserId(requestedUserId);
  const following = req.body?.following;
  if (typeof following !== "boolean") {
    return res.status(400).json({ message: "Follow state is required" });
  }

  const db = getPrisma();

  if (db) {
    try {
      const [target, actor] = await Promise.all([
        db.user.findUnique({ where: { id: targetId }, select: { id: true, displayName: true } }),
        db.user.findUnique({ where: { id: actorId }, select: { id: true, displayName: true } })
      ]);

      if (!target) {
        return res.status(404).json({ message: "Profile not found" });
      }

      if (!actor) {
        return res.status(404).json({ message: "Actor not found" });
      }

      if (following) {
        await db.profileFollow.upsert({
          where: { followerId_followingId: { followerId: actor.id, followingId: target.id } },
          update: {},
          create: { followerId: actor.id, followingId: target.id }
        });
        await db.notification.create({
          data: {
            userId: target.id,
            type: "FOLLOW",
            entityType: "profile",
            entityId: actor.id,
            title: "New follower",
            body: `${actor.displayName} followed you.`
          }
        });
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
      console.warn("[database] Profile follow failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not update follow" });
    }
  }

  const target = findDemoProfileById(req.params.id);
  const actor = findDemoProfileById(actorId);

  if (!target) {
    return res.status(404).json({ message: "Profile not found" });
  }

  if (following) {
    createNotification({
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
  const targetId = normalizeParticipantId(req.params.id);
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Connection actor is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const actorId = authUser?.userId ?? normalizeUserId(requestedUserId);
  const db = getPrisma();

  if (db) {
    try {
      const [target, actor] = await Promise.all([
        db.user.findUnique({ where: { id: targetId }, select: { id: true, displayName: true } }),
        db.user.findUnique({ where: { id: actorId }, select: { id: true, displayName: true } })
      ]);

      if (!target) {
        return res.status(404).json({ message: "Profile not found" });
      }

      if (!actor) {
        return res.status(404).json({ message: "Actor not found" });
      }

      await db.notification.create({
        data: {
          userId: target.id,
          type: "CONNECT",
          entityType: "profile",
          entityId: actor.id,
          title: "Connection started",
          body: `${actor.displayName} connected with you.`
        }
      });
      await db.profileConnection.upsert({
        where: { actorId_targetId: { actorId: actor.id, targetId: target.id } },
        update: {},
        create: { actorId: actor.id, targetId: target.id }
      });

      return res.status(201).json({
        data: {
          profileId: target.id,
          connected: true,
          actorId: actor.id
        }
      });
    } catch (error) {
      console.warn("[database] Profile connect failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not update connection" });
    }
  }

  const target = findDemoProfileById(req.params.id);
  const actor = findDemoProfileById(actorId);

  if (!target) {
    return res.status(404).json({ message: "Profile not found" });
  }

  createNotification({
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

apiRouter.get("/feed", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const viewerId = getOptionalViewerId(req, authUser);

  const dbFeed = await withDatabase(async (db) => {
    const posts = await db.post.findMany({
      where: { status: "PUBLISHED" },
      include: {
        author: { include: { profile: true, settings: true } },
        _count: { select: { comments: true, likes: true } }
      },
      orderBy: { createdAt: "desc" },
      take: 50
    });

    const postIds = posts.map((post) => post.id);
    const [likedPosts, savedPosts] = viewerId && postIds.length > 0
      ? await Promise.all([
        db.postLike.findMany({
          where: { userId: viewerId, postId: { in: postIds } },
          select: { postId: true }
        }),
        db.savedItem.findMany({
          where: { userId: viewerId, entityType: "POST", entityId: { in: postIds } },
          select: { entityId: true }
        })
      ])
      : [[], []];
    const likedPostIds = new Set(likedPosts.map((item) => item.postId));
    const savedPostIds = new Set(savedPosts.map((item) => item.entityId));

    return posts.map((post) => ({
      ...dbPostToShared(post),
      author: post.author ? dbUserToSharedProfile(post.author) : undefined,
      liked: likedPostIds.has(post.id),
      saved: savedPostIds.has(post.id)
    }));
  });

  if (dbFeed) {
    return res.json({ data: dbFeed });
  }

  const store = getDemoStore();
  const feed = store.feedPosts.map((post) => ({
    ...post,
    author: store.profiles.find((profile) => profile.id === post.authorId),
    liked: false,
    saved: viewerId ? store.savedItems.some((item) => item.userId === viewerId && item.entityType === "post" && item.entityId === post.id) : false
  }));

  return res.json({ data: feed });
});

apiRouter.get("/feed/:id", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const viewerId = getOptionalViewerId(req, authUser);

  const dbPost = await withDatabase(async (db) => {
    const post = await db.post.findUnique({
      where: { id: req.params.id },
      include: {
        author: { include: { profile: true, settings: true } },
        _count: { select: { comments: true, likes: true } }
      }
    });

    if (!post) {
      return null;
    }

    const [likedPost, savedPost] = viewerId
      ? await Promise.all([
        db.postLike.findUnique({ where: { postId_userId: { postId: post.id, userId: viewerId } }, select: { id: true } }),
        db.savedItem.findFirst({ where: { userId: viewerId, entityType: "POST", entityId: post.id }, select: { id: true } })
      ])
      : [null, null];

    return {
      ...dbPostToShared(post),
      author: post.author ? dbUserToSharedProfile(post.author) : undefined,
      liked: Boolean(likedPost),
      saved: Boolean(savedPost)
    };
  });

  if (dbPost) {
    return res.json({ data: dbPost });
  }

  const store = getDemoStore();
  const post = store.feedPosts.find((item) => item.id === req.params.id);
  if (!post) {
    return res.status(404).json({ message: "Post not found" });
  }

  return res.json({
    data: {
      ...enrichFeedPost(post),
      liked: false,
      saved: viewerId ? getDemoStore().savedItems.some((item) => item.userId === viewerId && item.entityType === "post" && item.entityId === post.id) : false
    }
  });
});

apiRouter.get("/feed/:id/comments", async (req: Request, res: Response) => {
  const dbComments = await withDatabase(async (db) => {
    const comments = await db.postComment.findMany({
      where: { postId: req.params.id, status: "PUBLISHED" },
      include: { author: { include: { profile: true, settings: true } } },
      orderBy: { createdAt: "desc" }
    });

    return comments.map(dbPostCommentToShared);
  });

  if (dbComments) {
    return res.json({ data: dbComments });
  }

  res.json({
    data: getDemoStore().postComments.filter((item) => item.postId === req.params.id).map(enrichPostComment)
  });
});

apiRouter.post("/feed", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Post author is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const requestUserId = normalizeUserId(requestedUserId);
  const authorId = authUser?.userId ?? requestUserId;
  const caption = trimmedString(req.body?.caption);
  if (!caption) {
    return res.status(400).json({ message: "Post caption is required" });
  }

  const db = getPrisma();

  if (db) {
    try {
      const user = await db.user.findUnique({ where: { id: authorId }, select: { id: true } });
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      const created = await db.post.create({
        data: {
          authorId,
          caption,
          mediaUrl: req.body?.mediaUrl ?? null,
          mediaType: req.body?.type ?? "status",
          city: req.body?.city ?? "Oslo",
          country: req.body?.country ?? "Norway",
          language: req.body?.language ?? "english",
          status: "PUBLISHED"
        }
      });
      return res.status(201).json({ data: dbPostToShared(created) });
    } catch (error) {
      console.warn("[database] Feed post creation failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not create post" });
    }
  }

  const createdPost = mutateDemoStore((store) => {
    const item = {
      id: `p-new-${Date.now()}`,
      authorId,
      caption,
      mediaUrl: req.body?.mediaUrl ?? null,
      type: req.body?.type ?? "status",
      likes: 0,
      comments: 0,
      city: req.body?.city ?? "Oslo",
      country: req.body?.country ?? "Norway",
      language: req.body?.language ?? "english",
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

  res.status(201).json({
    data: createdPost
  });
});

apiRouter.post("/feed/:id/comments", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Comment author is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const authorId = authUser?.userId ?? normalizeUserId(requestedUserId);
  const body = trimmedString(req.body?.body);
  if (!body) {
    return res.status(400).json({ message: "Comment body is required" });
  }

  const db = getPrisma();
  if (db) {
    try {
      const [post, author] = await Promise.all([
        db.post.findUnique({ where: { id: req.params.id }, select: { id: true, authorId: true, caption: true } }),
        db.user.findUnique({ where: { id: authorId }, select: { id: true } })
      ]);

      if (!post) {
        return res.status(404).json({ message: "Post not found" });
      }

      if (!author) {
        return res.status(404).json({ message: "Comment author not found" });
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
        await db.notification.create({
          data: {
            userId: post.authorId,
            type: "COMMENT",
            entityType: "post",
            entityId: post.id,
            title: "New comment",
            body: `${body.slice(0, 72)}${body.length > 72 ? "..." : ""}`
          }
        });
      }

      return res.status(201).json({ data: dbPostCommentToShared(created) });
    } catch (error) {
      console.warn("[database] Feed comment creation failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not create comment" });
    }
  }

  const demoPost = getDemoStore().feedPosts.find((item) => item.id === req.params.id);

  if (!demoPost) {
    return res.status(404).json({ message: "Post not found" });
  }

  const createdComment = mutateDemoStore((store) => {
    const item = {
      id: `pc-new-${Date.now()}`,
      postId: req.params.id,
      authorId,
      body,
      likes: 0,
      createdAt: nowIso(),
      status: "published" as const
    };
    store.postComments.unshift(item);
    let post = store.feedPosts.find((existing) => existing.id === req.params.id);
    if (post) {
      post.comments += 1;
    }
    return item;
  });
  const post = getDemoStore().feedPosts.find((item) => item.id === req.params.id);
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

apiRouter.post("/feed/:postId/comments/:commentId/like", async (req: Request, res: Response) => {
  const liked = req.body?.liked;
  if (typeof liked !== "boolean") {
    return res.status(400).json({ message: "Comment like state is required" });
  }

  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Comment like actor is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const actorId = authUser?.userId ?? normalizeUserId(requestedUserId);
  const db = getPrisma();

  if (db) {
    try {
      const [comment, actor] = await Promise.all([
        db.postComment.findUnique({ where: { id: req.params.commentId }, select: { id: true, postId: true, likes: true } }),
        db.user.findUnique({ where: { id: actorId }, select: { id: true } })
      ]);

      if (!comment || comment.postId !== req.params.postId) {
        return res.status(404).json({ message: "Comment not found" });
      }

      if (!actor) {
        return res.status(404).json({ message: "Comment like actor not found" });
      }

      const nextLikes = Math.max(0, comment.likes + (liked ? 1 : -1));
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
      console.warn("[database] Comment like failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not update comment like" });
    }
  }

  const updatedComment = mutateDemoStore((store) => {
    const comment = store.postComments.find((item) => item.id === req.params.commentId && item.postId === req.params.postId);
    if (!comment) {
      return null;
    }

    comment.likes = liked ? comment.likes + 1 : Math.max(0, comment.likes - 1);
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

  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Like actor is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const userId = authUser?.userId ?? normalizeUserId(requestedUserId);
  const db = getPrisma();

  if (db) {
    try {
      const [post, user] = await Promise.all([
        db.post.findUnique({ where: { id: req.params.id }, select: { id: true, authorId: true, caption: true } }),
        db.user.findUnique({ where: { id: userId }, select: { id: true } })
      ]);

      if (!post) {
        return res.status(404).json({ message: "Post not found" });
      }

      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      if (liked) {
        await db.postLike.upsert({
          where: { postId_userId: { postId: post.id, userId } },
          update: {},
          create: { postId: post.id, userId }
        });

        if (post.authorId !== userId) {
          await db.notification.create({
            data: {
              userId: post.authorId,
              type: "LIKE",
              entityType: "post",
              entityId: post.id,
              title: "Post liked",
              body: `${post.caption.slice(0, 72)}${post.caption.length > 72 ? "..." : ""}`
            }
          });
        }
      } else {
        await db.postLike.deleteMany({ where: { postId: post.id, userId } });
      }

      return res.status(201).json({
        data: {
          postId: req.params.id,
          liked,
          actorId: userId
        }
      });
    } catch (error) {
      console.warn("[database] Feed like failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not update post like" });
    }
  }

  const post = mutateDemoStore((store) => {
    let item = store.feedPosts.find((existing) => existing.id === req.params.id);
    if (item) {
      item.likes = liked ? item.likes + 1 : Math.max(0, item.likes - 1);
    }
    return item;
  });
  if (!post) {
    return res.status(404).json({ message: "Post not found" });
  }
  if (post && liked && post.authorId !== userId) {
    createNotification({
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
      postId: req.params.id,
      liked,
      actorId: userId
    }
  });
});

apiRouter.get("/questions", async (req: Request, res: Response) => {
  const store = getDemoStore();
  const city = req.query.city;
  const language = req.query.language;
  const cityFilter = typeof city === "string" && city.trim().length > 0 ? city.trim() : undefined;
  const languageFilter = typeof language === "string" && language.trim().length > 0 ? language.trim() : undefined;

  const dbQuestions = await withDatabase(async (db) => {
    const questions = await db.question.findMany({
      where: {
        status: "PUBLISHED",
        city: cityFilter ? { equals: cityFilter, mode: "insensitive" } : undefined,
        language: languageFilter ? { equals: languageFilter, mode: "insensitive" } : undefined
      },
      include: {
        author: { include: { profile: true, settings: true } },
        _count: { select: { answers: true } }
      },
      orderBy: { createdAt: "desc" }
    });

    return questions.map((question) => ({
      ...dbQuestionToShared(question),
      author: question.author ? dbUserToSharedProfile(question.author) : undefined
    }));
  });

  if (dbQuestions) {
    return res.json({ data: dbQuestions });
  }

  const filtered = sortQuestionsByRelevance(
    store.questions,
    cityFilter,
    languageFilter
  ).map(enrichQuestion);

  return res.json({ data: filtered });
});

apiRouter.get("/questions/:id", async (req: Request, res: Response) => {
  const dbQuestion = await withDatabase(async (db) => {
    const question = await db.question.findUnique({
      where: { id: req.params.id },
      include: {
        author: { include: { profile: true, settings: true } },
        _count: { select: { answers: true } }
      }
    });
    return question ? { ...dbQuestionToShared(question), author: question.author ? dbUserToSharedProfile(question.author) : undefined } : null;
  });

  if (dbQuestion) {
    return res.json({ data: dbQuestion });
  }

  const question = getDemoStore().questions.find((item) => item.id === req.params.id);
  if (!question) {
    return res.status(404).json({ message: "Question not found" });
  }

  return res.json({ data: enrichQuestion(question) });
});

apiRouter.get("/questions/:id/answers", async (req: Request, res: Response) => {
  const dbAnswers = await withDatabase(async (db) => {
    const answers = await db.answer.findMany({
      where: { questionId: req.params.id, status: "PUBLISHED" },
      orderBy: [{ isBest: "desc" }, { createdAt: "asc" }]
    });
    return answers.map(dbAnswerToShared);
  });

  if (dbAnswers) {
    return res.json({ data: dbAnswers });
  }

  return res.json({
    data: getDemoStore().answers.filter((item) => item.questionId === req.params.id).map(enrichAnswer)
  });
});

apiRouter.post("/questions", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Question author is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const requestUserId = normalizeUserId(requestedUserId);
  const authorId = authUser?.userId ?? requestUserId;
  const title = trimmedString(req.body?.title);
  const body = trimmedString(req.body?.body);
  const city = trimmedString(req.body?.city);
  if (!title || body.length < 10 || !city) {
    return res.status(400).json({ message: "Question title, body and city are required" });
  }

  const db = getPrisma();

  if (db) {
    try {
      const author = await db.user.findUnique({ where: { id: authorId }, select: { id: true } });
      if (!author) {
        return res.status(404).json({ message: "Question author not found" });
      }

      const question = await db.question.create({
        data: {
          authorId,
          title,
          body,
          category: req.body?.category ?? "Community",
          city,
          country: req.body?.country ?? "Norway",
          language: req.body?.language ?? "english",
          isAnonymous: Boolean(req.body?.isAnonymous),
          status: "PUBLISHED"
        },
        include: { _count: { select: { answers: true } } }
      });
      return res.status(201).json({ data: dbQuestionToShared(question) });
    } catch (error) {
      console.warn("[database] Question creation failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not create question" });
    }
  }

  const createdQuestion = mutateDemoStore((store) => {
    const item = {
      id: `q-new-${Date.now()}`,
      authorId,
      title,
      body,
      category: req.body?.category ?? "Community",
      city,
      country: req.body?.country ?? "Norway",
      language: req.body?.language ?? "english",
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

apiRouter.post("/questions/:id/answers", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Answer author is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const authorId = authUser?.userId ?? normalizeUserId(requestedUserId);
  const body = trimmedString(req.body?.body);
  const db = getPrisma();

  if (body.length < 4) {
    return res.status(400).json({ message: "Answer body is required" });
  }

  if (db) {
    try {
      const [question, author] = await Promise.all([
        db.question.findUnique({ where: { id: req.params.id }, select: { id: true, title: true, authorId: true } }),
        db.user.findUnique({ where: { id: authorId }, select: { id: true } })
      ]);

      if (!question) {
        return res.status(404).json({ message: "Question not found" });
      }

      if (!author) {
        return res.status(404).json({ message: "Answer author not found" });
      }

      const answer = await db.answer.create({
        data: {
          questionId: req.params.id,
          authorId,
          body,
          status: "PUBLISHED"
        }
      });

      if (question.authorId !== authorId) {
        await db.notification.create({
          data: {
            userId: question.authorId,
            type: "ANSWER",
            entityType: "question",
            entityId: question.id,
            title: "New answer",
            body: question.title
          }
        });
      }

      return res.status(201).json({ data: dbAnswerToShared(answer) });
    } catch (error) {
      console.warn("[database] Answer create failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not create answer" });
    }
  }

  const createdAnswer = mutateDemoStore((store) => {
    const question = store.questions.find((existing) => existing.id === req.params.id);
    if (!question) {
      return null;
    }

    const item = {
      id: `a-new-${Date.now()}`,
      questionId: req.params.id,
      authorId,
      body,
      likes: 0,
      createdAt: nowIso(),
      status: "published" as const
    };
    store.answers.unshift(item);
    question.answersCount += 1;
    return item;
  });

  if (!createdAnswer) {
    return res.status(404).json({ message: "Question not found" });
  }

  const question = getDemoStore().questions.find((item) => item.id === req.params.id);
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

apiRouter.get("/services", async (req: Request, res: Response) => {
  const city = req.query.city;
  const cityFilter = typeof city === "string" && city.trim().length > 0 ? city.trim() : undefined;
  const dbServices = await withDatabase(async (db) => {
    const services = await db.service.findMany({
      where: {
        status: "PUBLISHED",
        city: cityFilter ? { equals: cityFilter, mode: "insensitive" } : undefined
      },
      include: { reviews: { where: { status: "PUBLISHED" }, select: { rating: true, status: true } } },
      orderBy: { createdAt: "desc" }
    });
    return services.map(dbServiceToShared);
  });

  if (dbServices) {
    return res.json({ data: dbServices, providers: dbServices.map(toRorkServiceProvider) });
  }

  const store = getDemoStore();
  const filtered = sortServicesByRelevance(store.services, cityFilter);
  return res.json({ data: filtered, providers: filtered.map(toRorkServiceProvider) });
});

apiRouter.get("/services/providers", async (_req: Request, res: Response) => {
  const dbProviders = await withDatabase(async (db) => {
    const services = await db.service.findMany({
      where: { status: "PUBLISHED" },
      include: { reviews: { where: { status: "PUBLISHED" }, select: { rating: true, status: true } } },
      orderBy: { createdAt: "desc" }
    });
    return services.map(dbServiceToShared).map(toRorkServiceProvider);
  });

  if (dbProviders) {
    return res.json({ providers: dbProviders });
  }

  const providers = getDemoStore().services.map(toRorkServiceProvider);
  return res.json({ providers });
});

apiRouter.get("/services/providers/:id", async (req: Request, res: Response) => {
  const dbProvider = await withDatabase(async (db) => {
    const legacyProviderName = legacyRorkServiceProviderNamesById.get(req.params.id);
    const service = await db.service.findFirst({
      where: legacyProviderName
        ? { OR: [{ id: req.params.id }, { name: legacyProviderName }] }
        : { id: req.params.id },
      include: { reviews: { where: { status: "PUBLISHED" }, select: { rating: true, status: true } } }
    });
    return service ? toRorkServiceProvider(dbServiceToShared(service)) : null;
  });

  if (dbProvider) {
    return res.json({ provider: dbProvider });
  }

  const service = findDemoServiceByIdOrLegacyProviderId(req.params.id);
  if (!service) {
    return res.status(404).json({ message: "Service provider not found" });
  }

  return res.json({ provider: toRorkServiceProvider(service) });
});

apiRouter.get("/services/categories", (_req: Request, res: Response) => {
  res.json({ categories: getRorkServiceCategories() });
});

apiRouter.post("/services/providers", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Service provider owner is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const requestUserId = normalizeUserId(requestedUserId);
  const businessName = trimmedString(req.body?.businessName);
  const category = trimmedString(req.body?.category);
  const bio = trimmedString(req.body?.bio);
  const location = trimmedString(req.body?.location);
  const subcategories = Array.isArray(req.body?.subcategories)
    ? req.body.subcategories.filter((item: unknown): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
  const rawServicesOffered: Array<{ name: string; price?: string; duration?: string }> = Array.isArray(req.body?.servicesOffered)
    ? req.body.servicesOffered
      .filter((item: unknown): item is { name: string; price?: string; duration?: string } => Boolean(item) && typeof item === "object" && typeof (item as { name?: unknown }).name === "string")
    : [];
  const firstServicePrice = rawServicesOffered.find((item) => typeof item.price === "string" && item.price.trim().length > 0)?.price?.trim();
  const priceIndication = typeof req.body?.priceIndication === "string" && req.body.priceIndication.trim().length > 0
    ? req.body.priceIndication.trim()
    : firstServicePrice ?? "$45 - $120";
  const listingPeriod = req.body?.listingPeriod === "day" || req.body?.listingPeriod === "week" || req.body?.listingPeriod === "month" || req.body?.listingPeriod === "year"
    ? req.body.listingPeriod
    : "week";
  const profileImageUrl = typeof req.body?.profileImageUrl === "string" && req.body.profileImageUrl.trim().length > 0 ? req.body.profileImageUrl.trim() : null;
  const coverImageUrl = typeof req.body?.coverImageUrl === "string" && req.body.coverImageUrl.trim().length > 0 ? req.body.coverImageUrl.trim() : null;
  const galleryImageUrls = Array.isArray(req.body?.galleryImageUrls)
    ? req.body.galleryImageUrls.filter((item: unknown): item is string => typeof item === "string" && item.trim().length > 0).map((item: string) => item.trim())
    : [];
  const tags = Array.isArray(req.body?.tags)
    ? req.body.tags.filter((item: unknown): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
  const servicesOffered = rawServicesOffered
    .map((item: { name: string; price?: string; duration?: string }) => ({
      name: item.name.trim(),
      price: typeof item.price === "string" && item.price.trim().length > 0 ? item.price.trim() : priceIndication,
      duration: typeof item.duration === "string" && item.duration.trim().length > 0 ? item.duration.trim() : undefined
    }))
    .filter((item: { name: string; price: string; duration?: string }) => item.name.length > 0);
  if (!businessName || !category || !bio || !location || subcategories.length === 0 || servicesOffered.length === 0) {
    return res.status(400).json({ message: "Provider name, category, subcategories, location, bio and services are required" });
  }
  const invalidServiceImageUrl = [profileImageUrl, coverImageUrl, ...galleryImageUrls]
    .filter((item): item is string => Boolean(item))
    .find((item) => !isHttpUrl(item));
  if (invalidServiceImageUrl) {
    return res.status(400).json({ message: "Service image URLs must start with http:// or https://" });
  }

  const db = getPrisma();
  const ownerId = authUser?.userId ?? requestUserId;

  if (db) {
    try {
      const owner = await db.user.findUnique({ where: { id: ownerId }, select: { id: true } });
      if (!owner) {
        return res.status(404).json({ message: "User not found" });
      }

      const service = await db.service.create({
        data: {
          ownerId,
          name: businessName,
          category,
          description: bio,
          city: location,
          country: "Norway",
          language: "english",
          profileImageUrl,
          coverImageUrl,
          galleryImageUrls,
          servicesOffered,
          tags,
          subcategories,
          priceIndication,
          listingPeriod,
          isVerified: false,
          status: "PUBLISHED"
        }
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
      console.warn("[database] Service provider creation failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not create service provider" });
    }
  }

  const createdService = mutateDemoStore((store) => {
    const item = {
      id: `s-new-${Date.now()}`,
      ownerId,
      name: businessName,
      category,
      description: bio,
      city: location,
      country: "Norway",
      language: "english" as const,
      rating: 5,
      reviews: 0,
      subcategories,
      priceIndication,
      listingPeriod,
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

apiRouter.get("/services/providers/:id/reviews", (req: Request, res: Response) => {
  void withDatabase(async (db) => {
    const legacyProviderName = legacyRorkServiceProviderNamesById.get(req.params.id);
    const service = legacyProviderName
      ? await db.service.findFirst({ where: { name: legacyProviderName }, select: { id: true } })
      : null;
    const serviceId = service?.id ?? req.params.id;
    const reviews = await db.serviceReview.findMany({
      where: { serviceId, status: "PUBLISHED" },
      include: { author: { include: { profile: true, settings: true } } },
      orderBy: { createdAt: "desc" }
    });
    return reviews.map(dbServiceReviewToShared);
  }).then((dbReviews) => {
    if (dbReviews) {
      return res.json({ reviews: dbReviews });
    }

    const demoService = findDemoServiceByIdOrLegacyProviderId(req.params.id);
    const reviews = getDemoStore().serviceReviews
      .filter((item) => item.serviceId === (demoService?.id ?? req.params.id) && item.status === "published")
      .map(enrichServiceReview);

    return res.json({ reviews });
  });
});

apiRouter.post("/services/providers/:id/reviews", async (req: Request, res: Response) => {
  const rating = Number(req.body?.rating);
  const body = String(req.body?.body ?? "").trim();
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Review author is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const authorId = authUser?.userId ?? normalizeUserId(requestedUserId);

  if (!body || body.length < 4) {
    return res.status(400).json({ message: "Review body must be at least 4 characters" });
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
            ? { OR: [{ id: req.params.id }, { name: legacyProviderName }] }
            : { id: req.params.id },
          select: { id: true, ownerId: true }
        }),
        db.user.findUnique({ where: { id: authorId }, select: { id: true } })
      ]);

      if (!service) {
        return res.status(404).json({ message: "Service provider not found" });
      }

      if (!author) {
        return res.status(404).json({ message: "Review author not found" });
      }

      const review = await db.serviceReview.create({
        data: {
          serviceId: service.id,
          authorId,
          rating: Number.isFinite(rating) ? Math.min(Math.max(Math.round(rating), 1), 5) : 5,
          body,
          status: "PUBLISHED"
        },
        include: { author: { include: { profile: true, settings: true } } }
      });

      if (service.ownerId !== authorId) {
        await db.notification.create({
          data: {
            userId: service.ownerId,
            type: "SERVICE",
            entityType: "service",
            entityId: service.id,
            title: "New service review",
            body: `${body.slice(0, 72)}${body.length > 72 ? "..." : ""}`
          }
        });
      }

      const dbReview = dbServiceReviewToShared(review);
      return res.status(201).json({ review: dbReview });
    } catch (error) {
      console.warn("[database] Service review create failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not create service review" });
    }
  }

  const createdReview = mutateDemoStore((store) => {
    const legacyProviderName = legacyRorkServiceProviderNamesById.get(req.params.id);
    const service = store.services.find((existing) => existing.id === req.params.id)
      ?? (legacyProviderName ? store.services.find((existing) => existing.name === legacyProviderName) : undefined);
    if (!service) {
      return null;
    }

    const item = {
      id: `sr-new-${Date.now()}`,
      serviceId: service.id,
      authorId,
      rating: Number.isFinite(rating) ? Math.min(Math.max(Math.round(rating), 1), 5) : 5,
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

  if (!createdReview) {
    return res.status(404).json({ message: "Service provider not found" });
  }

  const reviewedService = getDemoStore().services.find((service) => service.id === createdReview.serviceId);
  if (reviewedService?.ownerId && reviewedService.ownerId !== createdReview.authorId) {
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

apiRouter.get("/services/:id", async (req: Request, res: Response) => {
  const dbService = await withDatabase(async (db) => {
    const legacyProviderName = legacyRorkServiceProviderNamesById.get(req.params.id);
    const service = await db.service.findFirst({
      where: legacyProviderName
        ? { OR: [{ id: req.params.id }, { name: legacyProviderName }] }
        : { id: req.params.id },
      include: { reviews: { where: { status: "PUBLISHED" }, select: { rating: true, status: true } } }
    });
    return service ? dbServiceToShared(service) : null;
  });

  if (dbService) {
    return res.json({ data: dbService });
  }

  const service = findDemoServiceByIdOrLegacyProviderId(req.params.id);
  if (!service) {
    return res.status(404).json({ message: "Service not found" });
  }

  return res.json({ data: service });
});

apiRouter.post("/services", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Service owner is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const requestUserId = normalizeUserId(requestedUserId);
  const ownerId = authUser?.userId ?? requestUserId;
  const name = trimmedString(req.body?.name);
  const category = trimmedString(req.body?.category);
  const description = trimmedString(req.body?.description);
  const city = trimmedString(req.body?.city);
  if (!name || !category || !description || !city) {
    return res.status(400).json({ message: "Service name, category, description and city are required" });
  }

  const db = getPrisma();

  if (db) {
    try {
      const owner = await db.user.findUnique({ where: { id: ownerId }, select: { id: true } });
      if (!owner) {
        return res.status(404).json({ message: "User not found" });
      }

      const service = await db.service.create({
        data: {
          ownerId,
          name,
          category,
          description,
          city,
          country: req.body?.country ?? "Norway",
          language: req.body?.language ?? "english",
          isVerified: false,
          status: "PUBLISHED"
        }
      });
      return res.status(201).json({ data: dbServiceToShared(service) });
    } catch (error) {
      console.warn("[database] Service creation failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not create service" });
    }
  }

  const createdService = mutateDemoStore((store) => {
    const item = {
      id: `s-new-${Date.now()}`,
      ownerId,
      name,
      category,
      description,
      city,
      country: req.body?.country ?? "Norway",
      language: req.body?.language ?? "english",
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
  const includeHidden = req.query.includeHidden === "true" || req.query.admin === "true";
  if (includeHidden && !requireAdminRequest(req, res)) {
    return;
  }

  const authUser = getRequestUser(req);
  const userId = getOptionalViewerId(req, authUser);
  const dbEvents = await withDatabase(async (db) => {
    const events = await db.event.findMany({
      where: {
        status: includeHidden ? undefined : "PUBLISHED",
        city: cityFilter ? { equals: cityFilter, mode: "insensitive" } : undefined
      },
      include: { _count: { select: { attendees: true } } },
      orderBy: { startsAt: "asc" }
    });
    const rsvpedEventIds = userId
      ? new Set((await db.eventAttendee.findMany({
        where: { userId, eventId: { in: events.map((event) => event.id) } },
        select: { eventId: true }
      })).map((attendee) => attendee.eventId))
      : new Set<string>();
    return events.map((event) => ({ ...dbEventToShared(event), isRsvp: rsvpedEventIds.has(event.id) }));
  });

  if (dbEvents) {
    return res.json({ data: dbEvents, events: dbEvents.map(toRorkEvent) });
  }

  const store = getDemoStore();
  const filtered = sortEventsByRelevance(
    store.events.filter((event) => includeHidden || event.status === "published"),
    cityFilter
  );
  return res.json({ data: filtered, events: filtered.map(toRorkEvent) });
});

apiRouter.patch("/events/:id/rsvp", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "RSVP user is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const requestUserId = normalizeUserId(requestedUserId);
  const isRsvp = req.body?.isRsvp;
  if (typeof isRsvp !== "boolean") {
    return res.status(400).json({ message: "RSVP state is required" });
  }

  const db = getPrisma();

  if (db) {
    const userId = authUser?.userId ?? requestUserId;

    try {
      const [eventExists, userExists] = await Promise.all([
        db.event.findUnique({ where: { id: req.params.id }, select: { id: true } }),
        db.user.findUnique({ where: { id: userId }, select: { id: true } })
      ]);

      if (!eventExists) {
        return res.status(404).json({ message: "Event not found" });
      }

      if (!userExists) {
        return res.status(404).json({ message: "User not found" });
      }

      if (isRsvp) {
        await db.eventAttendee.upsert({
          where: { eventId_userId: { eventId: req.params.id, userId } },
          update: { status: "going" },
          create: { eventId: req.params.id, userId, status: "going" }
        });
      } else {
        await db.eventAttendee.deleteMany({ where: { eventId: req.params.id, userId } });
      }

      const event = await db.event.findUnique({
        where: { id: req.params.id },
        include: { _count: { select: { attendees: true } } }
      });
      if (!event) {
        return res.status(404).json({ message: "Event not found" });
      }

      const dbEvent = dbEventToShared(event);
      return res.json({ event: { ...toRorkEvent(dbEvent), isRsvp } });
    } catch (error) {
      console.warn("[database] Event RSVP failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not update RSVP" });
    }
  }

  const updated = mutateDemoStore((store) => {
    const event = store.events.find((item) => item.id === req.params.id);
    if (!event) return null;
    event.attendees = isRsvp ? event.attendees + 1 : Math.max(0, event.attendees - 1);
    return event;
  });

  if (!updated) {
    return res.status(404).json({ message: "Event not found" });
  }

  return res.json({ event: { ...toRorkEvent(updated), isRsvp } });
});

apiRouter.get("/events/:id", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const userId = getOptionalViewerId(req, authUser);
  const dbEvent = await withDatabase(async (db) => {
    const event = await db.event.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { attendees: true } } }
    });
    if (!event) {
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

  const event = getDemoStore().events.find((item) => item.id === req.params.id);
  if (!event) {
    return res.status(404).json({ message: "Event not found" });
  }

  const payload = toRorkEvent(event);
  return res.json({ data: payload, event: payload });
});

apiRouter.post("/events", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Event organizer is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const requestUserId = normalizeUserId(requestedUserId);
  const organizerId = authUser?.userId ?? requestUserId;
  const title = trimmedString(req.body?.title);
  const description = trimmedString(req.body?.description);
  const city = trimmedString(req.body?.city);
  const coverImageUrl = trimmedString(req.body?.coverImageUrl);
  const startsAt = parseEventStartsAt(req.body?.startsAt);
  if (!title || !description || !city) {
    return res.status(400).json({ message: "Event title, description and city are required" });
  }
  if (!startsAt) {
    return res.status(400).json({ message: "Valid event date and time are required" });
  }
  if (coverImageUrl && !isHttpUrl(coverImageUrl)) {
    return res.status(400).json({ message: "Event cover image URL must start with http:// or https://" });
  }

  const db = getPrisma();

  if (db) {
    try {
      const organizer = await db.user.findUnique({ where: { id: organizerId }, select: { id: true } });
      if (!organizer) {
        return res.status(404).json({ message: "User not found" });
      }

      const event = await db.event.create({
        data: {
          organizerId,
          title,
          description,
          category: req.body?.category ?? "Community",
          city,
          country: req.body?.country ?? "Norway",
          language: req.body?.language ?? "english",
          coverImageUrl: coverImageUrl || null,
          startsAt,
          status: "PUBLISHED"
        },
        include: { _count: { select: { attendees: true } } }
      });
      const sharedEvent = dbEventToShared(event);
      return res.status(201).json({ data: sharedEvent, event: toRorkEvent(sharedEvent) });
    } catch (error) {
      console.warn("[database] Event creation failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not create event" });
    }
  }

  const createdEvent = mutateDemoStore((store) => {
    const item = {
      id: `e-new-${Date.now()}`,
      organizerId,
      title,
      description,
      category: req.body?.category ?? "Community",
      city,
      country: req.body?.country ?? "Norway",
      language: req.body?.language ?? "english",
      dateLabel: formatEventDateLabel(startsAt),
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
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.query.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Saved item user is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const userId = authUser?.userId ?? normalizeUserId(requestedUserId);

  const dbSaved = await withDatabase(async (db) => {
    const items = await db.savedItem.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" }
    });

    const idsByType = items.reduce((acc, item) => {
      acc[item.entityType].push(item.entityType === "PROFILE" ? normalizeParticipantId(item.entityId) : item.entityId);
      return acc;
    }, {
      POST: [] as string[],
      QUESTION: [] as string[],
      SERVICE: [] as string[],
      EVENT: [] as string[],
      PROFILE: [] as string[]
    });

    const [posts, questions, services, events, profileUsers] = await Promise.all([
      db.post.findMany({ where: { id: { in: idsByType.POST } }, select: { id: true, caption: true } }),
      db.question.findMany({ where: { id: { in: idsByType.QUESTION } }, select: { id: true, title: true } }),
      db.service.findMany({ where: { id: { in: idsByType.SERVICE } }, select: { id: true, name: true } }),
      db.event.findMany({ where: { id: { in: idsByType.EVENT } }, select: { id: true, title: true } }),
      db.user.findMany({ where: { id: { in: idsByType.PROFILE } }, include: { profile: true, settings: true } })
    ]);

    const postById = new Map(posts.map((item) => [item.id, item]));
    const questionById = new Map(questions.map((item) => [item.id, item]));
    const serviceById = new Map(services.map((item) => [item.id, item]));
    const eventById = new Map(events.map((item) => [item.id, item]));
    const profileUserById = new Map(profileUsers.map((item) => [item.id, item]));

    const itemsWithPreviews = items.map((item) => {
      const sharedItem = dbSavedItemToShared(item);
      if (item.entityType === "POST") {
        const post = postById.get(item.entityId);
        return post ? { ...sharedItem, entityTitle: post.caption ?? "Post", entityMeta: "Post", route: "/post-detail" } : null;
      }
      if (item.entityType === "QUESTION") {
        const question = questionById.get(item.entityId);
        return question ? { ...sharedItem, entityTitle: question.title ?? "Question", entityMeta: "Question", route: "/question-detail" } : null;
      }
      if (item.entityType === "SERVICE") {
        const service = serviceById.get(item.entityId);
        return service ? { ...sharedItem, entityTitle: service.name ?? "Service", entityMeta: "Service", route: "/service-profile" } : null;
      }
      if (item.entityType === "EVENT") {
        const event = eventById.get(item.entityId);
        return event ? { ...sharedItem, entityTitle: event.title ?? "Event", entityMeta: "Event", route: "/event-detail" } : null;
      }
      if (item.entityType === "PROFILE") {
        const profileUser = profileUserById.get(normalizeParticipantId(item.entityId));
        if (!profileUser) return null;
        const profile = dbUserToSharedProfile(profileUser);
        return { ...sharedItem, entityTitle: profile.name, entityMeta: "Person", entityAvatar: profile.avatar, route: "/user-profile" };
      }

      return sharedItem;
    });

    const orphanIds = itemsWithPreviews
      .map((item, index) => item ? null : items[index]?.id)
      .filter((id): id is string => Boolean(id));

    if (orphanIds.length > 0) {
      await db.savedItem.deleteMany({ where: { id: { in: orphanIds } } });
    }

    return dedupeSavedItems(itemsWithPreviews.filter((item): item is NonNullable<typeof item> => Boolean(item)));
  });

  if (dbSaved) {
    return res.json({ data: dbSaved });
  }

  return res.json({
    data: dedupeSavedItems(getDemoStore().savedItems
      .filter((item) => item.userId === userId)
      .filter((item) => demoEntityExists(item.entityType, item.entityId))
      .map((item) => ({
        ...item,
        ...resolveEntityPreview(item.entityType, item.entityId)
      })))
  });
});

apiRouter.post("/saved", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Saved item user is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const userId = authUser?.userId ?? normalizeUserId(requestedUserId);
  const entityType = trimmedString(req.body?.entityType).toLowerCase();
  const entityId = trimmedString(req.body?.entityId);
  if (!entityType || !entityId) {
    return res.status(400).json({ message: "Saved item type and target are required" });
  }

  const dbType = toDbSavedItemType(entityType);

  if (!dbType) {
    return res.status(400).json({ message: "Unsupported saved item type" });
  }
  const savedEntityType = entityType === "profile" ? "person" : entityType as "post" | "question" | "service" | "event" | "person";

  const db = getPrisma();
  if (db) {
    try {
      let savedEntityId = entityId;
      let serviceTargetExists = 0;
      if (dbType === "SERVICE") {
        const legacyProviderName = legacyRorkServiceProviderNamesById.get(entityId);
        const serviceTarget = await db.service.findFirst({
          where: legacyProviderName
            ? { OR: [{ id: entityId }, { name: legacyProviderName }] }
            : { id: entityId },
          select: { id: true }
        });
        if (serviceTarget) {
          savedEntityId = serviceTarget.id;
          serviceTargetExists = 1;
        }
      }

      const [user, existingItems] = await Promise.all([
        db.user.findUnique({ where: { id: userId }, select: { id: true } }),
        db.savedItem.findMany({ where: { userId, entityType: dbType, entityId: savedEntityId }, orderBy: { createdAt: "desc" } })
      ]);

      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      const existing = existingItems[0];
      if (existing) {
        await db.savedItem.deleteMany({ where: { id: { in: existingItems.map((item) => item.id) } } });
        return res.status(200).json({
          data: {
            ...dbSavedItemToShared(existing),
            removed: true
          }
        });
      }

      const entityExists = dbType === "POST"
        ? await db.post.count({ where: { id: entityId } })
        : dbType === "QUESTION"
          ? await db.question.count({ where: { id: entityId } })
          : dbType === "SERVICE"
            ? serviceTargetExists
            : dbType === "EVENT"
              ? await db.event.count({ where: { id: entityId } })
              : await db.user.count({ where: { id: normalizeParticipantId(entityId) } });

      if (!entityExists) {
        return res.status(404).json({ message: "Saved item target not found" });
      }

      const created = await db.savedItem.create({
        data: { userId, entityType: dbType, entityId: savedEntityId }
      });

      return res.status(201).json({ data: dbSavedItemToShared(created) });
    } catch (error) {
      console.warn("[database] Saved item update failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not update saved item" });
    }
  }

  const result = mutateDemoStore((store) => {
    const existingItems = store.savedItems.filter((item) => item.userId === userId && item.entityType === entityType && item.entityId === entityId);
    const existing = existingItems[0];

    if (existing) {
      store.savedItems = store.savedItems.filter((item) => !(item.userId === userId && item.entityType === entityType && item.entityId === entityId));
      return {
        statusCode: 200,
        data: {
          ...existing,
          removed: true
        }
      };
    }

    if (!demoEntityExists(entityType, entityId)) {
      return {
        statusCode: 404,
        data: null
      };
    }

    const createdSavedItem = {
      id: `saved-new-${Date.now()}`,
      userId,
      entityType: savedEntityType,
      entityId,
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
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.query.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Notification user is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const userId = authUser?.userId ?? normalizeUserId(requestedUserId);

  const dbNotifications = await withDatabase(async (db) => {
    const notifications = await db.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" }
    });
    return Promise.all(
      notifications.map(async (notification) => ({
        ...dbNotificationToShared(notification),
        ...(await resolveDbEntityPreview(db, notification.entityType, notification.entityId))
      }))
    );
  });

  if (dbNotifications) {
    return res.json({ data: dbNotifications });
  }

  return res.json({
    data: getDemoStore().notifications
      .filter((item) => item.userId === userId)
      .map((item) => ({
        ...item,
        ...resolveEntityPreview(item.entityType, item.entityId)
      }))
  });
});

apiRouter.post("/notifications/read", async (req: Request, res: Response) => {
  const authUser = getRequestUser(req);
  const requestedUserId = trimmedString(req.body?.userId);
  if (!authUser && !requestedUserId) {
    return res.status(400).json({ message: "Notification user is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const userId = authUser?.userId ?? normalizeUserId(requestedUserId);
  const notificationId = typeof req.body?.notificationId === "string" ? req.body.notificationId : null;
  const db = getPrisma();

  if (db) {
    try {
      const user = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!user) {
        return res.status(404).json({ message: "User not found" });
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
        orderBy: { createdAt: "desc" }
      });
      return res.json({
        data: await Promise.all(
          notifications.map(async (notification) => ({
            ...dbNotificationToShared(notification),
            ...(await resolveDbEntityPreview(db, notification.entityType, notification.entityId))
          }))
        )
      });
    } catch (error) {
      console.warn("[database] Notification read update failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not update notifications" });
    }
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
  const authUser = getRequestUser(req);
  const requestedReporterId = trimmedString(req.body?.reporterId);
  if (!authUser && !requestedReporterId) {
    return res.status(400).json({ message: "Report reporter is required" });
  }
  if (rejectUnauthenticatedProduction(authUser, res)) {
    return;
  }

  const reporterId = normalizeUserId(requestedReporterId);
  const requestReporterId = authUser?.userId ?? reporterId;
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

  const db = getPrisma();
  if (db) {
    try {
      const reporter = await db.user.findUnique({ where: { id: requestReporterId }, select: { id: true } });
      if (!reporter) {
        return res.status(404).json({ message: "Reporter not found" });
      }

      const normalizedEntityId = entityType === "profile" ? normalizeParticipantId(entityId) : entityId;
      let reportEntityId = normalizedEntityId;
      let targetExists = 0;

      if (entityType === "service") {
        const legacyProviderName = legacyRorkServiceProviderNamesById.get(entityId);
        const serviceTarget = await db.service.findFirst({
          where: legacyProviderName
            ? { OR: [{ id: normalizedEntityId }, { name: legacyProviderName }] }
            : { id: normalizedEntityId },
          select: { id: true }
        });
        if (serviceTarget) {
          reportEntityId = serviceTarget.id;
          targetExists = 1;
        }
      } else {
        targetExists = entityType === "post"
          ? await db.post.count({ where: { id: normalizedEntityId } })
          : entityType === "question"
            ? await db.question.count({ where: { id: normalizedEntityId } })
            : entityType === "event"
              ? await db.event.count({ where: { id: normalizedEntityId } })
              : await db.user.count({ where: { id: normalizedEntityId } });
      }

      const targetExistsInFallbackStore = !targetExists && demoReportTargetExists(entityType, entityId);

      if (!targetExists && !targetExistsInFallbackStore) {
        return res.status(404).json({ message: "Report target not found" });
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
      console.warn("[database] Report create failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not create report" });
    }
  }

  if (!demoReportTargetExists(entityType, entityId)) {
    return res.status(404).json({ message: "Report target not found" });
  }

  const reportEntityType = entityType as "post" | "question" | "service" | "event" | "profile";
  const createdReport = mutateDemoStore((store) => {
    const item = {
      id: `r-new-${Date.now()}`,
      reporterId: requestReporterId,
      entityType: reportEntityType,
      entityId: entityType === "profile" ? normalizeParticipantId(entityId) : entityId,
      reason,
      status: "open" as const
    };
    store.reports.unshift(item);
    return item;
  });

  res.status(201).json({ data: createdReport });
});

apiRouter.get("/reports", async (req: Request, res: Response) => {
  if (!requireAdminRequest(req, res)) {
    return;
  }

  const dbReports = await withDatabase((db) => db.report.findMany({ orderBy: { createdAt: "desc" } }));

  if (dbReports) {
    return res.json({ data: dbReports });
  }

  return res.json({ data: getDemoStore().reports });
});

apiRouter.patch("/admin/users/:id", async (req: Request, res: Response) => {
  const adminUser = requireAdminRequest(req, res);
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

      if (action === "verify" || action === "suspend") {
        const updated = await db.user.update({
          where: { id: existing.id },
          data: {
            settings: action === "suspend" ? {
              upsert: {
                create: {
                  preferredLanguage: "English",
                  secondaryLanguages: [],
                  profileVisibility: "none"
                },
                update: { profileVisibility: "none" }
              }
            } : undefined,
            profile: {
              upsert: {
                create: { isVerified: action === "verify" },
                update: { isVerified: action === "verify" }
              }
            }
          },
          include: { profile: true, settings: true }
        });
        return res.json({ user: toRorkProfile(dbUserToSharedProfile(updated), 0, adminUser.userId) });
      }

      if (action === "role") {
        const role = typeof req.body?.role === "string" ? req.body.role.toUpperCase() : nextDbRole(existing.role);
        const updated = await db.user.update({
          where: { id: existing.id },
          data: {
            role: role === "ADMIN" || role === "BUSINESS" || role === "ORGANIZATION" ? role : "MEMBER"
          },
          include: { profile: true, settings: true }
        });
        return res.json({ user: toRorkProfile(dbUserToSharedProfile(updated), 0, adminUser.userId) });
      }

      return res.json({ user: toRorkProfile(dbUserToSharedProfile(existing), 0, adminUser.userId) });
    } catch (error) {
      console.warn("[database] Admin user update failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not update user" });
    }
  }

  const updated = mutateDemoStore((store) => {
    const profile = store.profiles.find((item) => item.id === requestedUserId || item.id === req.params.id || item.id === `u${req.params.id}`);
    if (!profile) return null;
    if (action === "verify") profile.verified = true;
    if (action === "suspend") profile.verified = false;
    if (action === "role") profile.role = typeof req.body?.role === "string" ? normalizeRole(req.body.role) : nextSharedRole(profile.role);
    return profile;
  });

  if (!updated) {
    return res.status(404).json({ message: "User not found" });
  }

  return res.json({ user: toRorkProfile(updated, 0, adminUser.userId) });
});

apiRouter.patch("/admin/moderation/:id", async (req: Request, res: Response) => {
  if (!requireAdminRequest(req, res)) {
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
      console.warn("[database] Moderation update failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not update moderation item" });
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
  if (!requireAdminRequest(req, res)) {
    return;
  }

  const db = getPrisma();
  const action = typeof req.body?.action === "string" ? req.body.action : "";

  if (action !== "publish" && action !== "hide") {
    return res.status(400).json({ message: "Unsupported admin event action" });
  }

  if (db) {
    try {
      const event = await db.event.findUnique({ where: { id: req.params.id } });
      if (!event) {
        return res.status(404).json({ message: "Event not found" });
      }

      const updated = await db.event.update({
        where: { id: req.params.id },
        data: { status: action === "hide" ? "HIDDEN" : "PUBLISHED" },
        include: { _count: { select: { attendees: true } } }
      });
      return res.json({ event: toRorkEvent(dbEventToShared(updated)) });
    } catch (error) {
      console.warn("[database] Admin event update failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not update event" });
    }
  }

  const updated = mutateDemoStore((store) => {
    const event = store.events.find((item) => item.id === req.params.id);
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
  if (!requireAdminRequest(req, res)) {
    return;
  }

  const db = getPrisma();
  const action = typeof req.body?.action === "string" ? req.body.action : "";

  if (action !== "feature" && action !== "review") {
    return res.status(400).json({ message: "Unsupported admin service action" });
  }

  const adminTag = action === "feature" ? "featured" : "reviewed";

  if (db) {
    try {
      const legacyProviderName = legacyRorkServiceProviderNamesById.get(req.params.id);
      const serviceLookup: Array<{ id?: string; name?: string }> = [{ id: req.params.id }];
      if (legacyProviderName) {
        serviceLookup.push({ name: legacyProviderName });
      }
      const service = await db.service.findFirst({
        where: { OR: serviceLookup },
        include: { reviews: true }
      });
      if (!service) {
        return res.status(404).json({ message: "Service provider not found" });
      }

      const updated = await db.service.update({
        where: { id: service.id },
        data: {
          status: "PUBLISHED",
          tags: withServiceAdminTag(service.tags, adminTag)
        },
        include: { reviews: true }
      });
      return res.json({ provider: toRorkServiceProvider(dbServiceToShared(updated)) });
    } catch (error) {
      console.warn("[database] Admin service update failed", error instanceof Error ? error.message : error);
      return res.status(500).json({ message: "Could not update service provider" });
    }
  }

  const updated = mutateDemoStore((store) => {
    const legacyProviderName = legacyRorkServiceProviderNamesById.get(req.params.id);
    const service = store.services.find((item) => item.id === req.params.id)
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

apiRouter.post("/demo/reset", (_req: Request, res: Response) => {
  if (!requireDevelopmentRequest(res)) {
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

  const text = String(req.body?.text ?? "");
  const flagged = /(hate|violence)/i.test(text);

  res.json({
    data: {
      flagged,
      category: flagged ? "unsafe-language" : "clean",
      confidence: flagged ? 0.93 : 0.04
    }
  });
});

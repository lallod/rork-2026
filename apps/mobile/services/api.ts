import { currentUser, homePayload } from "@/constants/mock-data";
import { clearAuthToken, getAuthToken } from "@/services/auth-token";
import { notifyAuthSessionExpired } from "@/services/auth-session-events";
import { useAppStore } from "@/store/app-store";
import type { AppLanguage, CommunityAnswer, CommunityQuestion, EventItem, FeedPost, HomePayload, InterestTag, PersonCard, PostComment, QuestionCategory, ResolvedAppNotification, ResolvedSavedEntry, ServiceItem, ServiceReview, UserKind, UserProfile } from "@/types";

type ApiEnvelope<T> = {
  data: T;
};

const API_URL = process.env.EXPO_PUBLIC_API_URL;
const API_BASE_URL = API_URL?.replace(/\/$/, "").replace(/\/api$/, "");
const API_TIMEOUT_MS = 12_000;

export type ApiHealth = {
  status: string;
  service: string;
  timestamp: string;
  demoStoreFile?: string;
};

export type DemoSummary = {
  counts: Record<string, number>;
};

export type DemoScenario = "fresh-user" | "busy-community" | "events-heavy" | "services-heavy";

export type PushDeviceSummary = {
  tokenPreview: string;
  platform?: string;
  deviceName?: string;
  updatedAt: string;
};

export function getApiBaseUrl() {
  return API_BASE_URL;
}

function normalizeProfileApiId(profileId: string) {
  return profileId.replace(/^api-person-/, "");
}

const SUPPORTED_LANGUAGES: AppLanguage[] = ["kurmanji", "sorani", "english", "norwegian", "swedish"];

function toSlug(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "item";
}

function normalizeLanguage(value: unknown): AppLanguage {
  const normalized = String(value ?? "english").trim().toLowerCase();
  return SUPPORTED_LANGUAGES.includes(normalized as AppLanguage) ? normalized as AppLanguage : "english";
}

function normalizeLanguages(value: unknown): AppLanguage[] {
  if (!Array.isArray(value)) {
    return currentUser.languages;
  }

  const languages = value.map(normalizeLanguage).filter((language, index, all) => all.indexOf(language) === index);
  return languages.length ? languages : currentUser.languages;
}

function normalizeInterest(value: unknown): InterestTag {
  if (value && typeof value === "object" && "label" in value) {
    const label = String((value as { label?: unknown }).label ?? "Community");
    return { id: String((value as { id?: unknown }).id ?? toSlug(label)), label };
  }

  const label = String(value ?? "Community");
  return { id: toSlug(label), label };
}

function normalizeKind(value: unknown): UserKind {
  if (value === "business" || value === "organization") {
    return value;
  }

  return "member";
}

function fallbackString(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }
  }

  return "";
}

function getLocationParts(value: unknown) {
  if (typeof value !== "string") {
    return { city: undefined, country: undefined };
  }

  const [city, ...countryParts] = value.split(",").map((part) => part.trim()).filter(Boolean);
  return {
    city,
    country: countryParts.join(", ") || undefined
  };
}

export function normalizeUserProfile(profile: unknown, fallback: UserProfile = currentUser): UserProfile {
  const source = (profile && typeof profile === "object" ? profile : {}) as Record<string, unknown>;
  const location = getLocationParts(source.location);
  const city = fallbackString(source.city, location.city, fallback.city);
  const country = fallbackString(source.country, location.country, fallback.country);
  const name = fallbackString(source.name, source.displayName, fallback.name);

  return {
    id: fallbackString(source.id, fallback.id),
    name,
    age: typeof source.age === "number" ? source.age : fallback.age,
    city,
    country,
    origin: fallbackString(source.origin, source.region, fallback.origin),
    bio: fallbackString(source.bio, fallback.bio),
    avatar: fallbackString(source.avatar, source.avatarUrl, fallback.avatar),
    languages: normalizeLanguages(source.languages),
    interests: Array.isArray(source.interests) ? source.interests.map(normalizeInterest) : fallback.interests,
    kind: normalizeKind(source.kind ?? source.role),
    verified: Boolean(source.verified ?? fallback.verified)
  };
}

function normalizeQuestionCategory(value: unknown): QuestionCategory {
  if (value && typeof value === "object" && "label" in value) {
    const label = String((value as { label?: unknown }).label ?? "Community");
    return { id: String((value as { id?: unknown }).id ?? toSlug(label)), label };
  }

  const label = String(value ?? "Community");
  return { id: toSlug(label), label };
}

function formatCreatedAtLabel(value: unknown) {
  const timestamp = new Date(String(value ?? ""));
  if (Number.isNaN(timestamp.getTime())) {
    return "Recently";
  }

  const ageMs = Date.now() - timestamp.getTime();
  const ageHours = Math.max(0, Math.floor(ageMs / (1000 * 60 * 60)));
  if (ageHours < 1) return "Just now";
  if (ageHours < 24) return `${ageHours}h ago`;
  const ageDays = Math.floor(ageHours / 24);
  if (ageDays < 7) return `${ageDays}d ago`;
  return timestamp.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

function getEventDateParts(dateLabel: string) {
  const [day, month] = dateLabel.split(" ");
  return {
    dayLabel: day || "--",
    monthLabel: (month || "NOW").slice(0, 3).toUpperCase()
  };
}

function formatEventDateLabel(startsAt: unknown) {
  const date = new Date(String(startsAt ?? ""));
  if (Number.isNaN(date.getTime())) {
    return "Date pending";
  }

  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "long" });
}

function normalizeQuestion(question: unknown): CommunityQuestion {
  const source = (question && typeof question === "object" ? question : {}) as Record<string, unknown>;
  return {
    id: String(source.id ?? `question-${Date.now()}`),
    author: normalizeUserProfile(source.author, currentUser),
    title: String(source.title ?? "Community question"),
    body: String(source.body ?? ""),
    category: normalizeQuestionCategory(source.category),
    city: String(source.city ?? currentUser.city),
    country: String(source.country ?? currentUser.country),
    createdAtLabel: String(source.createdAtLabel ?? formatCreatedAtLabel(source.createdAt)),
    answersCount: Number(source.answersCount ?? 0),
    isAnonymous: Boolean(source.isAnonymous),
    featured: Boolean(source.featured)
  };
}

function normalizeService(service: unknown): ServiceItem {
  const source = (service && typeof service === "object" ? service : {}) as Record<string, unknown>;
  const location = typeof source.location === "string" ? source.location : "";
  const [locationCity, locationCountry] = location.split(",").map((part) => part.trim());
  const servicesOffered = Array.isArray(source.servicesOffered)
    ? source.servicesOffered
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item))
      .map((item) => ({
        name: String(item.name ?? "Service"),
        price: typeof item.price === "string" ? item.price : undefined,
        duration: typeof item.duration === "string" ? item.duration : undefined
      }))
    : undefined;

  return {
    id: String(source.id ?? `service-${Date.now()}`),
    ownerId: typeof source.ownerId === "string" ? source.ownerId : undefined,
    name: fallbackString(source.name, source.businessName, "Service"),
    description: fallbackString(source.description, source.bio),
    category: fallbackString(source.category, "Community"),
    city: fallbackString(source.city, locationCity, currentUser.city),
    country: fallbackString(source.country, locationCountry, currentUser.country),
    rating: Number(source.rating ?? 0),
    reviews: Number(source.reviews ?? 0),
    verified: Boolean(source.verified),
    profileImage: typeof source.profileImage === "string" ? source.profileImage : typeof source.profileImageUrl === "string" ? source.profileImageUrl : undefined,
    coverImage: typeof source.coverImage === "string" ? source.coverImage : typeof source.coverImageUrl === "string" ? source.coverImageUrl : undefined,
    priceIndication: typeof source.priceIndication === "string" ? source.priceIndication : undefined,
    listingPeriod: source.listingPeriod === "day" || source.listingPeriod === "week" || source.listingPeriod === "month" || source.listingPeriod === "year" ? source.listingPeriod : undefined,
    listingStatus: source.listingStatus === "pending_payment" ? "pending_payment" : source.listingStatus === "active_preview" ? "active_preview" : undefined,
    subcategories: Array.isArray(source.subcategories) ? source.subcategories.filter((item): item is string => typeof item === "string") : undefined,
    tags: Array.isArray(source.tags) ? source.tags.filter((item): item is string => typeof item === "string") : undefined,
    servicesOffered
  };
}

function normalizeServiceReview(review: unknown): ServiceReview {
  const source = (review && typeof review === "object" ? review : {}) as Record<string, unknown>;
  return {
    id: fallbackString(source.id, `service-review-${Date.now()}`),
    serviceId: fallbackString(source.serviceId),
    authorId: fallbackString(source.authorId, currentUser.id),
    author: source.author ? normalizeUserProfile(source.author, currentUser) : undefined,
    rating: Number(source.rating ?? 0),
    body: fallbackString(source.body),
    createdAt: fallbackString(source.createdAt, new Date().toISOString()),
    status: fallbackString(source.status, "published")
  };
}

function normalizeEvent(event: unknown): EventItem {
  const source = (event && typeof event === "object" ? event : {}) as Record<string, unknown>;
  const dateLabel = String(source.dateLabel ?? source.date ?? formatEventDateLabel(source.startsAt));
  const timeLabel = fallbackString(source.timeLabel, source.time);
  return {
    id: String(source.id ?? `event-${Date.now()}`),
    title: String(source.title ?? "Event"),
    description: String(source.description ?? ""),
    city: String(source.city ?? currentUser.city),
    country: String(source.country ?? currentUser.country),
    dateLabel,
    startsAt: typeof source.startsAt === "string" ? source.startsAt : undefined,
    timeLabel: timeLabel || undefined,
    attendees: Number(source.attendees ?? 0),
    coverImage: String(source.coverImage ?? source.coverImageUrl ?? source.cover ?? ""),
    category: String(source.category ?? "Community"),
    isRsvp: Boolean(source.isRsvp),
    ...getEventDateParts(dateLabel)
  };
}

function normalizeFeedPost(post: unknown): FeedPost {
  const source = (post && typeof post === "object" ? post : {}) as Record<string, unknown>;
  const rawType = String(source.type ?? "status");
  return {
    id: String(source.id ?? `post-${Date.now()}`),
    author: normalizeUserProfile(source.author, currentUser),
    media: typeof source.media === "string" ? source.media : typeof source.mediaUrl === "string" ? source.mediaUrl : undefined,
    caption: String(source.caption ?? ""),
    createdAt: String(source.createdAt ?? new Date().toISOString()),
    likes: Number(source.likes ?? 0),
    comments: Number(source.comments ?? 0),
    type: rawType === "video" ? "video" : rawType === "image" ? "image" : "text"
  };
}

export type DemoInspector = {
  feedPosts: Array<{
    id: string;
    caption: string;
    city: string;
    country: string;
    likes: number;
    comments: number;
    createdAt: string;
  }>;
  questions: Array<{
    id: string;
    title: string;
    category: string;
    city: string;
    country: string;
    answersCount: number;
    createdAt: string;
  }>;
  events: Array<{
    id: string;
    title: string;
    category: string;
    city: string;
    country: string;
    attendees: number;
    dateLabel: string;
  }>;
  services: Array<{
    id: string;
    name: string;
    category: string;
    city: string;
    country: string;
    rating: number;
    reviews: number;
    verified: boolean;
  }>;
  notifications: Array<{
    id: string;
    type: string;
    title: string;
    body: string;
    read: boolean;
    createdAt: string;
    entityType?: string;
    entityId?: string;
    entityTitle?: string;
    entityMeta?: string;
    route?: string;
  }>;
  savedItems: Array<{
    id: string;
    entityType: string;
    entityId: string;
    createdAt: string;
    entityTitle?: string;
    entityMeta?: string;
    route?: string;
  }>;
};

async function request<T>(path: string, init?: RequestInit, options?: { unwrapData?: boolean }): Promise<T> {
  if (!API_BASE_URL) {
    throw new Error("Missing API base URL");
  }

  const token = await getAuthToken();
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, API_TIMEOUT_MS);

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {})
      },
      signal: controller.signal
    });
    if (!response.ok) {
      if (response.status === 401 && token) {
        await clearAuthToken();
        notifyAuthSessionExpired();
      }

      let message = `API request failed for ${path}`;
      try {
        const payload = (await response.json()) as { message?: unknown };
        if (typeof payload.message === "string" && payload.message.trim().length > 0) {
          message = payload.message.trim();
        }
      } catch {
        // Keep the generic path-specific error when the API returns an empty body.
      }

      throw new Error(message);
    }

    const json = (await response.json()) as ApiEnvelope<T> | T;
    if (options?.unwrapData !== false && json && typeof json === "object" && "data" in json) {
      return (json as ApiEnvelope<T>).data;
    }

    return json as T;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(`API request timed out for ${path}`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchHomeFromApi(city: string, country: string): Promise<HomePayload> {
  const data = await request<Record<string, unknown>>(
    `/api/home?city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}`
  );

  return {
    ...homePayload,
    nearYouQuestion: data.nearYouQuestion ? normalizeQuestion(data.nearYouQuestion) : homePayload.nearYouQuestion,
    recommendedServices: Array.isArray(data.recommendedServices) ? data.recommendedServices.map(normalizeService) : homePayload.recommendedServices,
    upcomingEvents: Array.isArray(data.upcomingEvents) ? data.upcomingEvents.map(normalizeEvent) : homePayload.upcomingEvents,
    communityFeed: Array.isArray(data.communityFeed) ? data.communityFeed.map(normalizeFeedPost) : homePayload.communityFeed
  };
}

export async function fetchQuestionsFromApi(city: string, language: string): Promise<CommunityQuestion[]> {
  const questions = await request<unknown[]>(`/api/questions?city=${encodeURIComponent(city)}&language=${encodeURIComponent(language)}`);
  return questions.map(normalizeQuestion);
}

export async function fetchQuestionFromApi(questionId: string) {
  return request<any>(`/api/questions/${encodeURIComponent(questionId)}`);
}

export async function fetchServicesFromApi(city: string): Promise<ServiceItem[]> {
  const response = await request<unknown[] | { providers?: unknown[] }>(`/api/services/providers?city=${encodeURIComponent(city)}`);
  const services = Array.isArray(response) ? response : Array.isArray(response.providers) ? response.providers : [];
  return services.map(normalizeService);
}

export async function fetchServiceFromApi(serviceId: string) {
  const response = await request<{ provider: unknown }>(`/api/services/providers/${encodeURIComponent(serviceId)}`);
  return normalizeService(response.provider);
}

export async function fetchServiceReviewsFromApi(serviceId: string): Promise<ServiceReview[]> {
  const response = await request<{ reviews: unknown[] }>(`/api/services/providers/${encodeURIComponent(serviceId)}/reviews`);
  return (Array.isArray(response.reviews) ? response.reviews : []).map(normalizeServiceReview);
}

export async function createServiceReviewInApi(serviceId: string, payload: { rating: number; body: string; userId: string }) {
  const { userId: _userId, ...safePayload } = payload;
  const response = await request<{ review: unknown }>(`/api/services/providers/${encodeURIComponent(serviceId)}/reviews`, {
    method: "POST",
    body: JSON.stringify(safePayload)
  });
  return normalizeServiceReview(response.review);
}

export async function createServiceMessageInApi(payload: {
  recipientId: string;
  text: string;
  sharedServiceId: string;
  sharedServiceName?: string;
  sharedServiceImage?: string;
}) {
  return request<{ messageId: string; data?: unknown }>("/api/messages", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export async function fetchEventsFromApi(city: string): Promise<EventItem[]> {
  const response = await request<unknown[] | { events?: unknown[] }>(`/api/events?city=${encodeURIComponent(city)}`, undefined, { unwrapData: false });
  const events = Array.isArray(response) ? response : Array.isArray(response.events) ? response.events : [];
  return events.map(normalizeEvent);
}

export async function fetchEventFromApi(eventId: string) {
  const response = await request<any>(`/api/events/${encodeURIComponent(eventId)}`);
  return normalizeEvent(response?.event ?? response);
}

export async function toggleEventRsvpInApi(eventId: string, isRsvp: boolean): Promise<EventItem> {
  const response = await request<{ event: unknown }>(`/api/events/${encodeURIComponent(eventId)}/rsvp`, {
    method: "PATCH",
    body: JSON.stringify({ isRsvp })
  });
  return normalizeEvent(response.event);
}

export async function fetchPeopleFromApi(city: string, language: string): Promise<PersonCard[]> {
  const profiles = await request<any[]>(`/api/profiles/discover?city=${encodeURIComponent(city)}&language=${encodeURIComponent(language)}`);
  return profiles.map((profile, index) => ({
    id: `api-person-${profile.id}`,
    profile: normalizeUserProfile({ ...profile, age: profile.age ?? 29 }),
    distanceLabel: index === 0 ? `Nearby in ${profile.city}` : "Recently active",
    sharedReason: profile.languages?.includes(language) ? `Speaks ${language}` : "Shared community interests"
  }));
}

export async function fetchFeedFromApi(city: string, country: string): Promise<FeedPost[]> {
  const feed = await request<unknown[]>("/api/feed");
  void city;
  void country;
  return feed.map(normalizeFeedPost);
}

export async function fetchProfileFromApi(profileId: string) {
  return request<any>(`/api/profiles/${encodeURIComponent(normalizeProfileApiId(profileId))}`);
}

export async function fetchCurrentUserFromApi(): Promise<UserProfile> {
  const payload = await request<{ user: unknown }>("/api/current-user");
  return normalizeUserProfile(payload.user);
}

export async function updateCurrentUserProfileInApi(updates: {
  name?: string;
  bio?: string;
  avatar?: string;
  location?: string;
  interests?: string[];
}): Promise<UserProfile> {
  const payload = await request<{ user: unknown }>("/api/current-user", {
    method: "PATCH",
    body: JSON.stringify(updates)
  });

  return normalizeUserProfile(payload.user);
}

export async function fetchNotificationsFromApi(userId: string) {
  void userId;
  return request<ResolvedAppNotification[]>("/api/notifications");
}

export async function markNotificationsReadInApi(userId: string, notificationId?: string) {
  void userId;
  return request<ResolvedAppNotification[]>("/api/notifications/read", {
    method: "POST",
    body: JSON.stringify({ notificationId })
  });
}

export async function updateNotificationPreferenceInApi(key: string, value: boolean) {
  return request<{ userId: string; notifications: Record<string, boolean> }>("/api/settings/preferences", {
    method: "PATCH",
    body: JSON.stringify({
      notifications: {
        [key]: value
      }
    })
  });
}

export async function listPushDevicesInApi(): Promise<PushDeviceSummary[]> {
  return request<PushDeviceSummary[]>("/api/push/devices");
}

export async function registerPushDeviceInApi(payload: { token: string; platform?: string; deviceName?: string }): Promise<PushDeviceSummary> {
  return request<PushDeviceSummary>("/api/push/devices", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export async function removePushDeviceInApi(token: string): Promise<{ removed: boolean }> {
  return request<{ removed: boolean }>("/api/push/devices/remove", {
    method: "POST",
    body: JSON.stringify({ token })
  });
}

export async function fetchSavedFromApi(userId: string) {
  void userId;
  return request<ResolvedSavedEntry[]>("/api/saved");
}

export async function fetchQuestionAnswersFromApi(questionId: string): Promise<CommunityAnswer[]> {
  return request<any[]>(`/api/questions/${encodeURIComponent(questionId)}/answers`);
}

export async function fetchFeedPostFromApi(postId: string) {
  return request<any>(`/api/feed/${encodeURIComponent(postId)}`);
}

export async function fetchPostCommentsFromApi(postId: string): Promise<PostComment[]> {
  return request<any[]>(`/api/feed/${encodeURIComponent(postId)}/comments`);
}

export async function createQuestionInApi(payload: {
  userId: string;
  title: string;
  body: string;
  category: string;
  city: string;
  country: string;
  language: string;
}) {
  const { userId: _userId, ...safePayload } = payload;
  return request<any>("/api/questions", {
    method: "POST",
    body: JSON.stringify(safePayload)
  });
}

export async function createFeedPostInApi(payload: {
  userId: string;
  caption: string;
  mediaUrl?: string;
  type: "image" | "status";
  city: string;
  country: string;
  language: string;
}) {
  const { userId: _userId, ...safePayload } = payload;
  return request<any>("/api/feed", {
    method: "POST",
    body: JSON.stringify(safePayload)
  });
}

export async function uploadMediaInApi(payload: {
  base64: string;
  mimeType?: string;
}): Promise<{ url: string; mimeType: string; bytes: number }> {
  const response = await request<{ media: { url: string; mimeType: string; bytes: number } }>("/api/media", {
    method: "POST",
    body: JSON.stringify(payload)
  });

  return response.media;
}

export async function createEventInApi(payload: {
  userId: string;
  title: string;
  description: string;
  category: string;
  city: string;
  country: string;
  language: string;
  startsAt: string;
  coverImageUrl?: string;
}) {
  const { userId: _userId, ...safePayload } = payload;
  return request<any>("/api/events", {
    method: "POST",
    body: JSON.stringify(safePayload)
  });
}

export async function createServiceInApi(payload: {
  userId: string;
  name: string;
  serviceName?: string;
  description: string;
  category: string;
  city: string;
  country: string;
  language: string;
  profileImageUrl?: string;
  coverImageUrl?: string;
  priceIndication?: string;
  duration?: string;
  listingPeriod?: "day" | "week" | "month" | "year";
}) {
  const priceIndication = fallbackString(payload.priceIndication, "Contact provider");
  const response = await request<{ provider: unknown }>("/api/services/providers", {
    method: "POST",
    body: JSON.stringify({
      businessName: payload.name,
      category: payload.category,
      subcategories: [payload.category],
      location: `${payload.city}, ${payload.country}`,
      bio: payload.description,
      profileImageUrl: payload.profileImageUrl,
      coverImageUrl: payload.coverImageUrl,
      priceIndication,
      listingPeriod: payload.listingPeriod ?? "week",
      servicesOffered: [
        {
          name: fallbackString(payload.serviceName, payload.name),
          price: priceIndication,
          duration: fallbackString(payload.duration) || undefined
        }
      ],
      tags: [payload.category]
    })
  });

  return normalizeService(response.provider);
}

export async function createAnswerInApi(questionId: string, payload: { body: string; userId: string }) {
  const { userId: _userId, ...safePayload } = payload;
  return request<any>(`/api/questions/${encodeURIComponent(questionId)}/answers`, {
    method: "POST",
    body: JSON.stringify(safePayload)
  });
}

export async function createPostCommentInApi(postId: string, payload: { body: string; userId: string }) {
  const { userId: _userId, ...safePayload } = payload;
  return request<any>(`/api/feed/${encodeURIComponent(postId)}/comments`, {
    method: "POST",
    body: JSON.stringify(safePayload)
  });
}

export async function likePostInApi(postId: string, userId: string, liked: boolean) {
  void userId;
  return request<any>(`/api/feed/${encodeURIComponent(postId)}/like`, {
    method: "POST",
    body: JSON.stringify({ liked })
  });
}

export async function followProfileInApi(profileId: string, userId: string, following: boolean) {
  void userId;
  return request<any>(`/api/profiles/${encodeURIComponent(normalizeProfileApiId(profileId))}/follow`, {
    method: "POST",
    body: JSON.stringify({ following })
  });
}

export async function connectProfileInApi(profileId: string, userId: string, connected = true) {
  void userId;
  return request<any>(`/api/profiles/${encodeURIComponent(normalizeProfileApiId(profileId))}/connect`, {
    method: "POST",
    body: JSON.stringify({ connected })
  });
}

export async function saveItemInApi(payload: { userId: string; entityType: string; entityId: string }): Promise<{
  id: string;
  userId?: string;
  entityType: string;
  entityId: string;
  createdAt?: string;
  removed?: boolean;
}> {
  const { userId: _userId, ...safePayload } = payload;
  return request<{
    id: string;
    userId?: string;
    entityType: string;
    entityId: string;
    createdAt?: string;
    removed?: boolean;
  }>("/api/saved", {
    method: "POST",
    body: JSON.stringify(safePayload)
  });
}

export async function createReportInApi(payload: { reporterId: string; entityType: string; entityId: string; reason: string }) {
  const { reporterId: _reporterId, ...safePayload } = payload;
  return request<any>("/api/reports", {
    method: "POST",
    body: JSON.stringify(safePayload)
  });
}

export async function resetDemoDataInApi() {
  return request<{ reset: boolean; counts: Record<string, number> }>("/api/demo/reset", {
    method: "POST"
  });
}

export async function fetchApiHealth() {
  if (!API_BASE_URL) {
    throw new Error("Missing API base URL");
  }

  const response = await fetch(`${API_BASE_URL}/api/health`);
  if (!response.ok) {
    throw new Error("API health request failed");
  }

  return (await response.json()) as ApiHealth;
}

export function hasConfiguredApi() {
  return Boolean(API_BASE_URL);
}

export async function fetchDemoSummaryInApi() {
  return request<DemoSummary>("/api/demo/summary");
}

export async function fetchDemoInspectorInApi() {
  return request<DemoInspector>("/api/demo/inspector");
}

export async function applyDemoPresetInApi(scenario: DemoScenario) {
  return request<{ scenario: DemoScenario; counts: Record<string, number> }>("/api/demo/preset", {
    method: "POST",
    body: JSON.stringify({ scenario })
  });
}

export function getCurrentFilters() {
  const state = useAppStore.getState();
  return {
    city: state.city,
    country: state.country,
    language: state.language
  };
}

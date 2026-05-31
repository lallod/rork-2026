import { currentUser, homePayload } from "@/constants/mock-data";
import { clearAuthToken, getAuthToken } from "@/services/auth-token";
import { useAppStore } from "@/store/app-store";
import type { AppLanguage, CommunityAnswer, CommunityQuestion, EventItem, FeedPost, HomePayload, InterestTag, PersonCard, PostComment, QuestionCategory, ResolvedAppNotification, ResolvedSavedEntry, ServiceItem, UserKind, UserProfile } from "@/types";

type ApiEnvelope<T> = {
  data: T;
};

const API_URL = process.env.EXPO_PUBLIC_API_URL;
const API_BASE_URL = API_URL?.replace(/\/$/, "").replace(/\/api$/, "");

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
  const city = String(source.city ?? location.city ?? fallback.city);
  const country = String(source.country ?? location.country ?? fallback.country);
  const name = String(source.name ?? source.displayName ?? fallback.name);

  return {
    id: String(source.id ?? fallback.id),
    name,
    age: typeof source.age === "number" ? source.age : fallback.age,
    city,
    country,
    origin: String(source.origin ?? source.region ?? fallback.origin),
    bio: String(source.bio ?? fallback.bio),
    avatar: String(source.avatar ?? source.avatarUrl ?? fallback.avatar),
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
  return {
    id: String(source.id ?? `service-${Date.now()}`),
    name: String(source.name ?? "Service"),
    description: String(source.description ?? ""),
    category: String(source.category ?? "Community"),
    city: String(source.city ?? currentUser.city),
    country: String(source.country ?? currentUser.country),
    rating: Number(source.rating ?? 0),
    reviews: Number(source.reviews ?? 0),
    verified: Boolean(source.verified)
  };
}

function normalizeEvent(event: unknown): EventItem {
  const source = (event && typeof event === "object" ? event : {}) as Record<string, unknown>;
  const dateLabel = String(source.dateLabel ?? source.date ?? formatEventDateLabel(source.startsAt));
  return {
    id: String(source.id ?? `event-${Date.now()}`),
    title: String(source.title ?? "Event"),
    description: String(source.description ?? ""),
    city: String(source.city ?? currentUser.city),
    country: String(source.country ?? currentUser.country),
    dateLabel,
    attendees: Number(source.attendees ?? 0),
    coverImage: String(source.coverImage ?? source.coverImageUrl ?? source.cover ?? ""),
    category: String(source.category ?? "Community"),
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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (!API_BASE_URL) {
    throw new Error("Missing API base URL");
  }

  const token = await getAuthToken();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {})
    }
  });
  if (!response.ok) {
    if (response.status === 401 && token) {
      await clearAuthToken();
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
  if (json && typeof json === "object" && "data" in json) {
    return (json as ApiEnvelope<T>).data;
  }

  return json as T;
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
  const services = await request<unknown[]>(`/api/services?city=${encodeURIComponent(city)}`);
  return services.map(normalizeService);
}

export async function fetchServiceFromApi(serviceId: string) {
  return request<any>(`/api/services/${encodeURIComponent(serviceId)}`);
}

export async function fetchEventsFromApi(city: string): Promise<EventItem[]> {
  const events = await request<unknown[]>(`/api/events?city=${encodeURIComponent(city)}`);
  return events.map(normalizeEvent);
}

export async function fetchEventFromApi(eventId: string) {
  const response = await request<any>(`/api/events/${encodeURIComponent(eventId)}`);
  return normalizeEvent(response?.event ?? response);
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
  return request<ResolvedAppNotification[]>(`/api/notifications?userId=${encodeURIComponent(userId)}`);
}

export async function markNotificationsReadInApi(userId: string, notificationId?: string) {
  return request<ResolvedAppNotification[]>("/api/notifications/read", {
    method: "POST",
    body: JSON.stringify({ userId, notificationId })
  });
}

export async function fetchSavedFromApi(userId: string) {
  return request<ResolvedSavedEntry[]>(`/api/saved?userId=${encodeURIComponent(userId)}`);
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
  return request<any>("/api/questions", {
    method: "POST",
    body: JSON.stringify(payload)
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
  return request<any>("/api/feed", {
    method: "POST",
    body: JSON.stringify(payload)
  });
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
}) {
  return request<any>("/api/events", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export async function createServiceInApi(payload: {
  userId: string;
  name: string;
  description: string;
  category: string;
  city: string;
  country: string;
  language: string;
}) {
  return request<any>("/api/services", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export async function createAnswerInApi(questionId: string, payload: { body: string; userId: string }) {
  return request<any>(`/api/questions/${encodeURIComponent(questionId)}/answers`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export async function createPostCommentInApi(postId: string, payload: { body: string; userId: string }) {
  return request<any>(`/api/feed/${encodeURIComponent(postId)}/comments`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export async function likePostInApi(postId: string, userId: string, liked: boolean) {
  return request<any>(`/api/feed/${encodeURIComponent(postId)}/like`, {
    method: "POST",
    body: JSON.stringify({ userId, liked })
  });
}

export async function followProfileInApi(profileId: string, userId: string, following: boolean) {
  return request<any>(`/api/profiles/${encodeURIComponent(normalizeProfileApiId(profileId))}/follow`, {
    method: "POST",
    body: JSON.stringify({ userId, following })
  });
}

export async function connectProfileInApi(profileId: string, userId: string) {
  return request<any>(`/api/profiles/${encodeURIComponent(normalizeProfileApiId(profileId))}/connect`, {
    method: "POST",
    body: JSON.stringify({ userId })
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
  return request<{
    id: string;
    userId?: string;
    entityType: string;
    entityId: string;
    createdAt?: string;
    removed?: boolean;
  }>("/api/saved", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export async function createReportInApi(payload: { reporterId: string; entityType: string; entityId: string; reason: string }) {
  return request<any>("/api/reports", {
    method: "POST",
    body: JSON.stringify(payload)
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

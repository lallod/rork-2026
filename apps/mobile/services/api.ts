import { currentUser, homePayload } from "@/constants/mock-data";
import { getAuthToken } from "@/services/auth-token";
import { useAppStore } from "@/store/app-store";
import type { CommunityAnswer, CommunityQuestion, EventItem, FeedPost, HomePayload, PersonCard, PostComment, ResolvedAppNotification, ResolvedSavedEntry, ServiceItem } from "@/types";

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
    throw new Error(`API request failed for ${path}`);
  }

  const json = (await response.json()) as ApiEnvelope<T> | T;
  if (json && typeof json === "object" && "data" in json) {
    return (json as ApiEnvelope<T>).data;
  }

  return json as T;
}

export async function fetchHomeFromApi(city: string, country: string): Promise<HomePayload> {
  const data = await request<Pick<HomePayload, "nearYouQuestion" | "recommendedServices" | "upcomingEvents" | "communityFeed">>(
    `/api/home?city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}`
  );

  return {
    ...homePayload,
    ...data
  };
}

export async function fetchQuestionsFromApi(city: string, language: string): Promise<CommunityQuestion[]> {
  return request<CommunityQuestion[]>(`/api/questions?city=${encodeURIComponent(city)}&language=${encodeURIComponent(language)}`);
}

export async function fetchQuestionFromApi(questionId: string) {
  return request<any>(`/api/questions/${encodeURIComponent(questionId)}`);
}

export async function fetchServicesFromApi(city: string): Promise<ServiceItem[]> {
  return request<ServiceItem[]>(`/api/services?city=${encodeURIComponent(city)}`);
}

export async function fetchServiceFromApi(serviceId: string) {
  return request<any>(`/api/services/${encodeURIComponent(serviceId)}`);
}

export async function fetchEventsFromApi(city: string): Promise<EventItem[]> {
  return request<EventItem[]>(`/api/events?city=${encodeURIComponent(city)}`);
}

export async function fetchEventFromApi(eventId: string) {
  return request<any>(`/api/events/${encodeURIComponent(eventId)}`);
}

export async function fetchPeopleFromApi(city: string, language: string): Promise<PersonCard[]> {
  const profiles = await request<any[]>(`/api/profiles/discover?city=${encodeURIComponent(city)}&language=${encodeURIComponent(language)}`);
  return profiles.map((profile, index) => ({
    id: `api-person-${profile.id}`,
    profile: {
      ...profile,
      age: profile.age ?? 29
    },
    distanceLabel: index === 0 ? `Nearby in ${profile.city}` : "Recently active",
    sharedReason: profile.languages?.includes(language) ? `Speaks ${language}` : "Shared community interests"
  }));
}

export async function fetchProfileFromApi(profileId: string) {
  return request<any>(`/api/profiles/${encodeURIComponent(normalizeProfileApiId(profileId))}`);
}

export async function fetchNotificationsFromApi() {
  return request<ResolvedAppNotification[]>(`/api/notifications?userId=${currentUser.id}`);
}

export async function fetchSavedFromApi() {
  return request<ResolvedSavedEntry[]>(`/api/saved?userId=${currentUser.id}`);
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
  mediaUrl?: string | null;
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

export async function saveItemInApi(payload: { userId: string; entityType: string; entityId: string }) {
  return request<any>("/api/saved", {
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

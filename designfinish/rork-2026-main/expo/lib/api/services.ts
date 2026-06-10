import { apiClient, withApiQuery } from "@/lib/api/client";
import { ProviderAudience, ServiceCategoryId, ServiceProvider } from "@/mocks/services";

export interface ServiceProviderQueryParams {
  city?: string;
  category?: string;
  subcategory?: string;
  query?: string;
  q?: string;
  tag?: string;
  limit?: number;
  offset?: number;
}

export interface LiveServiceCategory {
  id: ServiceCategoryId;
  label: string;
  subcategories: string[];
  audience: ProviderAudience;
}

interface LiveServiceCategoriesResponse {
  categories: LiveServiceCategory[];
}

interface LiveServiceProvidersResponse {
  providers: ServiceProvider[];
}

interface LiveServiceProviderResponse {
  provider: ServiceProvider;
}

export interface LiveServiceReview {
  id: string;
  serviceId: string;
  authorId: string;
  rating: number;
  body: string;
  createdAt: string;
  author?: {
    id: string;
    name: string;
    avatar: string;
  };
}

interface LiveServiceReviewsResponse {
  reviews: LiveServiceReview[];
}

export interface CreateServiceProfilePayload {
  userId?: string;
  businessName: string;
  category: string;
  subcategories: string[];
  location: string;
  bio: string;
  priceIndication: string;
  listingPeriod: "day" | "week" | "month" | "year";
  profileImageUrl?: string;
  coverImageUrl?: string;
  galleryImageUrls?: string[];
  servicesOffered?: { name: string; price: string; duration?: string }[];
  tags?: string[];
}

interface CreateServiceProfileResponse {
  provider: ServiceProvider;
}

export async function fetchLiveServiceCategories(): Promise<LiveServiceCategory[]> {
  const payload = await apiClient.get<LiveServiceCategoriesResponse>("/api/services/categories");
  if (!Array.isArray(payload.categories)) {
    throw new Error("Invalid live service categories payload");
  }

  return payload.categories;
}

export async function fetchLiveServiceProviders(params: ServiceProviderQueryParams = {}): Promise<ServiceProvider[]> {
  const payload = await apiClient.get<LiveServiceProvidersResponse>(withApiQuery("/api/services/providers", params));
  if (!Array.isArray(payload.providers)) {
    throw new Error("Invalid live service providers payload");
  }

  return payload.providers;
}

export async function fetchLiveServiceProvider(providerId: string): Promise<ServiceProvider> {
  const payload = await apiClient.get<LiveServiceProviderResponse>(`/api/services/providers/${encodeURIComponent(providerId)}`);
  if (!payload.provider?.id) {
    throw new Error("Invalid live service provider payload");
  }

  return payload.provider;
}

export async function createLiveServiceProfile(payload: CreateServiceProfilePayload): Promise<ServiceProvider> {
  const { userId: _userId, ...requestPayload } = payload;
  const response = await apiClient.post<CreateServiceProfileResponse>("/api/services/providers", requestPayload);
  if (!response.provider?.id) {
    throw new Error("Invalid created service provider payload");
  }

  return response.provider;
}

export async function fetchLiveServiceReviews(providerId: string): Promise<LiveServiceReview[]> {
  const payload = await apiClient.get<LiveServiceReviewsResponse>(`/api/services/providers/${encodeURIComponent(providerId)}/reviews`);
  if (!Array.isArray(payload.reviews)) {
    throw new Error("Invalid live service reviews payload");
  }

  return payload.reviews;
}

export async function createLiveServiceReview(providerId: string, body: string, rating: number, userId: string): Promise<LiveServiceReview> {
  void userId;
  const payload = await apiClient.post<{ review: LiveServiceReview }>(`/api/services/providers/${encodeURIComponent(providerId)}/reviews`, {
    body,
    rating,
  });

  if (!payload.review?.id) {
    throw new Error("Invalid created service review payload");
  }

  return payload.review;
}

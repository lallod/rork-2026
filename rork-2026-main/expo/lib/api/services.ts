import { apiClient } from "@/lib/api/client";
import { ProviderAudience, ServiceCategoryId, ServiceProvider } from "@/mocks/services";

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

export interface CreateServiceProfilePayload {
  businessName: string;
  category: string;
  subcategories: string[];
  location: string;
  bio: string;
  priceIndication: string;
  listingPeriod: "day" | "week" | "month" | "year";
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

export async function fetchLiveServiceProviders(): Promise<ServiceProvider[]> {
  const payload = await apiClient.get<LiveServiceProvidersResponse>("/api/services/providers");
  if (!Array.isArray(payload.providers)) {
    throw new Error("Invalid live service providers payload");
  }

  return payload.providers;
}

export async function createLiveServiceProfile(payload: CreateServiceProfilePayload): Promise<ServiceProvider> {
  const response = await apiClient.post<CreateServiceProfileResponse>("/api/services/providers", payload);
  if (!response.provider?.id) {
    throw new Error("Invalid created service provider payload");
  }

  return response.provider;
}

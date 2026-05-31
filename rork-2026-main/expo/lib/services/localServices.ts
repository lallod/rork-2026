import AsyncStorage from "@react-native-async-storage/async-storage";
import { serviceCategories, type ProviderAudience, type ServiceCategoryId, type ServiceProvider } from "@/mocks/services";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";

const LOCAL_SERVICE_PROVIDERS_STORAGE_KEY = "kurdlove_local_service_providers";
const SERVICE_CATEGORY_IDS = new Set<ServiceCategoryId>(serviceCategories.map((category) => category.id));
const PROVIDER_AUDIENCES = new Set<ProviderAudience>(["all", "men", "women"]);

function normalizeDedupeText(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function getLocalServiceProviderDedupeKey(provider: ServiceProvider) {
  return [
    provider.ownerId ?? "",
    normalizeDedupeText(provider.businessName),
    normalizeDedupeText(provider.location),
    provider.category,
    normalizeDedupeText(provider.bio),
  ].join("|");
}

function dedupeLocalServiceProviders(providers: ServiceProvider[]) {
  const seenKeys = new Set<string>();
  return providers.filter((provider) => {
    const key = getLocalServiceProviderDedupeKey(provider);
    if (seenKeys.has(key)) {
      return false;
    }
    seenKeys.add(key);
    return true;
  });
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isServiceOffered(value: unknown): value is ServiceProvider["servicesOffered"][number] {
  if (!value || typeof value !== "object") {
    return false;
  }

  const item = value as Partial<ServiceProvider["servicesOffered"][number]>;
  return typeof item.name === "string"
    && typeof item.price === "string"
    && (typeof item.duration === "undefined" || typeof item.duration === "string");
}

function isReviewHighlight(value: unknown): value is NonNullable<ServiceProvider["reviewHighlights"]>[number] {
  if (!value || typeof value !== "object") {
    return false;
  }

  const item = value as Partial<NonNullable<ServiceProvider["reviewHighlights"]>[number]>;
  return typeof item.id === "string"
    && typeof item.author === "string"
    && typeof item.rating === "number"
    && typeof item.body === "string"
    && typeof item.date === "string";
}

function isLocalServiceProvider(value: unknown): value is ServiceProvider {
  if (!value || typeof value !== "object") {
    return false;
  }

  const provider = value as Partial<ServiceProvider>;
  return typeof provider.id === "string"
    && typeof provider.businessName === "string"
    && typeof provider.category === "string"
    && SERVICE_CATEGORY_IDS.has(provider.category as ServiceCategoryId)
    && isStringArray(provider.subcategories)
    && typeof provider.location === "string"
    && typeof provider.bio === "string"
    && typeof provider.profileImage === "string"
    && typeof provider.coverImage === "string"
    && isStringArray(provider.gallery)
    && Array.isArray(provider.servicesOffered)
    && provider.servicesOffered.every(isServiceOffered)
    && typeof provider.priceIndication === "string"
    && typeof provider.rating === "number"
    && typeof provider.reviews === "number"
    && typeof provider.verified === "boolean"
    && isStringArray(provider.tags)
    && typeof provider.audience === "string"
    && PROVIDER_AUDIENCES.has(provider.audience as ProviderAudience)
    && (typeof provider.ownerId === "undefined" || typeof provider.ownerId === "string")
    && (typeof provider.featured === "undefined" || typeof provider.featured === "boolean")
    && (typeof provider.trending === "undefined" || typeof provider.trending === "boolean")
    && (typeof provider.adminReviewed === "undefined" || typeof provider.adminReviewed === "boolean")
    && (typeof provider.reviewHighlights === "undefined" || (Array.isArray(provider.reviewHighlights) && provider.reviewHighlights.every(isReviewHighlight)));
}

async function readLocalServiceProviders(): Promise<ServiceProvider[]> {
  const rawValue = await AsyncStorage.getItem(LOCAL_SERVICE_PROVIDERS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed) && parsed.every(isLocalServiceProvider)) {
      return parsed;
    }
  } catch {
    return [];
  }

  return [];
}

export async function fetchLocalServiceProviders(): Promise<ServiceProvider[]> {
  const providers = await readLocalServiceProviders();
  return dedupeLocalServiceProviders(providers.filter((provider) => !isLocalQaArtifactText(provider.id, provider.businessName, provider.bio)));
}

export async function fetchLocalServiceProvidersForWrite(): Promise<ServiceProvider[]> {
  return readLocalServiceProviders();
}

export async function fetchLocalServiceProvider(providerId: string): Promise<ServiceProvider | undefined> {
  const providers = await readLocalServiceProviders();
  return providers.find((provider) => provider.id === providerId);
}

export async function saveLocalServiceProviders(providers: ServiceProvider[]) {
  await AsyncStorage.setItem(LOCAL_SERVICE_PROVIDERS_STORAGE_KEY, JSON.stringify(providers));
}

export async function prependLocalServiceProvider(provider: ServiceProvider) {
  const providerDedupeKey = getLocalServiceProviderDedupeKey(provider);
  const currentProviders = (await readLocalServiceProviders()).filter((item) => (
    !isLocalQaArtifactText(item.id, item.businessName, item.bio)
    && item.id !== provider.id
    && getLocalServiceProviderDedupeKey(item) !== providerDedupeKey
  ));
  const nextProviders = [
    provider,
    ...currentProviders,
  ];
  await saveLocalServiceProviders(nextProviders);
  return nextProviders;
}

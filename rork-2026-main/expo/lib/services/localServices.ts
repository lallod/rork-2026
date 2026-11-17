import { createPrivateLocalStore, isPrivateLocalId } from "@/lib/storage/privateLocalRecord";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { serviceCategories, type ProviderAudience, type ServiceCategoryId } from "@/constants/serviceCategories";
import type { ServiceProvider } from "@/types/domain";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";

const LOCAL_SERVICE_PROVIDERS_STORAGE_KEY = "kurdlove_local_service_providers";
const SERVICE_CATEGORY_IDS = new Set<ServiceCategoryId>(serviceCategories.map((category) => category.id));
const PROVIDER_AUDIENCES = new Set<ProviderAudience>(["all", "men", "women"]);

function normalizeDedupeText(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function getLocalServiceProviderDedupeKey(provider: ServiceProvider) {
  return JSON.stringify([
    provider.ownerId ?? "",
    normalizeDedupeText(provider.businessName),
    normalizeDedupeText(provider.location),
    provider.category,
    normalizeDedupeText(provider.bio),
  ]);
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
  return isPrivateLocalId(provider.id)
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
    && typeof provider.rating === "number" && Number.isFinite(provider.rating) && provider.rating >= 0 && provider.rating <= 5
    && Number.isSafeInteger(provider.reviews) && (provider.reviews as number) >= 0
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

function assertProviders(value: unknown): asserts value is ServiceProvider[] {
  if (!Array.isArray(value) || !value.every(isLocalServiceProvider)) throw new Error("LOCAL_SERVICE_STORE_INVALID");
  if (new Set(value.map(item => item.id)).size !== value.length) throw new Error("LOCAL_SERVICE_DUPLICATE_ID");
}

const store = createPrivateLocalStore(LOCAL_SERVICE_PROVIDERS_STORAGE_KEY, assertProviders, () => []);

function visibleProviders(providers: ServiceProvider[]) {
  return dedupeLocalServiceProviders(providers.filter((provider) => !isLocalQaArtifactText(provider.id, provider.businessName, provider.bio)));
}

export async function fetchLocalServiceProviders(): Promise<ServiceProvider[]> {
  return store.run(visibleProviders);
}

export async function fetchLocalServiceProvidersForWrite(): Promise<ServiceProvider[]> {
  return store.run(providers => providers);
}

export async function fetchLocalServiceProvider(providerId: string): Promise<ServiceProvider | undefined> {
  return store.run(providers => providers.find((provider) => provider.id === providerId));
}

export async function saveLocalServiceProviders(providers: ServiceProvider[]) {
  const snapshot = store.snapshot(providers);
  await store.run((_providers, save) => save(snapshot));
}

export async function prependLocalServiceProvider(provider: ServiceProvider) {
  const [snapshot] = store.snapshot([provider]);
  if (!isPrivateLocalId(snapshot.ownerId)) throw new Error("LOCAL_SERVICE_OWNER_REQUIRED");
  const identity = (item: ServiceProvider) => JSON.stringify([item.ownerId, item.businessName, item.category,
    item.subcategories, item.location, item.bio, item.profileImage, item.coverImage, item.gallery,
    item.servicesOffered, item.priceIndication, item.audience, item.listingPeriod]);
  return store.run(async (providers, save) => {
    const existing = providers.find(item => item.id === snapshot.id);
    if (existing) {
      if (identity(existing) !== identity(snapshot)) throw new Error("LOCAL_SERVICE_ID_CONFLICT");
      return visibleProviders(providers);
    }
    const next = [snapshot, ...providers];
    await save(next);
    return visibleProviders(next);
  });
}

export async function removeLocalServiceProvider(providerId: string, ownerId?: string) {
  if (!isPrivateLocalId(providerId) || !isPrivateLocalId(ownerId)) throw new Error("LOCAL_SERVICE_DELETE_INVALID");
  return store.run(async (providers, save) => {
    const existing = providers.find(item => item.id === providerId);
    if (!existing) return visibleProviders(providers);
    if (!existing.ownerId || !isSameLiveUserId(existing.ownerId, ownerId)) throw new Error("LOCAL_SERVICE_OWNER_MISMATCH");
    const next = providers.filter(item => item.id !== providerId);
    await save(next);
    return visibleProviders(next);
  });
}

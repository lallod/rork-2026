import { apiClient, withApiQuery } from "@/lib/api/client";
import { confirmPublication, withPublicationAccount, type PublicationAccount } from "./publicationAccount";
import { discoveryPageBounds, fetchVisiblePrefix } from "@/lib/api/discoveryPaging";
import { containsTextFilter } from "@/lib/api/searchFilter";
import { serviceCategories, type ProviderAudience, type ServiceCategoryId } from "@/constants/serviceCategories";
import { isSameLiveUserId } from "@/lib/api/userIds";
import type { ServiceProvider } from "@/types/domain";
import { isSupabaseAuthEnabled, supabase } from "@/lib/supabase/client";
import { fetchSupabaseProfileAvatars } from "@/lib/api/profiles";
import { attachSignedSupabaseMediaUrls, resolvedSupabaseMediaUrl } from "@/lib/supabase/mediaUrls";
import { removeSupabaseService } from "./serviceRemoval";
import { selectServiceListing, serviceListingStatusAt } from "@/lib/services/listingState";
import {
  fetchSyntheticActivities,
  isSyntheticActivityId,
  rawSyntheticActivityId,
  syntheticActivityReadOnlyError,
  type SyntheticActivityRecord,
} from "@/lib/api/syntheticActivity";
import { fetchSyntheticActivityEngagement } from "@/lib/api/syntheticInteractions";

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
  translationSource?: { id: string; serviceId: string; providerId: string; authorId: string };
  rating: number;
  body: string;
  createdAt: string;
  status?: "published" | "pending" | "hidden" | "reported";
  author?: {
    id: string;
    name: string;
    avatar: string;
  };
  isSynthetic?: boolean;
  syntheticDisclosure?: string;
}

type SyntheticServiceActivity = SyntheticActivityRecord & {
  businessName?: string; category?: string; subcategories?: string[]; location?: string; bio?: string;
  profileImage?: string; coverImage?: string; gallery?: string[];
  servicesOffered?: { name: string; price: string; duration?: string }[];
  priceIndication?: string; rating?: number; reviews?: number; tags?: string[]; audience?: ProviderAudience;
};
type SyntheticServiceReviewActivity = SyntheticActivityRecord & { rating?: number; body?: string };

function mapSyntheticService(activity: SyntheticServiceActivity): ServiceProvider {
  return {
    id: activity.id,
    ownerId: activity.actor.id,
    businessName: `AI test · ${activity.businessName ?? "Synthetic test service"}`,
    category: (activity.category ?? "all") as ServiceCategoryId,
    subcategories: Array.isArray(activity.subcategories) ? activity.subcategories : [],
    location: activity.location ?? [activity.actor.city, activity.actor.country].filter(Boolean).join(", "),
    bio: activity.bio ?? "",
    profileImage: activity.profileImage ?? activity.actor.avatar,
    coverImage: activity.coverImage ?? "",
    gallery: Array.isArray(activity.gallery) ? activity.gallery : [],
    servicesOffered: Array.isArray(activity.servicesOffered) ? activity.servicesOffered : [],
    priceIndication: activity.priceIndication ?? "Test only",
    listingStatus: "active",
    rating: Number(activity.rating ?? 0),
    reviews: Number(activity.reviews ?? 0),
    verified: false,
    featured: false,
    trending: false,
    adminReviewed: true,
    tags: Array.isArray(activity.tags) ? activity.tags : ["AI test"],
    audience: activity.audience ?? "all",
    isSynthetic: true,
    syntheticDisclosure: activity.syntheticDisclosure,
  };
}

function mapSyntheticServiceReview(activity: SyntheticServiceReviewActivity, providerId: string): LiveServiceReview {
  return {
    id: activity.id,
    serviceId: providerId,
    authorId: activity.actor.id,
    rating: Number(activity.rating ?? 0),
    body: `AI test · ${activity.body ?? "Synthetic test review"}`,
    createdAt: activity.occurredAt,
    status: "published",
    author: { id: activity.actor.id, name: `${activity.actor.name} · AI test`, avatar: activity.actor.avatar },
    isSynthetic: true,
    syntheticDisclosure: activity.syntheticDisclosure,
  };
}

type SyntheticMemberServiceReview = {
  id: string;
  serviceId: string;
  authorId: string;
  rating: number;
  body: string;
  createdAt: string;
};

function syntheticMemberServiceReviewRows(data: unknown): SyntheticMemberServiceReview[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    const value = row && typeof row === "object" && "review" in row ? (row as { review?: unknown }).review : row;
    if (!value || typeof value !== "object") return [];
    const item = value as Record<string, unknown>;
    if (!item.id || !item.serviceId || !item.authorId || !item.body || !item.createdAt) return [];
    return [{
      id: String(item.id),
      serviceId: String(item.serviceId),
      authorId: String(item.authorId),
      rating: Number(item.rating ?? 0),
      body: String(item.body),
      createdAt: String(item.createdAt),
    }];
  });
}

async function mapSyntheticServicesWithMemberState(activities: SyntheticServiceActivity[]) {
  const rawIds = activities.map((activity) => rawSyntheticActivityId(activity.id)).filter((id): id is string => Boolean(id));
  const [engagementById, statsResult] = await Promise.all([
    fetchSyntheticActivityEngagement(activities.map((activity) => activity.id)),
    rawIds.length > 0
      ? supabase.rpc("beta_synthetic_service_review_stats", { service_activity_ids: rawIds })
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (statsResult.error) throw statsResult.error;
  const statsById = new Map<string, { count: number; average: number }>();
  for (const row of Array.isArray(statsResult.data) ? statsResult.data : []) {
    if (!row || typeof row !== "object") continue;
    const serviceId = String((row as { service_activity_id?: unknown }).service_activity_id ?? "");
    if (!serviceId) continue;
    statsById.set(serviceId, {
      count: Number((row as { review_count?: unknown }).review_count ?? 0),
      average: Number((row as { rating_average?: unknown }).rating_average ?? 0),
    });
  }
  return activities.map((activity) => {
    const provider = mapSyntheticService(activity);
    const stats = statsById.get(rawSyntheticActivityId(activity.id) ?? "");
    const totalReviews = provider.reviews + (stats?.count ?? 0);
    const combinedRating = totalReviews > 0
      ? ((provider.rating * provider.reviews) + ((stats?.average ?? 0) * (stats?.count ?? 0))) / totalReviews
      : 0;
    return {
      ...provider,
      rating: Math.round(combinedRating * 10) / 10,
      reviews: totalReviews,
      saved: Boolean(engagementById.get(activity.id)?.saved),
    };
  });
}

interface LiveServiceReviewsResponse {
  reviews: LiveServiceReview[];
}

export interface CreateServiceContactPayload {
  providerId: string;
  userId: string;
  serviceName?: string;
  message?: string;
}

type ServiceCategoryRow = {
  id: string;
  name: string;
  slug: string | null;
  subcategories: string[] | null;
  audience: ProviderAudience | null;
};

type ServiceCategoryOptionRow = {
  parent_slug: string | null;
  slug: string | null;
  label: string | null;
  audience: string | null;
};

type ServiceProviderRow = {
  id: string;
  owner_id: string | null;
  display_name: string | null;
  business_name: string | null;
  bio: string | null;
  category: string | null;
  subcategories: string[] | null;
  location_label: string | null;
  city: string | null;
  country: string | null;
  price_indication: string | null;
  tags: string[] | null;
  profile_media_asset_id: string | null;
  cover_media_asset_id: string | null;
  status: string;
  approved_at: string | null;
};

type ServiceRow = {
  id: string;
  provider_id: string;
  status: string;
  title: string;
  description: string | null;
  price_label: string | null;
  duration_label: string | null;
  tags: string[] | null;
};

type ServiceListingRow = {
  id?: string;
  provider_id: string;
  listing_period: "day" | "week" | "month" | "year" | string | null;
  status: ServiceProvider["listingStatus"] | null;
  starts_at?: string | null;
  expires_at?: string | null;
  created_at?: string | null;
};

type OfferingRow = {
  id: string;
  provider_id: string;
  service_id: string | null;
  status: string;
  name: string;
  price_label: string | null;
  duration_label: string | null;
};

type GalleryRow = {
  service_id: string;
  media_asset_id: string;
  sort_order: number;
};

type MediaAssetRow = {
  id: string;
  bucket: string | null;
  storage_path: string | null;
  external_url?: string | null;
  signedUrl?: string | null;
};

type ReviewRow = {
  id: string;
  service_id: string;
  reviewer_id: string | null;
  rating: number;
  body: string | null;
  status?: string | null;
  created_at: string;
};

type ProfileLite = {
  user_id: string;
  display_name: string | null;
  status?: string | null;
  profile_completed_at?: string | null;
  completion_score?: number | null;
  is_synthetic_user?: boolean | null;
};

async function requireContactableServiceProvider(providerId: string, account: PublicationAccount) {
  const { data, error } = await account.client
    .from("service_providers")
    .select("id,owner_id,status")
    .eq("id", providerId)
    .is("deleted_at", null)
    .maybeSingle();
  account.assertCurrent();
  if (error) throw error;
  if (!data?.id || data.status !== "approved") {
    throw new Error("Service provider is not available.");
  }
  if (data.owner_id && isSameLiveUserId(data.owner_id, account.userId)) {
    throw new Error("You cannot contact or review your own service.");
  }
  if (!data.owner_id) {
    throw new Error("Service provider is not available.");
  }

  const { data: owner, error: ownerError } = await account.client
    .from("profiles")
    .select("user_id,status,profile_completed_at,completion_score,is_synthetic_user")
    .eq("user_id", data.owner_id)
    .eq("status", "active")
    .not("profile_completed_at", "is", null)
    .gte("completion_score", 70)
    .eq("is_synthetic_user", false)
    .is("deleted_at", null)
    .maybeSingle();
  account.assertCurrent();
  if (ownerError) throw ownerError;
  if (!owner?.user_id) {
    throw new Error("Service provider is not available.");
  }
}

function publicMediaUrl(asset?: MediaAssetRow) {
  return resolvedSupabaseMediaUrl(asset);
}

function categoryAudience(category: string): ProviderAudience {
  return serviceCategories.find((item) => item.id === category)?.audience ?? "all";
}

function normalizeProviderAudience(value?: string | null): ProviderAudience {
  if (value === "men" || value === "women") return value;
  return "all";
}

function isLaunchReadyProviderOwner(profile?: ProfileLite | null) {
  const completionScore = typeof profile?.completion_score === "number" ? profile.completion_score : 0;
  return Boolean(
    profile
    && profile.status === "active"
    && profile.profile_completed_at
    && completionScore >= 70
    && profile.is_synthetic_user !== true
  );
}

async function filterProviderRowsByLaunchReadyOwner(rows: ServiceProviderRow[], viewerId?: string): Promise<ServiceProviderRow[]> {
  const ownerIds = [...new Set(rows.map((row) => row.owner_id).filter(Boolean) as string[])];
  if (!ownerIds.length) return [];

  const { data, error } = await supabase
    .from("profiles")
    .select("user_id,display_name,status,profile_completed_at,completion_score,is_synthetic_user")
    .in("user_id", ownerIds)
    .is("deleted_at", null);
  if (error) throw error;

  const launchReadyOwners = new Set(
    ((data ?? []) as ProfileLite[])
      .filter(isLaunchReadyProviderOwner)
      .map((profile) => profile.user_id),
  );

  return rows.filter((row) => {
    if (!row.owner_id) return false;
    if (viewerId && row.owner_id === viewerId) return true;
    return launchReadyOwners.has(row.owner_id);
  });
}

async function loadMediaAssets(ids: string[], account?: PublicationAccount) {
  account?.assertCurrent();
  const uniqueIds = [...new Set(ids.filter(Boolean))];
  if (uniqueIds.length === 0) return new Map<string, MediaAssetRow>();
  const { data, error } = await (account?.client ?? supabase).from("media_assets").select("id,bucket,storage_path,external_url").in("id", uniqueIds).is("deleted_at", null);
  account?.assertCurrent();
  if (error) throw error;
  const assets = await attachSignedSupabaseMediaUrls((data ?? []) as MediaAssetRow[], account);
  account?.assertCurrent();
  return new Map(assets.map((asset) => [asset.id, asset]));
}

async function mapProviderRows(rows: ServiceProviderRow[], options: { includePendingOwned?: boolean; account?: PublicationAccount } = {}): Promise<ServiceProvider[]> {
  const { account } = options;
  account?.assertCurrent();
  const client = account?.client ?? supabase;
  if (rows.length === 0) return [];

  const providerIds = rows.map((row) => row.id);
  const visibleStatuses = options.includePendingOwned ? ["approved", "pending"] : ["approved"];
  const [{ data: servicesData, error: servicesError }, { data: offeringsData, error: offeringsError }, { data: listingsData, error: listingsError }] = await Promise.all([
    client.from("services").select("id,provider_id,title,description,price_label,duration_label,tags,status").in("provider_id", providerIds).is("deleted_at", null).in("status", visibleStatuses),
    client.from("service_offerings").select("id,provider_id,service_id,name,price_label,duration_label,status").in("provider_id", providerIds).is("deleted_at", null).in("status", visibleStatuses).order("sort_order", { ascending: true }).order("id", { ascending: true }),
    client.from("service_listings").select("id,provider_id,listing_period,status,starts_at,expires_at,created_at").in("provider_id", providerIds).order("created_at", { ascending: false }),
  ]);
  account?.assertCurrent();
  if (servicesError) throw servicesError;
  if (offeringsError) throw offeringsError;
  if (listingsError) throw listingsError;

  const services = (servicesData ?? []) as ServiceRow[];
  const offerings = (offeringsData ?? []) as OfferingRow[];
  const listings = (listingsData ?? []) as ServiceListingRow[];
  const serviceIds = services.map((service) => service.id);
  const [{ data: galleryData, error: galleryError }, { data: reviewsData, error: reviewsError }] = await Promise.all([
    serviceIds.length ? client.from("service_gallery").select("service_id,media_asset_id,sort_order").in("service_id", serviceIds) : Promise.resolve({ data: [] as GalleryRow[], error: null }),
    serviceIds.length ? client.from("service_reviews").select("id,service_id,reviewer_id,rating,body,created_at").in("service_id", serviceIds).is("deleted_at", null).eq("status", "approved") : Promise.resolve({ data: [] as ReviewRow[], error: null }),
  ]);
  account?.assertCurrent();
  if (galleryError) throw galleryError;
  if (reviewsError) throw reviewsError;

  const gallery = (galleryData ?? []) as GalleryRow[];
  const reviews = (reviewsData ?? []) as ReviewRow[];
  const mediaIds = [
    ...rows.flatMap((row) => [row.profile_media_asset_id, row.cover_media_asset_id].filter(Boolean) as string[]),
    ...gallery.map((item) => item.media_asset_id),
  ];
  const mediaMap = await loadMediaAssets(mediaIds, account);
  account?.assertCurrent();

  const servicesByProvider = new Map<string, ServiceRow[]>();
  for (const service of services) {
    const list = servicesByProvider.get(service.provider_id) ?? [];
    list.push(service);
    servicesByProvider.set(service.provider_id, list);
  }

  const offeringsByProvider = new Map<string, OfferingRow[]>();
  for (const offering of offerings) {
    const list = offeringsByProvider.get(offering.provider_id) ?? [];
    list.push(offering);
    offeringsByProvider.set(offering.provider_id, list);
  }

  const galleryByService = new Map<string, GalleryRow[]>();
  for (const item of gallery) {
    const list = galleryByService.get(item.service_id) ?? [];
    list.push(item);
    galleryByService.set(item.service_id, list);
  }

  const reviewsByService = new Map<string, ReviewRow[]>();
  for (const review of reviews) {
    const list = reviewsByService.get(review.service_id) ?? [];
    list.push(review);
    reviewsByService.set(review.service_id, list);
  }

  const listingsByProvider = new Map<string, ServiceListingRow[]>();
  for (const listing of listings) {
    const existing = listingsByProvider.get(listing.provider_id) ?? [];
    existing.push(listing);
    listingsByProvider.set(listing.provider_id, existing);
  }

  return rows.map((row) => {
    const providerServices = servicesByProvider.get(row.id) ?? [];
    const providerOfferings = offeringsByProvider.get(row.id) ?? [];
    const listing = selectServiceListing(listingsByProvider.get(row.id) ?? []);
    const allReviews = providerServices.flatMap((service) => reviewsByService.get(service.id) ?? []);
    const rating = allReviews.length ? allReviews.reduce((sum, review) => sum + Number(review.rating || 0), 0) / allReviews.length : 0;
    const galleryUrls = providerServices
      .flatMap((service) => galleryByService.get(service.id) ?? [])
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((item) => publicMediaUrl(mediaMap.get(item.media_asset_id)))
      .filter(Boolean);
    const category = (row.category || "all") as ServiceCategoryId;

    return {
      id: row.id,
      ownerId: row.owner_id ?? undefined,
      moderationStatus: row.status === "pending" || row.status === "approved" || row.status === "rejected" || row.status === "hidden" ? row.status : undefined,
      translationSource: row.status === "approved" && row.owner_id ? { id: row.id, ownerId: row.owner_id } : undefined,
      businessName: row.business_name || row.display_name || "KurdLove service",
      category,
      subcategories: row.subcategories ?? [],
      location: row.location_label || [row.city, row.country].filter(Boolean).join(", ") || "",
      city: row.city ?? undefined,
      country: row.country ?? undefined,
      bio: row.bio ?? "",
      profileImage: publicMediaUrl(row.profile_media_asset_id ? mediaMap.get(row.profile_media_asset_id) : undefined),
      coverImage: publicMediaUrl(row.cover_media_asset_id ? mediaMap.get(row.cover_media_asset_id) : undefined),
      gallery: galleryUrls,
      servicesOffered: providerOfferings.length
        ? providerOfferings.map((offering) => ({ name: offering.name, price: offering.price_label ?? "", duration: offering.duration_label ?? undefined,
          translationSource: offering.status === "approved"
            ? { kind: "service-offering" as const, id: offering.id, providerId: offering.provider_id, field: "name" as const } : undefined }))
        : providerServices.map((service) => ({ name: service.title, price: service.price_label ?? "", duration: service.duration_label ?? undefined,
          translationSource: service.status === "approved"
            ? { kind: "service" as const, id: service.id, providerId: service.provider_id, field: "title" as const } : undefined })),
      priceIndication: row.price_indication ?? "",
      listingPeriod: listing?.listing_period === "day" || listing?.listing_period === "week" || listing?.listing_period === "month" || listing?.listing_period === "year" ? listing.listing_period : undefined,
      listingStatus: serviceListingStatusAt(listing),
      listingStoredStatus: listing?.status ?? undefined,
      listingStartsAt: listing?.starts_at,
      listingExpiresAt: listing?.expires_at,
      rating: Math.round(rating * 10) / 10,
      reviews: allReviews.length,
      verified: row.status === "approved",
      featured: false,
      trending: false,
      adminReviewed: Boolean(row.approved_at),
      tags: row.tags ?? [],
      audience: categoryAudience(category),
    };
  });
}

async function fetchSupabaseProviders(params: ServiceProviderQueryParams = {}) {
  const { limit, offset } = discoveryPageBounds(params);
  let query = supabase
    .from("service_providers")
    .select("id,owner_id,display_name,business_name,bio,category,subcategories,location_label,city,country,price_indication,tags,profile_media_asset_id,cover_media_asset_id,status,approved_at")
    .eq("status", "approved")
    .is("deleted_at", null)
    .order("approved_at", { ascending: false, nullsFirst: false })
    .order("id", { ascending: true });

  if (params.city) query = query.ilike("city", `%${params.city}%`);
  if (params.category && params.category !== "all") query = query.eq("category", params.category);
  if (params.subcategory) query = query.contains("subcategories", [params.subcategory]);
  if (params.tag) query = query.contains("tags", [params.tag]);
  const search = params.query ?? params.q;
  if (search) query = query.or(containsTextFilter(["business_name", "display_name", "bio", "city"], search));
  query = query.range(offset, offset + limit - 1);

  const { data, error } = await query;
  if (error) throw error;
  const launchReadyRows = await filterProviderRowsByLaunchReadyOwner((data ?? []) as ServiceProviderRow[]);
  const providers = await mapProviderRows(launchReadyRows);
  return { items: providers.filter((provider) => provider.listingStatus === "active"), scanned: (data ?? []).length };
}

export interface CreateServiceProfilePayload {
  userId: string;
  clientActionId?: string;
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
  profileMediaAssetId?: string;
  coverMediaAssetId?: string;
  galleryMediaAssetIds?: string[];
  servicesOffered?: { name: string; price: string; duration?: string }[];
  tags?: string[];
}

interface CreateServiceProfileResponse {
  provider: ServiceProvider;
}

export async function fetchLiveServiceCategories(): Promise<LiveServiceCategory[]> {
  if (isSupabaseAuthEnabled()) {
    const { data: optionData, error: optionError } = await supabase
      .from("service_category_options")
      .select("parent_slug,slug,label,audience")
      .eq("active", true)
      .order("sort_order", { ascending: true })
      .order("label", { ascending: true });
    if (optionError) throw optionError;

    const optionRows = ((optionData ?? []) as ServiceCategoryOptionRow[])
      .map((row) => ({
        parentSlug: row.parent_slug?.trim() || null,
        slug: row.slug?.trim() ?? "",
        label: row.label?.trim() ?? "",
        audience: normalizeProviderAudience(row.audience),
      }))
      .filter((row) => Boolean(row.slug && row.label));
    const childLabelsByParent = new Map<string, string[]>();
    for (const row of optionRows.filter((item) => item.parentSlug)) {
      const parentSlug = row.parentSlug ?? "";
      childLabelsByParent.set(parentSlug, [...(childLabelsByParent.get(parentSlug) ?? []), row.label]);
    }
    const optionCategories = optionRows
      .filter((row) => !row.parentSlug)
      .map((row) => ({
        id: row.slug as ServiceCategoryId,
        label: row.label,
        subcategories: childLabelsByParent.get(row.slug) ?? [],
        audience: row.audience,
      }));

    if (optionCategories.length > 0) {
      return [{ id: "all", label: "All", subcategories: [], audience: "all" }, ...optionCategories];
    }

    const { data, error } = await supabase
      .from("service_categories")
      .select("id,name,slug,subcategories,audience")
      .order("sort_order", { ascending: true });
    if (error) throw error;
    const categories = ((data ?? []) as ServiceCategoryRow[]).map((row) => ({
      id: (row.slug || row.id) as ServiceCategoryId,
      label: row.name,
      subcategories: row.subcategories ?? [],
      audience: normalizeProviderAudience(row.audience),
    }));
    return [{ id: "all", label: "All", subcategories: [], audience: "all" }, ...categories];
  }

  const payload = await apiClient.get<LiveServiceCategoriesResponse>("/api/services/categories");
  if (!Array.isArray(payload.categories)) {
    throw new Error("Invalid live service categories payload");
  }

  return payload.categories;
}

export async function fetchLiveServiceProviders(params: ServiceProviderQueryParams = {}): Promise<ServiceProvider[]> {
  if (isSupabaseAuthEnabled()) {
    const { limit, offset } = discoveryPageBounds(params);
    const liveProviders = await fetchVisiblePrefix(offset + limit, (rawOffset, rawLimit) =>
      fetchSupabaseProviders({ ...params, offset: rawOffset, limit: rawLimit }));
    const activities = await fetchSyntheticActivities<SyntheticServiceActivity>("service", { limit: 500 });
    const search = (params.query ?? params.q ?? "").toLowerCase();
    const syntheticProviders = (await mapSyntheticServicesWithMemberState(activities)).filter((provider) =>
      (!params.city || provider.location.toLowerCase().includes(params.city.toLowerCase()))
      && (!params.category || params.category === "all" || provider.category === params.category)
      && (!params.subcategory || provider.subcategories.includes(params.subcategory))
      && (!params.tag || provider.tags.includes(params.tag))
      && (!search || `${provider.businessName} ${provider.bio} ${provider.location}`.toLowerCase().includes(search))
    );
    return [...liveProviders, ...syntheticProviders].slice(offset, offset + limit);
  }

  const payload = await apiClient.get<LiveServiceProvidersResponse>(withApiQuery("/api/services/providers", params));
  if (!Array.isArray(payload.providers)) {
    throw new Error("Invalid live service providers payload");
  }

  return payload.providers;
}

export async function fetchLiveOwnServiceProviders(userId: string): Promise<ServiceProvider[]> {
  if (isSupabaseAuthEnabled()) {
    return withPublicationAccount(userId, async (account) => {
      const { data, error } = await account.client
        .from("service_providers")
        .select("id,owner_id,display_name,business_name,bio,category,subcategories,location_label,city,country,price_indication,tags,profile_media_asset_id,cover_media_asset_id,status,approved_at")
        .eq("owner_id", account.userId)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(100);
      account.assertCurrent();
      if (error) throw error;
      if (!Array.isArray(data) || data.some((row) => !row || row.owner_id !== account.userId || typeof row.id !== "string" || !row.id)) {
        throw new Error("Could not confirm owned service profiles");
      }
      return mapProviderRows(data as ServiceProviderRow[], { includePendingOwned: true, account });
    });
  }

  const providers = await fetchLiveServiceProviders({ limit: 100 });
  return providers.filter((provider) => provider.ownerId === userId);
}

export async function fetchLiveServiceProvider(providerId: string): Promise<ServiceProvider> {
  if (isSupabaseAuthEnabled()) {
    if (isSyntheticActivityId(providerId)) {
      const [activity] = await fetchSyntheticActivities<SyntheticServiceActivity>("service", { activityId: providerId, limit: 1 });
      if (!activity) throw new Error("AI test service is not available");
      return (await mapSyntheticServicesWithMemberState([activity]))[0] ?? mapSyntheticService(activity);
    }
    const { data: authData } = await supabase.auth.getUser();
    const { data, error } = await supabase
      .from("service_providers")
      .select("id,owner_id,display_name,business_name,bio,category,subcategories,location_label,city,country,price_indication,tags,profile_media_asset_id,cover_media_asset_id,status,approved_at")
      .eq("id", providerId)
      .is("deleted_at", null)
      .single();
    if (error) throw error;
    const row = data as ServiceProviderRow;
    const isOwner = row.owner_id === authData.user?.id;
    if (!isOwner && row.status !== "approved") {
      throw new Error("Service profile is not available");
    }
    const [publicRow] = isOwner ? [row] : await filterProviderRowsByLaunchReadyOwner([row], authData.user?.id);
    if (!publicRow) {
      throw new Error("Service profile is not available");
    }
    const [provider] = await mapProviderRows([publicRow], { includePendingOwned: isOwner });
    if (!provider?.id) throw new Error("Invalid live service provider payload");
    if (!isOwner && provider.listingStatus !== "active") {
      throw new Error("Service profile is not available");
    }
    return provider;
  }

  const payload = await apiClient.get<LiveServiceProviderResponse>(`/api/services/providers/${encodeURIComponent(providerId)}`);
  if (!payload.provider?.id) {
    throw new Error("Invalid live service provider payload");
  }

  return payload.provider;
}

export async function createLiveServiceProfile(payload: CreateServiceProfilePayload): Promise<ServiceProvider> {
  const { userId: _userId, clientActionId: _clientActionId, ...requestPayload } = payload;
  if (isSupabaseAuthEnabled()) {
    const id = payload.clientActionId;
    if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      throw new Error("Invalid service publication attempt");
    }
    return withPublicationAccount(payload.userId, async (account) => {
      const created = await confirmPublication<{ id: string }>({
        id, account,
        insert: async () => {
          const { data: createdRows, error } = await account.client.rpc("create_service_profile_with_offerings", {
            p_client_action_id: id,
            p_business_name: payload.businessName,
            p_bio: payload.bio,
            p_category: payload.category,
            p_subcategories: payload.subcategories,
            p_location: payload.location,
            p_price_indication: payload.priceIndication,
            p_tags: payload.tags ?? [],
            p_profile_media_asset_id: payload.profileMediaAssetId ?? null,
            p_cover_media_asset_id: payload.coverMediaAssetId ?? null,
            p_offerings: payload.servicesOffered ?? [],
            p_gallery_media_asset_ids: payload.galleryMediaAssetIds ?? [],
            p_listing_period: payload.listingPeriod,
          });
          const row = Array.isArray(createdRows) ? createdRows[0] as { provider_id?: string } | undefined : undefined;
          return { data: row?.provider_id ? { id: row.provider_id } : null, error };
        },
        findExisting: () => account.client.from("service_providers").select("id")
          .eq("id", id).eq("owner_id", account.userId).is("deleted_at", null).maybeSingle(),
      });
      account.assertCurrent();

      return {
        id: created.id,
        ownerId: account.userId,
        businessName: payload.businessName,
        category: payload.category as ServiceCategoryId,
        subcategories: payload.subcategories,
        location: payload.location,
        bio: payload.bio,
        profileImage: payload.profileImageUrl ?? "",
        coverImage: payload.coverImageUrl ?? "",
        gallery: payload.galleryImageUrls ?? [],
        servicesOffered: payload.servicesOffered ?? [],
        priceIndication: payload.priceIndication,
        listingPeriod: payload.listingPeriod,
        listingStatus: "pending_payment",
        rating: 0,
        reviews: 0,
        verified: false,
        featured: false,
        trending: false,
        adminReviewed: false,
        tags: payload.tags ?? [],
        audience: "all" as ProviderAudience,
      };
    });
  }

  const response = await apiClient.post<CreateServiceProfileResponse>("/api/services/providers", requestPayload);
  if (!response.provider?.id) {
    throw new Error("Invalid created service provider payload");
  }

  return response.provider;
}

export async function retryLiveServiceProfile(payload: CreateServiceProfilePayload, beforeCreate: () => Promise<void>): Promise<ServiceProvider> {
  const id = payload.clientActionId;
  if (!isSupabaseAuthEnabled() || !id || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error("Invalid service publication attempt");
  }
  return withPublicationAccount(payload.userId, async account => {
    // Resolve an already-created service before opening any retained local photos.
    const { data, error } = await account.client.from("service_providers").select("id,owner_id,deleted_at")
      .eq("id", id).eq("owner_id", account.userId).maybeSingle();
    account.assertCurrent();
    if (error) throw error;
    if (data) {
      if (data.id !== id || data.owner_id !== account.userId || data.deleted_at) throw new Error("Invalid service publication attempt");
      const provider = await fetchLiveServiceProvider(id);
      account.assertCurrent();
      return provider;
    }
    await beforeCreate();
    account.assertCurrent();
    return createLiveServiceProfile(payload);
  });
}

export async function deleteLiveServiceProvider(providerId: string, expectedUserId: string): Promise<void> {
  if (isSyntheticActivityId(providerId)) throw syntheticActivityReadOnlyError();
  if (isSupabaseAuthEnabled()) {
    return removeSupabaseService(providerId, expectedUserId);
  }

  await apiClient.delete(`/api/services/providers/${encodeURIComponent(providerId)}`);
}

export async function fetchLiveServiceReviews(providerId: string): Promise<LiveServiceReview[]> {
  if (isSupabaseAuthEnabled()) {
    if (isSyntheticActivityId(providerId)) {
      const rawProviderId = rawSyntheticActivityId(providerId);
      if (!rawProviderId) return [];
      const [activities, memberReviewsResult] = await Promise.all([
        fetchSyntheticActivities<SyntheticServiceReviewActivity>("service_review", { parentId: providerId, limit: 100 }),
        supabase.rpc("beta_synthetic_service_reviews", {
          service_activity_id_value: rawProviderId,
          result_limit: 100,
        }),
      ]);
      if (memberReviewsResult.error) throw memberReviewsResult.error;
      const memberRows = syntheticMemberServiceReviewRows(memberReviewsResult.data);
      const authorIds = [...new Set(memberRows.map((review) => review.authorId).filter(Boolean))];
      const [{ data: profilesData, error: profilesError }, avatars] = await Promise.all([
        authorIds.length > 0
          ? supabase
            .from("profiles")
            .select("user_id,display_name,status,profile_completed_at,completion_score,is_synthetic_user")
            .in("user_id", authorIds)
            .eq("status", "active")
            .not("profile_completed_at", "is", null)
            .gte("completion_score", 70)
            .eq("is_synthetic_user", false)
            .is("deleted_at", null)
          : Promise.resolve({ data: [] as ProfileLite[], error: null }),
        fetchSupabaseProfileAvatars(authorIds),
      ]);
      if (profilesError) throw profilesError;
      const profileMap = new Map(((profilesData ?? []) as ProfileLite[]).map((profile) => [profile.user_id, profile]));
      const memberReviews = memberRows.flatMap((review): LiveServiceReview[] => {
        const profile = profileMap.get(review.authorId);
        if (!profile) return [];
        return [{
          ...review,
          status: "published",
          author: {
            id: profile.user_id,
            name: profile.display_name ?? "KurdLove member",
            avatar: avatars.get(profile.user_id) ?? "",
          },
        }];
      });
      return [
        ...memberReviews,
        ...activities.map((activity) => mapSyntheticServiceReview(activity, providerId)),
      ].sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
    }
    const { data: servicesData, error: servicesError } = await supabase
      .from("services")
      .select("id")
      .eq("provider_id", providerId)
      .is("deleted_at", null)
      .limit(100);
    if (servicesError) throw servicesError;
    const serviceIds = ((servicesData ?? []) as { id: string }[]).map((service) => service.id);
    if (serviceIds.length === 0) return [];

    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError;
    const currentUserId = authData.user?.id ?? null;
    const approvedPromise = supabase
      .from("service_reviews")
      .select("id,service_id,reviewer_id,rating,body,status,created_at")
      .in("service_id", serviceIds)
      .eq("status", "approved")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(100);
    const ownPendingPromise = currentUserId
      ? supabase
          .from("service_reviews")
          .select("id,service_id,reviewer_id,rating,body,status,created_at")
          .in("service_id", serviceIds)
          .eq("reviewer_id", currentUserId)
          .eq("status", "pending")
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(100)
      : Promise.resolve({ data: [] as ReviewRow[], error: null });
    const [approvedResult, ownPendingResult] = await Promise.all([approvedPromise, ownPendingPromise]);
    if (approvedResult.error) throw approvedResult.error;
    if (ownPendingResult.error) throw ownPendingResult.error;

    const uniqueReviews = new Map<string, ReviewRow>();
    for (const review of [...(approvedResult.data ?? []), ...(ownPendingResult.data ?? [])] as ReviewRow[]) {
      uniqueReviews.set(review.id, review);
    }
    const reviews = [...uniqueReviews.values()];
    const reviewerIds = [...new Set(reviews.map((review) => review.reviewer_id).filter(Boolean))] as string[];
    const [profilesResult, reviewerAvatars] = await Promise.all([
      reviewerIds.length
        ? supabase.from("profiles").select("user_id,display_name,status,profile_completed_at,completion_score,is_synthetic_user").in("user_id", reviewerIds).eq("status", "active").not("profile_completed_at", "is", null).gte("completion_score", 70).eq("is_synthetic_user", false).is("deleted_at", null)
        : Promise.resolve({ data: [] as ProfileLite[], error: null }),
      fetchSupabaseProfileAvatars(reviewerIds),
    ]);
    if (profilesResult.error) throw profilesResult.error;
    const profilesData = profilesResult.data;
    const profileMap = new Map(((profilesData ?? []) as ProfileLite[]).map((profile) => [profile.user_id, profile]));

    const mappedReviews: (LiveServiceReview | null)[] = reviews.map((review) => {
      const profile = review.reviewer_id ? profileMap.get(review.reviewer_id) : undefined;
      if (review.reviewer_id && !profile) return null;
      return {
        id: review.id,
        serviceId: review.service_id,
        authorId: review.reviewer_id ?? "",
        translationSource: review.status === "approved" && profile && review.reviewer_id
          ? { id: review.id, serviceId: review.service_id, providerId, authorId: review.reviewer_id } : undefined,
        rating: review.rating,
        body: review.body ?? "",
        createdAt: review.created_at,
        status: review.status === "pending" ? "pending" : review.status === "hidden" ? "hidden" : review.status === "reported" ? "reported" : "published",
        author: profile
          ? { id: profile.user_id, name: profile.display_name ?? "KurdLove member", avatar: reviewerAvatars.get(profile.user_id) ?? "" }
          : undefined,
      };
    });
    return mappedReviews.filter((review): review is LiveServiceReview => Boolean(review));
  }

  const payload = await apiClient.get<LiveServiceReviewsResponse>(`/api/services/providers/${encodeURIComponent(providerId)}/reviews`);
  if (!Array.isArray(payload.reviews)) {
    throw new Error("Invalid live service reviews payload");
  }

  return payload.reviews;
}

export async function createLiveServiceReview(providerId: string, body: string, rating: number, userId: string): Promise<LiveServiceReview> {
  if (isSupabaseAuthEnabled()) {
    return withPublicationAccount(userId, async (account) => {
      if (isSyntheticActivityId(providerId)) {
        const rawProviderId = rawSyntheticActivityId(providerId);
        if (!rawProviderId) throw new Error("AI test service is not available");
        const { data, error } = await account.client.rpc("upsert_beta_synthetic_service_review", {
          service_activity_id_value: rawProviderId,
          body_value: body,
          rating_value: rating,
        });
        account.assertCurrent();
        if (error) throw error;
        const review = syntheticMemberServiceReviewRows([data])[0];
        if (!review || review.authorId !== account.userId || review.serviceId !== providerId) {
          throw new Error("Could not read the saved service review");
        }
        return { ...review, status: "published" };
      }
      await requireContactableServiceProvider(providerId, account);
      const { data: servicesData, error: servicesError } = await account.client
        .from("services")
        .select("id")
        .eq("provider_id", providerId)
        .is("deleted_at", null)
        .eq("status", "approved")
        .limit(1);
      account.assertCurrent();
      if (servicesError) throw servicesError;
      const serviceId = ((servicesData ?? []) as { id: string }[])[0]?.id;
      if (!serviceId) throw new Error("Service provider has no reviewable service");

      const { data, error } = await account.client.rpc("submit_service_review", {
        target_service_id: serviceId,
        review_body: body,
        review_rating: rating,
      });
      account.assertCurrent();
      if (error) throw error;
      const review = data as ReviewRow | null;
      if (!review?.id || review.reviewer_id !== account.userId || review.service_id !== serviceId) {
        throw new Error("Invalid saved service review payload");
      }
      return {
        id: review.id,
        serviceId: review.service_id,
        authorId: review.reviewer_id,
        rating: review.rating,
        body: review.body ?? "",
        createdAt: review.created_at,
        status: review.status === "pending" ? "pending" : review.status === "hidden" ? "hidden" : review.status === "reported" ? "reported" : "published",
      };
    });
  }

  const payload = await apiClient.post<{ review: LiveServiceReview }>(`/api/services/providers/${encodeURIComponent(providerId)}/reviews`, {
    body,
    rating,
  });

  if (!payload.review?.id) {
    throw new Error("Invalid created service review payload");
  }

  return payload.review;
}

export async function createLiveServiceContact(payload: CreateServiceContactPayload): Promise<void> {
  if (isSupabaseAuthEnabled()) {
    return withPublicationAccount(payload.userId, async (account) => {
      if (isSyntheticActivityId(payload.providerId)) {
        const rawProviderId = rawSyntheticActivityId(payload.providerId);
        if (!rawProviderId) throw new Error("AI test service is not available");
        const { error } = await account.client.rpc("create_beta_synthetic_service_contact", {
          service_activity_id_value: rawProviderId,
          service_name_value: payload.serviceName?.trim() || null,
          message_value: payload.message?.trim() || null,
        });
        account.assertCurrent();
        if (error) throw error;
        return;
      }
      await requireContactableServiceProvider(payload.providerId, account);

      const serviceName = payload.serviceName?.trim().toLowerCase();
      const { data: servicesData, error: servicesError } = await account.client
        .from("services")
        .select("id,title,sort_order")
        .eq("provider_id", payload.providerId)
        .is("deleted_at", null)
        .eq("status", "approved")
        .order("sort_order", { ascending: true })
        .limit(20);
      account.assertCurrent();
      if (servicesError) throw servicesError;

      let serviceId = ((servicesData ?? []) as { id: string; title: string | null; sort_order?: number | null }[])
        .find((service) => serviceName && service.title?.trim().toLowerCase() === serviceName)?.id;

      if (!serviceId && serviceName) {
        const { data: offeringsData, error: offeringsError } = await account.client
          .from("service_offerings")
          .select("service_id,name,sort_order")
          .eq("provider_id", payload.providerId)
          .is("deleted_at", null)
          .eq("status", "approved")
          .order("sort_order", { ascending: true })
          .limit(50);
        account.assertCurrent();
        if (offeringsError) throw offeringsError;
        serviceId = ((offeringsData ?? []) as { service_id: string | null; name: string | null }[])
          .find((offering) => offering.service_id && offering.name?.trim().toLowerCase() === serviceName)?.service_id ?? undefined;
      }

      serviceId ??= ((servicesData ?? []) as { id: string }[])[0]?.id;
      if (!serviceId) throw new Error("Service provider has no contactable service");

      const { error } = await account.client.from("service_contacts").insert({
        service_id: serviceId,
        requester_id: account.userId,
        message: payload.message?.trim() || null,
      });
      account.assertCurrent();
      if (error) throw error;
    });
  }

  await apiClient.post(`/api/services/providers/${encodeURIComponent(payload.providerId)}/contacts`, {
    serviceName: payload.serviceName,
    message: payload.message,
  });
}

export async function deleteLiveServiceReview(providerId: string, reviewId: string, userId: string): Promise<void> {
  if (isSyntheticActivityId(reviewId)) throw syntheticActivityReadOnlyError();
  if (isSupabaseAuthEnabled()) {
    return withPublicationAccount(userId, async (account) => {
      if (isSyntheticActivityId(providerId)) {
        const rawProviderId = rawSyntheticActivityId(providerId);
        if (!rawProviderId) throw new Error("AI test service is not available");
        const { data, error } = await account.client.rpc("delete_beta_synthetic_service_review", {
          service_activity_id_value: rawProviderId,
          review_id_value: reviewId,
        });
        account.assertCurrent();
        if (error) throw error;
        if (!data) throw new Error("Service review was not found or cannot be deleted.");
        return;
      }
      const { data, error } = await account.client
        .from("service_reviews")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", reviewId)
        .eq("reviewer_id", account.userId)
        .is("deleted_at", null)
        .select("id")
        .maybeSingle();
      account.assertCurrent();
      if (error) throw error;
      if (!data?.id) throw new Error("Service review was not found or cannot be deleted.");
    });
  }

  await apiClient.delete(`/api/services/providers/${encodeURIComponent(providerId)}/reviews/${encodeURIComponent(reviewId)}`);
}

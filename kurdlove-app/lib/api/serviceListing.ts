import { withPublicationAccount } from "./publicationAccount";
import type { ListingStatus } from "@/lib/services/listingState";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUSES = new Set(["draft", "pending_payment", "pending_review", "active", "rejected", "expired", "cancelled"]);
export type OwnedServiceListing = { id: string; provider_id: string; listing_period: "day" | "week" | "month" | "year"; status: ListingStatus; starts_at: string | null; expires_at: string | null; created_at: string };
export type OwnedServiceListingState = { id: string; ownerId: string; name: string; moderationStatus: string; listings: OwnedServiceListing[] };
const unavailable = () => new Error("Listing details are unavailable.");
const date = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));

export function serviceListingPolicyQuery(userId: string) {
  return {
    queryKey: ["service-listing-policy", userId] as const,
    queryFn: () => withPublicationAccount(userId, async account => {
      account.assertCurrent();
      const { data, error } = await account.client.rpc("service_listing_policy");
      account.assertCurrent();
      if (error || typeof data?.requires_payment !== "boolean" || !Number.isInteger(data.revision) || data.revision < 1) throw unavailable();
      return data.requires_payment ? "paid" as const : "free" as const;
    }, 12000),
    gcTime: 0, staleTime: 0, retry: false, refetchOnWindowFocus: true,
  };
}

export async function claimFreeServiceListing(userId: string, listingId: string): Promise<string> {
  if (!UUID.test(userId) || !UUID.test(listingId)) throw unavailable();
  return withPublicationAccount(userId, async account => {
    account.assertCurrent();
    const { data, error } = await account.client.rpc("claim_free_service_listing", { p_listing_id: listingId });
    account.assertCurrent();
    if (error || typeof data !== "string" || !UUID.test(data)) throw unavailable();
    return data;
  }, 15000);
}

export async function fetchOwnedServiceListings(id: string, userId: string): Promise<OwnedServiceListingState> {
  if (!UUID.test(id) || !UUID.test(userId)) throw unavailable();
  return withPublicationAccount(userId, async account => {
    account.assertCurrent();
    const provider = await account.client.from("service_providers").select("id,owner_id,business_name,status")
      .eq("id", id).eq("owner_id", userId).is("deleted_at", null).maybeSingle();
    account.assertCurrent();
    if (provider.error) throw provider.error;
    const row = provider.data;
    if (!row || row.id !== id || row.owner_id !== userId || typeof row.business_name !== "string" || !row.business_name.trim()
      || !["pending", "approved", "hidden", "rejected"].includes(row.status)) throw unavailable();
    const result = await account.client.from("service_listings").select("id,provider_id,listing_period,status,starts_at,expires_at,created_at")
      .eq("provider_id", id).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(101);
    account.assertCurrent();
    if (result.error) throw result.error;
    if (!Array.isArray(result.data) || result.data.length > 100) throw unavailable();
    const seen = new Set<string>();
    const listings: OwnedServiceListing[] = result.data.map(value => {
      if (!value || typeof value !== "object" || !UUID.test(value.id) || value.provider_id !== id || seen.has(value.id)
        || !["day", "week", "month", "year"].includes(value.listing_period) || !STATUSES.has(value.status)
        || !date(value.created_at) || (value.starts_at !== null && !date(value.starts_at)) || (value.expires_at !== null && !date(value.expires_at))) throw unavailable();
      seen.add(value.id);
      return { id: value.id, provider_id: id, listing_period: value.listing_period, status: value.status, starts_at: value.starts_at, expires_at: value.expires_at, created_at: value.created_at };
    });
    return { id, ownerId: userId, name: row.business_name, moderationStatus: row.status, listings };
  });
}

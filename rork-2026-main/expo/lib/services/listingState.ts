export type ListingStatus = "active_preview" | "pending_payment" | "pending_review" | "draft" | "active" | "rejected" | "expired" | "cancelled" | "scheduled" | "unavailable";
export type ListingWindow = { status?: ListingStatus | null; starts_at?: string | null; expires_at?: string | null; created_at?: string | null; id?: string };

export function serviceListingStatusAt(listing: ListingWindow | undefined, now = Date.now()): ListingStatus {
  if (!listing?.status || !Number.isFinite(now)) return "unavailable";
  if (listing.status !== "active") return listing.status;
  const start = listing.starts_at == null ? -Infinity : Date.parse(listing.starts_at);
  const end = listing.expires_at == null ? Infinity : Date.parse(listing.expires_at);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return "unavailable";
  if (now >= end) return "expired";
  if (now < start) return "scheduled";
  return "active";
}

export function selectServiceListing<T extends ListingWindow>(listings: T[], now = Date.now()): T | undefined {
  const rank = (row: T) => {
    const status = serviceListingStatusAt(row, now);
    return status === "active" ? 0 : status === "scheduled" ? 1 : 2;
  };
  const created = (row: T) => Date.parse(row.created_at ?? "") || 0;
  // A pending renewal must not conceal a still-valid paid period.
  return [...listings].sort((a, b) => rank(a) - rank(b) || created(b) - created(a) || (a.id ?? "").localeCompare(b.id ?? ""))[0];
}

export function serviceListingStatusLabel(status: ListingStatus): string {
  switch (status) {
    case "active": return "Active";
    case "scheduled": return "Scheduled";
    case "expired": return "Expired";
    case "pending_payment": return "Payment pending";
    case "pending_review": return "Pending review";
    case "cancelled": return "Cancelled";
    case "rejected": return "Not approved";
    case "draft": return "Draft";
    default: return "Not active";
  }
}

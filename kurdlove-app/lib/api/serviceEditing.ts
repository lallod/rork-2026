import { withPublicationAccount, type PublicationAccount } from "./publicationAccount";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const columns = "id,owner_id,status,deleted_at,updated_at,business_name,display_name,bio,location_label,price_indication";
export type ServiceBasics = { businessName: string; bio: string; location: string; priceIndication: string };
export type PendingServiceBasics = ServiceBasics & { id: string; ownerId: string; updatedAt: string };
export class ServiceEditConflictError extends Error {
  constructor() { super("This service changed. Your edits were not saved."); }
}
const unavailable = () => new Error("Service editing is unavailable.");

export function normalizeServiceBasics(value: ServiceBasics): ServiceBasics {
  const text = (item: unknown) => typeof item === "string" ? item.trim() : "";
  const normalized = { businessName: text(value.businessName), bio: text(value.bio), location: text(value.location), priceIndication: text(value.priceIndication) };
  if (!normalized.businessName || normalized.businessName.length < 2 || normalized.businessName.length > 160
    || !normalized.bio || normalized.bio.length < 2 || normalized.bio.length > 4000
    || !normalized.location || normalized.location.length < 2 || normalized.location.length > 160
    || typeof normalized.priceIndication !== "string" || normalized.priceIndication.length > 160) throw new Error("Check the service details.");
  return { businessName: normalized.businessName, bio: normalized.bio, location: normalized.location, priceIndication: normalized.priceIndication };
}

function parseRow(value: unknown, id: string, ownerId: string): PendingServiceBasics {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw unavailable();
  const row = value as Record<string, unknown>;
  if (row.id !== id || row.owner_id !== ownerId || row.status !== "pending" || row.deleted_at !== null
    || typeof row.updated_at !== "string" || !TIME.test(row.updated_at) || !Number.isFinite(Date.parse(row.updated_at))) throw unavailable();
  const businessName = row.business_name ?? row.display_name;
  if (typeof businessName !== "string" || typeof row.bio !== "string" || typeof row.location_label !== "string"
    || (row.price_indication !== null && typeof row.price_indication !== "string")) throw unavailable();
  return { id, ownerId, updatedAt: row.updated_at, businessName, bio: row.bio, location: row.location_label, priceIndication: row.price_indication ?? "" };
}

async function readOwned(account: PublicationAccount, id: string) {
  account.assertCurrent();
  const { data, error } = await account.client.from("service_providers").select(columns).eq("id", id).eq("owner_id", account.userId).is("deleted_at", null).maybeSingle();
  account.assertCurrent();
  if (error) throw error;
  return parseRow(data, id, account.userId);
}

export async function fetchPendingServiceBasics(id: string, userId: string): Promise<PendingServiceBasics> {
  if (!UUID.test(id)) throw unavailable();
  return withPublicationAccount(userId, account => readOwned(account, id));
}

export async function savePendingServiceBasics(original: PendingServiceBasics, value: ServiceBasics): Promise<PendingServiceBasics> {
  if (!UUID.test(original.id) || !UUID.test(original.ownerId) || !TIME.test(original.updatedAt) || !Number.isFinite(Date.parse(original.updatedAt))) throw unavailable();
  const desired = normalizeServiceBasics(value);
  return withPublicationAccount(original.ownerId, async account => {
    let writeError: unknown;
    account.assertCurrent();
    try {
      const { error } = await account.client.rpc("update_pending_service_provider_basics", {
        p_provider_id: original.id, p_expected_updated_at: original.updatedAt,
        p_business_name: desired.businessName, p_bio: desired.bio, p_location: desired.location, p_price_indication: desired.priceIndication,
      });
      account.assertCurrent();
      if (error) throw error;
    } catch (error) { writeError = error; }
    account.assertCurrent();
    try {
      const saved = await readOwned(account, original.id);
      if (saved.businessName === desired.businessName && saved.bio === desired.bio && saved.location === desired.location && saved.priceIndication === desired.priceIndication) return saved;
      if (saved.updatedAt !== original.updatedAt) throw new ServiceEditConflictError();
    } catch (error) {
      account.assertCurrent();
      if (error instanceof ServiceEditConflictError) throw error;
      writeError ??= error;
    }
    if (writeError && typeof writeError === "object" && "code" in writeError && writeError.code === "40001") throw new ServiceEditConflictError();
    throw writeError ?? new Error("Could not save service details.");
  });
}

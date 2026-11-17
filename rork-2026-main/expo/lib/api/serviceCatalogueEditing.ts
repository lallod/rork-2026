import { withPublicationAccount, type PublicationAccount } from "./publicationAccount";
import { ServiceEditConflictError } from "./serviceEditing";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const MAX_EDIT_SERVICE_OFFERINGS = 20;
export type ServiceOfferingDraft = { id: string; name: string; price: string; duration: string };
export type ServiceCatalogue = { category: string; subcategories: string[]; offerings: ServiceOfferingDraft[] };
export type PendingServiceCatalogue = ServiceCatalogue & { id: string; ownerId: string; serviceId: string; revision: { provider: string; service: string; offerings: Record<string, string> } };
const unavailable = () => new Error("Service editing is unavailable.");
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));

export function normalizeServiceCatalogue(value: ServiceCatalogue): ServiceCatalogue {
  const invalid = () => new Error("Check the service details.");
  if (!value || typeof value.category !== "string" || !Array.isArray(value.subcategories) || !Array.isArray(value.offerings)) throw invalid();
  const category = value.category.trim();
  if (!category || category.length > 160 || category === "all" || value.subcategories.length < 1 || value.subcategories.length > 30
    || value.subcategories.some(item => typeof item !== "string" || !item.trim() || item.trim().length > 160)
    || value.offerings.length < 1 || value.offerings.length > MAX_EDIT_SERVICE_OFFERINGS) throw invalid();
  const subcategories = value.subcategories.map(item => item.trim());
  const offerings = value.offerings.map(item => {
    if (!item || !UUID.test(item.id) || typeof item.name !== "string" || !item.name.trim() || item.name.trim().length > 120
      || typeof item.price !== "string" || item.price.trim().length > 80 || typeof item.duration !== "string" || item.duration.trim().length > 40) throw invalid();
    return { id: item.id.toLowerCase(), name: item.name.trim(), price: item.price.trim(), duration: item.duration.trim() };
  });
  if (new Set(subcategories).size !== subcategories.length || new Set(offerings.map(item => item.id)).size !== offerings.length) throw invalid();
  return { category, subcategories, offerings };
}

export const serviceCatalogueValue = (value: ServiceCatalogue): ServiceCatalogue => ({ category: value.category, subcategories: [...value.subcategories], offerings: value.offerings.map(item => ({ ...item })) });
const equalValue = (left: ServiceCatalogue, right: ServiceCatalogue) => JSON.stringify(serviceCatalogueValue(left)) === JSON.stringify(serviceCatalogueValue(right));

function parse(value: unknown, id: string, owner: string): PendingServiceCatalogue {
  if (!object(value) || value.id !== id || value.ownerId !== owner || typeof value.serviceId !== "string" || !UUID.test(value.serviceId)
    || !object(value.revision) || !object(value.revision.offerings)) throw unavailable();
  const validTime = (time: unknown) => typeof time === "string" && /^\d{4}-\d{2}-\d{2}T/.test(time) && Number.isFinite(Date.parse(time));
  if (!validTime(value.revision.provider) || !validTime(value.revision.service)) throw unavailable();
  const catalogue = normalizeServiceCatalogue(value as unknown as ServiceCatalogue);
  if (Object.keys(value.revision.offerings).length !== catalogue.offerings.length
    || catalogue.offerings.some(item => !validTime((value.revision as PendingServiceCatalogue["revision"]).offerings[item.id]))) throw unavailable();
  return { ...catalogue, id, ownerId: owner, serviceId: value.serviceId, revision: value.revision as PendingServiceCatalogue["revision"] };
}

async function read(account: PublicationAccount, id: string) {
  account.assertCurrent();
  const { data, error } = await account.client.rpc("get_pending_service_catalogue", { p_provider_id: id });
  account.assertCurrent();
  if (error) throw error;
  return parse(data, id, account.userId);
}

export async function fetchPendingServiceCatalogue(id: string, userId: string): Promise<PendingServiceCatalogue> {
  if (!UUID.test(id)) throw unavailable();
  return withPublicationAccount(userId, account => read(account, id));
}

export async function savePendingServiceCatalogue(original: PendingServiceCatalogue, value: ServiceCatalogue): Promise<PendingServiceCatalogue> {
  if (!UUID.test(original.id) || !UUID.test(original.ownerId)) throw unavailable();
  const expected = parse(original, original.id, original.ownerId);
  const desired = normalizeServiceCatalogue(value);
  return withPublicationAccount(original.ownerId, async account => {
    let failure: unknown;
    account.assertCurrent();
    try {
      const { error } = await account.client.rpc("update_pending_service_catalogue", { p_provider_id: original.id, p_expected: expected, p_value: desired });
      account.assertCurrent();
      if (error) throw error;
    } catch (error) { failure = error; }
    account.assertCurrent();
    try {
      const saved = await read(account, original.id);
      if (equalValue(saved, desired)) return saved;
      if (!equalValue(saved, original) || JSON.stringify(saved.revision) !== JSON.stringify(original.revision)) throw new ServiceEditConflictError();
    } catch (error) {
      account.assertCurrent();
      if (error instanceof ServiceEditConflictError) throw error;
      failure ??= error;
    }
    if (object(failure) && failure.code === "40001") throw new ServiceEditConflictError();
    throw failure ?? new Error("Could not save service details.");
  });
}

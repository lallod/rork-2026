import { withPublicationAccount, type PublicationAccount } from "./publicationAccount";
import { ServiceEditConflictError } from "./serviceEditing";
import { attachSignedSupabaseMediaUrls, resolvedSupabaseMediaUrl, type SupabaseSignedMediaAsset } from "@/lib/supabase/mediaUrls";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const MAX_SERVICE_EDIT_GALLERY = 8;
export type ServiceMedia = { logoId: string | null; coverId: string | null; galleryIds: string[] };
export type PendingServiceMedia = ServiceMedia & {
  id: string; ownerId: string; serviceId: string; name: string;
  revision: { provider: string; service: string; gallery: { id: string; assetId: string | null; sortOrder: number; createdAt: string }[] };
};
const unavailable = () => new Error("Service editing is unavailable.");
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const keys = (value: object, expected: string[]) => Object.keys(value).sort().join(",") === expected.sort().join(",");
const uuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);
const time = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));

export function normalizeServiceMedia(value: ServiceMedia): ServiceMedia {
  if (!object(value) || !keys(value, ["logoId", "coverId", "galleryIds"])
    || (value.logoId !== null && !uuid(value.logoId)) || (value.coverId !== null && !uuid(value.coverId))
    || !Array.isArray(value.galleryIds) || value.galleryIds.length > MAX_SERVICE_EDIT_GALLERY || !value.galleryIds.every(uuid)) throw unavailable();
  const galleryIds = value.galleryIds.map(id => id.toLowerCase());
  if (new Set(galleryIds).size !== galleryIds.length) throw unavailable();
  return { logoId: value.logoId?.toLowerCase() ?? null, coverId: value.coverId?.toLowerCase() ?? null, galleryIds };
}
export const serviceMediaValue = (value: ServiceMedia): ServiceMedia => ({ logoId: value.logoId, coverId: value.coverId, galleryIds: [...value.galleryIds] });
export const equalServiceMedia = (a: ServiceMedia, b: ServiceMedia) => JSON.stringify(serviceMediaValue(a)) === JSON.stringify(serviceMediaValue(b));

export function parsePendingServiceMedia(value: unknown, id: string, ownerId: string): PendingServiceMedia {
  if (!object(value) || !keys(value, ["id", "ownerId", "serviceId", "name", "logoId", "coverId", "galleryIds", "revision"])
    || !uuid(id) || !uuid(ownerId) || value.id !== id || value.ownerId !== ownerId || !uuid(value.serviceId)
    || typeof value.name !== "string" || !value.name.trim() || value.name.length > 160
    || !object(value.revision) || !keys(value.revision, ["provider", "service", "gallery"])
    || !time(value.revision.provider) || !time(value.revision.service) || !Array.isArray(value.revision.gallery)
    || value.revision.gallery.length > MAX_SERVICE_EDIT_GALLERY) throw unavailable();
  const media = normalizeServiceMedia(serviceMediaValue(value as unknown as ServiceMedia));
  const gallery = value.revision.gallery.map(row => {
    if (!object(row) || !keys(row, ["id", "assetId", "sortOrder", "createdAt"]) || !uuid(row.id)
      || (row.assetId !== null && !uuid(row.assetId)) || !Number.isSafeInteger(row.sortOrder) || !time(row.createdAt)) throw unavailable();
    return { id: row.id, assetId: row.assetId, sortOrder: row.sortOrder as number, createdAt: row.createdAt };
  });
  if (new Set(gallery.map(row => row.id)).size !== gallery.length
    || JSON.stringify(gallery.flatMap(row => row.assetId ? [row.assetId] : [])) !== JSON.stringify(media.galleryIds)) throw unavailable();
  return { ...media, id, ownerId, serviceId: value.serviceId, name: value.name, revision: { provider: value.revision.provider, service: value.revision.service, gallery } };
}

async function read(account: PublicationAccount, id: string) {
  account.assertCurrent();
  const { data, error } = await account.client.rpc("get_pending_service_media", { p_provider_id: id });
  account.assertCurrent();
  if (error) throw error;
  return parsePendingServiceMedia(data, id, account.userId);
}
export async function fetchPendingServiceMedia(id: string, ownerId: string): Promise<PendingServiceMedia> {
  if (!uuid(id)) throw unavailable();
  return withPublicationAccount(ownerId, account => read(account, id));
}
export async function fetchServiceEditImageUrls(value: PendingServiceMedia): Promise<Record<string, string>> {
  const expected = parsePendingServiceMedia(value, value.id, value.ownerId);
  const ids = [...new Set([expected.logoId, expected.coverId, ...expected.galleryIds].filter((id): id is string => Boolean(id)))];
  if (!ids.length) return {};
  return withPublicationAccount(value.ownerId, async account => {
    const { data, error } = await account.client.from("media_assets").select("id,bucket,storage_path,external_url")
      .in("id", ids).eq("owner_id", value.ownerId).eq("bucket", "service-media").is("deleted_at", null);
    account.assertCurrent();
    if (error) throw error;
    const rows = await attachSignedSupabaseMediaUrls((data ?? []) as (SupabaseSignedMediaAsset & { id: string })[], account);
    account.assertCurrent();
    return Object.fromEntries(rows.map(row => [row.id, resolvedSupabaseMediaUrl(row)]));
  });
}
export async function savePendingServiceMedia(original: PendingServiceMedia, value: ServiceMedia): Promise<PendingServiceMedia> {
  const expected = parsePendingServiceMedia(original, original.id, original.ownerId), desired = normalizeServiceMedia(value);
  return withPublicationAccount(original.ownerId, async account => {
    let failure: unknown;
    account.assertCurrent();
    try {
      const { error } = await account.client.rpc("update_pending_service_media", { p_provider_id: original.id, p_expected: expected, p_value: desired });
      account.assertCurrent();
      if (error) throw error;
    } catch (error) { failure = error; }
    account.assertCurrent();
    try {
      const saved = await read(account, original.id);
      if (equalServiceMedia(saved, desired)) return saved;
      if (!equalServiceMedia(saved, original) || JSON.stringify(saved.revision) !== JSON.stringify(original.revision)) throw new ServiceEditConflictError();
    } catch (error) {
      account.assertCurrent();
      if (error instanceof ServiceEditConflictError) throw error;
      failure ??= error;
    }
    if (object(failure) && failure.code === "40001") throw new ServiceEditConflictError();
    throw failure ?? new Error("Could not save service details.");
  });
}

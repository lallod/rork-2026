import { Directory, File, Paths } from "expo-file-system";
import { CryptoDigestAlgorithm, digest } from "expo-crypto";
import { Platform } from "react-native";
import { readBlobArrayBuffer } from "@/lib/media/readBlobArrayBuffer";
import type { UploadedReportImage } from "@/lib/supabase/reportMedia";

export type ReportRecoveryPhoto = UploadedReportImage & { sha256: string; byteSize: number; mimeType: "image/jpeg" };
export class ReportRecoveryPhotoMissingError extends Error {
  constructor(readonly index: number) { super("Choose the same evidence photo again."); this.name = "ReportRecoveryPhotoMissingError"; }
}
const ROOT = "kurdlove-report-recovery-v1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const failure = () => new Error("Could not restore report");
function directory(namespace: string) {
  if (Platform.OS === "web" || !/^[a-f0-9]{64}$/.test(namespace)) throw failure();
  // Native app-private cache is excluded from device backups. The journal is encrypted separately.
  return new Directory(Paths.cache, ROOT, namespace);
}
function target(namespace: string, id: string) {
  if (!UUID.test(id)) throw failure();
  return new File(directory(namespace), `${id}.jpg`);
}
export async function reportPhotoFingerprint(blob: Blob) {
  if (blob.type !== "image/jpeg" || !Number.isSafeInteger(blob.size) || blob.size < 3 || blob.size > 5 * 1024 * 1024) throw failure();
  const bytes = new Uint8Array(await readBlobArrayBuffer(blob));
  if (bytes.length !== blob.size || bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255) throw failure();
  const sha256 = Array.from(new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, bytes)), byte => byte.toString(16).padStart(2, "0")).join("");
  return { bytes, sha256 };
}
export async function saveReportRecoveryPhoto(namespace: string, photo: ReportRecoveryPhoto, blob: Blob, isCurrent: () => boolean) {
  const check = () => { if (!isCurrent()) throw failure(); };
  check();
  const { bytes, sha256 } = await reportPhotoFingerprint(blob);
  check();
  if (sha256 !== photo.sha256 || blob.size !== photo.byteSize) throw failure();
  const folder = directory(namespace), file = target(namespace, photo.id);
  folder.create({ intermediates: true, idempotent: true });
  if (file.exists) {
    const saved = await file.bytes(); check();
    if (saved.length !== bytes.length || saved.some((byte, i) => byte !== bytes[i])) throw failure();
    return;
  }
  // No URI supplied by a stored record is trusted as a filesystem path.
  const scratch = new File(folder, `${photo.id}.part`);
  if (scratch.exists) scratch.delete();
  try {
    scratch.create(); scratch.write(bytes); check();
    await scratch.move(file, { overwrite: false }); check();
    const saved = await file.bytes(); check();
    if (saved.length !== bytes.length || saved.some((byte, i) => byte !== bytes[i])) throw failure();
  } finally {
    const unfinished = new File(folder, `${photo.id}.part`);
    if (unfinished.exists) unfinished.delete();
  }
}
export async function readReportRecoveryPhoto(namespace: string, photo: ReportRecoveryPhoto, index: number, isCurrent: () => boolean): Promise<Blob> {
  if (!isCurrent()) throw failure();
  const file = target(namespace, photo.id);
  if (!file.exists) throw new ReportRecoveryPhotoMissingError(index);
  if (file.size !== photo.byteSize) throw failure();
  const response = await fetch(file.uri);
  if (!response.ok || !isCurrent()) throw failure();
  const raw = await response.blob();
  const blob = raw.type === "image/jpeg" ? raw : new Blob([raw], { type: "image/jpeg" });
  const { sha256 } = await reportPhotoFingerprint(blob);
  if (!isCurrent() || sha256 !== photo.sha256 || blob.size !== photo.byteSize) throw failure();
  return blob;
}
export function removeReportRecoveryPhotos(namespace: string, ids?: readonly string[]) {
  const folder = directory(namespace);
  if (!folder.exists) return;
  const allowed = ids ? new Set(ids) : null;
  for (const item of folder.list()) {
    if (!(item instanceof File)) continue;
    const match = item.name.match(/^(.+)\.(jpg|part)$/);
    if (!match || !UUID.test(match[1]) || (allowed && !allowed.has(match[1]))) continue;
    if (item.uri !== new File(folder, item.name).uri) throw failure();
    item.delete();
  }
}

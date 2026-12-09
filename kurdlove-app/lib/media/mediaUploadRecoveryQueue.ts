export type PendingMediaUpload = {
  version: 1;
  userId: string;
  bucket: string;
  path: string;
  createdAt: string;
};

export const MAX_PENDING_MEDIA_UPLOADS = 100;
const activeUploads = new Set<string>();

function uploadKey(upload: Pick<PendingMediaUpload, "bucket" | "path">) {
  return `${upload.bucket}:${upload.path}`;
}

export function markMediaUploadActive(bucket: string, path: string) {
  activeUploads.add(uploadKey({ bucket, path }));
}

export function clearMediaUploadActive(bucket: string, path: string) {
  activeUploads.delete(uploadKey({ bucket, path }));
}

export function isMediaUploadActive(bucket: string, path: string) {
  return activeUploads.has(uploadKey({ bucket, path }));
}

export function appendPendingMediaUpload(queue: PendingMediaUpload[], upload: PendingMediaUpload) {
  const key = uploadKey(upload);
  const existing = queue.find((item) => uploadKey(item) === key);
  if (existing) return { queue, item: existing, appended: false };
  if (queue.length >= MAX_PENDING_MEDIA_UPLOADS) {
    throw new Error("Too many unfinished media uploads. Reconnect and reopen the app before uploading more.");
  }
  return { queue: [...queue, upload], item: upload, appended: true };
}

export function removePendingMediaUpload(queue: PendingMediaUpload[], bucket: string, path: string) {
  const key = uploadKey({ bucket, path });
  const nextQueue = queue.filter((item) => uploadKey(item) !== key);
  return { queue: nextQueue, removed: nextQueue.length !== queue.length };
}

export function isPendingMediaUpload(value: unknown): value is PendingMediaUpload {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Partial<PendingMediaUpload>;
  return candidate.version === 1
    && typeof candidate.userId === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(candidate.userId)
    && typeof candidate.bucket === "string" && ["profile-photos", "post-media", "story-media", "service-media",
      "event-media", "message-media", "reports-media", "verification-media"].includes(candidate.bucket)
    && typeof candidate.path === "string" && candidate.path.startsWith(`${candidate.userId}/`)
    && candidate.path.length <= 2048 && !/[\\\s?#%\u0000-\u001f\u007f]/.test(candidate.path)
    && candidate.path.split("/").every((segment) => segment.length > 0 && segment !== "." && segment !== "..")
    && typeof candidate.createdAt === "string" && Number.isFinite(Date.parse(candidate.createdAt));
}

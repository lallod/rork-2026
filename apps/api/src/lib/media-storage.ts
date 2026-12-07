import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Request } from "express";
import { env } from "./env.js";
import { assertSupabaseServiceRoleKey } from "./supabase-service-role.js";

const MEDIA_ROUTE_PREFIX = "/uploads";
const MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "audio/mp4": "m4a",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/webm": "webm",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/mpeg": "mp3",
  "audio/aac": "aac"
};

export class MediaUploadError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

type MediaUploadInput = {
  ownerId: string;
  dataUrl?: unknown;
  base64?: unknown;
  mimeType?: unknown;
};

function normalizeMimeType(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function parseDataUrl(value: unknown) {
  if (typeof value !== "string") {
    return null;
  }

  const match = value.match(/^data:([^;,]+);base64,([a-z0-9+/=\s]+)$/i);
  if (!match) {
    return null;
  }

  return {
    mimeType: normalizeMimeType(match[1]),
    base64: match[2]
  };
}

function normalizeBase64(value: unknown) {
  if (typeof value !== "string") {
    throw new MediaUploadError("Media data is required");
  }

  const normalized = value.replace(/\s/g, "");
  if (!normalized || !/^[a-z0-9+/]*={0,2}$/i.test(normalized)) {
    throw new MediaUploadError("Media data must be base64 encoded");
  }

  return normalized;
}

function assertMediaSignature(buffer: Buffer, mimeType: string) {
  if (mimeType === "image/jpeg" && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return;
  }
  if (mimeType === "image/png" && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return;
  }
  if (mimeType === "image/gif" && (buffer.subarray(0, 6).toString("ascii") === "GIF87a" || buffer.subarray(0, 6).toString("ascii") === "GIF89a")) {
    return;
  }
  if (mimeType === "image/webp" && buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") {
    return;
  }
  if ((mimeType === "audio/mp4" || mimeType === "audio/m4a" || mimeType === "audio/x-m4a") && buffer.subarray(4, 8).toString("ascii") === "ftyp") {
    return;
  }
  if (mimeType === "audio/webm" && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) {
    return;
  }
  if ((mimeType === "audio/wav" || mimeType === "audio/x-wav") && buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WAVE") {
    return;
  }
  if (mimeType === "audio/mpeg" && (buffer.subarray(0, 3).toString("ascii") === "ID3" || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0))) {
    return;
  }
  if (mimeType === "audio/aac" && buffer[0] === 0xff && (buffer[1] & 0xf0) === 0xf0) {
    return;
  }

  throw new MediaUploadError("Media data does not match the declared media type");
}

function safeOwnerFolder(ownerId: string) {
  const safeId = ownerId.replace(/[^a-z0-9_-]/gi, "_").slice(0, 80);
  return safeId || "unknown";
}

export function getMediaUploadDir() {
  return env.mediaUploadDir;
}

export function getPublicMediaUrl(req: Request, relativePath: string) {
  if (/^https?:\/\//i.test(relativePath)) {
    return relativePath;
  }

  const configuredBaseUrl = env.mediaPublicBaseUrl.trim().replace(/\/$/, "");
  const baseUrl = configuredBaseUrl || (() => {
    const forwardedProto = String(req.header("x-forwarded-proto") ?? "").split(",")[0].trim();
    const forwardedHost = String(req.header("x-forwarded-host") ?? "").split(",")[0].trim();
    const protocol = forwardedProto || req.protocol;
    const host = forwardedHost || req.get("host");

    if (!host) {
      throw new MediaUploadError("Could not determine public media URL", 500);
    }

    return `${protocol}://${host}`;
  })();

  return `${baseUrl}${MEDIA_ROUTE_PREFIX}/${relativePath.replace(/\\/g, "/")}`;
}

function getSupabaseStorageConfig() {
  const supabaseUrl = env.supabaseUrl.trim().replace(/\/$/, "");
  const serviceRoleKey = env.supabaseServiceRoleKey.trim();
  const bucket = env.supabaseStorageBucket.trim();

  if (!supabaseUrl || !serviceRoleKey || !bucket) {
    throw new MediaUploadError("Supabase Storage is not configured", 500);
  }
  try {
    assertSupabaseServiceRoleKey(serviceRoleKey);
  } catch (error) {
    throw new MediaUploadError(error instanceof Error ? error.message : "Supabase Storage service role key is invalid", 500);
  }

  return { supabaseUrl, serviceRoleKey, bucket };
}

async function saveSupabaseMediaUpload(ownerFolder: string, fileName: string, buffer: Buffer, mimeType: string) {
  const { supabaseUrl, serviceRoleKey, bucket } = getSupabaseStorageConfig();
  const objectPath = `${ownerFolder}/${fileName}`;
  const encodedPath = objectPath.split("/").map(encodeURIComponent).join("/");
  const uploadUrl = `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`;
  const body = new ArrayBuffer(buffer.byteLength);
  new Uint8Array(body).set(buffer);
  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      "Cache-Control": "3600",
      "Content-Type": mimeType,
      "x-upsert": "false"
    },
    body: new Blob([body], { type: mimeType })
  });

  if (!response.ok) {
    const message = await response.text().catch(() => "");
    throw new MediaUploadError(`Supabase Storage upload failed${message ? `: ${message}` : ""}`, response.status >= 400 && response.status < 500 ? 400 : 500);
  }

  return `${supabaseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodedPath}`;
}

export async function saveMediaUpload(input: MediaUploadInput) {
  const parsedDataUrl = parseDataUrl(input.dataUrl);
  const mimeType = parsedDataUrl?.mimeType || normalizeMimeType(input.mimeType);
  const extension = MIME_EXTENSIONS[mimeType];
  if (!extension) {
    throw new MediaUploadError("Only JPEG, PNG, WebP, GIF, M4A, WebM, WAV, MP3 and AAC media are supported");
  }

  const base64 = normalizeBase64(parsedDataUrl?.base64 ?? input.base64);
  const buffer = Buffer.from(base64, "base64");
  if (buffer.length === 0) {
    throw new MediaUploadError("Media data is empty");
  }
  if (buffer.length > env.mediaUploadMaxBytes) {
    throw new MediaUploadError(`Media file is too large. Max size is ${Math.round(env.mediaUploadMaxBytes / 1024 / 1024)} MB`, 413);
  }

  assertMediaSignature(buffer, mimeType);

  const ownerFolder = safeOwnerFolder(input.ownerId);
  const fileName = `${Date.now()}-${randomUUID()}.${extension}`;

  if (env.mediaStorageProvider === "supabase") {
    const publicUrl = await saveSupabaseMediaUpload(ownerFolder, fileName, buffer, mimeType);
    return {
      bytes: buffer.length,
      mimeType,
      relativePath: publicUrl
    };
  }

  const uploadDir = path.join(getMediaUploadDir(), ownerFolder);
  await mkdir(uploadDir, { recursive: true });
  await writeFile(path.join(uploadDir, fileName), buffer, { flag: "wx" });

  return {
    bytes: buffer.length,
    mimeType,
    relativePath: `${ownerFolder}/${fileName}`
  };
}

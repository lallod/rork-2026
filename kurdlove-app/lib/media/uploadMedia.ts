import { requestJson } from "@/lib/api/client";
import { isHttpUrl, isImageReference } from "@/lib/validation/urls";
import { SaveFormat } from "expo-image-manipulator";
import { manipulateImageAsync as manipulateAsync } from "./manipulateImage";
import { releaseSanitizedImage } from "./releaseSanitizedImage";
import { readBlobArrayBuffer } from "./readBlobArrayBuffer";

const MAX_CLIENT_MEDIA_BYTES = 5 * 1024 * 1024;
const MAX_DECODED_IMAGE_EDGE = 8192;
const MAX_DECODED_IMAGE_PIXELS = 24_000_000;

type UploadMediaResponse = {
  media?: {
    url?: string;
  };
};

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read selected media"));
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
        return;
      }

      reject(new Error("Selected media could not be converted"));
    };
    reader.readAsDataURL(blob);
  });
}

function inferAudioMimeType(uri: string) {
  const cleanUri = uri.split("?")[0]?.split("#")[0]?.toLowerCase() ?? "";
  if (cleanUri.endsWith(".m4a") || cleanUri.endsWith(".mp4")) return "audio/mp4";
  if (cleanUri.endsWith(".webm")) return "audio/webm";
  if (cleanUri.endsWith(".wav")) return "audio/wav";
  if (cleanUri.endsWith(".mp3")) return "audio/mpeg";
  if (cleanUri.endsWith(".aac")) return "audio/aac";
  return "";
}

function getDataUrlByteLength(dataUrl: string) {
  const base64 = dataUrl.match(/^data:[^;,]+;base64,([a-z0-9+/=\s]+)$/i)?.[1]?.replace(/\s/g, "");
  if (!base64) {
    return 0;
  }

  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

function assertClientMediaSize(bytes: number, expectedType: "image" | "audio") {
  if (bytes > MAX_CLIENT_MEDIA_BYTES) {
    const label = expectedType === "image" ? "Image" : "Audio";
    throw new Error(`${label} file is too large. Max size is 5 MB.`);
  }
}

function canonicalImageMimeType(value: string) {
  const normalized = value.toLowerCase().split(";")[0]?.trim();
  return normalized === "image/jpg" ? "image/jpeg" : normalized;
}

async function detectSupportedImageType(blob: Blob) {
  const bytes = new Uint8Array(await readBlobArrayBuffer(blob));
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "image/png";
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp";
  return "";
}

async function readVerifiedImageBlob(uri: string) {
  const response = await fetch(uri);
  if (!response.ok) {
    throw new Error("Could not read selected image");
  }

  const rawBlob = await response.blob();
  assertClientMediaSize(rawBlob.size, "image");
  const declaredType = canonicalImageMimeType(rawBlob.type);
  const detectedType = await detectSupportedImageType(rawBlob);
  if (!detectedType || (declaredType && declaredType !== detectedType)) {
    throw new Error("Selected file is not a supported image");
  }
  return declaredType === detectedType ? rawBlob : new Blob([rawBlob], { type: detectedType });
}

async function mediaReferenceToDataUrl(uri: string, expectedType: "image" | "audio") {
  if (expectedType === "image") {
    if (uri.startsWith("data:image/")) assertClientMediaSize(getDataUrlByteLength(uri), "image");
    return blobToDataUrl(await imageReferenceToBlob(uri));
  }

  if (uri.startsWith(`data:${expectedType}/`)) {
    assertClientMediaSize(getDataUrlByteLength(uri), expectedType);
    return uri;
  }

  const response = await fetch(uri);
  if (!response.ok) {
    throw new Error(`Could not read selected ${expectedType}`);
  }

  const rawBlob = await response.blob();
  const inferredMimeType = expectedType === "audio" ? inferAudioMimeType(uri) : "";
  const mediaType = rawBlob.type || inferredMimeType;
  if (!mediaType.startsWith(`${expectedType}/`)) {
    throw new Error("Selected file is not audio");
  }
  assertClientMediaSize(rawBlob.size, expectedType);

  const blob = rawBlob.type ? rawBlob : new Blob([rawBlob], { type: mediaType });
  return blobToDataUrl(blob);
}

export async function imageReferenceToBlob(uri: string) {
  const trimmed = uri.trim();
  if (!trimmed || !isImageReference(trimmed)) {
    throw new Error("Invalid image reference");
  }

  await readVerifiedImageBlob(trimmed);
  const prepared = await manipulateAsync(trimmed, [], {
    compress: 0.86,
    format: SaveFormat.JPEG,
  });
  try {
    if (!Number.isInteger(prepared.width) || !Number.isInteger(prepared.height)
      || prepared.width <= 0 || prepared.height <= 0
      || prepared.width > MAX_DECODED_IMAGE_EDGE
      || prepared.height > MAX_DECODED_IMAGE_EDGE
      || prepared.width * prepared.height > MAX_DECODED_IMAGE_PIXELS) {
      throw new Error("Image dimensions are too large");
    }

    const sanitizedBlob = await readVerifiedImageBlob(prepared.uri);
    if (canonicalImageMimeType(sanitizedBlob.type) !== "image/jpeg") {
      throw new Error("Image sanitization returned an unexpected file type");
    }
    return sanitizedBlob;
  } finally {
    releaseSanitizedImage(prepared.uri, trimmed);
  }
}

export async function audioReferenceToBlob(uri: string) {
  const trimmed = uri.trim();
  if (!trimmed) {
    throw new Error("Invalid audio reference");
  }

  const response = await fetch(uri);
  if (!response.ok) {
    throw new Error("Could not read selected audio");
  }

  const rawBlob = await response.blob();
  const mediaType = rawBlob.type || inferAudioMimeType(trimmed);
  if (!mediaType.startsWith("audio/")) {
    throw new Error("Selected file is not audio");
  }
  assertClientMediaSize(rawBlob.size, "audio");

  return rawBlob.type ? rawBlob : new Blob([rawBlob], { type: mediaType });
}

export function needsMediaUpload(uri: string) {
  const trimmed = uri.trim();
  return Boolean(trimmed && isImageReference(trimmed) && !isHttpUrl(trimmed));
}

export async function uploadImageReference(uri: string, account?: { headers: Record<string, string>; assertCurrent: () => void }) {
  account?.assertCurrent();
  const trimmed = uri.trim();
  if (!trimmed || isHttpUrl(trimmed)) {
    return trimmed;
  }
  if (!isImageReference(trimmed)) {
    throw new Error("Invalid image reference");
  }

  const dataUrl = await mediaReferenceToDataUrl(trimmed, "image");
  account?.assertCurrent();
  const response = await requestJson<UploadMediaResponse>("/api/media", {
    method: "POST",
    headers: account?.headers,
    body: JSON.stringify({ dataUrl }),
    timeoutMs: 30_000,
  });

  account?.assertCurrent();
  if (!response.media?.url) {
    throw new Error("Invalid media upload response");
  }

  return response.media.url;
}

export async function uploadAudioReference(uri: string, account?: { headers: Record<string, string>; assertCurrent: () => void }) {
  account?.assertCurrent();
  const trimmed = uri.trim();
  if (!trimmed || isHttpUrl(trimmed)) {
    return trimmed;
  }

  const dataUrl = await mediaReferenceToDataUrl(trimmed, "audio");
  account?.assertCurrent();
  const response = await requestJson<UploadMediaResponse>("/api/media", {
    method: "POST",
    headers: account?.headers,
    body: JSON.stringify({ dataUrl }),
    timeoutMs: 30_000,
  });

  account?.assertCurrent();
  if (!response.media?.url) {
    throw new Error("Invalid media upload response");
  }

  return response.media.url;
}

export async function uploadImageReferences(uris: string[]) {
  const uploaded: string[] = [];
  for (const uri of uris) {
    const uploadedUri = await uploadImageReference(uri);
    if (uploadedUri && !uploaded.includes(uploadedUri)) {
      uploaded.push(uploadedUri);
    }
  }

  return uploaded;
}

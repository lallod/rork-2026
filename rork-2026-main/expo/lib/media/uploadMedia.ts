import { requestJson } from "@/lib/api/client";
import { isHttpUrl, isImageReference } from "@/lib/validation/urls";

const MAX_CLIENT_MEDIA_BYTES = 5 * 1024 * 1024;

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

async function mediaReferenceToDataUrl(uri: string, expectedType: "image" | "audio") {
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
    throw new Error(`Selected file is not ${expectedType === "image" ? "an image" : "audio"}`);
  }
  assertClientMediaSize(rawBlob.size, expectedType);

  const blob = rawBlob.type ? rawBlob : new Blob([rawBlob], { type: mediaType });
  return blobToDataUrl(blob);
}

export function needsMediaUpload(uri: string) {
  const trimmed = uri.trim();
  return Boolean(trimmed && isImageReference(trimmed) && !isHttpUrl(trimmed));
}

export async function uploadImageReference(uri: string) {
  const trimmed = uri.trim();
  if (!trimmed || isHttpUrl(trimmed)) {
    return trimmed;
  }
  if (!isImageReference(trimmed)) {
    throw new Error("Invalid image reference");
  }

  const dataUrl = await mediaReferenceToDataUrl(trimmed, "image");
  const response = await requestJson<UploadMediaResponse>("/api/media", {
    method: "POST",
    body: JSON.stringify({ dataUrl }),
    timeoutMs: 30_000,
  });

  if (!response.media?.url) {
    throw new Error("Invalid media upload response");
  }

  return response.media.url;
}

export async function uploadAudioReference(uri: string) {
  const trimmed = uri.trim();
  if (!trimmed || isHttpUrl(trimmed)) {
    return trimmed;
  }

  const dataUrl = await mediaReferenceToDataUrl(trimmed, "audio");
  const response = await requestJson<UploadMediaResponse>("/api/media", {
    method: "POST",
    body: JSON.stringify({ dataUrl }),
    timeoutMs: 30_000,
  });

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

import { readBlobArrayBuffer } from "./readBlobArrayBuffer";

// Supabase's React Native transport requires bytes rather than multipart Blob data.
export async function storageUploadBody(blob: Blob): Promise<ArrayBuffer> {
  return readBlobArrayBuffer(blob);
}

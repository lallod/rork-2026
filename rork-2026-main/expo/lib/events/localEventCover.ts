import { Platform } from "react-native";
import { imageReferenceToBlob } from "@/lib/media/uploadMedia";
import type { LocalEventCoverScope } from "./localEventCoverOwnership";

const MAX_BYTES = 5 * 1024 * 1024;
const failure = () => new Error("Could not save cover");

export async function cleanupLocalEventCovers(_scope: { ownerId: string; isCurrent: () => boolean }): Promise<{ status: "complete" | "skipped"; removed: number; retained: number }> {
  return { status: "skipped", removed: 0, retained: 0 };
}

export async function prepareLocalEventCover(uri: string, _scope?: LocalEventCoverScope): Promise<string> {
  if (Platform.OS !== "web" || !uri.startsWith("blob:")) return uri;

  let active = true;
  let reader: FileReader | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(failure()), 30_000);
  });
  const conversion = (async () => {
    // Use the existing decoder/sanitizer before retaining bytes, not a temporary URL.
    const blob = await imageReferenceToBlob(uri);
    if (!active || blob.type !== "image/jpeg" || blob.size < 1 || blob.size > MAX_BYTES) throw failure();
    return new Promise<string>((resolve, reject) => {
      reader = new FileReader();
      reader.onerror = reader.onabort = () => reject(failure());
      reader.onload = () => {
        const value = reader?.result;
        if (typeof value !== "string" || value.length > Math.ceil(MAX_BYTES / 3) * 4 + 23) return reject(failure());
        const base64 = /^data:image\/jpeg;base64,([a-zA-Z0-9+/]*={0,2})$/.exec(value)?.[1];
        const bytes = base64 ? base64.length * 3 / 4 - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0) : 0;
        if (!active || !base64 || base64.length % 4 !== 0 || bytes !== blob.size) return reject(failure());
        resolve(value);
      };
      reader.readAsDataURL(blob);
    });
  })();
  try {
    return await Promise.race([conversion, deadline]);
  } catch {
    throw failure();
  } finally {
    active = false;
    clearTimeout(timer);
    if (reader) {
      reader.onload = reader.onerror = reader.onabort = null;
      if (reader.readyState === FileReader.LOADING) reader.abort();
    }
  }
}

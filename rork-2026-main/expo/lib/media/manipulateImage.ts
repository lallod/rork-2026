import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import type { ActionResize, ImageRef, ImageResult, SaveOptions } from "expo-image-manipulator";
import { Platform } from "react-native";
import { releaseSanitizedImage } from "./releaseSanitizedImage";

function validateInput(uri: string, actions: ActionResize[], options: SaveOptions): void {
  if (typeof uri !== "string" || !uri.trim()) throw new TypeError("Could not use photo");
  if (!Array.isArray(actions)) throw new TypeError("Could not use photo");
  for (const action of actions) {
    if (!action || Object.keys(action).length !== 1 || !action.resize || typeof action.resize !== "object") {
      throw new TypeError("Could not use photo");
    }
    const { width, height } = action.resize;
    if (width === undefined && height === undefined) throw new TypeError("Could not use photo");
    for (const edge of [width, height]) {
      if (edge !== undefined && (!Number.isInteger(edge) || edge < 1 || edge > 8192)) {
        throw new TypeError("Image dimensions are too large");
      }
    }
  }
  if (options.compress !== undefined && (!Number.isFinite(options.compress) || options.compress < 0 || options.compress > 1)) {
    throw new TypeError("Could not use photo");
  }
  if (options.format !== undefined && ![SaveFormat.JPEG, SaveFormat.PNG, SaveFormat.WEBP].includes(options.format)) {
    throw new TypeError("Could not use photo");
  }
  if (options.base64 !== undefined && typeof options.base64 !== "boolean") throw new TypeError("Could not use photo");
}

function releaseWebRender(image: ImageRef, source: string, saved?: ImageResult): void {
  try {
    // Expo's web ImageRef owns a separate render blob; release() does not revoke it.
    if (Platform.OS !== "web" || !("uri" in image) || typeof image.uri !== "string") return;
    if (saved?.uri.startsWith("blob:") && (saved.uri.includes("%") || saved.uri.split(/[?#]/, 1)[0] === image.uri)) return;
    releaseSanitizedImage(image.uri, source);
  } catch {
    // Unknown resources stay intact; cleanup must not replace a conversion result.
  }
}

export async function manipulateImageAsync(
  uri: string,
  actions: ActionResize[] = [],
  options: SaveOptions = {},
): Promise<ImageResult> {
  validateInput(uri, actions, options);
  const context = ImageManipulator.manipulate(uri);
  let image: ImageRef | undefined;
  let saved: ImageResult | undefined;
  try {
    for (const action of actions) context.resize(action.resize);
    image = await context.renderAsync();
    saved = await image.saveAsync({ ...options, format: options.format ?? SaveFormat.JPEG });
    return saved;
  } finally {
    if (image) {
      releaseWebRender(image, uri, saved);
      try { image.release(); } catch { /* Best-effort release; still release the context. */ }
    }
    try { context.release(); } catch { /* Preserve the original result or failure. */ }
  }
}

import { Directory, File, Paths } from "expo-file-system";

// Only the sanitizer's private result is eligible; never sweep the shared cache.
export function releaseSanitizedImage(preparedUri: string, sourceUri: string): void {
  try {
    const prefix = new Directory(Paths.cache, "ImageManipulator").uri.replace(/\/+$/, "") + "/";
    if (!preparedUri.startsWith(prefix)
      || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.jpg$/i.test(preparedUri.slice(prefix.length))) return;

    const source = new URL(sourceUri);
    const prepared = new URL(preparedUri);
    // Ambiguous file aliases are retained rather than risking the caller's source.
    if (source.protocol === "file:" && (!sourceUri.startsWith("file:///") || sourceUri.includes("%") || sourceUri.includes("\\")
      || source.search || source.hash || source.host || source.href === prepared.href)) return;

    const file = new File(preparedUri);
    if (file.uri !== preparedUri) return;
    if (file.exists) file.delete();
  } catch {
    // Cleanup must not discard valid image bytes or replace the original failure.
  }
}

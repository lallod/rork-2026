export function releaseSanitizedImage(preparedUri: string, sourceUri: string): void {
  try {
    if (!preparedUri.startsWith("blob:") || /[?#%]/.test(preparedUri)) return;
    // The picker URL belongs to its caller, even when it has a fragment alias.
    if (sourceUri.startsWith("blob:") && (sourceUri.includes("%")
      || sourceUri.split(/[?#]/)[0] === preparedUri)) return;
    URL.revokeObjectURL(preparedUri);
  } catch {
    // Releasing a private result is best-effort, just like native cache cleanup.
  }
}

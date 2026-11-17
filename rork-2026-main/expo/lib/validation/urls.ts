export function isHttpUrl(value: string) {
  const normalized = value.trim();
  if (!/^https?:\/\//i.test(normalized) || /[\s\\\u0000-\u001f\u007f]/.test(normalized)) return false;
  try {
    const url = new URL(normalized);
    return (url.protocol === "http:" || url.protocol === "https:") && Boolean(url.hostname);
  } catch {
    return false;
  }
}

export function isImageReference(value: string) {
  const normalized = value.trim();
  return isHttpUrl(normalized)
    || /^(?:file:\/\/\S+|content:\/\/\S+|ph:\/\/\S+|assets-library:\/\/\S+|blob:\S+|data:image\/\S+)$/i.test(normalized);
}

export function splitUrlLines(value: string) {
  return value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
}

export function findInvalidHttpUrl(values: string[]) {
  return values.find((value) => !isHttpUrl(value));
}

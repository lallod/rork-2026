import { showAppAlert } from "@/lib/ui-alerts";

function isHttpUrl(value: string) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function validateOptionalImageUrl(value: string, options?: { label?: string }) {
  const trimmed = value.trim();
  if (!trimmed) {
    return true;
  }

  if (isHttpUrl(trimmed)) {
    return true;
  }

  showAppAlert(options?.label ?? "Invalid image URL", "Paste a full image link starting with https://, or choose an image from your device.");
  return false;
}

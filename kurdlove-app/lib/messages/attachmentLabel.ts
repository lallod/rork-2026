/** Only canonical attachment labels are UI copy. Arbitrary captions remain member content. */
export function attachmentSystemLabel(type: string, text: string,
  t: (source: string) => string): string | null {
  if (type === "image" && text === "Shared an image") return t("Shared an image");
  if (type !== "voice") return null;
  if (text === "Voice message") return t("Voice message");
  const duration = /^Voice message - ([0-9]{1,4}:[0-5][0-9])$/.exec(text);
  return duration ? `${t("Voice message")} - ${duration[1]}` : null;
}

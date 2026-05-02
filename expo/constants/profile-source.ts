export type ProfileEntrySource = "swipe" | "discover" | "feed" | "direct";

export const PROFILE_ENTRY_SOURCE_LABELS: Record<ProfileEntrySource, string> = {
  swipe: "From Swipe",
  discover: "From Discovery",
  feed: "From Feed",
  direct: "Direct open",
};

export function getProfileEntrySource(source?: string | null): ProfileEntrySource {
  if (source === "swipe" || source === "discover" || source === "feed") {
    return source;
  }

  return "direct";
}

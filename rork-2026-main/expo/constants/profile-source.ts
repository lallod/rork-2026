export type ProfileEntrySource = "swipe" | "discover" | "feed" | "feed-options" | "search" | "followers" | "following" | "notification" | "direct";

export const PROFILE_ENTRY_SOURCE_LABELS: Record<ProfileEntrySource, string> = {
  swipe: "From Swipe",
  discover: "From Services",
  feed: "From Feed",
  "feed-options": "From Feed",
  search: "From Search",
  followers: "From Followers",
  following: "From Following",
  notification: "From Notifications",
  direct: "Direct open",
};

export function getProfileEntrySource(source?: string | null): ProfileEntrySource {
  if (
    source === "swipe"
    || source === "discover"
    || source === "feed"
    || source === "feed-options"
    || source === "search"
    || source === "followers"
    || source === "following"
    || source === "notification"
  ) {
    return source;
  }

  return "direct";
}

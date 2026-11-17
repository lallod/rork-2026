export type LauncherCardKey = "community" | "events" | "services";
export type QuickPresetKey = "fresh-user" | "busy-community" | "events-heavy" | "services-heavy";

export const launcherCards = [
  {
    key: "community",
    scenario: "busy-community",
    title: "Community Tour",
    body: "Open KurdLove in a busy community state and land on Home.",
    accentTitle: "Community",
    previewCity: "Stockholm",
    previewMeta: "Home feed, Ask, People",
    previewStats: ["3 signals", "2 saves", "1 fresh question"],
    background: "#F4F1FF",
    border: "#C9B7FF",
    badge: "#6E57D8"
  },
  {
    key: "events",
    scenario: "events-heavy",
    title: "Events Tour",
    body: "Open the app directly in an events-heavy city experience.",
    accentTitle: "Events",
    previewCity: "Oslo",
    previewMeta: "Featured events, RSVPs",
    previewStats: ["2 fresh events", "1 saved event", "1 event alert"],
    background: "#FFF1E2",
    border: "#FFB25A",
    badge: "#C84A2A"
  },
  {
    key: "services",
    scenario: "services-heavy",
    title: "Services Tour",
    body: "Jump into a practical services-first setup.",
    accentTitle: "Services",
    previewCity: "Copenhagen",
    previewMeta: "Trusted listings, saved help",
    previewStats: ["1 featured service", "2 saved items", "1 service alert"],
    background: "#EEF8F2",
    border: "#A9D6B8",
    badge: "#2E7D5B"
  }
] as const;

export const quickPresets = [
  { key: "fresh-user", label: "Fresh user", city: "Oslo", destination: "Home" },
  { key: "busy-community", label: "Busy community", city: "Stockholm", destination: "Home" },
  { key: "events-heavy", label: "Events-heavy", city: "Oslo", destination: "Events" },
  { key: "services-heavy", label: "Services-heavy", city: "Copenhagen", destination: "Services" }
] as const;

export const presetRoutes = {
  "fresh-user": "/(tabs)",
  "busy-community": "/(tabs)",
  "events-heavy": "/(tabs)/events",
  "services-heavy": "/(tabs)/services"
} as const;

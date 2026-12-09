import { Linking } from "react-native";

const DEFAULT_PUBLIC_SITE_ORIGIN = "https://kurdlove-public.pages.dev";

export const PUBLIC_DOCUMENTS = [
  { id: "terms", label: "Terms", path: "/terms" },
  { id: "privacy", label: "Privacy", path: "/privacy" },
  { id: "guidelines", label: "Community Guidelines", path: "/community-guidelines" },
  { id: "support", label: "Support", path: "/support" },
] as const;

const ALL_PUBLIC_DOCUMENTS = [...PUBLIC_DOCUMENTS,
  { id: "legal", path: "/legal" },
  { id: "account-deletion", path: "/account-deletion" },
] as const;
export type PublicDocumentId = (typeof ALL_PUBLIC_DOCUMENTS)[number]["id"];

export function getSettingsPublicDocument(section: string): PublicDocumentId | null {
  switch (section) {
    case "legal": return "legal";
    case "privacy":
    case "privacy-policy": return "privacy";
    case "terms": return "terms";
    case "guidelines": return "guidelines";
    case "help": return "support";
    case "delete-account": return "account-deletion";
    default: return null;
  }
}

export function getPublicDocumentUrl(
  id: PublicDocumentId,
  configuredOrigin = process.env.EXPO_PUBLIC_PUBLIC_SITE_URL,
): `https://${string}` | null {
  const document = ALL_PUBLIC_DOCUMENTS.find((item) => item.id === id);
  if (!document) return null;
  try {
    const origin = new URL(configuredOrigin?.trim() || DEFAULT_PUBLIC_SITE_ORIGIN);
    const hostname = origin.hostname.replace(/\.$/, "");
    // Public documents never receive account data, credentials or redirect parameters.
    if (origin.protocol !== "https:" || origin.username || origin.password || origin.search || origin.hash
      || origin.pathname !== "/" || origin.port
      || !hostname.includes(".") || /(?:^|\.)(?:localhost|local|internal)$/.test(hostname)
      || /^[\d.]+$/.test(hostname) || hostname.includes(":")) return null;
    return `${origin.origin}${document.path}` as `https://${string}`;
  } catch {
    return null;
  }
}

export async function openPublicDocument(id: PublicDocumentId): Promise<void> {
  const url = getPublicDocumentUrl(id);
  if (!url) throw new Error("Public document address is unavailable.");
  await Linking.openURL(url);
}

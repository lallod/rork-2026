import { isSupabaseAuthEnabled, supabase } from "@/lib/supabase/client";

export interface LiveAppContentBlock {
  slug: string;
  area: string;
  title: string;
  body: string;
  ctaLabel?: string;
}

const DEFAULT_WELCOME_CONTENT_BLOCKS: LiveAppContentBlock[] = [
  { slug: "welcome-dating", area: "welcome", title: "Dating", body: "Match with Kurdish identity, values, photos, and intent." },
  { slug: "welcome-services", area: "welcome", title: "Services", body: "Find Kurdish products, providers, reviews, and contact options." },
  { slug: "welcome-events", area: "welcome", title: "Events", body: "Discover Kurdish concerts, dancing, cultural nights, and RSVP." },
  { slug: "welcome-safety", area: "welcome", title: "Safety", body: "Use block, report, privacy controls, and admin review." },
];

export function getDefaultWelcomeContentBlocks() {
  return DEFAULT_WELCOME_CONTENT_BLOCKS;
}

export async function fetchLiveAppContentBlocks(area: string): Promise<LiveAppContentBlock[]> {
  if (!isSupabaseAuthEnabled()) {
    return area === "welcome" ? DEFAULT_WELCOME_CONTENT_BLOCKS : [];
  }

  const { data, error } = await supabase
    .from("app_content_blocks")
    .select("slug,area,title,body,cta_label,locale")
    .eq("active", true)
    .eq("area", area)
    // Display translations must not replace the source strings used for actions and images.
    .in("locale", ["en", "en-US"])
    .order("sort_order", { ascending: true })
    .order("title", { ascending: true });

  if (error) throw error;

  const blocks = ((data ?? []) as Array<{
    slug: string | null;
    area: string | null;
    title: string | null;
    body: string | null;
    cta_label?: string | null;
    locale?: string | null;
  }>)
    .filter((block) => block.locale === "en" || block.locale === "en-US")
    .map((block) => ({
      slug: block.slug?.trim() ?? "",
      area: block.area?.trim() ?? area,
      title: block.title?.trim() ?? "",
      body: block.body?.trim() ?? "",
      ctaLabel: block.cta_label?.trim() || undefined,
    }))
    .filter((block) => Boolean(block.slug && block.title && block.body));
  return blocks.length > 0 ? blocks : area === "welcome" ? DEFAULT_WELCOME_CONTENT_BLOCKS : [];
}

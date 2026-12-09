import { isSupabaseAuthEnabled, supabase } from "@/lib/supabase/client";

export interface LiveSafetyContentPage {
  slug: string;
  title: string;
  body: string;
}

const DEFAULT_SAFETY_CONTENT_PAGES: LiveSafetyContentPage[] = [
  {
    slug: "reporting",
    title: "Report suspicious behavior",
    body: "Use report when you see fake profiles, harassment, scams, hate, sexual content, threats, underage users, spam, or unsafe service/event content.",
  },
  {
    slug: "blocking",
    title: "Block immediately",
    body: "Blocking should stop profile visibility, messages, notifications, and future discovery between both users.",
  },
  {
    slug: "privacy",
    title: "Keep private info private",
    body: "Do not share phone numbers, addresses, payment details, documents, or family information early in a conversation.",
  },
  {
    slug: "dating-safety",
    title: "Meet safely",
    body: "Meet in public, tell someone you trust, arrange your own transport, and leave if behavior feels wrong.",
  },
  {
    slug: "message-boundaries",
    title: "Use message boundaries",
    body: "Dating messages should stay respectful. If someone pressures you for money, photos, or personal details, report and block.",
  },
];

export function getDefaultSafetyContentPages() {
  return DEFAULT_SAFETY_CONTENT_PAGES;
}

export async function fetchLiveSafetyContentPages(): Promise<LiveSafetyContentPage[]> {
  if (!isSupabaseAuthEnabled()) {
    return DEFAULT_SAFETY_CONTENT_PAGES;
  }

  const { data, error } = await supabase
    .from("safety_content_pages")
    .select("slug,title,body")
    .eq("active", true)
    .order("sort_order", { ascending: true })
    .order("title", { ascending: true });

  if (error) throw error;

  const pages = ((data ?? []) as LiveSafetyContentPage[])
    .map((page) => ({
      slug: page.slug?.trim(),
      title: page.title?.trim(),
      body: page.body?.trim(),
    }))
    .filter((page): page is LiveSafetyContentPage => Boolean(page.slug && page.title && page.body));
  return pages.length > 0 ? pages : DEFAULT_SAFETY_CONTENT_PAGES;
}

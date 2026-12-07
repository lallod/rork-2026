import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Legal and support | KurdLove",
  description: "KurdLove privacy, terms, community rules, support, and account deletion information.",
};

const pages = [
  { href: "/privacy", title: "Privacy Policy", body: "What data KurdLove processes, why it is needed, how it is protected, and the choices available to members." },
  { href: "/terms", title: "Terms of Service", body: "Account eligibility, acceptable use, subscriptions, user content, services, events, and platform enforcement." },
  { href: "/community-guidelines", title: "Community Guidelines", body: "The behavior and content rules that apply to dating, chat, posts, stories, events, services, reviews, and Q&A." },
  { href: "/support", title: "Support", body: "How to get account, safety, technical, payment, and data-rights help." },
  { href: "/account-deletion", title: "Account Deletion", body: "How to delete a KurdLove account and what happens during the verified 30-day deletion process." },
] as const;

export default function LegalHubPage() {
  return (
    <div className="public-hub">
      <header>
        <p>Legal, safety, and support</p>
        <h1>Clear rules and real account controls</h1>
        <div>These pages describe the active KurdLove product boundary for members, providers, event organizers, and store reviewers.</div>
      </header>
      <div className="public-link-grid">
        {pages.map((page) => (
          <Link href={page.href} key={page.href}>
            <strong>{page.title}</strong>
            <span>{page.body}</span>
            <small>Open page</small>
          </Link>
        ))}
      </div>
    </div>
  );
}

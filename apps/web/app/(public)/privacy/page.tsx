import type { Metadata } from "next";
import Link from "next/link";
import { PolicyDocument, PolicySection } from "../../../components/public/PolicyDocument";
import { publicSiteConfig } from "../../../lib/public-site";

export const metadata: Metadata = {
  title: "Privacy Policy | KurdLove",
  description: "How KurdLove processes account, profile, dating, community, messaging, service, event, payment, and safety data.",
};

export default function PrivacyPage() {
  return (
    <PolicyDocument eyebrow="Privacy" title="Privacy Policy" summary="KurdLove processes information needed to operate a Kurdish dating and community service, protect members, and give people control over their accounts.">
      <PolicySection title="1. Who is responsible">
        <p>{publicSiteConfig.legalEntity || "The KurdLove operator identified before public release"} is responsible for the processing described here{publicSiteConfig.legalCountry ? ` and operates from ${publicSiteConfig.legalCountry}` : ""}. Contact details are available on the <Link href="/support">Support page</Link>.</p>
      </PolicySection>
      <PolicySection title="2. Information we process">
        <ul>
          <li>Account and authentication data, including email, display name, identity, consent records, account state, and security events.</li>
          <li>Profile and dating data, including birthday, gender, Kurdish origin, hometown, languages, interests, biography, intent, preferences, and profile completion.</li>
          <li>Photos and media used in profiles, posts, stories, chat, services, events, reviews, verification, and reports.</li>
          <li>Location choices, city, country, and coordinates used for nearby discovery and distance filters. Exact coordinates are not intended for public display.</li>
          <li>User content and activity, including swipes, matches, messages, posts, stories, comments, questions, answers, saved items, events, RSVPs, service listings, contacts, and reviews.</li>
          <li>Trust and safety data, including reports, blocks, moderation actions, verification state, and evidence submitted for review.</li>
          <li>Membership status and transaction references when payments are enabled. KurdLove does not receive raw payment-card details from the app stores or payment provider.</li>
          <li>Device push tokens, notification preferences, diagnostics, and privacy-limited crash telemetry when those functions are enabled.</li>
        </ul>
      </PolicySection>
      <PolicySection title="3. Sensitive profile information">
        <p>Kurdish identity, religion, dating preferences, and related profile information can reveal sensitive personal characteristics. KurdLove asks for explicit consent before processing required sensitive profile fields. Members can change optional profile fields and visibility settings. Withdrawing required consent may make matching or the account unavailable.</p>
      </PolicySection>
      <PolicySection title="4. Why information is used">
        <ul>
          <li>To create accounts, authenticate members, provide matching, chat, community, Q&A, event, service, review, and notification features.</li>
          <li>To personalize discovery using the preferences and location choices a member provides.</li>
          <li>To prevent fraud, enforce rules, investigate reports, operate blocking, protect users, and secure the service.</li>
          <li>To maintain consent, transaction, operational, and audit records required to run the service or comply with law.</li>
          <li>To improve reliability using aggregated product signals and privacy-limited diagnostics.</li>
        </ul>
        <p>The applicable legal basis depends on the processing: performance of the member agreement, consent, legitimate safety and service interests, or a legal obligation. Sensitive profile information relies on explicit consent where required.</p>
      </PolicySection>
      <PolicySection title="5. Sharing and processors">
        <p>Information is shared only as needed with infrastructure, authentication, storage, monitoring, notification, payment, and app-store providers; with moderators who need access for safety work; or with authorities where legally required. Public profile and user content is visible according to the feature and the member's visibility choices. KurdLove does not sell personal data.</p>
      </PolicySection>
      <PolicySection title="6. Retention and deletion">
        <p>Information is kept only while needed for the purposes above. Confirming account deletion immediately hides the profile, revokes active sessions, disables push devices, and starts a 30-day hard-deletion process. Owned storage and the authentication identity are removed when the request becomes due. An anonymized completion record may remain. Limited fraud, payment, safety, dispute, or legal-hold records may be retained only when required.</p>
        <p>See the full <Link href="/account-deletion">Account Deletion page</Link>.</p>
      </PolicySection>
      <PolicySection title="7. Member choices and rights">
        <p>Members can edit profile information, control visibility and notifications, block people, report content, download a private JSON copy of account data, and delete the account from Settings. Depending on location, a member may also request access, correction, restriction, objection, portability, or a complaint to a data-protection authority. Identity verification may be required before fulfilling a request.</p>
      </PolicySection>
      <PolicySection title="8. Security, children, and changes">
        <p>KurdLove uses access controls, row-level authorization, private account operations, moderation boundaries, and operational monitoring. No system can promise absolute security. KurdLove is for adults aged 18 or older and is not intended for children. Material policy changes require a new version and, where necessary, renewed in-app consent.</p>
      </PolicySection>
    </PolicyDocument>
  );
}

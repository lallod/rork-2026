import type { Metadata } from "next";
import Link from "next/link";
import { PolicyDocument, PolicySection } from "../../../components/public/PolicyDocument";
import { publicSiteConfig } from "../../../lib/public-site";

export const metadata: Metadata = { title: "Support | KurdLove", description: "Get KurdLove account, safety, technical, payment, privacy, and account deletion help." };

export default function SupportPage() {
  const supportEmail = publicSiteConfig.supportEmail;
  return (
    <PolicyDocument eyebrow="Help" title="KurdLove Support" summary="Use the in-app Help Center for requests connected to a signed-in account. Public contact details are provided here for access and data-rights issues.">
      <PolicySection title="Contact support">
        {supportEmail ? <p>Email <a href={`mailto:${supportEmail}`}>{supportEmail}</a>. Include the account email, device type, app version, a short description, and the approximate time of the issue. Do not email passwords, payment-card details, or unnecessary identity documents.</p> : <p>The final support mailbox has not been configured. This is a release blocker. Signed-in beta users can use <strong>Settings &gt; Help Center</strong> while operator contact details are completed.</p>}
      </PolicySection>
      <PolicySection title="Choose the right path"><ul><li>Account or technical issue: use the in-app Help Center or support email.</li><li>Unsafe user or content: use Report on the relevant profile, chat, post, story, event, service, review, question, or answer, then block the member when appropriate.</li><li>Immediate danger: contact local emergency services. KurdLove support is not an emergency service.</li><li>Privacy or data request: state that the message concerns privacy, access, correction, export, objection, or deletion.</li><li>Purchase issue: include the platform and non-sensitive receipt reference. Apple or Google may control refunds and billing changes.</li></ul></PolicySection>
      <PolicySection title="Self-service controls"><p>Settings includes profile visibility, blocked users, notification preferences, private data export, policy records, and account deletion. See <Link href="/privacy">Privacy</Link> and <Link href="/account-deletion">Account Deletion</Link> for details.</p></PolicySection>
      <PolicySection title="What happens next"><p>Support requests may be routed to account, safety, technical, or payment review. KurdLove may ask for identity or account verification before disclosing or changing private information. Response times depend on urgency, complexity, and available evidence; no fixed response time is promised on this pre-release page.</p></PolicySection>
    </PolicyDocument>
  );
}

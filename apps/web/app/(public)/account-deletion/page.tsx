import type { Metadata } from "next";
import Link from "next/link";
import { PolicyDocument, PolicySection } from "../../../components/public/PolicyDocument";
import { publicSiteConfig } from "../../../lib/public-site";

export const metadata: Metadata = { title: "Delete a KurdLove Account", description: "How to delete a KurdLove account and what happens during the 30-day deletion process." };

export default function AccountDeletionPage() {
  return (
    <PolicyDocument eyebrow="Account control" title="Delete a KurdLove Account" summary="A signed-in member can start deletion directly in the app. The account closes immediately and permanent processing is scheduled for 30 days later.">
      <PolicySection title="Delete in the app"><ol><li>Sign in to the KurdLove account.</li><li>Open <strong>Settings</strong>.</li><li>Open <strong>Delete Account</strong>.</li><li>Read the consequences and confirm <strong>Delete Account</strong>.</li></ol><p>If the connected account service cannot confirm the request, deletion fails closed: the account remains active and the app shows an error instead of pretending the request succeeded.</p></PolicySection>
      <PolicySection title="If you cannot sign in"><p>{publicSiteConfig.supportEmail ? <>Email <a href={`mailto:${publicSiteConfig.supportEmail}`}>{publicSiteConfig.supportEmail}</a> from the account email and request account deletion. Identity verification may be required before the account is changed.</> : <>The public deletion mailbox is not yet configured. This must be completed before store submission. During closed beta, recover access and use the in-app deletion control.</>}</p></PolicySection>
      <PolicySection title="What happens immediately"><ul><li>The public profile is hidden.</li><li>Active sessions are revoked and account access ends.</li><li>Registered push devices are disabled.</li><li>The deletion request enters a protected server-side queue.</li></ul></PolicySection>
      <PolicySection title="What happens after 30 days"><p>When the request becomes due, KurdLove removes storage objects owned by the account and deletes the authentication identity. Related personal app data is deleted or anonymized through the account-deletion boundary. An anonymized completion record identified by a non-reversible subject hash may remain to prove the process completed.</p></PolicySection>
      <PolicySection title="Limited retention"><p>Specific payment, fraud, safety, dispute, abuse-prevention, or legal records may be retained only where required by law or a valid legal hold. Those records are access-restricted and are not kept as a public profile. Draft retention rules are not treated as approved legal policy.</p></PolicySection>
      <PolicySection title="Before deleting"><p>Use <strong>Settings &gt; Data &amp; Access &gt; Download My Data</strong> first if you want a private JSON copy of profile, settings, activity, content, sent messages, billing references, and policy acceptances. The export is private and does not create a public download URL.</p><p>For more detail, read the <Link href="/privacy">Privacy Policy</Link> or visit <Link href="/support">Support</Link>.</p></PolicySection>
    </PolicyDocument>
  );
}

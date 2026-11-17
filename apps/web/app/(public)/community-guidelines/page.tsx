import type { Metadata } from "next";
import Link from "next/link";
import { PolicyDocument, PolicySection } from "../../../components/public/PolicyDocument";

export const metadata: Metadata = { title: "Community Guidelines | KurdLove", description: "KurdLove safety and behavior rules for dating, chat, posts, stories, events, services, reviews, and Q&A." };

export default function CommunityGuidelinesPage() {
  return (
    <PolicyDocument eyebrow="Safety" title="Community Guidelines" summary="Every member, provider, organizer, buyer, seller, author, and reviewer must help keep KurdLove respectful, authentic, and safe.">
      <PolicySection title="Be respectful"><p>No harassment, bullying, degrading conduct, hate, threats, coercion, unwanted sexual content, or targeting people because of identity, religion, gender, origin, disability, or another protected characteristic.</p></PolicySection>
      <PolicySection title="Be authentic"><p>No impersonation, stolen photos, deceptive identity, coordinated fake engagement, misleading services, fabricated reviews, romance scams, financial scams, spam, or manipulation. Synthetic or internal test accounts must never mislead real members or create fake public trust signals.</p></PolicySection>
      <PolicySection title="Protect consent and privacy"><p>Do not publish another person's private information or intimate material without permission. Respect blocks, refusals, dating boundaries, and requests to stop contact. Never attempt to bypass a block through another account.</p></PolicySection>
      <PolicySection title="Keep content lawful and safe"><p>No exploitation, sexual content involving minors, trafficking, illegal goods, weapons threats, malware, dangerous instructions, or content that facilitates violence. KurdLove is for adults, but adult status does not permit abusive or unlawful content.</p></PolicySection>
      <PolicySection title="Use each feature honestly"><ul><li>Dating profiles must reflect the real member and current intent.</li><li>Messages, posts, stories, comments, questions, and answers must not be abusive or deceptive.</li><li>Events must describe the organizer, location, access, price, and safety conditions accurately.</li><li>Services and marketplace-style offers must be lawful, deliverable, and clear about price and responsibility.</li><li>Reviews must describe a genuine experience and disclose relevant conflicts.</li></ul></PolicySection>
      <PolicySection title="Report, block, and get help"><p>Use report for unsafe accounts, messages, posts, stories, comments, questions, services, events, reviews, or other supported content. Use block to stop new direct contact. For immediate danger, contact local emergency services first. Support instructions are on the <Link href="/support">Support page</Link>.</p></PolicySection>
      <PolicySection title="How KurdLove responds"><p>Moderators may preserve evidence, limit distribution, remove content, warn users, restrict features, suspend accounts, permanently remove accounts, and refer credible threats or legally required matters to authorities. Context, severity, history, and risk affect the response. Reporting does not guarantee a particular outcome.</p></PolicySection>
    </PolicyDocument>
  );
}

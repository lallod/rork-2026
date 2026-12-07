import Link from "next/link";
import type { ReactNode } from "react";
import { publicSiteConfig, publicSiteIsReleaseConfigured } from "../../lib/public-site";

const navigation = [
  ["Privacy", "/privacy"],
  ["Terms", "/terms"],
  ["Community rules", "/community-guidelines"],
  ["Support", "/support"],
  ["Delete account", "/account-deletion"],
] as const;

export function PublicSiteChrome({ children }: { children: ReactNode }) {
  return (
    <div className="public-site-shell">
      <header className="public-site-header">
        <Link className="public-site-brand" href="/legal" aria-label="KurdLove legal and support home">
          <span aria-hidden="true">K</span>
          <strong>KurdLove</strong>
        </Link>
        <nav aria-label="Legal and support navigation">
          {navigation.map(([label, href]) => <Link href={href} key={href}>{label}</Link>)}
        </nav>
      </header>
      {!publicSiteIsReleaseConfigured ? (
        <div className="public-site-preflight" role="status">
          Pre-release copy. Final operator identity, country, support email, and public HTTPS origin must be configured before store submission.
        </div>
      ) : null}
      <main className="public-site-main">{children}</main>
      <footer className="public-site-footer">
        <div>
          <strong>KurdLove</strong>
          <span>{publicSiteConfig.legalEntity || "Operator details pending release configuration"}</span>
          {publicSiteConfig.legalCountry ? <span>{publicSiteConfig.legalCountry}</span> : null}
        </div>
        <div>
          <span>Policy version {publicSiteConfig.policyVersion}</span>
          {publicSiteConfig.supportEmail ? <a href={`mailto:${publicSiteConfig.supportEmail}`}>{publicSiteConfig.supportEmail}</a> : <Link href="/support">Support</Link>}
        </div>
      </footer>
    </div>
  );
}

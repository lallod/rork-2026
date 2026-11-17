import type { ReactNode } from "react";
import { publicSiteConfig } from "../../lib/public-site";

export function PolicyDocument({ eyebrow, title, summary, children }: {
  eyebrow: string;
  title: string;
  summary: string;
  children: ReactNode;
}) {
  return (
    <article className="public-policy">
      <header className="public-policy-hero">
        <p>{eyebrow}</p>
        <h1>{title}</h1>
        <div>{summary}</div>
        <dl>
          <div><dt>Version</dt><dd>{publicSiteConfig.policyVersion}</dd></div>
          <div><dt>Applies to</dt><dd>KurdLove mobile app and public services</dd></div>
        </dl>
      </header>
      <div className="public-policy-body">{children}</div>
    </article>
  );
}
export function PolicySection({ title, children }: { title: string; children: ReactNode }) {
  return <section><h2>{title}</h2>{children}</section>;
}

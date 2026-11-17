"use client";

import { useState } from "react";
import { ArrowRightLeft, ChevronDown, ExternalLink, Search, ShieldCheck } from "lucide-react";
import { integrationCatalog } from "./integrationCatalog";
import { adminProjectTarget, type ProviderSettings } from "./providerMetadata";
import styles from "./IntegrationOverview.module.css";

export default function IntegrationOverview({ saved, unavailable }: { saved: ProviderSettings | null; unavailable: boolean }) {
  const [search, setSearch] = useState("");
  const target = adminProjectTarget(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const visible = integrationCatalog.filter(item => `${item.title} ${item.purpose} ${item.plan} ${item.fields.map(field => field.name).join(" ")}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <section className={styles.root} aria-label="Integration setup overview">
    <header><div><h2>Integrations</h2><p>Connected project: <strong>{target.label}</strong>{target.ref ? <code>{target.ref}</code> : null}</p></div><ShieldCheck size={22} aria-hidden="true" /></header>
    <p className={styles.notice}>Provider records use the existing production-labelled row in this project. That label is not proof of a production connection. Saved identifiers and operator checkboxes are not connection or end-to-end test evidence.</p>
    <label className={styles.search}><Search size={18} aria-hidden="true" /><input type="search" aria-label="Search integrations" placeholder="Search integration or field name" value={search} onChange={event => setSearch(event.target.value)} /></label>
    <div role="status" className={styles.count}>{visible.length} / {integrationCatalog.length} integrations</div>
    {visible.map(item => {
      const present = saved && item.storedFields ? item.storedFields.filter(field => typeof saved[field] === "string" && Boolean((saved[field] as string).trim())).length : null;
      return <details key={item.id} className={styles.item} data-integration-id={item.id}>
        <summary><div><strong>{item.title}</strong><span>{item.purpose}</span></div><small>{item.plan}</small><ChevronDown size={18} aria-hidden="true" /></summary>
        <div className={styles.body}>
          <dl className={styles.statuses}>
            <div><dt>Value recorded</dt><dd>{present !== null ? `${present} / ${item.storedFields!.length} identifiers saved` : unavailable ? "Metadata unavailable" : "Not inspected here"}</dd></div>
            <div><dt>Connection checked</dt><dd>Not evidenced here</dd></div>
            <div><dt>Complete flow passed</dt><dd>Not evidenced here</dd></div>
          </dl>
          <dl className={styles.metadata}>
            <div><dt>Responsible role</dt><dd>{item.owner}. Named owner confirmation: H02.</dd></div>
            <div><dt>Credential expiry</dt><dd>{item.expiry}</dd></div>
            <div><dt>Last actual test</dt><dd>No dated test result is supplied by the public identifier contract. Review separate Integration records below; operator references are not automatically verified. Follow {item.plan} in Launch Center.</dd></div>
            <div><dt>Saved metadata</dt><dd>{saved?.updated_at && item.storedFields ? <time dateTime={saved.updated_at}>{new Date(saved.updated_at).toLocaleString("en-GB")}</time> : "Not available"}{saved && item.claimField ? `; operator status: ${String(saved[item.claimField]).replaceAll("_", " ")} (not test proof)` : ""}</dd></div>
          </dl>
          <ul className={styles.fields}>{item.fields.map(field => <li key={field.name}><code>{field.name}</code><span>{field.location}</span>{field.private ? <small>Private: enter only in the provider secret store</small> : null}</li>)}</ul>
          <p className={styles.check}>{item.check}</p>
          <details className={styles.handover} data-handover-id={item.id}>
            <summary><ArrowRightLeft size={17} aria-hidden="true" /><strong>Account change guide</strong><ChevronDown size={17} aria-hidden="true" /></summary>
            <p>Super admin coordinates the handover; the provider account owner authorizes it. No account transfer, credential change or activation happens here. Keep provider MFA enabled.</p>
            <dl className={styles.handoverIdentity}><dt>Confirm the target</dt><dd>{item.handover.identity}</dd></dl>
            <ol className={styles.handoverSteps}>
              <li><strong>Prepare access and recovery</strong><p>{item.handover.prepare}</p></li>
              <li><strong>Change at the provider</strong><p>{item.handover.change}</p></li>
              <li><strong>Verify before retiring old access</strong><p>{item.handover.recovery}</p></li>
            </ol>
            <p>Record the confirmed owner, expiry and dated test references in Integration records. Keep earlier history. A saved owner or public identifier is not proof that a handover passed; passwords and private keys never belong in these records.</p>
            <div className={styles.links}><a href={item.handover.docs} target="_blank" rel="noopener noreferrer">Official account guidance <ExternalLink size={15} aria-hidden="true" /></a></div>
          </details>
          <div className={styles.links}><a href={item.portal === "supabase" ? target.portal : item.portal} target="_blank" rel="noopener noreferrer">Open provider <ExternalLink size={15} aria-hidden="true" /></a><a href={item.docs} target="_blank" rel="noopener noreferrer">Official setup guide <ExternalLink size={15} aria-hidden="true" /></a></div>
        </div>
      </details>;
    })}
    {!visible.length ? <p>No integrations match this search.</p> : null}
  </section>;
}

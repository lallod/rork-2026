"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { getSupabaseClient } from "../../lib/supabase/client";
import IntegrationOverview from "./IntegrationOverview";
import IntegrationAssurance from "./IntegrationAssurance";
import IntegrationAccounts from "./IntegrationAccounts";
import { providerDefaults, providerReadColumns, providerBuildValues, providerPayload, providerValidation, readProviderSettings, type ProviderSettings, type ProviderStatus } from "./providerMetadata";
import styles from "./IntegrationOverview.module.css";

type AdminSupabaseClient = ReturnType<typeof getSupabaseClient>;
const emptySettings: ProviderSettings = {
  ...providerDefaults,
  environment: "production",
  updated_at: "",
};

const statusOptions: Array<{ value: ProviderStatus; label: string }> = [
  { value: "not_started", label: "Not started" },
  { value: "in_progress", label: "In progress" },
  { value: "configured", label: "Configured, not verified" },
  { value: "verified", label: "Operator marked verified (not test proof)" },
  { value: "blocked", label: "Blocked" },
];

function textValue(value: string | null) {
  return value ?? "";
}

export default function ProviderIntegrations({ client, adminRole, adminUserId }: { client: AdminSupabaseClient; adminRole: string; adminUserId: string }) {
  const [saved, setSaved] = useState<ProviderSettings | null>(null);
  const [draft, setDraft] = useState<ProviderSettings>(emptySettings);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const saveLock = useRef<number | null>(null);
  const canEdit = adminRole === "super_admin";

  const load = useCallback(async () => {
    const request = ++generation.current;
    saveLock.current = null;
    setIsSaving(false);
    setIsLoading(true);
    setError(null);
    setMessage(null);
    setSaved(null);
    setDraft(emptySettings);
    try {
      const result = await client.from("release_provider_settings").select(providerReadColumns).eq("environment", "production").maybeSingle();
      if (request !== generation.current) return;
      if (result.error || !result.data) throw new Error("Provider metadata unavailable.");
      const row = readProviderSettings(result.data);
      setSaved(row); setDraft(row);
    } catch {
      if (request === generation.current) setError("Provider metadata could not be loaded safely. Check access and the existing record, then retry. No data was changed.");
    } finally {
      if (request === generation.current) setIsLoading(false);
    }
  }, [client]);

  useEffect(() => { void load(); return () => { generation.current += 1; }; }, [load]);

  const hasChanges = useMemo(() => Boolean(saved && JSON.stringify(saved) !== JSON.stringify(draft)), [draft, saved]);
  const validationErrors = useMemo(() => providerValidation(draft), [draft]);

  function update<K extends keyof ProviderSettings>(key: K, value: ProviderSettings[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    if (!canEdit || !saved || !hasChanges || saveLock.current !== null || validationErrors.length) return;
    const request = generation.current;
    saveLock.current = request;
    setIsSaving(true);
    setMessage(null);
    setError(null);
    try {
      const payload = providerPayload(draft, saved);
      const result = await client.rpc("admin_update_release_provider_settings", { payload });
      if (request !== generation.current) return;
      if (result.error || !result.data) throw new Error("Provider save failed.");
      const row = readProviderSettings(result.data);
      setSaved(row); setDraft(row);
      setMessage("Provider setup saved to the audit log. This is not a connection test.");
    } catch {
      if (request === generation.current) setError("Could not confirm the provider save. Your draft is retained; retry or review the existing record.");
    } finally {
      if (saveLock.current === request) saveLock.current = null;
      if (request === generation.current) setIsSaving(false);
    }
  }

  async function copyDeploymentValues() {
    if (!saved || hasChanges || isSaving) return;
    const request = generation.current;
    try {
      await navigator.clipboard.writeText(providerBuildValues(saved));
      if (request === generation.current) setMessage("Saved public build values copied. Activation flags remain false; select the correct target before use.");
    } catch { if (request === generation.current) setError("Could not copy the saved public build values. No settings were changed."); }
  }

  return (
    <section className="admin-provider-integrations" aria-label="Provider integrations">
      <IntegrationOverview saved={saved} unavailable={!saved || isLoading} />
      <IntegrationAccounts client={client} adminRole={adminRole} adminUserId={adminUserId} />
      <IntegrationAssurance client={client} adminRole={adminRole} adminUserId={adminUserId} />
      {isLoading ? <p role="status">Loading provider setup...</p> : null}
      {!canEdit ? <div className="admin-release-alert warning"><strong>Read-only</strong><span>Only a super admin can change provider setup.</span></div> : null}
      {message ? <div className="admin-release-alert success" role="status"><strong>Update</strong><span>{message}</span></div> : null}
      {error ? <div className="admin-release-alert danger" role="alert"><strong>Action required</strong><span>{error}</span></div> : null}
      <button type="button" className={styles.action} onClick={() => void load()} disabled={isLoading || isSaving || hasChanges}><RefreshCw size={16} aria-hidden="true" />Refresh provider metadata</button>
      <details className={styles.editor}>
      <summary>Public identifier form: Google, Apple and RevenueCat</summary>
      <p>Public identifiers only. Responsibility, expiry and test references use the separate integration records above. Never paste credentials into notes.</p>
      <fieldset disabled={!canEdit || isSaving || isLoading || !saved}>
      <div className="admin-provider-grid">
        <section className="admin-release-panel">
          <div className="admin-release-panel-head"><div><span>G</span><h3>Google sign-in</h3></div><small>Buttons appear after a verified build</small></div>
          <div className="admin-release-form">
            <label><span>Status</span><select value={draft.google_status} onChange={(event) => update("google_status", event.target.value as ProviderStatus)} disabled={!canEdit}>{statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
            <label><span>Web client ID</span><input value={textValue(draft.google_web_client_id)} onChange={(event) => update("google_web_client_id", event.target.value)} disabled={!canEdit} /></label>
            <label><span>iOS client ID</span><input value={textValue(draft.google_ios_client_id)} onChange={(event) => update("google_ios_client_id", event.target.value)} disabled={!canEdit} /></label>
            <label><span>Android client ID</span><input value={textValue(draft.google_android_client_id)} onChange={(event) => update("google_android_client_id", event.target.value)} disabled={!canEdit} /></label>
            <label className="admin-provider-check"><input type="checkbox" checked={draft.google_supabase_provider_configured} onChange={(event) => update("google_supabase_provider_configured", event.target.checked)} disabled={!canEdit} /><span>Supabase Google provider configured</span></label>
          </div>
          <a className="admin-release-build-link" href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">Open Google credentials</a>
        </section>

        <section className="admin-release-panel">
          <div className="admin-release-panel-head"><div><span>A</span><h3>Apple sign-in</h3></div><small>Private key stays outside this form</small></div>
          <div className="admin-release-form">
            <label><span>Status</span><select value={draft.apple_status} onChange={(event) => update("apple_status", event.target.value as ProviderStatus)} disabled={!canEdit}>{statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
            <label><span>Services ID</span><input value={textValue(draft.apple_services_id)} onChange={(event) => update("apple_services_id", event.target.value)} disabled={!canEdit} /></label>
            <label><span>Team ID</span><input value={textValue(draft.apple_team_id)} onChange={(event) => update("apple_team_id", event.target.value)} disabled={!canEdit} /></label>
            <label><span>Key ID</span><input value={textValue(draft.apple_key_id)} onChange={(event) => update("apple_key_id", event.target.value)} disabled={!canEdit} /></label>
            <label className="admin-provider-check"><input type="checkbox" checked={draft.apple_supabase_provider_configured} onChange={(event) => update("apple_supabase_provider_configured", event.target.checked)} disabled={!canEdit} /><span>Supabase Apple provider configured</span></label>
          </div>
          <a className="admin-release-build-link" href="https://developer.apple.com/account/resources/identifiers/list" target="_blank" rel="noreferrer">Open Apple identifiers</a>
        </section>

        <section className="admin-release-panel admin-provider-payment">
          <div className="admin-release-panel-head"><div><span>P</span><h3>RevenueCat and stores</h3></div><small>Payments stay disabled until receipts are verified</small></div>
          <div className="admin-release-form two-column">
            <label><span>Status</span><select value={draft.payment_status} onChange={(event) => update("payment_status", event.target.value as ProviderStatus)} disabled={!canEdit}>{statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
            <label><span>Offering ID</span><input value={draft.revenuecat_offering_id} onChange={(event) => update("revenuecat_offering_id", event.target.value)} disabled={!canEdit} /></label>
            <label><span>iOS public SDK key</span><input value={textValue(draft.revenuecat_ios_public_api_key)} onChange={(event) => update("revenuecat_ios_public_api_key", event.target.value)} disabled={!canEdit} /></label>
            <label><span>Android public SDK key</span><input value={textValue(draft.revenuecat_android_public_api_key)} onChange={(event) => update("revenuecat_android_public_api_key", event.target.value)} disabled={!canEdit} /></label>
            <label><span>Premium product ID</span><input value={textValue(draft.revenuecat_premium_product_id)} onChange={(event) => update("revenuecat_premium_product_id", event.target.value)} disabled={!canEdit} /></label>
            <label><span>Gold product ID</span><input value={textValue(draft.revenuecat_gold_product_id)} onChange={(event) => update("revenuecat_gold_product_id", event.target.value)} disabled={!canEdit} /></label>
            <label><span>Premium entitlement</span><input value={draft.revenuecat_premium_entitlement_id} onChange={(event) => update("revenuecat_premium_entitlement_id", event.target.value)} disabled={!canEdit} /></label>
            <label><span>Gold entitlement</span><input value={draft.revenuecat_gold_entitlement_id} onChange={(event) => update("revenuecat_gold_entitlement_id", event.target.value)} disabled={!canEdit} /></label>
          </div>
          <div className="admin-provider-checks">
            <label><input type="checkbox" checked={draft.store_products_configured} onChange={(event) => update("store_products_configured", event.target.checked)} disabled={!canEdit} /><span>Apple and Google store products configured</span></label>
            <label><input type="checkbox" checked={draft.payment_webhook_secret_configured} onChange={(event) => update("payment_webhook_secret_configured", event.target.checked)} disabled={!canEdit} /><span>Signed webhook secret configured outside admin</span></label>
            <label><input type="checkbox" checked={draft.receipt_lifecycle_verified} onChange={(event) => update("receipt_lifecycle_verified", event.target.checked)} disabled={!canEdit} /><span>Purchase, restore, renewal, refund, and cancellation verified</span></label>
          </div>
          <div className="admin-provider-links"><a href="https://app.revenuecat.com/" target="_blank" rel="noreferrer">RevenueCat</a><a href="https://appstoreconnect.apple.com/" target="_blank" rel="noreferrer">App Store Connect</a><a href="https://play.google.com/console/" target="_blank" rel="noreferrer">Play Console</a></div>
        </section>
      </div>

      <label className="admin-provider-notes"><span>Operator notes, no passwords or secrets</span><textarea rows={3} value={draft.notes} onChange={(event) => update("notes", event.target.value)} disabled={!canEdit} maxLength={4000} /></label>
      {validationErrors.length ? <div role="alert">{validationErrors.map(item => <p key={item}>{item}</p>)}</div> : null}
      <div className="admin-release-savebar"><button type="button" className="secondary" onClick={() => void copyDeploymentValues()} disabled={!saved || hasChanges || isSaving}>Copy non-secret build values</button><button type="button" onClick={() => void save()} disabled={!canEdit || !saved || !hasChanges || isSaving || validationErrors.length > 0}>{isSaving ? "Saving..." : "Save provider setup"}</button></div>
      <p className="admin-provider-secret-note">Never paste Apple private keys, RevenueCat secret keys, webhook authorization values, Supabase service-role keys, or store credentials here.</p>
      </fieldset>
      </details>
    </section>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getSupabaseClient } from "../../lib/supabase/client";
import ServiceListingBilling from "./ServiceListingBilling";
import ProviderIntegrations from "./ProviderIntegrations";
import { adminProjectTarget } from "./providerMetadata";
import OperatorProfile from "./OperatorProfile";
import type { OperatorSnapshot } from "./operatorProfileModel";

type AdminSupabaseClient = ReturnType<typeof getSupabaseClient>;

type ReleaseStage = "draft" | "internal" | "candidate" | "production";
type NativeBuildStatus = "not_started" | "queued" | "in_progress" | "finished" | "failed" | "canceled" | "expired";

type ReleaseSettingsRow = {
  environment: string;
  release_stage: ReleaseStage;
  legal_entity_name: string | null;
  legal_country: string | null;
  support_email: string | null;
  public_origin: string | null;
  primary_locale: string;
  public_locales: string[];
  app_version: string;
  ios_bundle_id: string;
  ios_build_number: string | null;
  ios_build_id: string | null;
  ios_build_status: NativeBuildStatus;
  android_package_name: string;
  android_version_code: number | null;
  android_build_id: string | null;
  android_build_status: NativeBuildStatus;
  release_commit_sha: string | null;
  notes: string;
  updated_at: string;
};

type FeatureFlagRow = {
  key: string;
  label: string;
  description: string | null;
  enabled: boolean;
  metadata: Record<string, unknown> | null;
};

type LaunchTaskRow = {
  slug: string;
  title: string;
  status: string;
  priority: string;
};

type ReleaseDraft = {
  releaseStage: ReleaseStage;
  legalEntityName: string;
  legalCountry: string;
  supportEmail: string;
  publicOrigin: string;
  appVersion: string;
  iosBundleId: string;
  iosBuildNumber: string;
  iosBuildId: string;
  iosBuildStatus: NativeBuildStatus;
  androidPackageName: string;
  androidVersionCode: string;
  androidBuildId: string;
  androidBuildStatus: NativeBuildStatus;
  releaseCommitSha: string;
  notes: string;
};

type ReleaseSettingsProps = {
  client: AdminSupabaseClient;
  adminRole: string;
  adminUserId: string;
  onNavigate: (section: string) => void;
};

const safetyFlagKeys = ["payments_enabled", "push_delivery_enabled", "story_video_uploads"];

const emptyDraft: ReleaseDraft = {
  releaseStage: "draft",
  legalEntityName: "",
  legalCountry: "",
  supportEmail: "",
  publicOrigin: "",
  appVersion: "1.0.0",
  iosBundleId: "com.kurdlove.app",
  iosBuildNumber: "",
  iosBuildId: "",
  iosBuildStatus: "not_started",
  androidPackageName: "com.kurdlove.app",
  androidVersionCode: "",
  androidBuildId: "",
  androidBuildStatus: "not_started",
  releaseCommitSha: "",
  notes: "",
};

function toDraft(row: ReleaseSettingsRow): ReleaseDraft {
  return {
    releaseStage: row.release_stage,
    legalEntityName: row.legal_entity_name ?? "",
    legalCountry: row.legal_country ?? "",
    supportEmail: row.support_email ?? "",
    publicOrigin: row.public_origin ?? "",
    appVersion: row.app_version,
    iosBundleId: row.ios_bundle_id,
    iosBuildNumber: row.ios_build_number ?? "",
    iosBuildId: row.ios_build_id ?? "",
    iosBuildStatus: row.ios_build_status,
    androidPackageName: row.android_package_name,
    androidVersionCode: row.android_version_code ? String(row.android_version_code) : "",
    androidBuildId: row.android_build_id ?? "",
    androidBuildStatus: row.android_build_status,
    releaseCommitSha: row.release_commit_sha ?? "",
    notes: row.notes ?? "",
  };
}

function isValidHttpsOrigin(value: string) {
  if (!value.trim()) return false;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:"
      && url.username === ""
      && url.password === ""
      && (url.pathname === "/" || url.pathname === "")
      && url.search === ""
      && url.hash === "";
  } catch {
    return false;
  }
}

function taskIsClosed(task: LaunchTaskRow) {
  return task.status === "done" || task.status === "not_applicable";
}

function settingIsPresent(value: string) {
  return value.trim().length > 0;
}

function expoBuildUrl(buildId: string) {
  const normalized = buildId.trim();
  return /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(normalized)
    ? `https://expo.dev/accounts/lallo/projects/kurdlove/builds/${normalized}`
    : "";
}

const buildStatusOptions: Array<{ value: NativeBuildStatus; label: string }> = [
  { value: "not_started", label: "Not started" },
  { value: "queued", label: "Queued" },
  { value: "in_progress", label: "In progress" },
  { value: "finished", label: "Finished" },
  { value: "failed", label: "Failed" },
  { value: "canceled", label: "Canceled" },
  { value: "expired", label: "Expired" },
];

export default function ReleaseSettings({ client, adminRole, adminUserId, onNavigate }: ReleaseSettingsProps) {
  const [draft, setDraft] = useState<ReleaseDraft>(emptyDraft);
  const [savedRow, setSavedRow] = useState<ReleaseSettingsRow | null>(null);
  const [flags, setFlags] = useState<FeatureFlagRow[]>([]);
  const [tasks, setTasks] = useState<LaunchTaskRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [operatorEditing, setOperatorEditing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canEdit = adminRole === "super_admin";
  const projectTarget = adminProjectTarget(process.env.NEXT_PUBLIC_SUPABASE_URL);

  const operatorSaved = useCallback((snapshot: OperatorSnapshot) => {
    const identity = snapshot.draft;
    setSavedRow(current => current ? { ...current, legal_entity_name: identity.legal_entity_name,
      legal_country: identity.legal_country, support_email: identity.support_email, updated_at: snapshot.updatedAt } : current);
    setDraft(current => ({ ...current, legalEntityName: identity.legal_entity_name,
      legalCountry: identity.legal_country, supportEmail: identity.support_email }));
  }, []);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [settingsResult, flagsResult, tasksResult] = await Promise.all([
        client.from("release_settings").select("*").eq("environment", "production").maybeSingle(),
        client.from("feature_flags").select("key,label,description,enabled,metadata").in("key", safetyFlagKeys),
        client.from("admin_launch_tasks").select("slug,title,status,priority").order("sort_order"),
      ]);

      if (settingsResult.error) throw settingsResult.error;
      if (flagsResult.error) throw flagsResult.error;
      if (tasksResult.error) throw tasksResult.error;
      if (!settingsResult.data) throw new Error("Production release settings are not initialized.");

      const row = settingsResult.data as ReleaseSettingsRow;
      setSavedRow(row);
      setDraft(toDraft(row));
      setFlags((flagsResult.data ?? []) as FeatureFlagRow[]);
      setTasks((tasksResult.data ?? []) as LaunchTaskRow[]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load release settings.");
    } finally {
      setIsLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const validationErrors = useMemo(() => {
    const errors: string[] = [];
    if (draft.supportEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.supportEmail.trim())) {
      errors.push("Support email must be a valid monitored mailbox.");
    }
    if (draft.publicOrigin && !isValidHttpsOrigin(draft.publicOrigin)) {
      errors.push("Public origin must be one HTTPS origin without a path, query, or fragment.");
    }
    if (!/^\d+\.\d+\.\d+([+-][A-Za-z0-9.-]+)?$/.test(draft.appVersion.trim())) {
      errors.push("App version must use semantic version format, for example 1.0.0.");
    }
    if (!/^[A-Za-z0-9]+([.-][A-Za-z0-9]+)+$/.test(draft.iosBundleId.trim())) {
      errors.push("The iOS bundle identifier is invalid.");
    }
    if (!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(draft.androidPackageName.trim())) {
      errors.push("The Android package name is invalid.");
    }
    if (draft.androidVersionCode && (!/^\d+$/.test(draft.androidVersionCode) || Number(draft.androidVersionCode) < 1)) {
      errors.push("Android version code must be a positive whole number.");
    }
    if (draft.releaseCommitSha && !/^[0-9a-f]{7,40}$/i.test(draft.releaseCommitSha.trim())) {
      errors.push("Release commit must be a 7 to 40 character Git SHA.");
    }
    if (draft.iosBuildStatus !== "not_started" && !draft.iosBuildId.trim()) {
      errors.push("iOS build ID is required after a build has started.");
    }
    if (draft.androidBuildStatus !== "not_started" && !draft.androidBuildId.trim()) {
      errors.push("Android build ID is required after a build has started.");
    }
    if (draft.iosBuildStatus === "finished" && !draft.iosBuildNumber.trim()) {
      errors.push("iOS build number is required for a finished build.");
    }
    if (draft.androidBuildStatus === "finished" && !draft.androidVersionCode.trim()) {
      errors.push("Android version code is required for a finished build.");
    }
    return errors;
  }, [draft]);

  const requiredSettings = useMemo(() => [
    { label: "Legal entity", ready: settingIsPresent(draft.legalEntityName) },
    { label: "Legal country", ready: settingIsPresent(draft.legalCountry) },
    { label: "Support mailbox", ready: settingIsPresent(draft.supportEmail) && !validationErrors.some((item) => item.startsWith("Support email")) },
    { label: "Public HTTPS origin", ready: isValidHttpsOrigin(draft.publicOrigin) },
    { label: "App version", ready: settingIsPresent(draft.appVersion) },
    { label: "iOS bundle ID", ready: settingIsPresent(draft.iosBundleId) },
    { label: "iOS build number", ready: settingIsPresent(draft.iosBuildNumber) },
    { label: "iOS build ID", ready: settingIsPresent(draft.iosBuildId) },
    { label: "iOS build finished", ready: draft.iosBuildStatus === "finished" },
    { label: "Android package", ready: settingIsPresent(draft.androidPackageName) },
    { label: "Android version code", ready: settingIsPresent(draft.androidVersionCode) },
    { label: "Android build ID", ready: settingIsPresent(draft.androidBuildId) },
    { label: "Android build finished", ready: draft.androidBuildStatus === "finished" },
    { label: "Immutable commit", ready: settingIsPresent(draft.releaseCommitSha) },
  ], [draft, validationErrors]);

  const readySettings = requiredSettings.filter((item) => item.ready).length;
  const openCriticalTasks = tasks.filter((task) => task.priority === "critical" && !taskIsClosed(task));
  const enabledSafetyFlags = flags.filter((flag) => flag.enabled);
  const hasChanges = savedRow ? JSON.stringify(draft) !== JSON.stringify(toDraft(savedRow)) : false;
  const publicOrigin = isValidHttpsOrigin(draft.publicOrigin) ? draft.publicOrigin.trim().replace(/\/$/, "") : "";
  const iosBuildUrl = expoBuildUrl(draft.iosBuildId);
  const androidBuildUrl = expoBuildUrl(draft.androidBuildId);

  async function save() {
    if (!canEdit || validationErrors.length || isSaving) return;
    setIsSaving(true);
    setMessage(null);
    setError(null);
    try {
      const { data, error: saveError } = await client.rpc("admin_update_release_settings", {
        payload: {
          release_stage: draft.releaseStage,
          public_origin: draft.publicOrigin,
          app_version: draft.appVersion,
          ios_bundle_id: draft.iosBundleId,
          ios_build_number: draft.iosBuildNumber,
          ios_build_id: draft.iosBuildId,
          ios_build_status: draft.iosBuildStatus,
          android_package_name: draft.androidPackageName,
          android_version_code: draft.androidVersionCode,
          android_build_id: draft.androidBuildId,
          android_build_status: draft.androidBuildStatus,
          release_commit_sha: draft.releaseCommitSha,
          notes: draft.notes,
        },
      });
      if (saveError) throw saveError;
      const row = data as ReleaseSettingsRow;
      setSavedRow(row);
      setDraft(toDraft(row));
      setMessage("Release settings saved and written to the admin audit log.");
    } catch (saveFailure) {
      setError(saveFailure instanceof Error ? saveFailure.message : "Could not save release settings.");
    } finally {
      setIsSaving(false);
    }
  }

  async function copyDeploymentSummary() {
    const summary = [
      `NEXT_PUBLIC_KURDLOVE_PUBLIC_ORIGIN=${publicOrigin || "[required]"}`,
      `NEXT_PUBLIC_KURDLOVE_SUPPORT_EMAIL=${draft.supportEmail || "[required]"}`,
      `NEXT_PUBLIC_KURDLOVE_LEGAL_ENTITY=${draft.legalEntityName || "[required]"}`,
      `NEXT_PUBLIC_KURDLOVE_LEGAL_COUNTRY=${draft.legalCountry || "[required]"}`,
      `EXPO_PUBLIC_PUBLIC_SITE_URL=${publicOrigin || "[required]"}`,
      "EXPO_PUBLIC_PAYMENTS_ENABLED=false",
      `RELEASE_COMMIT=${draft.releaseCommitSha || "[required]"}`,
    ].join("\n");
    await navigator.clipboard.writeText(summary);
    setMessage("Non-secret deployment summary copied. Provider secrets are intentionally excluded.");
  }

  if (isLoading) {
    return <div className="admin-release-loading" role="status">Loading audited release settings...</div>;
  }

  return (
    <section className="admin-release-settings" aria-label="Release settings">
      <header className="admin-release-hero">
        <div>
          <p className="admin-v2-eyebrow">Release record / {projectTarget.label}</p>
          <h2>Release Settings</h2>
          <p>One source of truth for the public operator, launch language, app identity, signed builds, and immutable release commit.</p>
        </div>
        <div className="admin-release-hero-status">
          <span className={`admin-release-stage ${draft.releaseStage}`}>{draft.releaseStage}</span>
          <strong>{readySettings}/{requiredSettings.length}</strong>
          <small>required settings complete</small>
        </div>
      </header>

      {!canEdit ? (
        <div className="admin-release-alert warning" role="status">
          <strong>Read-only for this role</strong>
          <span>All admins can inspect release state. Only an active real super admin can change production identity or build references.</span>
        </div>
      ) : null}
      {message ? <div className="admin-release-alert success" role="status"><strong>Saved</strong><span>{message}</span></div> : null}
      {error ? <div className="admin-release-alert danger" role="alert"><strong>Action required</strong><span>{error}</span></div> : null}

      <div className="admin-release-summary" aria-label="Release readiness summary">
        <div>
          <span>Configuration</span>
          <strong>{requiredSettings.length - readySettings}</strong>
          <small>missing values</small>
        </div>
        <div>
          <span>Historical server gates</span>
          <strong>{openCriticalTasks.length}</strong>
          <small>open tasks</small>
        </div>
        <div>
          <span>Safety gates</span>
          <strong>{enabledSafetyFlags.length}</strong>
          <small>restricted flags enabled</small>
        </div>
        <div>
          <span>Recorded release locales</span>
          <strong>{savedRow?.public_locales?.length ?? "--"}</strong>
          <small>Saved metadata, not app coverage</small>
        </div>
      </div>

      <ServiceListingBilling key={`listings-${adminUserId}`} client={client} adminRole={adminRole} adminUserId={adminUserId} />
      <ProviderIntegrations key={adminUserId} client={client} adminRole={adminRole} adminUserId={adminUserId} />

      <div className="admin-release-layout">
        <div className="admin-release-main">
          <section className="admin-release-panel">
            <div className="admin-release-panel-head">
              <div><span>01</span><h3>Public operator</h3></div>
              <small>Operator draft / publication is separate</small>
            </div>
            <OperatorProfile client={client} adminRole={adminRole} adminUserId={adminUserId} onSaved={operatorSaved} onEditingChange={setOperatorEditing} />
            <div className="admin-release-form two-column">
              <label>
                <span>Permanent HTTPS origin</span>
                <input value={draft.publicOrigin} onChange={(event) => setDraft((current) => ({ ...current, publicOrigin: event.target.value }))} disabled={!canEdit} placeholder="https://kurdlove.example" />
              </label>
            </div>
            <div className="admin-release-url-list">
              {["privacy", "terms", "community-guidelines", "support", "account-deletion"].map((path) => (
                <a key={path} href={publicOrigin ? `${publicOrigin}/${path}` : undefined} target="_blank" rel="noreferrer" aria-disabled={!publicOrigin} onClick={(event) => { if (!publicOrigin) event.preventDefault(); }}>
                  <span>/{path}</span><strong>{publicOrigin ? "Open" : "Needs origin"}</strong>
                </a>
              ))}
            </div>
          </section>

          <section className="admin-release-panel">
            <div className="admin-release-panel-head">
              <div><span>02</span><h3>Language and scope</h3></div>
              <small>Store promises must match the shipped UI</small>
            </div>
            <div className="admin-release-language-boundary">
              <div><span>Implemented app interface</span><strong>English (United States) and Kurdish Sorani</strong><small>English LTR / Sorani RTL; H05 and device acceptance remain separate</small></div>
              <div><span>Saved release locales</span><strong>{savedRow?.public_locales?.join(", ") || "Not available"}</strong><small>Stored release metadata; reconcile under C02 before activation</small></div>
            </div>
            <p className="admin-release-guidance">The locked plan remains authoritative. Stored release locales do not remove an implemented language or prove human review and signed-device acceptance.</p>
          </section>

          <section className="admin-release-panel">
            <div className="admin-release-panel-head">
              <div><span>03</span><h3>Immutable app identity</h3></div>
              <small>Attach exact signed artifacts to one Git commit</small>
            </div>
            <div className="admin-release-form two-column">
              <label><span>App version</span><input value={draft.appVersion} onChange={(event) => setDraft((current) => ({ ...current, appVersion: event.target.value }))} disabled={!canEdit} /></label>
              <label><span>Release commit SHA</span><input value={draft.releaseCommitSha} onChange={(event) => setDraft((current) => ({ ...current, releaseCommitSha: event.target.value }))} disabled={!canEdit} placeholder="Git commit" /></label>
              <label><span>iOS bundle identifier</span><input value={draft.iosBundleId} onChange={(event) => setDraft((current) => ({ ...current, iosBundleId: event.target.value }))} disabled={!canEdit} /></label>
              <label><span>iOS build number</span><input value={draft.iosBuildNumber} onChange={(event) => setDraft((current) => ({ ...current, iosBuildNumber: event.target.value }))} disabled={!canEdit} placeholder="1" /></label>
              <label><span>iOS build status</span><select value={draft.iosBuildStatus} onChange={(event) => setDraft((current) => ({ ...current, iosBuildStatus: event.target.value as NativeBuildStatus }))} disabled={!canEdit}>{buildStatusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
              <label className="wide"><span>iOS EAS/TestFlight build ID</span><input value={draft.iosBuildId} onChange={(event) => setDraft((current) => ({ ...current, iosBuildId: event.target.value }))} disabled={!canEdit} placeholder="Enter when EAS creates the build" />{iosBuildUrl ? <a className="admin-release-build-link" href={iosBuildUrl} target="_blank" rel="noreferrer">Open iOS build in Expo</a> : <small>No verified Expo build link yet.</small>}</label>
              <label><span>Android package name</span><input value={draft.androidPackageName} onChange={(event) => setDraft((current) => ({ ...current, androidPackageName: event.target.value }))} disabled={!canEdit} /></label>
              <label><span>Android version code</span><input inputMode="numeric" value={draft.androidVersionCode} onChange={(event) => setDraft((current) => ({ ...current, androidVersionCode: event.target.value }))} disabled={!canEdit} placeholder="2" /></label>
              <label><span>Android build status</span><select value={draft.androidBuildStatus} onChange={(event) => setDraft((current) => ({ ...current, androidBuildStatus: event.target.value as NativeBuildStatus }))} disabled={!canEdit}>{buildStatusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
              <label className="wide"><span>Android EAS/Play build ID</span><input value={draft.androidBuildId} onChange={(event) => setDraft((current) => ({ ...current, androidBuildId: event.target.value }))} disabled={!canEdit} placeholder="Enter when EAS creates the build" />{androidBuildUrl ? <a className="admin-release-build-link" href={androidBuildUrl} target="_blank" rel="noreferrer">Open Android build in Expo</a> : <small>No verified Expo build link yet.</small>}</label>
            </div>
          </section>

          <section className="admin-release-panel">
            <div className="admin-release-panel-head">
              <div><span>04</span><h3>Release decision</h3></div>
              <small>Production is database-blocked while critical tasks remain</small>
            </div>
            <div className="admin-release-form">
              <label>
                <span>Release stage</span>
                <select value={draft.releaseStage} onChange={(event) => setDraft((current) => ({ ...current, releaseStage: event.target.value as ReleaseStage }))} disabled={!canEdit}>
                  <option value="draft">Draft</option>
                  <option value="internal">Internal testing</option>
                  <option value="candidate">Release candidate</option>
                  <option value="production">Public production</option>
                </select>
                <small>Candidate requires complete operator and build identity. Production additionally requires every critical launch task to be closed.</small>
              </label>
              <label>
                <span>Operator notes</span>
                <textarea rows={4} value={draft.notes} onChange={(event) => setDraft((current) => ({ ...current, notes: event.target.value }))} disabled={!canEdit} placeholder="Decision context only. Never store passwords, tokens, or private credentials." />
              </label>
            </div>
            {validationErrors.length ? (
              <div className="admin-release-validation" role="alert">
                {validationErrors.map((item) => <span key={item}>{item}</span>)}
              </div>
            ) : null}
            <div className="admin-release-savebar">
              <button type="button" className="secondary" onClick={() => void copyDeploymentSummary()} disabled={!publicOrigin}>Copy deployment summary</button>
              <button type="button" onClick={() => void save()} disabled={!canEdit || !hasChanges || isSaving || validationErrors.length > 0}>{isSaving ? "Saving..." : "Save audited settings"}</button>
            </div>
          </section>
        </div>

        <aside className="admin-release-aside">
          <section className="admin-release-checklist">
            <div className="admin-release-panel-head"><div><span>QA</span><h3>Required values</h3></div></div>
            {requiredSettings.map((item) => <div key={item.label} className={item.ready ? "ready" : "missing"}><i aria-hidden="true">{item.ready ? "OK" : "--"}</i><span>{item.label}</span></div>)}
          </section>

          <section className="admin-release-checklist">
            <div className="admin-release-panel-head"><div><span>FG</span><h3>Safety flags</h3></div></div>
            {flags.map((flag) => (
              <div key={flag.key} className={flag.enabled ? "danger" : "ready"}>
                <i aria-hidden="true">{flag.enabled ? "ON" : "OFF"}</i>
                <span><strong>{flag.label}</strong><small>{flag.enabled ? "Requires verified provider/device evidence" : "Safely disabled"}</small></span>
              </div>
            ))}
            <button type="button" className="admin-release-link-button" onClick={() => onNavigate("master-data")}>Open audited feature flags</button>
          </section>

          <section className="admin-release-checklist">
            <div className="admin-release-panel-head"><div><span>GT</span><h3>Historical server gates</h3></div></div>
            {tasks.slice(0, 8).map((task) => (
              <div key={task.slug} className={taskIsClosed(task) ? "ready" : "missing"}>
                <i aria-hidden="true">{taskIsClosed(task) ? "OK" : "--"}</i>
                <span><strong>{task.title}</strong><small>{task.status.replaceAll("_", " ")}</small></span>
              </div>
            ))}
            <button type="button" className="admin-release-link-button" onClick={() => onNavigate("launch-center")}>Open all launch tasks</button>
          </section>

          <section className="admin-release-providers">
            <h3>Provider consoles</h3>
            <a href="https://expo.dev/accounts/lallo/projects/kurdlove/builds" target="_blank" rel="noreferrer">Expo builds <span>Open</span></a>
            <a href="https://appstoreconnect.apple.com/" target="_blank" rel="noreferrer">App Store Connect <span>Open</span></a>
            <a href="https://play.google.com/console/" target="_blank" rel="noreferrer">Google Play Console <span>Open</span></a>
            <a href={projectTarget.portal} target="_blank" rel="noopener noreferrer">Supabase project: {projectTarget.label} <span>Open</span></a>
          </section>
        </aside>
      </div>

      <footer className="admin-release-footer">
        <span>Last database update: {savedRow?.updated_at ? new Date(savedRow.updated_at).toLocaleString("en") : "not available"}</span>
        <button type="button" onClick={() => void load()} disabled={operatorEditing} title={operatorEditing ? "Save or discard the operator draft first" : undefined}>Refresh from Supabase</button>
      </footer>
    </section>
  );
}

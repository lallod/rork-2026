"use client";

import { useCallback, useEffect, useState } from "react";
import type { getSupabaseClient } from "../../lib/supabase/client";

type AdminSupabaseClient = ReturnType<typeof getSupabaseClient>;

type FeatureState = {
  enabled?: boolean;
  productionReady?: boolean;
  rolloutPercentage?: number;
};

type RolloutState = {
  stage?: string;
  qaUserCount?: number;
};

type MediaPipelineOverview = {
  generatedAt?: string;
  featureFlags?: Record<string, FeatureState>;
  storage?: { objectCount?: number; bytes?: number };
  assets?: { active?: number; pipelineV2?: number; legacy?: number; trackedBytes?: number };
  variants?: { active?: number; bytes?: number; completeAssets?: number; incompleteAssets?: number };
  moderation?: { pendingPhotos?: number; decisions?: number; decisions24h?: number };
  privacy?: Record<string, number>;
  accessRequests?: Record<string, number>;
  processing?: Record<string, number>;
  deletion?: Record<string, number>;
  latestSnapshot?: { captured_at?: string; orphan_count?: number; orphan_byte_size?: number } | null;
};

type MediaStorageStatus = {
  generatedAt?: string;
  state?: "normal" | "warning" | "critical" | "over_limit";
  total?: { objectCount?: number; bytes?: number };
  profilePhotos?: { objectCount?: number; bytes?: number };
  other?: { objectCount?: number; bytes?: number };
  budget?: {
    hardLimitBytes?: number;
    warningPercentage?: number;
    criticalPercentage?: number;
    usagePercentage?: number;
  };
  latestSnapshot?: {
    captured_at?: string;
    object_count?: number;
    byte_size?: number;
    orphan_count?: number;
    orphan_byte_size?: number;
  } | null;
};

type LegacyMigrationStatus = {
  eligibleRealLegacy?: number;
  committed?: number;
  retainedOriginals?: number;
  retainedOriginalBytes?: number;
  reviewDue?: number;
};

type QueueRow = {
  id: string;
  media_asset_id: string | null;
  status: string;
  reason: string | null;
  not_before: string | null;
  attempt_count: number | null;
  last_error: string | null;
};

type CleanupDryRunRow = {
  queue_id: string;
  media_asset_id: string;
  bucket: string;
  storage_path: string;
  status: string;
  not_before: string | null;
  reference_count: number;
  variant_count: number;
  total_tracked_bytes: number;
  eligible: boolean;
};

const FLAG_LABELS: Record<string, string> = {
  media_pipeline_v2: "Four-size uploads",
  photo_blur_enabled: "Private photo blur",
  media_moderation_pending: "Review before publishing",
  media_cleanup_enabled: "Automated cleanup",
};

function formatNumber(value?: number) {
  return Number.isFinite(value) ? new Intl.NumberFormat("en").format(value ?? 0) : "-";
}

function formatBytes(value?: number) {
  if (!Number.isFinite(value)) return "-";
  const bytes = Math.max(0, value ?? 0);
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let amount = bytes / 1024;
  let unit = units[0];
  for (let index = 1; index < units.length && amount >= 1024; index += 1) {
    amount /= 1024;
    unit = units[index];
  }
  return `${amount >= 10 ? amount.toFixed(1) : amount.toFixed(2)} ${unit}`;
}

export default function MediaPipelinePanel({ client }: { client: AdminSupabaseClient }) {
  const [overview, setOverview] = useState<MediaPipelineOverview | null>(null);
  const [storageStatus, setStorageStatus] = useState<MediaStorageStatus | null>(null);
  const [legacyStatus, setLegacyStatus] = useState<LegacyMigrationStatus | null>(null);
  const [rolloutStatus, setRolloutStatus] = useState<Record<string, RolloutState>>({});
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [dryRunRows, setDryRunRows] = useState<CleanupDryRunRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isDryRunLoading, setIsDryRunLoading] = useState(false);
  const [isSnapshotLoading, setIsSnapshotLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dryRunError, setDryRunError] = useState<string | null>(null);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const [overviewResult, storageResult, legacyResult, rolloutResult, queueResult] = await Promise.all([
      client.rpc("admin_media_pipeline_overview"),
      client.rpc("admin_media_storage_status"),
      client.rpc("admin_media_legacy_migration_status"),
      client.rpc("admin_media_rollout_status"),
      client
        .from("media_deletion_queue")
        .select("id,media_asset_id,status,reason,not_before,attempt_count,last_error")
        .in("status", ["pending", "processing", "failed"])
        .order("not_before", { ascending: true })
        .limit(12),
    ]);

    if (overviewResult.error || storageResult.error || legacyResult.error || rolloutResult.error || queueResult.error) {
      setError([overviewResult.error?.message, storageResult.error?.message, legacyResult.error?.message, rolloutResult.error?.message, queueResult.error?.message].filter(Boolean).join(" | "));
    } else {
      setOverview((overviewResult.data as MediaPipelineOverview | null) ?? null);
      setStorageStatus((storageResult.data as MediaStorageStatus | null) ?? null);
      setLegacyStatus((legacyResult.data as LegacyMigrationStatus | null) ?? null);
      setRolloutStatus((rolloutResult.data as Record<string, RolloutState> | null) ?? {});
      setQueue((queueResult.data as QueueRow[] | null) ?? []);
    }
    setIsLoading(false);
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const runDryCheck = useCallback(async () => {
    setIsDryRunLoading(true);
    setDryRunError(null);
    const { data, error: dryRunFailure } = await client.rpc("admin_media_cleanup_dry_run", {
      requested_limit: 100,
    });
    if (dryRunFailure) {
      setDryRunError(dryRunFailure.message);
      setDryRunRows([]);
    } else {
      setDryRunRows((data as CleanupDryRunRow[] | null) ?? []);
    }
    setIsDryRunLoading(false);
  }, [client]);

  const captureSnapshot = useCallback(async () => {
    setIsSnapshotLoading(true);
    setSnapshotError(null);
    const { error: snapshotFailure } = await client.rpc("admin_capture_media_storage_snapshot");
    if (snapshotFailure) {
      setSnapshotError(snapshotFailure.message);
    } else {
      await load();
    }
    setIsSnapshotLoading(false);
  }, [client, load]);

  const flags = overview?.featureFlags ?? {};
  const enabledFlags = Object.values(flags).filter((flag) => flag.enabled).length;
  const pipelineRollout = rolloutStatus.media_pipeline_v2;
  const pipelineQaUserCount = Number(pipelineRollout?.qaUserCount ?? 0);
  const isPipelineQaPreview = pipelineRollout?.stage === "qa_preview" && pipelineQaUserCount > 0;

  return (
    <section className="admin-v2-card admin-media-pipeline-panel" aria-label="Media pipeline operations">
      <div className="admin-v2-card-head">
        <div>
          <h2>Profile media operations</h2>
          <small>Storage, variants, privacy, moderation and delayed deletion from live Supabase data.</small>
        </div>
        <button disabled={isLoading} onClick={() => void load()}>{isLoading ? "Refreshing..." : "Refresh"}</button>
      </div>

      {error ? <div className="admin-v2-notice warning"><strong>Media status unavailable</strong><p>{error}</p></div> : null}
      {!error && overview && enabledFlags === 0 ? (
        <div className="admin-v2-notice"><strong>Safe rollout state</strong><p>All four media features are off. Existing production photo behavior remains unchanged.</p></div>
      ) : null}
      {!error
        && overview
        && isPipelineQaPreview ? (
          <div className="admin-v2-notice">
            <strong>Safe QA preview</strong>
            <p>{formatNumber(pipelineQaUserCount)} controlled QA accounts use four-size uploads. Public rollout remains at 0%.</p>
          </div>
        ) : null}
      {storageStatus?.state && storageStatus.state !== "normal" ? (
        <div className="admin-v2-notice warning">
          <strong>Storage needs attention</strong>
          <p>{formatNumber(storageStatus.budget?.usagePercentage)}% of the configured storage budget is in use.</p>
        </div>
      ) : null}
      {snapshotError ? <div className="admin-v2-notice warning"><strong>Snapshot failed</strong><p>{snapshotError}</p></div> : null}

      <div className="admin-v2-card-head compact">
        <div>
          <h3>Live storage budget</h3>
          <small>Current object metadata plus a review-only snapshot. No file is changed.</small>
        </div>
        <button disabled={isSnapshotLoading} onClick={() => void captureSnapshot()}>
          {isSnapshotLoading ? "Measuring..." : "Capture snapshot"}
        </button>
      </div>

      <div className="admin-v2-detail-grid">
        <div><span>All storage objects</span><strong>{formatNumber(storageStatus?.total?.objectCount)}</strong></div>
        <div><span>Total actual storage</span><strong>{formatBytes(storageStatus?.total?.bytes)}</strong></div>
        <div><span>Profile photo storage</span><strong>{formatBytes(storageStatus?.profilePhotos?.bytes)}</strong></div>
        <div><span>Other media storage</span><strong>{formatBytes(storageStatus?.other?.bytes)}</strong></div>
        <div><span>Configured budget</span><strong>{formatBytes(storageStatus?.budget?.hardLimitBytes)}</strong></div>
        <div><span>Budget used</span><strong>{formatNumber(storageStatus?.budget?.usagePercentage)}%</strong></div>
        <div><span>Untracked review candidates</span><strong>{formatNumber(storageStatus?.latestSnapshot?.orphan_count)}</strong></div>
        <div><span>Candidate storage</span><strong>{formatBytes(storageStatus?.latestSnapshot?.orphan_byte_size)}</strong></div>
        <div><span>Legacy photos ready</span><strong>{formatNumber(legacyStatus?.eligibleRealLegacy)}</strong></div>
        <div><span>Legacy photos migrated</span><strong>{formatNumber(legacyStatus?.committed)}</strong></div>
        <div><span>Originals retained</span><strong>{formatNumber(legacyStatus?.retainedOriginals)}</strong></div>
        <div><span>Originals due for review</span><strong>{formatNumber(legacyStatus?.reviewDue)}</strong></div>
        <div><span>Tracked assets</span><strong>{formatNumber(overview?.assets?.active)}</strong></div>
        <div><span>Pipeline v2 assets</span><strong>{formatNumber(overview?.assets?.pipelineV2)}</strong></div>
        <div><span>Complete four-size sets</span><strong>{formatNumber(overview?.variants?.completeAssets)}</strong></div>
        <div><span>Incomplete sets</span><strong>{formatNumber(overview?.variants?.incompleteAssets)}</strong></div>
        <div><span>Pending photo review</span><strong>{formatNumber(overview?.moderation?.pendingPhotos)}</strong></div>
        <div><span>Deletion jobs due</span><strong>{formatNumber(overview?.deletion?.due)}</strong></div>
        <div><span>Failed processing</span><strong>{formatNumber(overview?.processing?.failed)}</strong></div>
        <div><span>Pending access requests</span><strong>{formatNumber(overview?.accessRequests?.pending)}</strong></div>
      </div>

      <div className="admin-v2-table-wrap">
        <table>
          <thead><tr><th>Feature</th><th>Status</th><th>Production ready</th><th>Rollout</th></tr></thead>
          <tbody>
            {Object.entries(FLAG_LABELS).map(([key, label]) => {
              const flag = flags[key];
              const rollout = rolloutStatus[key];
              const stage = rollout?.stage === "qa_preview"
                ? "QA preview"
                : rollout?.stage === "disabled"
                  ? "Disabled"
                  : rollout?.stage || "Percentage";
              return (
                <tr key={key}>
                  <td>{label}</td>
                  <td>{flag?.enabled ? "On" : "Off"}</td>
                  <td>{flag?.productionReady ? "Yes" : "No"}</td>
                  <td>{stage} · {formatNumber(rollout?.qaUserCount)} QA · {formatNumber(flag?.rolloutPercentage)}%</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="admin-v2-card-head compact">
        <div><h3>Delayed deletion queue</h3><small>No file is removed before its safety date and reference check.</small></div>
        <button disabled={isDryRunLoading} onClick={() => void runDryCheck()}>{isDryRunLoading ? "Checking..." : "Run safe dry check"}</button>
      </div>
      {queue.length ? (
        <div className="admin-v2-table-wrap">
          <table>
            <thead><tr><th>Status</th><th>Reason</th><th>Not before</th><th>Attempts</th><th>Last error</th></tr></thead>
            <tbody>{queue.map((row) => (
              <tr key={row.id}>
                <td>{row.status}</td>
                <td>{row.reason || "-"}</td>
                <td>{row.not_before ? new Date(row.not_before).toLocaleString() : "-"}</td>
                <td>{formatNumber(row.attempt_count ?? 0)}</td>
                <td>{row.last_error || "-"}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <p className="admin-v2-empty">No pending media deletion jobs.</p>}

      {dryRunError ? <div className="admin-v2-notice warning"><strong>Dry check failed</strong><p>{dryRunError}</p></div> : null}
      {dryRunRows.length ? (
        <>
          <div className="admin-v2-card-head compact">
            <div><h3>Dry-check result</h3><small>Read-only result. This action did not remove or change any file.</small></div>
          </div>
          <div className="admin-v2-table-wrap">
            <table>
              <thead><tr><th>Eligible</th><th>Status</th><th>References</th><th>Variants</th><th>Tracked size</th><th>Safety date</th></tr></thead>
              <tbody>{dryRunRows.map((row) => (
                <tr key={row.queue_id}>
                  <td>{row.eligible ? "Yes" : "No"}</td>
                  <td>{row.status}</td>
                  <td>{formatNumber(row.reference_count)}</td>
                  <td>{formatNumber(row.variant_count)}</td>
                  <td>{formatBytes(row.total_tracked_bytes)}</td>
                  <td>{row.not_before ? new Date(row.not_before).toLocaleString() : "-"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </>
      ) : null}
    </section>
  );
}

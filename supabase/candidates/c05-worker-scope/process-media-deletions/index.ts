import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import { createServiceClient, requireActiveAdmin } from "../_shared/supabase.ts";
import { parseWorkerScope, assertClaimedScope } from "../_shared/workerScope.ts";

type ClaimedMediaDeletion = {
  queue_id: string;
  media_asset_id: string;
  bucket: string;
  storage_path: string;
  attempt_count: number;
};

type VariantPath = { bucket: string; storage_path: string };

async function secretsMatch(configured: string, supplied: string) {
  if (configured.length < 32 || supplied.length === 0) return false;
  const encoder = new TextEncoder();
  const [leftHash, rightHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(configured)),
    crypto.subtle.digest("SHA-256", encoder.encode(supplied)),
  ]);
  const left = new Uint8Array(leftHash);
  const right = new Uint8Array(rightHash);
  let difference = left.length ^ right.length;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ (right[index] ?? 0);
  return difference === 0;
}

function retryAt(attemptCount: number) {
  const minutes = Math.min(15 * (2 ** Math.max(attemptCount - 1, 0)), 24 * 60);
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

function safeError(error: unknown) {
  return (error instanceof Error ? error.message : String(error || "Media cleanup failed")).slice(0, 1000);
}

async function recordHeartbeat(
  supabase: ReturnType<typeof createServiceClient>,
  stage: "started" | "succeeded" | "failed",
  summary: Record<string, unknown> = {},
  errorCode?: string,
) {
  try {
    const { error } = await supabase.rpc("service_record_operation_heartbeat", {
      target_operation_key: "media_deletion_worker",
      stage,
      summary,
      error_code: errorCode ?? null,
    });
    if (error) throw error;
  } catch {
    // Health reporting must never block deletion processing.
    console.warn("media_deletion_worker heartbeat write failed", { stage });
  }
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return jsonResponse({ message: "Method not allowed" }, { status: 405 });

  const configuredSecret = Deno.env.get("MEDIA_CLEANUP_WORKER_SECRET") ?? "";
  const suppliedSecret = request.headers.get("x-kurdlove-media-cleanup-secret") ?? "";
  const internalRequest = await secretsMatch(configuredSecret, suppliedSecret);
  if (!internalRequest) {
    const auth = await requireActiveAdmin(request, {
      superAdminOnly: true,
      forbiddenMessage: "Super admin access is required",
    });
    if (auth.error) return jsonResponse({ message: auth.error.message }, { status: auth.error.status });
  }

  let scope: ReturnType<typeof parseWorkerScope>;
  try {
    scope = parseWorkerScope(await request.json());
  } catch {
    return jsonResponse({ message: "Invalid worker request" }, { status: 400 });
  }
  const requestedLimit = scope.limit;
  const supabase = createServiceClient();

  const { data: flag, error: flagError } = await supabase
    .from("feature_flags")
    .select("enabled,metadata")
    .eq("key", "media_cleanup_enabled")
    .maybeSingle();
  if (flagError) return jsonResponse({ message: flagError.message }, { status: 400 });
  if (!flag?.enabled || flag.metadata?.production_ready !== true) {
    return jsonResponse({ message: "Media cleanup is disabled or not production-ready." }, { status: 409 });
  }

  await recordHeartbeat(supabase, "started", { requested_limit: requestedLimit });
  try {
    const { data: claimedData, error: claimError } = scope.jobId
      ? await supabase.rpc("service_claim_media_deletion_scoped", { target_queue_id: scope.jobId })
      : await supabase.rpc("service_claim_media_deletions", { requested_limit: requestedLimit });
    if (claimError) {
      await recordHeartbeat(supabase, "failed", { requested_limit: requestedLimit }, "claim_failed");
      return jsonResponse({ message: claimError.message }, { status: 400 });
    }

    assertClaimedScope(claimedData ?? [], "queue_id", scope.jobId);
    const claimed = (claimedData ?? []) as ClaimedMediaDeletion[];
    const summary = { claimed: claimed.length, completed: 0, failed: 0, filesRemoved: 0 };

    for (const deletion of claimed) {
      try {
        const { data: variants, error: variantError } = await supabase
          .from("media_variants")
          .select("bucket,storage_path")
          .eq("media_asset_id", deletion.media_asset_id)
          .is("deleted_at", null);
        if (variantError) throw variantError;

        const pathsByBucket = new Map<string, Set<string>>();
        const addPath = (bucket: string, path: string) => {
          if (!bucket || !path) return;
          const paths = pathsByBucket.get(bucket) ?? new Set<string>();
          paths.add(path);
          pathsByBucket.set(bucket, paths);
        };
        addPath(deletion.bucket, deletion.storage_path);
        for (const variant of (variants ?? []) as VariantPath[]) addPath(variant.bucket, variant.storage_path);

        for (const [bucket, paths] of pathsByBucket.entries()) {
          const pathList = [...paths];
          const { error: removeError } = await supabase.storage.from(bucket).remove(pathList);
          if (removeError) throw removeError;
          summary.filesRemoved += pathList.length;
        }

        const { error: completionError } = await supabase.rpc("service_complete_media_deletion", {
          target_queue_id: deletion.queue_id,
        });
        if (completionError) throw completionError;
        summary.completed += 1;
      } catch (error) {
        await supabase.rpc("service_fail_media_deletion", {
          target_queue_id: deletion.queue_id,
          failure_message: safeError(error),
          retry_at: retryAt(deletion.attempt_count),
        });
        summary.failed += 1;
      }
    }

    await recordHeartbeat(supabase, summary.failed > 0 ? "failed" : "succeeded", summary,
      summary.failed > 0 ? "batch_failed" : undefined);
    return jsonResponse({ data: summary });
  } catch {
    await recordHeartbeat(supabase, "failed", { requested_limit: requestedLimit }, "worker_failed");
    return jsonResponse({ message: "Media cleanup worker failed" }, { status: 500 });
  }
});

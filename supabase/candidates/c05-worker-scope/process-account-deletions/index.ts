import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import { createServiceClient, requireActiveAdmin } from "../_shared/supabase.ts";
import { parseWorkerScope, assertClaimedScope } from "../_shared/workerScope.ts";

type ClaimedDeletion = {
  request_id: string;
  target_user_id: string;
  subject_hash: string;
  failure_count: number;
};

type MediaAsset = {
  id: string;
  bucket: string;
  storage_path: string;
};

type MediaVariant = {
  bucket: string;
  storage_path: string;
};

async function secretsMatch(configured: string, supplied: string) {
  if (configured.length < 32 || supplied.length === 0) return false;
  const encoder = new TextEncoder();
  const [configuredHash, suppliedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(configured)),
    crypto.subtle.digest("SHA-256", encoder.encode(supplied)),
  ]);
  const left = new Uint8Array(configuredHash);
  const right = new Uint8Array(suppliedHash);
  let difference = left.length ^ right.length;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left[index] ^ (right[index] ?? 0);
  }
  return difference === 0;
}

function retryAt(failureCount: number) {
  const minutes = Math.min(15 * (2 ** Math.max(failureCount, 0)), 24 * 60);
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

function safeError(error: unknown) {
  return (error instanceof Error ? error.message : String(error || "Account deletion worker failed")).slice(0, 1000);
}

function chunks<T>(items: T[], size: number) {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

async function recordHeartbeat(
  supabase: ReturnType<typeof createServiceClient>,
  stage: "started" | "succeeded" | "failed",
  summary: Record<string, unknown> = {},
  errorCode?: string,
) {
  try {
    const { error } = await supabase.rpc("service_record_operation_heartbeat", {
      target_operation_key: "account_deletion_worker",
      stage,
      summary,
      error_code: errorCode ?? null,
    });
    if (error) throw error;
  } catch {
    // Health reporting must never block deletion processing.
    console.warn("account_deletion_worker heartbeat write failed", { stage });
  }
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return jsonResponse({ message: "Method not allowed" }, { status: 405 });

  const configuredSecret = Deno.env.get("ACCOUNT_DELETION_WORKER_SECRET") ?? "";
  const suppliedSecret = request.headers.get("x-kurdlove-deletion-secret") ?? "";
  const isInternalRequest = await secretsMatch(configuredSecret, suppliedSecret);
  if (!isInternalRequest) {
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
  await recordHeartbeat(supabase, "started", { requested_limit: requestedLimit });
  try {
    const { data: claimedData, error: claimError } = scope.jobId
      ? await supabase.rpc("service_claim_account_deletion_scoped", { target_request_id: scope.jobId })
      : await supabase.rpc("service_claim_account_deletions", { requested_limit: requestedLimit });
    if (claimError) {
      await recordHeartbeat(supabase, "failed", { requested_limit: requestedLimit }, "claim_failed");
      return jsonResponse({ message: claimError.message }, { status: 400 });
    }

    assertClaimedScope(claimedData ?? [], "request_id", scope.jobId);
    const claimed = (claimedData ?? []) as ClaimedDeletion[];
    const summary = { claimed: claimed.length, completed: 0, failed: 0, filesRemoved: 0 };

    for (const deletion of claimed) {
      try {
        const { data: mediaData, error: mediaError } = await supabase
          .from("media_assets")
          .select("id,bucket,storage_path")
          .eq("owner_id", deletion.target_user_id);
        if (mediaError) throw mediaError;

        const mediaAssets = (mediaData ?? []) as MediaAsset[];
        const mediaAssetIds = mediaAssets.map((media) => media.id).filter(Boolean);
        let mediaVariants: MediaVariant[] = [];
        if (mediaAssetIds.length > 0) {
          const { data: variantData, error: variantError } = await supabase
            .from("media_variants")
            .select("bucket,storage_path")
            .in("media_asset_id", mediaAssetIds);
          if (variantError) throw variantError;
          mediaVariants = (variantData ?? []) as MediaVariant[];
        }

        const uniqueFiles = new Map<string, Set<string>>();
        for (const media of [...mediaAssets, ...mediaVariants]) {
          if (!media.bucket || !media.storage_path) continue;
          const paths = uniqueFiles.get(media.bucket) ?? new Set<string>();
          paths.add(media.storage_path);
          uniqueFiles.set(media.bucket, paths);
        }

        for (const [bucket, pathSet] of uniqueFiles.entries()) {
          for (const pathChunk of chunks([...pathSet], 100)) {
            const { error: storageError } = await supabase.storage.from(bucket).remove(pathChunk);
            if (storageError) throw storageError;
            summary.filesRemoved += pathChunk.length;
          }
        }

        const { error: authError } = await supabase.auth.admin.deleteUser(deletion.target_user_id, false);
        if (authError) throw authError;

        const { error: completionError } = await supabase.rpc("service_complete_account_deletion", {
          target_request_id: deletion.request_id,
          result_metadata: {
            worker_completed_at: new Date().toISOString(),
            files_removed: [...uniqueFiles.values()].reduce((total, paths) => total + paths.size, 0),
          },
        });
        if (completionError) throw completionError;
        summary.completed += 1;
      } catch (error) {
        const message = safeError(error);
        await supabase.rpc("service_fail_account_deletion", {
          target_request_id: deletion.request_id,
          failure_message: message,
          retry_at: retryAt(deletion.failure_count),
        });
        summary.failed += 1;
      }
    }

    await recordHeartbeat(supabase, summary.failed > 0 ? "failed" : "succeeded", summary,
      summary.failed > 0 ? "batch_failed" : undefined);
    return jsonResponse({ data: summary });
  } catch {
    await recordHeartbeat(supabase, "failed", { requested_limit: requestedLimit }, "worker_failed");
    return jsonResponse({ message: "Account deletion worker failed" }, { status: 500 });
  }
});

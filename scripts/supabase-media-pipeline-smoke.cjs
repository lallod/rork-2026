const { Entry } = require("@napi-rs/keyring");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

loadLocalTargetContext();

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) {
  throw new Error("SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref");
}

const baseUrl = `https://${projectRef}.supabase.co`;
const expectPipelineOff = process.argv.includes("--expect-pipeline-off");
const email = "kurdish.designer+qa01@gmail.com";
const anonKey = new Entry("kurdlove-supabase-anon", projectRef).getPassword();
const password = new Entry(`kurdlove-qa-password-${projectRef}`, email).getPassword();
if (!anonKey || !password) throw new Error("Controlled QA credentials are unavailable");

async function request(path, init = {}) {
  return fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      apikey: anonKey,
      "content-type": "application/json",
      ...init.headers,
    },
  });
}

async function json(response) {
  return response.json().catch(() => ({}));
}

async function main() {
  const signInResponse = await request("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  const session = await json(signInResponse);
  if (!signInResponse.ok || !session.access_token || !session.user?.id) {
    throw new Error("Could not sign in with the controlled QA account");
  }
  const authHeaders = { authorization: `Bearer ${session.access_token}` };

  const flagKeys = [
    "media_pipeline_v2",
    "photo_blur_enabled",
    "media_moderation_pending",
    "media_cleanup_enabled",
  ];
  const flags = {};
  for (const key of flagKeys) {
    const response = await request("/rest/v1/rpc/media_feature_enabled", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ target_key: key }),
    });
    const enabled = await json(response);
    if (!response.ok) throw new Error(`Could not read ${key}`);
    flags[key] = enabled === true;
  }
  if (flags.media_pipeline_v2 === expectPipelineOff) {
    throw new Error(`media_pipeline_v2 is unexpectedly ${flags.media_pipeline_v2 ? "enabled" : "disabled"}`);
  }
  for (const key of ["photo_blur_enabled", "media_moderation_pending", "media_cleanup_enabled"]) {
    if (flags[key]) throw new Error(`${key} is unexpectedly enabled during the upload-only QA preview`);
  }

  const anonymousRpcChecks = [
    ["media_feature_enabled", { target_key: "media_pipeline_v2" }],
    ["resolve_profile_photo_media", {
      photo_ids_value: ["00000000-0000-4000-8000-000000000000"],
      requested_kind_value: "card",
    }],
    ["request_profile_photo_access", { owner_user_id: "00000000-0000-4000-8000-000000000000" }],
    ["commit_profile_photo_replacement", { storage_paths_value: ["blocked"] }],
  ];
  for (const [rpcName, body] of anonymousRpcChecks) {
    const response = await request(`/rest/v1/rpc/${rpcName}`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    if (response.ok) throw new Error(`Anonymous caller could execute ${rpcName}`);
  }

  const anonymousResolver = await request("/functions/v1/resolve-profile-media", {
    method: "POST",
    body: JSON.stringify({ photoIds: ["00000000-0000-4000-8000-000000000000"], kind: "card" }),
  });
  if (anonymousResolver.status !== 401) {
    throw new Error(`Anonymous resolver request returned ${anonymousResolver.status}, expected 401`);
  }

  const photoResponse = await request(
    "/rest/v1/profile_photos?select=id,user_id,storage_path,external_url,media_asset_id,status&status=eq.approved&deleted_at=is.null&limit=50",
    { headers: authHeaders },
  );
  const photos = await json(photoResponse);
  if (!photoResponse.ok || !Array.isArray(photos)) throw new Error("Could not read approved profile photo references");

  let resolvedPhoto = null;
  for (const photo of photos) {
    if (!photo?.id || !photo?.media_asset_id) continue;
    const resolverResponse = await request("/functions/v1/resolve-profile-media", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ photoIds: [photo.id], kind: "card" }),
    });
    const resolverBody = await json(resolverResponse);
    const candidate = resolverBody?.media?.[0];
    if (resolverResponse.ok && candidate?.url) {
      const serialized = JSON.stringify(resolverBody);
      if (/storage_path|storagePath|bucket/i.test(serialized)) {
        throw new Error("Resolver leaked internal Storage metadata");
      }
      if (!/^https:\/\//i.test(candidate.url)) throw new Error("Resolver did not return a secure URL");
      resolvedPhoto = { accessLevel: candidate.accessLevel, variantKind: candidate.variantKind };
      break;
    }
  }

  const adminOverviewResponse = await request("/rest/v1/rpc/admin_media_pipeline_overview", {
    method: "POST",
    headers: authHeaders,
    body: "{}",
  });
  if (adminOverviewResponse.ok) throw new Error("Ordinary QA user could access the admin media overview");

  const storageStatusResponse = await request("/rest/v1/rpc/admin_media_storage_status", {
    method: "POST",
    headers: authHeaders,
    body: "{}",
  });
  if (storageStatusResponse.ok) throw new Error("Ordinary QA user could access the admin storage status");

  const storageSnapshotResponse = await request("/rest/v1/rpc/admin_capture_media_storage_snapshot", {
    method: "POST",
    headers: authHeaders,
    body: "{}",
  });
  if (storageSnapshotResponse.ok) throw new Error("Ordinary QA user could capture an admin storage snapshot");

  const legacyStatusResponse = await request("/rest/v1/rpc/admin_media_legacy_migration_status", {
    method: "POST",
    headers: authHeaders,
    body: "{}",
  });
  if (legacyStatusResponse.ok) throw new Error("Ordinary QA user could access legacy migration status");

  const rolloutStatusResponse = await request("/rest/v1/rpc/admin_media_rollout_status", {
    method: "POST",
    headers: authHeaders,
    body: "{}",
  });
  if (rolloutStatusResponse.ok) throw new Error("Ordinary QA user could access admin media rollout status");

  const legacyCommitResponse = await request("/rest/v1/rpc/service_commit_profile_photo_legacy_migration", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      target_photo_id: "00000000-0000-4000-8000-000000000000",
      expected_old_storage_path: "blocked",
      migration_upload_id: "00000000-0000-4000-8000-000000000001",
      variants_value: [],
    }),
  });
  if (legacyCommitResponse.ok) throw new Error("Ordinary QA user could commit a legacy media migration");

  const cleanupClaimResponse = await request("/rest/v1/rpc/service_claim_media_deletions", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ requested_limit: 1 }),
  });
  if (cleanupClaimResponse.ok) throw new Error("Ordinary QA user could claim media deletion jobs");

  await request("/auth/v1/logout", { method: "POST", headers: authHeaders });
  console.log(JSON.stringify({
    ok: true,
    projectRef,
    flags,
    anonymousResolverBlocked: true,
    anonymousMediaRpcsBlocked: anonymousRpcChecks.length,
    resolverChecked: Boolean(resolvedPhoto),
    resolvedPhoto,
    adminBoundaryBlocked: true,
    storageBoundaryBlocked: true,
    legacyMigrationBoundaryBlocked: true,
    cleanupBoundaryBlocked: true,
  }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});

const { Entry } = require("@napi-rs/keyring");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

loadLocalTargetContext();

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) {
  throw new Error("SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref");
}

const baseUrl = `https://${projectRef}.supabase.co`;
const email = "kurdish.designer@gmail.com";
const anonKey = new Entry("kurdlove-supabase-anon", projectRef).getPassword();
const password = new Entry(`kurdlove-super-admin-${projectRef}`, email).getPassword();
if (!anonKey || !password) throw new Error("Controlled admin credentials are unavailable");

async function request(path, { accessToken, ...init } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      apikey: anonKey,
      "content-type": "application/json",
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      ...init.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}: ${body.message || body.error || "unknown error"}`);
  }
  return body;
}

async function main() {
  const session = await request("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  if (!session.access_token || !session.user?.id) throw new Error("Invalid admin sign-in response");

  const accessToken = session.access_token;
  const before = await request("/rest/v1/rpc/admin_media_storage_status", {
    method: "POST",
    accessToken,
    body: "{}",
  });
  const captured = await request("/rest/v1/rpc/admin_capture_media_storage_snapshot", {
    method: "POST",
    accessToken,
    body: "{}",
  });
  const after = await request("/rest/v1/rpc/admin_media_storage_status", {
    method: "POST",
    accessToken,
    body: "{}",
  });

  const totalBytes = Number(after?.total?.bytes);
  const totalObjects = Number(after?.total?.objectCount);
  const capturedTotal = captured?.buckets?.__total__;
  if (!Number.isFinite(totalBytes) || totalBytes < 0) throw new Error("Invalid live storage byte count");
  if (!Number.isFinite(totalObjects) || totalObjects < 0) throw new Error("Invalid live storage object count");
  if (!captured?.capturedAt || !capturedTotal) throw new Error("Storage snapshot was not captured");
  if (Number(capturedTotal.bytes) !== totalBytes || Number(capturedTotal.objectCount) !== totalObjects) {
    throw new Error("Captured storage snapshot does not match live storage metadata");
  }
  if (!after?.latestSnapshot?.captured_at) throw new Error("Latest snapshot is missing from admin status");

  await request("/auth/v1/logout", { method: "POST", accessToken });
  console.log(JSON.stringify({
    ok: true,
    projectRef,
    state: after.state,
    totalObjects,
    totalBytes,
    profilePhotoBytes: Number(after?.profilePhotos?.bytes || 0),
    usagePercentage: Number(after?.budget?.usagePercentage || 0),
    untrackedCandidateCount: Number(after?.latestSnapshot?.orphan_count || 0),
    previousSnapshotPresent: Boolean(before?.latestSnapshot?.captured_at),
  }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});

const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const activationPath = path.join(root, "scripts", "supabase-activate-account-deletion-worker.cjs");
const workerPath = path.join(root, "supabase", "functions", "process-account-deletions", "index.ts");
const monitoringPath = path.join(root, "supabase", "migrations", "202608040003_account_deletion_schedule_monitoring.sql");
const statusPath = path.join(root, "scripts", "supabase-account-deletion-worker-status.cjs");
const adminPath = path.join(root, "apps", "web", "app", "admin", "page.tsx");
const activation = fs.readFileSync(activationPath, "utf8");
const worker = fs.readFileSync(workerPath, "utf8");
const monitoring = fs.readFileSync(monitoringPath, "utf8");
const status = fs.readFileSync(statusPath, "utf8");
const admin = fs.readFileSync(adminPath, "utf8");
const failures = [];

function requireMarkers(source, file, markers) {
  for (const marker of markers) {
    if (!source.includes(marker)) failures.push(`${file} is missing: ${marker}`);
  }
}

requireMarkers(activation, "scripts/supabase-activate-account-deletion-worker.cjs", [
  "resolveManagementAccess(managementToken())",
  "@supabase/cli-windows-${architecture}",
  "managementAccessToken !== null",
  "requestSelfServiceDeletion(anonKey, session.access_token)",
  "assertRefreshTokenRevoked(anonKey, session.refresh_token)",
  "profile_completed_at = now()",
  "completion_score = 100",
  'metadata?.source === "self_service"',
  'profile_visibility === "none"',
  'request_status === "requested"',
  "immediateRow?.disabled_at",
  "activation_due_override",
  "profile_exists === false",
  "media_exists === false",
  "push_device_exists === false",
  "/storage/v1/object/list/profile-photos",
  "Disposable storage object still exists",
  "Disposable Auth identity still exists",
  "Worker success heartbeat is missing",
  "schedule_active",
]);

requireMarkers(worker, "supabase/functions/process-account-deletions/index.ts", [
  'Deno.env.get("ACCOUNT_DELETION_WORKER_SECRET")',
  "secretsMatch(configuredSecret, suppliedSecret)",
  "superAdminOnly: true",
  'supabase.rpc("service_claim_account_deletions"',
  "supabase.auth.admin.deleteUser",
  'supabase.rpc("service_complete_account_deletion"',
  'supabase.rpc("service_fail_account_deletion"',
  'summary.failed > 0 ? "failed" : "succeeded"',
  'summary.failed > 0 ? "batch_failed" : undefined',
]);

requireMarkers(monitoring, "supabase/migrations/202608040003_account_deletion_schedule_monitoring.sql", [
  "heartbeat.last_succeeded_at < now() - interval '36 hours'",
  "postActivationRunConfirmed",
  "heartbeatStale",
  "heartbeat.last_succeeded_at > activation.completed_at + interval '1 minute'",
  "revoke all on function public.admin_account_deletion_worker_status() from public, anon",
]);

requireMarkers(status, "scripts/supabase-account-deletion-worker-status.cjs", [
  "begin read only",
  "admin_account_deletion_worker_status",
  "--require-post-activation-run",
  "postActivationRunConfirmed",
  "heartbeatStale",
  "17 3 * * *",
]);

requireMarkers(admin, "apps/web/app/admin/page.tsx", [
  "First run pending",
  'scheduleExpression === "17 3 * * *" ? "Daily at 03:17 UTC"',
  "No successful run within 36 hours",
  "postActivationRunConfirmed",
  "heartbeatOverdue",
]);

if (/insert\s+into\s+public\.account_deletion_requests/iu.test(activation)) {
  failures.push("Activation must create the deletion request through delete-account-soft, not insert it directly.");
}
if (activation.includes("--no-verify-jwt")) {
  failures.push("Activation must never deploy the deletion worker with JWT verification disabled.");
}
if (failures.length) {
  console.error("Account deletion worker activation integrity check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("Account deletion worker activation integrity check passed: self-service closure, session revocation, residue proof, guarded deployment, scheduling, and heartbeat checks are present.");

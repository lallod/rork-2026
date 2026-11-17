const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { stages, parseOptions, selectStages, reportPassed, redactOutput, runStage, main } = require("./master-scan-runner.cjs");

const target = "abcdefghijklmnopqrst";
const options = (args = []) => parseOptions(args);
const selected = (args, previous) => selectStages(options(args), target, previous);
const local = selected([]);
for (const id of ['i18n_coverage', 'new_user_content_policy', 'discovery_refresh_behavior', 'repository_hygiene', 'api_session_races', 'profile_validation_behavior', 'final_edge_cases_behavior', 'preferences_write_safety', 'discovery_pagination_safety', 'admin_launch_progress_safety', 'admin_guard', 'monitoring_privacy_behavior', 'data_export_session_behavior', 'supabase_auth_storage_behavior', 'personal_data_export_cache_behavior']) assert.ok(local.some((stage) => stage.id === id), id);
assert.equal(stages.find((stage) => stage.id === 'new_user_content').risk, 'target-read');
assert.throws(() => selected(['--only=new_user_content']), /confirm-target/);
assert.ok(local.length > 0);
assert.ok(local.every((stage) => stage.risk === "local"));
assert.equal(new Set(stages.map((stage) => stage.id)).size, stages.length);
for (const id of ["admin_authenticated", "admin_accessibility", "admin_role_matrix", "auth_boundary", "admin_edge", "deletion_queue", "backup_restore_drill", "synthetic_remote_strict", "live_two_user_lifecycle"]) {
  assert.equal(stages.find((stage) => stage.id === id).risk, "target-write", id);
  assert.ok(!local.some((stage) => stage.id === id));
  assert.throws(() => selected([`--only=${id}`, `--confirm-target=${target}`]), /write approval/);
  assert.equal(selected([`--only=${id}`, `--confirm-target=${target}`, "--include-live-writes"])[0].id, id);
}
for (const args of [["--only="], ["--only=buttons,"], ["--only=buttons,buttons"], ["--only=buttons", "--only=routes"], ["--resume="], ["--unknown"], ["--confirm-target=wrong"]]) {
  assert.throws(() => options(args));
}
assert.throws(() => selected(["--only=does-not-exist"]), /Unknown stage/);
assert.throws(() => selected(["--include-live-writes"]), /explicit/);
assert.throws(() => selected(["--only=database_connect"]), /confirm-target/);
assert.throws(() => selected(["--only=database_connect", "--confirm-target=xxxxxxxxxxxxxxxxxxxx"]), /confirm-target/);
assert.equal(selected(["--only=database_connect", `--confirm-target=${target}`]).length, 1);
assert.equal(stages.find((stage) => stage.id === "migration_plan").risk, "target-read");
assert.throws(() => selected(["--only=migration_plan"]), /confirm-target/);
assert.equal(selected(["--only=migration_plan", `--confirm-target=${target}`]).length, 1);
const migrationPlanSource = fs.readFileSync(path.join(__dirname, "supabase-apply-local-migrations.cjs"), "utf8");
assert.equal([...migrationPlanSource.matchAll(/await ensureMigrationHistory\(client\)/g)].length, 1);
assert.ok(migrationPlanSource.includes("if (apply) await ensureMigrationHistory(client);"));
assert.ok(stages.find((stage) => stage.id === "migration_plan").command.endsWith(" --check"));
const { migrationConnectionOptions, migrationCheckStatus } = require("./supabase-apply-local-migrations.cjs");
const migrationEnv = { SUPABASE_TARGET_PROJECT_REF: target, SUPABASE_TARGET_DB_HOST: "aws-0-eu-central-1.pooler.supabase.com" };
assert.equal(migrationConnectionOptions(migrationEnv, false).ssl.rejectUnauthorized, true);
assert.match(migrationConnectionOptions(migrationEnv, false).options, /read_only=on/);
assert.throws(() => migrationConnectionOptions(migrationEnv, true), /confirmation/);
assert.match(migrationConnectionOptions({ ...migrationEnv, SUPABASE_TARGET_CONFIRM: target }, true).options, /read_only=off/);
assert.equal(migrationCheckStatus(["pending.sql"], true), false);
assert.equal(migrationCheckStatus([], true), true);
assert.equal(migrationCheckStatus(["pending.sql"], false), true);
assert.equal(stages.find((stage) => stage.id === "profile_access_read").risk, "target-read");
assert.throws(() => selected(["--only=profile_access_read"]), /confirm-target/);
const old = { targetRef: target, results: [{ id: "buttons", status: "PASS" }] };
assert.equal(selected([], old)[0].id, "buttons");
assert.throws(() => selected([], { results: [] }), /valid stage/);
assert.throws(() => selected([], { results: [{ id: "removed-stage", status: "PASS" }] }), /Unknown/);
assert.throws(() => selected([], { results: [{ id: "admin_authenticated", status: "PASS" }] }), /confirm-target/);
assert.throws(() => selected([`--confirm-target=${target}`], { targetRef: "xxxxxxxxxxxxxxxxxxxx", selectedStageIds: ["database_connect"] }), /differs/);

const stage = stages.find((item) => item.id === "buttons");
const env = { SUPABASE_TARGET_PROJECT_REF: target, SUPABASE_TARGET_CONFIRM: target };
const fake = (status, error, signal) => (_command, _args, opts) => {
  assert.equal(opts.env.SUPABASE_TARGET_CONFIRM, undefined);
  assert.equal(opts.windowsHide, true);
  return { status, stdout: "test output", stderr: "", error, signal };
};
assert.equal(runStage(stage, env, fake(0)).status, "PASS");
assert.equal(runStage(stage, env, fake(1)).status, "ERROR");
assert.equal(runStage(stage, env, fake(null, { code: "ETIMEDOUT", message: "timeout" })).status, "TIMEOUT");
assert.equal(runStage(stage, env, fake(null, { code: "EPERM", message: "denied" })).status, "ERROR");
assert.equal(runStage(stage, env, fake(null, null, "SIGTERM")).status, "ERROR");
assert.equal(runStage({ ...stage, failureStatus: "FINDING" }, env, fake(1)).status, "FINDING");
assert.equal(runStage({ ...stage, failureStatus: "FINDING" }, env, fake(2)).status, "ERROR");
assert.equal(runStage({ ...stage, failureStatus: "FINDING" }, env, fake(null, { code: "EPERM", message: "denied" })).status, "ERROR");
assert.equal(runStage({ ...stage, failureStatus: "FINDING" }, env, fake(null, null, "SIGTERM")).status, "ERROR");
runStage({ ...stage, risk: "target-write" }, env, (_command, _args, opts) => {
  assert.equal(opts.env.SUPABASE_TARGET_CONFIRM, target);
  return { status: 0 };
});

const report = { completed: true, selectedStageIds: ["buttons"], results: [{ id: "buttons", status: "PASS" }] };
assert.equal(reportPassed(report), true);
for (const status of ["ERROR", "FINDING", "BLOCKED", "TIMEOUT", "SKIPPED"]) {
  assert.equal(reportPassed({ ...report, results: [{ id: "buttons", status }] }), false);
}
assert.equal(reportPassed({ ...report, completed: false }), false);
assert.equal(reportPassed({ ...report, results: [] }), false);
assert.equal(reportPassed({ ...report, selectedStageIds: [], results: [] }), false);
assert.equal(reportPassed({ ...report, results: [...report.results, ...report.results] }), false);
assert.equal(reportPassed({ ...report, results: [{ id: "routes", status: "PASS" }] }), false);

const output = redactOutput("Bearer private-token someone@example.test postgres://user:password@host/db");
assert.ok(!output.includes("private-token") && !output.includes("password") && !output.includes("someone@"));
assert.equal(redactOutput("-----BEGIN " + "PRIVATE KEY-----\nprivate-content\n-----END PRIVATE KEY-----"), "[redacted-private-key]");

// Test the whole reporting path with a fake executor: no service or child command runs.
const log = console.log;
const messages = [];
console.log = (message) => messages.push(message);
try {
  assert.equal(main(["--only=buttons"], fake(1)), 1);
  const failedRun = JSON.parse(messages.at(-1));
  assert.equal(failedRun.ok, false);
  assert.ok(failedRun.results.includes("master-scan-unit-tests"));
  assert.equal(require(require("node:path").resolve(failedRun.results)).testSimulation, true);
  let executions = 0;
  assert.equal(main([`--resume=${failedRun.results}`], (...args) => { executions += 1; return fake(0)(...args); }), 0);
  assert.equal(executions, 1, "Resume must execute the selected stage again.");
  assert.notEqual(JSON.parse(messages.at(-1)).results, failedRun.results, "Resume preserves the original report.");
} finally { console.log = log; }

const cli = spawnSync(process.execPath, [require.resolve("./master-scan-runner.cjs"), "--only=unknown-stage"], { encoding: "utf8", windowsHide: true });
if (cli.error) throw cli.error;
assert.equal(cli.status, 1, "Invalid selection must fail at the CLI boundary.");
console.log("Master scan regression tests passed: safe defaults, target/write opt-in, argument validation, fresh resume, failure exit, coverage and redacted output.");

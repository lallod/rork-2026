const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const baseMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202609010004_member_moderation_status_guards.sql"),
  "utf8",
);
const hardeningMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202609020001_moderation_guard_security_hardening.sql"),
  "utf8",
);
const migration = `${baseMigration}\n${hardeningMigration}`;
const servicesApi = fs.readFileSync(
  path.join(root, "rork-2026-main/expo/lib/api/services.ts"),
  "utf8",
);

const guardedTables = new Map([
  ["posts", "approved"],
  ["post_comments", "approved"],
  ["stories", "approved"],
  ["service_providers", "pending"],
  ["services", "pending"],
  ["service_reviews", "pending"],
  ["events", "pending"],
  ["questions", "pending"],
  ["answers", "pending"],
  ["profile_photos", "approved"],
  ["profile_verifications", "pending"],
  ["reports", "pending"],
]);

assert.match(migration, /create or replace function public\.guard_member_moderated_content\(\)/i);
assert.match(migration, /if new_status is distinct from old_status then[\s\S]*members cannot change moderation status/i);
assert.match(migration, /published content must be resubmitted for moderation before editing/i);
assert.match(migration, /auth\.role\(\) = 'service_role'[\s\S]*public\.is_admin\(\)/i);
assert.match(
  hardeningMigration,
  /tg_table_name = 'profile_photos'[\s\S]*media_feature_enabled\('media_moderation_pending'\)[\s\S]*'pending'[\s\S]*'approved'/i,
);
assert.match(
  hardeningMigration,
  /revoke all on function public\.guard_member_moderated_content\(\) from public, anon, authenticated/i,
);

for (const [table, insertStatus] of guardedTables) {
  const escapedTable = table.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  assert.match(
    migration,
    new RegExp(
      `create trigger ${escapedTable}_member_moderation_guard before insert or update on public\\.${escapedTable}[\\s\\S]*?guard_member_moderated_content\\('${insertStatus}'`,
      "i",
    ),
    `${table} is missing its ${insertStatus} member moderation boundary`,
  );
}

assert.match(migration, /create or replace function public\.submit_service_review\(/i);
assert.match(migration, /provider\.owner_id <> current_user_id/i);
assert.match(migration, /not public\.has_block_between\(current_user_id, provider\.owner_id\)/i);
assert.match(migration, /on conflict \(service_id, reviewer_id\) do update set[\s\S]*status = 'pending',[\s\S]*deleted_at = null/i);
assert.match(migration, /grant execute on function public\.submit_service_review\(uuid, text, integer\) to authenticated/i);

assert.match(servicesApi, /supabase\.rpc\("submit_service_review"/);
assert.doesNotMatch(
  servicesApi,
  /from\("service_reviews"\)[\s\S]{0,180}\.(?:insert|upsert)\(/,
  "The member client must submit reviews through the server-authoritative RPC.",
);

console.log(`Moderation status boundary check passed: ${guardedTables.size} member content tables are guarded and service review resubmission is server-authoritative.`);

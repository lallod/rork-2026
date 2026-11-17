const path = require("node:path");
const crypto = require("node:crypto");
const { Entry } = require("@napi-rs/keyring");
const { Client } = require("pg");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

const root = path.resolve(__dirname, "..");
loadLocalTargetContext({ root });
const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;
if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error("Invalid target project ref");
if (!host || !host.endsWith(".pooler.supabase.com")) throw new Error("Invalid target database host");

const baseUrl = `https://${projectRef}.supabase.co`;
const anonKey = new Entry("kurdlove-supabase-anon", projectRef).getPassword();
const serviceRoleKey = new Entry("kurdlove-supabase-service-role", projectRef).getPassword();
const databasePassword = new Entry("kurdlove-supabase", projectRef).getPassword();
if (!anonKey || !serviceRoleKey || !databasePassword) throw new Error("Required target credentials are missing");

async function request(url, { token, service = false, body, method = "POST" } = {}) {
  const response = await fetch(url, {
    method,
    headers: {
      apikey: service ? serviceRoleKey : anonKey,
      authorization: `Bearer ${service ? serviceRoleKey : token || anonKey}`,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const payload = await response.json().catch(() => ({}));
  return { status: response.status, payload };
}

function assertDenied(result, label) {
  if (result.status >= 200 && result.status < 300) {
    throw new Error(`${label} unexpectedly succeeded`);
  }
}

function assertSucceeded(result, label) {
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`${label} returned ${result.status}: ${result.payload.message || result.payload.hint || "unknown error"}`);
  }
}

async function createUser(label, suffix, password) {
  const result = await request(`${baseUrl}/auth/v1/admin/users`, {
    service: true,
    body: {
      email: `role-${label}-${suffix}@example.com`,
      password,
      email_confirm: true,
      user_metadata: { account_purpose: "disposable_admin_role_assignment_smoke" },
    },
  });
  assertSucceeded(result, `create ${label}`);
  if (!result.payload.id) throw new Error(`${label} user ID is missing`);
  return { id: result.payload.id, email: result.payload.email };
}

async function main() {
  const suffix = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  const password = `${crypto.randomBytes(24).toString("base64url")}Aa1!`;
  let caller = null;
  let target = null;
  let client = null;
  const checks = [];

  try {
    caller = await createUser("caller", suffix, password);
    target = await createUser("target", suffix, password);

    const session = await request(`${baseUrl}/auth/v1/token?grant_type=password`, {
      body: { email: caller.email, password },
    });
    assertSucceeded(session, "caller sign in");
    const accessToken = session.payload.access_token;
    if (!accessToken) throw new Error("Caller access token is missing");

    client = new Client({
      host,
      port: 5432,
      user: `postgres.${projectRef}`,
      password: databasePassword,
      database: "postgres",
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 20_000,
    });
    await client.connect();

    const operator = await client.query(`
      select user_id
      from public.profiles
      where role = 'super_admin'
        and status = 'active'
        and deleted_at is null
        and coalesce(is_synthetic_user, false) = false
      order by created_at
      limit 1
    `);
    const operatorId = operator.rows[0]?.user_id;
    if (!operatorId) throw new Error("No active real super admin is available");
    await client.query("select set_config('request.jwt.claim.sub', $1, false)", [operatorId]);
    await client.query("select set_config('request.jwt.claim.role', 'authenticated', false)");

    const setCallerRole = async (role) => {
      await client.query(`
        update public.profiles
        set role = $2::public.user_role,
            status = 'active',
            deleted_at = null,
            is_synthetic_user = false,
            profile_visibility = 'none'
        where user_id = $1
      `, [caller.id, role]);
    };
    await setCallerRole("member");
    await client.query(`
      update public.profiles
      set role = 'member', status = 'active', deleted_at = null, is_synthetic_user = false, profile_visibility = 'none'
      where user_id = $1
    `, [target.id]);

    const endpoint = `${baseUrl}/rest/v1/rpc/admin_assign_profile_role`;
    const assignmentBody = {
      target_user_id: target.id,
      next_role: "admin",
      change_reason: "Temporary role boundary verification.",
    };

    const memberAttempt = await request(endpoint, { token: accessToken, body: assignmentBody });
    assertDenied(memberAttempt, "member role assignment");
    checks.push("member_assignment_denied");

    await setCallerRole("admin");
    const adminAttempt = await request(endpoint, { token: accessToken, body: assignmentBody });
    assertDenied(adminAttempt, "ordinary admin role assignment");
    checks.push("ordinary_admin_assignment_denied");

    const permissionWrite = await request(`${baseUrl}/rest/v1/admin_role_permissions`, {
      token: accessToken,
      body: { role_key: "admin", permission_key: `smoke.${suffix}`, active: true },
    });
    assertDenied(permissionWrite, "ordinary admin permission write");
    checks.push("ordinary_admin_permission_write_denied");

    await setCallerRole("super_admin");
    const promote = await request(endpoint, { token: accessToken, body: assignmentBody });
    assertSucceeded(promote, "super admin role assignment");
    checks.push("super_admin_assignment_allowed");

    const promoted = await client.query("select role from public.profiles where user_id = $1", [target.id]);
    if (promoted.rows[0]?.role !== "admin") throw new Error("Target role was not persisted");
    const audit = await client.query(`
      select metadata
      from public.admin_actions
      where admin_id = $1 and target_id = $2 and action = 'profile_role_changed'
      order by created_at desc
      limit 1
    `, [caller.id, target.id]);
    if (audit.rows[0]?.metadata?.previous_role !== "member" || audit.rows[0]?.metadata?.next_role !== "admin") {
      throw new Error("Role assignment audit metadata is incomplete");
    }
    checks.push("role_and_audit_persisted");

    const demote = await request(endpoint, {
      token: accessToken,
      body: {
        target_user_id: target.id,
        next_role: "member",
        change_reason: "Return disposable target to its original role.",
      },
    });
    assertSucceeded(demote, "target role restoration");
    checks.push("target_role_restored");

    const selfDemotion = await request(endpoint, {
      token: accessToken,
      body: {
        target_user_id: caller.id,
        next_role: "admin",
        change_reason: "Verify that super admin self-demotion is blocked.",
      },
    });
    assertDenied(selfDemotion, "super admin self-demotion");
    checks.push("super_admin_self_demotion_denied");

    const functionDefinition = await client.query(`
      select pg_get_functiondef('public.admin_assign_profile_role(uuid, public.user_role, text)'::regprocedure) as definition
    `);
    if (!String(functionDefinition.rows[0]?.definition || "").includes("active_super_admin_count <= 1")) {
      throw new Error("Final super admin database guard is missing");
    }
    checks.push("final_super_admin_guard_present");

    console.log(JSON.stringify({ ok: true, projectRef, checks }));
  } finally {
    if (client) {
      if (caller?.id || target?.id) {
        await client.query(`
          delete from public.admin_actions
          where action = 'profile_role_changed'
            and (admin_id = $1 or target_id = $1 or target_id = $2)
        `, [caller?.id ?? null, target?.id ?? null]).catch(() => {});
      }
      await client.end().catch(() => {});
    }
    for (const user of [target, caller]) {
      if (!user?.id) continue;
      await request(`${baseUrl}/auth/v1/admin/users/${encodeURIComponent(user.id)}`, {
        service: true,
        method: "DELETE",
      }).catch(() => {});
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});

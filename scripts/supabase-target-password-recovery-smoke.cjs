const crypto = require("node:crypto");
const { Entry } = require("@napi-rs/keyring");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

loadLocalTargetContext();

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) {
  throw new Error("SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref");
}

const baseUrl = `https://${projectRef}.supabase.co`;
const recoveryRedirectUrl = String(
  process.env.SUPABASE_PASSWORD_RECOVERY_REDIRECT_URL
  || "https://kurdlove-beta.pages.dev/auth?mode=recovery",
).trim();
const parsedRecoveryRedirect = new URL(recoveryRedirectUrl);
const isLoopbackRecovery = parsedRecoveryRedirect.protocol === "http:"
  && ["localhost", "127.0.0.1", "[::1]"].includes(parsedRecoveryRedirect.hostname);
if (parsedRecoveryRedirect.protocol !== "https:" && !isLoopbackRecovery) {
  throw new Error("SUPABASE_PASSWORD_RECOVERY_REDIRECT_URL must use HTTPS, except for a loopback QA URL");
}
const anonKey = new Entry("kurdlove-supabase-anon", projectRef).getPassword();
const serviceRoleKey = new Entry("kurdlove-supabase-service-role", projectRef).getPassword();
if (!anonKey || !serviceRoleKey) throw new Error("Required Supabase credentials were not found in Windows Credential Manager");

async function request(pathname, { key = anonKey, token, expectedStatuses, ...init } = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    ...init,
    headers: {
      apikey: key,
      authorization: `Bearer ${token || key}`,
      "content-type": "application/json",
      ...(init.headers || {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  if (expectedStatuses?.includes(response.status)) return { response, body };
  if (!response.ok) {
    throw new Error(`${pathname} failed (${response.status}): ${body.message || body.error_description || body.error || "unknown error"}`);
  }
  return { response, body };
}

async function signIn(email, password, expectedStatuses) {
  return request("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: JSON.stringify({ email, password }),
    expectedStatuses,
  });
}

async function deleteUser(userId) {
  if (!userId) return;
  await request(`/auth/v1/admin/users/${userId}`, {
    method: "DELETE",
    key: serviceRoleKey,
    token: serviceRoleKey,
    expectedStatuses: [200, 204, 404],
  }).catch(() => undefined);
}

async function assertUserDeleted(userId) {
  const result = await request(`/auth/v1/admin/users/${userId}`, {
    method: "GET",
    key: serviceRoleKey,
    token: serviceRoleKey,
    expectedStatuses: [404],
  });
  if (result.response.status !== 404) throw new Error("Disposable recovery user still exists after cleanup");
}

async function main() {
  const nonce = crypto.randomUUID();
  const email = `password-recovery-${nonce}@qa.invalid`;
  const oldPassword = `Old-${crypto.randomBytes(18).toString("base64url")}!9`;
  const newPassword = `New-${crypto.randomBytes(18).toString("base64url")}!8`;
  let userId = null;

  try {
    const created = await request("/auth/v1/admin/users", {
      method: "POST",
      key: serviceRoleKey,
      token: serviceRoleKey,
      body: JSON.stringify({
        email,
        password: oldPassword,
        email_confirm: true,
        user_metadata: { purpose: "password_recovery_smoke" },
      }),
    });
    userId = created.body.id;
    if (!userId) throw new Error("Disposable recovery user was not created");

    const oldSession = await signIn(email, oldPassword);
    if (!oldSession.body.access_token || !oldSession.body.refresh_token) throw new Error("Initial password did not create a complete session");
    await request("/auth/v1/logout?scope=global", {
      method: "POST",
      key: serviceRoleKey,
      token: oldSession.body.access_token,
    });

    const generated = await request("/auth/v1/admin/generate_link", {
      method: "POST",
      key: serviceRoleKey,
      token: serviceRoleKey,
      body: JSON.stringify({
        type: "recovery",
        email,
        redirect_to: recoveryRedirectUrl,
      }),
    });
    const tokenHash = generated.body.hashed_token;
    if (!tokenHash || generated.body.verification_type !== "recovery") {
      throw new Error("Supabase did not generate a recovery token hash");
    }
    const generatedRedirect = String(generated.body.redirect_to || "");
    const generatedActionLink = String(generated.body.action_link || "");
    if (generatedRedirect !== recoveryRedirectUrl && !generatedActionLink.includes(encodeURIComponent(recoveryRedirectUrl))) {
      throw new Error("Recovery link did not retain the public mobile-safe KurdLove redirect");
    }

    const changedTokenSuffix = tokenHash.endsWith("0") ? "1" : "0";
    const modifiedTokenHash = `${tokenHash.slice(0, -1)}${changedTokenSuffix}`;
    const invalidVerification = await request("/auth/v1/verify", {
      method: "POST",
      body: JSON.stringify({ type: "recovery", token_hash: modifiedTokenHash }),
      expectedStatuses: [400, 401, 403],
    });
    if (invalidVerification.response.ok) throw new Error("Modified recovery token was accepted");

    const verified = await request("/auth/v1/verify", {
      method: "POST",
      body: JSON.stringify({ type: "recovery", token_hash: tokenHash }),
    });
    if (!verified.body.access_token || !verified.body.refresh_token) {
      throw new Error("Valid recovery token did not create a recovery session");
    }

    await request("/auth/v1/user", {
      method: "PUT",
      token: verified.body.access_token,
      body: JSON.stringify({ password: newPassword }),
    });
    await request("/auth/v1/logout?scope=global", {
      method: "POST",
      key: serviceRoleKey,
      token: verified.body.access_token,
    });

    const oldPasswordResult = await signIn(email, oldPassword, [400, 401, 403]);
    if (oldPasswordResult.response.ok) throw new Error("Old password was still accepted after recovery");
    const newSession = await signIn(email, newPassword);
    if (newSession.body.user?.id !== userId) throw new Error("New password did not authenticate the disposable user");
    await request("/auth/v1/logout?scope=global", {
      method: "POST",
      key: serviceRoleKey,
      token: newSession.body.access_token,
    });

    await deleteUser(userId);
    await assertUserDeleted(userId);
    userId = null;

    console.log(JSON.stringify({
      ok: true,
      projectRef,
      checks: {
        initialLogin: true,
        recoveryRedirect: true,
        recoveryRedirectPath: parsedRecoveryRedirect.pathname,
        modifiedTokenRejected: true,
        recoverySessionIssued: true,
        passwordUpdated: true,
        oldPasswordRejected: true,
        newPasswordAccepted: true,
      },
      cleanup: { authUserDeleted: true },
    }));
  } finally {
    await deleteUser(userId);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});

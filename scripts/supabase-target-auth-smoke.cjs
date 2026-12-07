const { Entry } = require('@napi-rs/keyring');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');

loadLocalTargetContext();

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) {
  throw new Error('SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref');
}

const baseUrl = `https://${projectRef}.supabase.co`;
const anonKey = new Entry('kurdlove-supabase-anon', projectRef).getPassword();
if (!anonKey) throw new Error('Supabase anon key was not found in Windows Credential Manager');

async function request(path, { accessToken, ...init } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      apikey: anonKey,
      'content-type': 'application/json',
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      ...init.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`${path} failed (${response.status}): ${body.message || body.error_description || body.hint || 'unknown error'}`);
  }
  return body;
}

async function assertAnonymousDenied(path) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: { apikey: anonKey, 'content-type': 'application/json' },
  });
  const body = await response.json().catch(() => ({}));
  if (response.ok) {
    if (Array.isArray(body) && body.length === 0) return;
    throw new Error(`Anonymous access unexpectedly returned data for ${path}`);
  }
  if (![401, 403].includes(response.status)) {
    throw new Error(`${path} returned unexpected denial status ${response.status}`);
  }
}

async function assertPublicContentBoundary() {
  const activeBlocks = await request(
    '/rest/v1/app_content_blocks?select=slug,area,title,body,cta_label&active=eq.true&area=eq.welcome&order=sort_order.asc,title.asc',
  );
  if (!Array.isArray(activeBlocks) || activeBlocks.length < 1) {
    throw new Error('Anonymous users could not read active welcome content');
  }

  const inactiveBlocks = await request(
    '/rest/v1/app_content_blocks?select=id&active=eq.false&limit=1',
  );
  if (!Array.isArray(inactiveBlocks) || inactiveBlocks.length !== 0) {
    throw new Error('Anonymous users could read inactive app content');
  }

  return {
    activeWelcomeBlocks: activeBlocks.length,
    inactiveBlocksReadable: false,
  };
}

async function signIn(email, password) {
  const result = await request('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  if (!result.access_token || !result.user?.id) throw new Error(`Invalid sign-in response for ${email}`);
  return result;
}

async function assertAccount({ email, passwordService, expectedRole, allowedStatuses, requirePrivate }) {
  const password = new Entry(passwordService, email).getPassword();
  if (!password) throw new Error(`Password credential missing for ${email}`);
  const session = await signIn(email, password);
  const profile = await request(
    `/rest/v1/profiles?select=user_id,role,status,is_synthetic_user&user_id=eq.${encodeURIComponent(session.user.id)}`,
    { accessToken: session.access_token },
  );
  if (!Array.isArray(profile) || profile.length !== 1) throw new Error(`Own profile was not readable for ${email}`);
  if (profile[0].role !== expectedRole || !allowedStatuses.includes(profile[0].status) || profile[0].is_synthetic_user !== false) {
    throw new Error(`Unexpected profile authorization state for ${email}`);
  }
  const settings = await request(
    `/rest/v1/user_settings?select=profile_visibility&user_id=eq.${encodeURIComponent(session.user.id)}`,
    { accessToken: session.access_token },
  );
  const profileVisibility = settings[0]?.profile_visibility;
  if (!Array.isArray(settings) || !['everyone', 'connections', 'none'].includes(profileVisibility)) {
    throw new Error(`Own visibility setting was not readable for ${email}`);
  }
  if (requirePrivate && profileVisibility !== 'none') {
    throw new Error(`Private admin visibility was not enforced for ${email}`);
  }
  let adminChecks;
  if (expectedRole === 'super_admin') {
    const providers = await request('/rest/v1/service_providers?select=id&limit=1', {
      accessToken: session.access_token,
    });
    const listings = await request('/rest/v1/service_listings?select=id&limit=1', {
      accessToken: session.access_token,
    });
    const syntheticUsers = await request('/rest/v1/rpc/synthetic_user_readiness_search', {
      method: 'POST',
      accessToken: session.access_token,
      body: JSON.stringify({
        search_term: null,
        status_filter: null,
        source_filter: null,
        page_offset: 0,
        page_limit: 1,
      }),
    });
    const syntheticPool = await request('/rest/v1/rpc/admin_synthetic_photo_pool_status', {
      method: 'POST',
      accessToken: session.access_token,
      body: JSON.stringify({ requested_photos_per_profile: 4 }),
    });
    if (![providers, listings, syntheticUsers, syntheticPool].every(Array.isArray)) {
      throw new Error('Admin service or synthetic readiness checks returned an invalid response');
    }
    adminChecks = {
      serviceVisibilityQueryable: true,
      syntheticReadinessQueryable: true,
      syntheticPhotoPoolQueryable: true,
    };
  }
  await request('/auth/v1/logout', { method: 'POST', accessToken: session.access_token });
  return {
    email,
    role: profile[0].role,
    status: profile[0].status,
    profileVisibility,
    private: profileVisibility === 'none',
    adminChecks,
  };
}

async function main() {
  await assertAnonymousDenied('/rest/v1/profiles?select=user_id&limit=1');
  const publicContent = await assertPublicContentBoundary();

  const accounts = [];
  accounts.push(await assertAccount({
    email: 'kurdish.designer+qa01@gmail.com',
    passwordService: `kurdlove-qa-password-${projectRef}`,
    expectedRole: 'member',
    allowedStatuses: ['incomplete', 'active'],
    requirePrivate: false,
  }));
  accounts.push(await assertAccount({
    email: 'kurdish.designer@gmail.com',
    passwordService: `kurdlove-super-admin-${projectRef}`,
    expectedRole: 'super_admin',
    allowedStatuses: ['active'],
    requirePrivate: true,
  }));

  console.log(JSON.stringify({
    ok: true,
    projectRef,
    anonymousProfilesReadable: false,
    publicContent,
    accounts,
  }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});

const { Entry } = require('@napi-rs/keyring');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');

loadLocalTargetContext();

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error('Invalid target project ref');

const baseUrl = `https://${projectRef}.supabase.co`;
const email = 'kurdish.designer@gmail.com';
const anonKey = new Entry('kurdlove-supabase-anon', projectRef).getPassword();
const password = new Entry(`kurdlove-super-admin-${projectRef}`, email).getPassword();
if (!anonKey || !password) throw new Error('Required admin smoke credentials are missing');

async function jsonRequest(url, { accessToken, expectedStatus = 200, ...init } = {}) {
  const response = await fetch(url, {
    ...init,
    headers: {
      apikey: anonKey,
      'content-type': 'application/json',
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      ...init.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (response.status !== expectedStatus) {
    throw new Error(`${url} returned ${response.status}; expected ${expectedStatus}: ${body.message || 'unknown error'}`);
  }
  return body;
}

async function main() {
  const session = await jsonRequest(`${baseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  const accessToken = session.access_token;
  if (!accessToken || !session.user?.id) throw new Error('Invalid super-admin sign-in response');

  const disabledFunctions = [
    'admin-create-synthetic-users',
    'admin-generate-curated-synthetic-users',
    'admin-upload-synthetic-photo',
  ];
  for (const functionName of disabledFunctions) {
    await jsonRequest(`${baseUrl}/functions/v1/${functionName}`, {
      method: 'POST',
      accessToken,
      expectedStatus: 410,
      body: JSON.stringify({ mode: 'dry_run' }),
    });
  }

  const options = await jsonRequest(
    `${baseUrl}/rest/v1/service_category_options?select=id,label&active=eq.true&order=sort_order.asc&limit=1`,
    { accessToken },
  );
  const option = options[0];
  if (!option?.id || !option.label) throw new Error('No active service category option is available for admin smoke');

  await jsonRequest(`${baseUrl}/functions/v1/admin-upsert-master-data`, {
    method: 'POST',
    accessToken,
    body: JSON.stringify({ table: 'service_category_options', id: option.id, values: { label: option.label } }),
  });

  const auditRows = await jsonRequest(
    `${baseUrl}/rest/v1/admin_actions?select=action,target_type&admin_id=eq.${encodeURIComponent(session.user.id)}&order=created_at.desc&limit=1`,
    { accessToken },
  );
  if (auditRows[0]?.action !== 'admin_update_master_data') throw new Error('Admin audit action was not recorded');

  await jsonRequest(`${baseUrl}/auth/v1/logout`, { method: 'POST', accessToken, expectedStatus: 204 });
  console.log(JSON.stringify({
    ok: true,
    projectRef,
    disabledSyntheticFunctionsVerified: disabledFunctions.length,
    masterDataMutationAuthorized: true,
    auditActionRecorded: true,
  }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});

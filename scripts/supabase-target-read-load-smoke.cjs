const { performance } = require('node:perf_hooks');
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

const qaAccounts = [
  { key: 'QA-01', email: 'kurdish.designer+qa01@gmail.com' },
  { key: 'QA-02', email: 'kurdish.designer+qa02@gmail.com' },
  { key: 'QA-03', email: 'kurdish.designer+qa03@gmail.com' },
];
const scenarios = [
  { name: 'profiles', path: '/rest/v1/profiles?select=user_id,status&deleted_at=is.null&limit=25' },
  { name: 'feed', path: '/rest/v1/posts?select=id,author_id,status&deleted_at=is.null&order=created_at.desc&limit=25' },
  { name: 'events', path: '/rest/v1/events?select=id,organizer_id,status&deleted_at=is.null&order=starts_at.asc&limit=25' },
  { name: 'questions', path: '/rest/v1/questions?select=id,author_id,status&deleted_at=is.null&order=created_at.desc&limit=25' },
  { name: 'services', path: '/rest/v1/service_providers?select=id,owner_id,status&deleted_at=is.null&limit=25' },
  { name: 'notifications', path: (session) => `/rest/v1/notifications?select=id,user_id&user_id=eq.${session.id}&deleted_at=is.null&limit=25` },
  { name: 'conversations', path: (session) => `/rest/v1/conversation_members?select=conversation_id,user_id&user_id=eq.${session.id}&limit=25` },
];

const rounds = 10;
const timeoutMs = 10_000;
const p95LimitMs = 1_500;

async function fetchWithTimeout(url, init) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function signIn(account) {
  const password = new Entry(`kurdlove-qa-password-${projectRef}`, account.email).getPassword();
  if (!password) throw new Error(`Password credential missing for ${account.key}`);
  const response = await fetchWithTimeout(`${baseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anonKey, 'content-type': 'application/json' },
    body: JSON.stringify({ email: account.email, password }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token || !body.user?.id) {
    throw new Error(`${account.key} sign-in failed with HTTP ${response.status}`);
  }
  return { key: account.key, id: body.user.id, accessToken: body.access_token };
}

async function runRead(session, scenario) {
  const path = typeof scenario.path === 'function' ? scenario.path(session) : scenario.path;
  const startedAt = performance.now();
  try {
    const response = await fetchWithTimeout(`${baseUrl}${path}`, {
      method: 'GET',
      headers: {
        apikey: anonKey,
        authorization: `Bearer ${session.accessToken}`,
        accept: 'application/json',
      },
    });
    await response.arrayBuffer();
    return {
      account: session.key,
      scenario: scenario.name,
      status: response.status,
      durationMs: performance.now() - startedAt,
      ok: response.ok,
    };
  } catch (error) {
    return {
      account: session.key,
      scenario: scenario.name,
      status: 0,
      durationMs: performance.now() - startedAt,
      ok: false,
      error: error instanceof Error ? error.name : 'RequestError',
    };
  }
}

function percentile(values, percent) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((percent / 100) * sorted.length) - 1)];
}

async function main() {
  const sessions = [];
  for (const account of qaAccounts) sessions.push(await signIn(account));

  const results = [];
  for (let round = 0; round < rounds; round += 1) {
    const roundResults = await Promise.all(
      sessions.flatMap((session) => scenarios.map((scenario) => runRead(session, scenario))),
    );
    results.push(...roundResults);
  }

  const summary = scenarios.map((scenario) => {
    const samples = results.filter((result) => result.scenario === scenario.name);
    const durations = samples.map((sample) => sample.durationMs);
    return {
      scenario: scenario.name,
      requests: samples.length,
      failures: samples.filter((sample) => !sample.ok).length,
      p50Ms: Math.round(percentile(durations, 50)),
      p95Ms: Math.round(percentile(durations, 95)),
      maxMs: Math.round(Math.max(...durations)),
    };
  });
  const failedRequests = results.filter((result) => !result.ok);
  const slowScenarios = summary.filter((item) => item.p95Ms > p95LimitMs);
  const report = {
    status: failedRequests.length === 0 && slowScenarios.length === 0 ? 'ok' : 'failed',
    mode: 'authenticated-read-only',
    accounts: sessions.length,
    rounds,
    concurrentRequestsPerRound: sessions.length * scenarios.length,
    totalRequests: results.length,
    thresholds: { requestTimeoutMs: timeoutMs, scenarioP95Ms: p95LimitMs },
    summary,
    failures: failedRequests.map(({ account, scenario, status, error }) => ({ account, scenario, status, error })),
    slowScenarios: slowScenarios.map(({ scenario, p95Ms }) => ({ scenario, p95Ms })),
  };
  console.log(JSON.stringify(report, null, 2));
  if (report.status !== 'ok') process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});

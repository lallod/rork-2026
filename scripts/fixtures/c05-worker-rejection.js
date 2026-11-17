import { createClient } from '@supabase/supabase-js';

export const PROJECT = 'jajzwkfwuoxkvisvznet';
export const ORIGIN = 'https://kurdlove-admin-staging.pages.dev';
export const OWNER = '2d0d51ec-3171-48d3-8369-300a721a48bc';
export const WORKERS = ['process-account-deletions', 'process-media-deletions'];
export const EXPIRES = Date.parse('2026-10-20T22:00:00Z');
export const ATTEMPT = 'c05-worker-rejection-20261020';
export const INVALID_BODY = '{';
const API = `https://${PROJECT}.supabase.co`;

export function assertPage(origin, now) {
  if (origin !== ORIGIN || !Number.isFinite(now) || now >= EXPIRES) throw Error('TEST_WINDOW_CLOSED');
}

export function assertOwner(user, profile) {
  if (user?.id !== OWNER || profile?.user_id !== OWNER || profile?.role !== 'super_admin'
    || profile?.status !== 'active' || profile.deleted_at !== null || profile.is_synthetic_user !== false) {
    throw Error('EXISTING_ADMIN_REQUIRED');
  }
}

export function allowedRequest(input, init = {}) {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  if (url.origin !== API) return false;
  if (url.pathname === '/auth/v1/user') return method === 'GET' && !url.search;
  if (url.pathname === '/auth/v1/token') return method === 'POST' && url.search === '?grant_type=refresh_token';
  if (url.pathname === '/rest/v1/profiles') {
    return method === 'GET'
      && url.searchParams.get('user_id') === `eq.${OWNER}`
      && url.searchParams.get('select') === 'user_id,role,status,deleted_at,is_synthetic_user'
      && [...url.searchParams.keys()].every(key => ['select', 'user_id'].includes(key));
  }
  return WORKERS.some(worker => url.pathname === `/functions/v1/${worker}`)
    && !url.search && method === 'POST' && init.body === INVALID_BODY;
}

export function verifyResponse(status, payload) {
  if (status !== 400 || payload?.message !== 'Invalid worker request') throw Error('UNEXPECTED_WORKER_RESPONSE');
}

export async function startProbe(publicKey) {
  const status = document.querySelector('#status');
  const run = document.querySelector('#run');
  const result = document.querySelector('#result');
  const controller = new AbortController();
  const called = new Set();
  window.addEventListener('pagehide', () => controller.abort(), { once: true });
  const client = createClient(API, publicKey, {
    auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, storage: window.sessionStorage },
    global: { fetch: async (input, init = {}) => {
      assertPage(window.location.origin, Date.now());
      if (!allowedRequest(input, init)) throw Error('REQUEST_OUTSIDE_TEST');
      const url = new URL(typeof input === 'string' ? input : input.url);
      if (url.pathname.startsWith('/functions/')) {
        if (called.has(url.pathname)) throw Error('NO_RETRY');
        called.add(url.pathname);
      }
      return fetch(input, { ...init, redirect: 'error', cache: 'no-store',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]) });
    } },
  });
  async function identity() {
    const { data, error } = await client.auth.getUser();
    if (error) throw Error('NORMAL_ADMIN_SIGNIN_REQUIRED');
    const profile = await client.from('profiles').select('user_id,role,status,deleted_at,is_synthetic_user')
      .eq('user_id', OWNER).maybeSingle();
    if (profile.error) throw Error('ADMIN_PROFILE_UNAVAILABLE');
    assertOwner(data.user, profile.data);
  }
  try {
    assertPage(window.location.origin, Date.now());
    if (sessionStorage.getItem(ATTEMPT)) throw Error('ATTEMPT_ALREADY_RECORDED');
    await identity();
    status.textContent = 'Existing staging administrator verified. No job has run.';
    run.disabled = false;
  } catch (error) {
    status.textContent = error.message;
    return;
  }
  run.addEventListener('click', async () => {
    run.disabled = true;
    const report = { taskId: 'C05', origin: window.location.origin, at: new Date().toISOString(),
      body: INVALID_BODY, results: [], status: 'STARTED' };
    try {
      assertPage(window.location.origin, Date.now());
      if (sessionStorage.getItem(ATTEMPT)) throw Error('ATTEMPT_ALREADY_RECORDED');
      sessionStorage.setItem(ATTEMPT, report.at);
      await identity();
      status.textContent = 'Checking fixed invalid requests. No retry.';
      for (const worker of WORKERS) {
        const response = await client.functions.invoke(worker, {
          body: INVALID_BODY, headers: { 'Content-Type': 'application/json' },
        });
        const context = response.response ?? response.error?.context;
        if (!(context instanceof Response)) throw Error('NO_HTTP_RESPONSE');
        const payload = await context.clone().json();
        report.results.push({ worker, status: context.status, message: payload?.message ?? null });
        verifyResponse(context.status, payload);
      }
      report.status = 'PASS_AUTHENTICATED_INVALID_BODY_REJECTION';
      status.textContent = 'Both workers rejected invalid input with HTTP 400. Check database preservation separately.';
    } catch (error) {
      report.status = 'STOPPED_RECONCILE_BEFORE_RETRY';
      report.failure = error.message;
      status.textContent = 'Stopped. No retry or further worker request.';
    }
    report.finishedAt = new Date().toISOString();
    result.textContent = JSON.stringify(report, null, 2);
  }, { once: true });
}

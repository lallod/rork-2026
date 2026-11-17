import { createClient } from '@supabase/supabase-js';
import { assertOwner, allowedRequest as allowedIdentityRequest } from './c05-worker-rejection';

export const ORIGIN = 'https://kurdlove-admin-staging.pages.dev';
export const API = 'https://jajzwkfwuoxkvisvznet.supabase.co';
export const OWNER = '2d0d51ec-3171-48d3-8369-300a721a48bc';
export const PREFIX = '/admin/c05-single-job-20261020/';
export const WORKER = 'process-account-deletions';
export const QUEUE_FIELDS = 'id,user_id,status,legal_hold_reason,metadata';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function assertContract(contract) {
  if (!UUID.test(contract?.requestId) || !UUID.test(contract?.userId)
    || !UUID.test(contract?.runId) || contract.userId === OWNER
    || contract.email !== 'c05-worker-20261020@qa.invalid'
    || !Number.isFinite(contract.issuedAt) || !Number.isFinite(contract.expiresAt)
    || contract.expiresAt <= contract.issuedAt
    || contract.expiresAt - contract.issuedAt > 4 * 60 * 60 * 1000) throw Error('INVALID_FIXED_SCOPE');
}

export function assertPage(contract, origin, pathname, now) {
  assertContract(contract);
  if (origin !== ORIGIN || pathname !== PREFIX || !Number.isFinite(now)
    || now < contract.issuedAt || now >= contract.expiresAt) throw Error('TEST_WINDOW_CLOSED');
}

export function workerBody(contract) {
  assertContract(contract);
  return JSON.stringify({ job_id: contract.requestId, limit: 1 });
}

export function allowedRequest(contract, input, init = {}) {
  assertContract(contract);
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  if (url.origin !== API) return false;
  if (url.pathname === `/functions/v1/${WORKER}`) {
    return method === 'POST' && !url.search && init.body === workerBody(contract);
  }
  if (url.pathname.startsWith('/functions/')) return false;
  if (url.pathname === '/rest/v1/account_deletion_requests') {
    return method === 'GET' && url.searchParams.get('id') === `eq.${contract.requestId}`
      && url.searchParams.get('select') === QUEUE_FIELDS
      && [...url.searchParams.keys()].every(key => ['select', 'id'].includes(key));
  }
  return allowedIdentityRequest(input, init);
}

export function assertQueue(contract, queue) {
  assertContract(contract);
  if (queue?.id !== contract.requestId || queue.user_id !== contract.userId
    || queue.status !== 'requested' || queue.legal_hold_reason !== null
    || queue.metadata?.source !== 'c05_hosted_worker_fixture'
    || queue.metadata?.run_id !== contract.runId) throw Error('FIXTURE_QUEUE_CHANGED');
}

export function verifyResponse(status, data) {
  if (status !== 200 || data?.claimed !== 1 || data.completed !== 1
    || data.failed !== 0 || data.filesRemoved !== 1) throw Error('SUCCESS_NOT_CONFIRMED');
}

export async function startProbe(publicKey, contract) {
  const status = document.querySelector('#status');
  const run = document.querySelector('#run');
  const result = document.querySelector('#result');
  const attempt = `c05-single-job:${contract.requestId}`;
  const controller = new AbortController();
  let called = false;
  window.addEventListener('pagehide', () => controller.abort(), { once: true });
  const checkPage = () => assertPage(contract, location.origin, location.pathname, Date.now());
  const client = createClient(API, publicKey, {
    auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, storage: sessionStorage },
    global: { fetch: async (input, init = {}) => {
      checkPage();
      if (!allowedRequest(contract, input, init)) throw Error('REQUEST_OUTSIDE_FIXED_SCOPE');
      if (new URL(typeof input === 'string' ? input : input.url).pathname.startsWith('/functions/')) {
        if (called) throw Error('NO_RETRY');
        called = true;
      }
      return fetch(input, { ...init, redirect: 'error', cache: 'no-store',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]) });
    } },
  });
  async function verifyIdentityAndQueue() {
    const identity = await client.auth.getUser();
    if (identity.error) throw Error('NORMAL_ADMIN_SIGNIN_REQUIRED');
    const profile = await client.from('profiles').select('user_id,role,status,deleted_at,is_synthetic_user')
      .eq('user_id', OWNER).maybeSingle();
    if (profile.error) throw Error('ADMIN_PROFILE_UNAVAILABLE');
    assertOwner(identity.data.user, profile.data);
    const queue = await client.from('account_deletion_requests').select(QUEUE_FIELDS).eq('id', contract.requestId).single();
    if (queue.error) throw Error('FIXTURE_QUEUE_UNAVAILABLE');
    assertQueue(contract, queue.data);
  }
  try {
    checkPage();
    if (sessionStorage.getItem(attempt)) throw Error('ATTEMPT_ALREADY_RECORDED');
    await verifyIdentityAndQueue();
    status.textContent = `One disposable account: ${contract.email}. One image. No other job is allowed.`;
    run.disabled = false;
  } catch (error) { status.textContent = error.message; return; }
  run.addEventListener('click', async () => {
    run.disabled = true;
    const report = { taskId: 'C05', at: new Date().toISOString(), requestId: contract.requestId,
      userId: contract.userId, runId: contract.runId, status: 'STARTED' };
    try {
      checkPage();
      if (sessionStorage.getItem(attempt)) throw Error('ATTEMPT_ALREADY_RECORDED');
      sessionStorage.setItem(attempt, report.at);
      await verifyIdentityAndQueue();
      status.textContent = 'Running the single approved fixture job. No automatic retry.';
      const response = await client.functions.invoke(WORKER, {
        body: workerBody(contract), headers: { 'Content-Type': 'application/json' },
      });
      const context = response.response ?? response.error?.context;
      if (!(context instanceof Response)) throw Error('NO_HTTP_RESPONSE');
      const payload = response.data ?? (context.bodyUsed ? null : await context.clone().json());
      report.httpStatus = context.status;
      report.summary = payload?.data;
      verifyResponse(context.status, report.summary);
      report.status = 'WORKER_RESPONSE_PASS_PENDING_INDEPENDENT_CHECK';
      status.textContent = 'Worker reports one completed job. Independent data and heartbeat checks are still required.';
    } catch (error) {
      report.status = 'STOPPED_RECONCILE_BEFORE_RETRY';
      report.failure = error.message;
      status.textContent = 'Stopped. Reconcile the exact request in the database before any further action.';
    }
    report.finishedAt = new Date().toISOString();
    result.textContent = JSON.stringify(report, null, 2);
  }, { once: true });
}

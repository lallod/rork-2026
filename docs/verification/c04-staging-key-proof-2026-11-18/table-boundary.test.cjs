'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {endpoint, requestOptions, runPair} = require('./table-boundary.cjs');
const token = 'header.claims.' + Buffer.alloc(32, 7).toString('base64url');

test('fixed staging path, HEAD, zero rows, no schema root or count', () => {
  const url = new URL(endpoint), options = requestOptions('api-key', 'bearer');
  assert.equal(url.origin, 'https://jajzwkfwuoxkvisvznet.supabase.co');
  assert.equal(url.pathname, '/rest/v1/app_content_blocks');
  assert.equal(url.search, '?select=id&limit=0');
  assert.equal(options.method, 'HEAD');
  assert.equal(options.redirect, 'error');
  assert.equal(options.headers.Accept, 'application/json');
  assert.equal(options.headers.Prefer, undefined);
});

test('successful baseline then one changed signature, same API key, no body read', async () => {
  const calls = [];
  const result = await runPair(token, async (url, options) => {
    calls.push({url, options});
    return {status: calls.length === 1 ? 200 : 401, redirected: false, headers: new Headers(), body: null};
  });
  assert.equal(result.passed, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].options.headers.apikey, calls[1].options.headers.apikey);
  const first = calls[0].options.headers.Authorization.split('.');
  const second = calls[1].options.headers.Authorization.split('.');
  assert.deepEqual(first.slice(0, 2), second.slice(0, 2));
  const a = Buffer.from(first[2], 'base64url'), b = Buffer.from(second[2], 'base64url');
  assert.equal(a[0] ^ b[0], 1);
  assert.deepEqual(a.subarray(1), b.subarray(1));
  assert(result.requests.every(item => item.responseBodyRead === false));
});

test('failed baseline stops before negative control and never retries', async () => {
  let count = 0;
  const result = await runPair(token, async () => {
    count++;
    return {status: 401, redirected: false, headers: new Headers(), body: null};
  });
  assert.equal(count, 1);
  assert.equal(result.passed, false);
});

test('redirected baseline is not accepted and stops', async () => {
  let count = 0;
  const result = await runPair(token, async () => {
    count++;
    return {status: 200, redirected: true, headers: new Headers(), body: null};
  });
  assert.equal(count, 1);
  assert.equal(result.passed, false);
});

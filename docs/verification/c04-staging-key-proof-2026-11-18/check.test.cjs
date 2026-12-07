'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {decodePublicKey, tamperSignature, requestOptions, acceptedPair} = require('./check.cjs');
const sha = value => createHash('sha256').update(value).digest('hex');
const token = (claimDelta = {}, headerDelta = {}) => [
  Buffer.from(JSON.stringify({alg: 'HS256', typ: 'JWT', ...headerDelta})).toString('base64url'),
  Buffer.from(JSON.stringify({ref: 'jajzwkfwuoxkvisvznet', role: 'anon', exp: 2000, ...claimDelta})).toString('base64url'),
  Buffer.alloc(32, 42).toString('base64url'),
].join('.');

test('accepts only the hash-bound staging anon claim shape, not a decoded signature claim', () => {
  const value = token();
  assert.equal(decodePublicKey(value, sha(value), 1000).claims.role, 'anon');
  assert.throws(() => decodePublicKey(value, 'different', 1000));
  for (const [claims, header] of [[{ref: 'other-project'}, {}], [{role: 'service_role'}, {}], [{sub: 'test-member'}, {}],
    [{exp: 999}, {}], [{nbf: 1001}, {}], [{}, {alg: 'none'}]]) {
    const bad = token(claims, header);
    assert.throws(() => decodePublicKey(bad, sha(bad), 1000));
  }
});

test('changes exactly one signature bit, preserving header, claims and signature length', () => {
  const before = token(), after = tamperSignature(before);
  assert.deepEqual(after.split('.').slice(0, 2), before.split('.').slice(0, 2));
  const a = Buffer.from(before.split('.')[2], 'base64url'), b = Buffer.from(after.split('.')[2], 'base64url');
  assert.equal(a.length, b.length);
  let bits = 0;
  for (let i = 0; i < a.length; i++) bits += (a[i] ^ b[i]).toString(2).replaceAll('0', '').length;
  assert.equal(bits, 1);
});

test('uses the unchanged public API key and only HEAD with redirects refused', () => {
  const value = token(), other = tamperSignature(value);
  const first = requestOptions(value, value), second = requestOptions(value, other);
  assert.equal(first.method, 'HEAD'); assert.equal(second.method, 'HEAD');
  assert.equal(first.redirect, 'error'); assert.equal(second.redirect, 'error');
  assert.equal(first.body, undefined); assert.equal(second.body, undefined);
  assert.equal(first.headers.apikey, second.headers.apikey);
  assert.notEqual(first.headers.Authorization, second.headers.Authorization);
});

test('only a no-body 200/401 pair counts as accepted evidence', () => {
  const original = {status: 200, redirected: false, responseBodyRead: false};
  const tampered = {...original, status: 401};
  assert.equal(acceptedPair(original, tampered), true);
  for (const status of [200, 301, 400, 403, 429, 500]) assert.equal(acceptedPair(original, {...tampered, status}), false);
  assert.equal(acceptedPair({...original, redirected: true}, tampered), false);
  assert.equal(acceptedPair(original, {...tampered, responseBodyRead: true}), false);
});

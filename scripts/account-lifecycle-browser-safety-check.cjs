const assert = require('node:assert/strict');
const { test } = require('node:test');
const { allowedRequest } = require('./lib/account-lifecycle-browser-probe.cjs');
const stage = 'https://jajzwkfwuoxkvisvznet.supabase.co';
const local = 'http://127.0.0.1:1234';
const fixture = { id: 'fixture-owner', email: 'fixture@example.invalid', password: 'test-password', paths: ['fixture-owner/original.png'] };
const token = (sub, role = 'authenticated') => `Bearer header.${Buffer.from(JSON.stringify({ sub, role })).toString('base64url')}.signature`;
const allowed = (pathname, body, extra = {}) => allowedRequest({ url: stage + pathname, method: 'POST', body, authorization: token(fixture.id), ...extra }, fixture, local);

test('only exact staging and local preview origins are allowed', () => {
  assert.equal(allowed('/rest/v1/profiles', null, { method: 'GET' }), true);
  for (const url of ['https://eauapgyhgzzasibwfxpp.supabase.co/rest/v1/profiles', stage + '.attacker.test/rest/v1/profiles', 'https://example.com']) {
    assert.equal(allowed('/', null, { url, method: 'GET' }), false);
  }
  assert.equal(allowed('/', null, { url: local, method: 'GET' }), true);
  assert.equal(allowed('/', {}, { url: local }), false);
});
test('UI login is limited to the disposable credential and password grant', () => {
  assert.equal(allowed('/auth/v1/token?grant_type=password', { email: fixture.email, password: fixture.password }, { authorization: '' }), true);
  assert.equal(allowed('/auth/v1/token?grant_type=password', { email: 'other@example.invalid', password: fixture.password }), false);
  assert.equal(allowed('/auth/v1/token?grant_type=refresh_token', { refresh_token: 'unknown' }), false);
});
test('mutations require a subject authenticated session, never service role or another owner', () => {
  for (const authorization of ['', token('other'), token(fixture.id, 'service_role')]) {
    assert.equal(allowed('/functions/v1/delete-account-soft', {}, { authorization }), false);
  }
  assert.equal(allowed('/functions/v1/delete-account-soft', {}), true);
});
test('only fixture visibility and interface language table writes are allowed', () => {
  assert.equal(allowed('/rest/v1/user_settings', { user_id: fixture.id, profile_visibility: 'none' }), true);
  assert.equal(allowed('/rest/v1/user_settings', { user_id: fixture.id, app_language: 'ckb' }), true);
  assert.equal(allowed('/rest/v1/user_settings', { user_id: 'other', app_language: 'ckb' }), false);
  for (const body of [{ user_id: 'other', profile_visibility: 'none' }, { user_id: fixture.id, profile_visibility: 'none', role: 'admin' }]) {
    assert.equal(allowed('/rest/v1/user_settings', body), false);
  }
  assert.equal(allowed('/rest/v1/profiles', { user_id: fixture.id }), false);
  assert.equal(allowed('/auth/v1/admin/users', {}), false);
  assert.equal(allowed('/functions/v1/process-account-deletions', {}), false);
});
test('signed URL requests are limited to exact fixture photo paths', () => {
  assert.equal(allowed('/storage/v1/object/sign/profile-photos', { paths: fixture.paths }), true);
  assert.equal(allowed('/storage/v1/object/sign/profile-photos', { paths: ['other/image.png'] }), false);
  assert.equal(allowed('/storage/v1/object/sign/profile-photos/fixture-owner/original.png', {}), true);
  assert.equal(allowed('/storage/v1/object/sign/profile-photos/other/image.png', {}), false);
  assert.equal(allowed('/storage/v1/object/profile-photos', { prefixes: fixture.paths }, { method: 'DELETE' }), false);
});

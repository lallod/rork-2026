const assert = require('node:assert/strict');
const test = require('node:test');
const { validateRequest } = require('./a06-stage-ai-profile-preferences-check.cjs');
const s = {
  anon: 'anon', service: 'service', aiId: '11111111-1111-4111-8111-111111111111',
  fixtures: [
    { id: '22222222-2222-4222-8222-222222222222', token: 'owner' },
    { id: '33333333-3333-4333-8333-333333333333', token: 'actor' },
  ],
};
const rpc = (body, token = 'owner') => validateRequest('/rest/v1/rpc/set_beta_synthetic_profile_interaction', { method: 'POST', token, body }, s);
const body = { profile_id_value: s.aiId, interaction_type_value: 'hide', enabled_value: true };
test('Only fixture AI targets and hide/block payloads can be written', () => {
  rpc(body); rpc({ ...body, interaction_type_value: 'block' });
  for (const patch of [{ profile_id_value: s.fixtures[0].id }, { interaction_type_value: 'follow' }, { user_id: s.fixtures[1].id }, { enabled_value: 'true' }]) assert.throws(() => rpc({ ...body, ...patch }));
});
test('Service or unrelated tokens cannot reach content endpoints', () => {
  for (const token of ['service', 'foreign', undefined]) assert.throws(() => rpc(body, token === undefined ? null : token));
});
test('Ordinary preference writes require fixture owner and fixture target', () => {
  const route = '/rest/v1/blocks?on_conflict=blocker_id,blocked_id';
  const row = { blocker_id: s.fixtures[0].id, blocked_id: s.fixtures[1].id, deleted_at: null };
  const run = value => validateRequest(route, { method: 'POST', token: 'owner', body: [value] }, s);
  run(row);
  for (const patch of [{ blocker_id: s.fixtures[1].id }, { blocked_id: s.aiId }, { extra: true }, { deleted_at: 'yesterday' }]) assert.throws(() => run({ ...row, ...patch }));
});
test('Removal is soft and bounded to a single other fixture', () => {
  const route = `/rest/v1/profile_hides?viewer_id=eq.${s.fixtures[0].id}&hidden_user_id=in.(${s.fixtures[1].id})`;
  const args = { method: 'PATCH', token: 'owner', body: { deleted_at: new Date().toISOString() } };
  validateRequest(route, args, s);
  assert.throws(() => validateRequest(route, { ...args, method: 'DELETE' }, s));
  assert.throws(() => validateRequest(route.replace(s.fixtures[1].id, s.aiId), args, s));
  assert.throws(() => validateRequest(route, { ...args, body: { deleted_at: null } }, s));
});
test('Production origins, unbounded table reads and settings writes are refused', () => {
  const args = { method: 'GET', token: 'owner' };
  for (const route of ['https://example.com/rest/v1/blocks', '//example.com/rest/v1/blocks', '/rest/v1/blocks?select=*', '/rest/v1/profiles?select=*']) assert.throws(() => validateRequest(route, args, s));
  assert.throws(() => validateRequest('/rest/v1/user_settings?user_id=eq.' + s.fixtures[0].id + '&select=*', { ...args, method: 'POST', body: {} }, s));
});
test('AI classification cannot look up non-fixture profiles', () => {
  const route = '/rest/v1/rpc/beta_synthetic_profile_engagement';
  validateRequest(route, { method: 'POST', token: 'owner', body: { profile_ids: [s.aiId, s.fixtures[1].id] } }, s);
  assert.throws(() => validateRequest(route, { method: 'POST', token: 'owner', body: { profile_ids: ['foreign'] } }, s));
});

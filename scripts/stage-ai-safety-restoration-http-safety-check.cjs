const assert = require('node:assert/strict'), test = require('node:test');
const { validateRequest } = require('./a06-stage-ai-safety-restoration-check.cjs');
const s = { anon: 'anon', service: 'service', aiId: 'ai-fixture', postId: 'post-fixture', unknownId: 'absent-fixture',
  fixtures: [{ id: 'owner-id', token: 'owner' }, { id: 'actor-id', token: 'actor' }] };
const profile = { profile_id_value: s.aiId, interaction_type_value: 'hide', enabled_value: false };
const post = { activity_id_value: s.postId, interaction_type_value: 'hide', enabled_value: false, reaction_value: null };
const rpc = (name, body, token = 'owner') => validateRequest('/rest/v1/rpc/' + name, { method: 'POST', token, body }, s);
test('Only fixture profile targets and exact safety/follow controls', () => {
  const name = 'set_beta_synthetic_profile_interaction'; rpc(name, profile);
  rpc(name, { ...profile, profile_id_value: s.unknownId });
  for (const patch of [{ profile_id_value: 'foreign' }, { interaction_type_value: 'message' }, { user_id: 'actor-id' }, { enabled_value: 'false' }]) {
    assert.throws(() => rpc(name, { ...profile, ...patch }));
  }
});
test('Only fixture post targets and exact hide/like controls', () => {
  const name = 'set_beta_synthetic_activity_interaction'; rpc(name, post);
  rpc(name, { ...post, activity_id_value: s.unknownId });
  for (const patch of [{ activity_id_value: 'foreign' }, { reaction_value: 'heart' }, { interaction_type_value: 'rsvp' }, { user_id: 'actor-id' }]) {
    assert.throws(() => rpc(name, { ...post, ...patch }));
  }
});
test('Service and unrelated tokens refused on content RPCs', () => {
  for (const token of ['service', 'foreign', null, undefined]) {
    assert.throws(() => validateRequest('/rest/v1/rpc/set_beta_synthetic_profile_interaction', { method: 'POST', token, body: profile }, s));
  }
});
test('Hidden post reads must be bound to authenticated fixture owner', () => {
  const args = { method: 'GET', token: 'owner' }, route = '/rest/v1/post_hides?select=post_id&user_id=eq.owner-id';
  validateRequest(route, args, s);
  for (const invalid of [route.replace('owner-id', 'actor-id'), route.replace('post_id', '*'), route + '&limit=5', '/rest/v1/post_hides?select=post_id']) {
    assert.throws(() => validateRequest(invalid, args, s));
  }
  assert.throws(() => validateRequest(route, { ...args, method: 'DELETE' }, s));
});
test('Public/engagement reads bounded to one fixture', () => {
  const body = { activity_type_value: 'post', parent_activity_id_value: null, activity_id_value: s.postId, result_limit: 1 };
  rpc('beta_synthetic_public_activities', body, 'anon');
  for (const patch of [{ result_limit: 100 }, { activity_id_value: null }, { parent_activity_id_value: s.postId }, { activity_type_value: 'story' }]) {
    assert.throws(() => rpc('beta_synthetic_public_activities', { ...body, ...patch }));
  }
  rpc('beta_synthetic_activity_engagement', { activity_ids: [s.postId] });
  assert.throws(() => rpc('beta_synthetic_activity_engagement', { activity_ids: [s.postId, 'foreign'] }));
});
test('Foreign origins, unknown RPCs and settings mutation refused', () => {
  for (const route of ['https://example.com/rest/v1/post_hides', '//example.com/rest/v1/post_hides', '/rest/v1/rpc/unapproved', '/rest/v1/profiles?select=*']) {
    assert.throws(() => validateRequest(route, { method: 'POST', token: 'owner', body: {} }, s));
  }
  assert.throws(() => validateRequest('/rest/v1/user_settings?user_id=eq.owner-id&select=*', { method: 'POST', token: 'owner', body: {} }, s));
});

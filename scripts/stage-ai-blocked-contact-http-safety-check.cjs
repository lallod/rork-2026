const assert = require('node:assert/strict'), test = require('node:test');
const { validateRequest } = require('./a06-stage-ai-blocked-contact-check.cjs');
const s = { anon: 'anon', service: 'service', aiId: 'ai', recipientId: 'recipient', postId: 'post', eventId: 'event', serviceId: 'service-fixture', attempts: new Set(['attempt']), fixtures: [{ id: 'owner-id', token: 'owner' }, { id: 'actor-id', token: 'actor' }] };
const rpc = (name, body, token = 'owner') => validateRequest('/rest/v1/rpc/' + name, { method: 'POST', token, body }, s);
const profile = { profile_id_value: s.aiId, interaction_type_value: 'follow', enabled_value: true };
const contact = { service_activity_id_value: s.serviceId, service_name_value: 'Fixture service', message_value: 'Fixture contact' };
test('Profile writes are bound to fixture targets and exact allowed choices', () => {
  for (const target of [s.aiId, s.recipientId]) for (const choice of ['follow', 'like', 'superlike', 'photo_request', 'block', 'hide', 'save', 'pass']) rpc('set_beta_synthetic_profile_interaction', { ...profile, profile_id_value: target, interaction_type_value: choice });
  for (const patch of [{ profile_id_value: 'foreign' }, { user_id: 'actor-id' }, { enabled_value: 'true' }, { interaction_type_value: 'message' }]) assert.throws(() => rpc('set_beta_synthetic_profile_interaction', { ...profile, ...patch }));
});
test('Service contacts are bounded to exact fixture and text', () => {
  rpc('create_beta_synthetic_service_contact', contact);
  for (const patch of [{ service_activity_id_value: 'foreign' }, { message_value: 'other' }, { requester_id: 'actor-id' }, { service_name_value: null }]) assert.throws(() => rpc('create_beta_synthetic_service_contact', { ...contact, ...patch }));
});
test('Content never uses service or unrelated credentials', () => {
  for (const token of ['service', 'foreign', null, undefined]) assert.throws(() => validateRequest('/rest/v1/rpc/set_beta_synthetic_profile_interaction', { method: 'POST', token, body: profile }, s));
  rpc('set_beta_synthetic_profile_interaction', profile, 'anon');
});
test('Share reads are limited to one fixture entity', () => {
  for (const type of ['profile', 'post', 'event', 'service']) rpc('beta_message_shared_entities', { entities: [{ type, id: s[type === 'profile' ? 'aiId' : type + 'Id'] }] });
  for (const entities of [[{ type: 'profile', id: 'foreign' }], [], [{ type: 'profile', id: s.aiId, owner: 'actor-id' }], [{ type: 'profile', id: s.aiId }, { type: 'post', id: s.postId }]]) assert.throws(() => rpc('beta_message_shared_entities', { entities }));
});
test('Messages cannot escape registered attempts, targets or content', () => {
  const body = { profile_id_value: s.aiId, body_value: 'Fixture message', client_message_id_value: 'attempt', shared_entity_type_value: null, shared_entity_id_value: null };
  rpc('send_beta_synthetic_profile_message_v2', body);
  for (const patch of [{ profile_id_value: 'foreign' }, { body_value: 'other' }, { client_message_id_value: 'foreign' }, { sender_id: 'actor-id' }, { shared_entity_id_value: s.postId }]) assert.throws(() => rpc('send_beta_synthetic_profile_message_v2', { ...body, ...patch }));
  rpc('beta_synthetic_profile_message_page', { profile_id_value: s.aiId });
  assert.throws(() => rpc('beta_synthetic_profile_message_page', { profile_id_value: s.recipientId }));
});
test('Own settings reads only; unknown routes, origins and settings writes refused', () => {
  const route = '/rest/v1/user_settings?select=*&user_id=eq.owner-id';
  validateRequest(route, { method: 'GET', token: 'owner' }, s);
  assert.throws(() => validateRequest(route.replace('owner-id', 'actor-id'), { method: 'GET', token: 'owner' }, s));
  for (const invalid of [route, 'https://example.com/rest/v1/rpc/test', '//example.com/rest/v1/rpc/test', '/rest/v1/rpc/unknown', '/rest/v1/profiles']) assert.throws(() => validateRequest(invalid, { method: 'POST', token: 'owner', body: {} }, s));
});

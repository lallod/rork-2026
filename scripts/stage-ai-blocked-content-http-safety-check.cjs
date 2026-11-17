const assert = require('node:assert/strict'), test = require('node:test');
const { validateRequest, RESPONSE_TYPES } = require('./a06-stage-ai-blocked-content-check.cjs');
const s = { anon: 'anon', service: 'service', aiId: 'ai', recipientId: 'child', postId: 'post', storyId: 'story', eventId: 'event', questionId: 'question', serviceId: 'svc', aiCommentId: 'ai-comment', memberCommentId: 'member-comment', created: { comment: new Set(['comment']), answer: new Set(['answer']), review: new Set(['review']) }, fixtures: [{ id: 'owner-id', token: 'owner' }, { id: 'actor-id', token: 'actor' }] };
const rpc = (name, body, token = 'owner') => validateRequest('/rest/v1/rpc/' + name, { method: 'POST', token, body }, s);
const reaction = { activity_id_value: s.postId, interaction_type_value: 'like', enabled_value: true, reaction_value: 'like' };
test('Reactions are limited to fixture IDs, known choices and booleans', () => {
  rpc('set_beta_synthetic_activity_interaction', reaction);
  for (const patch of [{ activity_id_value: 'foreign' }, { user_id: 'actor-id' }, { enabled_value: 'true' }, { reaction_value: 'unsupported' }, { interaction_type_value: 'message' }]) assert.throws(() => rpc('set_beta_synthetic_activity_interaction', { ...reaction, ...patch }));
  const comment = { post_activity_id_value: s.postId, comment_id_value: s.memberCommentId, liked_value: true };
  rpc('set_beta_synthetic_post_comment_reaction', comment);
  for (const patch of [{ post_activity_id_value: 'foreign' }, { comment_id_value: 'foreign' }, { liked_value: 'true' }, { reaction_value: 'love' }]) assert.throws(() => rpc('set_beta_synthetic_post_comment_reaction', { ...comment, ...patch }));
});
test('Response writes use exact fixture parent, payload and optional rating', () => {
  for (const [key, spec] of Object.entries(RESPONSE_TYPES)) {
    const body = { [spec.field]: s[spec.parent + 'Id'], body_value: 'Fixture original response', ...(key === 'review' ? { rating_value: 5 } : {}) };
    rpc(spec.create, body);
    for (const patch of [{ [spec.field]: 'foreign' }, { body_value: 'other' }, { author_id: 'actor-id' }, { rating_value: 4 }]) assert.throws(() => rpc(spec.create, { ...body, ...patch }));
  }
});
test('Deletion is restricted to registered fixture response IDs', () => {
  for (const [key, spec] of Object.entries(RESPONSE_TYPES)) {
    const body = { [spec.field]: s[spec.parent + 'Id'], [spec.idField]: key };
    rpc(spec.remove, body);
    for (const patch of [{ [spec.field]: 'foreign' }, { [spec.idField]: 'foreign' }, { user_id: 'actor-id' }]) assert.throws(() => rpc(spec.remove, { ...body, ...patch }));
  }
});
test('Service and unrelated credentials cannot access content', () => {
  for (const token of ['service', 'foreign', null, undefined]) assert.throws(() => validateRequest('/rest/v1/rpc/set_beta_synthetic_activity_interaction', { method: 'POST', token, body: reaction }, s));
  rpc('set_beta_synthetic_activity_interaction', reaction, 'anon');
});
test('Profile preferences bind to fixture targets and supported safety choices', () => {
  const body = { profile_id_value: s.aiId, interaction_type_value: 'block', enabled_value: true };
  rpc('set_beta_synthetic_profile_interaction', body);
  for (const patch of [{ profile_id_value: 'foreign' }, { interaction_type_value: 'follow' }, { user_id: 'actor-id' }, { enabled_value: null }]) assert.throws(() => rpc('set_beta_synthetic_profile_interaction', { ...body, ...patch }));
  rpc('beta_synthetic_profile_engagement', { profile_ids: [s.recipientId] });
  assert.throws(() => rpc('beta_synthetic_profile_engagement', { profile_ids: [s.aiId, 'foreign'] }));
});
test('Own settings reads only; unknown origins, paths and mutation routes refused', () => {
  const route = '/rest/v1/user_settings?select=*&user_id=eq.owner-id';
  validateRequest(route, { method: 'GET', token: 'owner' }, s);
  assert.throws(() => validateRequest(route.replace('owner-id', 'actor-id'), { method: 'GET', token: 'owner' }, s));
  for (const invalid of [route, 'https://example.com/rest/v1/rpc/test', '//example.com/rest/v1/rpc/test', '/rest/v1/rpc/unknown', '/rest/v1/profiles']) assert.throws(() => validateRequest(invalid, { method: 'POST', token: 'owner', body: {} }, s));
});

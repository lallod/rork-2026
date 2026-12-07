const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const chat = root + 'app/(tabs)/messages/chat.tsx';
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function callback(name, globals) {
  const { node, source } = variableInitializer(chat, name);
  return evaluate(`module.exports = ${node.arguments[0].getText(source)}`, 'callback.ts', { globals });
}
function declaration(file, name, globals) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const node = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name);
  assert.ok(node, name);
  return evaluate(node.getText(source) + `\nmodule.exports = ${name};`, file, { globals });
}
function screen(options = {}) {
  const state = { current: true, mounted: true, calls: [], notices: [], busy: [], cache: [], scrolls: 0, releasedImages: [], preservedImages: [] };
  const imageLeases = loadSource(root + 'lib/media/pickedImageLease.ts', { globals: { URL }, imports: {
    './releaseSanitizedImage': { releaseSanitizedImage: uri => state.releasedImages.push(uri) },
  } });
  async function step(name, result) { state.calls.push(name); await options.step?.(name, state); return result; }
  const globals = {
    ...require('./lib/message-pages-fixture.cjs').messagePagesFixture(),
    reducedMotion: false,
    isAttachmentCurrent: () => state.current, safetyAccount: { isCurrent: () => state.mounted },
    isMessageCurrent: () => state.current, resumeInterruptedMessages: () => {},
    latestMessageForeground: { current: { isCurrent: () => state.current } }, setMessageRecoveryRevision() {},
    createMediaActivity: require('./lib/media-activity-fixture.cjs').mediaActivityFixture().api.createMediaActivity,
    createPickedImageLease: () => {
      const lease = imageLeases.createPickedImageLease(), preserve = lease.preserve;
      lease.preserve = uri => { state.preservedImages.push(uri); preserve(uri); };
      return lease;
    },
    imagePending: { current: false }, voicePending: { current: false }, isImageUploading: false,
    retryingOutboxRef: { current: false },
    sendPending: { current: false },
    captureDraftSend: () => Object.assign(async () => { await step('draft'); return true; }, {
      persist: async () => ({ scope: JSON.stringify([options.live === false ? 'local' : 'live', 'owner', 'peer', 'plain', 'https://fixture.invalid']), generation: 'test-generation' }),
    }),
    canResetDraftContext: () => true,
    hasOneTimeComposerContext: false, hasConsumedComposerContext: false,
    localSendAttempts: { current: require('./lib/local-send-fixture.cjs').localSendFixture().attempts },
    isComposerReady: true,
    hasResolvedRecipient: true, isBlocked: false, isLiveMode: options.live !== false,
    liveCurrentUserId: 'owner', liveRecipientId: 'peer', localThreadRecipientId: 'peer',
    localRecoveryQueryKey: ['local-send-recovery', 'owner', 'peer'],
    isSyntheticConversation: false, outboundSharedContext: {}, localFallbackMessages: [],
    eventSendScopeRef: { current: { blocked: false } },
    isSupabaseAuthEnabled: () => options.supabase !== false,
    showChatNotice: value => state.notices.push(value), setIsImageUploading: value => state.busy.push(value),
    pickImageUris: async config => {
      assert.equal(config.isCurrent(), true);
      const uris = options.cancel ? [] : ['file:///selected.jpg'];
      config.lease?.adopt(uris, ['file:///camera-original.jpg']);
      return step('pick', uris);
    },
    uploadSupabaseMessageImage: async (owner, uri, guard) => { assert.equal(owner, 'owner'); assert.equal(guard(), true); return step('upload', { url: 'https://media.test/image', id: 'asset', path: 'owner/path' }); },
    createPendingMessageImage: owner => { assert.equal(owner, 'owner'); return { id: 'asset', path: 'owner/path' }; },
    withMessageAccount: async (owner, guard, run) => { assert.equal(owner, 'owner'); assert.equal(guard(), true); return run({ headers: { Authorization: 'Bearer owner' }, assertCurrent: () => assert.equal(state.current, true) }); },
    uploadImageReference: async (uri, account) => { assert.ok(account); return step('upload', 'https://media.test/image'); },
    preparePendingLiveMessage: async (owner, payload) => { assert.equal(owner, 'owner'); assert.equal(payload.recipientId, 'peer'); return step('prepare', { payload, clientMessageId: 'fixed-id' }); },
    sendLiveMessage: async (payload, owner, guard, canDispatch = guard) => { assert.equal(owner, 'owner'); assert.equal(payload.clientMessageId, 'fixed-id');
      if (!guard() || !canDispatch()) throw Error('Departed');
      if (payload.type === 'image' && options.supabase !== false) await globals.uploadSupabaseMessageImage(owner, payload.mediaUri, canDispatch);
      if (payload.type === 'voice' && payload.mediaStoragePath?.includes('/outbox-voice-') && options.supabase !== false) await globals.uploadSupabaseMessageAudio(owner, payload.mediaUri, canDispatch);
      if (!guard() || !canDispatch()) throw Error('Departed'); return step('send', { id: 'fixed-id' }); },
    clearPendingLiveMessage: async (owner, peer, id) => { assert.equal(id, 'fixed-id'); return step('clear'); },
    confirmPendingLiveMessage: async () => {}, finalizeChatDraft: async () => {},
    loadPendingLiveMessages: async () => step('load', [{ payload: { recipientId: 'peer' }, clientMessageId: 'fixed-id' }]),
    queryClient: { getQueryData: () => [], setQueryData: (...args) => state.cache.push(args), setQueriesData: () => [], invalidateQueries: async () => step('invalidate') },
    queryKeys: { messages: { thread: (...args) => args, localThread: (...args) => args, conversations: owner => ['conversations', owner] } },
    createLocalMessage: () => ({ id: 'local-id', senderId: 'me', text: 'Image', timestamp: '12:00', read: false, type: 'image' }), appendLiveMessageOnce: (rows, row) => [...rows, row],
    appendLocalChatMessage: async (owner, peer) => { assert.equal(owner, 'owner'); assert.equal(peer, 'peer'); await step('local'); },
    scrollToLatestMessage: () => state.scrolls++,
  };
  globals.eventSendScopeRef.current.context = globals.outboundSharedContext;
  globals.appendDraftAttachment = callback('appendDraftAttachment', globals);
  return { state, globals, run: callback('handleImageAttachment', globals), append: globals.appendDraftAttachment,
    retry: callback('retryPendingLiveMessage', globals) };
}
function transport(options = {}) {
  const state = { current: true, user: 'owner', revision: 0, listeners: new Set(), calls: [], screen: true };
  function change(user) { state.user = user; state.revision++; for (const listener of state.listeners) listener(user ? 'SIGNED_IN' : 'SIGNED_OUT', user ? { user: { id: user } } : null); }
  const step = async (name, data) => { state.calls.push({ name, data }); await options.step?.(name, state, change); };
  const clientFor = token => ({
    rpc: async (name, args) => {
      state.lastArgs = args;
      await step('rpc', { token, name, args });
      if (name === 'beta_message_shared_entities') return { data: options.shareResponse ?? [], error: options.shareError ?? null };
      const synthetic = name === 'send_beta_synthetic_profile_message_v2';
      const data = synthetic ? {
        clientMessageId: args.client_message_id_value, sourceActivityId: args.source_activity_id_value,
        id: 'saved', conversationId: `ai-chat:${args.profile_id_value}`, senderId: 'owner', recipientId: args.profile_id_value,
        text: args.body_value.replace(/^ +| +$/g, ''), type: args.message_type_value, createdAt: '2026-09-25T12:00:00Z', read: true,
        mediaAssetId: args.media_asset_id_value, mediaUri: args.media_uri_value?.replace(/^ +| +$/g, '') || null,
        sharedEntityType: args.shared_entity_type_value, sharedEntityId: args.shared_entity_id_value,
        sharedEntityTitle: args.shared_entity_title_value?.replace(/^ +| +$/g, '') || null,
        sharedEntityImage: args.shared_entity_image_value?.replace(/^ +| +$/g, '') || null,
        sharedEntityMeta: args.shared_entity_meta_value,
      } : {
        id: 'saved', conversation_id: 'conversation', sender_id: 'owner', body: args.message_body,
        client_message_id: args.message_client_id, message_type: args.message_kind_value, created_at: '2026-09-25T12:00:00Z',
        media_asset_id: args.message_media_asset_id, media_uri: args.message_media_uri,
        shared_entity_type: args.shared_entity_type_value, shared_entity_id: args.shared_entity_id_value,
        shared_entity_title: args.shared_entity_title_value, shared_entity_image: args.shared_entity_image_value,
        shared_entity_meta: args.shared_entity_meta_value,
      };
      return options.rpcResponse ? options.rpcResponse(data, args, state) : { data, error: null };
    },
    from(table) {
      assert.equal(table, 'conversation_members');
      const filters = {};
      return {
        select(columns) { assert.equal(columns, 'conversation_id, user_id'); return this; },
        eq(key, value) { filters[key] = value; return this; },
        limit(value) { assert.equal(value, 3); return this; },
        async then(resolve, reject) {
          try {
            await step('members', { token, filters });
            const data = ['owner', state.lastArgs.target_user_id].map(user_id => ({ conversation_id: filters.conversation_id, user_id }));
            resolve(options.membersResponse ? options.membersResponse(data) : { data, error: null });
          } catch (error) { reject(error); }
        },
      };
    },
  });
  const client = { isSupabaseAuthEnabled: () => options.supabase !== false, createAccountSupabaseClient: clientFor,
    supabase: { auth: {
      onAuthStateChange: fn => { state.listeners.add(fn); return { data: { subscription: { unsubscribe: () => state.listeners.delete(fn) } } }; },
      getSession: async () => { await step('session'); return { data: { session: state.user ? { user: { id: state.user }, access_token: state.user } : null }, error: null }; },
    } },
  };
  const accountScope = loadSource(root + 'lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': client } });
  const publication = loadSource(root + 'lib/api/publicationAccount.ts', { imports: { '@/lib/supabase/accountScope': accountScope, '@/lib/supabase/client': client } });
  const api = {
    captureApiAuthScope: async () => { const revision = state.revision, token = state.user; await step('capture'); return { token, isCurrent: () => revision === state.revision }; },
    requestJson: async (url, config) => {
      await step(url, config);
      if (url === '/api/auth/me') return { user: { id: state.user } };
      if (url === '/api/media') return { media: { url: 'https://media.test/image' } };
      const payload = JSON.parse(config.body);
      const response = { messageId: 'saved', data: {
        ...payload, id: 'saved', senderId: 'owner', recipientId: payload.recipientId,
        text: payload.text.trim(), createdAt: '2026-09-25T12:00:00Z', read: false, type: payload.type ?? 'text',
      } };
      return options.apiResponse ? options.apiResponse(response, payload) : response;
    },
  };
  const messageAccount = loadSource(root + 'lib/messages/messageAccount.ts', { imports: {
    '@/lib/api/client': api, '@/lib/api/publicationAccount': publication, '@/lib/supabase/client': client,
  } });
  const social = root + 'lib/api/social.ts';
  const send = declaration(social, 'sendLiveMessage', {
    ...loadSource(root + 'lib/feed/postAudience.ts'),
    uploadSupabaseMessageImage: (...args) => media.uploadSupabaseMessageImage(...args),
    uploadSupabaseMessageAudio: (...args) => media.uploadSupabaseMessageAudio(...args),
    ...messageAccount, ...api, ...loadSource(root + 'lib/api/userIds.ts'),
    ...loadSource(root + 'lib/messages/messageAcknowledgement.ts'),
    getSharedEntity: declaration(social, 'getSharedEntity', {}),
    Crypto: { randomUUID: () => 'new-id' }, rawSyntheticActivityId: value => value?.replace(/^ai:/, '') ?? null,
    isUuid: declaration(social, 'isUuid', {}),
    fetchSupabaseSyntheticShareMap: declaration(social, 'fetchSupabaseSyntheticShareMap', {
      ...loadSource(root + 'lib/feed/postAudience.ts'),
      isUuid: declaration(social, 'isUuid', {}), MESSAGE_HISTORY_LIMIT: 200, URL,
      fetchSupabaseMediaAssetMap: async ids => { assert.deepEqual(Array.from(ids), []); return new Map(); },
    }),
    mapSyntheticMessage: declaration(social, 'mapSyntheticMessage', {...loadSource(root + 'lib/feed/postAudience.ts')}),
    mapSupabaseMessage: declaration(social, 'mapSupabaseMessage', { ...loadSource(root + 'lib/feed/postAudience.ts'), publicSupabaseMediaUrl: () => undefined }),
  });
  const media = loadSource(root + 'lib/supabase/messageMedia.ts', { imports: {
    'expo-crypto': { randomUUID: require('node:crypto').randomUUID },
    '@/lib/api/publicationAccount': publication,
    '@/lib/media/uploadMedia': { imageReferenceToBlob: async () => { await step('bytes'); return { type: 'image/jpeg' }; },
      audioReferenceToBlob: async () => { await step('bytes'); return { type: 'audio/mp4' }; } },
    '@/lib/media/storage': { uploadMediaAsset: async request => { request.assertCurrent(); await step('upload', request); request.assertCurrent(); return { id: 'asset', path: request.path }; } },
    '@/lib/supabase/mediaUrls': { createSignedSupabaseMediaUrl: async (bucket, path, account) => { account.assertCurrent(); await step('sign'); return 'https://media.test/image'; } },
  } });
  const uploadApi = declaration(root + 'lib/media/uploadMedia.ts', 'uploadImageReference', {
    requestJson: api.requestJson, isHttpUrl: value => value.startsWith('https:'), isImageReference: () => true,
    mediaReferenceToDataUrl: async () => { await step('bytes'); return 'data:image/jpeg;base64,fixture'; },
  });
  return { state, change, send, media, uploadApi, ...messageAccount };
}
async function main() {
  for (const blocked of ['account', 'scope', 'focus', 'recipient', 'owner', 'blocked', 'known-blocked', 'blocking']) await test(`Attachment eligibility stops ${blocked}`, () => {
    const guard = callback('isAttachmentCurrent', {
      safetyAccount: { isCurrent: () => blocked !== 'account' }, attachmentScope: { isCurrent: () => blocked !== 'scope' },
      isFocused: blocked !== 'focus', hasResolvedRecipient: blocked !== 'recipient', liveCurrentUserId: blocked === 'owner' ? '' : 'owner',
      isBlocked: blocked === 'blocked', isKnownBlockedRecipient: blocked === 'known-blocked', blockPending: { current: blocked === 'blocking' },
    });
    assert.equal(guard(), false);
  });
  for (const phase of ['valid', 'load', 'send', 'clear']) await test(`Outbox retry scope ${phase}`, async () => {
    const f = screen({ step: async (name, state) => { if (name === phase) state.current = false; } });
    await f.retry();
    assert.equal(f.state.notices.length, phase === 'valid' ? 1 : 0);
    assert.equal(f.state.cache.length, phase === 'valid' ? 1 : 0);
    assert.equal(f.globals.retryingOutboxRef.current, false);
    if (phase === 'load') assert.equal(f.state.calls.includes('send'), false);
  });
  await test('Ineligible conversation cannot auto-retry pending messages', async () => {
    const f = screen(); f.state.current = false; await f.retry(); assert.equal(f.state.calls.length, 0);
  });
  for (const options of [{}, { supabase: false }, { live: false }]) {
    await test(`Image pipeline success ${JSON.stringify(options)}`, async () => {
      const f = screen(options); await f.run();
      assert.equal(f.state.notices.at(-1), 'Image attached to conversation'); assert.equal(f.state.scrolls, 1);
      assert.equal(f.globals.imagePending.current, false); assert.equal(f.state.busy.at(-1), false);
    });
    for (const stage of options.live === false ? ['pick', 'local'] : ['pick', 'upload', 'prepare', 'send', 'clear']) {
      await test(`Image pipeline departure during ${stage} ${JSON.stringify(options)}`, async () => {
        const f = screen({ ...options, step: async (name, state) => { if (name === stage) { state.current = false; state.mounted = false; } } });
        await f.run(); assert.equal(f.state.notices.length, 0); assert.equal(f.state.scrolls, 0);
        assert.equal(f.globals.imagePending.current, false); assert.equal(f.state.busy.length, 1);
        if (stage === 'pick') assert.equal(f.state.calls.includes('upload'), false);
        if (['pick', 'upload', 'prepare'].includes(stage)) assert.equal(f.state.calls.includes('send'), false);
        if (options.live !== false) assert.equal(f.state.cache.length, 0);
      });
    }
  }
  for (const stage of ['pick', 'upload', 'send']) for (const stale of [false, true]) await test(`Image ${stage} error, stale=${stale}`, async () => {
    const f = screen({ step: async (name, state) => { if (name === stage) { if (stale) state.current = false; throw Error('Injected'); } } });
    await f.run(); assert.equal(f.state.notices.length, stale ? 0 : 1); assert.equal(f.state.scrolls, 0); assert.equal(f.globals.imagePending.current, false);
  });
  await test('Same-render repeated image press opens one picker', async () => {
    let release; const gate = new Promise(resolve => { release = resolve; });
    const f = screen({ step: async name => { if (name === 'pick') await gate; } });
    const first = f.run(); await f.run(); assert.equal(f.state.calls.filter(name => name === 'pick').length, 1);
    release(); await first;
  });
  await test('Stale image handler is inert', async () => { const f = screen(); f.state.current = false; await f.run(); assert.equal(f.state.calls.length, 0); });
  await test('Picker cancellation creates no upload or outbox entry', async () => { const f = screen({ cancel: true }); await f.run(); assert.deepEqual(f.state.calls, ['pick']); });
  for (const supabase of [true, false]) for (const phase of ['valid', 'wrong-owner', 'stale-start', 'capture', 'write', 'round-trip']) await test(`Pinned message transport supabase=${supabase}, ${phase}`, async () => {
    const f = transport({ supabase, step: async (name, state, change) => {
      if (phase === 'capture' && name === (supabase ? 'session' : '/api/auth/me')) change('other');
      if (['write', 'round-trip'].includes(phase) && name === (supabase ? 'rpc' : '/api/messages/send')) { change('other'); if (phase === 'round-trip') change('owner'); }
    } });
    if (phase === 'stale-start') f.state.screen = false;
    const pending = f.send({ recipientId: 'peer', text: 'image', clientMessageId: 'fixed-id' }, phase === 'wrong-owner' ? 'other' : 'owner', () => f.state.screen);
    if (phase === 'valid') assert.equal((await pending).id, 'saved'); else await assert.rejects(pending);
    const writes = f.state.calls.filter(x => ['rpc', '/api/messages/send'].includes(x.name));
    assert.equal(writes.length, ['valid', 'write', 'round-trip'].includes(phase) ? 1 : 0);
    if (writes.length) assert.equal(supabase ? writes[0].data.token : writes[0].data.headers.Authorization, supabase ? 'owner' : 'Bearer owner');
    assert.equal(f.state.listeners.size, 0);
  });
  await test('Synthetic message uses fixed token and idempotency id', async () => {
    const f = transport(); await f.send({ recipientId: 'peer', recipientIsSynthetic: true, text: 'image', clientMessageId: 'fixed-id' }, 'owner');
    const write = f.state.calls.find(x => x.name === 'rpc').data;
    assert.equal(write.token, 'owner'); assert.equal(write.args.client_message_id_value, 'fixed-id');
  });
  for (const stage of ['valid', 'session', 'bytes', 'upload', 'sign']) await test(`Supabase image lifetime ${stage}`, async () => {
    const f = transport({ step: async (name, state, change) => { if (name === stage) change('other'); } });
    const pending = f.media.uploadSupabaseMessageImage('owner', 'file:///image', () => f.state.screen);
    if (stage === 'valid') assert.equal((await pending).id, 'asset'); else await assert.rejects(pending);
    if (['session', 'bytes'].includes(stage)) assert.equal(f.state.calls.some(x => x.name === 'upload'), false);
    assert.equal(f.state.listeners.size, 0);
  });
  await test('API image conversion departure cannot post with a replacement credential', async () => {
    const f = transport({ supabase: false, step: async (name, state, change) => { if (name === 'bytes') change('other'); } });
    await assert.rejects(() => f.withMessageAccount('owner', () => true, account => f.uploadApi('file:///image', account)));
    assert.equal(f.state.calls.some(x => x.name === '/api/media'), false);
  });
  for (const stage of ['bytes', 'upload', 'sign']) await test(`Supabase image screen departure during ${stage}`, async () => {
    const f = transport({ step: async (name, state) => { if (name === stage) state.screen = false; } });
    await assert.rejects(() => f.media.uploadSupabaseMessageImage('owner', 'file:///image', () => f.state.screen));
    assert.equal(f.state.listeners.size, 0);
  });
  for (const stale of [false, true]) await test(`API image response stale=${stale} uses original credential`, async () => {
    const f = transport({ supabase: false, step: async (name, state, change) => { if (stale && name === '/api/media') change('other'); } });
    const pending = f.withMessageAccount('owner', () => true, account => f.uploadApi('file:///image', account));
    if (stale) await assert.rejects(pending); else assert.equal(await pending, 'https://media.test/image');
    const upload = f.state.calls.find(x => x.name === '/api/media');
    assert.equal(upload.data.headers.Authorization, 'Bearer owner');
  });
  const failures = results.filter(row => row.status !== 'PASS');
  console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
module.exports = { screen, transport, callback, declaration };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });

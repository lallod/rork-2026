const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium, webkit } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const root = path.resolve(__dirname, '..');
const dist = path.resolve(root, process.env.MESSAGE_HISTORY_DIST || 'rork-2026-main/expo/dist');
const refreshBudget = process.env.MESSAGE_REFRESH_BUDGET === '1';
const chatPresentation = process.env.CHAT_PRESENTATION === '1';
const syntheticHistory = process.env.SYNTHETIC_MESSAGE_HISTORY === '1';
const syntheticSend = process.env.SYNTHETIC_MESSAGE_SEND === '1';
if (syntheticSend && !syntheticHistory) throw Error('AI send scenarios require AI history');
const apiHistory = process.env.API_MESSAGE_HISTORY === '1';
const apiSend = process.env.API_MESSAGE_SEND === '1';
const uncertainReview = process.env.UNCERTAIN_MESSAGE_REVIEW === '1';
const draftProjects = process.env.CHAT_DRAFT_PROJECTS === '1';
if (uncertainReview && !apiSend) throw Error('Uncertain review scenarios require API send');
if (apiSend && !apiHistory) throw Error('API send scenarios require API history');
if (apiHistory && syntheticHistory) throw Error('Choose one history provider');
if (apiHistory) {
  const scripts = path.join(dist, '_expo/static/js/web');
  const entry = fs.readdirSync(scripts).find(name => name.startsWith('entry-') && name.endsWith('.js'));
  if (!entry || !fs.readFileSync(path.join(scripts, entry), 'utf8').includes('https://api.fixture.example.invalid')) {
    throw Error('API fixture requires a fresh API-configured export. Clear the Expo bundler cache when changing providers.');
  }
}
const output = path.resolve(root, process.env.MESSAGE_HISTORY_OUTPUT || (apiHistory ? 'tmp/api-message-history-2026-09-25' : syntheticHistory ? 'tmp/synthetic-message-history-2026-09-25'
  : refreshBudget ? 'tmp/message-refresh-budget-2026-09-25' : 'tmp/message-pagination-2026-09-25'));
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = uid(syntheticSend ? 1 : 9001), peer = uid(syntheticSend ? 3 : 9002), conversation = uid(9003);
const project = 'jajzwkfwuoxkvisvznet';
const time = '2026-09-25T10:00:00.123456+00:00';
const profile = id => ({ user_id: id, display_name: id === owner ? 'Local tester' : 'Local conversation',
  gender: 'female', birthday: '1995-01-01', role: 'member', status: 'active', is_synthetic_user: false,
  bio: 'A complete local test profile.', about: 'This profile exists only inside this isolated local test.',
  deleted_at: null, profile_completed_at: time, completion_score: 100, profile_visibility: 'everyone' });
const messages = Array.from({ length: 451 }, (_, i) => ({ id: uid(i + 1), conversation_id: conversation,
  sender_id: owner, body: `History message ${i + 1}`, created_at: time, read_at: null, message_type: 'text',
  media_asset_id: null, media_uri: null, shared_entity_type: null, shared_entity_id: null,
  shared_entity_title: null, shared_entity_image: null, shared_entity_meta: null, client_message_id: null }));
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  const target = path.resolve(dist, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
  if (!target.startsWith(dist + path.sep) && target !== dist) { res.writeHead(403).end(); return; }
  const file = fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(dist, 'index.html');
  res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});

async function check(origin, engine, language, width, theme = 'kurdlove', height = 844) {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch();
  const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true,
    reducedMotion: 'reduce', serviceWorkers: 'block', locale: uncertainReview ? 'nb-NO' : undefined,
    timezoneId: uncertainReview ? 'Europe/Oslo' : undefined });
  const log = [], errors = [], reads = [];
  const delivery = syntheticSend ? await require('./synthetic-message-send-check.cjs').fixture()
    : apiSend ? require('./api-message-send-check.cjs').fixture() : null;
  const sendAttempts = [];
  let serverUpdateRequired = false;
  let failOlder = true, failLatest = false, activeMessages = messages, legacyTruncated = false;
  let matchState = 'matched', matchReads = 0;
  const syntheticRow = row => ({ id: row.id, conversationId: `ai-chat:${peer}`, senderId: owner, recipientId: peer,
    text: row.body, createdAt: row.created_at, type: 'text', read: true });
  const apiProfile = id => ({ id, name: id === owner ? 'Local tester' : 'Local conversation', age: 31, gender: 'female',
    location: 'Oslo, Norway', bio: 'A complete local test profile.', about: 'Only inside this isolated local test.',
    avatar: 'https://fixture.example.invalid/photo.png', photos: ['https://fixture.example.invalid/photo.png'],
    interests: [], accountStatus: 'active', profileVisibility: 'everyone', completionScore: 100, profileCompletedAt: time });
  const name = `${engine}-${language}-${width}${chatPresentation || uncertainReview || draftProjects ? `-${theme}` : ''}`;
  try {
    // No remote request is forwarded, including requests carrying this fabricated session.
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin && request.method() === 'GET') return route.continue();
      log.push({ method: request.method(), path: url.pathname, query: url.search });
      if (url.hostname === 'fixture.example.invalid') return route.fulfill({ status: 200, contentType: 'image/png',
        body: fs.readFileSync(path.join(root, 'rork-2026-main/expo/assets/images/welcome-community-card.png')) });
      if (apiHistory && url.hostname === 'api.fixture.example.invalid') {
        const headers = { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'authorization, content-type', vary: 'Origin' };
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        let json = { data: [] };
        if (url.pathname === '/api/auth/me') json = { user: { id: owner, email: 'fixture@example.invalid', displayName: 'Local tester', role: 'member', onboardingComplete: true, requiresLegalConsent: false } };
        else if (url.pathname === '/api/current-user') json = { user: apiProfile(owner) };
        else if (url.pathname === '/api/settings/preferences') json = { data: { userId: owner, language, city: 'Oslo',
          profileVisibility: 'everyone', ageRange: '18-99', distance: '100', intent: 'Relationship',
          notifications: {}, privacyPreferences: {}, hiddenProfileIds: [], blockedProfileIds: [], updatedAt: time } };
        else if (url.pathname === '/api/profiles') json = { profiles: [apiProfile(owner), apiProfile(peer)] };
        else if (url.pathname === `/api/profiles/${peer}`) json = { data: apiProfile(peer) };
        else if (url.pathname === '/api/messages/send' && apiSend) {
          assert.equal(request.method(), 'POST'); assert.equal(request.headers().authorization, `Bearer ${token}`);
          const input = request.postDataJSON(); sendAttempts.push(input.clientMessageId);
          const response = await delivery.call(input, owner);
          if (response.statusCode === 201) {
            const row = response.body.data;
            activeMessages = [...activeMessages, { id: row.id, body: row.text, created_at: row.createdAt }];
          }
          if (sendAttempts.length === 1) return route.abort('failed');
          return route.fulfill({ status: response.statusCode, headers, json: response.body });
        }
        else if (url.pathname === `/api/messages/${peer}/history`) {
          assert.equal(request.method(), 'GET'); assert.equal(url.searchParams.get('limit'), '200');
          assert.equal(request.headers().authorization, `Bearer ${token}`);
          const boundary = url.searchParams.get('beforeId');
          if (boundary) assert.equal(url.searchParams.get('beforeCreatedAt'), '2026-09-25T10:00:00.123Z');
          reads.push({ boundary, order: 'created_at.desc,id.desc', at: Date.now() });
          if ((!boundary && failLatest) || (boundary && failOlder)) return route.fulfill({ status: 500, headers, json: { message: 'Simulated history failure' } });
          const selected = activeMessages.filter(row => !boundary || row.id < boundary);
          json = { userId: owner, recipientId: peer, hasMore: selected.length > 200,
            data: selected.slice(-200).map(row => ({ id: row.id, senderId: owner, recipientId: peer, text: row.body, type: 'text', read: true, createdAt: new Date(row.created_at).toISOString() })) };
        }
        return route.fulfill({ status: 200, headers, json });
      }
      if (apiHistory || url.hostname !== `${project}.supabase.co`) return route.abort();
      let payload = [];
      if (url.pathname === '/auth/v1/user') payload = { id: owner, aud: 'authenticated', role: 'authenticated', email: 'fixture@example.invalid' };
      else if (url.pathname.endsWith('/rpc/my_legal_consent_status')) payload = { requires_consent: false };
      else if (url.pathname.endsWith('/rpc/get_my_private_profile')) payload = profile(owner);
      else if (url.pathname === '/rest/v1/profiles') {
        const person = profile(url.searchParams.get('user_id')?.startsWith('eq.') ? url.searchParams.get('user_id').slice(3) : peer);
        if (chatPresentation && person.user_id === peer) person.display_name = language === 'ckb' ? 'شیلان عەبدولڕەحمان' : 'Shilan Abdulrahman';
        payload = syntheticHistory && person.user_id === peer && url.searchParams.get('is_synthetic_user') === 'eq.false'
          ? [] : [{ ...person, is_synthetic_user: syntheticHistory && person.user_id === peer }];
      }
      else if (url.pathname.endsWith('/rpc/beta_synthetic_dating_profiles')) payload = [{ profile: {
        id: peer, name: 'Local AI test', age: 31, gender: 'female', isSynthetic: true, location: 'Oslo, Norway',
        avatar: 'https://fixture.example.invalid/photo.png', photos: ['https://fixture.example.invalid/photo.png'],
      } }];
      else if (url.pathname.endsWith('/rpc/send_beta_synthetic_profile_message_v2') && syntheticSend) {
        assert.equal(request.method(), 'POST'); assert.equal(request.headers().authorization, `Bearer ${token}`);
        const args = request.postDataJSON(); sendAttempts.push(args.client_message_id_value);
        if (serverUpdateRequired) return route.fulfill({ status: 404, json: { code: 'PGRST202', message: 'Function not in schema cache' } });
        const row = await delivery.call(args, owner);
        if (!activeMessages.some(item => item.id === row.id)) activeMessages = [...activeMessages, { id: row.id, body: row.text, created_at: row.createdAt }];
        if (sendAttempts.length === 1) return route.abort('failed');
        return route.fulfill({ status: 200, json: row });
      }
      else if (url.pathname.endsWith('/rpc/beta_synthetic_profile_message_page')) {
        assert.ok(syntheticHistory); const args = request.postDataJSON();
        assert.equal(args.profile_id_value, peer); assert.equal(args.result_limit, 200);
        const boundary = args.before_message_id_value;
        reads.push({ boundary, order: 'created_at.desc,id.desc', at: Date.now() });
        if (legacyTruncated) return route.fulfill({ status: 404, json: { code: 'PGRST202', message: 'Function not in schema cache' } });
        if ((!boundary && failLatest) || (boundary && failOlder)) return route.fulfill({ status: 400, json: { message: 'Simulated history failure' } });
        const selected = activeMessages.filter(row => !boundary || row.id < boundary);
        payload = { messages: selected.slice(-200).map(syntheticRow), hasMore: selected.length > 200 };
      }
      else if (url.pathname.endsWith('/rpc/beta_synthetic_profile_messages')) {
        assert.ok(syntheticHistory && legacyTruncated);
        assert.equal(request.postDataJSON().result_limit, 500);
        payload = Array.from({ length: 500 }, (_, i) => ({ message: syntheticRow({ ...messages[0], id: uid(i + 1), body: `History message ${i + 1}` }) }));
      }
      else if (url.pathname.endsWith('/rpc/public_profile_ages')) payload = [{ user_id: peer, age: 31 }];
      else if (url.pathname.endsWith('/rpc/profile_active_interests')) payload = [{ user_id: peer, interests: ['Music', 'Travel', 'Cooking'] }];
      else if (url.pathname.endsWith('/rpc/public_profile_locations') || url.pathname.endsWith('/user_locations')) payload = [{ user_id: peer, city: 'Oslo', country: 'Norway', latitude: 59.91, longitude: 10.75 }];
      else if (url.pathname === '/rest/v1/profile_photos') payload = [{ id: uid(9100), user_id: peer, external_url: 'https://fixture.example.invalid/photo.png', sort_order: 0, is_primary: true, status: 'approved' }];
      else if (url.pathname === '/rest/v1/conversation_members') payload = url.searchParams.has('user_id')
        ? [{ conversation_id: conversation }] : [owner, peer].map(user_id => ({ user_id, conversation_id: conversation }));
      else if (url.pathname === '/rest/v1/matches') {
        assert.equal(request.method(), 'GET');
        // The tab layout also reads the inbox's recent-match list.
        if (url.searchParams.get('limit') === '12') return route.fulfill({ status: 200, json: [] });
        assert.equal(url.searchParams.get('or'), `(and(user_a_id.eq.${owner},user_b_id.eq.${peer}),and(user_a_id.eq.${peer},user_b_id.eq.${owner}))`);
        assert.equal(url.searchParams.get('unmatched_at'), 'is.null');
        assert.equal(url.searchParams.get('limit'), '1');
        matchReads++;
        if (chatPresentation) {
          if (matchState === 'offline') return route.fulfill({ status: 503, json: { message: 'Isolated match read failure' } });
          await new Promise(resolve => setTimeout(resolve, 700));
          payload = matchState === 'unmatched' ? [] : [{ id: uid(9101), user_a_id: owner,
            user_b_id: matchState === 'wrong-pair' ? uid(9999) : peer, unmatched_at: null }];
        }
      }
      else if (url.pathname === '/rest/v1/messages') {
        assert.equal(request.method(), 'GET', 'UI history must not send a message');
        if (url.searchParams.get('conversation_id') !== `eq.${conversation}`) return route.fulfill({ status: 200, json: [] });
        const boundary = url.searchParams.get('or')?.match(/id\.lt\.([^,)]+)/)?.[1];
        reads.push({ boundary, order: url.searchParams.get('order'), at: Date.now() });
        if (!boundary && failLatest) return route.fulfill({ status: 400, json: { message: 'Simulated latest-page failure' } });
        if (boundary && failOlder) {
          return route.fulfill({ status: 400, json: { message: 'Simulated older-page failure' } });
        }
        payload = activeMessages.filter(row => !boundary || row.id < boundary).slice(-200).reverse();
      }
      else if (!url.pathname.startsWith('/rest/v1/')) return route.abort();
      const accept = request.headers().accept || '';
      if (accept.includes('vnd.pgrst.object') && Array.isArray(payload)) payload = payload[0] || null;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
    });
    const token = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: owner, aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.local-fixture-not-a-signature`;
    await context.addInitScript(({ project, token, owner, language, apiHistory, theme }) => {
      if (apiHistory) localStorage.setItem('kurdlove.authToken', token);
      localStorage.setItem(`sb-${project}-auth-token`, JSON.stringify({ access_token: token, refresh_token: 'local-not-real',
        token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: owner, role: 'authenticated', aud: 'authenticated', email: 'fixture@example.invalid' } }));
      localStorage.setItem('app_language', language);
      localStorage.setItem('app_theme', theme);
    }, { project, token, owner, language, apiHistory, theme });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.goto(`${origin}/messages/chat?userId=${peer}`, { waitUntil: 'domcontentloaded' });
      const older = page.getByTestId('chat-load-older');
      await older.waitFor({ state: 'visible', timeout: 40000 });
      const scroller = await older.evaluateHandle(button => {
        let scroll = button.parentElement;
        while (scroll && !['auto', 'scroll'].includes(getComputedStyle(scroll).overflowY)) scroll = scroll.parentElement;
        if (!scroll) throw Error('Chat scroll container missing');
        return scroll;
      });
      const scrollToOldest = async (target = older) => {
        for (let pass = 0; pass < 35; pass++) {
          const bounds = await scroller.evaluate(scroll => ({ top: scroll.getBoundingClientRect().top, bottom: scroll.getBoundingClientRect().bottom }));
          const box = await target.count() ? await target.boundingBox() : null;
          if (box && box.y >= bounds.top && box.y + box.height <= bounds.bottom) return;
          await scroller.evaluate(scroll => { scroll.scrollTop = scroll.scrollHeight; });
          await page.waitForTimeout(150);
        }
        throw Error('Could not scroll to oldest loaded message');
      };
      await page.getByText('History message 451', { exact: true }).waitFor();
      assert.equal(await page.getByTestId('chat-match-introduction').count(), 0, 'No introduction at a partial-history boundary');
      assert.equal(matchReads, 0, 'No match lookup while older history remains unloaded');
      if (apiHistory) assert.ok(log.some(item => item.path === `/api/messages/${peer}/history`), 'Must exercise the API history endpoint');
      if (syntheticHistory) {
        await page.getByText('Local AI test', { exact: true }).first().waitFor();
        assert.ok(log.some(item => item.path.endsWith('/rpc/beta_synthetic_profile_message_page')), 'Must exercise the AI RPC, not ordinary chat');
      }
      await page.screenshot({ path: path.join(output, `${name}-latest.png`) });
      if (draftProjects) {
        const composer = page.getByTestId('chat-message-input'), text = 'Current project draft';
        await composer.fill(text);
        await page.waitForFunction(text => Object.entries(localStorage).some(([key, raw]) => key.startsWith('kurdlove:chat-draft:v1:') && JSON.parse(raw).text === text), text);
        const preserved = await page.evaluate(({ text }) => {
          const [key, raw] = Object.entries(localStorage).find(([key, raw]) => key.startsWith('kurdlove:chat-draft:v1:') && JSON.parse(raw).text === text);
          const value = JSON.parse(raw), parts = JSON.parse(value.scope);
          if (parts.length !== 5) throw Error('Draft must be project scoped');
          const legacy = JSON.stringify(parts.slice(0, 4)), foreign = JSON.stringify([...parts.slice(0, 4), 'https://foreign.fixture.invalid']);
          const payload = { recipientId: parts[2], text: 'LEGACY PRIVATE TEXT' }, binding = { scope: legacy, generation: 'legacy' };
          const receipt = { version: 1, userId: parts[1], recipientId: parts[2], clientMessageId: '00000000-0000-4000-8000-000000009905',
            payload, fingerprint: JSON.stringify([payload, binding.scope, binding.generation]), createdAt: '2026-09-26T12:05:00.000Z',
            draft: binding, confirmed: true, ...(parts[4].startsWith('api:') ? { apiSendVersion: 1 } : {}) };
          const records = [
            [key, raw],
            ['kurdlove:chat-draft:v1:' + legacy, JSON.stringify({ version: 1, scope: legacy, text: 'LEGACY PRIVATE TEXT', generation: 'legacy' })],
            ['kurdlove:chat-draft:v1:' + foreign, JSON.stringify({ version: 1, scope: foreign, text: 'FOREIGN PRIVATE TEXT', generation: 'foreign' })],
            ['kurdlove:chat-draft-backup:v1:' + JSON.stringify([legacy, 'copy']), '{ORIGINAL PRIVATE COPY'],
            ['kurdlove:message-outbox:v3:' + JSON.stringify([parts[4], parts[1], parts[2]]), JSON.stringify({ version: 3, project: parts[4], items: [receipt] })],
          ];
          records.forEach(([name, value]) => localStorage.setItem(name, value));
          return records;
        }, { text });
        await page.reload({ waitUntil: 'domcontentloaded' });
        await composer.waitFor();
        await page.waitForFunction(text => document.querySelector('[data-testid="chat-message-input"]')?.value === text, text);
        await page.getByTestId('chat-notice').waitFor();
        await page.screenshot({ path: path.join(output, `${name}-legacy-receipt-kept.png`) });
        await page.goto(`${origin}/messages`, { waitUntil: 'domcontentloaded' });
        await page.getByTestId('messages-saved-drafts').click({ timeout: 40000 });
        const warning = page.getByTestId('draft-library-unlinked');
        await warning.waitFor();
        const body = await page.getByTestId('chat-draft-library').innerText();
        assert.ok(!body.includes('LEGACY PRIVATE') && !body.includes('FOREIGN PRIVATE') && !body.includes('ORIGINAL PRIVATE'));
        if (language === 'ckb') { assert.match(await warning.innerText(), /[\u0600-\u06ff]/); assert.ok(!body.includes('Older drafts could not')); }
        else assert.ok(body.includes('Older drafts could not be linked'));
        assert.equal(await page.getByTestId('draft-library-entry').count(), 1);
        const box = await warning.boundingBox(); assert.ok(box.width <= width - 32 && box.height > 0);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await page.evaluate(async () => {
          const animations = document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity);
          await Promise.all(animations.map(animation => animation.finished.catch(() => {})));
        });
        await page.screenshot({ path: path.join(output, `${name}-unlinked-drafts.png`) });
        await page.getByTestId('draft-library-entry').click();
        await page.waitForFunction(text => document.querySelector('[data-testid="chat-message-input"]')?.value === text, text);
        assert.deepEqual(await page.evaluate(records => records.map(([key]) => [key, localStorage.getItem(key)]), preserved), preserved);
        assert.deepEqual(errors, []);
        return { name, status: 'PASS', projectScopedDraftRestored: true, foreignAndLegacyTextConcealed: true, originalBytesPreserved: true,
          legacyReceiptRetainedWithoutResend: true, translatedWarning: true, remoteRequestsForwarded: 0 };
      }
      if (syntheticSend) {
        const text = 'Recover this AI test message', newer = 'Newer unsent draft';
        const composer = page.getByTestId('chat-message-input');
        await composer.fill(text); await page.getByTestId('chat-send-message').click();
        await page.getByTestId('chat-notice').waitFor();
        assert.equal(sendAttempts.length, 1); assert.equal(await composer.inputValue(), text);
        const savedCount = async () => (await delivery.db.query('select count(*)::int as n from beta_synthetic_profile_messages')).rows[0].n;
        assert.equal(await savedCount(), 1);
        await page.screenshot({ path: path.join(output, `${name}-lost-reply.png`) });
        await composer.fill(newer);
        await page.waitForFunction(value => Object.entries(localStorage).some(([key, row]) => key.startsWith('kurdlove:chat-draft:') && row.includes(value)), newer);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForFunction(value => document.querySelector('[data-testid="chat-message-input"]')?.value === value, newer);
        await page.getByText(text, { exact: true }).waitFor();
        await page.waitForFunction(() => Object.entries(localStorage).some(([key, value]) => key.startsWith('kurdlove:message-outbox:v3:') && JSON.parse(value).items.length === 0));
        assert.equal(sendAttempts.length, 2); assert.equal(sendAttempts[0], sendAttempts[1]); assert.equal(await savedCount(), 1);
        assert.equal(await composer.inputValue(), newer); assert.equal(await page.getByText(text, { exact: true }).count(), 1);
        await page.screenshot({ path: path.join(output, `${name}-recovered.png`) });
        serverUpdateRequired = true;
        await page.getByTestId('chat-send-message').click();
        const warning = language === 'ckb' ? 'پێش ناردن، پێویستە ڕاژەکاری گفتوگۆی تاقیکردنەوەی زیرەکی دەستکرد نوێ بکرێتەوە. ڕەشنووسەکەت پارێزراوە.'
          : 'AI test chat needs a server update before sending. Your draft was kept.';
        await page.getByText(warning, { exact: true }).waitFor();
        assert.equal(await composer.inputValue(), newer); assert.equal(await savedCount(), 1);
        const originalPending = sendAttempts.at(-1);
        await page.screenshot({ path: path.join(output, `${name}-update-required.png`) });
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.getByText(warning, { exact: true }).waitFor();
        assert.equal(sendAttempts.at(-1), originalPending); assert.equal(await composer.inputValue(), newer);
        assert.equal(await savedCount(), 1);
        assert.ok(!log.some(item => item.path.endsWith('/rpc/send_beta_synthetic_profile_message')), 'No legacy fallback');
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); assert.deepEqual(errors, []);
        await page.screenshot({ path: path.join(output, `${name}-update-required-restart.png`) });
        return { name, status: 'PASS', savedMessages: 1, sameAttemptAfterLostReply: true,
          newerDraftPreserved: true, missingServerPreservesPendingWithoutLegacyFallback: true, remoteRequestsForwarded: 0 };
      }
      if (apiSend) {
        const text = 'Recover this exact message', newer = 'Newer unsent draft';
        const composer = page.getByTestId('chat-message-input');
        await composer.fill(text); await page.getByTestId('chat-send-message').click();
        await page.getByTestId('chat-notice').waitFor();
        assert.equal(sendAttempts.length, 1); assert.equal(await composer.inputValue(), text);
        assert.equal(delivery.state.messages.length, 1);
        const pendingSnapshot = await page.evaluate(() => Object.entries(localStorage).find(([key, value]) => key.startsWith('kurdlove:message-outbox:v3:') && JSON.parse(value).items.length));
        assert.ok(pendingSnapshot); assert.equal(JSON.parse(pendingSnapshot[1]).items[0].apiSendVersion, 1);
        await page.screenshot({ path: path.join(output, `${name}-lost-reply.png`) });
        await composer.fill(newer);
        await page.waitForFunction(value => Object.entries(localStorage).some(([key, row]) => key.startsWith('kurdlove:chat-draft:') && row.includes(value)), newer);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForFunction(value => document.querySelector('[data-testid="chat-message-input"]')?.value === value, newer);
        await page.getByText(text, { exact: true }).waitFor();
        const deadline = Date.now() + 12000;
        while (sendAttempts.length < 2 && Date.now() < deadline) await page.waitForTimeout(100);
        assert.equal(sendAttempts.length, 2); assert.equal(sendAttempts[0], sendAttempts[1]);
        assert.equal(delivery.state.messages.length, 1); assert.equal(delivery.state.notifications.length, 1);
        assert.equal(await composer.inputValue(), newer); assert.equal(await page.getByText(text, { exact: true }).count(), 1);
        await page.screenshot({ path: path.join(output, `${name}-recovered.png`) });
        await page.waitForFunction(() => Object.entries(localStorage).some(([key, value]) => key.startsWith('kurdlove:message-outbox:v3:') && JSON.parse(value).items.length === 0));
        const oldEnvelope = JSON.parse(pendingSnapshot[1]); delete oldEnvelope.items[0].apiSendVersion;
        if (uncertainReview) oldEnvelope.items[0].createdAt = '2026-09-26T12:05:00.000Z';
        if (uncertainReview && width === 320) {
          const longItem = structuredClone(oldEnvelope.items[0]);
          longItem.clientMessageId = uid(9700);
          longItem.payload.text = 'Long private saved message. '.repeat(100) + 'X'.repeat(400);
          longItem.payload.mediaUri = 'https://private.example.invalid/do-not-load-recovery.jpg';
          const draft = longItem.draft;
          longItem.fingerprint = JSON.stringify(draft ? [longItem.payload, draft.scope, draft.generation, ...(draft.preserveText ? [true] : [])] : longItem.payload);
          oldEnvelope.items.push(longItem);
        }
        const oldRaw = JSON.stringify(oldEnvelope);
        await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [pendingSnapshot[0], oldRaw]);
        await page.reload({ waitUntil: 'domcontentloaded' });
        const warning = language === 'ckb' ? 'پێش هەوڵدانەوە، پێویستە هەندێک نامەی کۆن بپشکنرێن. نامە پاشەکەوتکراوەکانت پارێزراون.'
          : 'Some older messages need review before retrying. Your saved messages were kept.';
        await page.getByText(warning, { exact: true }).waitFor();
        assert.equal(sendAttempts.length, 2); assert.equal(await composer.inputValue(), newer);
        assert.equal(await page.evaluate(key => localStorage.getItem(key), pendingSnapshot[0]), oldRaw);
        await page.screenshot({ path: path.join(output, `${name}-pre-upgrade-blocked.png`) });
        if (uncertainReview) {
          await page.getByTestId('chat-uncertain-review-open').click();
          const dialog = page.getByTestId('chat-uncertain-review');
          await dialog.getByText(text, { exact: true }).waitFor();
          assert.equal(await page.getByTestId('chat-uncertain-review-item').count(), oldEnvelope.items.length);
          const savedDateText = await page.getByTestId('chat-uncertain-review-item').first().innerText();
          assert.ok(language === 'ckb' ? ['٢٦', 'ئەیلوول', '٢٠٢٦', '٠٢:٠٥'].every(value => savedDateText.includes(value))
            : savedDateText.includes('Sep 26, 2026') && savedDateText.includes('02:05'), `App locale and local time in the actual saved-message view: ${savedDateText}`);
          for (const id of ['chat-uncertain-review-close', 'chat-uncertain-review-reload', 'chat-uncertain-export-open', 'chat-uncertain-stop-open']) {
            const box = await page.getByTestId(id).boundingBox();
            assert.ok(box && box.width >= 48 && box.height >= 48);
          }
          const closeBox = await page.getByTestId('chat-uncertain-review-close').boundingBox();
          const reloadBox = await page.getByTestId('chat-uncertain-review-reload').boundingBox();
          assert.ok(language === 'ckb' ? closeBox.x < reloadBox.x : closeBox.x > reloadBox.x);
          const dialogBox = await dialog.boundingBox();
          assert.ok(dialogBox.x >= 0 && dialogBox.y >= 0 && dialogBox.x + dialogBox.width <= width && dialogBox.y + dialogBox.height <= height);
          const assertReviewLayout = async () => {
            const header = await page.getByTestId('chat-uncertain-review-header').boundingBox();
            const content = await page.getByTestId('chat-uncertain-review-scroll').boundingBox();
            assert.ok(header && content && header.y + header.height <= content.y + 1, 'Dialog header never overlaps scrolling content');
            assert.ok(await dialog.evaluate(el => {
              for (let node = el; node; node = node.parentElement) if (Number(getComputedStyle(node).opacity) !== 1) return false;
              return true;
            }), 'Reduced-motion dialog is fully opaque');
          };
          await assertReviewLayout();
          await page.screenshot({ path: path.join(output, `${name}-review.png`) });
          await page.getByTestId('chat-uncertain-export-open').click();
          await page.getByTestId('chat-uncertain-export-cancel').click();
          assert.equal(await page.getByTestId('chat-uncertain-export-consent').count(), 0);
          await page.getByTestId('chat-uncertain-export-open').click();
          await page.getByTestId('chat-uncertain-export-confirm').scrollIntoViewIfNeeded();
          await assertReviewLayout();
          await page.screenshot({ path: path.join(output, `${name}-export-consent.png`) });
          const downloaded = page.waitForEvent('download');
          await page.getByTestId('chat-uncertain-export-confirm').click();
          const file = await downloaded;
          assert.match(file.suggestedFilename(), /^kurdlove-message-recovery-/);
          const recovery = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
          assert.equal(recovery.originalQueue, oldRaw); assert.equal(recovery.deliveryStatus, 'unknown');
          assert.equal(await page.evaluate(key => localStorage.getItem(key), pendingSnapshot[0]), oldRaw);
          await page.getByTestId('chat-uncertain-export-open').click();
          await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [pendingSnapshot[0], oldRaw + ' ']);
          await page.getByTestId('chat-uncertain-export-confirm').click();
          await page.getByTestId('chat-uncertain-review-error').waitFor();
          assert.equal(await page.getByTestId('chat-uncertain-export-confirm').count(), 0);
          await page.screenshot({ path: path.join(output, `${name}-stale-review.png`) });
          await page.getByTestId('chat-uncertain-review-reload').click();
          await dialog.getByText(text, { exact: true }).waitFor();
          await page.getByTestId('chat-uncertain-review-close').click();
          assert.equal(await composer.inputValue(), newer); assert.equal(sendAttempts.length, 2);
          assert.equal(await page.evaluate(key => localStorage.getItem(key), pendingSnapshot[0]), oldRaw + ' ');
          await page.reload({ waitUntil: 'domcontentloaded' });
          await page.getByTestId('chat-uncertain-review-open').waitFor();
          assert.equal(sendAttempts.length, 2); assert.equal(await composer.inputValue(), newer);
          await page.getByTestId('chat-uncertain-review-open').click();
          await page.getByTestId('chat-uncertain-stop-open').click();
          await page.getByTestId('chat-uncertain-stop-cancel').click();
          assert.equal(await page.getByTestId('chat-uncertain-stop-consent').count(), 0);
          assert.equal(await page.evaluate(key => localStorage.getItem(key), pendingSnapshot[0]), oldRaw + ' ');
          await page.getByTestId('chat-uncertain-stop-open').click();
          await page.getByTestId('chat-uncertain-stop-confirm').scrollIntoViewIfNeeded();
          await assertReviewLayout();
          for (const id of ['chat-uncertain-stop-confirm', 'chat-uncertain-stop-cancel']) {
            const box = await page.getByTestId(id).boundingBox(); assert.ok(box.width >= 48 && box.height >= 48);
          }
          await page.screenshot({ path: path.join(output, `${name}-stop-consent.png`) });
          await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [pendingSnapshot[0], oldRaw + '  ']);
          await page.getByTestId('chat-uncertain-stop-confirm').click();
          await page.getByTestId('chat-uncertain-stop-error').waitFor();
          assert.equal(await page.evaluate(key => localStorage.getItem(key), pendingSnapshot[0]), oldRaw + '  ');
          assert.equal(sendAttempts.length, 2);
          await page.getByTestId('chat-uncertain-review-reload').click();
          await page.getByTestId('chat-uncertain-stop-open').click();
          await page.getByTestId('chat-uncertain-stop-confirm').click();
          await page.getByTestId('chat-uncertain-stopped').first().waitFor();
          assert.equal(await page.getByTestId('chat-uncertain-stopped').count(), oldEnvelope.items.length);
          const stoppedRaw = await page.evaluate(key => localStorage.getItem(key), pendingSnapshot[0]);
          assert.deepEqual(JSON.parse(stoppedRaw).items, oldEnvelope.items);
          assert.deepEqual(JSON.parse(stoppedRaw).stoppedAttemptIds, oldEnvelope.items.map(item => item.clientMessageId));
          assert.equal(await page.getByTestId('chat-uncertain-stop-open').count(), 0);
          await page.getByTestId('chat-uncertain-review-scroll').evaluate(el => { el.scrollTop = 0; });
          await page.screenshot({ path: path.join(output, `${name}-stopped.png`) });
          await page.getByTestId('chat-uncertain-export-open').click();
          const stoppedDownload = page.waitForEvent('download');
          await page.getByTestId('chat-uncertain-export-confirm').click();
          const stoppedFile = JSON.parse(fs.readFileSync(await (await stoppedDownload).path(), 'utf8'));
          assert.equal(stoppedFile.originalQueue, stoppedRaw); assert.equal(stoppedFile.deliveryStatus, 'unknown');
          await page.getByTestId('chat-uncertain-review-close').click();
          assert.equal(await composer.inputValue(), newer); assert.equal(sendAttempts.length, 2);
          await composer.fill(text); await page.getByTestId('chat-send-message').click();
          await page.getByText(language === 'ckb' ? 'ئەم هەوڵە پاشەکەوتکراوە وەستێنرا. گەیشتنی نادیارە. بۆ ئەوەی دوو جار نەینێریت، نامەیەکی جیاواز بنووسە.'
            : 'This saved attempt was stopped. Delivery is unknown. Write a different message to avoid sending it twice.', { exact: true }).waitFor();
          assert.equal(sendAttempts.length, 2); assert.equal(await composer.inputValue(), text);
          assert.equal(await page.evaluate(key => localStorage.getItem(key), pendingSnapshot[0]), stoppedRaw);
          await composer.fill(newer); await page.getByTestId('chat-send-message').click();
          await page.getByText(newer, { exact: true }).waitFor();
          await page.waitForFunction(() => document.querySelector('[data-testid="chat-message-input"]')?.value === '');
          assert.equal(sendAttempts.length, 3); assert.equal(delivery.state.messages.length, 2); assert.equal(delivery.state.notifications.length, 2);
          await page.waitForFunction(([key, count]) => JSON.parse(localStorage.getItem(key)).items.length === count, [pendingSnapshot[0], oldEnvelope.items.length]);
          assert.deepEqual(JSON.parse(await page.evaluate(key => localStorage.getItem(key), pendingSnapshot[0])).items, oldEnvelope.items);
          await page.reload({ waitUntil: 'domcontentloaded' });
          await page.getByTestId('chat-uncertain-review-open').click();
          await page.getByTestId('chat-uncertain-stopped').first().waitFor();
          assert.equal(sendAttempts.length, 3);
          await page.getByTestId('chat-uncertain-review-close').click();
          assert.ok(!log.some(request => request.path === '/do-not-load-recovery.jpg'), 'Review never fetches private attachment references');
        }
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); assert.deepEqual(errors, []);
        return { name, status: 'PASS', sendAttempts, savedMessages: delivery.state.messages.length, notifications: delivery.state.notifications.length, newerDraftPreserved: true, preUpgradeAttemptPreservedWithoutReplay: true,
          ...(uncertainReview ? { exactPrivateExport: true, staleReviewRejected: true, reloadAndRestartPreserveQueue: true, mobileTargetsAndRtl: true,
            savedDateUsesAppLocaleAndDeviceTimeZone: true,
            explicitStopSurvivesRestart: true, staleStopRejected: true, identicalContentBlocked: true, differentMessageSent: true } : {}), remoteRequestsForwarded: 0 };
      }
      await scrollToOldest();
      const anchor = page.getByText('History message 252', { exact: true });
      await anchor.waitFor();
      await page.screenshot({ path: path.join(output, `${name}-initial.png`) });
      await older.click();
      await page.getByText(language === 'ckb' ? 'نامە کۆنترەکان بار نەکران. دووبارە هەوڵ بدەرەوە.' : 'Could not load older messages. Try again.', { exact: true }).waitFor();
      assert.equal(await anchor.count(), 1, 'A failed older page retains loaded messages');
      const notice = page.getByTestId('chat-older-history-error');
      const noticeBox = await notice.boundingBox();
      assert.ok(noticeBox && noticeBox.y >= 0 && noticeBox.y + noticeBox.height <= height, 'Entire older-history error remains in the viewport');
      for (const id of ['chat-older-history-retry', 'chat-older-history-dismiss']) {
        const box = await page.getByTestId(id).boundingBox();
        assert.ok(box && box.width >= 48 && box.height >= 48, 'Notice buttons retain mobile touch targets');
      }
      const retryBox = await page.getByTestId('chat-older-history-retry').boundingBox();
      const dismissBox = await page.getByTestId('chat-older-history-dismiss').boundingBox();
      assert.ok(language === 'ckb' ? dismissBox.x < retryBox.x : dismissBox.x > retryBox.x, 'Notice actions follow reading direction without double mirroring');
      await page.screenshot({ path: path.join(output, `${name}-retry.png`) });
      const before = await anchor.boundingBox();
      if (chatPresentation) {
        await page.getByTestId('chat-older-history-dismiss').click();
        await notice.waitFor({ state: 'hidden' });
        await older.click();
        await notice.waitFor();
      }
      failOlder = false;
      await page.getByTestId('chat-older-history-retry').click();
      await page.waitForTimeout(1000);
      await notice.waitFor({ state: 'hidden' });
      const after = await anchor.boundingBox();
      assert.ok(before && after && Math.abs(after.y - before.y) < 12, `Read position moved: ${before?.y} -> ${after?.y}`);
      await page.screenshot({ path: path.join(output, `${name}-older.png`) });
      await scrollToOldest();
      await older.click();
      await older.waitFor({ state: 'hidden' });
      await scrollToOldest(page.getByText('History message 1', { exact: true }));
      await page.getByText('History message 1', { exact: true }).waitFor();
      assert.equal(await page.getByText('History message 1', { exact: true }).count(), 1);
      const introduction = page.getByTestId('chat-match-introduction');
      if (chatPresentation) {
        await introduction.waitFor();
        await scrollToOldest(introduction);
        const box = await introduction.boundingBox();
        assert.ok(box && box.x >= 0 && box.x + box.width <= width && box.height <= 105, 'Match introduction is compact and fits');
        const portraitBox = await introduction.locator('img').boundingBox();
        assert.ok(portraitBox && (language === 'ckb' ? portraitBox.x > width / 2 : portraitBox.x < width / 2), 'Match portrait is at the reading start');
      } else {
        await page.waitForTimeout(250);
        assert.equal(await introduction.count(), 0, 'No invented match for an ordinary or AI/API conversation');
      }
      await page.screenshot({ path: path.join(output, `${name}-oldest.png`) });
      assert.ok(reads.some(read => read.boundary === uid(252)) && reads.some(read => read.boundary === uid(52)));
      assert.ok(reads.every(read => read.order === 'created_at.desc,id.desc'));
      if (refreshBudget) {
        const historyReads = reads.filter(read => read.boundary).length;
        const changedAt = Date.now();
        activeMessages = [...messages.filter(row => row.id !== uid(400) && row.id !== uid(20)),
          { ...messages[0], id: uid(452), body: 'History message 452' }];
        await scroller.evaluate(scroll => { scroll.scrollTop = 0; });
        await page.getByText('History message 452', { exact: true }).waitFor({ timeout: 12000 });
        await page.waitForTimeout(6000);
        assert.equal(reads.filter(read => read.boundary).length, historyReads, 'Fast polling must not re-read historical pages');
        assert.ok(reads.filter(read => !read.boundary && read.at > changedAt).length >= 2, 'Latest messages still poll');
        assert.equal(await older.count(), 0, 'Complete loaded history remains complete after a recent update');
        await page.screenshot({ path: path.join(output, `${name}-new-message.png`) });
        // Leave head updates running long enough to prove they cannot starve full-history revalidation.
        const fullRefreshDeadline = Date.now() + 65000;
        while (reads.filter(read => read.boundary).length === historyReads && Date.now() < fullRefreshDeadline) await page.waitForTimeout(500);
        assert.ok(reads.filter(read => read.boundary).length > historyReads, 'Full history must eventually be revalidated');
        await page.waitForTimeout(1500);
        failLatest = true;
        await page.getByTestId('chat-history-read-error').waitFor({ timeout: 12000 });
        assert.equal(await page.getByText('History message 452', { exact: true }).count(), 0, 'Failed current access hides stale messages');
        const readsAtError = reads.length;
        await page.waitForTimeout(6000);
        assert.equal(reads.length, readsAtError, 'A failed head waits for explicit retry');
        await page.screenshot({ path: path.join(output, `${name}-latest-error.png`) });
        failLatest = false;
        await page.getByTestId('chat-history-retry').click();
        await page.getByTestId('chat-history-read-error').waitFor({ state: 'hidden', timeout: 15000 });
        await scroller.evaluate(scroll => { scroll.scrollTop = 0; });
        await page.getByText('History message 452', { exact: true }).waitFor();
        await page.screenshot({ path: path.join(output, `${name}-latest-recovered.png`) });
      }
      if (syntheticHistory) {
        legacyTruncated = true;
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.getByTestId('chat-history-read-error').waitFor({ timeout: 15000 });
        const expected = language === 'ckb' ? 'بۆ بارکردنی هەموو مێژووی ئەم گفتوگۆیە، پێویستە ڕاژەکار نوێ بکرێتەوە.'
          : 'This chat needs a server update to load its full history.';
        await page.getByText(expected, { exact: true }).waitFor();
        assert.equal(await page.getByText('History message 1', { exact: true }).count(), 0);
        assert.equal(await older.count(), 0);
        await page.screenshot({ path: path.join(output, `${name}-legacy-update-required.png`) });
        legacyTruncated = false;
        await page.getByTestId('chat-history-retry').click();
        await page.getByTestId('chat-history-read-error').waitFor({ state: 'hidden' });
        await older.waitFor();
        await page.screenshot({ path: path.join(output, `${name}-server-updated.png`) });
      }
      if (chatPresentation) {
        activeMessages = [messages[0]];
        for (const state of ['unmatched', 'offline', 'wrong-pair', 'matched']) {
          matchState = state;
          const previousReads = matchReads;
          await page.reload({ waitUntil: 'domcontentloaded' });
          await page.getByText('History message 1', { exact: true }).waitFor();
          const deadline = Date.now() + 10000;
          while (matchReads <= previousReads && Date.now() < deadline) await page.waitForTimeout(50);
          assert.ok(matchReads > previousReads);
          if (state === 'matched') await introduction.waitFor();
          else { await page.waitForTimeout(1000); assert.equal(await introduction.count(), 0, `No invented match: ${state}`); }
          await page.screenshot({ path: path.join(output, `${name}-${state}.png`) });
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        }
        activeMessages = [];
        await page.reload({ waitUntil: 'domcontentloaded' });
        await introduction.waitFor();
        await page.screenshot({ path: path.join(output, `${name}-empty-matched.png`) });
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      assert.deepEqual(errors, []);
      return { name, status: 'PASS', reads, anchorMovement: after.y - before.y, matchReads,
        ...(chatPresentation ? { matchStates: ['partial', 'matched', 'unmatched', 'offline', 'wrong-pair', 'empty-matched'], noticeDismissAndRetry: true } : {}), remoteRequestsForwarded: 0 };
    } catch (error) {
      await page.screenshot({ path: path.join(output, `${name}-failure.png`) });
      fs.writeFileSync(path.join(output, `${name}-failure.txt`), await page.locator('body').innerText());
      throw error;
    } finally { fs.writeFileSync(path.join(output, `${name}-requests.json`), JSON.stringify({ log, errors, reads }, null, 2)); }
  } finally { await browser.close(); if (syntheticSend) await delivery.close(); }
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const results = [];
  try {
    const cases = chatPresentation || uncertainReview || draftProjects ? [['webkit', 'en', 390, 'kurdlove', 844], ['chromium', 'ckb', 360, 'kurdlove', 800],
      ['webkit', 'ckb', 430, 'midnight', 932], ['chromium', 'en', 320, 'midnight', 568]] : [['webkit', 'en', 390], ['chromium', 'ckb', 360]];
    for (const [engine, language, width, theme, height] of cases) {
      results.push(await check(origin, engine, language, width, theme, height));
    }
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2));
    console.log(JSON.stringify(results, null, 2));
  } finally { await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });

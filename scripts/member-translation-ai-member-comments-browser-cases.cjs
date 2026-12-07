const assert = require('node:assert/strict');
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
module.exports = async function ({ page, origin, suffix, locale, record, shot, button, expect }) {
  const restore = async () => {
    await page.evaluate(() => { const f = window.syntheticPostsFixture; f.set({ visible: false }); f.sourceDenied = false;
      f.hiddenId = null; f.holdSource = false; f.mode('approved'); f.appState('active'); f.focus(true); });
    await expect(page.getByTestId('surface')).toHaveCount(0);
    await page.evaluate(() => window.syntheticPostsFixture.set({ visible: true, accessible: true, live: true, synthetic: false, pending: false,
      idOverride: null, parentId: 'ai:00000000-0000-4000-8000-000000000002', ownerId: '00000000-0000-4000-8000-000000000003',
      memberId: '00000000-0000-4000-8000-000000000001', captionOverride: null, action: 'report' }));
    await page.waitForFunction(() => window.syntheticPostsFixture.runtime.getViewKey() !== 'unavailable');
    await page.evaluate(() => window.syntheticPostsFixture.runtime.session.refresh());
    await expect(await button('Translate text')).toHaveCount(1);
  };
  await page.goto(origin + '/off' + suffix); await page.getByTestId('surface').waitFor();
  await expect(page.getByTestId('member-translation-text')).toHaveCount(0);
  assert.equal(await page.evaluate(() => window.syntheticPostsFixture.stats.reads), 0);
  assert.deepEqual(await page.evaluate(() => window.syntheticPostsFixture.sourceReads), []); await shot('disabled');
  record('Default-off keeps exact member comment and no source/auth/provider reads');
  await page.goto(origin + '/on' + suffix); await page.waitForFunction(() => window.syntheticPostsFixture.runtime?.session.getScope());
  await page.evaluate(() => window.syntheticPostsFixture.runtime.session.refresh());
  assert.deepEqual(await page.evaluate(() => window.syntheticPostsFixture.sourceReads), []);
  await expect(await button('Translate text')).toHaveCount(0);
  record('No narrow source read before reviewed consent');
  const grant = async () => page.evaluate(async locale => {
    const s = window.syntheticPostsFixture.runtime.session;
    s.beginReview({ version: 'synthetic-v1', provider: 'cloudflare-workers-ai', locale,
      paragraphs: ['Synthetic mechanics fixture, not an approved privacy notice.'] }, locale);
    if (!await s.grant()) throw Error('Synthetic grant failed');
  }, locale);
  await grant(); await expect(await button('Translate text')).toHaveCount(1);
  assert.deepEqual(await page.evaluate(() => window.syntheticPostsFixture.calls), []);
  assert.ok((await page.evaluate(() => window.syntheticPostsFixture.sourceReads)).every(r => r.rpc === 'member_translation_ai_post_comment'
    && Object.keys(r.args).length === 1 && r.args.comment_id_value === uid(6)));
  record('Consent grant mounts its own source immediately without navigation or AI source reuse');
  await (await button('Translate text')).click(); await expect(await button('Show original')).toHaveCount(1);
  assert.deepEqual((await page.evaluate(() => window.syntheticPostsFixture.calls)).at(-1),
    { kind: 'ai-post-member-comment', id: uid(6), field: 'body', target: locale });
  await expect(page.getByTestId('surface')).not.toContainText(await page.evaluate(() => window.syntheticPostsFixture.uiText('AI test')));
  await expect(page.getByTestId('author')).toHaveText('Original Person'); await expect(page.getByTestId('surface')).toContainText('#Newroz');
  assert.equal(await page.locator('[role="button"] [role="button"]').count(), 0);
  const control = await (await button('Show original')).boundingBox(); assert.ok(control.width >= 44 && control.height >= 44);
  await shot('translated'); record('EN/Sorani member translation preserves author/hashtag, has no AI prefix and fits a 44px control');
  for (const action of ['report', 'delete']) {
    await page.evaluate(action => window.syntheticPostsFixture.set({ action }), action);
    const target = page.getByTestId(`comment-hold-${action}-${uid(6)}`); const box = await target.boundingBox(); assert.ok(box.height >= 44);
    await page.mouse.move(box.x + 8, box.y + 10); await page.mouse.down(); await page.waitForTimeout(550); await page.mouse.up();
    const event = (await page.evaluate(() => window.syntheticPostsFixture.actions)).at(-1);
    assert.equal(event.id, uid(6)); assert.equal(event.parentId, 'ai:' + uid(2)); assert.match(event.original, /^A quiet afternoon/);
    record(action + ' long-press retains exact original member comment ID/body/parent');
  }
  await restore();
  for (const patch of [{ live: false }, { synthetic: true }, { pending: true }, { idOverride: 'local-comment-1' }, { idOverride: 'ai:' + uid(6) },
    { parentId: 'ai:' + uid(99) }, { ownerId: uid(99) }, { captionOverride: 'Untrusted preview' }]) {
    await page.evaluate(patch => window.syntheticPostsFixture.set(patch), patch); await expect(await button('Translate text'), JSON.stringify(patch)).toHaveCount(0);
    await restore(); record('Ineligible or mismatched member source remains original: ' + JSON.stringify(patch));
  }
  for (const mode of ['review', 'wrong-original']) {
    await page.evaluate(mode => window.syntheticPostsFixture.mode(mode), mode); await (await button('Translate text')).click();
    await expect(await button('Show original')).toHaveCount(0); await expect(page.getByTestId('surface')).toContainText('A quiet afternoon');
    await expect(page.getByText('MUST NOT DISPLAY')).toHaveCount(0); await restore(); record(mode + ' is withheld');
  }
  for (const change of ['parent', 'text', 'owner', 'access', 'background', 'focus', 'account', 'unmount']) {
    await page.evaluate(() => window.syntheticPostsFixture.mode('hold')); await (await button('Translate text')).click();
    await expect(await button('Cancel translation')).toHaveCount(1); const before = await page.evaluate(() => window.syntheticPostsFixture.aborts);
    await page.evaluate(change => { const f = window.syntheticPostsFixture;
      if (change === 'parent') f.set({ parentId: 'ai:00000000-0000-4000-8000-000000000099' });
      if (change === 'text') f.set({ original: 'An edited exact original with a different meaning.' });
      if (change === 'owner') f.set({ ownerId: '00000000-0000-4000-8000-000000000099' });
      if (change === 'access') f.set({ accessible: false }); if (change === 'background') f.appState('background'); if (change === 'focus') f.focus(false);
      if (change === 'account') f.set({ memberId: '00000000-0000-4000-8000-000000000099' }); if (change === 'unmount') f.set({ visible: false });
    }, change);
    await page.waitForFunction(n => window.syntheticPostsFixture.aborts > n, before); await page.evaluate(() => window.syntheticPostsFixture.release());
    await expect(await button('Show original')).toHaveCount(0); await restore(); record(change + ' cancels pending translation and rejects late output');
  }
  for (const denial of ['sourceDenied', 'hiddenId']) {
    await page.evaluate(denial => { const f = window.syntheticPostsFixture; f.set({ visible: false });
      if (denial === 'sourceDenied') f.sourceDenied = true; else f.hiddenId = '00000000-0000-4000-8000-000000000002'; }, denial);
    await expect(page.getByTestId('surface')).toHaveCount(0); await page.evaluate(() => window.syntheticPostsFixture.set({ visible: true }));
    await expect(await button('Translate text')).toHaveCount(0); await restore(); record(denial + ' withholds translation');
  }
  await page.evaluate(() => window.syntheticPostsFixture.mode('hold')); await (await button('Translate text')).click();
  await expect(await button('Cancel translation')).toHaveCount(1);
  const before = await page.evaluate(() => window.syntheticPostsFixture.aborts);
  await page.evaluate(() => window.syntheticPostsFixture.runtime.session.revoke());
  await page.waitForFunction(n => window.syntheticPostsFixture.aborts > n, before); await page.evaluate(() => window.syntheticPostsFixture.release());
  await expect(await button('Translate text')).toHaveCount(0); await expect(await button('Show original')).toHaveCount(0);
  await page.waitForFunction(() => !window.syntheticPostsFixture.queryClient.getQueryCache().getAll().some(q => q.queryKey[0] === 'member-translation-ai-member-comment-source'));
  await shot('revoked'); record('Consent revocation cancels translation, removes controls and clears exact-source cache');
  await grant(); await restore();
  await page.evaluate(() => { window.syntheticPostsFixture.set({ visible: false }); window.syntheticPostsFixture.holdSource = true; });
  await expect(page.getByTestId('surface')).toHaveCount(0); await page.evaluate(() => window.syntheticPostsFixture.set({ visible: true }));
  await page.waitForFunction(() => window.syntheticPostsFixture.sourcePending.length > 0); const sourceAborts = await page.evaluate(() => window.syntheticPostsFixture.sourceAborts);
  await page.evaluate(() => window.syntheticPostsFixture.set({ visible: false })); await page.waitForFunction(n => window.syntheticPostsFixture.sourceAborts > n, sourceAborts);
  await page.evaluate(() => { for (const done of window.syntheticPostsFixture.sourcePending.splice(0)) done(); });
  await page.waitForFunction(() => !window.syntheticPostsFixture.queryClient.getQueryCache().getAll().some(q => q.queryKey[0] === 'member-translation-ai-member-comment-source'));
  record('Leaving the comment aborts pending source reads and clears the ephemeral source');
  await page.evaluate(() => window.syntheticPostsFixture.unmount());
};

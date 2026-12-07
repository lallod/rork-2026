const assert = require('node:assert/strict');
module.exports = async function ({ page, origin, suffix, uid, locale, label, button, record, capture, expect }) {
  const card = page.getByTestId('shared-post');
  const grant = async () => page.evaluate(async locale => {
    const s = window.extrasFixture.runtime.session;
    s.beginReview({ version: 'synthetic-v1', provider: 'cloudflare-workers-ai', locale,
      paragraphs: ['Synthetic mechanics fixture, not an approved privacy notice.'] }, locale);
    if (!await s.grant()) throw Error('Synthetic grant failed');
  }, locale);
  const restore = async () => {
    await page.evaluate(() => { const f = window.extrasFixture; f.set({ visible: false }); f.holdSource = false; f.holdRpc = '';
      f.sourceDenied = false; f.sourceHidden = false; f.shareMismatch = false; f.mode('approved'); f.appState('active'); f.focus(true); });
    await expect(card).toHaveCount(0); await page.waitForFunction(() => window.extrasFixture.sourceCacheCount() === 0);
    await page.evaluate(() => window.extrasFixture.set({ visible: true, accessible: true, ownerAllowed: true, live: true, synthetic: false,
      memberId: '00000000-0000-4000-8000-000000000001', aiId: '00000000-0000-4000-8000-000000000032', stale: false, scope: 'first', isMe: false,
      aiCaption: '  Complete shared AI post ' + 'including the original caption and spacing. '.repeat(10) }));
    await page.waitForFunction(() => window.extrasFixture.runtime.getViewKey() !== 'unavailable');
    await page.evaluate(() => window.extrasFixture.runtime.session.refresh());
    await expect(await button('Translate text', card)).toHaveCount(1);
  };
  await page.goto(origin + '/off' + suffix); await card.waitFor();
  await expect(page.getByTestId('member-translation-text')).toHaveCount(0);
  assert.deepEqual(await page.evaluate(() => window.extrasFixture.sourceReads), []);
  assert.equal(await page.evaluate(() => window.extrasFixture.stats.reads), 0);
  await expect(card).toContainText('AI test:'); await capture('disabled');
  const imageBox = await card.getByTestId('preview-media').boundingBox();
  record('Default-off preserves the AI preview and makes no source/auth/provider requests');
  await page.goto(origin + '/on' + suffix); await page.waitForFunction(() => window.extrasFixture.runtime?.session.getScope());
  await page.evaluate(() => window.extrasFixture.runtime.session.refresh());
  assert.deepEqual(await page.evaluate(() => window.extrasFixture.sourceReads), []);
  await expect(await button('Translate text')).toHaveCount(0); record('No synthetic source reads before reviewed consent');
  await grant(); await expect(await button('Translate text')).toHaveCount(1);
  assert.deepEqual(await page.evaluate(() => window.extrasFixture.calls), []);
  const reads = await page.evaluate(() => window.extrasFixture.sourceReads);
  assert.ok(reads.every(r => r.memberId === uid(1) && ['beta_synthetic_public_activities', 'beta_synthetic_activity_engagement', 'beta_message_shared_entities'].includes(r.rpc)));
  assert.deepEqual(reads.at(-1).args, { entities: [{ type: 'post', id: uid(32) }] });
  record('Consent mounts exactly the AI post path; other synthetic surfaces and member names remain excluded');
  await (await button('Translate text', card)).click(); await expect(await button('Show original', card)).toHaveCount(1);
  assert.deepEqual((await page.evaluate(() => window.extrasFixture.calls)).at(-1), { kind: 'synthetic-post', id: uid(32), field: 'caption', target: locale });
  await expect(card).toContainText((await label('AI test')) + ':');
  await expect(page.getByTestId('shared-service')).toContainText('AI test: Original Business');
  await expect(page.getByTestId('shared-profile')).toContainText('Original Person');
  assert.ok(await card.locator('img').first().evaluate(img => img.complete && img.naturalWidth > 0));
  const afterImage = await card.getByTestId('preview-media').boundingBox();
  assert.equal(afterImage.width, imageBox.width); assert.equal(afterImage.height, imageBox.height);
  assert.equal(await page.locator('[role="button"] [role="button"]').count(), 0);
  const control = await (await button('Show original', card)).boundingBox(); assert.ok(control.width >= 47 && control.height >= 47);
  await capture('translated'); record('Reference-only request, localized AI disclosure and unchanged image fit narrow EN/Sorani screens with independent 48px controls');
  await card.getByTestId('chat-message-shared-post-' + uid(20)).click();
  assert.deepEqual(await page.evaluate(() => window.extrasFixture.navigation), ['ai:' + uid(32)]);
  await (await button('Show original', card)).click(); await expect(card).toContainText('Complete shared AI post');
  record('Opening a translated preview keeps the original AI route ID; original mode restores the exact short preview');
  await page.evaluate(() => window.extrasFixture.set({ isMe: true })); await (await button('Translate text', card)).click();
  await expect(await button('Show original', card)).toHaveCount(1); await capture('own-translated');
  record('Sent-message colors and AI disclosure are retained'); await restore();
  for (const patch of [{ stale: true }, { ownerAllowed: false }, { live: false }, { synthetic: true }, { memberId: uid(99) }, { aiId: 'local-id' }]) {
    await page.evaluate(patch => window.extrasFixture.set(patch), patch); await expect(await button('Translate text', card)).toHaveCount(0);
    await restore(); record('Ineligible or mismatched shared source remains original: ' + JSON.stringify(patch));
  }
  for (const mode of ['review', 'wrong-original']) {
    await page.evaluate(mode => window.extrasFixture.mode(mode), mode); await (await button('Translate text', card)).click();
    await expect(card).toContainText(await label('Translation unavailable. Original text is shown.'));
    await expect(await button('Show original', card)).toHaveCount(0); await expect(card).toContainText('Complete shared AI post');
    await restore(); record(mode + ' output is withheld');
  }
  for (const change of ['text', 'route', 'scope', 'owner', 'access', 'background', 'focus', 'account', 'unmount']) {
    await page.evaluate(() => window.extrasFixture.mode('hold')); await (await button('Translate text', card)).click();
    await expect(await button('Cancel translation', card)).toHaveCount(1); const before = await page.evaluate(() => window.extrasFixture.aborts);
    await page.evaluate(change => { const f = window.extrasFixture;
      if (change === 'text') f.set({ aiCaption: 'Edited complete caption' }); if (change === 'route') f.set({ aiId: '00000000-0000-4000-8000-000000000099' });
      if (change === 'scope') f.set({ scope: 'next' }); if (change === 'owner') f.set({ ownerAllowed: false }); if (change === 'access') f.set({ accessible: false });
      if (change === 'background') f.appState('background'); if (change === 'focus') f.focus(false);
      if (change === 'account') f.set({ memberId: '00000000-0000-4000-8000-000000000099' }); if (change === 'unmount') f.set({ visible: false });
    }, change);
    await page.waitForFunction(n => window.extrasFixture.aborts > n, before); await page.evaluate(() => window.extrasFixture.release());
    await expect(await button('Show original', card)).toHaveCount(0); await restore(); record(change + ' cancels shared translation and rejects late output');
  }
  for (const denial of ['sourceDenied', 'sourceHidden', 'shareMismatch']) {
    await page.evaluate(denial => { const f = window.extrasFixture; f.set({ visible: false }); f[denial] = true; }, denial);
    await expect(card).toHaveCount(0); const before = await page.evaluate(() => window.extrasFixture.sourceReads.length);
    await page.evaluate(() => window.extrasFixture.set({ visible: true }));
    await page.waitForFunction(n => window.extrasFixture.sourceReads.length > n && window.extrasFixture.sourceFetching() === 0, before);
    await expect(await button('Translate text', card)).toHaveCount(0); await expect(card).toContainText('Complete shared AI post');
    await restore(); record(denial + ' removes translation without replacing the source preview');
  }
  for (const rpc of ['beta_synthetic_public_activities', 'beta_synthetic_activity_engagement', 'beta_message_shared_entities']) {
    await page.evaluate(rpc => { const f = window.extrasFixture; f.set({ visible: false }); f.holdRpc = rpc; }, rpc);
    await expect(card).toHaveCount(0); await page.evaluate(() => window.extrasFixture.set({ visible: true }));
    await page.waitForFunction(() => window.extrasFixture.sourcePending.length > 0); const before = await page.evaluate(() => window.extrasFixture.sourceAborts);
    await page.evaluate(() => window.extrasFixture.set({ accessible: false }));
    await page.waitForFunction(n => window.extrasFixture.sourceAborts > n, before);
    await page.evaluate(() => { window.extrasFixture.holdRpc = ''; window.extrasFixture.releaseSources(); });
    await page.waitForFunction(() => window.extrasFixture.sourceCacheCount() === 0);
    await expect(await button('Translate text', card)).toHaveCount(0); await restore(); record(rpc + ' pending source read is aborted on access loss');
  }
  await page.evaluate(() => window.extrasFixture.mode('hold')); await (await button('Translate text', card)).click();
  await expect(await button('Cancel translation', card)).toHaveCount(1); const before = await page.evaluate(() => window.extrasFixture.aborts);
  await page.evaluate(() => window.extrasFixture.runtime.session.revoke()); await page.waitForFunction(n => window.extrasFixture.aborts > n, before);
  await page.evaluate(() => window.extrasFixture.release()); await expect(await button('Show original', card)).toHaveCount(0);
  await expect(await button('Translate text', card)).toHaveCount(0); await page.waitForFunction(() => window.extrasFixture.sourceCacheCount() === 0);
  await capture('revoked'); record('Revocation cancels the request and removes consent-bound source cache and controls');
  await page.evaluate(() => window.extrasFixture.unmount());
};

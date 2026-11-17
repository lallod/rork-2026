const assert = require('node:assert/strict');
const fs = require('node:fs');
const { ts, evaluate } = require('./lib/isolated-source-test.cjs');
const { fixture: storageFixture } = require('./local-event-recovery-check.cjs');
const { fixture: formFixture, expression } = require('./creation-draft-safety-check.cjs');
const results = [];
const clone = value => JSON.parse(JSON.stringify(value));
const tick = () => new Promise(resolve => setImmediate(resolve));
const eventWrites = store => store.writes.filter(([key]) => key === 'kurdlove_local_events').length;
const navigations = form => form.effects.filter(([name]) => name === 'navigate');
const screen = ts.createSourceFile('create-event.tsx', fs.readFileSync('rork-2026-main/expo/app/create-event.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

function initialState(name, globals) {
  const matches = [];
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isArrayBindingPattern(node.name) && node.initializer
      && node.name.elements[0]?.name?.getText(screen) === name) matches.push(node.initializer);
    ts.forEachChild(node, visit);
  }
  visit(screen);
  assert.equal(matches.length, 1, 'One source state initializer for ' + name);
  return evaluate('module.exports = ' + matches[0].getText(screen), 'state.ts', { globals })[0];
}

function connect(store, recovery = null) {
  const form = formFixture('event', { local: true });
  const g = form.globals;
  Object.assign(g, store.events, store.api, {
    liveCurrentUserId: 'owner', authUserId: 'owner', recovery,
    currentUser: { id: 'owner', name: 'Fixture host', avatar: '' },
    useRef: current => ({ current }), useState: initial => [initial],
  });
  for (const name of ['publicationAttempts', 'localEventAttempt']) g[name] = expression('event', name, g);
  for (const name of ['title', 'description', 'city', 'date', 'time', 'capacity', 'coverImageUrl', 'category', 'isLocalEventPending']) {
    g[name] = initialState(name, g);
  }
  if (!recovery) Object.assign(g, {
    title: 'Pending restart fixture', description: 'Synthetic local submission. Never sent to a server.',
    city: 'Erbil', date: '2099-12-12', time: '12:30',
  });
  g.startsAt = recovery?.event.startsAt ?? '2099-12-12T12:30:00.000Z';
  g.capacityValue = Number(g.capacity);
  g.hasValidCapacity = true;
  return form;
}

async function restart(store) {
  const fresh = store.fork();
  const recovery = await fresh.api.readLocalEventRecovery('owner');
  assert.ok(recovery, 'Pending submission must survive reconstruction of both source modules');
  const form = connect(fresh, recovery);
  assert.equal(form.globals.title, recovery.event.title);
  assert.equal(form.globals.date, recovery.dateInput);
  assert.equal(form.globals.time, recovery.timeInput);
  assert.equal(form.globals.publicationAttempts.current.get('local-event'), recovery.event.id.slice('local-event-'.length));
  assert.equal(expression('event', 'formLocked', form.globals), true);
  assert.equal(expression('event', 'eventSubmitLabel', form.globals), 'Check saved event');
  return { store: fresh, form, recovery };
}

async function pending(platform, commit) {
  const store = storageFixture(platform), form = connect(store);
  form.globals.prependLocalEvent = async event => {
    if (commit) await store.events.prependLocalEvent(event);
    throw Error('Synthetic interruption before the screen receives confirmation');
  };
  await form.save();
  assert.equal(form.globals.isLocalEventPending, true);
  assert.equal(navigations(form).length, 0);
  assert.ok(await store.api.readLocalEventRecovery('owner'));
  assert.equal((await store.events.fetchLocalEvents()).length, commit ? 1 : 0);
  return { store, form, submitted: clone(form.globals.localEventAttempt.current) };
}

async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}

async function main() {
  for (const platform of ['web', 'ios', 'android']) {
    await test(`${platform}: normal joined form/journal/store confirmation leaves one row and no recovery`, async () => {
      const store = storageFixture(platform), form = connect(store);
      await form.save();
      const fresh = store.fork(), rows = await fresh.events.fetchLocalEvents();
      assert.equal(rows.length, 1); assert.equal(eventWrites(store), 1);
      assert.equal(await fresh.api.readLocalEventRecovery('owner'), null);
      assert.equal(navigations(form).length, 1);
      assert.equal(navigations(form)[0][1].params.eventId, rows[0].id);
      if (platform !== 'web') {
        for (const raw of store.disk.values()) assert.ok(!raw.includes('Synthetic local submission'), 'Native adapter must not leave plaintext fixture data');
      }
    });
    await test(`${platform}: interruption before event commit restores locked form; explicit check unlocks without publishing`, async () => {
      const first = await pending(platform, false), next = await restart(first.store);
      const diskBeforeCheck = [...next.store.disk];
      await next.form.save();
      assert.equal(eventWrites(first.store) + eventWrites(next.store), 0);
      assert.equal(next.form.globals.isLocalEventPending, false);
      assert.equal(next.form.globals.localEventAttempt.current, undefined);
      assert.equal(navigations(next.form).length, 0);
      assert.equal(next.form.globals.title, first.submitted.title);
      assert.equal(await next.store.api.readLocalEventRecovery('owner'), null);
      assert.notDeepEqual([...next.store.disk], diskBeforeCheck, 'Only the recovery tombstone is expected to change');
      next.form.globals.description = 'Explicitly revised after the absent check';
      await next.form.save();
      const rows = await next.store.fork().events.fetchLocalEvents();
      assert.equal(rows.length, 1); assert.equal(rows[0].id, first.submitted.id);
      assert.equal(rows[0].description, 'Explicitly revised after the absent check');
      assert.equal(eventWrites(next.store), 1);
    });
    await test(`${platform}: interruption after event commit restores exact identity and checks without a second write`, async () => {
      const first = await pending(platform, true), next = await restart(first.store);
      assert.deepEqual(clone(next.recovery.event), first.submitted);
      await next.form.save();
      assert.equal(eventWrites(first.store), 1); assert.equal(eventWrites(next.store), 0);
      assert.deepEqual(clone(await next.store.events.fetchLocalEvents()), [first.submitted]);
      assert.equal(await next.store.fork().api.readLocalEventRecovery('owner'), null);
      assert.equal(navigations(next.form).length, 1);
      assert.equal(navigations(next.form)[0][1].params.eventId, first.submitted.id);
    });
    await test(`${platform}: cleanup write failure retains journal and saved row; reconstructed retry confirms only`, async () => {
      const store = storageFixture(platform), form = connect(store);
      store.state.beforeWrite = async (key, value) => {
        if (key.startsWith('kurdlove.event-recovery.v1.') && value.includes('"removed":true')) throw Error('Synthetic cleanup disk failure');
      };
      await form.save();
      assert.equal(form.globals.isLocalEventPending, true); assert.equal(navigations(form).length, 0);
      assert.equal((await store.events.fetchLocalEvents()).length, 1);
      const next = await restart(store);
      await next.form.save();
      assert.equal(eventWrites(store), 1); assert.equal(eventWrites(next.store), 0);
      assert.equal(await next.store.api.readLocalEventRecovery('owner'), null);
      assert.equal(navigations(next.form).length, 1);
    });
    await test(`${platform}: journal retention failure cannot reach event storage or exit`, async () => {
      const store = storageFixture(platform), form = connect(store);
      store.state.beforeWrite = async key => { if (key.startsWith('kurdlove.event-recovery.v1.')) throw Error('Synthetic journal disk failure'); };
      await form.save();
      assert.equal(eventWrites(store), 0); assert.equal(navigations(form).length, 0);
      assert.equal(form.globals.title, 'Pending restart fixture');
      assert.equal(await store.fork().api.readLocalEventRecovery('owner'), null);
      assert.equal((await store.fork().events.fetchLocalEvents()).length, 0);
    });
    await test(`${platform}: conflicting saved payload after restart is neither accepted nor overwritten`, async () => {
      const first = await pending(platform, false);
      const conflict = { ...first.submitted, title: 'Different saved event with same ID' };
      await first.store.events.prependLocalEvent(conflict);
      const next = await restart(first.store), diskBefore = [...next.store.disk];
      await next.form.save();
      assert.deepEqual([...next.store.disk], diskBefore);
      assert.equal(next.form.globals.isLocalEventPending, true);
      assert.equal(navigations(next.form).length, 0); assert.equal(eventWrites(next.store), 0);
      assert.deepEqual(clone(await next.store.events.fetchLocalEvents()), [conflict]);
    });
    await test(`${platform}: temporary read failure after reconstruction preserves bytes and allows confirmation retry`, async () => {
      const first = await pending(platform, true), next = await restart(first.store), diskBefore = [...next.store.disk];
      next.store.state.fail = 'read';
      await next.form.save();
      assert.equal(navigations(next.form).length, 0);
      assert.deepEqual([...next.store.disk], diskBefore);
      assert.equal(next.form.globals.isLocalEventPending, true);
      next.store.state.fail = null; await next.form.save();
      assert.equal(navigations(next.form).length, 1); assert.equal(eventWrites(next.store), 0);
    });
    await test(`${platform}: duplicate checks share one operation after reconstruction`, async () => {
      const first = await pending(platform, true), next = await restart(first.store);
      let release, reads = 0;
      const gate = new Promise(resolve => { release = resolve; });
      next.form.globals.fetchLocalEvent = async id => { reads++; await gate; return next.store.events.fetchLocalEvent(id); };
      const checking = next.form.save(); await tick(); await next.form.save();
      assert.equal(reads, 1); release(); await checking;
      assert.equal(navigations(next.form).length, 1); assert.equal(eventWrites(next.store), 0);
    });
    await test(`${platform}: account departure during recovered check leaves journal and suppresses late UI effects`, async () => {
      const first = await pending(platform, true), next = await restart(first.store), diskBefore = [...next.store.disk];
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      next.form.globals.fetchLocalEvent = async id => { await gate; return next.store.events.fetchLocalEvent(id); };
      const checking = next.form.save(); await tick(); next.form.stale();
      const effectsBeforeRelease = next.form.effects.length; release(); await checking;
      assert.equal(next.form.effects.length, effectsBeforeRelease);
      assert.deepEqual([...next.store.disk], diskBefore);
      assert.equal(navigations(next.form).length, 0);
      const final = await restart(next.store); await final.form.save();
      assert.equal(navigations(final.form).length, 1); assert.equal(eventWrites(final.store), 0);
    });
  }
  const failures = results.filter(row => row.status !== 'PASS');
  console.log(JSON.stringify({ status: failures.length ? 'FAIL' : 'PASS',
    scope: 'Actual source form callbacks plus recovery journal and event store, reconstructed modules sharing simulated disk/device secrets. Node AES-GCM. Not native runtime, image upload or hosted publication.',
    total: results.length, passed: results.length - failures.length, results }, null, 2));
  if (failures.length) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });

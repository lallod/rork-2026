const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createSnapshot, syncSnapshot } = require('./admin-plan-snapshot.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const source = fs.readFileSync('PLAN.md', 'utf8');
const lock = JSON.parse(fs.readFileSync('docs/plan-lock.json', 'utf8'));
const history = loadSource('apps/web/app/admin/launchHistory.ts').legacyPlanIds;
const launch = fs.readFileSync('apps/web/app/admin/LaunchCenter.tsx', 'utf8');
const results = [];
function check(name, test) { try { test(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); } }

check('Generated view has exactly the locked task IDs, version and three milestones', () => {
  const data = syncSnapshot(true);
  assert.deepEqual(data.tasks.map(task => task.id), lock.taskIds);
  assert.equal(data.version, lock.version);
  assert.deepEqual(data.milestones.map(item => item.id), ['M1', 'M2', 'M3']);
  assert.equal(data.milestoneAchieved, false);
  for (const task of data.tasks) assert.ok(task.title && task.owner && task.dependency && task.criteria && task.remainder && task.evidenceSummary);
  assert.ok(data.tasks.find(task => task.id === 'K00').criteria.includes('1.'));
  assert.equal(data.tasks.find(task => task.id === 'A01').dependency, 'K00.');
  assert.equal(data.tasks.find(task => task.id === 'A01').owner, 'Codex.');
});
check('Every task retains the exact registered status, remainder and evidence reference', () => {
  const data = createSnapshot(source, lock);
  for (const task of data.tasks) {
    const line = source.split('\n').find(line => line.startsWith(`| ${task.id} |`));
    const cells = line.split('|').map(cell => cell.trim());
    assert.equal(task.status, cells[2]); assert.equal(task.remainder, cells[4]);
    for (const evidence of task.evidence) assert.ok(cells[3].includes(`(${evidence.path})`));
  }
});
check('Changing remainder produces a different source fingerprint and derived value', () => {
  const before = createSnapshot(source, lock), task = before.tasks.find(task => task.id === 'C01');
  const changed = createSnapshot(source.replace(`| ${task.remainder} |`, '| Fixture remaining work |'), lock);
  assert.notEqual(before.sourceSha256, changed.sourceSha256);
  assert.equal(changed.tasks.find(task => task.id === 'C01').remainder, 'Fixture remaining work');
});
check('CRLF/LF sources give the same snapshot and stable fingerprint', () => {
  assert.deepEqual(createSnapshot(source.replace(/\r?\n/g, '\r\n'), lock), createSnapshot(source.replace(/\r\n/g, '\n'), lock));
});
check('Unknown, duplicate and missing task status rows are rejected', () => {
  const row = source.split('\n').find(line => line.startsWith('| C01 |'));
  for (const changed of [source.replace(row, row.replace('DELLEVERT', 'FAKE')), source.replace(row, row + '\n' + row), source.replace(row, '')]) {
    assert.throws(() => createSnapshot(changed, lock));
  }
});
check('Changed locked scope and invalid snapshot metadata are rejected', () => {
  assert.throws(() => createSnapshot(source.replace('### C01. Ett Launch Center', '### C01. Changed Launch Center'), lock));
  assert.throws(() => createSnapshot(source.replace(/"nextTask":"[^"]+"/, '"nextTask":"X99"'), lock));
  assert.throws(() => createSnapshot(source.replace('"asOf":', '"unexpectedPrivateField":"not-for-the-client","asOf":'), lock));
});
check('Every existing storage slug maps to known plan IDs without being renamed', () => {
  const slugs = [...launch.matchAll(/\{ slug: "([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(Object.keys(history).sort(), slugs.sort());
  for (const ids of Object.values(history)) assert.ok(ids.length && ids.every(id => lock.taskIds.includes(id)));
  assert.ok(launch.includes('kurdlove-admin-launch-center-v1'));
  assert.ok(launch.includes('.from("admin_launch_tasks")'));
});
check('No legacy readiness percentage, fabricated cron claim or silent payment deferral remains', () => {
  for (const stale of ['Public launch readiness', '03:17 UTC', 'daily server schedule are active', 'Keep payments disabled for v1', 'later paid-release cycle', 'Define products and commercial rules later']) assert.ok(!launch.includes(stale), stale);
  assert.ok(launch.includes('<LaunchPlanOverview'));
  assert.ok(launch.includes('Saved admin history and notes'));
});
check('Browser view does not turn source paths into unsafe links or raw HTML', () => {
  const component = fs.readFileSync('apps/web/app/admin/LaunchPlanOverview.tsx', 'utf8');
  assert.ok(!component.includes('dangerouslySetInnerHTML'));
  assert.ok(!component.includes('href={item.path}'));
  const data = syncSnapshot(true);
  assert.ok(!Object.hasOwn(data, 'notes'));
  assert.ok(!data.tasks.some(task => Object.hasOwn(task, 'notes')));
});

console.log(JSON.stringify({ scope: 'C01 plan projection and legacy binding; no live operations', passed: results.filter(r => r.status === 'PASS').length, failed: results.filter(r => r.status === 'FAIL').length, results }, null, 2));
process.exitCode = results.some(r => r.status === 'FAIL') ? 1 : 0;

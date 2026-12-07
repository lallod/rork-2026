const assert = require('node:assert/strict');
const d = require('./b01-export-sourceprocess144-20261112.cjs');
const { q, current } = d;

async function main() {
  assert.equal(q.read('native-proof.json').status, 'PASS_SELECTED_EXPORT_AFTER_SOURCE_PROCESS_DEATH');
  assert(q.read('cleanup.json').receiverRemoved);
  q.save('cleanup-ui-disposition.json', {
    at: new Date().toISOString(),
    initialCloseoutExitCode: 1,
    initialFailure: 'Expected native state did not arrive',
    observedScreen: 'Edit Profile',
    observedEvidence: 'ui/08-post-cleanup-observed.json',
    meaning: 'The native export boundary and receiver removal completed; initial post-cleanup navigation did not reach the expected data-access screen. No product cause is established.',
    nextAction: 'One ordinary warm navigation, not a repeated export, process kill or receiver test.',
  });
  await current.h.route('kurdlove://settings-detail?section=data');
  await current.p.waitFor(nodes => nodes.some(node => node.id === 'settings-detail-action-download-my-data' && node.enabled === 'true'));
  await q.snapshot('09-restored-data-access');
  q.save('restored-navigation.json', {
    at: new Date().toISOString(),
    restored: true,
    method: 'One ordinary warm navigation after observing Edit Profile',
    expectedActionEnabled: true,
    anotherExportCreated: false,
    appDataOrCacheCleared: false,
    evidence: 'ui/09-restored-data-access.json',
  });
  await d.finish();
}

main().catch(error => {
  console.error(error.message.replace(/content:\/\/[^\s"']+/g, '[private-uri]'));
  process.exitCode = 1;
});

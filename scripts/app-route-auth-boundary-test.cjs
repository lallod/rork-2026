const assert = require('node:assert/strict');
const { inspectAuthBoundary } = require('../rork-2026-main/expo/scripts/web-auth-boundary.cjs');

const origin = 'http://127.0.0.1:8295';
let cases = 0;
function check(requested, rendered, expectAuthGate, expected) {
  const result = inspectAuthBoundary({ requestedUrl: `${origin}${requested}`, renderedUrl: rendered.startsWith('https:') ? rendered : `${origin}${rendered}`, expectAuthGate });
  for (const [key, value] of Object.entries(expected)) assert.equal(result[key], value, `${requested} -> ${rendered}: ${key}`);
  cases += 1;
}

for (const route of ['/edit-profile', '/messages', '/chat?userId=fixture', '/settings', '/admin/users']) {
  check(route, route, true, { missingAuthGate: true, unexpectedOrigin: false });
  check(route, '/welcome', true, { missingAuthGate: false, welcomeGate: true });
  check(route, '/auth?mode=login', true, { missingAuthGate: false, authGate: true });
  check(route, '/welcome', false, { unexpectedAuthGate: true });
  check(route, '/auth', false, { unexpectedAuthGate: true });
  check(route, route, false, { unexpectedAuthGate: false, missingAuthGate: false });
}
check('/welcome', '/welcome', true, { missingAuthGate: false });
check('/auth?mode=recovery', '/auth?mode=recovery', true, { missingAuthGate: false });
check('/auth', '/auth', false, { unexpectedAuthGate: false });
check('/edit-profile', '/welcome/', true, { missingAuthGate: false });
check('/edit-profile', 'https://fixture.invalid/auth', true, { missingAuthGate: true, unexpectedOrigin: true });
check('/edit-profile', '/not-found', true, { missingAuthGate: true });
assert.throws(() => inspectAuthBoundary({ requestedUrl: 'invalid', renderedUrl: origin, expectAuthGate: true }));
console.log(`Route auth-boundary tests passed: ${cases} cases plus invalid-URL rejection. Protected content cannot pass a signed-out route scan.`);

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { evaluate, loadSource, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');

const app = 'rork-2026-main/expo/';
const helperPath = app + 'lib/profiles/currentProfileLoad.ts';
const results = [];
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const observe = promise => {
  const state = { status: 'pending' };
  promise.then(value => Object.assign(state, { status: 'resolved', value }), error => Object.assign(state, { status: 'rejected', error }));
  return state;
};

function clock() {
  let now = 0, nextId = 0;
  const timers = new Map();
  return {
    setTimeout(fn, delay) { const id = ++nextId; timers.set(id, { at: now + delay, fn }); return id; },
    clearTimeout(id) { timers.delete(id); },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...timers].filter(([, value]) => value.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        const [id, value] = next; now = value.at; timers.delete(id); value.fn();
      }
      now = end;
    },
    get pending() { return timers.size; },
  };
}

function fixture(fetchLiveCurrentUser) {
  const time = clock();
  const helper = fs.existsSync(helperPath) ? loadSource(helperPath, { globals: { Error, AbortController, setTimeout: time.setTimeout, clearTimeout: time.clearTimeout } }) : {};
  const { node, source } = variableInitializer(app + 'contexts/AppDataContext.tsx', 'liveCurrentUserQuery');
  const options = evaluate(`module.exports = ${node.getText(source)};`, 'current-profile-query.js', { globals: {
    ...helper, fetchLiveCurrentUser, shouldLoadLiveData: true,
    useQuery: value => value,
    queryKeys: loadSource(app + 'lib/api/queryKeys.ts').queryKeys,
  } });
  return { options, time, helper };
}

async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}

async function main() {
  await test('Profile editor account gate exposes current load errors without rendering another account form', async () => {
    const filename = app + 'app/edit-profile.tsx';
    const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const screen = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'EditProfileScreen');
    assert(screen, 'Actual editor wrapper required');
    const compiled = ts.transpileModule(screen.getText(source), {
      compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const cases = [
      { name: 'Missing private image', live: true, id: 'placeholder', failed: true, message: 'Could not resolve private profile photos', expectedError: true },
      { name: 'Profile deadline', live: true, id: 'placeholder', failed: true, message: 'Could not load profile', expectedError: true },
      { name: 'Loading current member', live: true, id: 'placeholder', failed: false, message: null, expectedError: false },
      { name: 'No authenticated member', live: false, id: 'other-member', failed: true, message: 'Previous error', expectedError: false },
      { name: 'Different member is never editable', live: true, id: 'other-member', failed: false, message: null, expectedError: false },
      { name: 'Current member editor', live: true, id: 'member-a', failed: false, message: null, editor: true },
    ];
    for (const c of cases) {
      const view = evaluate(compiled, 'EditProfileScreen.js', { globals: {
        React: { createElement: (type, props) => ({ type, props: props || {} }) },
        useAppData: () => ({ currentUser: { id: c.id }, isCurrentUserError: c.failed, errorMessage: c.message }),
        useAppAccess: () => ({ dataSourceMode: 'live', authUserId: 'member-a', hasLiveAuthSession: c.live }),
        LiveCurrentUserState: 'AccountGate', EditProfileForm: 'Editor',
      } }).default();
      assert.equal(view.type, c.editor ? 'Editor' : 'AccountGate', c.name);
      if (!c.editor) {
        assert.equal(Boolean(view.props.isError), c.expectedError, c.name + ': error must reach the existing Retry control');
        if (c.expectedError) assert.equal(view.props.errorMessage, c.message, c.name);
        if (!c.live) assert.equal(view.props.errorMessage ?? null, null, c.name);
        assert.equal(view.props.showBottomNav, false);
      } else assert.equal(view.props.key, 'live:member-a:true:member-a');
    }
  });

  await test('Actual current-profile query reaches an error when its dependency never settles', async () => {
    const f = fixture(() => new Promise(() => {}));
    const state = observe(f.options.queryFn({ signal: new AbortController().signal }));
    await flush(); f.time.advance(11_999); await flush();
    assert.equal(state.status, 'pending');
    f.time.advance(1); await flush();
    assert.equal(state.status, 'rejected', 'Current-profile query is still pending after its 12-second deadline');
    assert.equal(state.error.message, 'Could not load profile');
    assert.equal(f.time.pending, 0);
    assert.equal(f.options.retry, 1, 'Preserve the existing automatic retry count');
  });

  if (fs.existsSync(helperPath)) {
    await test('Deadline aborts the dependency before a fresh attempt starts', async () => {
      const signals = [];
      const f = fixture(signal => { signals.push(signal); return new Promise(() => {}); });
      const parent = new AbortController();
      const first = observe(f.options.queryFn({ signal: parent.signal }));
      await flush(); f.time.advance(12_000); await flush();
      assert.equal(first.status, 'rejected');
      assert.equal(signals[0]?.aborted, true, 'Timed-out dependency must be cancelled, not left running');
      assert.equal(parent.signal.aborted, false, 'The attempt must not cancel its query owner');
      const second = observe(f.options.queryFn({ signal: parent.signal }));
      await flush();
      assert.notStrictEqual(signals[0], signals[1]);
      assert.equal(signals[1].aborted, false);
      parent.abort(); await flush();
      assert.equal(signals[1].aborted, true); assert.equal(second.status, 'rejected');
      assert.equal(f.time.pending, 0);
    });

    await test('Caller cancellation reaches the dependency and preserves AbortError', async () => {
      let dependencySignal;
      const f = fixture(signal => { dependencySignal = signal; return new Promise(() => {}); });
      const parent = new AbortController(), state = observe(f.options.queryFn({ signal: parent.signal }));
      await flush(); parent.abort(); await flush();
      assert.equal(dependencySignal?.aborted, true);
      assert.equal(state.status, 'rejected'); assert.equal(state.error.name, 'AbortError');
      assert.equal(f.time.pending, 0);
    });

    await test('Settling an attempt also stops any remaining sibling work without replacing its result', async () => {
      for (const outcome of ['success', 'error', 'throw']) {
        const profile = { id: 'fixture' }, failure = new Error('Original failure');
        let dependencySignal;
        const f = fixture(signal => {
          dependencySignal = signal;
          if (outcome === 'throw') throw failure;
          return outcome === 'success' ? Promise.resolve(profile) : Promise.reject(failure);
        });
        const state = observe(f.options.queryFn({ signal: new AbortController().signal })); await flush();
        assert.equal(dependencySignal?.aborted, true);
        if (outcome === 'success') assert.strictEqual(state.value, profile);
        else assert.strictEqual(state.error, failure);
        assert.equal(f.time.pending, 0);
      }
    });

    await test('Success and original errors settle unchanged and release the deadline', async () => {
      const profile = { id: 'test-account' }, error = new Error('Not signed in');
      for (const load of [() => Promise.resolve(profile), () => Promise.reject(error), () => { throw error; }]) {
        const f = fixture(load), state = observe(f.options.queryFn({ signal: new AbortController().signal }));
        await flush();
        if (state.status === 'resolved') assert.strictEqual(state.value, profile);
        else { assert.equal(state.status, 'rejected'); assert.strictEqual(state.error, error); }
        assert.equal(f.time.pending, 0);
      }
    });

    await test('Cancellation before starting performs no read and creates no timer', async () => {
      let calls = 0;
      const controller = new AbortController(); controller.abort();
      const f = fixture(() => { calls++; return Promise.resolve({ id: 'old' }); });
      const state = observe(f.options.queryFn({ signal: controller.signal }));
      await flush();
      assert.equal(state.status, 'rejected'); assert.equal(state.error.name, 'AbortError');
      assert.equal(calls, 0); assert.equal(f.time.pending, 0);
    });

    await test('Cancellation during a read releases its timer and rejects late success', async () => {
      const pending = deferred(), controller = new AbortController();
      const f = fixture(() => pending.promise);
      const state = observe(f.options.queryFn({ signal: controller.signal }));
      await flush(); controller.abort(); await flush();
      assert.equal(state.status, 'rejected'); assert.equal(state.error.name, 'AbortError');
      assert.equal(f.time.pending, 0);
      pending.resolve({ id: 'old' }); await flush();
      assert.equal(state.status, 'rejected');
    });

    await test('Timed-out results and late rejections cannot replace a successful fresh attempt', async () => {
      for (const late of ['resolve', 'reject']) {
        const pending = deferred(); let calls = 0;
        const f = fixture(() => ++calls === 1 ? pending.promise : Promise.resolve({ id: 'fresh' }));
        const first = observe(f.options.queryFn({ signal: new AbortController().signal }));
        await flush(); f.time.advance(12_000); await flush();
        const second = observe(f.options.queryFn({ signal: new AbortController().signal }));
        await flush();
        pending[late](late === 'resolve' ? { id: 'old' } : new Error('Late failure')); await flush();
        assert.equal(first.status, 'rejected'); assert.equal(second.status, 'resolved');
        assert.equal(second.value.id, 'fresh'); assert.equal(calls, 2); assert.equal(f.time.pending, 0);
      }
    });

    await test('Abort listeners are removed after success, error, timeout and cancellation', async () => {
      for (const outcome of ['success', 'error', 'timeout', 'cancel']) {
        const listeners = new Set();
        const signal = { aborted: false, addEventListener(type, fn) { assert.equal(type, 'abort'); listeners.add(fn); }, removeEventListener(type, fn) { assert.equal(type, 'abort'); listeners.delete(fn); } };
        const f = fixture(() => outcome === 'success' ? Promise.resolve({ id: 'ok' }) : outcome === 'error' ? Promise.reject(new Error('Expected')) : new Promise(() => {}));
        const state = observe(f.options.queryFn({ signal })); await flush();
        if (outcome === 'timeout') f.time.advance(12_000);
        if (outcome === 'cancel') { signal.aborted = true; for (const listener of [...listeners]) listener(); }
        await flush(); assert.notEqual(state.status, 'pending'); assert.equal(listeners.size, 0); assert.equal(f.time.pending, 0);
      }
    });

    await test('Installed query engine exhausts its one retry, exposes the real Retry control, then recovers', async () => {
      const requireApp = createRequire(path.resolve(app + 'package.json'));
      const { QueryClient, QueryObserver } = requireApp('@tanstack/react-query');
      let ready = false, calls = 0;
      const f = fixture(() => { calls++; return ready ? Promise.resolve({ id: 'recovered' }) : new Promise(() => {}); });
      const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
      const observer = new QueryObserver(client, { ...f.options, retryDelay: 0 });
      const unsubscribe = observer.subscribe(() => {});
      try {
        await flush(); f.time.advance(12_000); await flush();
        await new Promise(resolve => setTimeout(resolve, 10));
        assert.equal(calls, 2);
        f.time.advance(12_000); await flush();
        const failed = observer.getCurrentResult();
        assert.equal(failed.isLoading, false); assert.equal(failed.isError, true);
        assert.equal(failed.error.message, 'Could not load profile');

        const source = fs.readFileSync(app + 'components/LiveCurrentUserState.tsx', 'utf8');
        const jsx = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
        const createElement = (type, props, ...children) => ({ type, props: props || {}, children });
        const view = evaluate(jsx, 'LiveCurrentUserState.js', { imports: {
          react: { default: { createElement }, useEffect: () => {} },
          'react-native': { View: 'View', StyleSheet: { create: value => value, hairlineWidth: 1 } },
          '@/components/LocalizedText': { LocalizedActivityIndicator: 'Spinner', LocalizedPressable: 'Pressable', LocalizedText: 'Text' },
          'expo-router': { router: { replace: () => { throw new Error('Timeout must not redirect a signed-in user'); } } },
          '@tanstack/react-query': { useQueryClient: () => client },
          '@/contexts/ThemeContext': { useTheme: () => ({ colors: {} }) },
          '@/components/AppBottomNav': { default: 'BottomNav' },
          '@/lib/api/queryKeys': loadSource(app + 'lib/api/queryKeys.ts'),
        } }).default;
        const tree = view({ isError: failed.isError, errorMessage: failed.error.message, showBottomNav: false });
        const nodes = [];
        const walk = node => { if (node && typeof node === 'object') { nodes.push(node); for (const child of node.children || []) walk(child); } };
        walk(tree);
        assert.equal(nodes.filter(node => node.type === 'Spinner').length, 0);
        const retry = nodes.find(node => node.props.testID === 'live-current-user-retry');
        assert.ok(retry, 'Existing Retry action must be available');
        ready = true; retry.props.onPress(); await flush();
        assert.equal(observer.getCurrentResult().data.id, 'recovered');
        assert.equal(observer.getCurrentResult().isError, false); assert.equal(calls, 3); assert.equal(f.time.pending, 0);
      } finally { unsubscribe(); observer.destroy(); client.clear(); }
    });

    await test('Installed query cancellation cannot publish the old account result into the cache', async () => {
      const requireApp = createRequire(path.resolve(app + 'package.json'));
      const { QueryClient } = requireApp('@tanstack/react-query');
      const pending = deferred(), f = fixture(() => pending.promise);
      const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
      try {
        const state = observe(client.fetchQuery(f.options)); await flush();
        await client.cancelQueries({ queryKey: f.options.queryKey }); await flush();
        pending.resolve({ id: 'old-account' }); await flush();
        assert.equal(state.status, 'rejected');
        assert.equal(client.getQueryData(f.options.queryKey), undefined); assert.equal(f.time.pending, 0);
      } finally { client.clear(); }
    });
  }

  const failed = results.filter(row => row.status === 'FAIL').length;
  const report = { check: 'current-profile-load', scope: 'Actual query/helper and Retry control source; installed query engine; controlled deadline clock; no browser, native, network or live data', passed: results.length - failed, failed, results };
  const output = process.argv.indexOf('--output');
  if (output !== -1) { const filename = path.resolve(process.argv[output + 1]); fs.mkdirSync(path.dirname(filename), { recursive: true }); fs.writeFileSync(filename, JSON.stringify(report, null, 2) + '\n'); }
  console.log(JSON.stringify(report, null, 2)); process.exitCode = failed ? 1 : 0;
}
main().catch(error => { console.error(error); process.exitCode = 1; });

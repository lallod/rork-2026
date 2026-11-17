import { getPackagedTranslationSource, LOCAL_SOURCE_MEMORY_BYTES } from './source-host.mjs';

const check = (value, label) => { if (!value) throw new Error(label); };
const cases = JSON.parse(Deno.args[0]);
const document = text => ({ id: '00000000-0000-4000-8000-000000000001', kind: 'post', field: 'body', text, fields: { body: text } });
let networkCalls = 0, workerCalls = 0, logCalls = 0;
globalThis.fetch = () => { networkCalls++; throw new Error('NO_NETWORK'); };
globalThis.Worker = class { constructor() { workerCalls++; throw new Error('NO_WORKERS'); } };
const realLog = console.log;
console.log = console.error = console.warn = () => { logCalls++; };
const permissions = {};
const environment = { window: typeof globalThis.window, document: typeof globalThis.document,
  process: typeof globalThis.process, importScripts: typeof globalThis.importScripts };
check(environment.window === 'object' && environment.document === 'undefined', 'DENO_WINDOW_WITHOUT_DOM');
for (const name of ['read', 'write', 'net', 'env', 'run', 'ffi', 'sys']) {
  permissions[name] = (await Deno.permissions.query({ name })).state;
  check(permissions[name] !== 'granted', 'UNEXPECTED_PERMISSION_' + name);
}
let fileDenied = false;
try { await Deno.readTextFile(new URL('./NOTICE.txt', import.meta.url)); }
catch (error) { fileDenied = error instanceof Deno.errors.PermissionDenied; }
check(fileDenied, 'RUNTIME_FILE_ACCESS_WAS_NOT_DENIED');

const memories = [], limits = [], OriginalMemory = WebAssembly.Memory;
WebAssembly.Memory = class extends OriginalMemory {
  constructor(options) { super(options); memories.push(this); limits.push(options); }
};
const host = getPackagedTranslationSource();
check(host === getPackagedTranslationSource(), 'ONE_HOST_PER_MODULE');
check(host.getState() === 'idle' && host.resolve(document(cases.en)) === null, 'NO_IMPLICIT_START');
const started = performance.now(), first = host.initialize();
check(first === host.initialize(), 'SINGLE_FLIGHT');
check(await first, 'STARTUP_FAILED');
const startupMs = performance.now() - started;
check(host.getState() === 'ready', 'READY_STATE');
check(memories.length === 1 && limits[0].maximum * 65536 === LOCAL_SOURCE_MEMORY_BYTES, 'PINNED_MEMORY_LIMIT');
let memoryLimitEnforced = false;
try { memories[0].grow(limits[0].maximum - memories[0].buffer.byteLength / 65536 + 1); }
catch (error) { memoryLimitEnforced = error instanceof RangeError; }
check(memoryLimitEnforced, 'WASM_MEMORY_LIMIT_NOT_ENFORCED');

const samples = [], latencies = [];
for (const [language, text] of Object.entries(cases)) {
  for (let index = 0; index < 30; index++) {
    const before = performance.now(), result = host.resolve(document(text));
    latencies.push(performance.now() - before);
    check(result?.source === language, 'WRONG_LANGUAGE_' + language);
    check(Object.isFrozen(result) && Object.isFrozen(result.preserve), 'MUTABLE_RESULT');
  }
  samples.push(language);
}
check(host.resolve(document('Hello')) === null, 'SHORT_TEXT_ACCEPTED');
check(host.resolve(document(cases.en + ' ' + cases.ckb)) === null, 'MIXED_TEXT_ACCEPTED');
const protectedText = cases.en + ' Ari https://example.invalid/meet/12 @Ari #Newroz 12:30';
const protectedResult = host.resolve({ ...document(protectedText), knownLiterals: ['Ari'] });
check(protectedResult?.preserve.includes('Ari') && protectedResult.preserve.includes('https://example.invalid/meet/12'), 'PROTECTED_LITERALS');
const aborted = new AbortController(); aborted.abort();
check(host.resolve(document(cases.en), [], aborted.signal) === null, 'ABORTED_RESOLVE');
check(await host.initialize() && memories.length === 1, 'NO_SECOND_ENGINE');
host.dispose(); host.dispose();
check(host.getState() === 'disposed' && !await host.initialize() && host.resolve(document(cases.en)) === null, 'DISPOSE_FAIL_CLOSED');
check(networkCalls === 0 && workerCalls === 0 && logCalls === 0, 'UNEXPECTED_SIDE_EFFECT');
realLog(JSON.stringify({ status: 'LOCAL_DENO_SOURCE_PACKAGE_PASS', deno: Deno.version, permissions, environment,
  runtimeFileAccessDenied: fileDenied, startupMs, resolveMaxMs: Math.max(...latencies), predictions: latencies.length,
  samples, wasmMemoryBytes: memories[0].buffer.byteLength, wasmMemoryCeilingBytes: LOCAL_SOURCE_MEMORY_BYTES,
  memoryLimitEnforced, memoryUsage: Deno.memoryUsage(), networkCalls, workerCalls, logCalls,
  disposed: true, serverBoundNamesChecked: true, hostedSupabaseAcceptance: false }));

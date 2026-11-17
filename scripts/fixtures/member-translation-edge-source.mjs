import { getPackagedTranslationSource, LOCAL_SOURCE_MEMORY_BYTES } from '../package/source-host.mjs';
import cases from '../cases.json' with { type: 'json' };

const check = (value, label) => { if (!value) throw new Error(label); };
const document = text => ({ id: '00000000-0000-4000-8000-000000000001', kind: 'post',
  field: 'body', text, fields: { body: text } });
const memories = [], descriptors = [], OriginalMemory = WebAssembly.Memory;
WebAssembly.Memory = class extends OriginalMemory {
  constructor(options) { super(options); memories.push(this); descriptors.push(options); }
};
const host = getPackagedTranslationSource();
let invocations = 0, networkCalls = 0;
globalThis.fetch = () => { networkCalls++; throw new Error('NO_NETWORK'); };

Deno.serve(async () => {
  const before = host.getState(), started = performance.now();
  check(await host.initialize(), 'SOURCE_STARTUP_FAILED');
  const initializationMs = performance.now() - started;
  const predictions = [];
  for (const [expected, text] of Object.entries(cases)) {
    const start = performance.now(), result = host.resolve(document(text));
    check(result?.source === expected, 'SOURCE_LANGUAGE_' + expected);
    predictions.push({ expected, actual: result.source, ms: performance.now() - start });
  }
  check(host.resolve(document('Hello')) === null, 'SHORT_TEXT_MUST_STAY_ORIGINAL');
  check(memories.length === 1 && descriptors[0].maximum * 65536 === LOCAL_SOURCE_MEMORY_BYTES,
    'SOURCE_MEMORY_CEILING');
  check(networkCalls === 0, 'UNEXPECTED_NETWORK');
  return Response.json({ before, state: host.getState(), invocations: ++invocations,
    initializationMs, predictions, networkCalls, memories: memories.length,
    wasmMemoryBytes: memories[0].buffer.byteLength, wasmMemoryCeilingBytes: LOCAL_SOURCE_MEMORY_BYTES,
    deno: Deno.version, workerApi: typeof globalThis.Worker });
});

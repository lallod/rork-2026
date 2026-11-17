const { loadSource } = require('./isolated-source-test.cjs');

function exportCacheFixture(os = 'ios') {
  const state = {
    now: Date.parse('2026-09-11T12:00:00Z'), files: [], extraItems: [], listeners: new Set(),
    timers: new Map(), nextId: 0, deleteFailures: new Set(), listFailure: false, writeFailure: false,
    createFailure: false, metadataFailure: false, listCalls: 0, partialWriteFailure: null,
  };
  const cache = { uri: 'file:///fixture-cache/', list() {
    state.listCalls += 1;
    if (state.listFailure) throw new Error('fixture cache unavailable');
    return [...state.files.filter((file) => file.exists), ...state.extraItems];
  } };
  class FakeFile {
    constructor(...segments) {
      this.uri = segments.map((part) => (part.uri ?? part).replace(/\/$/, '')).join('/');
      this.exists = false;
      this.created = state.now;
      this.modified = state.now;
    }
    get name() { return this.uri.slice(this.uri.lastIndexOf('/') + 1); }
    get creationTime() { return this.created; }
    get lastModified() { if (state.metadataFailure) throw new Error('fixture metadata unavailable'); return this.modified; }
    create() {
      if (state.createFailure || this.exists) throw new Error('fixture create failed');
      this.exists = true;
      state.files.push(this);
    }
    write(value) {
      if (state.writeFailure) throw new Error('fixture write failed');
      if (state.partialWriteFailure) {
        const failure = state.partialWriteFailure;
        const prefix = Buffer.from(value, 'utf8').subarray(0, failure.bytes);
        this.value = prefix.toString('utf8');
        this.partialWriteBytes = prefix.length;
        this.modified = state.now;
        if (failure.lockCleanup) state.deleteFailures.add(this.uri);
        throw Object.assign(new Error(`${failure.code}: fixture partial write at ${this.uri}`), { code: failure.code });
      }
      this.value = value;
      this.modified = state.now;
    }
    delete() {
      if (state.deleteFailures.has(this.uri)) throw new Error('fixture file locked');
      this.exists = false;
    }
  }
  const AppState = {
    currentState: 'active',
    addEventListener(_name, callback) { state.listeners.add(callback); return { remove() { state.listeners.delete(callback); } }; },
  };
  const imports = {
    'expo-file-system': { File: FakeFile, Paths: { cache } },
    'expo-crypto': { randomUUID: () => `00000000-0000-4000-8000-${String(++state.nextId).padStart(12, '0')}` },
    'react-native': { Platform: { OS: os }, AppState },
  };
  const globals = {
    Date: class extends Date { static now() { return state.now; } },
    setInterval(callback) { const id = ++state.nextId; state.timers.set(id, callback); return id; },
    clearInterval(id) { state.timers.delete(id); },
  };
  const load = () => loadSource('rork-2026-main/expo/lib/privacy/personalDataExportCache.ts', { imports, globals });
  return {
    state, imports, api: load(), reload: load,
    seed(name, options = {}) {
      const file = new FakeFile(options.parent ?? cache, name);
      file.create();
      file.created = options.time === undefined ? state.now : options.time;
      file.modified = options.time === undefined ? state.now : options.time;
      return file;
    },
    appState(value) {
      AppState.currentState = value;
      for (const callback of state.listeners) callback(value);
    },
    tick() { for (const callback of state.timers.values()) callback(); },
  };
}

module.exports = { exportCacheFixture };

const crypto = require('node:crypto');
const { loadSource } = require('./isolated-source-test.cjs');
const root = 'rork-2026-main/expo/lib/events/';

function sharedLocks() { return { dirs: new Set(['file:///documents/']), files: new Map(), held: new Set(), log: [] }; }
function lockFixture(platform = 'ios', shared = sharedLocks(), hooks = {}) {
  const join = (...parts) => parts.map(part => typeof part === 'string' ? part : part.uri).join('/').replace(/(?<!:)\/{2,}/g, '/').replace(/^file:\//, 'file:///');
  class Directory {
    constructor(...parts) { this.uri = join(...parts).replace(/\/?$/, '/'); }
    create(options = {}) {
      shared.log.push(['mkdir', this.uri, options]); hooks.beforeCreate?.(this.uri, options);
      if (shared.dirs.has(this.uri)) { if (options.idempotent) return; throw Error('exists'); }
      if (!options.intermediates && !shared.dirs.has(this.uri.slice(0, -1).replace(/[^/]+$/, ''))) throw Error('parent missing');
      shared.dirs.add(this.uri); hooks.afterCreate?.(this.uri, options);
    }
    info() { return hooks.directoryInfo?.(this.uri) ?? { uri: platform === 'android' ? this.uri.replace(/\/$/, '') : this.uri, exists: shared.dirs.has(this.uri) }; }
    list() {
      if (hooks.listError) throw Error('list denied');
      const direct = uri => uri.startsWith(this.uri) && !uri.slice(this.uri.length).replace(/\/$/, '').includes('/');
      return [...shared.files.keys()].filter(direct).map(uri => new File(uri)).concat([...shared.dirs].filter(uri => uri !== this.uri && direct(uri)).map(uri => new Directory(uri)));
    }
    delete() {
      hooks.beforeDelete?.(this.uri);
      if (hooks.deleteError) throw Error('delete denied');
      shared.log.push(['delete', this.uri]);
      for (const uri of shared.files.keys()) if (uri.startsWith(this.uri)) shared.files.delete(uri);
      for (const uri of shared.dirs) if (uri.startsWith(this.uri)) shared.dirs.delete(uri);
      hooks.afterDelete?.(this.uri);
    }
  }
  class File {
    constructor(...parts) { this.uri = join(...parts); }
    create() { if (hooks.markerError) throw Error('marker denied'); shared.files.set(this.uri, ''); hooks.afterMarker?.(this.uri); }
    info() { return hooks.markerInfo?.(this.uri) ?? { uri: this.uri, exists: shared.files.has(this.uri) }; }
    get size() { return shared.files.get(this.uri)?.length ?? 0; }
  }
  const navigator = hooks.noLocks ? {} : { locks: { async request(key, options, callback) {
    shared.log.push(['web-lock', key, options]);
    if (shared.held.has(key)) return callback(null);
    shared.held.add(key);
    try { return await callback({ name: key }); } finally { shared.held.delete(key); }
  } } };
  const api = loadSource(root + `localEventStorageLock${platform === 'web' ? '' : '.native'}.ts`, { imports: {
    './storageProcessGuard': { assertStorageProcessReady() { hooks.assertProcessReady?.(); } },
    'expo-file-system': { Directory, File, Paths: { document: 'file:///documents/' } },
    'expo-crypto': { CryptoDigestAlgorithm: { SHA256: 'SHA256' }, randomUUID: () => crypto.randomUUID(),
      digestStringAsync: async (_, key) => { await hooks.beforeHash?.(key); return hooks.hash ?? crypto.createHash('sha256').update(key).digest('hex'); } },
  }, globals: { navigator: hooks.noNavigator ? undefined : navigator } });
  return { api, shared, hooks, Directory, File };
}
module.exports = { lockFixture, sharedLocks };

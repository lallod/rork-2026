const { loadSource } = require('./isolated-source-test.cjs');

function mediaActivityFixture(platform = 'ios') {
  const listeners = new Map();
  const state = { time: 0, current: true };
  const AppState = { currentState: 'active', addEventListener(name, handler) {
    const set = listeners.get(name) ?? new Set(); listeners.set(name, set); set.add(handler);
    return { remove: () => set.delete(handler) };
  } };
  const api = loadSource('rork-2026-main/expo/lib/media/mediaActivity.ts', {
    imports: { 'react-native': { AppState, Platform: { OS: platform } } },
    globals: { setTimeout, clearTimeout, Date: { now: () => state.time } },
  });
  return { api, state, AppState,
    emit(name, value) { if (name === 'change') AppState.currentState = value;
      for (const handler of [...(listeners.get(name) ?? [])]) handler(value); },
    listenerCount: () => [...listeners.values()].reduce((n, set) => n + set.size, 0),
  };
}
module.exports = { mediaActivityFixture };

const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const cwd = path.join(root, 'tmp', `api-smoke-isolated-message-${randomUUID()}`);
fs.mkdirSync(cwd, { recursive: true });
const env = {};
for (const key of ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'HOME']) if (process.env[key]) env[key] = process.env[key];
Object.assign(env, { NODE_ENV: 'test', DATABASE_URL: '', SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '',
  EXPO_PUSH_DELIVERY_ENABLED: 'false', MEDIA_STORAGE_PROVIDER: 'local', JWT_SECRET: 'isolated-message-test-only-not-a-production-secret', CORS_ORIGIN: 'http://127.0.0.1' });
const cli = require.resolve('tsx/cli', { paths: [path.join(root, 'apps/api')] });
for (const [script, phase] of [['message-read-smoke.ts', ''], ['message-send-smoke.ts', 'initial'], ['message-send-smoke.ts', 'replay']]) {
  const result = spawnSync(process.execPath, [cli, path.join(root, 'apps/api/src', script)], { cwd,
    env: { ...env, MESSAGE_SEND_SMOKE_PHASE: phase }, encoding: 'utf8', timeout: 60000, windowsHide: true });
  process.stdout.write(result.stdout || ''); process.stderr.write(result.stderr || '');
  if (result.error) console.error(result.error);
  if (result.status !== 0) { process.exitCode = 1; break; }
}

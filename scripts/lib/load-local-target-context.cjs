const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_KEYS = [
  'SUPABASE_TARGET_PROJECT_REF',
  'SUPABASE_TARGET_DB_HOST',
  'SYNTHETIC_PHOTO_POOL_BASE_URL',
];

function loadLocalTargetContext(options = {}) {
  const root = options.root ?? process.cwd();
  const envPath = options.envPath ?? path.join(root, '.env.local');
  const allowedKeys = new Set(options.allowedKeys ?? DEFAULT_KEYS);
  if (!fs.existsSync(envPath)) return {};

  const loaded = {};
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u.exec(line);
    if (!match || !allowedKeys.has(match[1]) || process.env[match[1]]) continue;

    let value = match[2].trim();
    if (
      value.length >= 2
      && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }

    process.env[match[1]] = value;
    loaded[match[1]] = value;
  }

  return loaded;
}

module.exports = { loadLocalTargetContext };

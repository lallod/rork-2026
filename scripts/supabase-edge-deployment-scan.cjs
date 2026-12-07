const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');
const { assessInventory } = require('./lib/edge-deployment-inventory.cjs');

const root = path.resolve(__dirname, '..');
loadLocalTargetContext({ root });

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) {
  throw new Error('SUPABASE_TARGET_PROJECT_REF is missing or invalid');
}

const functionsRoot = path.join(root, 'supabase', 'functions');
const localFunctions = fs.readdirSync(functionsRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_'))
  .map((entry) => entry.name)
  .sort();

function main() {
  // Gateway/OPTIONS responses do not prove that a function has been deployed.
  const executable = process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : 'supabase';
  const args = process.platform === 'win32'
    ? ['/d', '/s', '/c', `supabase functions list --project-ref ${projectRef} --output json`]
    : ['functions', 'list', '--project-ref', projectRef, '--output', 'json'];
  const output = execFileSync(executable, args, {
    encoding: 'utf8', timeout: 60_000, maxBuffer: 5 * 1024 * 1024, windowsHide: true,
  });
  const inventory = assessInventory(localFunctions, JSON.parse(output));
  console.log(JSON.stringify({ projectRef, source: 'Supabase CLI function inventory', runtimeBehaviorVerified: false, ...inventory }));
  if (!inventory.ok) process.exitCode = 1;
}

try { main(); }
catch (error) { console.error(`Function inventory could not be verified: ${error.message}`); process.exitCode = 1; }

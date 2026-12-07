const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { validatePlan, lockedScope } = require('./single-plan-check.cjs');

const root = path.resolve(__dirname, '..');
const output = 'apps/web/app/admin/launch-status.generated.json';
const clean = value => value.replace(/\*\*|`/g, '').trim();

function createSnapshot(content, lock) {
  const text = content.replace(/\r\n/g, '\n');
  const errors = validatePlan({ content: text, lock });
  if (errors.length) throw new Error(errors.join('\n'));
  const metadata = JSON.parse(text.match(/<!-- ADMIN-SNAPSHOT\s*\n([\s\S]*?)\n-->/)?.[1] || 'null');
  const metadataFields = ['asOf', 'milestone', 'milestoneAchieved', 'nextTask', 'environment', 'candidate'];
  if (!metadata || Object.keys(metadata).some(key => !metadataFields.includes(key))
    || !/^\d{4}-\d{2}-\d{2}$/.test(metadata.asOf) || !['M1', 'M2', 'M3'].includes(metadata.milestone)
    || typeof metadata.milestoneAchieved !== 'boolean' || !lock.taskIds.includes(metadata.nextTask)
    || !['environment', 'candidate'].every(key => typeof metadata[key] === 'string' && metadata[key].length > 0 && metadata[key].length <= 240)) throw new Error('Invalid admin snapshot metadata in PLAN.md');
  const scope = lockedScope(text);
  const definitions = new Map([...scope.matchAll(/^### ([A-Z]\d{2})\. (.+)\n([\s\S]*?)(?=^### |$(?![\s\S]))/gm)]
    .map(match => [match[1], { title: match[2], body: match[3] }]));
  const tasks = [...text.slice(0, text.indexOf('<!-- LOCKED-SCOPE:START -->')).matchAll(/^\| ([A-Z]\d{2}) \| ([^|]+) \| ([^|]*) \| ([^|]*) \|$/gm)].map(match => {
    const definition = definitions.get(match[1]);
    if (!definition) throw new Error(`Missing task definition ${match[1]}`);
    const field = name => clean(definition.body.match(new RegExp(`\\*\\*${name}:\\*\\*[^\\S\\n]*([^\\n]*?)(?=\\s*\\*\\*|\\n|$)`))?.[1] || 'Se ferdigkrav');
    const criteriaText = match[1] === 'K00' ? definition.body.split('**M1:')[0]
      : definition.body.match(/\*\*(?:Ferdig\/bevis|Bevis):\*\*\s*([\s\S]*?)(?=\n\n|$)/)?.[1];
    if (!criteriaText) throw new Error(`Missing acceptance criteria ${match[1]}`);
    const criteria = clean(criteriaText);
    return {
      id: match[1], title: definition.title, status: match[2].trim(), remainder: match[4].trim(),
      owner: field('Ansvar') === 'Se ferdigkrav' ? (/^H/.test(match[1]) ? 'Eier med teknisk bistand' : 'Codex og eier, etter ferdigkrav') : field('Ansvar'),
      dependency: field('Avhengighet'), criteria,
      evidence: [...match[3].matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)].map(link => ({ label: link[1], path: link[2] })),
      evidenceSummary: match[3].replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim(),
    };
  });
  const milestones = ['M1', 'M2', 'M3'].map(id => {
    const value = scope.match(new RegExp(`\\*\\*${id}: ([^*]+)\\*\\*([\\s\\S]*?)(?=\\n\\n|$)`));
    if (!value) throw new Error(`Missing milestone ${id}`);
    return { id, title: value[1].replace(/\.$/, ''), criteria: clean(value[2]).replace(/\n/g, ' ') };
  });
  return { source: 'PLAN.md', version: lock.version, ...metadata, sourceSha256: crypto.createHash('sha256').update(text).digest('hex'), tasks, milestones };
}

function syncSnapshot(check = false) {
  const snapshot = createSnapshot(fs.readFileSync(path.join(root, 'PLAN.md'), 'utf8'), JSON.parse(fs.readFileSync(path.join(root, 'docs/plan-lock.json'), 'utf8')));
  const serialized = JSON.stringify(snapshot, null, 2) + '\n';
  const target = path.join(root, output);
  if (check) {
    if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n') !== serialized) throw new Error('Admin snapshot is stale. Run node scripts/admin-plan-snapshot.cjs');
  } else if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n') !== serialized) {
    fs.writeFileSync(target, serialized);
  }
  return snapshot;
}

if (require.main === module) {
  try { const data = syncSnapshot(process.argv.includes('--check')); console.log(`Admin snapshot matches PLAN.md v${data.version}: ${data.tasks.length} tasks, ${data.milestone}, as of ${data.asOf}.`); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { createSnapshot, syncSnapshot };

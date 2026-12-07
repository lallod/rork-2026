const { TextDecoder } = require('node:util');
const { verifyBundle, parseStorageCopy, verifyMetadata, hash } = require('./storage-backup.cjs');

const PROJECT = 'jajzwkfwuoxkvisvznet';
const MAX_ARCHIVE = 80 * 1024 * 1024;
const fail = code => { const error = new Error(code); error.code = code; throw error; };
const requireValue = (condition, code) => { if (!condition) fail(code); };
const text = bytes => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
const identifier = String.raw`(?:[a-z_][a-z0-9_$]*|"(?:[^"\r\n]|"")+")`;
const copyHeader = new RegExp(`^COPY (${identifier})\\.(${identifier}) \\((.+)\\) FROM stdin;$`);
const unquote = value => value.startsWith('"') ? value.slice(1, -1).replaceAll('""', '"') : value;
const quoteIdentifier = value => '"' + value.replaceAll('"', '""') + '"';

// Only pg_restore --data-only text is accepted. SQL outside its known output
// grammar is rejected; COPY payload is never treated as SQL or executed here.
function dataManifest(bytes) {
  requireValue(Buffer.isBuffer(bytes) && bytes.length <= MAX_ARCHIVE, 'DATA_DUMP_SIZE_INVALID');
  const sections = [], sequences = [];
  let current = null;
  for (const line of text(bytes).split(/\r?\n/)) {
    if (current) {
      if (line === '\\.') {
        current.rows.sort();
        sections.push({ key: current.key, header: current.header, count: current.rows.length,
          sha256: hash(JSON.stringify(current.rows)) });
        current = null;
      } else {
        requireValue(line.split('\t').length === current.columns, 'DATA_ROW_INVALID');
        current.rows.push(line);
      }
      continue;
    }
    const match = copyHeader.exec(line);
    if (match) {
      const columns = new RegExp(`^${identifier}(?:, ${identifier})*$`);
      requireValue(columns.test(match[3]), 'DATA_COLUMNS_INVALID');
      const columnNames = match[3].match(new RegExp(identifier, 'g')).map(unquote);
      requireValue(new Set(columnNames).size === columnNames.length, 'DATA_COLUMNS_INVALID');
      current = { key: JSON.stringify([unquote(match[1]), unquote(match[2])]), header: line, columns: columnNames.length, rows: [] };
    } else if (/^SELECT pg_catalog\.setval\('(?:[^']|'')+', -?\d+, (?:true|false)\);$/.test(line)) {
      sequences.push(line);
    } else if (!line || line.startsWith('--') || /^SET [a-z_]+ = [^\r\n]+;$/.test(line)
      || line === "SELECT pg_catalog.set_config('search_path', '', false);"
      || /^\\(?:un)?restrict [A-Za-z0-9]+$/.test(line)) {
      continue;
    } else fail('DATA_DUMP_UNSUPPORTED_SECTION');
  }
  requireValue(current === null, 'DATA_DUMP_INCOMPLETE');
  requireValue(new Set(sections.map(section => section.key)).size === sections.length, 'DATA_DUPLICATE_TABLE');
  requireValue(new Set(sequences).size === sequences.length, 'DATA_DUPLICATE_SEQUENCE');
  sections.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  sequences.sort();
  return { sections, sequences };
}

function compareData(source, restored) {
  const expected = dataManifest(source), actual = dataManifest(restored);
  requireValue(expected.sections.length > 0, 'DATA_TABLES_MISSING');
  requireValue(JSON.stringify(expected) === JSON.stringify(actual), 'RESTORED_DATA_MISMATCH');
  return { tables: expected.sections.length,
    rows: expected.sections.reduce((sum, section) => sum + section.count, 0), sequences: expected.sequences.length };
}

function normalizedInventory(rows) {
  requireValue(Array.isArray(rows) && rows.length > 0 && rows.length <= 10000, 'INVENTORY_INVALID');
  const items = rows.map(row => {
    requireValue(row && ['schema', 'name', 'owner'].every(key => typeof row[key] === 'string'
      && row[key].length > 0 && Buffer.byteLength(row[key]) <= 63 && !/[\u0000-\u001f\u007f]/.test(row[key]))
      && ['r', 'p', 'S'].includes(row.kind) && typeof row.rls === 'boolean'
      && typeof row.force_rls === 'boolean', 'INVENTORY_ENTRY_INVALID');
    return { schema: row.schema, name: row.name, kind: row.kind, owner: row.owner, rls: row.rls, force_rls: row.force_rls };
  });
  const key = row => JSON.stringify([row.schema, row.name]);
  requireValue(new Set(items.map(key)).size === items.length, 'INVENTORY_DUPLICATE');
  return items.sort((a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
}

function compareInventory(source, restored) {
  const expected = normalizedInventory(source), actual = normalizedInventory(restored);
  requireValue(JSON.stringify(expected) === JSON.stringify(actual), 'RESTORED_OWNERSHIP_OR_RLS_MISMATCH');
  return expected.length;
}

function validatePair(database, storage, now = Date.now()) {
  const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
  requireValue(database?.format === 'kurdlove-logical-backup-v1'
    && database.projectRef === PROJECT && new RegExp(`^${PROJECT}-${uuid}$`).test(database.backupId), 'DATABASE_BINDING_INVALID');
  requireValue(storage?.projectRef === PROJECT && new RegExp(`^${PROJECT}-storage-${uuid}$`).test(storage.storageBackupId), 'STORAGE_BINDING_INVALID');
  const captured = typeof database.capturedAt === 'string' ? Date.parse(database.capturedAt) : NaN;
  requireValue(Number.isFinite(now) && Number.isFinite(captured) && captured <= now
    && storage.databaseCapturedAt === database.capturedAt, 'CAPTURE_BINDING_INVALID');
  requireValue(Number.isInteger(database.serverVersion) && database.serverVersion >= 170000
    && database.serverVersion < 180000, 'DATABASE_VERSION_UNSUPPORTED');
  requireValue(database.counts?.jobs === 0 && Number.isSafeInteger(database.counts.storage_objects)
    && database.counts.storage_objects >= 0, 'DATABASE_COUNTS_INVALID');
  normalizedInventory(database.inventory);
  requireValue(Array.isArray(database.extensions) && database.extensions.length > 0
    && database.extensions.every(extension => extension && typeof extension.extname === 'string'
      && typeof extension.extversion === 'string')
    && new Set(database.extensions.map(extension => extension.extname)).size === database.extensions.length, 'EXTENSIONS_INVALID');
  requireValue(typeof database.rolesWithoutPasswords === 'string' && database.rolesWithoutPasswords.length > 0
    && Buffer.byteLength(database.rolesWithoutPasswords) < 1024 * 1024
    && !/\bPASSWORD\s+'/i.test(database.rolesWithoutPasswords), 'ROLE_EXPORT_INVALID');
  requireValue(typeof database.archiveBase64 === 'string' && database.archiveBase64.length <= Math.ceil(MAX_ARCHIVE / 3) * 4,
    'ARCHIVE_SIZE_INVALID');
  for (const section of [storage.objects, storage.buckets]) {
    requireValue(section && Array.isArray(section.rows) && section.rows.every(row => row && typeof row.id === 'string' && row.id)
      && new Set(section.rows.map(row => row.id)).size === section.rows.length, 'STORAGE_INVENTORY_INVALID');
  }
  const archive = Buffer.from(database.archiveBase64, 'base64');
  try {
    requireValue(archive.length > 5 && archive.length <= MAX_ARCHIVE
      && archive.toString('base64') === database.archiveBase64 && archive.subarray(0, 5).toString() === 'PGDMP'
      && hash(archive) === database.archiveSha256, 'ARCHIVE_INVALID');
    const totals = verifyBundle(storage, database.backupId, database.archiveSha256);
    requireValue(totals.objects === database.counts.storage_objects, 'STORAGE_COUNT_MISMATCH');
    return { archive, totals, captureAgeMs: now - captured };
  } catch (error) { archive.fill(0); fail(error.code?.startsWith('ERR_') ? 'STORAGE_PAIR_INVALID' : error.code || 'STORAGE_PAIR_INVALID'); }
}

function compareArchivedStorage(data, storage) {
  try {
    for (const table of ['objects', 'buckets']) verifyMetadata(storage[table], parseStorageCopy(text(data), table));
  } catch { fail('ARCHIVED_STORAGE_METADATA_MISMATCH'); }
}

const inventorySql = `select coalesce(json_agg(row_to_json(t) order by t.schema,t.name),'[]'::json) from (
  select n.nspname as schema,c.relname as name,c.relkind as kind,c.relrowsecurity as rls,
  c.relforcerowsecurity as force_rls,pg_get_userbyid(c.relowner) as owner
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where c.relkind in ('r','p','S') and n.nspname not like 'pg_%' and n.nspname<>'information_schema') t;`;

module.exports = { PROJECT, MAX_ARCHIVE, fail, requireValue, text, quoteIdentifier, dataManifest,
  compareData, normalizedInventory, compareInventory, validatePair, compareArchivedStorage, inventorySql };

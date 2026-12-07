const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { TextDecoder } = require('node:util');

const MAX_OBJECT_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_BYTES = 60 * 1024 * 1024;
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const fail = code => { const error = new Error(code); error.code = code; throw error; };

// pg_dump's default text COPY format, not a SQL interpreter. Never execute this SQL.
function decodeCopyField(value) {
  if (value === '\\N') return null;
  const input = Buffer.from(value, 'utf8');
  const output = [];
  const escapes = { b: 8, f: 12, n: 10, r: 13, t: 9, v: 11 };
  for (let i = 0; i < input.length; i++) {
    if (input[i] !== 92) { output.push(input[i]); continue; }
    if (++i >= input.length) fail('COPY_ESCAPE_INVALID');
    const char = String.fromCharCode(input[i]);
    if (Object.hasOwn(escapes, char)) output.push(escapes[char]);
    else if (/[0-7]/.test(char)) {
      let octal = char;
      while (octal.length < 3 && i + 1 < input.length && /[0-7]/.test(String.fromCharCode(input[i + 1]))) octal += String.fromCharCode(input[++i]);
      const byte = parseInt(octal, 8);
      if (byte > 255) fail('COPY_ESCAPE_INVALID');
      output.push(byte);
    } else if (char === 'x') {
      let hex = '';
      while (hex.length < 2 && i + 1 < input.length && /[0-9a-f]/i.test(String.fromCharCode(input[i + 1]))) hex += String.fromCharCode(input[++i]);
      if (!hex) fail('COPY_ESCAPE_INVALID');
      output.push(parseInt(hex, 16));
    } else output.push(input[i]);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(output));
}

function parseStorageCopy(sql, table) {
  if (!['objects', 'buckets'].includes(table)) fail('COPY_TABLE_INVALID');
  const lines = sql.split(/\r?\n/);
  const prefix = `COPY storage.${table} (`;
  const matches = lines.flatMap((line, index) => line.startsWith(prefix) ? [index] : []);
  if (matches.length !== 1) fail('COPY_SECTION_INVALID');
  let index = matches[0];
  const header = lines[index++];
  if (!header.endsWith(') FROM stdin;')) fail('COPY_HEADER_INVALID');
  const columns = header.slice(prefix.length, -') FROM stdin;'.length).split(', ');
  if (!columns.includes('id') || new Set(columns).size !== columns.length ||
      columns.some(column => !/^[a-z][a-z0-9_]*$/.test(column) || ['constructor', 'prototype'].includes(column))) fail('COPY_COLUMNS_INVALID');
  const rows = [];
  for (; index < lines.length && lines[index] !== '\\.'; index++) {
    const fields = lines[index].split('\t');
    if (fields.length !== columns.length) fail('COPY_ROW_INVALID');
    rows.push(Object.fromEntries(columns.map((column, i) => [column, decodeCopyField(fields[i])])));
  }
  if (lines[index] !== '\\.' || new Set(rows.map(row => row.id)).size !== rows.length) fail('COPY_ROWS_INCOMPLETE');
  return { columns, rows };
}

function metadataDigest(section) {
  if (!section || !Array.isArray(section.rows) || !Array.isArray(section.columns)) fail('METADATA_INVALID');
  const rows = section.rows.map(row => section.columns.map(column => {
    const value = row[column];
    if (value !== null && typeof value !== 'string') fail('METADATA_VALUE_INVALID');
    return value;
  })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b), 'en'));
  return hash(JSON.stringify({ columns: section.columns, rows }));
}

function verifyMetadata(expected, actual) {
  if (metadataDigest(expected) !== metadataDigest(actual)) {
    const error = new Error('STORAGE_METADATA_CHANGED');
    error.code = 'STORAGE_METADATA_CHANGED';
    error.changedColumns = expected.columns.filter(column => expected.rows.some(row => {
      const other = actual.rows.find(item => item.id === row.id);
      return !other || row[column] !== other[column];
    }));
    error.expectedRows = expected.rows.length;
    error.actualRows = actual.rows.length;
    throw error;
  }
}

function validateObject(row) {
  if (!row || !row.id || typeof row.bucket_id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(row.bucket_id) ||
      typeof row.name !== 'string' || !row.name || row.name.length > 2048 || /[\u0000-\u001f\u007f\\]/.test(row.name) ||
      row.name.split('/').some(part => !part || part === '.' || part === '..') ||
      row.archived_at != null || row.is_delete_marker === 't' || row.is_versioned === 't') fail('STORAGE_OBJECT_UNSUPPORTED');
  let metadata;
  try { metadata = JSON.parse(row.metadata); } catch { fail('STORAGE_METADATA_INVALID'); }
  if (!metadata || !Number.isSafeInteger(metadata.size) || metadata.size < 0 || metadata.size > MAX_OBJECT_BYTES) fail('STORAGE_SIZE_INVALID');
  const etag = typeof metadata.eTag === 'string' ? metadata.eTag.replace(/^"|"$/g, '') : '';
  if (!/^[a-f0-9]{32}(?:-[1-9][0-9]*)?$/i.test(etag)) fail('STORAGE_ETAG_INVALID');
  if (typeof metadata.mimetype !== 'string' || !/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(metadata.mimetype)) fail('STORAGE_MIME_INVALID');
  return { size: metadata.size, etag, mime: metadata.mimetype.toLowerCase() };
}

async function downloadObject(row, projectRef, credential, fetchImpl = fetch) {
  if (projectRef !== 'jajzwkfwuoxkvisvznet') fail('STORAGE_PROJECT_INVALID');
  const expected = validateObject(row);
  const origin = `https://${projectRef}.supabase.co`;
  const pathname = `/storage/v1/object/${row.bucket_id}/${row.name.split('/').map(encodeURIComponent).join('/')}`;
  const url = new URL(origin + pathname);
  if (url.origin !== origin || url.pathname !== pathname) fail('STORAGE_URL_INVALID');
  const response = await fetchImpl(url.href, { method: 'GET', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(60000), headers: { apikey: credential, Authorization: `Bearer ${credential}`,
      'If-Match': `"${expected.etag}"`, 'Cache-Control': 'no-cache', 'Accept-Encoding': 'identity' } });
  const chunks = [];
  let reader;
  try {
    if (response.status !== 200 || response.redirected || response.url !== url.href) fail('STORAGE_DOWNLOAD_REJECTED');
    if (response.headers.get('content-encoding') && response.headers.get('content-encoding') !== 'identity') fail('STORAGE_ENCODING_INVALID');
    const length = response.headers.get('content-length');
    if (length !== null && (!/^\d+$/.test(length) || Number(length) !== expected.size)) fail('STORAGE_LENGTH_MISMATCH');
    if (response.headers.get('etag') !== `"${expected.etag}"`) fail('STORAGE_ETAG_MISMATCH');
    if (response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== expected.mime) fail('STORAGE_MIME_MISMATCH');
    if (!response.body) fail('STORAGE_BODY_MISSING');
    reader = response.body.getReader();
    let bytes = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.length;
      if (bytes > expected.size || bytes > MAX_OBJECT_BYTES) { chunk.value.fill(0); fail('STORAGE_BODY_TOO_LARGE'); }
      chunks.push(Buffer.from(chunk.value));
      chunk.value.fill(0);
    }
    if (bytes !== expected.size) fail('STORAGE_BODY_INCOMPLETE');
    const body = Buffer.concat(chunks);
    // Single-part S3 ETags are MD5; multipart objects retain the pinned ETag check.
    if (!expected.etag.includes('-') && crypto.createHash('md5').update(body).digest('hex') !== expected.etag.toLowerCase()) {
      body.fill(0); fail('STORAGE_CONTENT_MISMATCH');
    }
    return { body, sha256: hash(body), etag: expected.etag, contentType: expected.mime };
  } finally {
    if (reader) { await reader.cancel().catch(() => {}); reader.releaseLock(); }
    else await response.body?.cancel().catch(() => {});
    for (const chunk of chunks) chunk.fill(0);
  }
}

function verifyBundle(bundle, expectedDatabaseId, expectedArchiveHash) {
  assert.equal(bundle.format, 'kurdlove-storage-backup-v1');
  assert.equal(bundle.projectRef, 'jajzwkfwuoxkvisvznet');
  assert.equal(bundle.databaseBackupId, expectedDatabaseId);
  assert.equal(bundle.databaseArchiveSha256, expectedArchiveHash);
  assert.equal(bundle.objects.rows.length, bundle.files.length);
  assert.equal(new Set(bundle.files.map(file => file.objectId)).size, bundle.files.length);
  let bytes = 0;
  for (const row of bundle.objects.rows) {
    const expected = validateObject(row);
    assert.ok(bundle.buckets.rows.some(bucket => bucket.id === row.bucket_id));
    const file = bundle.files.find(item => item.objectId === row.id);
    assert.ok(file);
    const body = Buffer.from(file.base64, 'base64');
    try {
      assert.equal(body.toString('base64'), file.base64);
      assert.equal(body.length, expected.size);
      assert.equal(hash(body), file.sha256);
      assert.equal(file.etag, expected.etag);
      assert.equal(file.contentType, expected.mime);
      bytes += body.length;
      assert.ok(bytes <= MAX_TOTAL_BYTES);
    } finally { body.fill(0); }
  }
  return { objects: bundle.files.length, bytes };
}

module.exports = { decodeCopyField, parseStorageCopy, metadataDigest, verifyMetadata,
  validateObject, downloadObject, verifyBundle, hash, MAX_OBJECT_BYTES, MAX_TOTAL_BYTES };

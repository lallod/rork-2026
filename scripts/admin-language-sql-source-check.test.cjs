const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { initialize, analyzeSql, decodeLiteral, position, hash } = require('./lib/language-sql-sources.cjs');
const { classify } = require('./admin-language-sql-source-check.cjs');
const file = 'supabase/migrations/202610080001_test.sql';
const catalog = values => new Map(values.map(source => [source, { id: `runtime.${hash(source)}`, source }]));
const analyze = (sql, values = ['Hello', 'Denied']) => analyzeSql(file, sql, catalog(values));
test.before(initialize);

test('only real SQL constants, not comments or quoted identifiers', () => {
  const result = analyze(`-- 'Hello'\n/* 'Denied' */ SELECT "Hello", 'Hello'; COMMENT ON TABLE public.x IS 'Denied';`);
  assert.equal(result.occurrences.length, 1);
  assert.equal(result.occurrences[0].line, 2);
  assert.equal(result.occurrences[0].kind, 'sql-expression');
});
test('insert columns retain exact data field and duplicate occurrences', () => {
  const result = analyze("INSERT INTO public.profile_options(value,label) VALUES ('Hello','Hello'),('id','Denied');");
  assert.equal(result.occurrences.length, 3);
  assert.deepEqual(result.occurrences.map(row => row.field.column), ['value', 'label', 'label']);
  assert.equal(new Set(result.occurrences.map(row => row.id)).size, 3);
  assert.ok(result.occurrences.every(row => row.field.table === 'public.profile_options' && row.field.operation === 'insert'));
});
test('update assignments do not classify predicates as assignments', () => {
  const result = analyze("UPDATE public.x SET label='Hello' WHERE id='Denied';");
  assert.equal(result.occurrences[0].kind, 'data-assignment');
  assert.equal(result.occurrences[1].kind, 'sql-expression');
  assert.equal(result.occurrences[1].field, null);
});
test('SQL language routine body has exact absolute locations', () => {
  const sql = "-- header\nCREATE FUNCTION f() RETURNS text LANGUAGE sql AS $body$\nSELECT 'Hello'\n$body$;";
  const result = analyze(sql);
  assert.equal(result.routines[0].status, 'sql-ast');
  assert.equal(result.occurrences[0].line, 3);
  assert.equal(result.occurrences[0].byteOffset, Buffer.byteLength(sql.slice(0, sql.indexOf("'Hello'"))));
});
test('PLpgSQL raise differs from another literal on the same line', () => {
  const result = analyze("DO $$ BEGIN PERFORM 'Denied'; RAISE EXCEPTION 'Denied'; END $$;");
  assert.equal(result.routines[0].status, 'plpgsql-ast-and-lexical-literals');
  assert.deepEqual(result.occurrences.map(row => row.kind), ['routine-string', 'raise-message']);
});
test('PLpgSQL comments never become literal occurrences', () => {
  const result = analyze("DO $$ BEGIN -- 'Hello'\n /* 'Denied' */ PERFORM 1; END $$;");
  assert.equal(result.occurrences.length, 0);
});
test('escaped and dollar literals are decoded using PostgreSQL', () => {
  assert.equal(decodeLiteral("'It''s fine'"), "It's fine");
  assert.equal(decodeLiteral("E'Hello\\nthere'"), 'Hello\nthere');
  assert.equal(decodeLiteral('$tag$Hello$tag$'), 'Hello');
  const result = analyze("SELECT 'It''s fine', E'Hello\\nthere', $tag$Hello$tag$;", ["It's fine", 'Hello\nthere', 'Hello']);
  assert.equal(result.occurrences.length, 3);
});
test('one SQL string token cannot carry SQL statements or expressions', () => {
  for (const value of ["'Hello'; DROP TABLE x;", "'Hello' || 'Denied'", "'Hello' INTO x", '123', '"Hello"']) {
    assert.throws(() => decodeLiteral(value));
  }
});
test('UTF8 byte offsets and Unicode columns are not JS code-unit offsets', () => {
  const sql = "-- \u0626\u{1f499}\nSELECT '\u0626', 'Hello';";
  const result = analyze(sql);
  const offset = Buffer.byteLength(sql.slice(0, sql.indexOf("'Hello'")));
  assert.equal(result.occurrences[0].byteOffset, offset);
  assert.equal(result.occurrences[0].line, 2);
  assert.equal(result.occurrences[0].column, 13);
  for (const split of [1, 2, 3]) assert.throws(() => position('\u{1f499}', split));
});
test('Unicode inside a routine preserves global offset', () => {
  const sql = "DO $$ BEGIN PERFORM '\u0626'; RAISE EXCEPTION 'Denied'; END $$;";
  const result = analyze(sql);
  assert.equal(result.occurrences[0].byteOffset, Buffer.byteLength(sql.slice(0, sql.indexOf("'Denied'"))));
});
test('CRLF and LF sources have identical classification and hash', () => {
  const sql = "-- test\nSELECT 'Hello';\n";
  assert.deepEqual(analyze(sql), analyze(sql.replace(/\n/g, '\r\n')));
});
test('identical routine names and overloads keep independent definition identities', () => {
  const result = analyze("CREATE FUNCTION f() RETURNS text LANGUAGE sql AS $$SELECT 'Hello'$$; CREATE FUNCTION f(x text) RETURNS text LANGUAGE sql AS $$SELECT 'Hello'$$;");
  assert.equal(new Set(result.routines.map(row => row.id)).size, 2);
  assert.equal(new Set(result.occurrences.map(row => row.routine)).size, 2);
});
test('arbitrary dollar strings containing SQL are not recursively interpreted', () => {
  const result = analyze("SELECT $$SELECT 'Hello';$$; DO $$ BEGIN EXECUTE 'SELECT ''Hello'''; END $$;");
  assert.equal(result.occurrences.length, 0);
});
test('external language and quoted bodies remain explicitly unsupported', () => {
  const result = analyze("CREATE FUNCTION f() RETURNS text LANGUAGE sql AS 'SELECT ''Hello'''; CREATE FUNCTION g() RETURNS text LANGUAGE c AS 'Hello';");
  assert.equal(result.occurrences.length, 0);
  assert.equal(result.limitations.length, 2);
});
test('invalid outer SQL fails rather than emitting partial success', () => {
  assert.throws(() => analyze("SELECT 'Hello'; broken syntax"));
});
test('invalid PLpgSQL is lexical evidence only, not a confirmed raise', () => {
  const result = analyze("DO $$ BEGIN RAISE EXCEPTION 'Denied'; not_valid_statement; END $$;");
  assert.ok(result.limitations.some(row => row.reason === 'plpgsql-parse-failed-lexical-only'));
  assert.equal(result.occurrences[0].kind, 'routine-string');
});
test('explicit JSON column keys are technical references, not text values', () => {
  const result = analyze(`CREATE TABLE public.x (prefs jsonb DEFAULT '{"Hello":true,"nested":{"Denied":false}}');`);
  assert.equal(result.occurrences.length, 0);
  assert.deepEqual(result.keyReferences.map(row => row.jsonPointer), ['/Hello', '/nested/Denied']);
  assert.ok(result.keyReferences.every(row => row.column === 'prefs' && !row.userVisibleVerified));
});
test('JSON casts retain escaped pointers without treating values as keys', () => {
  const result = analyze(`SELECT '{"a/b~":"Hello"}'::jsonb;`, ['a/b~', 'Hello']);
  assert.equal(result.keyReferences.length, 1);
  assert.equal(result.keyReferences[0].jsonPointer, '/a~1b~0');
  assert.equal(result.occurrences.length, 0);
});
test('arbitrary untyped JSON-looking strings are not decoded as structured sources', () => {
  const result = analyze(`SELECT '{"Hello":true}'; CREATE TABLE x (t text DEFAULT '{"Denied":true}');`);
  assert.equal(result.keyReferences.length, 0);
});
test('unique whitespace normalization is labeled and hashed from actual literal', () => {
  const result = analyze("SELECT 'Hello ';", ['Hello']);
  assert.equal(result.occurrences[0].match, 'unique-whitespace-normalized');
  assert.equal(result.occurrences[0].literalHash, hash('Hello '));
});
test('ambiguous compact text is not linked and exact text takes precedence', () => {
  assert.equal(analyze("SELECT 'Hello  ';", ['Hello', 'Hello ']).occurrences.length, 0);
  assert.equal(analyze("SELECT 'Hello ';", ['Hello', 'Hello ']).occurrences[0].match, 'exact');
});
test('source boundary rejects traversal, wrong extensions, null and oversized data', () => {
  for (const target of ['../x.sql', 'supabase/migrations/../x.sql', 'supabase/candidates/202610080001_x.sql', 'supabase/migrations/202610080001_x.ts']) {
    assert.throws(() => analyzeSql(target, "SELECT 'Hello'", catalog(['Hello'])));
  }
  assert.throws(() => analyze('\0'));
  assert.throws(() => analyze(' '.repeat(2 * 1024 * 1024 + 1)));
});
test('evidence never grants current database, mobile or human acceptance', () => {
  const result = analyze("INSERT INTO x(label) VALUES ('Hello'); DO $$ BEGIN RAISE EXCEPTION 'Denied'; END $$;");
  assert.ok(result.occurrences.length === 2 && result.occurrences.every(row => row.evidence === 'historical-source-only'
    && row.currentDatabaseVerified === false && row.userVisibleVerified === false));
});
test('bounded real inventory is deterministic and every context has a disposition', async () => {
  const inputs = ['language-catalog.generated.json', 'language-export.generated.json', 'language-source.generated.json']
    .map(name => path.join(__dirname, '../apps/web/app/admin', name));
  const before = inputs.map(file => hash(fs.readFileSync(file)));
  const first = await classify(), second = await classify();
  assert.deepEqual(first, second);
  assert.equal(first.counts.files, 143);
  assert.equal(first.counts.recordedContexts, 484);
  assert.equal(first.counts.unconfirmedContexts, 0);
  assert.equal(first.counts.technicalKeyContexts, 5);
  assert.equal(first.counts.currentDatabaseProofs, 0);
  assert.equal(first.counts.runtimeTranslationProofs, 0);
  assert.deepEqual(inputs.map(file => hash(fs.readFileSync(file))), before);
  assert.equal(new Set(first.occurrences.map(row => row.id)).size, first.occurrences.length);
});

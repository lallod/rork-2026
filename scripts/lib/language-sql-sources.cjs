const crypto = require('node:crypto');
const pg = require('libpg-query');

const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const normalize = value => value.replace(/\r\n?/g, '\n');
const migrationPath = /^supabase\/migrations\/[0-9]{12,14}_[a-z0-9_]+\.sql$/;

function walk(node, visit, ancestors = [], depth = 0) {
  if (!node || typeof node !== 'object') return;
  if (depth > 160) throw new Error('SQL AST nesting exceeds bound');
  visit(node, ancestors);
  for (const value of Object.values(node)) walk(value, visit, [...ancestors, node], depth + 1);
}

function position(text, byteOffset) {
  const buffer = Buffer.from(text);
  if (!Number.isInteger(byteOffset) || byteOffset < 0 || byteOffset > buffer.length) throw new Error('Invalid SQL byte offset');
  const prefix = buffer.subarray(0, byteOffset).toString('utf8');
  if (!Buffer.from(prefix).equals(buffer.subarray(0, byteOffset))) throw new Error('SQL byte offset splits a character');
  const lines = prefix.split('\n');
  return { line: lines.length, column: [...lines.at(-1)].length + 1 };
}

function decodeLiteral(text) {
  const tokens = pg.scanSync(text).tokens;
  if (tokens.length !== 1 || tokens[0].tokenName !== 'SCONST' || tokens[0].start !== 0 || tokens[0].end !== Buffer.byteLength(text)) throw new Error('Expected one SQL string token');
  const result = pg.parseSync(`SELECT ${text}`);
  const select = result.stmts?.[0]?.stmt?.SelectStmt;
  const constant = select?.targetList?.[0]?.ResTarget?.val?.A_Const;
  if (result.stmts.length !== 1 || select.targetList.length !== 1 || !constant?.sval
    || select.fromClause || select.whereClause || select.op !== 'SETOP_NONE') throw new Error('Expected one SQL string literal');
  return constant.sval.sval;
}

function relationName(relation) {
  return relation ? [relation.schemaname, relation.relname].filter(Boolean).join('.') : null;
}

function analyzeSql(file, input, catalog) {
  if (!migrationPath.test(file)) throw new Error('Only inventoried migration paths are allowed');
  if (typeof input !== 'string' || Buffer.byteLength(input) > 2 * 1024 * 1024 || input.includes('\0')) throw new Error('Invalid or oversized SQL source');
  const text = normalize(input), bytes = Buffer.from(text), tree = pg.parseSync(text);
  const tokens = pg.scanSync(text).tokens;
  const occurrences = [], routines = [], limitations = [], keyReferences = [];
  const compact = value => normalize(value).replace(/\s+/g, ' ').trim();
  const compactEntries = new Map();
  for (const [value, row] of catalog) {
    const key = compact(value);
    compactEntries.set(key, [...(compactEntries.get(key) || []), row]);
  }
  const matchEntry = value => {
    const exact = catalog.get(normalize(value));
    if (exact) return { entry: exact, match: 'exact' };
    const candidates = compactEntries.get(compact(value)) || [];
    return candidates.length === 1 ? { entry: candidates[0], match: 'unique-whitespace-normalized' } : {};
  };
  const seen = new Set();
  const add = (value, offset, details) => {
    const { entry, match } = matchEntry(value);
    if (!entry) return;
    const key = `${offset}:${entry.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    occurrences.push({ id: hash(`${file}\n${key}`), runtimeId: entry.id, file,
      ...position(text, offset), byteOffset: offset, literalHash: hash(normalize(value)), match, ...details,
      evidence: 'historical-source-only', currentDatabaseVerified: false, userVisibleVerified: false });
  };

  function sqlConstants(ast, baseOffset, owner) {
    const fields = new WeakMap();
    const mark = (value, target) => walk(value, node => { if (node.A_Const) fields.set(node.A_Const, target); });
    walk(ast, node => {
      const insert = node.InsertStmt;
      if (insert?.cols && insert.selectStmt?.SelectStmt?.valuesLists) {
        for (const row of insert.selectStmt.SelectStmt.valuesLists) {
          const values = row.List?.items;
          if (!values || values.length !== insert.cols.length) continue;
          values.forEach((value, index) => mark(value, { table: relationName(insert.relation), column: insert.cols[index].ResTarget.name, operation: 'insert' }));
        }
      }
      const update = node.UpdateStmt;
      for (const target of update?.targetList || []) mark(target.ResTarget.val,
        { table: relationName(update.relation), column: target.ResTarget.name, operation: 'update' });
    });
    walk(ast, (node, ancestors) => {
      const constant = node.A_Const;
      if (!constant?.sval || constant.location < 0) return;
      // An assignment field identifies SQL context, not proof of a displayed label.
      add(constant.sval.sval, baseOffset + constant.location, {
        kind: fields.has(constant) ? 'data-assignment' : 'sql-expression',
        statement: Object.keys(ast)[0], routine: owner, field: fields.get(constant) || null,
        locationAccuracy: 'exact-literal',
      });
      const column = ancestors.map(item => item.ColumnDef).filter(Boolean).at(-1);
      const cast = ancestors.map(item => item.TypeCast).filter(Boolean).at(-1);
      const type = (cast?.typeName || column?.typeName)?.names?.map(item => item.String.sval);
      if (!type || type.length > 2 || type.length === 2 && type[0] !== 'pg_catalog' || !['json', 'jsonb'].includes(type.at(-1))) return;
      let value;
      try { value = JSON.parse(constant.sval.sval); } catch { return; }
      const visitKeys = (object, pointer = '', depth = 0) => {
        if (depth > 64) throw new Error('Embedded JSON depth exceeds bound');
        if (!object || typeof object !== 'object') return;
        for (const [key, child] of Object.entries(object)) {
          const childPointer = `${pointer}/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`;
          const entry = !Array.isArray(object) && catalog.get(normalize(key));
          if (entry) keyReferences.push({ runtimeId: entry.id, file, ...position(text, baseOffset + constant.location),
            byteOffset: baseOffset + constant.location, jsonPointer: childPointer,
            kind: 'technical-json-object-key', locationAccuracy: 'container-literal-and-pointer',
            column: column?.colname || null, keyHash: hash(normalize(key)),
            currentDatabaseVerified: false, userVisibleVerified: false });
          visitKeys(child, childPointer, depth + 1);
        }
      };
      visitKeys(value);
    });
  }

  for (const [index, raw] of (tree.stmts || []).entries()) {
    const ast = raw.stmt, fn = ast.CreateFunctionStmt, block = ast.DoStmt;
    if (!fn && !block) { sqlConstants(ast, 0, null); continue; }
    const options = (fn?.options || block.args || []).map(item => item.DefElem);
    const language = options.find(option => option.defname === 'language')?.arg?.String?.sval || (block ? 'plpgsql' : null);
    const as = options.find(option => option.defname === 'as');
    const bodies = as?.arg?.List?.items?.map(item => item.String?.sval) || (as?.arg?.String ? [as.arg.String.sval] : []);
    const routine = { id: `${file}#statement-${index + 1}`, name: fn ? fn.funcname.map(part => part.String.sval).join('.') : 'DO',
      statement: index + 1, language, definitionHash: hash(JSON.stringify(ast)), status: 'unsupported-body' };
    routines.push(routine);
    // Argument defaults / SQL-standard function bodies remain genuine outer SQL AST values.
    sqlConstants(ast, 0, routine.id);
    if (bodies.length !== 1 || !['sql', 'plpgsql'].includes(language)) {
      limitations.push({ routineId: routine.id, reason: 'unsupported-routine-language-or-body' }); continue;
    }
    const body = bodies[0];
    const token = tokens.find(item => item.start >= as.location && item.tokenName === 'SCONST');
    const delimiter = token?.text.match(/^(\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$)/)?.[1];
    if (!token || !delimiter || token.text !== `${delimiter}${body}${delimiter}`) {
      limitations.push({ routineId: routine.id, reason: 'non-dollar-body-needs-offset-mapping' }); continue;
    }
    const base = token.start + Buffer.byteLength(delimiter);
    if (bytes.subarray(base, base + Buffer.byteLength(body)).toString('utf8') !== body) throw new Error('Routine byte mapping mismatch');
    if (language === 'sql') {
      try { for (const statement of pg.parseSync(body).stmts || []) sqlConstants(statement.stmt, base, routine.id); routine.status = 'sql-ast'; }
      catch { limitations.push({ routineId: routine.id, reason: 'sql-body-parse-failed' }); }
      continue;
    }
    const raises = [];
    try {
      const start = raw.stmt_location || 0, end = raw.stmt_len ? start + raw.stmt_len : bytes.length;
      const parsed = pg.parsePlPgSQLSync(bytes.subarray(start, end).toString('utf8'));
      walk(parsed, node => {
        const raise = node.PLpgSQL_stmt_raise;
        if (typeof raise?.message === 'string') raises.push({ value: raise.message, line: raise.lineno });
      });
      routine.status = 'plpgsql-ast-and-lexical-literals';
    } catch {
      routine.status = 'plpgsql-lexical-only';
      limitations.push({ routineId: routine.id, reason: 'plpgsql-parse-failed-lexical-only' });
    }
    try {
      const bodyTokens = pg.scanSync(body).tokens.filter(item => !['SQL_COMMENT', 'C_COMMENT'].includes(item.tokenName));
      for (const [tokenIndex, literal] of bodyTokens.entries()) {
        if (literal.tokenName !== 'SCONST') continue;
        const value = decodeLiteral(literal.text), local = position(body, literal.start);
        const before = bodyTokens[tokenIndex - 1]?.text.toUpperCase(), earlier = bodyTokens[tokenIndex - 2]?.text.toUpperCase();
        const raiseSyntax = before === 'RAISE' || earlier === 'RAISE' && ['DEBUG', 'LOG', 'INFO', 'NOTICE', 'WARNING', 'EXCEPTION'].includes(before);
        const raise = raiseSyntax && raises.some(item => item.value === value && item.line === local.line);
        add(value, base + literal.start, { kind: raise ? 'raise-message' : 'routine-string',
          statement: block ? 'DoStmt' : 'CreateFunctionStmt', routine: routine.id, field: null,
          locationAccuracy: 'exact-literal', bodyLine: local.line });
      }
    } catch { limitations.push({ routineId: routine.id, reason: 'body-literal-decoding-incomplete' }); }
  }
  return { file, sha256: hash(text), parserVersion: tree.version, status: 'historical-sql-parsed',
    statements: tree.stmts?.length || 0, routines, limitations, keyReferences,
    occurrences: occurrences.sort((a, b) => a.byteOffset - b.byteOffset || a.runtimeId.localeCompare(b.runtimeId)) };
}

async function initialize() { await pg.loadModule(); }
module.exports = { initialize, analyzeSql, decodeLiteral, position, hash, normalize, migrationPath };

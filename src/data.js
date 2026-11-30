// Data pipeline: schema JSON + query-log JSON  ->  one normalized model that drives every visual.
//
// Schema format (data/schema.json):
//   { name, description?, tables: [ { name, rowCount, columns: [{name, type}], primaryKey?: [col],
//       indexes?: [{name, columns?: [col], unique?, definition?}], position?: [x, z, rotationY?], description? } ],
//     foreignKeys: [ { from: {table, column}, to: {table, column} } ] }
// Query log format (data/querylog.json):
//   { presets?: [{label, sql}], queries: [ { sql, calls } ] }

export class DataError extends Error {}

export async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new DataError(`Could not load ${url} (HTTP ${res.status})`);
  try {
    return await res.json();
  } catch (e) {
    throw new DataError(`${url} is not valid JSON: ${e.message}`);
  }
}

export async function loadDataset(schemaUrl = 'data/schema.json', logUrl = 'data/querylog.json') {
  const [schema, log] = await Promise.all([fetchJSON(schemaUrl), fetchJSON(logUrl)]);
  return buildModel(schema, log);
}

const clean = (name) => String(name).replace(/[`"\[\]]/g, '').split('.').pop().toLowerCase();

/** Very small, forgiving scan for the tables a statement touches (used for glow/frequency only). */
export function tablesTouched(sql, known) {
  const text = stripSql(sql);
  const out = new Set();
  const re = /\b(?:from|join|update|into)\s+([`"\[]?[\w.]+[`"\]]?)/gi;
  let m;
  while ((m = re.exec(text))) {
    const t = clean(m[1]);
    if (!known || known.has(t)) out.add(t);
  }
  return [...out];
}

/** Remove comments and string literals so keywords inside them are not matched. */
export function stripSql(sql) {
  return String(sql)
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:[^']|'')*'/g, "''");
}

export function buildModel(schema, log = { queries: [] }) {
  if (!schema || !Array.isArray(schema.tables) || schema.tables.length === 0) {
    throw new DataError('Schema JSON needs a non-empty "tables" array.');
  }
  const byName = new Map();
  const tables = schema.tables.map((t, i) => {
    if (!t || !t.name) throw new DataError(`Table #${i + 1} has no "name".`);
    const name = clean(t.name);
    if (byName.has(name)) throw new DataError(`Table "${name}" is listed twice.`);
    const rowCount = Number(t.rowCount);
    if (!Number.isFinite(rowCount) || rowCount < 0) {
      throw new DataError(`Table "${name}" needs a numeric "rowCount".`);
    }
    const pk = new Set((t.primaryKey || []).map((c) => String(c).toLowerCase()));
    const columns = (t.columns || []).map((c) => {
      const col = typeof c === 'string' ? { name: c } : { ...c };
      col.name = String(col.name);
      col.type = col.type || '';
      col.pk = Boolean(col.pk) || pk.has(col.name.toLowerCase());
      col.fk = null;
      return col;
    });
    const table = {
      name,
      label: t.name,
      description: t.description || '',
      rowCount,
      columns,
      primaryKey: [...pk],
      indexes: (t.indexes || []).map((ix) => ({ name: ix.name, columns: ix.columns || null, unique: !!ix.unique, definition: ix.definition || '' })),
      position: Array.isArray(t.position) && t.position.length >= 2 && t.position.every((n) => Number.isFinite(Number(n)))
        ? t.position.map(Number)
        : null,
      calls: 0,
      freq: 0,
      queryCount: 0,
      fksOut: [],
      fksIn: [],
      index: i,
    };
    byName.set(name, table);
    return table;
  });

  const fks = [];
  (schema.foreignKeys || []).forEach((fk, i) => {
    const from = fk && fk.from;
    const to = fk && fk.to;
    if (!from || !to) throw new DataError(`Foreign key #${i + 1} needs "from" and "to".`);
    const a = byName.get(clean(from.table));
    const b = byName.get(clean(to.table));
    if (!a) throw new DataError(`Foreign key #${i + 1} references unknown table "${from.table}".`);
    if (!b) throw new DataError(`Foreign key #${i + 1} references unknown table "${to.table}".`);
    const edge = {
      id: `fk${i}`,
      from: a.name,
      fromColumn: String(from.column),
      to: b.name,
      toColumn: String(to.column),
      self: a === b,
    };
    fks.push(edge);
    a.fksOut.push(edge);
    if (a !== b) b.fksIn.push(edge);
    const col = a.columns.find((c) => c.name.toLowerCase() === edge.fromColumn.toLowerCase());
    if (col) col.fk = `${edge.to}.${edge.toColumn}`;
  });

  // Query frequency -> glow.
  const known = new Set(byName.keys());
  const queries = (log.queries || []).map((q) => ({ sql: String(q.sql || ''), calls: Number(q.calls) || 0 }));
  let totalCalls = 0;
  for (const q of queries) {
    totalCalls += q.calls;
    for (const t of tablesTouched(q.sql, known)) {
      const table = byName.get(t);
      table.calls += q.calls;
      table.queryCount += 1;
    }
  }
  const maxCalls = Math.max(1, ...tables.map((t) => t.calls));
  for (const t of tables) t.freq = Math.sqrt(t.calls / maxCalls); // sqrt: perceptually gentler spread

  const rows = tables.map((t) => Math.max(1, t.rowCount));
  return {
    name: schema.name || 'Untitled schema',
    description: schema.description || '',
    tables,
    byName,
    fks,
    queries,
    totalCalls,
    presets: (log.presets || []).filter((p) => p && p.sql),
    minRows: Math.min(...rows),
    maxRows: Math.max(...rows),
    rawSchema: schema,
    rawLog: log,
  };
}

/** Find a declared FK joining tables a and b (either direction), optionally on specific columns. */
export function findForeignKey(model, a, b, colA = null, colB = null) {
  const lc = (s) => (s == null ? null : String(s).toLowerCase());
  colA = lc(colA);
  colB = lc(colB);
  for (const fk of model.fks) {
    const f = fk.fromColumn.toLowerCase();
    const t = fk.toColumn.toLowerCase();
    if (fk.from === a && fk.to === b && (!colA || (colA === f && colB === t))) return fk;
    if (fk.from === b && fk.to === a && (!colA || (colA === t && colB === f))) return fk;
  }
  return null;
}

/** Read user-chosen files: a schema file, a query-log file, both, or one combined {schema, queryLog} file. */
export async function modelFromFiles(fileList, fallbackLog = null, fallbackSchema = null) {
  let schema = null;
  let log = null;
  for (const file of fileList) {
    let json;
    try {
      json = JSON.parse(await file.text());
    } catch (e) {
      throw new DataError(`${file.name} is not valid JSON.`);
    }
    if (json.schema && (json.queryLog || json.querylog)) {
      schema = json.schema;
      log = json.queryLog || json.querylog;
    } else if (Array.isArray(json.tables)) schema = json;
    else if (Array.isArray(json.queries)) log = json;
    else throw new DataError(`${file.name} doesn't look like a schema (needs "tables") or a query log (needs "queries").`);
  }
  if (!schema && log && fallbackSchema) {
    return buildModel(fallbackSchema, log);
  }
  if (!schema) throw new DataError('Pick a schema JSON file (it needs a "tables" array).');
  return buildModel(schema, log || fallbackLog || { queries: [] });
}

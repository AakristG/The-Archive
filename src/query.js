// Query parser with a deliberately fixed grammar (see "Risks and fallbacks" in the proposal):
//
//   SELECT <anything> FROM <table> [[AS] alias]
//     { [INNER | LEFT [OUTER] | RIGHT [OUTER] | FULL [OUTER] | CROSS | NATURAL] JOIN <table> [[AS] alias]
//       [ON a.col = b.col [AND ...] | USING (col)] }
//   [WHERE ... | GROUP BY ... | ORDER BY ... | HAVING ... | LIMIT ...] [;]
//
// Output: an ordered list of stops the visitor walks through, e.g. customers -> orders.
// Each JOIN stop carries the foreign-key edge whose cable pulses on the way there.

import { stripSql, findForeignKey } from './data.js';

export class QueryError extends Error {}

export const GRAMMAR_HINT =
  'Supported: SELECT … FROM table [alias] [JOIN table [alias] ON a.col = b.col …] [WHERE/GROUP BY/ORDER BY/LIMIT …]';

const TABLE_REF = /^\s*([`"\[]?[\w.]+[`"\]]?)(?:\s+(?:as\s+)?([a-z_]\w*))?\s*$/i;
const JOIN_SEG = /^\s*([`"\[]?[\w.]+[`"\]]?)(?:\s+(?:as\s+)?(?!on\b|using\b)([a-z_]\w*))?\s*(?:\bon\b([\s\S]+)|\busing\s*\(([^)]*)\))?\s*$/i;
const JOIN_KW = /\b((?:natural\s+)?(?:inner\s+|cross\s+|(?:left|right|full)\s+(?:outer\s+)?)?join)\b/i;
const CLAUSE_END = /\b(where|group\s+by|order\s+by|having|limit|union|offset|fetch|window)\b/i;

const cleanName = (s) => String(s).replace(/[`"\[\]]/g, '').split('.').pop().toLowerCase();

export function parseQuery(sql, model) {
  const raw = String(sql || '').trim();
  if (!raw) throw new QueryError('Type a query first.');
  let text = stripSql(raw).replace(/;\s*$/, '').replace(/\s+/g, ' ').trim();

  if (/\bwith\b\s+\w+\s+as\s*\(/i.test(text)) {
    throw new QueryError(`CTEs (WITH …) aren't part of the playback grammar. ${GRAMMAR_HINT}`);
  }
  if (!/^select\b/i.test(text)) {
    const verb = (text.match(/^\w+/) || ['?'])[0].toUpperCase();
    throw new QueryError(`Only SELECT queries can be played back (got ${verb}). ${GRAMMAR_HINT}`);
  }
  if (/\(\s*select\b/i.test(text)) throw new QueryError(`Subqueries aren't part of the playback grammar. ${GRAMMAR_HINT}`);
  if (/\b(union|intersect|except)\b/i.test(text)) {
    throw new QueryError(`Set operations (UNION / INTERSECT / EXCEPT) aren't part of the playback grammar. ${GRAMMAR_HINT}`);
  }

  const fromMatch = /\bfrom\b/i.exec(text);
  if (!fromMatch) throw new QueryError(`Missing FROM clause. ${GRAMMAR_HINT}`);
  let fromClause = text.slice(fromMatch.index + 4);
  const end = CLAUSE_END.exec(fromClause);
  const whereClause = end ? fromClause.slice(end.index) : '';
  if (end) fromClause = fromClause.slice(0, end.index);
  if (fromClause.includes(',')) throw new QueryError('Comma-style joins (FROM a, b) aren\'t supported — write them as JOIN … ON.');

  const parts = fromClause.split(JOIN_KW); // [first, kw, seg, kw, seg, ...]
  const aliases = new Map();
  const stops = [];
  const warnings = [];

  const resolveTable = (token) => {
    const name = cleanName(token);
    const table = model.byName.get(name);
    if (!table) {
      const list = model.tables.map((t) => t.name).join(', ');
      throw new QueryError(`Unknown table "${name}". Tables in this archive: ${list}.`);
    }
    return table.name;
  };

  const first = TABLE_REF.exec(parts[0]);
  if (!first) throw new QueryError(`Couldn't read the table after FROM. ${GRAMMAR_HINT}`);
  const t0 = resolveTable(first[1]);
  aliases.set(t0, t0);
  if (first[2]) aliases.set(first[2].toLowerCase(), t0);
  stops.push({ table: t0, edge: null, fromTable: null, joinType: null });

  for (let i = 1; i < parts.length; i += 2) {
    const kw = parts[i].replace(/\s+/g, ' ').toUpperCase();
    const seg = parts[i + 1] || '';
    const m = JOIN_SEG.exec(seg);
    if (!m) throw new QueryError(`Couldn't read "${kw}${seg}". ${GRAMMAR_HINT}`);
    const table = resolveTable(m[1]);
    const alias = m[2] ? m[2].toLowerCase() : null;
    const earlier = stops.map((s) => s.table);
    aliases.set(table, aliases.get(table) || table);
    if (alias) aliases.set(alias, table);

    let edge = null;
    let fromTable = null;
    if (m[3]) {
      // ON a.x = b.y [AND ...]
      const eq = /([`"\[]?[\w]+[`"\]]?)\.([`"\[]?[\w]+[`"\]]?)\s*=\s*([`"\[]?[\w]+[`"\]]?)\.([`"\[]?[\w]+[`"\]]?)/g;
      let e;
      let sawEquality = false;
      while ((e = eq.exec(m[3]))) {
        sawEquality = true;
        const ta = aliases.get(cleanName(e[1]));
        const tb = aliases.get(cleanName(e[3]));
        if (!ta) throw new QueryError(`"${e[1]}" in the ON clause isn't a table or alias in this query.`);
        if (!tb) throw new QueryError(`"${e[3]}" in the ON clause isn't a table or alias in this query.`);
        const ca = cleanName(e[2]);
        const cb = cleanName(e[4]);
        let other = null;
        if (ta === table && tb !== table) other = tb;
        else if (tb === table && ta !== table) other = ta;
        else if (ta === table && tb === table) other = table; // self join
        if (!other) continue;
        const fk = ta === table ? findForeignKey(model, table, other, ca, cb) : findForeignKey(model, other, table, ca, cb);
        if (fk) {
          edge = fk;
          fromTable = other;
          break;
        }
        if (!fromTable) fromTable = other;
      }
      if (!sawEquality) warnings.push(`The ON clause for ${table} has no a.col = b.col comparison, so there's no cable to follow.`);
      else if (!edge) warnings.push(`${table} is joined on columns that aren't a declared foreign key, so there's no cable to follow.`);
    } else {
      // USING (col), NATURAL, CROSS: look for a declared FK between this table and an earlier stop.
      const using = m[4] ? m[4].split(',').map((c) => cleanName(c.trim())).filter(Boolean) : null;
      for (let j = earlier.length - 1; j >= 0 && !edge; j--) {
        if (using) {
          for (const col of using) {
            const fk = findForeignKey(model, table, earlier[j], col, col);
            if (fk) {
              edge = fk;
              fromTable = earlier[j];
              break;
            }
          }
        } else {
          const fk = findForeignKey(model, table, earlier[j]);
          if (fk) {
            edge = fk;
            fromTable = earlier[j];
          }
        }
      }
      if (!edge) warnings.push(`No foreign key links ${table} to the earlier tables, so there's no cable to follow.`);
    }
    if (!fromTable) fromTable = earlier[earlier.length - 1];
    if (edge && edge.self) edge = null; // self-referencing keys have no cable between two cabinets
    stops.push({ table, edge, fromTable, joinType: kw });
  }

  return { sql: raw, stops, isJoin: stops.length > 1, warnings, where: whereClause.trim() };
}
